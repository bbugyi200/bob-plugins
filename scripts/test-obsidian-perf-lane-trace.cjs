"use strict";

// Drives the profiler's --lane-trace renderer scripts against the real burst
// refresh coordinator from the bob-ledger-tools bundle, in a vm context that
// stands in for the Obsidian renderer.
const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const vm = require("node:vm");
const support = require("./obsidian-perf-support.cjs");
const { LANE_TRACE_PLUGIN_ID, laneTraceCollectScript, laneTraceInstallScript } = require("./obsidian-perf-instrumentation.cjs");

class TestPlugin { registerEvent() {} }
const originalLoad = Module._load;
Module._load = function loadWithObsidianStubs(request, parent, isMain) {
  if (request === "obsidian") return { MarkdownView: class {}, Notice: class {}, Platform: { isDesktopApp: true }, Plugin: TestPlugin, normalizePath: (value) => value, parseYaml: () => ({}) };
  if (request === "@codemirror/state") return { Prec: { highest: (value) => value } };
  if (request === "@codemirror/view") return { EditorView: { updateListener: { of: (listener) => ({ listener }) } }, keymap: { of: (value) => value } };
  return originalLoad.call(this, request, parent, isMain);
};
const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
const { createBurstRefreshCoordinator } = LedgerToolsPlugin.helpers;
Module._load = originalLoad;

class FakeTimers {
  constructor() { this.time = 0; this.next = 1; this.rows = new Map(); }
  setTimeout = (callback, delay = 0) => {
    const id = this.next++;
    this.rows.set(id, { id, callback, at: this.time + Math.max(0, Number(delay) || 0) });
    return id;
  };
  clearTimeout = (id) => { this.rows.delete(id); };
  advance(ms) {
    const end = this.time + ms;
    while (true) {
      const next = Array.from(this.rows.values()).filter((row) => row.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      this.time = next.at;
      this.rows.delete(next.id);
      next.callback();
    }
    this.time = end;
  }
}

// One clock serves the coordinator's timers and the renderer's performance.now().
function renderer({ coordinator = null, plugin = undefined, windows = [] } = {}) {
  const timers = new FakeTimers();
  const live = coordinator || createBurstRefreshCoordinator({ now: () => timers.time, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  const pluginRecord = plugin === undefined ? { burstRefreshCoordinator: live } : plugin;
  const plugins = pluginRecord === null ? {} : { [LANE_TRACE_PLUGIN_ID]: pluginRecord };
  const window = { app: { plugins: { plugins } }, __bobPerf: { windows } };
  const context = vm.createContext({ window, performance: { now: () => timers.time } });
  return {
    timers,
    coordinator: live,
    plugin: pluginRecord,
    window,
    // CDP evaluates with returnByValue, so results cross as JSON.
    install: (maxRuns) => JSON.parse(JSON.stringify(vm.runInContext(laneTraceInstallScript(maxRuns), context))),
    collect: () => JSON.parse(JSON.stringify(vm.runInContext(laneTraceCollectScript(), context))),
    // A lane's work advances the shared clock to simulate main-thread cost.
    work: (ms, calls, value) => () => { timers.time += ms; if (calls) calls.push(value); return value; },
  };
}

test("lane trace records direct, bypass, and sliced runs through the live coordinator", () => {
  const page = renderer();
  assert.deepEqual(page.install(), { status: "active", reason: null });
  const calls = [];

  page.timers.time = 1000;
  assert.equal(page.coordinator.run("ready-notes", page.work(60, calls, "direct")), true, "an isolated lane still runs immediately");

  page.coordinator.observe("notes/a.md");
  page.coordinator.observe("notes/b.md");
  assert.equal(page.coordinator.isActive(), true);
  assert.equal(page.coordinator.run("freshness-status-bar", page.work(10, calls, "stale")), false, "burst mode still queues the lane");
  assert.equal(page.coordinator.run("freshness-status-bar", page.work(120, calls, "sliced")), false, "the newest work replaces the queued wrapper");
  assert.equal(page.coordinator.run("progress-marks", page.work(5, calls, "second-slice")), false);
  assert.equal(page.coordinator.run("relation-index-publish", page.work(30, calls, "bypass"), { bypass: true }), true, "bypass options reach the coordinator");
  assert.deepEqual(calls, ["direct", "bypass"]);
  assert.deepEqual(page.coordinator.pendingLanes(), ["freshness-status-bar", "progress-marks"]);

  page.timers.advance(1000);
  assert.deepEqual(calls, ["direct", "bypass", "sliced", "second-slice"], "queued wrappers run once, newest facts first");
  assert.equal(page.coordinator.pendingLanes().length, 0);

  const state = page.collect();
  assert.equal(state.status, "active");
  assert.equal(state.droppedRuns, 0);
  assert.equal(state.coordinatorReplaced, false);
  assert.deepEqual(state.runs.map((run) => [run.lane, run.durationMs]), [
    ["ready-notes", 60],
    ["relation-index-publish", 30],
    ["freshness-status-bar", 120],
    ["progress-marks", 5],
  ]);
  assert.equal(state.runs[0].startMs, 1000);
  assert.ok(state.runs[2].startMs > state.runs[1].startMs, "sliced runs are timed when they execute, not when queued");
});

test("lane trace preserves run() results, work errors, and coordinator-internal coalescing", () => {
  const page = renderer();
  page.install();
  const untraced = createBurstRefreshCoordinator({ now: () => page.timers.time, setTimeout: page.timers.setTimeout, clearTimeout: page.timers.clearTimeout });
  const outcomes = (coordinator) => {
    const results = [];
    results.push(coordinator.run("lane-a", () => { throw new Error("work failure is swallowed"); }));
    results.push(coordinator.run("", () => {}));
    results.push(coordinator.run("lane-b", null));
    coordinator.observe("notes/one.md");
    coordinator.observe("notes/two.md");
    results.push(coordinator.run("lane-c", () => {}));
    results.push(coordinator.hasQueued("lane-c"));
    return results;
  };
  assert.deepEqual(outcomes(page.coordinator), outcomes(untraced));
  const state = page.collect();
  assert.deepEqual(state.runs.map((run) => run.lane), ["lane-a"], "a throwing run is still timed; invalid runs never reach work");
});

test("a second install is a no-op and the buffer counts dropped runs", () => {
  const page = renderer();
  assert.equal(page.install(2).status, "active");
  assert.equal(page.install(2).status, "active");
  for (const lane of ["one", "two", "three", "four"]) page.coordinator.run(lane, page.work(1));
  const state = page.collect();
  assert.deepEqual(state.runs.map((run) => run.lane), ["one", "two"], "one wrapper, not two nested ones");
  assert.equal(state.droppedRuns, 2);
});

test("a missing plugin, coordinator, or install reports the trace unavailable", () => {
  const noPlugin = renderer({ plugin: null });
  assert.deepEqual(noPlugin.install(), { status: "unavailable", reason: "plugin-missing" });
  assert.equal(noPlugin.collect().status, "unavailable");

  const noCoordinator = renderer({ plugin: { burstRefreshCoordinator: null } });
  assert.deepEqual(noCoordinator.install(), { status: "unavailable", reason: "coordinator-missing" });
  const collected = noCoordinator.collect();
  assert.equal(collected.reason, "coordinator-missing");
  assert.deepEqual(collected.runs, []);

  const notInstalled = renderer();
  assert.deepEqual(notInstalled.collect(), { status: "unavailable", reason: "not-installed", windows: [] });
});

test("collection flags a replaced coordinator", () => {
  const page = renderer();
  page.install();
  page.plugin.burstRefreshCoordinator = createBurstRefreshCoordinator();
  assert.equal(page.collect().coordinatorReplaced, true);
});

test("collected windows match the Long Task window rule and feed idle attribution end to end", () => {
  const windows = [
    { id: "startup", startMs: 0, endMs: 100 },
    { id: "all-enabled:idle:idle:0", startMs: 100, endMs: null },
  ];
  const page = renderer({ windows });
  page.install();
  page.timers.time = 150;
  page.coordinator.run("freshness-status-bar", page.work(140));
  page.timers.time = 400;
  page.coordinator.run("today-marks", page.work(20));
  page.timers.time = 900;
  const state = page.collect();
  assert.deepEqual(state.windows, [
    { id: "startup", startMs: 0, endMs: 100 },
    { id: "all-enabled:idle:idle:0", startMs: 100, endMs: 900 },
  ], "the open last window ends at collection time");
  const longTasks = support.classifyLongTasks([
    { startMs: 50, durationMs: 80 },
    { startMs: 148, durationMs: 150 },
    { startMs: 395, durationMs: 70 },
    { startMs: 600, durationMs: 90 },
  ], state.windows);
  const summary = support.laneTraceSummary(state, longTasks, "all-enabled:idle:idle:0");
  assert.equal(summary.status, "active");
  assert.deepEqual(summary.idle.longTasks, { count: 3, totalMs: 310, maxMs: 150 });
  assert.deepEqual(summary.idle.laneAttributed, { count: 1, totalMs: 150, maxMs: 150, byLane: { "freshness-status-bar": 1 } });
  assert.deepEqual(summary.idle.unattributed, { count: 2, totalMs: 160, maxMs: 90, shortLaneOverlapCount: 1 });
  assert.deepEqual(summary.idle.lanes, {
    "freshness-status-bar": { runs: 1, totalMs: 140, maxMs: 140, over50Ms: 1 },
    "today-marks": { runs: 1, totalMs: 20, maxMs: 20, over50Ms: 0 },
  });
});
