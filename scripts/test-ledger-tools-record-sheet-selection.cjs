"use strict";

// Unit tests for the record-sheet pure-selection gate (phase card-hosts):
// cursor motion rebuilds record-sheet decorations only when it crosses the
// walk-line reveal boundary. Every other selection update reuses the cached
// decorations without materializing the document or rebuilding the card
// model. Document, viewport, path, and refresh-effect changes rebuild
// through the shared host predicate, never through this gate.

const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");

const originalLoad = Module._load;
Module._load = function loadWithStubs(request, parent, isMain) {
  if (request === "obsidian") return {
    MarkdownView: class {}, Notice: class {}, Plugin: class {},
    Platform: { isDesktopApp: true }, normalizePath: (value) => value, parseYaml: () => ({}),
  };
  if (request === "@codemirror/state") return {};
  if (request === "@codemirror/view") return {};
  return originalLoad.call(this, request, parent, isMain);
};
const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
Module._load = originalLoad;

const { recordSheetSelectionNeedsRebuild } = LedgerToolsPlugin.helpers;
assert.equal(typeof recordSheetSelectionNeedsRebuild, "function",
  "record-sheet selection gate must be exported for tests");

const WALK = { from: 100, to: 120 };

function fakePlugin(livePath, cache) {
  return {
    recordSheetEditorCache: cache,
    recordSheetLivePath: () => livePath,
  };
}

// The fake state carries a selection but deliberately no document: the gate
// must never materialize full text, so any doc read would throw here.
function fakeView(livePath, ranges) {
  return { __livePath: livePath, state: { selection: { ranges } }, dom: {} };
}

function selectionUpdate(view, overrides = {}) {
  return {
    view,
    state: view.state,
    selectionSet: true,
    docChanged: false,
    viewportChanged: false,
    transactions: [],
    ...overrides,
  };
}

function seedCache(cache, view, entry) {
  cache.set(view, {
    path: view.__livePath,
    signature: "sig",
    anchor: 0,
    decorations: { cached: true },
    slotted: false,
    walkFrom: WALK.from,
    walkTo: WALK.to,
    reveal: false,
    ...entry,
  });
}

test("non-selection updates never rebuild through the gate", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", []);
  seedCache(cache, view, {});
  assert.equal(recordSheetSelectionNeedsRebuild(view, null, plugin), false);
  assert.equal(recordSheetSelectionNeedsRebuild(view, undefined, plugin), false);
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view, { selectionSet: false }), plugin), false);
  assert.equal(
    recordSheetSelectionNeedsRebuild(view, selectionUpdate(view, { viewportChanged: true }), plugin),
    false,
    "viewport changes rebuild through the host predicate, not the gate",
  );
  assert.equal(
    recordSheetSelectionNeedsRebuild(view, selectionUpdate(view, { docChanged: true }), plugin),
    false,
    "document changes rebuild through the host predicate, not the gate",
  );
});

test("selection without a usable cache rebuilds", () => {
  const plugin = fakePlugin("a.md", new Map());
  const view = fakeView("a.md", [{ from: 0, to: 0 }]);
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
});

test("selection after a path change rebuilds", () => {
  const cache = new Map();
  const plugin = fakePlugin("b.md", cache);
  const view = fakeView("b.md", [{ from: 0, to: 0 }]);
  seedCache(cache, view, { path: "a.md" });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
});

test("cursor motion away from the walk line reuses the cache", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", [{ from: 5, to: 5 }]);
  seedCache(cache, view, { reveal: false });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), false);
});

test("cursor entering the walk line rebuilds for the editable reveal", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", [{ from: 105, to: 105 }]);
  seedCache(cache, view, { reveal: false });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
});

test("cursor leaving the walk line rebuilds to restore the rail", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", [{ from: 5, to: 40 }]);
  seedCache(cache, view, { reveal: true });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
});

test("cursor motion inside the walk line keeps the reveal and the cache", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", [{ from: 110, to: 115 }]);
  seedCache(cache, view, { reveal: true });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), false);
});

test("boundary ranges and every selection extent count as touches", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  // A range ending exactly at the walk start touches it (inclusive rule).
  let view = fakeView("a.md", [{ from: 90, to: 100 }]);
  seedCache(cache, view, { reveal: false });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
  // Anchor/head extents count: the head sits on the walk line even though
  // from/to order is reversed.
  view = fakeView("a.md", [{ anchor: 200, head: 110 }]);
  seedCache(cache, view, { reveal: false });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
});

test("multiple selections rebuild when any range crosses the boundary", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", [{ from: 5, to: 5 }, { from: 105, to: 105 }]);
  seedCache(cache, view, { reveal: false });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), true);
});

test("cached builds without a walk line have no selection-sensitive output", () => {
  const cache = new Map();
  const plugin = fakePlugin("a.md", cache);
  const view = fakeView("a.md", [{ from: 105, to: 105 }]);
  seedCache(cache, view, { walkFrom: null, walkTo: null, reveal: false });
  assert.equal(recordSheetSelectionNeedsRebuild(view, selectionUpdate(view), plugin), false);
});
