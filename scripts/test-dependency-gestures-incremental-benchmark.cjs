"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { markdownReport, runBenchmark } = require("./dependency-gestures-incremental-benchmark.cjs");

test("synthetic dependency and freshness benchmark records deterministic work counters", async () => {
  const report = await runBenchmark({ samples: 1, unrelatedNotes: 24, freshnessTasks: 160 });
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.fixture.unrelatedNotes, 24);
  assert.equal(report.fixture.connectedGraphTasks, 3);
  assert.equal(report.fixture.freshnessTasks, 160);
  assert.match(report.fixture.fingerprint, /^[a-f0-9]{64}$/u);
  for (const system of ["navigation", "cyclerWarm", "freshness"]) {
    for (const phase of ["firstAccess", "repeatAccess", "oneNoteChanges"]) {
      const sample = report.measurements[system][phase];
      assert.equal(sample.timing.count, 1, `${system} ${phase} timing`);
      assert.ok(Number.isFinite(sample.timing.medianMs));
      assert.ok(Number.isFinite(sample.timing.p95Ms));
    }
  }
  // Navigation overlays the buffered owner and invalidates just the changed
  // note through a vault modify event. Cycler warm discovery verifies all
  // 27 eligible notes, then reads the dependent note for block-ID minting.
  assert.equal(report.measurements.navigation.firstAccess.bodyReads.max, 26);
  assert.equal(report.measurements.navigation.firstAccess.uniqueBodyPaths.max, 26);
  assert.equal(report.measurements.navigation.repeatAccess.bodyReads.max, 0);
  assert.equal(report.measurements.navigation.oneNoteChanges.bodyReads.max, 1);
  assert.equal(report.measurements.cyclerWarm.firstAccess.bodyReads.max, 28);
  assert.equal(report.measurements.cyclerWarm.firstAccess.uniqueBodyPaths.max, 27);
  assert.ok(report.measurements.cyclerWarm.firstAccess.peakConcurrentReads > 1);
  assert.ok(report.measurements.cyclerWarm.firstAccess.peakConcurrentReads <= 8);
  assert.equal(report.measurements.cyclerWarm.firstAccess.poolWarm, true);
  assert.equal(report.measurements.cyclerWarm.repeatAccess.bodyReads.max, 1);
  assert.equal(report.measurements.cyclerWarm.repeatAccess.uniqueBodyPaths.max, 1);
  assert.equal(report.measurements.cyclerWarm.repeatAccess.poolWarm, true);
  assert.equal(report.measurements.cyclerWarm.oneNoteChanges.bodyReads.max, 2);
  assert.equal(
    report.measurements.cyclerWarm.oneNoteChanges.bodyReads.max,
    report.measurements.cyclerWarm.repeatAccess.bodyReads.max + 1,
  );
  assert.equal(report.measurements.cyclerWarm.oneNoteChanges.poolWarm, true);
  assert.equal(report.measurements.cyclerColdFallback.fullScan.bodyReads.max, 27);
  assert.equal(report.measurements.cyclerColdFallback.fullScan.uniqueBodyPaths.max, 27);
  assert.equal(report.measurements.cyclerColdFallback.fullScan.peakConcurrentReads, 1);
  assert.equal(report.measurements.freshness.firstAccess.rowAdaptations.max, 160);
  assert.equal(report.measurements.freshness.firstAccess.freshnessEvaluations.max, 160);
  assert.equal(report.measurements.freshness.repeatAccess.rowAdaptations.max, 0);
  assert.equal(report.measurements.freshness.repeatAccess.freshnessEvaluations.max, 0);
  assert.ok(report.measurements.freshness.oneNoteChanges.rowAdaptations.max > 0);
  assert.ok(report.measurements.freshness.oneNoteChanges.rowAdaptations.max <= 80);
  assert.ok(report.measurements.freshness.oneNoteChanges.freshnessEvaluations.max > 0);
  assert.ok(report.measurements.freshness.oneNoteChanges.freshnessEvaluations.max <= 80);
  assert.match(markdownReport(report), /Counters are test-harness instrumentation/u);
});
