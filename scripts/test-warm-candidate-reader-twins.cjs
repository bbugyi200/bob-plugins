// The warm candidate reader ships as byte-identical source twins in
// bob-navigation-hotkeys and task-status-cycler (snooze-model convention:
// no cross-plugin fragment imports, one tested twin instead).
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const ROOT = path.join(__dirname, "..");
const NAV_TWIN = "089-warm-candidate-reader-twin.js";
const CYCLER_TWIN = "095-warm-candidate-reader-twin.js";
const NAV_EXPORT = "700a-warm-candidate-reader-exports.js";
const CYCLER_EXPORT = "215-warm-candidate-reader-exports.js";

const src = (plugin, name) => path.join(ROOT, "plugins", plugin, "src", name);
const manifest = (plugin) =>
  JSON.parse(fs.readFileSync(src(plugin, "fragments.json"), "utf8"));

test("warm candidate reader source twins are byte-identical", () => {
  const nav = fs.readFileSync(
    src("bob-navigation-hotkeys", NAV_TWIN),
  );
  const cycler = fs.readFileSync(
    src("task-status-cycler", CYCLER_TWIN),
  );
  assert.ok(nav.equals(cycler), "twins match byte for byte");
  assert.ok(nav.length < 1000 * 120, "twin stays well under the fragment cap");
  const lines = nav.toString("utf8").split("\n").length;
  assert.ok(lines <= 1000, `twin is ${lines} lines (cap 1000)`);
});

test("warm candidate reader fragments load before consumers and export after", () => {
  const navFiles = manifest("bob-navigation-hotkeys");
  const cyclerFiles = manifest("task-status-cycler");
  const navTwin = navFiles.indexOf(NAV_TWIN);
  assert.notEqual(navTwin, -1, "nav lists its twin");
  for (const consumer of [
    "427-relation-stage-plugin.js",
    "590-plugin-dependency-stage.js",
  ]) {
    assert.ok(
      navTwin < navFiles.indexOf(consumer),
      `nav twin loads before ${consumer}`,
    );
  }
  assert.ok(
    navTwin < navFiles.indexOf(NAV_EXPORT),
    "nav exports the twin after its definition",
  );
  const cyclerTwin = cyclerFiles.indexOf(CYCLER_TWIN);
  assert.notEqual(cyclerTwin, -1, "cycler lists its twin");
  for (const consumer of [
    "120-plugin-dependency-ids.js",
    "130-plugin-references.js",
    "135-plugin-successors.js",
  ]) {
    assert.ok(
      cyclerTwin < cyclerFiles.indexOf(consumer),
      `cycler twin loads before ${consumer}`,
    );
  }
  assert.ok(
    cyclerTwin < cyclerFiles.indexOf(CYCLER_EXPORT),
    "cycler exports the twin after its definition",
  );
});

test("warm candidate reader twins land verbatim in both built bundles", () => {
  for (const [plugin, twin] of [
    ["bob-navigation-hotkeys", NAV_TWIN],
    ["task-status-cycler", CYCLER_TWIN],
  ]) {
    const source = fs.readFileSync(src(plugin, twin), "utf8");
    const bundle = fs.readFileSync(
      path.join(ROOT, "plugins", plugin, "main.js"),
      "utf8",
    );
    assert.ok(
      bundle.includes(`// ---- src/${twin} ----\n${source}`),
      `${plugin} bundle contains its built twin`,
    );
  }
});

test("both plugins expose the same warm candidate reader surface", () => {
  const { helpers: nav } = require("./navigation-dependencies-stage-harness.cjs");
  const { helpers: cycler } = require("./task-status-cycler-harness.cjs");
  for (const name of [
    "WARM_CANDIDATE_PARALLEL_LIMIT",
    "WARM_CANDIDATE_TWIN_VERSION",
    "warmCandidateNormalizePath",
    "warmCandidateYield",
    "createWarmCandidateReader",
  ]) {
    assert.equal(
      typeof nav[name],
      typeof cycler[name],
      `both twins export ${name} with the same type`,
    );
    assert.ok(nav[name] !== undefined, `nav exports ${name}`);
  }
  assert.equal(nav.WARM_CANDIDATE_PARALLEL_LIMIT, 8);
  assert.equal(
    nav.WARM_CANDIDATE_PARALLEL_LIMIT,
    cycler.WARM_CANDIDATE_PARALLEL_LIMIT,
  );
  assert.equal(
    nav.WARM_CANDIDATE_TWIN_VERSION,
    cycler.WARM_CANDIDATE_TWIN_VERSION,
  );
});
