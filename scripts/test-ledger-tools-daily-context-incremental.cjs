// Incremental parity for the daily-context renderer family
// (phase bob-cli-s9.15.1.2): calendar events, Pomodoro theme/home chips,
// ledger-type marks, mail receipt marks, the Gmail open hint, and no-reply
// pills. Each provider keeps its own grammar; this file proves the shared
// incremental driver preserves visible output: a document, selection, or
// viewport update produces exactly what a fresh full build produces, and
// selection-independent marks keep their set on pure cursor movement.
"use strict";

const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const { ChangeSet, Text } = require("@codemirror/state");

class FakePluginBase {
  constructor(app) {
    this.app = app;
    this.commands = [];
    this.extensions = [];
  }
  addCommand(command) {
    this.commands.push(command);
  }
  registerEditorExtension(extension) {
    this.extensions.push(extension);
  }
  registerEvent(ref) {
    return ref;
  }
  registerMarkdownPostProcessor() {}
  register() {}
  registerInterval(handle) {
    return handle;
  }
  registerDomEvent() {}
}

const StubStateEffect = {
  define() {
    const type = {};
    type.of = (value) => {
      const effect = { value, _effectType: type };
      effect.is = (other) => other === type;
      return effect;
    };
    return type;
  },
};

class StubRangeSetBuilder {
  constructor() {
    this.adds = [];
  }
  add(from, to, value) {
    this.adds.push({ from, to, value });
  }
  finish() {
    return new StubDecorationSet(this.adds.slice());
  }
}

class StubDecorationSet {
  constructor(adds = []) {
    this.adds = adds.slice().sort((a, b) => a.from - b.from || a.to - b.to);
  }
  map(changes) {
    if (!changes || typeof changes.mapPos !== "function") return this;
    return new StubDecorationSet(this.adds.map((range) => ({
      ...range,
      from: changes.mapPos(range.from, -1),
      to: changes.mapPos(range.to, 1),
    })));
  }
  update({ filterFrom = 0, filterTo = Number.MAX_SAFE_INTEGER, filter, add = [] } = {}) {
    const keep = this.adds.filter((range) => {
      const examined = range.from <= filterTo && range.to >= filterFrom;
      return !examined || typeof filter !== "function" || filter(range.from, range.to, range.value);
    });
    return new StubDecorationSet([...keep, ...add]);
  }
}

function stubDecoration(kind, spec) {
  return {
    [`_decoration${kind}`]: true,
    ...spec,
    range(from, to) {
      return { from, to, value: this };
    },
  };
}

const StubDecoration = {
  none: { _decorationNone: true },
  line: (spec) => stubDecoration("Line", spec),
  mark: (spec) => stubDecoration("Mark", spec),
  replace: (spec) => stubDecoration("Replace", spec),
  widget: (spec) => stubDecoration("Widget", spec),
};

const StubViewPlugin = {
  fromClass(cls, options) {
    return { _syntheticViewPlugin: true, cls, options };
  },
};

const StubStateField = {
  define(spec) {
    return { _syntheticStateField: true, spec };
  },
};

const editorInfoField = { _syntheticField: "info" };
const editorLivePreviewField = { _syntheticField: "live" };

const originalLoad = Module._load;
Module._load = function loadSyntheticEditorStubs(request, parent, isMain) {
  if (request === "obsidian") {
    return {
      Plugin: FakePluginBase,
      Notice: class {},
      MarkdownView: class {},
      MarkdownRenderChild: class {},
      Modal: class {},
      Platform: { isDesktopApp: true },
      normalizePath: (value) => value,
      parseYaml: () => ({}),
      editorInfoField,
      editorLivePreviewField,
    };
  }
  if (request === "@codemirror/state") {
    return {
      Prec: { highest: (value) => value },
      StateEffect: StubStateEffect,
      StateField: StubStateField,
      RangeSetBuilder: StubRangeSetBuilder,
    };
  }
  if (request === "@codemirror/view") {
    return {
      EditorView: {
        updateListener: { of: (listener) => ({ _syntheticUpdateListener: true, listener }) },
        domEventHandlers: (handlers) => ({ _syntheticDomEvents: true, handlers }),
      },
      keymap: { of: (value) => ({ _syntheticKeymap: true, value }) },
      ViewPlugin: StubViewPlugin,
      Decoration: StubDecoration,
      WidgetType: class {},
    };
  }
  if (request === "@codemirror/language") {
    return { syntaxTree: () => null };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
Module._load = originalLoad;
const helpers = LedgerToolsPlugin.helpers;

test("daily context state resolves only requested source lines and delays full text", () => {
  const doc = Text.of(Array.from({ length: 2_000 }, (_, index) => `row ${index + 1}`));
  helpers.editorFactsTestCountersReset();
  const state = helpers.dailyContextDocState(doc);
  assert.equal(state.count, 2_000);
  assert.equal(helpers.editorFactsTestCountersSnapshot().commonLineScans, 0, "state creation does not build line facts");
  assert.equal(helpers.editorFactsTestCountersSnapshot().fullTextMaterializations, 0, "state creation does not stringify the document");
  assert.equal(state.lines[1_499], "row 1500");
  assert.equal(state.starts[1_899], doc.line(1_900).from);
  assert.equal(helpers.editorFactsTestCountersSnapshot().commonLineScans, 2, "only requested lines acquire shared facts");
  assert.equal(helpers.editorFactsTestCountersSnapshot().fullTextMaterializations, 0);
  assert.equal(state.text, doc.toString());
  assert.equal(helpers.editorFactsTestCountersSnapshot().fullTextMaterializations, 1, "full text is materialized only when requested");
});

// ---------------------------------------------------------------------------
// Fixture: one daily note exercising every migrated renderer.
// ---------------------------------------------------------------------------

const DAILY_PATH = "2026/20261130.md";

function fixtureLines() {
  return [
    "# 2026-11-30",
    "",
    "## Events",
    "- [ ] #task **0945-1015** Standup [root:: bob] [type:: MEET] ^event-standup",
    "- [ ] #task **1100-1130** Review [root:: bob] [type:: MEET] ^ev-review",
    "",
    "## Pomodoros",
    "- [ ] () \u2014 MEET",
    "\t- [[#^event-standup]]",
    "- [ ] (25m) \u2014 FOCUS",
    "- [ ] (25m) \u2014 WRITING ^pom-writing",
    "- [ ] () \u2014 FIX",
    "  - [[Task#^inherited]]",
    "",
    "## Tasks",
    "- [ ] #task Typed task [type:: BUILD] ^type-row",
    "- [ ] #task Reply [[mail/2026/261107_lease_renewal|\u2709\uFE0F Lease renewal]] ^mail-thread",
    "- [ ] #task #awaiting_reply Follow up [[mail/2026/261107_lease_renewal|\u2709\uFE0F Lease]] [scheduled:: 2026-11-07] ^wait-1",
    "- [ ] #task Plain task ^plain-1",
    "Prose filler one with [[Link 1]] and plain words.",
    "Prose filler two with [[Link 2]] and plain words.",
  ];
}

function fakeApp() {
  return {
    vault: {
      getMarkdownFiles: () => [],
      getAbstractFileByPath: () => null,
      cachedRead: async () => null,
      on: () => ({}),
    },
    metadataCache: {
      getFileCache: () => ({
        frontmatter: {
          type: "[[mail]]",
          gmail_url: "https://mail.google.com/mail/u/0/#all/thread",
          gmail_thread_id: "thread-ada",
          who: "Ada",
          turn: "yours",
          turnSince: "2026-11-04T09:00:00",
        },
      }),
      getFirstLinkpathDest: () => ({ path: "mail/2026/261107_lease_renewal.md" }),
      on: () => ({}),
    },
    workspace: { on: () => ({}), onLayoutReady: () => {}, getLeavesOfType: () => [], trigger: () => {} },
    plugins: { plugins: { "bob-mail": { mailGmailOpenKeymap: 1 } } },
  };
}

const PROVIDERS = [
  { setup: "setupGcalEvents", factory: "createCalendarEventExtension", build: "buildCalendarEventDecorations" },
  { setup: "setupPomodoroThemeChips", factory: "createPomodoroThemeChipExtension", build: "buildPomodoroThemeDecorations" },
  { setup: "setupPomodoroHomeChips", factory: "createPomodoroHomeChipExtension", build: "buildPomodoroHomeChipDecorations" },
  { setup: "setupLedgerTypeMarks", factory: "createLedgerTypeMarkExtension", build: "buildLedgerTypeMarkDecorations" },
  { setup: "setupMailLinkMarks", factory: "createMailLinkMarksExtension", build: "buildMailLinkMarkDecorations" },
  { setup: "setupGmailOpenHint", factory: "createGmailOpenHintExtension", build: "buildGmailOpenHintDecorations" },
  { setup: "setupNoReplyPills", factory: "createNoReplyPillExtension", build: "buildNoReplyPillDecorations" },
];

function makePlugin() {
  const ledger = new LedgerToolsPlugin(fakeApp());
  ledger.mailLinkMarksEnabled = true;
  ledger.taskTagMarksEnabled = true;
  ledger.dateMarksToday = () => "2026-11-10";
  ledger.mailNoteFacts = () => ({ who: "Ada", turn: "yours", turnSince: "2026-11-04T09:00" });
  ledger.pomodoroThemeTodayPath = () => DAILY_PATH;
  ledger.taskTypeSources = () => ({ vocab: ["BUILD", "FIX"], exempt: [], inventory: [] });
  ledger.taskTagIdentityForLine = () => ({ type: "BUILD", key: "build", hue: "blue", inherited: true });
  ledger.ledgerTypeLineTextFor = () => "- [ ] Inherited task ^inherited";
  ledger.pomodoroHomeChipModels = () => ({
    entries: [
      { line: 7, chip: "sase", state: "forecast", tooltip: "sase forecast", hue: null, off_clock: false, minutes: 0 },
      { line: 9, chip: "blog", state: "worked", tooltip: "blog worked", hue: null, off_clock: false, minutes: 25 },
    ],
    warnings: [],
    health: {},
  });
  return ledger;
}

function lineOffset(lines, lineIndex) {
  let offset = 0;
  for (let i = 0; i < lineIndex; i += 1) offset += lines[i].length + 1;
  return offset;
}

function stateFor(doc, { cursor = 0, selectionRanges = null, path = DAILY_PATH, live = true } = {}) {
  const range = { from: cursor, to: cursor, head: cursor, anchor: cursor };
  const ranges = Array.isArray(selectionRanges) ? selectionRanges : [range];
  return {
    doc,
    field(field) {
      if (field === editorLivePreviewField) return live;
      if (field === editorInfoField) return { file: { path } };
      throw new Error("Unknown state field");
    },
    selection: { ranges, main: ranges[0] || range },
  };
}

function makeView(lines, doc, { fromLine = 0, toLine = lines.length - 1, cursor = null, selectionRanges = null, live = true } = {}) {
  const from = lineOffset(lines, fromLine);
  const to = lineOffset(lines, toLine) + lines[toLine].length;
  const head = cursor === null ? from : cursor;
  return {
    state: stateFor(doc, { cursor: head, selectionRanges, live }),
    visibleRanges: [{ from, to }],
  };
}

function instantiate(ledger, lines, doc, viewOptions) {
  const view = makeView(lines, doc, viewOptions);
  return PROVIDERS.map((provider) => {
    const before = ledger.extensions.length;
    ledger[provider.setup]();
    const added = ledger.extensions.slice(before);
    const extension = added.find((entry) => entry && entry._syntheticViewPlugin);
    assert.ok(extension, `${provider.factory} must register a ViewPlugin`);
    return { ...provider, instance: new extension.cls(view), view };
  });
}

function summarizeValue(value, depth = 0) {
  if (value === null || value === undefined) return String(value);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
  if (depth > 2) return "?";
  if (Array.isArray(value)) return `[${value.map((entry) => summarizeValue(entry, depth + 1)).join(",")}]`;
  if (typeof value === "object") {
    if (value.widget) {
      const widget = value.widget;
      const model = widget.model !== undefined ? widget.model : widget.key !== undefined ? widget.key : widget.text;
      return `widget(${(widget.constructor && widget.constructor.name) || "?"},${summarizeValue(model, depth + 1)})`;
    }
    const keys = Object.keys(value).filter((key) => key !== "range" && typeof value[key] !== "function").sort();
    return `{${keys.map((key) => `${key}:${summarizeValue(value[key], depth + 1)}`).join(",")}}`;
  }
  return typeof value;
}

function normalize(decorations) {
  if (!decorations) return [];
  if (decorations._decorationNone) return [];
  const adds = Array.isArray(decorations.adds) ? decorations.adds : [];
  return adds
    .map((range) => `${range.from}:${range.to}:${summarizeValue(range.value)}`)
    .sort();
}

function freshBuild(ledger, provider, lines, doc, viewOptions) {
  const view = makeView(lines, doc, viewOptions);
  return normalize(ledger[provider.build](view));
}

function mailCursor(lines, doc) {
  const index = lines.findIndex((line) => line.includes("^mail-thread"));
  return lineOffset(lines, index);
}

test("every migrated renderer paints the fixture", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const started = instantiate(ledger, lines, doc, { cursor });
  for (const entry of started) {
    assert.ok(
      normalize(entry.instance.decorations).length > 0,
      `${entry.factory} must render fixture output`,
    );
  }
});

test("calendar event decorations rebuild when Live Preview mode changes without other updates", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const entry = instantiate(ledger, lines, doc, { cursor })
    .find((candidate) => candidate.factory === "createCalendarEventExtension");
  const liveState = entry.view.state;
  assert.ok(normalize(entry.instance.decorations).some((value) => value.includes("bob-calendar-event-time")));

  const sourceState = stateFor(doc, { cursor, live: false });
  entry.view.state = sourceState;
  entry.instance.update({
    docChanged: false,
    viewportChanged: false,
    selectionSet: false,
    view: entry.view,
    state: sourceState,
    startState: liveState,
    changes: ChangeSet.of([], doc.length),
    transactions: [],
  });
  assert.deepEqual(normalize(entry.instance.decorations), []);
  assert.deepEqual(
    normalize(entry.instance.decorations),
    freshBuild(ledger, entry, lines, doc, { cursor, live: false }),
    "source mode must match a fresh calendar event build",
  );

  const returnedToLiveState = stateFor(doc, { cursor, live: true });
  entry.view.state = returnedToLiveState;
  entry.instance.update({
    docChanged: false,
    viewportChanged: false,
    selectionSet: false,
    view: entry.view,
    state: returnedToLiveState,
    startState: sourceState,
    changes: ChangeSet.of([], doc.length),
    transactions: [],
  });
  assert.deepEqual(
    normalize(entry.instance.decorations),
    freshBuild(ledger, entry, lines, doc, { cursor, live: true }),
    "returning to Live Preview must restore calendar event decorations",
  );
});

test("typing in the viewport equals a fresh full build without full-text reads", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const viewOptions = { cursor };
  const started = instantiate(ledger, lines, doc, viewOptions);
  helpers.editorFactsTestCountersReset();
  const typingLine = 18;
  const at = 6;
  const from = lineOffset(lines, typingLine) + at;
  const changes = ChangeSet.of([{ from, to: from, insert: "x" }], doc.length);
  const editedDoc = changes.apply(doc);
  const editedLines = lines.slice();
  editedLines[typingLine] = `${editedLines[typingLine].slice(0, at)}x${editedLines[typingLine].slice(at)}`;
  const nextCursor = from + 1;
  const update = {
    docChanged: true,
    viewportChanged: false,
    selectionSet: true,
    view: started[0].view,
    state: stateFor(editedDoc, { cursor: nextCursor }),
    startState: started[0].view.state,
    changes,
    transactions: [{ effects: [], changes }],
  };
  for (const entry of started) {
    entry.view.state = update.state;
    entry.instance.update({ ...update, view: entry.view });
  }
  for (const entry of started) {
    assert.deepEqual(
      normalize(entry.instance.decorations),
      freshBuild(ledger, entry, editedLines, editedDoc, { ...viewOptions, cursor: nextCursor }),
      `${entry.factory} typing update must match a fresh build`,
    );
  }
  assert.equal(
    helpers.editorFactsTestCountersSnapshot().fullTextMaterializations,
    0,
    "typing updates never stringify an unchanged document",
  );
});

test("selection-only updates preserve independent marks and match fresh builds", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const started = instantiate(ledger, lines, doc, { cursor });
  helpers.editorFactsTestCountersReset();
  const emptyChanges = ChangeSet.of([], doc.length);
  const selected = lineOffset(lines, 10) + 2;
  const selectionRanges = [
    { from: lineOffset(lines, 3) + 1, to: lineOffset(lines, 3) + 4 },
    { from: selected, to: selected + 6 },
  ];
  for (const entry of started) {
    const before = entry.instance.decorations;
    const state = stateFor(doc, { cursor: selected, selectionRanges });
    entry.view.state = state;
    entry.instance.update({
      docChanged: false,
      viewportChanged: false,
      selectionSet: true,
      view: entry.view,
      state,
      startState: stateFor(doc, { cursor }),
      changes: emptyChanges,
      transactions: [{ effects: [], changes: emptyChanges }],
    });
    if (entry.factory === "createLedgerTypeMarkExtension" ||
        entry.factory === "createMailLinkMarksExtension" ||
        entry.factory === "createPomodoroHomeChipExtension") {
      assert.equal(
        entry.instance.decorations,
        before,
        `${entry.factory} keeps its set on pure cursor movement`,
      );
    } else {
      assert.deepEqual(
        normalize(entry.instance.decorations),
        freshBuild(ledger, entry, lines, doc, { cursor: selected, selectionRanges }),
        `${entry.factory} selection update must match a fresh build`,
      );
    }
  }
  assert.equal(
    helpers.editorFactsTestCountersSnapshot().fullTextMaterializations,
    0,
    "selection updates never stringify an unchanged document",
  );
});

test("viewport-only movement matches a fresh build and keeps the cursor hint", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const started = instantiate(ledger, lines, doc, { cursor });
  helpers.editorFactsTestCountersReset();
  const emptyChanges = ChangeSet.of([], doc.length);
  const state = stateFor(doc, { cursor });
  for (const entry of started) {
    const before = entry.instance.decorations;
    entry.view.visibleRanges = [{
      from: lineOffset(lines, 12),
      to: lineOffset(lines, lines.length - 1) + lines[lines.length - 1].length,
    }];
    entry.view.state = state;
    entry.instance.update({
      docChanged: false,
      viewportChanged: true,
      selectionSet: false,
      view: entry.view,
      state,
      startState: state,
      changes: emptyChanges,
      transactions: [],
    });
    if (entry.factory === "createGmailOpenHintExtension") {
      assert.equal(
        entry.instance.decorations,
        before,
        "cursor-owned hint output does not depend on the viewport",
      );
    } else {
      assert.deepEqual(
        normalize(entry.instance.decorations),
        freshBuild(ledger, entry, lines, doc, {
          cursor,
          fromLine: 12,
          toLine: lines.length - 1,
        }),
        `${entry.factory} viewport update must match a fresh build`,
      );
    }
  }
  assert.equal(
    helpers.editorFactsTestCountersSnapshot().fullTextMaterializations,
    0,
    "viewport updates never stringify an unchanged document",
  );
});

test("an offscreen edit leaves visible output untouched", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const viewOptions = { cursor, fromLine: 0, toLine: 11 };
  const started = instantiate(ledger, lines, doc, viewOptions);
  const before = started.map((entry) => normalize(entry.instance.decorations));
  const insertAt = doc.length;
  const changes = ChangeSet.of([{ from: insertAt, to: insertAt, insert: "\n- [ ] #task Far ^far" }], doc.length);
  const editedDoc = changes.apply(doc);
  const editedLines = [...lines, "- [ ] #task Far ^far"];
  const state = stateFor(editedDoc, { cursor });
  started.forEach((entry, index) => {
    entry.view.state = state;
    entry.instance.update({
      docChanged: true,
      viewportChanged: false,
      selectionSet: false,
      view: entry.view,
      state,
      startState: stateFor(doc, { cursor }),
      changes,
      transactions: [{ effects: [], changes }],
    });
    assert.deepEqual(
      normalize(entry.instance.decorations),
      before[index],
      `${entry.factory} keeps visible output on an offscreen edit`,
    );
    assert.deepEqual(
      normalize(entry.instance.decorations),
      freshBuild(ledger, entry, editedLines, editedDoc, viewOptions),
      `${entry.factory} offscreen edit must match a fresh build`,
    );
  });
});

test("a fence opener above the viewport refreshes newly affected visible rows", () => {
  const ledger = makePlugin();
  const lines = fixtureLines();
  const doc = Text.of(lines);
  const cursor = mailCursor(lines, doc);
  const viewOptions = { cursor, fromLine: 7, toLine: 19 };
  const started = instantiate(ledger, lines, doc, viewOptions);
  const changes = ChangeSet.of([{ from: 0, to: 0, insert: "```\n" }], doc.length);
  const editedDoc = changes.apply(doc);
  const editedLines = ["```", ...lines];
  const shift = "```\n".length;
  const state = stateFor(editedDoc, { cursor: cursor + shift });
  const shifted = { ...viewOptions, cursor: cursor + shift, fromLine: 8, toLine: 20 };
  for (const entry of started) {
    entry.view.state = state;
    entry.view.visibleRanges = [{
      from: lineOffset(editedLines, shifted.fromLine),
      to: lineOffset(editedLines, shifted.toLine) + editedLines[shifted.toLine].length,
    }];
    entry.instance.update({
      docChanged: true,
      viewportChanged: false,
      selectionSet: false,
      view: entry.view,
      state,
      startState: stateFor(doc, { cursor }),
      changes,
      transactions: [{ effects: [], changes }],
    });
    assert.deepEqual(
      normalize(entry.instance.decorations),
      freshBuild(ledger, entry, editedLines, editedDoc, shifted),
      `${entry.factory} fence edit must match a fresh build`,
    );
  }
});
