#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { performance } = require("node:perf_hooks");

const repoRoot = path.resolve(__dirname, "..");
const counters = { rowAdaptations: 0, freshnessEvaluations: 0 };
const restoreFreshnessCounterInstrumentation = installFreshnessCounters();

const ledger = require("./ledger-tools-harness.cjs");
const navigation = require("./navigation-dependencies-stage-harness.cjs");
const cycler = require("./task-status-cycler-harness.cjs");
restoreFreshnessCounterInstrumentation();

function installFreshnessCounters() {
  const ledgerPath = path.resolve(repoRoot, "plugins/bob-ledger-tools/main.js");
  const original = Module._extensions[".js"];
  Module._extensions[".js"] = function instrumentLedgerMain(module, filename) {
    if (path.resolve(filename) !== ledgerPath) return original(module, filename);
    let source = fs.readFileSync(filename, "utf8");
    const targets = [
      ["function freshnessRowFromTask(task, index, context) {", "rowAdaptations"],
      ["function freshnessEvaluate(row, todayText, config) {", "freshnessEvaluations"],
    ];
    for (const [signature, counter] of targets) {
      if (!source.includes(signature)) throw new Error(`benchmark instrumentation could not find ${counter}`);
      source = source.replace(signature, `${signature}\n  if (globalThis.__bobDependencyBaselineCounters) globalThis.__bobDependencyBaselineCounters.${counter} += 1;`);
    }
    module._compile(source, filename);
  };
  return () => { Module._extensions[".js"] = original; };
}

function graphNotes(unrelatedCount) {
  const notes = {
    "Owner.md": [
      "- [?] #task Owner [dependsOn:: Prerequisite__prerequisite] ^owner",
      "  - ⛓️ **DEPENDS ON:** [[Prerequisite#^prerequisite]]",
    ].join("\n"),
    "Prerequisite.md": "- [ ] #task Prerequisite ^prerequisite\n",
    "Dependent.md": [
      "- [ ] #task Dependent [dependsOn:: Owner__owner] ^dependent",
      "  - ⛓️ **DEPENDS ON:** [[Owner#^owner]]",
    ].join("\n"),
  };
  for (let index = 0; index < unrelatedCount; index += 1) {
    notes[`notes/unrelated-${String(index).padStart(4, "0")}.md`] = `Unrelated prose record ${index}.\n`;
  }
  return notes;
}

function freshnessTasks(count, noteTaskCount = 80) {
  return Array.from({ length: count }, (_, index) => {
    const pathIndex = Math.floor(index / noteTaskCount);
    return ledger.makeFreshnessTask({
      path: `freshness/note-${String(pathIndex).padStart(4, "0")}.md`,
      lineNumber: index % noteTaskCount,
      description: `Synthetic task ${index}`,
      originalMarkdown: `- [ ] #task Synthetic task ${index}`,
      status: { type: "TODO", name: "Ready", symbol: " " },
      tags: ["#task"],
      isBlocked: () => false,
    });
  });
}

function monitorReads(vault) {
  const originalRead = vault.cachedRead.bind(vault);
  const stats = { bodyReads: 0, bodyPaths: new Set(), inFlight: 0, peakConcurrentReads: 0 };
  vault.cachedRead = async (file) => {
    stats.bodyReads += 1;
    if (file && file.path) stats.bodyPaths.add(file.path);
    stats.inFlight += 1;
    stats.peakConcurrentReads = Math.max(stats.peakConcurrentReads, stats.inFlight);
    try {
      await Promise.resolve();
      return await originalRead(file);
    } finally {
      stats.inFlight -= 1;
    }
  };
  return stats;
}

function addModifyEvents(vault, writeFallback = null) {
  const listeners = new Map();
  vault.on = (eventName, callback) => {
    const refs = listeners.get(eventName) || new Set();
    const ref = { eventName, callback };
    refs.add(ref);
    listeners.set(eventName, refs);
    return ref;
  };
  vault.offref = (ref) => {
    const refs = listeners.get(ref && ref.eventName);
    if (refs) refs.delete(ref);
  };
  vault.trigger = (eventName, ...args) => {
    for (const ref of listeners.get(eventName) || []) {
      ref.callback(...args);
    }
  };
  const originalModify = typeof vault.modify === "function"
    ? vault.modify.bind(vault)
    : null;
  vault.modify = async (file, text) => {
    if (originalModify) await originalModify(file, text);
    else if (writeFallback) await writeFallback(file, text);
    else throw new Error("benchmark vault has no note writer");
    vault.trigger("modify", file);
  };
  return vault.modify;
}

function navigationHarness(notes) {
  const { plugin, store } = navigation.stubPlugin(notes);
  const modify = addModifyEvents(plugin.app.vault, (file, text) => {
    store.set(file.path, text);
  });
  const reads = monitorReads(plugin.app.vault);
  const owner = notes["Owner.md"];
  plugin.collectStageBufferNotes = () => new Map([["Owner.md", owner]]);
  plugin.readStageTasksCache = () => ({ ready: false, tasks: [] });
  const editor = new navigation.TransactionEditor(owner, { line: 0, ch: 0 });
  const modal = navigation.stubStageModal(plugin, editor, "Owner.md", 0);
  modal.selectedPropertyItem = { property: { name: "dependsOn", values: "local_task_id" } };
  let pending = null;
  const originalRefresh = plugin.refreshVaultDependencyStage.bind(plugin);
  plugin.refreshVaultDependencyStage = (targetModal, stage) => {
    pending = originalRefresh(targetModal, stage);
    return pending;
  };
  const open = async () => {
    modal.showValueStage(modal.selectedPropertyItem);
    await pending;
    return modal.vaultStage;
  };
  const refresh = async () => {
    pending = plugin.refreshVaultDependencyStage(modal, modal.vaultStage);
    await pending;
    return modal.vaultStage;
  };
  return { modal, modify, open, plugin, reads, refresh, store };
}

function cyclerHarness(notes) {
  const appHarness = cycler.createInMemoryObsidianApp(notes);
  const plugin = new cycler.TaskStatusCyclerPlugin();
  plugin.app = appHarness.app;
  const modify = addModifyEvents(plugin.app.vault);
  const reads = monitorReads(plugin.app.vault);
  return {
    appHarness,
    modify,
    plugin,
    reads,
    warm: async () => plugin.buildSuccessorPool(
      new Set(["Owner__owner"]),
      {},
      new Map(),
    ),
    coldFallback: async () => plugin.readSuccessorColdDocuments({}, new Map()),
  };
}

function resetCounters() {
  counters.rowAdaptations = 0;
  counters.freshnessEvaluations = 0;
}

function countSnapshot() {
  return {
    freshnessEvaluations: counters.freshnessEvaluations,
    rowAdaptations: counters.rowAdaptations,
  };
}

function percentileSummary(values) {
  const sorted = values.slice().sort((left, right) => left - right);
  const nearest = (p) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return {
    count: values.length,
    minMs: Number(sorted[0].toFixed(3)),
    medianMs: Number(median.toFixed(3)),
    p95Ms: Number(nearest(0.95).toFixed(3)),
    maxMs: Number(sorted.at(-1).toFixed(3)),
  };
}

async function measured(fn) {
  const start = performance.now();
  const result = await fn();
  return { durationMs: performance.now() - start, result };
}

function runAccess(harness) {
  if (harness.open) return harness.open();
  if (harness.warm) return harness.warm();
  return harness.scan();
}

async function readPassBenchmark(createHarness, notes, samples) {
  const firstAccess = [];
  for (let index = 0; index < samples; index += 1) {
    const harness = createHarness(notes);
    const outcome = await measured(() => runAccess(harness));
    firstAccess.push({ durationMs: outcome.durationMs, bodyReads: harness.reads.bodyReads, uniqueBodyPaths: harness.reads.bodyPaths.size, peakConcurrentReads: harness.reads.peakConcurrentReads, ...(typeof outcome.result?.warm === "boolean" ? { poolWarm: outcome.result.warm } : {}) });
  }

  const repeatHarness = createHarness(notes);
  await runAccess(repeatHarness);
  const repeatAccess = [];
  for (let index = 0; index < samples; index += 1) {
    repeatHarness.reads.bodyReads = 0;
    repeatHarness.reads.bodyPaths.clear();
    repeatHarness.reads.peakConcurrentReads = 0;
    const outcome = await measured(() => repeatHarness.refresh ? repeatHarness.refresh() : runAccess(repeatHarness));
    repeatAccess.push({ durationMs: outcome.durationMs, bodyReads: repeatHarness.reads.bodyReads, uniqueBodyPaths: repeatHarness.reads.bodyPaths.size, peakConcurrentReads: repeatHarness.reads.peakConcurrentReads, ...(typeof outcome.result?.warm === "boolean" ? { poolWarm: outcome.result.warm } : {}) });
  }

  const changedHarness = createHarness(notes);
  await runAccess(changedHarness);
  const oneNoteChanges = [];
  for (let index = 0; index < samples; index += 1) {
    const changedPath = "notes/unrelated-0000.md";
    const revisedText = `Changed unrelated prose record ${index}.\n`;
    await changedHarness.modify({ path: changedPath }, revisedText);
    changedHarness.reads.bodyReads = 0;
    changedHarness.reads.bodyPaths.clear();
    changedHarness.reads.peakConcurrentReads = 0;
    const outcome = await measured(() => changedHarness.refresh ? changedHarness.refresh() : runAccess(changedHarness));
    oneNoteChanges.push({ durationMs: outcome.durationMs, bodyReads: changedHarness.reads.bodyReads, uniqueBodyPaths: changedHarness.reads.bodyPaths.size, peakConcurrentReads: changedHarness.reads.peakConcurrentReads, ...(typeof outcome.result?.warm === "boolean" ? { poolWarm: outcome.result.warm } : {}) });
  }
  return { firstAccess, repeatAccess, oneNoteChanges };
}

async function coldFallbackBenchmark(createHarness, notes, samples) {
  const observations = [];
  for (let index = 0; index < samples; index += 1) {
    const harness = createHarness(notes);
    const outcome = await measured(() => harness.coldFallback());
    observations.push({
      durationMs: outcome.durationMs,
      bodyReads: harness.reads.bodyReads,
      uniqueBodyPaths: harness.reads.bodyPaths.size,
      peakConcurrentReads: harness.reads.peakConcurrentReads,
    });
  }
  return observations;
}

function summarizeReadPhase(samples) {
  return {
    timing: percentileSummary(samples.map((sample) => sample.durationMs)),
    bodyReads: { min: Math.min(...samples.map((sample) => sample.bodyReads)), max: Math.max(...samples.map((sample) => sample.bodyReads)) },
    uniqueBodyPaths: { min: Math.min(...samples.map((sample) => sample.uniqueBodyPaths)), max: Math.max(...samples.map((sample) => sample.uniqueBodyPaths)) },
    peakConcurrentReads: Math.max(...samples.map((sample) => sample.peakConcurrentReads)),
    ...(samples.some((sample) => typeof sample.poolWarm === "boolean")
      ? { poolWarm: samples.every((sample) => sample.poolWarm === true) }
      : {}),
  };
}

function createFreshnessHarness(count) {
  const tasks = freshnessTasks(count);
  const plugin = new ledger.LedgerToolsPlugin(ledger.makeFreshnessApp({ tasks }), {});
  plugin.onload();
  return { plugin, tasks };
}

function readFreshnessProjections(plugin) {
  const api = plugin.api && plugin.api.freshness;
  if (!api) throw new Error("freshness public API did not load");
  const queue = api.queue();
  const counts = api.counts();
  const lints = api.lints();
  return { queueRows: Array.isArray(queue) ? queue.length : 0, countKeys: Object.keys(counts || {}).length, lintCount: Array.isArray(lints) ? lints.length : 0 };
}

function measureFreshnessPhase(plugin, samples, prepare = null) {
  const observations = [];
  for (let index = 0; index < samples; index += 1) {
    if (prepare) prepare(index);
    resetCounters();
    const start = performance.now();
    const projections = readFreshnessProjections(plugin);
    const durationMs = performance.now() - start;
    observations.push({ durationMs, ...countSnapshot(), queueRows: projections.queueRows, lintCount: projections.lintCount });
  }
  return observations;
}

function summarizeFreshnessPhase(samples) {
  return {
    timing: percentileSummary(samples.map((sample) => sample.durationMs)),
    rowAdaptations: { min: Math.min(...samples.map((sample) => sample.rowAdaptations)), max: Math.max(...samples.map((sample) => sample.rowAdaptations)) },
    freshnessEvaluations: { min: Math.min(...samples.map((sample) => sample.freshnessEvaluations)), max: Math.max(...samples.map((sample) => sample.freshnessEvaluations)) },
    outputRows: samples[0] ? samples[0].queueRows : 0,
  };
}

function runFreshnessBenchmark(count, samples) {
  const firstAccess = [];
  for (let index = 0; index < samples; index += 1) {
    const { plugin } = ledger.withMissingConfig(() => createFreshnessHarness(count));
    firstAccess.push(...measureFreshnessPhase(plugin, 1));
    plugin.onunload();
  }

  const repeatHarness = ledger.withMissingConfig(() => createFreshnessHarness(count));
  readFreshnessProjections(repeatHarness.plugin);
  const repeatAccess = measureFreshnessPhase(repeatHarness.plugin, samples);

  const changedHarness = ledger.withMissingConfig(() => createFreshnessHarness(count));
  readFreshnessProjections(changedHarness.plugin);
  let changed = false;
  const oneNoteChanges = measureFreshnessPhase(changedHarness.plugin, samples, (index) => {
    if (changed) {
      const task = changedHarness.tasks[0];
      task.description = `Synthetic task changed ${index}`;
      task.originalMarkdown = `- [ ] #task Synthetic task changed ${index}`;
    } else {
      const task = changedHarness.tasks[0];
      task.description = "Synthetic task changed";
      task.originalMarkdown = "- [ ] #task Synthetic task changed";
      changed = true;
    }
    changedHarness.plugin.freshnessTasksGen = (changedHarness.plugin.freshnessTasksGen || 0) + 1;
  });
  repeatHarness.plugin.onunload();
  changedHarness.plugin.onunload();
  return { firstAccess, repeatAccess, oneNoteChanges };
}

async function runBenchmark(options = {}) {
  globalThis.__bobDependencyBaselineCounters = counters;
  try {
    const samples = Number.isInteger(options.samples) && options.samples > 0 ? options.samples : 10;
    const unrelatedNotes = Number.isInteger(options.unrelatedNotes) && options.unrelatedNotes > 0 ? options.unrelatedNotes : 1200;
    const taskCount = Number.isInteger(options.freshnessTasks) && options.freshnessTasks > 0 ? options.freshnessTasks : 12000;
    const notes = graphNotes(unrelatedNotes);
    const fixtureFingerprint = crypto.createHash("sha256").update(JSON.stringify({ unrelatedNotes, connectedGraph: Object.keys(notes).filter((path) => ["Owner.md", "Prerequisite.md", "Dependent.md"].includes(path)), freshnessTasks: taskCount })).digest("hex");
    const navigationResults = await readPassBenchmark(navigationHarness, notes, samples);
    const cyclerResults = await readPassBenchmark(cyclerHarness, notes, samples);
    const cyclerColdFallback = await coldFallbackBenchmark(cyclerHarness, notes, samples);
    const freshnessResults = runFreshnessBenchmark(taskCount, samples);
    return {
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      host: os.hostname(),
      provenance: {
        pluginSourceSha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
        pluginSourceTreeDirty: execFileSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).trim().length > 0,
        command: `node scripts/dependency-gestures-incremental-benchmark.cjs --samples ${samples}`,
        counterInstrumentation: "test harness only; no plugin API changes",
      },
      fixture: { unrelatedNotes, connectedGraphNotes: 3, connectedGraphTasks: 3, freshnessTasks: taskCount, freshnessNoteCount: Math.ceil(taskCount / 80), fingerprint: fixtureFingerprint },
      measurements: {
        navigation: Object.fromEntries(Object.entries(navigationResults).map(([phase, values]) => [phase, summarizeReadPhase(values)])),
        cyclerWarm: Object.fromEntries(Object.entries(cyclerResults).map(([phase, values]) => [phase, summarizeReadPhase(values)])),
        cyclerColdFallback: { fullScan: summarizeReadPhase(cyclerColdFallback) },
        freshness: Object.fromEntries(Object.entries(freshnessResults).map(([phase, values]) => [phase, summarizeFreshnessPhase(values)])),
      },
    };
  } finally {
    delete globalThis.__bobDependencyBaselineCounters;
  }
}

function markdownReport(report) {
  const rows = [
    "# Dependency gesture and freshness synthetic baseline",
    "",
    `Generated ${report.generatedAt} on ${report.host}; fixture ${report.fixture.fingerprint}.`,
    "",
    `Fixture: ${report.fixture.unrelatedNotes} unrelated notes, ${report.fixture.connectedGraphTasks} connected tasks, ${report.fixture.freshnessTasks} freshness rows.`,
    "",
    "| System | Phase | Median ms | p95 ms | Body reads | Peak concurrent reads | Row adaptations | Evaluations |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const system of ["navigation", "cyclerWarm", "cyclerColdFallback", "freshness"]) {
    for (const [phase, value] of Object.entries(report.measurements[system])) {
      rows.push(`| ${system} | ${phase} | ${value.timing.medianMs} | ${value.timing.p95Ms} | ${value.bodyReads?.max ?? "—"} | ${value.peakConcurrentReads ?? "—"} | ${value.rowAdaptations?.max ?? "—"} | ${value.freshnessEvaluations?.max ?? "—"} |`);
    }
  }
  rows.push("", "Counters are test-harness instrumentation around production methods; the plugin API is unchanged.", "");
  return rows.join("\n");
}

function parseArgs(argv) {
  const options = { output: null, samples: 10 };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--output") options.output = path.resolve(argv[++index] || "");
    else if (argv[index] === "--samples") options.samples = Number(argv[++index]);
    else throw new Error(`unknown option ${argv[index]}`);
  }
  if (!Number.isInteger(options.samples) || options.samples < 1) throw new Error("--samples must be a positive integer");
  return options;
}

if (require.main === module) {
  runBenchmark(parseArgs(process.argv.slice(2))).then((report) => {
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = `${markdownReport(report)}\n`;
    if (process.argv.includes("--output")) {
      const output = parseArgs(process.argv.slice(2)).output;
      fs.writeFileSync(output, json, { mode: 0o600 });
      fs.writeFileSync(output.replace(/\.json$/iu, ".md"), markdown, { mode: 0o600 });
      process.stdout.write(`${output}\n`);
    } else {
      process.stdout.write(json);
    }
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { markdownReport, runBenchmark };
