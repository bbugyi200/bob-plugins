// Mapped decoration ranges keep their widget instance, so cached spans go
// stale after an edit above the chip: Alt+Click opens verify the exact span
// against current source and refuse, while content reads keep working.
// Regression test for the surface-acceptance FAILs where Alt+Click stopped
// opening the copy-chip and command-chip cards after earlier authoring edits
// moved every span below the edit point.
const assert = require("node:assert/strict");
const test = require("node:test");
const {
  helpers,
  editorLivePreviewField,
  editorInfoField,
  FakeDocument,
  installClipboardStub,
} = require("./copy-chips-test-helpers.cjs");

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

function liveView(doc, ownerDocument = undefined) {
  const length = Number.isFinite(doc.length) ? doc.length : 0;
  return {
    state: {
      doc,
      selection: { ranges: [] },
      field(field) {
        if (field === editorLivePreviewField) return true;
        if (field === editorInfoField) return { file: { path: "note.md" } };
        return null;
      },
    },
    visibleRanges: [{ from: 0, to: length }],
    dom: { ownerDocument },
    dispatch() {},
  };
}

// Insert `insert` at `from`, mirroring replaceChanges in the live-preview
// unit tests: mapPos follows CodeMirror associativity at the boundary.
function insertChanges(from, insert) {
  const width = String(insert).length;
  return {
    mapPos(pos, assoc = 1) {
      if (pos < from) return pos;
      if (pos > from) return pos + width;
      if (assoc < 0) return from;
      return from + width;
    },
  };
}

function widgetsOf(set) {
  return (set && set.adds ? set.adds : []).map((range) => ({
    from: range.from,
    to: range.to,
    widget: range.value && (range.value.widget || (range.value.spec && range.value.spec.widget)),
  }));
}

test("mapped widgets follow their decoration range after an edit above", () => {
  assert.equal(typeof helpers.copyChipSyncMappedWidgetSpans, "function");
  const before = ["# Note", "`copy: alpha-target`", "body `run: bob plan` tail"];
  const doc = fakeDoc(before);
  const built = helpers.copyChipBuildLiveDecorations(liveView(doc), null);
  const chips = widgetsOf(built).filter((row) => row.widget);
  assert.equal(chips.length, 2, "one copy chip and one run chip, got " + JSON.stringify(widgetsOf(built)));
  for (const chip of chips) {
    assert.equal(chip.widget.spanFrom, chip.from);
    assert.equal(chip.widget.spanTo, chip.to);
  }

  // An authoring edit inserts a line above both chips, exactly like the
  // Mod+Shift+Y conversions that precede the Alt+Click steps in the e2e.
  const insert = "AUTHOR_SPAN Run `run: bob e2e ok author-convert` daily\n";
  const after = fakeDoc([insert.slice(0, -1), ...before]);
  const mapped = built.map(insertChanges(0, insert));
  const rows = widgetsOf(mapped);
  assert.equal(rows.length, 2);
  const shift = insert.length;
  for (const row of rows) {
    assert.equal(row.from, row.widget.spanFrom + shift, "decoration range maps forward");
    assert.equal(row.to, row.widget.spanTo + shift);
  }
  // Precondition of the bug: the reused instances still point at the
  // pre-edit slice, so the exact-span verification in the Alt+Click open
  // path reads the wrong text and refuses.
  for (const row of rows) {
    const stale = after.sliceString(row.widget.spanFrom, row.widget.spanTo);
    assert.notEqual(stale, after.sliceString(row.from, row.to), "stale span misses the chip");
  }

  helpers.copyChipSyncMappedWidgetSpans(mapped, after);
  for (const row of rows) {
    assert.equal(row.widget.spanFrom, row.from, "copy/run span follows the mapped range");
    assert.equal(row.widget.spanTo, row.to);
    const slice = after.sliceString(row.widget.spanFrom, row.widget.spanTo);
    assert.equal(slice, after.sliceString(row.from, row.to));
    assert.ok(slice.includes("copy: alpha-target") || slice.includes("run: bob plan"), slice);
  }
  const run = rows.find((row) => row.widget.raw === "`run: bob plan`");
  assert.ok(run, "the run widget is present");
  assert.equal(run.widget.lineFrom, after.line(4).from, "run line geometry follows the move");
  assert.equal(run.widget.line, 3, "run line stays zero-based");

  // A second pass with nothing moved is stable and touches nothing.
  const snapshot = rows.map((row) => [row.widget.spanFrom, row.widget.spanTo]);
  helpers.copyChipSyncMappedWidgetSpans(mapped, after);
  assert.deepEqual(rows.map((row) => [row.widget.spanFrom, row.widget.spanTo]), snapshot);
  assert.deepEqual(widgetsOf(mapped).map((row) => [row.from, row.to]), rows.map((row) => [row.from, row.to]));
});

test("same-content updateDOM can retain the existing presentation", () => {
  const doc = fakeDoc(["`copy: ssh`"]);
  const built = helpers.copyChipBuildLiveDecorations(liveView(doc), null);
  const [row] = widgetsOf(built).filter((entry) => entry.widget);
  assert.ok(row, "one chip decorates");
  assert.equal(typeof row.widget.updateDOM, "function", "copy widgets expose the reuse hook");
  const ownerDocument = new FakeDocument();
  const dom = row.widget.toDOM(liveView(doc, ownerDocument));
  const rebuilt = helpers.copyChipBuildLiveDecorations(liveView(doc), null);
  const [next] = widgetsOf(rebuilt).filter((entry) => entry.widget);
  assert.ok(next.widget.eq(row.widget));
  // CodeMirror may skip updateDOM for equal widgets; this direct call checks
  // only that the hook preserves a proven same-content mount when offered it.
  assert.equal(next.widget.updateDOM(dom), true, "the matching DOM can be retained");
});

test("changed content rejects reuse and the recreated chip uses its new payload", async () => {
  const ownerDocument = new FakeDocument();
  const oldDoc = fakeDoc(["`copy: old payload`"]);
  const oldView = liveView(oldDoc, ownerDocument);
  const [oldRow] = widgetsOf(helpers.copyChipBuildLiveDecorations(oldView, null)).filter((entry) => entry.widget);
  const oldDom = oldRow.widget.toDOM(oldView);
  assert.equal(helpers.copyChipPayloadOf(oldDom), "old payload");

  const newDoc = fakeDoc(["`copy: new payload`"]);
  const newView = liveView(newDoc, ownerDocument);
  const [newRow] = widgetsOf(helpers.copyChipBuildLiveDecorations(newView, null)).filter((entry) => entry.widget);
  assert.ok(newRow, "the changed chip decorates");
  assert.equal(newRow.widget.eq(oldRow.widget), false, "payload changes make the widgets unequal");
  assert.equal(newRow.widget.updateDOM(oldDom), false, "the old mount and its listeners are rejected");

  const clipboard = installClipboardStub();
  try {
    const recreated = newRow.widget.toDOM(newView);
    const face = recreated.children.find((child) => child.classList.contains("bob-copy-chip-face"));
    assert.equal(face && face.textContent, "new payload", "the visible chip face uses the new content");
    assert.equal(helpers.copyChipPayloadOf(recreated), "new payload", "the recreated mount carries the new copy payload");
    const event = { button: 0, clientX: 4, clientY: 7, preventDefault() {} };
    recreated.dispatch("mousedown", event);
    recreated.dispatch("mouseup", event);
    assert.deepEqual(clipboard.writes, ["new payload"], "the new listener copies the updated payload");
  } finally {
    clipboard.restore();
  }
});

test("anchor resolves the live span from the rendered position", () => {
  assert.equal(typeof helpers.copyChipLiveAnchorSpan, "function");
  const doc = fakeDoc(["# Note", "`copy: alpha-target`"]);
  const view = liveView(doc);
  const chipFrom = doc.line(2).from;
  const chipTo = chipFrom + "`copy: alpha-target`".length;
  view.posAtDOM = () => chipFrom;
  const anchored = helpers.copyChipLiveAnchorSpan(view, {});
  assert.deepEqual(anchored, { from: chipFrom, to: chipTo }, "the DOM offset re-derives the exact span");
  // No position mapping: fail closed, callers keep the cached spans.
  assert.equal(helpers.copyChipLiveAnchorSpan(liveView(doc), {}), null);
  assert.equal(helpers.copyChipLiveAnchorSpan(null, {}), null);
  assert.equal(helpers.copyChipLiveAnchorSpan(view, null), null);
  // Offset outside any chip: no anchor, callers keep the cached spans.
  const elsewhere = liveView(doc);
  elsewhere.posAtDOM = () => 0;
  assert.equal(helpers.copyChipLiveAnchorSpan(elsewhere, {}), null);
});

test("resync reports movement and ignores bad ranges", () => {
  const doc = fakeDoc(["`copy: ssh`"]);
  const built = helpers.copyChipBuildLiveDecorations(liveView(doc), null);
  const [row] = widgetsOf(built).filter((entry) => entry.widget);
  assert.ok(row, "one chip decorates");
  assert.equal(row.widget.resync(row.from, row.to), false, "unmoved span reports no change");
  assert.equal(row.widget.resync(row.from, row.to + 1), true, "moved span reports the change");
  assert.equal(row.widget.spanTo, row.to + 1);
  assert.equal(row.widget.resync(null, undefined), false, "bad ranges never throw");
});
