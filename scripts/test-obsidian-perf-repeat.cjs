"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const repeat = require("./run-obsidian-perf-repeat.cjs");

function makeScenario(id) {
  return {
    id,
    enablement: {
      enabledPluginIds: id === "without-metadata-menu-and-copy-chips" ? ["ledger-tools"] : ["ledger-tools", "metadata-menu"],
      absentByDesignIds: ["metadata-menu", "bob-copy-chips"],
    },
    operations: { supported: ["open_today"] },
    measurements: { steadyState: { open_today: { samplesMs: Array(10).fill(12), summary: { count: 10, minMs: 11, medianMs: 12, p95Ms: 14 } } } },
    startup: { coldProcessLaunchMs: 600, rendererReloadToPluginsReadyMs: 250, idleCpuAttribution: [{ selfTimeMs: 2 }] },
    longTasks: { overall: { count: 1 } },
    cpuAttributionByWindow: [{ phase: "steady-state", selfTime: [{ bucket: "plugin:ledger-tools", selfTimeMs: 4 }, { bucket: "unknown", selfTimeMs: 1 }] }],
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

test("repeat CLI requires explicit vault, Bob, Obsidian, and output directory", () => {
  assert.throws(() => repeat.parseArgs([]), /--bob-binary is required/);
  const args = repeat.parseArgs(["-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out", "-f", "2026-12-01"]);
  assert.equal(args.fixtureDate, "2026-12-01");
  assert.throws(() => repeat.parseArgs(["-v", "/vault", "-b", "/bob", "-e", "/obsidian", "-o", "/out", "--fixture-date", "2026-02-30"]), /real date/);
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
