// Task anatomy forest vector test (bob-cli-sq.4 pure-twin).
//
// Runs every canonical TA vector through the built bob-ledger-tools bundle,
// asserting the same row projection bob-cli's own tests use
// (`src/native/task_anatomy/tests.rs`). The canonical contract is bob-cli's
// `tests/fixtures/task_anatomy/vectors.json`; the bundle copy must stay
// byte-identical (see test-ledger-tools-task-anatomy-copies.cjs).
const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const {
  readFixture,
  assertAnatomyCase,
} = require("./task-anatomy-vectors.cjs");

const originalLoad = Module._load;
Module._load = function loadWithObsidianStubs(request, parent, isMain) {
  if (request === "obsidian") {
    class EmptyClass {}
    return {
      MarkdownRenderChild: EmptyClass,
      MarkdownView: EmptyClass,
      Notice: EmptyClass,
      Plugin: EmptyClass,
      normalizePath: (value) => value,
      parseYaml: () => ({}),
    };
  }
  if (request === "@codemirror/state") {
    return { Prec: { highest: (value) => value } };
  }
  if (request === "@codemirror/view") {
    return {
      EditorView: class EditorView {},
      keymap: { of: (value) => value },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
const { helpers } = LedgerToolsPlugin;
Module._load = originalLoad;

const vectors = readFixture("bob-ledger-tools", "vectors.json");

test("anatomy vectors pin every TA case", () => {
  assert.equal(vectors.schema_version, 1, "anatomy vectors version");
  assert.ok(
    vectors.cases.length > 0,
    "the shared vector set is nonempty",
  );
  for (const [index, testCase] of vectors.cases.entries()) {
    assert.equal(
      testCase.id,
      `TA${index + 1}`,
      "vector ids run TA1.. without renumbering",
    );
    assertAnatomyCase(helpers, testCase);
  }
});

test("anatomy helpers are exported for tests", () => {
  for (const name of ["taskAnatomyForest", "taskAnatomyForestForDoc"]) {
    assert.equal(typeof helpers[name], "function", `${name} is exported`);
  }
});

test("anatomy forest never throws and filters without tasks", () => {
  for (const bad of [null, undefined, 42, {}, ""]) {
    assert.deepEqual(
      helpers.taskAnatomyForest(bad),
      [],
      `taskAnatomyForest(${JSON.stringify(bad)}) is an empty forest`,
    );
  }
  assert.deepEqual(
    helpers.taskAnatomyForestForDoc(null),
    [],
    "taskAnatomyForestForDoc(null) is an empty forest",
  );
  assert.deepEqual(
    helpers.taskAnatomyForestForDoc("- just a note\n"),
    [],
    "a note without the task filter has no rows",
  );
});

test("anatomy document forest caches per document", () => {
  let reads = 0;
  const doc = {
    toString() {
      reads += 1;
      return "- [ ] #task Hi ^hi\n\t- note\n";
    },
  };
  const first = helpers.taskAnatomyForestForDoc(doc);
  assert.equal(first.length, 1, "one row under the task");
  const afterFirst = reads;
  assert.equal(
    helpers.taskAnatomyForestForDoc(doc),
    first,
    "the same document object reuses its forest",
  );
  assert.equal(reads, afterFirst, "unchanged documents do not re-serialize");
});
