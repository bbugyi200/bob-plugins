"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { markdownReport, runBenchmark } = require("./dependency-gestures-incremental-benchmark.cjs");

test("synthetic dependency and freshness benchmark records deterministic work counters", async () => {
  const report = await runBenchmark({ samples: 1, unrelatedNotes: 24, freshnessTasks: 160 });
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.fixture.unrelatedNotes, 24);
  assert.equal(report.fixture.connectedGraphTasks, 3);
  assert.equal(report.fixture.freshnessTasks, 160);
  assert.match(report.fixture.fingerprint, /^[a-f0-9]{64}$/u);
  for (const system of ["navigation", "cycler", "freshness"]) {
    for (const phase of ["firstAccess", "repeatAccess", "oneNoteChanges"]) {
      const sample = report.measurements[system][phase];
      assert.equal(sample.timing.count, 1, `${system} ${phase} timing`);
      assert.ok(Number.isFinite(sample.timing.medianMs));
      assert.ok(Number.isFinite(sample.timing.p95Ms));
    }
  }
  // Navigation serves the buffered owner without a disk read (26 of 27
  // notes) and reuses the verified inventory on repeat and unrelated-note
  // changes. Cycler measurements still call readSuccessorColdDocuments, so
  // they scan all 27 notes.
  assert.equal(report.measurements.navigation.firstAccess.bodyReads.max, 26);
  assert.equal(report.measurements.navigation.repeatAccess.bodyReads.max, 0);
  assert.equal(report.measurements.navigation.oneNoteChanges.bodyReads.max, 0);
  assert.equal(report.measurements.cycler.firstAccess.bodyReads.max, 27);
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
