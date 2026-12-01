// Shared drivers for bob-cli's task anatomy fixtures (TA `vectors.json`).
//
// Each runner takes the ledger-tools bundle's exported twin helpers, so the
// vector test and the fixture-copy test drive the same projection bob-cli's
// own tests use (`src/native/task_anatomy/tests.rs`).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const PLUGINS_DIR = path.join(__dirname, "..", "plugins");
const TASK_ANATOMY_FIXTURE_FILES = Object.freeze([
  "README.md",
  "vectors.json",
]);
// bob-cli's canonical fixtures, present when this checkout is a linked repo
// inside a bob-cli workspace.
const CANONICAL_DIR = resolveCanonicalDir();

function isLinkedPluginCheckout() {
  const normalized = path.resolve(__dirname).split(path.sep).join("/");
  return normalized.includes("/sase/repos/linked/");
}

// Walk up from this scripts/ directory looking for bob-cli's canonical
// fixtures. A linked checkout lives under <workspace>/sase/repos/linked/;
// a standalone plugin checkout has no bob-cli tree beside it.
function resolveCanonicalDir() {
  let dir = path.resolve(__dirname);
  for (let i = 0; i < 12; i += 1) {
    const candidate = path.join(dir, "tests", "fixtures", "task_anatomy");
    if (
      TASK_ANATOMY_FIXTURE_FILES.every((name) =>
        fs.existsSync(path.join(candidate, name)),
      )
    ) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function fixtureDir(pluginId) {
  return path.join(PLUGINS_DIR, pluginId, "scripts", "fixtures", "task_anatomy");
}

function readFixture(pluginId, name) {
  return JSON.parse(
    fs.readFileSync(path.join(fixtureDir(pluginId), name), "utf8"),
  );
}

// `source_lines` joined with the case's line ending plus a final one.
function sourceOf(testCase) {
  const ending = testCase.eol === "crlf" ? "\r\n" : "\n";
  return testCase.source_lines.join(ending) + ending;
}

function optionsOf(testCase) {
  const options = {};
  if (typeof testCase.global_filter === "string") {
    options.globalFilter = testCase.global_filter;
  }
  if (typeof testCase.gmail_folder === "string") {
    options.gmailFolder = testCase.gmail_folder;
  }
  return options;
}

// One forest row in the fixture's `expect.rows` shape
// (`src/native/task_anatomy/tests.rs::row_json`).
function rowJson(row) {
  return {
    line: row.line,
    owner: row.owner,
    owner_state: row.ownerState,
    role: row.role,
    kind: row.kind,
    origin: row.origin,
    depth: row.depth,
  };
}

function runAnatomy(helpers, testCase) {
  return helpers
    .taskAnatomyForest(sourceOf(testCase), optionsOf(testCase))
    .map(rowJson);
}

function assertAnatomyCase(helpers, testCase) {
  const id = testCase.id || "?";
  const actual = runAnatomy(helpers, testCase);
  const expected = testCase.expect.rows;
  assert.equal(
    actual.length,
    expected.length,
    `${id} classifies every expected row\nactual: ${JSON.stringify(actual)}\nexpected: ${JSON.stringify(expected)}`,
  );
  for (let index = 0; index < expected.length; index += 1) {
    assert.deepEqual(
      actual[index],
      expected[index],
      `${id} row ${index}: actual ${JSON.stringify(actual[index])} != expected ${JSON.stringify(expected[index])}`,
    );
  }
}

module.exports = {
  CANONICAL_DIR,
  TASK_ANATOMY_FIXTURE_FILES,
  isLinkedPluginCheckout,
  resolveCanonicalDir,
  fixtureDir,
  readFixture,
  sourceOf,
  optionsOf,
  rowJson,
  runAnatomy,
  assertAnatomyCase,
};
