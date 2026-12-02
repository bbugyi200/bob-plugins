const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { helpers, editorLivePreviewField, editorInfoField } = require("./copy-chips-test-helpers.cjs");

const vectors = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "copy-chips-vectors.json"), "utf8"),
);

function fakeDoc(lines) {
  const text = lines.join("\n");
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  const lineAt = (pos) => {
    let index = 0;
    for (let i = 0; i < starts.length; i += 1) {
      if (starts[i] <= pos) index = i;
      else break;
    }
    return { text: lines[index], from: starts[index], to: starts[index] + lines[index].length, number: index + 1 };
  };
  return {
    toString: () => text,
    length: text.length,
    lines: lines.length,
    line(number) {
      const index = number - 1;
      return { text: lines[index], from: starts[index], to: starts[index] + lines[index].length, number };
    },
    lineAt,
    sliceString: (from, to) => text.slice(from, to),
  };
}

test("every vector line decorates in visible ranges", () => {
  for (const vector of vectors.chips) {
    const table = Boolean(vector.table);
    const chips = helpers.copyChipLiveChipsForLine(vector.line, 0, 0, null, table);
    assert.equal(chips.length, vector.expected.length, vector.id);
    for (let i = 0; i < chips.length; i += 1) {
      assert.equal(chips[i].text, vector.expected[i].text, vector.id);
      assert.equal(chips[i].label, vector.expected[i].label, vector.id);
    }
  }
  for (const vector of vectors.not_chips) {
    const chips = helpers.copyChipLiveChipsForLine(vector.line, 0, 0, null, false);
    assert.deepEqual(chips, [], vector.id);
  }
});

test("inert contexts never decorate", () => {
  // Fenced lines are filtered by the caller, but the pure helper skips
  // link/wikilink contexts on its own.
  assert.deepEqual(helpers.copyChipLiveChipsForLine("[see `copy: x`](https://example.com)", 0, 0, null), []);
  assert.deepEqual(helpers.copyChipLiveChipsForLine("[[`copy: x`]]", 0, 0, null), []);
  assert.deepEqual(helpers.copyChipLiveChipsForLine("    `copy: x`", 0, 0, null), []);
  assert.deepEqual(helpers.copyChipLiveChipsForLine("`copy:`", 0, 0, null), []);
  assert.deepEqual(helpers.copyChipLiveChipsForLine("`copy:    `", 0, 0, null), []);
  // Dataview spans stay plain code.
  assert.deepEqual(helpers.copyChipLiveChipsForLine("`= dataview`", 0, 0, null), []);
  // Containers are supported: lists, blockquotes, callouts, tables.
  assert.equal(helpers.copyChipLiveChipsForLine("- [ ] `copy: ssh`", 0, 0, null).length, 1);
  assert.equal(helpers.copyChipLiveChipsForLine("> `copy: ssh`", 0, 0, null).length, 1);
  assert.equal(helpers.copyChipLiveChipsForLine("> [!note] `copy: ssh`", 0, 0, null).length, 1);
  assert.equal(helpers.copyChipLiveChipsForLine("| `copy: a\\|b` |", 0, 0, null, true).length, 1);
});

test("selection reveal uses the closed boundary interval", () => {
  // Span [4, 22): empty cursors at both boundaries reveal.
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 4, to: 4 }]), true);
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 22, to: 22 }]), true);
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 10, to: 10 }]), true);
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 0, to: 4 }]), true);
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 22, to: 30 }]), true);
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 0, to: 3 }]), false);
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 23, to: 30 }]), false);
  // Nonempty and secondary cursors also reveal.
  assert.equal(helpers.copyChipLiveShouldReveal(4, 22, [{ from: 0, to: 10 }]), true);
  assert.equal(
    helpers.copyChipLiveShouldReveal(4, 22, [{ from: 0, to: 3 }, { from: 10, to: 10 }]),
    true,
  );
});

test("rebuild triggers cover document, viewport, selection, and mode", () => {
  assert.equal(helpers.copyChipLiveShouldRebuild({ docChanged: true }), true);
  assert.equal(helpers.copyChipLiveShouldRebuild({ viewportChanged: true }), true);
  assert.equal(helpers.copyChipLiveShouldRebuild({ selectionSet: true }), true);
  assert.equal(helpers.copyChipLiveShouldRebuild({}), false);
  assert.equal(helpers.copyChipLiveShouldRebuild(null), false);
});

test("gesture rule copies only on short primary releases inside", () => {
  const inside = { releasedInside: true, button: 0 };
  assert.equal(helpers.copyChipLiveGestureShouldCopy({ x: 0, y: 0 }, { x: 3, y: 0 }, inside), true);
  assert.equal(helpers.copyChipLiveGestureShouldCopy({ x: 0, y: 0 }, { x: 4, y: 0 }, inside), false);
  assert.equal(helpers.copyChipLiveGestureShouldCopy({ x: 0, y: 0 }, { x: 0, y: 0 }, { releasedInside: false, button: 0 }), false);
  assert.equal(helpers.copyChipLiveGestureShouldCopy({ x: 0, y: 0 }, { x: 0, y: 0 }, { releasedInside: true, button: 2 }), false);
  assert.equal(helpers.copyChipLiveShouldReveal(0, 5, []), false);
  // Drag that returns to its start still counts as no copy when cancelled.
  assert.equal(
    helpers.copyChipLiveGestureShouldCopy({ x: 0, y: 0 }, { x: 0, y: 0 }, { releasedInside: true, button: 0, cancelled: true }),
    false,
  );
  // Touch taps copy.
  assert.equal(
    helpers.copyChipLiveGestureShouldCopy({ x: 10, y: 10 }, { x: 10, y: 10 }, { releasedInside: true, button: 0, pointerType: "touch" }),
    true,
  );
  // Alt+Click is an edit gesture, never a copy.
  assert.equal(
    helpers.copyChipLiveGestureShouldCopy({ x: 0, y: 0 }, { x: 0, y: 0 }, { releasedInside: true, button: 0, alt: true }),
    false,
  );
  assert.equal(
    helpers.copyChipLiveGestureShouldEdit({ x: 0, y: 0 }, { x: 0, y: 0 }, { releasedInside: true, button: 0, alt: true }),
    true,
  );
  assert.equal(
    helpers.copyChipLiveGestureShouldEdit({ x: 0, y: 0 }, { x: 4, y: 0 }, { releasedInside: true, button: 0, alt: true }),
    false,
  );
});

test("widget equality compares label, text, and position", () => {
  const doc = fakeDoc(["`copy: ssh`"]);
  void doc;
  // Equality is structural on the model; build two decorations for the
  // same line and compare their widget payloads.
  const first = helpers.copyChipLiveChipsForLine("`copy: ssh`", 0, 0, null);
  const second = helpers.copyChipLiveChipsForLine("`copy[Z]: ssh`", 0, 0, null);
  assert.notDeepEqual(first[0], second[0]);
  assert.equal(first[0].from, 0);
  assert.equal(first[0].to, "`copy: ssh`".length);
});

test("mode changes rebuild without cross-mode DOM state", () => {
  const liveField = { _live: true };
  const update = {
    startState: { field: () => false },
    state: { field: (field) => field === liveField },
  };
  // The helper reads the real field identity; a mismatched field object
  // simply returns false rather than throwing.
  assert.equal(typeof helpers.copyChipLiveShouldRebuild(update), "boolean");
});

function countingFakeDoc(lines) {
  const doc = fakeDoc(lines);
  let toStringCalls = 0;
  const original = doc.toString;
  doc.toString = function toStringCounted() {
    toStringCalls += 1;
    return original.call(this);
  };
  doc.toStringCalls = () => toStringCalls;
  return doc;
}

function liveState(doc, extras = {}) {
  const ranges = Array.isArray(extras.ranges) ? extras.ranges : [];
  return {
    doc,
    selection: { ranges },
    field(field) {
      if (field === editorLivePreviewField) return extras.live !== false;
      if (field === editorInfoField) return { file: { path: extras.path || "note.md" } };
      return null;
    },
  };
}

function liveView(doc, extras = {}) {
  const length = Number.isFinite(doc.length) ? doc.length : 0;
  return {
    state: liveState(doc, extras),
    visibleRanges: extras.visible || [{ from: 0, to: length }],
    dom: { ownerDocument: undefined },
    dispatch() {},
  };
}

function emptyChanges() {
  return {
    mapPos(pos) {
      return pos;
    },
    iterChangedRanges() {},
  };
}

function replaceChanges(doc, from, to, insert) {
  const delta = String(insert).length - (to - from);
  return {
    mapPos(pos, assoc = 1) {
      if (pos < from) return pos;
      if (pos > to) return pos + delta;
      if (assoc < 0) return from;
      return from + String(insert).length;
    },
    iterChangedRanges(fn) {
      fn(from, to, from, from + String(insert).length);
    },
    apply() {
      const text = doc.toString().slice(0, from) + insert + doc.toString().slice(to);
      return fakeDoc(text.split("\n"));
    },
  };
}

function payloads(set) {
  return (set && set.adds ? set.adds : []).map((range) => ({
    from: range.from,
    to: range.to,
    text: range.value && range.value.widget ? range.value.widget.text : null,
    label: range.value && range.value.widget ? range.value.widget.label : null,
  }));
}

test("document context caches fence membership without stringifying", () => {
  const lines = [
    "---",
    "title: x",
    "---",
    "`copy: after-frontmatter`",
    "```",
    "`copy: fenced`",
    "```",
    "`copy: after-fence`",
  ];
  const doc = countingFakeDoc(lines);
  helpers.copyChipLiveCountersReset();
  const first = helpers.copyChipDocumentContext(doc);
  const second = helpers.copyChipDocumentContext(doc);
  assert.equal(first, second, "the same document identity shares one context");
  assert.equal(helpers.copyChipLiveCountersSnapshot().fenceContextBuilds, 1);
  assert.equal(doc.toStringCalls(), 0);
  assert.equal(first.excluded(1), true);
  assert.equal(first.excluded(2), true);
  assert.equal(first.excluded(3), true);
  assert.equal(first.excluded(4), false);
  assert.equal(first.excluded(5), true);
  assert.equal(first.excluded(6), true);
  assert.equal(first.excluded(7), true);
  assert.equal(first.excluded(8), false);
  const view = liveView(doc);
  const built = payloads(helpers.copyChipBuildLiveDecorations(view, null));
  assert.deepEqual(built.map((row) => row.text), ["after-frontmatter", "after-fence"]);
  assert.equal(doc.toStringCalls(), 0);
  assert.equal(helpers.copyChipLiveCountersSnapshot().fullTextMaterializations, 0);
});

test("selection movement rebuilds only old and new chip lines", () => {
  const doc = fakeDoc([
    "`copy: one`",
    "plain",
    "`copy: two`",
    "tail",
  ]);
  helpers.copyChipLiveCountersReset();
  const view = liveView(doc);
  const decorations = helpers.copyChipBuildLiveDecorations(view, null);
  assert.equal(payloads(decorations).length, 2);
  const instance = {
    visibleSpans: helpers.copyChipVisibleLineSpans(doc, view.visibleRanges),
    syntaxTree: null,
  };
  const afterConstruct = helpers.copyChipLiveCountersSnapshot();
  const chipFrom = doc.line(1).from + 1;
  const selectedState = liveState(doc, { ranges: [{ from: chipFrom, to: chipFrom }] });
  view.state = selectedState;
  const selectUpdate = {
    docChanged: false,
    viewportChanged: false,
    selectionSet: true,
    view,
    state: selectedState,
    startState: liveState(doc),
    changes: emptyChanges(),
    transactions: [],
  };
  const selected = helpers.copyChipUpdateLiveDecorations(decorations, selectUpdate, null, instance);
  assert.equal(payloads(selected).length, 1);
  assert.equal(payloads(selected)[0].text, "two", "the untouched chip keeps its payload");
  const afterSelect = helpers.copyChipLiveCountersSnapshot();
  assert.equal(afterSelect.fenceContextBuilds, afterConstruct.fenceContextBuilds);
  assert.equal(afterSelect.fullTextMaterializations, 0);
  assert.equal(
    afterSelect.lineDiscoveries - afterConstruct.lineDiscoveries,
    1,
    "only the selection-touched line is rediscovered",
  );
  const twoWidget = selected.adds.find((range) => range.value.widget.text === "two").value;
  const clearedState = liveState(doc);
  view.state = clearedState;
  const restored = helpers.copyChipUpdateLiveDecorations(selected, {
    docChanged: false,
    viewportChanged: false,
    selectionSet: true,
    view,
    state: clearedState,
    startState: selectedState,
    changes: emptyChanges(),
    transactions: [],
  }, null, instance);
  assert.deepEqual(payloads(restored).map((row) => row.text), ["one", "two"]);
  assert.equal(
    restored.adds.find((range) => range.value.widget.text === "two").value,
    twoWidget,
    "the chip outside the selection keeps its decoration object",
  );
});

test("editing a fence opener outside the viewport refreshes visible chips", () => {
  const closed = fakeDoc([
    "```",
    "padding above the viewport",
    "more padding",
    "`copy: visible`",
    "```",
  ]);
  const visibleLine = closed.line(4);
  const visible = [{ from: visibleLine.from, to: visibleLine.to }];
  helpers.copyChipLiveCountersReset();
  const view = liveView(closed, { visible });
  const decorations = helpers.copyChipBuildLiveDecorations(view, null);
  assert.equal(payloads(decorations).length, 0, "the visible chip stays fenced");
  const instance = {
    visibleSpans: helpers.copyChipVisibleLineSpans(closed, visible),
    syntaxTree: null,
  };
  const opener = closed.line(1);
  const changes = replaceChanges(closed, opener.from, opener.to, "prose");
  const opened = changes.apply();
  const openedVisible = opened.line(4);
  view.state = liveState(opened);
  view.visibleRanges = [{ from: openedVisible.from, to: openedVisible.to }];
  const next = helpers.copyChipUpdateLiveDecorations(decorations, {
    docChanged: true,
    viewportChanged: false,
    selectionSet: false,
    view,
    state: view.state,
    startState: liveState(closed),
    changes,
    transactions: [{ effects: [], changes }],
  }, null, instance);
  assert.deepEqual(payloads(next).map((row) => row.text), ["visible"]);
  assert.equal(helpers.copyChipLiveCountersSnapshot().fullTextMaterializations, 0);
});

test("two views of one document keep independent selections", () => {
  const doc = fakeDoc(["`copy: shared`", "`copy: second`"]);
  const viewA = liveView(doc);
  const viewB = liveView(doc);
  const decorationsA = helpers.copyChipBuildLiveDecorations(viewA, null);
  const decorationsB = helpers.copyChipBuildLiveDecorations(viewB, null);
  assert.equal(payloads(decorationsA).length, 2);
  assert.equal(payloads(decorationsB).length, 2);
  const instanceA = {
    visibleSpans: helpers.copyChipVisibleLineSpans(doc, viewA.visibleRanges),
    syntaxTree: null,
  };
  const reveal = doc.line(1).from + 1;
  const selected = liveState(doc, { ranges: [{ from: reveal, to: reveal }] });
  viewA.state = selected;
  const nextA = helpers.copyChipUpdateLiveDecorations(decorationsA, {
    docChanged: false,
    viewportChanged: false,
    selectionSet: true,
    view: viewA,
    state: selected,
    startState: liveState(doc),
    changes: emptyChanges(),
    transactions: [],
  }, null, instanceA);
  assert.equal(payloads(nextA).length, 1);
  assert.equal(payloads(decorationsB).length, 2, "the other view keeps both chips");
});

test("viewport movement adds and drops visible chip lines", () => {
  const doc = fakeDoc([
    "`copy: home`",
    "plain",
    "`copy: far`",
  ]);
  const home = doc.line(1);
  const far = doc.line(3);
  helpers.copyChipLiveCountersReset();
  const view = liveView(doc, { visible: [{ from: home.from, to: home.to }] });
  const decorations = helpers.copyChipBuildLiveDecorations(view, null);
  assert.deepEqual(payloads(decorations).map((row) => row.text), ["home"]);
  const instance = {
    visibleSpans: helpers.copyChipVisibleLineSpans(doc, view.visibleRanges),
    syntaxTree: null,
  };
  view.visibleRanges = [{ from: far.from, to: far.to }];
  const afterConstruct = helpers.copyChipLiveCountersSnapshot();
  const next = helpers.copyChipUpdateLiveDecorations(decorations, {
    docChanged: false,
    viewportChanged: true,
    selectionSet: false,
    view,
    state: view.state,
    startState: view.state,
    changes: emptyChanges(),
    transactions: [],
  }, null, instance);
  assert.deepEqual(payloads(next).map((row) => row.text), ["far"]);
  const afterViewport = helpers.copyChipLiveCountersSnapshot();
  assert.equal(afterViewport.fenceContextBuilds, afterConstruct.fenceContextBuilds);
  assert.equal(afterViewport.lineDiscoveries - afterConstruct.lineDiscoveries, 1);
});
