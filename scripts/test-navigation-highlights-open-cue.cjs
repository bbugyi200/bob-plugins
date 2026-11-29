const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  NavigationHotkeysPlugin,
  helpers,
} = require("./navigation-hotkeys-harness.cjs");

const {
  HIGHLIGHTS_OPEN_CUE_CLASS,
  HIGHLIGHTS_OPEN_CUE_FADE_MS,
  HIGHLIGHTS_OPEN_CUE_SCOPE,
  formatHighlightsSpokenHotkey,
  highlightsOpenCueModel,
  buildHighlightsOpenCueElement,
  HighlightsOpenCueWidget,
  bobHighlightsOpenCueEffect,
  bobHighlightsOpenCueField,
  createHighlightsOpenCueExtension,
  highlightsCueClaimsCursor,
  createDependencyNavApi,
  HIGHLIGHTS_HINTS_DEBOUNCE_MS,
} = helpers;

const KEYCAP = "\u2318\u21b5";
const SPOKEN = "Cmd+Enter";
const READING = Object.freeze({ kind: "reading", title: "X", page: null });
const PAGE_12 = Object.freeze({ kind: "page", title: "X", page: 12 });
const PAGE_7 = Object.freeze({ kind: "page", title: "X", page: 7 });
const PDF_MISSING = Object.freeze({
  kind: "error",
  message: "Reference PDF not found: lib/x.pdf",
  title: "X",
});
const REMOVED = Object.freeze({
  kind: "removed",
  message: "This highlight was removed in Highlights — no page to open",
});
const NONE = Object.freeze({ kind: "none" });

function modelOptions(overrides = {}) {
  return { keycap: KEYCAP, spoken: SPOKEN, scope: HIGHLIGHTS_OPEN_CUE_SCOPE, ...overrides };
}

function fakeEl(tag) {
  const attrs = {};
  return {
    tagName: String(tag).toUpperCase(),
    textContent: "",
    setAttribute(name, value) {
      attrs[name] = String(value);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

function fakeDoc() {
  return { createElement: (tag) => fakeEl(tag) };
}

function docFromText(text) {
  const lines = String(text).split("\n");
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return {
    length: Math.max(0, offset - 1),
    lines: lines.length,
    toString() {
      return text;
    },
    line(number) {
      const index = number - 1;
      const from = starts[index];
      const lineText = lines[index] || "";
      return { from, to: from + lineText.length, text: lineText, number };
    },
    lineAt(pos) {
      let index = 0;
      while (index + 1 < starts.length && starts[index + 1] <= pos) index += 1;
      if (index >= lines.length) index = lines.length - 1;
      const from = starts[index];
      const lineText = lines[index] || "";
      return { from, to: from + lineText.length, text: lineText, number: index + 1 };
    },
  };
}

function lineHead(doc, lineIndex) {
  return doc.line(lineIndex + 1).from;
}

function makeFieldHost(text, line = 0) {
  const doc = docFromText(text);
  const field = bobHighlightsOpenCueField;
  let value = field.create();
  const state = {
    doc,
    selection: { main: { head: lineHead(doc, line) } },
    field(candidate, required) {
      if (candidate === field) return value;
      if (required) throw new Error("missing field");
      return undefined;
    },
  };
  const view = {
    state,
    dispatch(transaction) {
      const next = {
        effects: transaction.effects
          ? Array.isArray(transaction.effects)
            ? transaction.effects
            : [transaction.effects]
          : [],
        docChanged: Boolean(transaction.changes),
        changes: transaction.changes || { mapPos: (pos) => pos },
        state,
      };
      if (transaction.selection) state.selection = transaction.selection;
      if (transaction.doc) state.doc = transaction.doc;
      value = field.update(value, next);
    },
  };
  return {
    view,
    state,
    get value() {
      return value;
    },
    setLine(index, nextDoc) {
      if (nextDoc) state.doc = nextDoc;
      state.selection = { main: { head: lineHead(state.doc, index) } };
    },
  };
}

function makeCuePlugin(view) {
  const plugin = Object.create(NavigationHotkeysPlugin.prototype);
  plugin.highlightsHintsEnabled = true;
  plugin._highlightsCueView = null;
  plugin.app = {
    hotkeyManager: {
      getHotkeys: () => [{ modifiers: ["Meta"], key: "Enter" }],
      getDefaultHotkeys: () => [],
    },
    workspace: { getActiveViewOfType: () => null },
  };
  plugin.getRefPdfEditorContext = () => ({
    editor: { cm: view, getCursor: () => ({ line: 0, ch: 0 }), getValue: () => "" },
    file: { path: "daily.md" },
  });
  return plugin;
}

test("scope is every_open: reading and page targets show the cue", () => {
  assert.equal(HIGHLIGHTS_OPEN_CUE_SCOPE, "every_open");
  assert.equal(HIGHLIGHTS_OPEN_CUE_FADE_MS, 120);
  const reading = highlightsOpenCueModel(READING, modelOptions());
  assert.equal(reading.visible, true);
  assert.equal(reading.claim, true);
  assert.equal(reading.text, `${KEYCAP} Highlights`);
  assert.equal(
    reading.ariaLabel,
    "Cmd+Enter opens \u201cX\u201d in Highlights \u2014 resumes where you left off",
  );
  const paged = highlightsOpenCueModel(PAGE_12, modelOptions());
  assert.equal(paged.visible, true);
  assert.equal(paged.text, `${KEYCAP} Highlights \u00b7 p. 12`);
  assert.equal(
    paged.ariaLabel,
    "Cmd+Enter opens \u201cX\u201d at page 12 in Highlights",
  );
  const caption = highlightsOpenCueModel(PAGE_7, modelOptions());
  assert.equal(caption.text, `${KEYCAP} Highlights \u00b7 p. 7`);
  const unpaged = highlightsOpenCueModel(
    { kind: "page", title: "X", page: null },
    modelOptions(),
  );
  assert.equal(unpaged.visible, true);
  assert.equal(unpaged.text, `${KEYCAP} Highlights`);
});

test("the model hides error, removed, none, and unbound keys, and still claims non-none targets", () => {
  const missing = highlightsOpenCueModel(PDF_MISSING, modelOptions());
  assert.equal(missing.visible, false);
  assert.equal(missing.claim, true);
  const removed = highlightsOpenCueModel(REMOVED, modelOptions());
  assert.equal(removed.visible, false);
  assert.equal(removed.claim, true);
  const none = highlightsOpenCueModel(NONE, modelOptions());
  assert.equal(none.visible, false);
  assert.equal(none.claim, false);
  const unbound = highlightsOpenCueModel(READING, modelOptions({ keycap: "" }));
  assert.equal(unbound.visible, false);
  assert.equal(unbound.claim, true);
  const readingOnlyPage = highlightsOpenCueModel(
    PAGE_12,
    modelOptions({ scope: "reading_only" }),
  );
  assert.equal(readingOnlyPage.visible, false);
  assert.equal(readingOnlyPage.claim, true);
});

test("spoken bindings map Meta/Mod to Cmd and Alt to Option", () => {
  assert.equal(
    formatHighlightsSpokenHotkey({ modifiers: ["Meta"], key: "Enter" }),
    "Cmd+Enter",
  );
  assert.equal(
    formatHighlightsSpokenHotkey({ modifiers: ["Mod"], key: "Enter" }),
    "Cmd+Enter",
  );
  assert.equal(
    formatHighlightsSpokenHotkey({ modifiers: ["Alt"], key: "Enter" }),
    "Option+Enter",
  );
  assert.equal(formatHighlightsSpokenHotkey(null), "");
});

test("the widget DOM is a listener-free capsule with aria-label and tooltip position", () => {
  const previous = global.document;
  global.document = fakeDoc();
  try {
    const model = highlightsOpenCueModel(READING, modelOptions());
    const widget = new HighlightsOpenCueWidget(model);
    const host = widget.toDOM();
    assert.equal(host.getAttribute("class"), HIGHLIGHTS_OPEN_CUE_CLASS);
    assert.equal(host.getAttribute("role"), "img");
    assert.equal(host.getAttribute("data-tooltip-position"), "top");
    assert.equal(host.getAttribute("aria-label"), model.ariaLabel);
    assert.equal(host.textContent, model.text);
    assert.equal(widget.ignoreEvent(), true);
    const same = new HighlightsOpenCueWidget(model);
    assert.equal(widget.eq(same), true);
    const other = new HighlightsOpenCueWidget(highlightsOpenCueModel(PAGE_12, modelOptions()));
    assert.equal(widget.eq(other), false);
  } finally {
    if (previous === undefined) delete global.document;
    else global.document = previous;
  }
  const built = buildHighlightsOpenCueElement(
    fakeDoc(),
    highlightsOpenCueModel(READING, modelOptions()),
  );
  assert.equal(built.getAttribute("class"), HIGHLIGHTS_OPEN_CUE_CLASS);
});

test("the field sets, clears when the head leaves the line, maps on edit, and drops a deleted line", () => {
  assert.ok(bobHighlightsOpenCueField);
  assert.ok(bobHighlightsOpenCueEffect);
  const text = "- [[job#^ref-261123-x]]\nnext line";
  const host = makeFieldHost(text, 0);
  const line = host.state.doc.line(1);
  const model = highlightsOpenCueModel(READING, modelOptions());
  host.view.dispatch({
    effects: bobHighlightsOpenCueEffect.of({
      anchor: line.from,
      to: line.to,
      claim: true,
      cue: model,
    }),
  });
  assert.equal(host.value.claim, true);
  assert.equal(host.value.cue.text, model.text);
  assert.equal(host.value.anchor, line.from);
  assert.equal(highlightsCueClaimsCursor(host.state), true);

  host.setLine(1);
  host.view.dispatch({});
  assert.equal(host.value, null);
  assert.equal(highlightsCueClaimsCursor(host.state), false);

  host.setLine(0);
  host.view.dispatch({
    effects: bobHighlightsOpenCueEffect.of({
      anchor: line.from,
      to: line.to,
      claim: true,
      cue: model,
    }),
  });
  const inserted = 3;
  const edited = docFromText("- [[job#^ref-261123-x]]xxx\nnext line");
  host.view.dispatch({
    changes: { mapPos: (pos) => (pos >= line.to ? pos + inserted : pos) },
    doc: edited,
    selection: { main: { head: 0 } },
  });
  assert.equal(host.value.claim, true);
  assert.equal(host.value.to, edited.line(1).to);
  assert.equal(host.value.anchor, edited.line(1).from);

  host.view.dispatch({
    changes: {
      mapPos() {
        throw new Error("deleted");
      },
    },
    doc: docFromText("next line"),
    selection: { main: { head: 0 } },
  });
  assert.equal(host.value, null);
});

test("paint wiring puts the cue on an openable line and claims error kinds without showing it", () => {
  const previous = global.Platform;
  global.Platform = { isMacOS: true };
  try {
    const host = makeFieldHost("- [[job#^ref-261123-x]]", 0);
    const plugin = makeCuePlugin(host.view);
    const context = plugin.getRefPdfEditorContext();
    plugin._paintHighlightsHints(READING, context);
    assert.equal(host.value.claim, true);
    assert.equal(host.value.cue.text, `${KEYCAP} Highlights`);

    plugin._paintHighlightsHints(PDF_MISSING, context);
    assert.equal(host.value.claim, true);
    assert.equal(host.value.cue, null);

    plugin._paintHighlightsHints(NONE, context);
    assert.equal(host.value, null);

    plugin._paintHighlightsHints(PAGE_12, context);
    assert.equal(host.value.cue.text, `${KEYCAP} Highlights \u00b7 p. 12`);
  } finally {
    if (previous === undefined) delete global.Platform;
    else global.Platform = previous;
  }
});

test("HC12: a same-paintKey settle restores the cue after a same-window leave and return", async () => {
  const previous = global.Platform;
  global.Platform = { isMacOS: true };
  try {
    const host = makeFieldHost("- [[job#^ref-261123-x]]\nother", 0);
    const plugin = makeCuePlugin(host.view);
    const context = plugin.getRefPdfEditorContext();
    plugin._paintHighlightsHints(READING, context);
    plugin.highlightsChipPaintKey = "same";
    host.setLine(1);
    host.view.dispatch({});
    assert.equal(host.value, null);
    host.setLine(0);
    plugin._paintHighlightsHints(READING, context);
    assert.equal(host.value && host.value.cue && host.value.cue.visible, true, "cue returns even when paintKey is unchanged");
    assert.equal(HIGHLIGHTS_HINTS_DEBOUNCE_MS, 120);
  } finally {
    if (previous === undefined) delete global.Platform;
    else global.Platform = previous;
  }
});

test("a command chip yield, the session toggle, and a view switch clear the cue", () => {
  const previous = global.Platform;
  global.Platform = { isMacOS: true };
  try {
    const host = makeFieldHost("- [[job#^ref-261123-x]]", 0);
    const plugin = makeCuePlugin(host.view);
    const context = plugin.getRefPdfEditorContext();
    plugin.commandChipClaimsCursor = () => true;
    plugin._paintHighlightsHints(READING, context);
    assert.equal(host.value, null, "Run wins");

    plugin.commandChipClaimsCursor = () => false;
    plugin._paintHighlightsHints(READING, context);
    assert.equal(host.value.claim, true);
    plugin.toggleHighlightsHints();
    assert.equal(plugin.highlightsHintsEnabled, false);
    assert.equal(host.value, null);
    plugin.highlightsHintsEnabled = true;

    const other = makeFieldHost("- [[job#^ref-261123-x]]", 0);
    plugin._paintHighlightsOpenCue(
      { editor: { cm: other.view }, file: { path: "daily.md" } },
      READING,
    );
    assert.equal(host.value, null, "old view cleared");
    assert.equal(other.value.claim, true);
  } finally {
    if (previous === undefined) delete global.Platform;
    else global.Platform = previous;
  }
});

test("not macOS, no binding, and Reading-view context never show the cue", () => {
  const host = makeFieldHost("- [[job#^ref-261123-x]]", 0);
  const plugin = makeCuePlugin(host.view);
  const context = plugin.getRefPdfEditorContext();
  const previous = global.Platform;
  global.Platform = { isMacOS: false };
  try {
    plugin._paintHighlightsOpenCue(context, READING);
    assert.equal(host.value, null);
  } finally {
    if (previous === undefined) delete global.Platform;
    else global.Platform = previous;
  }
  global.Platform = { isMacOS: true };
  try {
    plugin.app.hotkeyManager = { getHotkeys: () => [], getDefaultHotkeys: () => [] };
    plugin._paintHighlightsOpenCue(context, READING);
    assert.equal(host.value && host.value.cue, null);
    assert.equal(host.value && host.value.claim, true, "unbound still claims the key chain");
  } finally {
    if (previous === undefined) delete global.Platform;
    else global.Platform = previous;
  }
});

test("api.highlightsCue v1 exposes the field and a never-throwing claimsCursor", () => {
  const api = createDependencyNavApi({ app: {} });
  assert.equal(api.version, 3);
  assert.equal(api.highlightsCue.version, 1);
  assert.equal(api.highlightsCue.field, bobHighlightsOpenCueField);
  assert.equal(api.highlightsCue.claimsCursor(null), false);
  assert.equal(api.highlightsCue.claimsCursor({}), false);
  const host = makeFieldHost("- [[job#^ref-261123-x]]", 0);
  const model = highlightsOpenCueModel(PDF_MISSING, modelOptions());
  const line = host.state.doc.line(1);
  host.view.dispatch({
    effects: bobHighlightsOpenCueEffect.of({
      anchor: line.from,
      to: line.to,
      claim: true,
      cue: null,
    }),
  });
  assert.equal(api.highlightsCue.claimsCursor(host.state), true, "error kinds still claim");
  assert.equal(model.visible, false);
  const extension = createHighlightsOpenCueExtension();
  assert.ok(extension);
});

test("styles ship the family capsule, fade, reduced-motion, and print rules", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../plugins/bob-navigation-hotkeys/styles.css"),
    "utf8",
  );
  assert.ok(css.includes(".bob-highlights-open-hint"));
  assert.ok(css.includes("font-variant-numeric: tabular-nums"));
  assert.ok(css.includes("bob-highlights-open-hint-in"));
  assert.ok(css.includes("prefers-reduced-motion: no-preference"));
  assert.ok(css.includes("@media print"));
});
