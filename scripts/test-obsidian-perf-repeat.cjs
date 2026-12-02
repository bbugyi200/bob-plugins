"use strict";

const test = require("node:test");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const repeat = require("./run-obsidian-perf-repeat.cjs");

function makeScenario(id) {
  return {
    id,
    enablement: {
      enabledPluginIds: id === "without-metadata-menu-and-copy-chips" ? ["ledger-tools"] : ["ledger-tools", "metadata-menu"],
      loadedPluginIds: id === "without-metadata-menu-and-copy-chips" ? ["ledger-tools"] : ["ledger-tools", "metadata-menu"],
      absentByDesignIds: ["metadata-menu", "bob-copy-chips"],
    },
    operations: { supported: ["open_today"] },
    measurements: {
      firstUsePhase: "first-use",
      firstUseMs: { open_today: 18 },
      steadyState: { open_today: { samplesMs: Array(10).fill(12), summary: { count: 10, minMs: 11, medianMs: 12, p95Ms: 14 } } },
    },
    startup: { coldProcessLaunchMs: 600, rendererReloadToPluginsReadyMs: 250, idleCpuAttribution: [{ selfTimeMs: 2 }], metadataIndexWaitMs: 98000 },
    longTasks: { overall: { count: 1, totalMs: 60, maxMs: 60 }, byWindow: { [`${id}:open_today:steady-state:1`]: { count: 1, totalMs: 12, maxMs: 12 } } },
    cpuAttributionByWindow: [{ operation: `${id}:open_today:steady-state:1`, phase: "steady-state", selfTime: [{ bucket: "plugin:ledger-tools", selfTimeMs: 4 }, { bucket: "unknown", selfTimeMs: 1 }] }],
  };
}

function makeReport() {
  return {
    schemaVersion: 1,
    input: {
      effectiveDay: "2026-12-01",
      fingerprint: "input-sha",
      sourceConfigurationFingerprint: "source-config-sha",
      configurationFingerprint: "config-sha",
      profileFixtureFingerprint: "fixture-sha",
      dataviewPillsEnabled: true,
    },
    provenance: {
      nodeVersion: "v20.19.2",
      obsidianVersion: "1.9.14",
      bobVersion: "1.0.0",
      bobExecutableSha256: "bob-sha",
      pluginSourceSha: "source-sha",
      pluginSourceDirty: true,
      toolSourceSha256: "tool-sha",
      managedBuildHashes: { "ledger-tools": { main: "build-sha" } },
    },
    configuration: { measurementRuns: 10, warmups: 3 },
    scenarios: [
      makeScenario("all-enabled"),
      makeScenario("without-metadata-menu-and-copy-chips"),
      makeScenario("third-party-only"),
    ],
    privacy: { noteTextIncluded: false, noteNamesIncluded: false, absolutePrivatePathsIncluded: false, rawProfilesIncluded: false, errorsIncluded: false },
  };
}

function makeBackgroundReport(runNumber) {
  const report = makeReport();
  const scenario = makeScenario("all-enabled");
  report.profileMode = "background-only";
  report.gestureCoverage = { requested: false, status: "not-requested" };
  report.configuration.measurementRuns = null;
  report.configuration.warmups = null;
  report.input.sourceUnchanged = true;
  report.input.sourceChangedDuringProfile = false;
  scenario.operations = { requested: false, status: "not-requested", supported: [], unsupported: [], samplesPerOperation: null, warmupsPerOperation: null };
  scenario.measurements = { status: "not-requested", steadyState: {} };
  scenario.startup = {
    coldProcessLaunchMs: 100 + runNumber,
    rendererReloadToPluginsReadyMs: 200 + runNumber,
    idleWindowRequestedMs: 70_000,
    idleWindowActualMs: 70_010 + runNumber,
    startupCpuAttribution: [{ selfTimeMs: 10 + runNumber }],
    censusReloadCpuAttribution: [{ selfTimeMs: 20 + runNumber }],
    idleCpuAttribution: [{ selfTimeMs: 30 + runNumber }],
  };
  scenario.longTasks = { supported: true, overall: { count: runNumber, totalMs: runNumber * 12, maxMs: runNumber * 4 } };
  scenario.instrumentation = { incomplete: ["viewPluginFactory"] };
  report.scenarios = [scenario];
  return report;
}

test("repeat CLI requires explicit vault, Bob, Obsidian, and output directory", () => {
  assert.throws(() => repeat.parseArgs([]), /--bob-binary is required/);
  const args = repeat.parseArgs(["-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out", "-f", "2026-12-01"]);
  assert.equal(args.fixtureDate, "2026-12-01");
  assert.throws(() => repeat.parseArgs(["-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out", "--fixture-date", "2026-02-30"]), /real date/);
});

test("background repeat CLI selects five focused samples and a full idle minute", () => {
  const args = repeat.parseArgs(["-g", "-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out", "-f", "2026-12-01"]);
  assert.equal(args.backgroundOnly, true);
  assert.equal(args.fixtureDate, "2026-12-01");
  assert.equal(repeat.BACKGROUND_RUNS, 5);
  assert.equal(repeat.BACKGROUND_IDLE_MS, 70000);
  assert.match(repeat.HELP, /five focused samples/u);
  assert.match(repeat.HELP, /--background-only/u);
  const compared = repeat.parseArgs(["-g", "-p", "/baseline", "-c", "/final", "-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out"]);
  assert.equal(compared.pluginRoot, "/baseline");
  assert.equal(compared.comparePluginRoot, "/final");
  const gestureCompare = repeat.parseArgs(["-c", "/final", "-p", "/baseline", "-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out"]);
  assert.equal(gestureCompare.backgroundOnly, false);
  assert.equal(gestureCompare.pluginRoot, "/baseline");
  assert.equal(gestureCompare.comparePluginRoot, "/final");
  assert.match(repeat.HELP, /one full three-scenario matrix per checkout/u);
  assert.deepEqual(repeat.publishedReportNames(false, true), [
    "obsidian-perf-matrix-baseline.json", "obsidian-perf-matrix-baseline.md",
    "obsidian-perf-matrix-final.json", "obsidian-perf-matrix-final.md",
    "obsidian-perf-matrix-comparison.json", "obsidian-perf-matrix-comparison.md",
  ]);
  const optionNames = [...repeat.HELP.matchAll(/^  -[a-z], --([a-z-]+)/gmu)].map((match) => match[1]);
  assert.deepEqual(optionNames, optionNames.slice().sort());
});

test("repeat identity requires matching source, config, executable, tool, and managed build hashes", () => {
  const first = makeReport();
  const second = makeReport();
  const identity = repeat.assertComparableReports(first, second);
  assert.equal(identity["input.fingerprint"], "input-sha");
  second.provenance.bobExecutableSha256 = "different-bob";
  assert.throws(() => repeat.assertComparableReports(first, second), /bobExecutableSha256/);
});

test("repeat matrices reject incomplete sample coverage and missing privacy assertions", () => {
  const first = makeReport();
  const second = makeReport();
  first.scenarios[0].measurements.steadyState.open_today.samplesMs.pop();
  first.scenarios[0].measurements.steadyState.open_today.summary.count = 9;
  assert.throws(() => repeat.assertComparableReports(first, second), /incomplete samples/);
  const third = makeReport();
  third.privacy.noteTextIncluded = true;
  assert.throws(() => repeat.assertComparableReports(makeReport(), third), /privacy checks/);
});

test("stable-load gate requires consecutive under-limit checks", async () => {
  const readings = [6, 4.9, 4.5, 3.2];
  const result = await repeat.waitForStableLoad({ readLoad: () => readings.shift(), sleep: async () => {}, intervalMs: 0, requiredChecks: 3, maxWaitMs: 500 });
  assert.equal(result.checks, 3);
  await assert.rejects(() => repeat.waitForStableLoad({ readLoad: () => 6, sleep: async () => {}, intervalMs: 1, requiredChecks: 3, maxWaitMs: 0 }), /did not remain/);
});

test("background aggregate records medians, maximum p95, raw samples, identity, and privacy", () => {
  const reports = Array.from({ length: 5 }, (_, index) => makeBackgroundReport(index + 1));
  const frozenInput = { sha256: "frozen-sha", fileCount: 4, bytes: 1000 };
  reports[0].provenance.host = "athena";
  const aggregate = repeat.aggregateBackgroundReports(reports, frozenInput);
  assert.equal(aggregate.sampleCount, 5);
  assert.equal(aggregate.sharedIdentity["provenance.toolSourceSha256"], "tool-sha");
  assert.deepEqual(aggregate.frozenInput, frozenInput);
  assert.deepEqual(aggregate.measurements.coldStartupMs.rawSamples, [101, 102, 103, 104, 105]);
  assert.equal(aggregate.measurements.coldStartupMs.median, 103);
  assert.equal(aggregate.measurements.coldStartupMs.p95, 105);
  assert.match(aggregate.measurements.coldStartupMs.p95Definition, /maximum/u);
  assert.deepEqual(aggregate.measurements.idleCpuSelfTimeMs.rawSamples, [31, 32, 33, 34, 35]);
  assert.deepEqual(aggregate.measurements.longTaskCount.rawSamples, [1, 2, 3, 4, 5]);
  assert.equal(aggregate.measurements.idleCpuMsPerActualSecond.sampleCount, 5);
  assert.equal(Object.values(aggregate.privacy).every((value) => value === false), true);
  const markdown = repeat.backgroundMarkdown(aggregate);
  assert.match(markdown, /P95 uses nearest rank; with five samples it is the maximum/u);
  assert.match(markdown, /Gesture measurements were not requested/u);
  assert.match(markdown, /101, 102, 103, 104, 105/u);
  assert.match(markdown, /main\.js SHA-256/u);
  assert.doesNotThrow(() => repeat.assertNoPrivateData(JSON.stringify(aggregate) + markdown, ["/private/vault", "SENTINEL_PRIVATE_NOTE_TEXT"]));
});

test("matched background comparison shares frozen input and reports median change", () => {
  const baselineReports = Array.from({ length: 5 }, (_, index) => makeBackgroundReport(index + 1));
  const finalReports = Array.from({ length: 5 }, (_, index) => {
    const report = makeBackgroundReport(index + 1);
    report.provenance.pluginSourceSha = "final-sha";
    report.scenarios[0].startup.coldProcessLaunchMs = 50 + index;
    return report;
  });
  const frozenInput = { sha256: "frozen-sha", fileCount: 4, bytes: 1000 };
  const baseline = repeat.aggregateBackgroundReports(baselineReports, frozenInput);
  const final = repeat.aggregateBackgroundReports(finalReports, frozenInput);
  const comparison = repeat.backgroundComparisonReport(baseline, final);
  assert.equal(comparison.baselinePluginSha, "source-sha");
  assert.equal(comparison.finalPluginSha, "final-sha");
  assert.equal(comparison.measurements.coldStartupMs.medianDeltaPercent, -49.51);
  assert.equal(comparison.operationBudgets.oneSharedMinuteTimer, true);
  const markdown = repeat.backgroundComparisonMarkdown(comparison);
  assert.match(markdown, /Plugin background matched comparison/u);
  assert.match(markdown, /Deterministic operation budgets/u);
  assert.match(markdown, /source-sha/u);
  assert.equal(repeat.pluginSelfTime([{ bucket: "plugin:bob-ledger-tools", selfTimeMs: 4 }, { bucket: "unknown", selfTimeMs: 1 }], "bob-ledger-tools"), 4);
});

test("background comparison rejects incomplete, mismatched, or gesture-bearing samples", () => {
  const reports = Array.from({ length: 5 }, (_, index) => makeBackgroundReport(index + 1));
  assert.throws(() => repeat.assertComparableBackgroundReports(reports.slice(0, 4)), /exactly 5 samples/u);
  const mismatch = reports.map((report) => structuredClone(report));
  mismatch[2].provenance.toolSourceSha256 = "different-tool";
  assert.throws(() => repeat.assertComparableBackgroundReports(mismatch), /do not share provenance/u);
  const gestures = reports.map((report) => structuredClone(report));
  gestures[0].scenarios[0].operations.status = "completed";
  assert.throws(() => repeat.assertComparableBackgroundReports(gestures), /contains gesture coverage/u);
});

test("repeat cleanup reaps child processes and removes its marked private root", async (t) => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  await new Promise((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
  assert.equal(await repeat.stopChild(child), null);
  assert.ok(child.exitCode !== null || child.signalCode !== null);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bob-obsidian-perf-repeat-"));
  fs.chmodSync(root, 0o700);
  fs.writeFileSync(path.join(root, ".bob-obsidian-perf-repeat-owned"), "1\n", { mode: 0o600 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(repeat.cleanupPrivateRoot(root), null);
  assert.equal(fs.existsSync(root), false);
});

test("comparison summary records median changes and sanitized scans reject private markers", () => {
  const first = makeReport();
  const second = makeReport();
  second.scenarios[0].measurements.steadyState.open_today.summary.medianMs = 15;
  const rows = repeat.comparisonSummary(first, second);
  assert.equal(rows[0].medianDeltaPercent, 25);
  const markdown = repeat.comparisonMarkdown(repeat.identityFor(first), rows, [{ runLabel: "Run 1", report: first }, { runLabel: "Run 2", report: second }]);
  assert.match(markdown, /Actual ablation/u);
  assert.match(markdown, /metadata-menu/u);
  assert.match(markdown, /unknown 20\.0%/u);
  assert.doesNotThrow(() => repeat.assertNoPrivateData("safe summary", ["/private/vault"]));
  assert.throws(() => repeat.assertNoPrivateData("contains /private/vault", ["/private/vault"]), /private path/);
});

test("matched gesture comparison allows plugin SHA drift and reports first use, Long Tasks, and index wait", () => {
  const baseline = makeReport();
  const final = makeReport();
  final.provenance.pluginSourceSha = "final-sha";
  final.provenance.managedBuildHashes = { "ledger-tools": { main: "final-build-sha" } };
  final.scenarios[0].measurements.firstUseMs.open_today = 24;
  final.scenarios[0].measurements.steadyState.open_today.summary.medianMs = 15;
  final.scenarios[0].measurements.steadyState.open_today.summary.p95Ms = 18;
  final.scenarios[0].startup.metadataIndexWaitMs = 88000;
  final.scenarios[0].enablement.enabledPluginIds = ["ledger-tools", "metadata-menu", "bob-chips"];
  final.scenarios[0].enablement.loadedPluginIds = ["ledger-tools", "metadata-menu", "bob-chips"];
  const comparison = repeat.matrixComparisonReport(baseline, final);
  assert.equal(comparison.baselinePluginSha, "source-sha");
  assert.equal(comparison.finalPluginSha, "final-sha");
  assert.equal(comparison.scenarios[0].operations[0].firstUseMs.deltaPercent, 33.33);
  assert.equal(comparison.scenarios[0].operations[0].medianMs.deltaPercent, 25);
  assert.equal(comparison.scenarios[0].operations[0].p95Ms.deltaPercent, 28.57);
  assert.equal(comparison.scenarios[0].operations[0].longTasks.baseline.count, 1);
  assert.equal(comparison.scenarios[0].operations[0].cpu.baseline.unknownFraction, 0.2);
  assert.equal(comparison.scenarios[0].metadataIndexWaitMs.baseline, 98000);
  assert.equal(comparison.scenarios[0].metadataIndexWaitMs.final, 88000);
  assert.deepEqual(comparison.pluginSetDifference[0].enabled.added, ["bob-chips"]);
  const markdown = repeat.matrixComparisonMarkdown(comparison);
  assert.match(markdown, /matched gesture comparison/u);
  assert.match(markdown, /First use baseline/u);
  assert.match(markdown, /metadataIndexWaitMs/u);
  assert.match(markdown, /never infers a speedup from the ablation/u);
  assert.match(markdown, /bob-chips/u);
  assert.match(markdown, /unknown 20\.0%/u);
  assert.doesNotThrow(() => repeat.assertNoPrivateData(JSON.stringify(comparison) + markdown, ["/private/vault"]));
  final.provenance.bobExecutableSha256 = "different-bob";
  assert.throws(() => repeat.assertComparableMatchedReports(baseline, final), /bobExecutableSha256/u);
  const incomplete = makeReport();
  incomplete.provenance.pluginSourceSha = "final-sha";
  incomplete.scenarios[0].measurements.steadyState.open_today.samplesMs.pop();
  incomplete.scenarios[0].measurements.steadyState.open_today.summary.count = 9;
  assert.throws(() => repeat.assertComparableMatchedReports(baseline, incomplete), /incomplete samples/u);
});
