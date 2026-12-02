// Representative serial CPU budget for the plugin-background epic.
// Cached config snapshot reuse and burst-lane coalescing are deterministic
// and cheap; the gate keeps a measured 1.25x headroom on best-of-batch CPU.
"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  cpuBudgetDiagnostic,
  isWithinCpuBudget,
  sampleCpuWork,
} = require("./cpu-work-perf-support.cjs");
const { helpers } = require("./ledger-tools-harness.cjs");

const CONFIG_LOADS_PER_BATCH = 50;
const CONFIG_CPU_BUDGET_MS = 5;
const BURST_CPU_BUDGET_MS = 5;
const BURST_LANES = Object.freeze([
  "relation-publish",
  "plan",
  "widgets",
  "dashboard",
  "stats",
  "day-strip",
  "freshness",
  "dependency",
  "review",
]);

function fakeFs(files) {
  return {
    readFileSync(filePath) {
      const entry = files[filePath];
      if (!entry) {
        const error = new Error(`ENOENT ${filePath}`);
        error.code = "ENOENT";
        throw error;
      }
      return entry.content;
    },
    statSync(filePath) {
      const entry = files[filePath];
      if (!entry) {
        const error = new Error(`ENOENT ${filePath}`);
        error.code = "ENOENT";
        throw error;
      }
      return entry.stat;
    },
  };
}

function parseSimpleYaml(text) {
  const out = {};
  let section = null;
  for (const line of String(text).split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    const top = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (top && !/^\s/.test(line)) {
      section = top[1];
      out[section] = out[section] || {};
      continue;
    }
    const nested = line.match(/^\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (nested && section) {
      const raw = nested[2].trim();
      let value = raw;
      if (raw === "true") value = true;
      else if (raw === "false") value = false;
      else if (/^-?\d+$/.test(raw)) value = Number(raw);
      out[section][nested[1]] = value;
    }
  }
  return out;
}

class FakeTimers {
  constructor() {
    this.time = 0;
    this.next = 1;
    this.rows = new Map();
  }
  setTimeout = (callback, delay = 0) => {
    const id = this.next++;
    this.rows.set(id, { id, callback, at: this.time + Math.max(0, Number(delay) || 0) });
    return id;
  };
  clearTimeout = (id) => {
    this.rows.delete(id);
  };
  advance(ms) {
    const end = this.time + ms;
    while (true) {
      const next = Array.from(this.rows.values())
        .filter((row) => row.at <= end)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      this.time = next.at;
      this.rows.delete(next.id);
      next.callback();
    }
    this.time = end;
  }
}

test("cached shared-config snapshot loads stay within the serial CPU budget", () => {
  const configPath = "/cfg/bob/config.yml";
  const files = {
    [configPath]: { content: "plan:\n  max_ready_per_note: 3\n", stat: { mtimeMs: 10, size: 30 } },
  };
  const opts = {
    configPath,
    fsModule: fakeFs(files),
    parseYaml: parseSimpleYaml,
    env: {},
    osModule: {},
  };
  helpers.resetSharedConfigSnapshotCache();
  helpers.sharedConfigSnapshot(opts);
  const primed = helpers.sharedConfigTestCounters();
  assert.equal(primed.reads, 1);
  assert.equal(primed.parses, 1);

  const { cpuSamples, wallSamples } = sampleCpuWork(() => () => {
    for (let index = 0; index < CONFIG_LOADS_PER_BATCH; index += 1) helpers.sharedConfigSnapshot(opts);
  });
  const counters = helpers.sharedConfigTestCounters();
  assert.equal(counters.reads, 1, "unchanged fingerprint must not reread");
  assert.equal(counters.parses, 1, "unchanged fingerprint must not reparse");
  assert.ok(
    isWithinCpuBudget(cpuSamples, CONFIG_CPU_BUDGET_MS),
    cpuBudgetDiagnostic("cached config snapshot batch", cpuSamples, wallSamples, CONFIG_CPU_BUDGET_MS),
  );
});

test("burst-lane coalescing stays within the serial CPU budget and runs each lane once", () => {
  const { cpuSamples, wallSamples } = sampleCpuWork(() => {
    const timers = new FakeTimers();
    return () => {
      const coordinator = helpers.createBurstRefreshCoordinator({
        now: () => timers.time,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
      });
      const calls = new Map();
      coordinator.observe("notes/a.md");
      timers.advance(20);
      coordinator.observe("notes/b.md");
      for (const lane of BURST_LANES) {
        coordinator.run(lane, () => calls.set(lane, (calls.get(lane) || 0) + 1));
        coordinator.run(lane, () => calls.set(lane, (calls.get(lane) || 0) + 1));
      }
      assert.equal(coordinator.pendingLanes().length, BURST_LANES.length);
      timers.advance(150);
      assert.equal(coordinator.isActive(), false);
      assert.equal(coordinator.pendingLanes().length, 0);
      for (const lane of BURST_LANES) assert.equal(calls.get(lane), 1, `${lane} runs once on quiet release`);
    };
  });
  assert.ok(
    isWithinCpuBudget(cpuSamples, BURST_CPU_BUDGET_MS),
    cpuBudgetDiagnostic("burst lane coalescing batch", cpuSamples, wallSamples, BURST_CPU_BUDGET_MS),
  );
});
