// Synthetic editor-update CPU gate (phase budgets).
//
// Executes production registered editor extensions from bob-ledger-tools and
// bob-chips on a deterministic synthetic daily note plus a bank month note,
// dispatching realistic update objects. Typing (docChanged) and cursor
// (selectionSet + viewport across the boundary) are gated separately with
// best-of-batch CPU budgets; min/median/p95 are reported as diagnostics.
//
// Coverage: nine ledger hotspot ViewPlugins (block, task-req, bank, type,
// mail-link, gmail-hint, pomodoro-theme, calendar-event, event-link-times),
// one production updateListener (property-card title slot), and the bob-chips
// Live Preview ViewPlugin. Per-extension decoration counts are reported so a
// selected subset is never mistaken for the whole renderer.
"use strict";

const assert = require("node:assert/strict");
const Module = require("node:module");
const os = require("node:os");
const test = require("node:test");
const { performance } = require("node:perf_hooks");
const {
  cpuBudgetDiagnostic,
  cpuClockSource,
  isWithinCpuBudget,
  sampleCpuWork,
} = require("./cpu-work-perf-support.cjs");

const RealDate = Date;
const FROZEN_NOW = new RealDate(2026, 10, 30, 10, 0, 0);
class FrozenDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [FROZEN_NOW.getTime()]));
  }
  static now() { return FROZEN_NOW.getTime(); }
}
global.Date = FrozenDate;
test.after(() => { global.Date = RealDate; });

// ---------------------------------------------------------------------------
// Module stubs (modeled on the existing editor-test harnesses).
// ---------------------------------------------------------------------------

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
    return { adds: this.adds.slice() };
  }
}

const StubDecoration = {
  none: { _decorationNone: true },
  line: (spec) => ({ _decorationLine: true, ...spec }),
  mark: (spec) => ({ _decorationMark: true, ...spec }),
  replace: (spec) => ({ _decorationReplace: true, ...spec }),
  widget: (spec) => ({ _decorationWidget: true, ...spec }),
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
    return { syntaxTree: () => ({ resolveInner: () => null }) };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
const ChipsPlugin = require("../plugins/bob-chips/main.js");
Module._load = originalLoad;

// ---------------------------------------------------------------------------
// Deterministic synthetic fixtures.
// ---------------------------------------------------------------------------

const DAILY_LINES = 2000;
const VISIBLE_FROM_LINE = 0;
const VISIBLE_TO_LINE = 199;
const CURSOR_FAR_FROM_LINE = 1800;
const CURSOR_FAR_TO_LINE = 1999;
const BATCH_OPS = 20;

function buildDailyLines() {
  const lines = ["# 2026-11-30", ""];
  lines.push(
    "## Events",
    "- [ ] #task **0945-1015** Standup [root:: bob] [type:: MEET] ^event-standup",
  );
  for (let i = 0; i < 40; i += 1) {
    lines.push(
      `- [ ] #task **0945-1015** Event ${i} [root:: bob] [type:: MEET] ^ev-${i}`,
    );
  }
  lines.push("", "## Pomodoros", "- [ ] () — MEET", "\t- [[#^event-standup]]", "- [ ] () — FOCUS", "\t- [[#^type-row]]");
  const themes = ["FOCUS", "WRITING", "DECKS", "ADMIN"];
  for (let i = 0; i < 60; i += 1) {
    lines.push(
      `- [ ] (25m) \u2014 ${themes[i % themes.length]} +${themes[i % themes.length]} on [[Project ${i % 12}]] ^pom-${i}`,
    );
  }
  lines.push("", "## Tasks", "", "- [ ] #task Requirement owner [type:: BUILD] ^req-owner", "\t- [ ] Requirement child", "- [ ] #task Typed task [type:: BUILD] ^type-row");
  lines.push("- [ ] #task Reply [[mail/2026/261107_lease_renewal|✉️ Lease renewal · Ada]] ^mail-thread");
  let chips = 0;
  while (lines.length < DAILY_LINES - 60) {
    const n = lines.length;
    const kind = n % 20;
    if ((kind === 0 || kind === 1) && chips < 200) {
      lines.push(`- [ ] #task Task ${n} with \`copy: payload-${n}\` and notes ^task-${n}`);
      chips += 1;
    } else if (kind === 2) {
      lines.push(`- [ ] #task Task ${n} [type:: BUILD] [scheduled:: 2026-11-30] [dependsOn:: ^task-${n - 1}] ^task-${n}`);
    } else if (kind === 3) {
      lines.push(`- [?] #task Waiting ${n} [scheduled:: 2026-12-01] ^task-${n}`);
    } else if (kind === 4) {
      lines.push(`- [ ] #task Read [[Note ${n % 50}]] and summarize **point ${n}** ^task-${n}`);
    } else {
      lines.push(`Prose line ${n} with [[Link ${n % 25}]] and enough words to resemble a real note body.`);
    }
  }
  while (lines.length < DAILY_LINES) {
    lines.push(`Prose filler ${lines.length} with [[Link]] and plain words.`);
  }
  return { lines: lines.slice(0, DAILY_LINES), chips };
}

function buildBankLines() {
  const lines = ["---", "bank: checking", "---", "", "# 2026-11", "", "## 2026-11-01"];
  for (let i = 0; i < 120; i += 1) {
    lines.push(`- [ ] $${(61.2 + i).toFixed(2)} ShopRite [cat:: groceries] ^b-${i}`);
  }
  return lines;
}

function makeDoc(lines) {
  const source = lines.join("\n");
  const starts = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return {
    length: source.length,
    sliceString(from = 0, to = source.length) {
      return source.slice(Math.max(0, from), Math.min(source.length, to));
    },
    toString: () => source,
    lineAt(pos) {
      const point = Math.max(0, Math.min(Number(pos) || 0, source.length));
      let low = 0;
      let high = starts.length - 1;
      let index = 0;
      while (low <= high) {
        const middle = (low + high) >> 1;
        if (starts[middle] <= point) {
          index = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      return { text: lines[index], from: starts[index], to: starts[index] + lines[index].length, number: index + 1 };
    },
    line(number) {
      const index = Math.max(0, Math.min(lines.length - 1, Number(number) - 1));
      return { text: lines[index], from: starts[index], to: starts[index] + lines[index].length, number: index + 1 };
    },
  };
}

function lineOffset(lines, lineIndex) {
  let offset = 0;
  for (let i = 0; i < lineIndex; i += 1) offset += lines[i].length + 1;
  return offset;
}

function stateFor(doc, { live = true, path = "2026/20261130.md", cursor = 0 } = {}) {
  const range = { from: cursor, to: cursor, head: cursor, anchor: cursor };
  return {
    doc,
    field(field) {
      if (field === editorLivePreviewField) return live;
      if (field === editorInfoField) return { file: { path } };
      throw new Error("Unknown state field");
    },
    selection: { ranges: [range], main: range },
  };
}

function makeView(lines, { fromLine = VISIBLE_FROM_LINE, toLine = VISIBLE_TO_LINE, path = "2026/20261130.md" } = {}) {
  const doc = makeDoc(lines);
  const from = lineOffset(lines, fromLine);
  const lastLine = lines[toLine] || "";
  const to = lineOffset(lines, toLine) + lastLine.length;
  return {
    state: stateFor(doc, { path }),
    _lines: lines.slice(),
    _typingLine: Math.min(Math.max(4, fromLine + 20), lines.length - 1),
    _typingToggle: false,
    _typingAt: null,
    _cursorFar: false,
    _cursorStep: 0,
    visibleRanges: [{ from, to }],
    dom: { addEventListener() {}, removeEventListener() {} },
    dispatch() {},
  };
}

// ---------------------------------------------------------------------------
// Production extension workload.
// ---------------------------------------------------------------------------

const LEDGER_HOTSPOTS = [
  "createBlockMarkExtension",
  "createTaskReqMarkExtension",
  "createBankMarkExtension",
  "createLedgerTypeMarkExtension",
  "createMailLinkMarksExtension",
  "createGmailOpenHintExtension",
  "createPomodoroThemeChipExtension",
  "createCalendarEventExtension",
  "createEventLinkTimesExtension",
];

function fakeApp() {
  return {
    vault: {
      getMarkdownFiles: () => [],
      getAbstractFileByPath: () => null,
      cachedRead: async () => null,
      on: () => ({}),
    },
    metadataCache: {
      getFileCache: () => ({ frontmatter: {
        type: "[[mail]]",
        gmail_url: "https://mail.google.com/mail/u/0/#all/thread",
        gmail_thread_id: "thread-ada",
        who: "Ada",
        turn: "yours",
        turnSince: "2026-11-30T09:00:00",
      } }),
      getFirstLinkpathDest: () => ({ path: "mail/2026/261107_lease_renewal.md" }),
      on: () => ({}),
    },
    workspace: { on: () => ({}), onLayoutReady: () => {}, getLeavesOfType: () => [], trigger: () => {} },
    plugins: { plugins: {
      "obsidian-tasks-plugin": { getTasks: () => [] },
      "bob-mail": { mailGmailOpenKeymap: 1 },
    } },
  };
}

function buildWorkload(dailyLines, bankLines) {
  const ledger = new LedgerToolsPlugin(fakeApp());
  ledger.blockMarksEnabled = true;
  ledger.blockMarkEditorViews = new Set();
  ledger.blockMarkTooltipBindings = new Map();
  ledger.blockMarkResumeDocuments = new WeakSet();
  ledger.blockMarkResumeWindows = new WeakSet();
  ledger.registerDomEvent = () => {};

  const extensionLabels = new WeakMap();
  for (const name of LEDGER_HOTSPOTS) {
    const original = ledger[name];
    ledger[name] = function productionFactoryLabel(...args) {
      const extension = original.apply(this, args);
      if (extension && typeof extension === "object") extensionLabels.set(extension, `ledger:${name}`);
      return extension;
    };
  }

  // These are the production entry points that register each target hotspot.
  // Factory wrappers only attach labels to their returned specs for coverage.
  ledger.setupTaskReqMarks();
  ledger.setupLedgerTypeMarks();
  ledger.setupBlockMarks();
  ledger.setupMailLinkMarks();
  ledger.setupGmailOpenHint();
  ledger.setupBankMarks();
  ledger.setupPomodoroThemeChips();
  ledger.setupGcalEvents();
  ledger.taskTagMarksEnabled = true;
  ledger.taskReqMarksEnabled = true;
  ledger.bankMarksSessionEnabled = true;
  ledger.bankMarksConfigLastEnabled = true;
  ledger.pomodoroThemeColorsEnabled = true;
  ledger.eventLinkTimesEnabled = true;
  ledger.calendarEventPaintingEnabled = true;
  ledger.pomodoroThemeTodayPath = () => "2026/20261130.md";
  ledger.taskTypeSources = () => ({ vocab: ["BUILD", "FIX", "FOCUS"], exempt: ["PLAN"], inventory: [] });
  const registered = ledger.extensions.map((extension) => ({
    label: extensionLabels.get(extension) || "ledger:other",
    extension,
  }));

  // Exact production registration expression from lifecycle setupEditorExtensions().
  const titleSlotExtension = LedgerToolsPlugin.helpers.propertyCardTitleSlotEditorExtension();
  ledger.registerEditorExtension(titleSlotExtension);
  registered.push({ label: "ledger:updateListener:titleSlot", extension: titleSlotExtension });
  assert.ok(titleSlotExtension._syntheticUpdateListener, "title-slot extension must be an updateListener");
  const updateListeners = [{ label: "ledger:updateListener:titleSlot", listener: titleSlotExtension.listener }];

  const viewPlugins = registered
    .filter(({ extension }) => extension && extension._syntheticViewPlugin && typeof extension.cls === "function")
    .map(({ label, extension }) => ({ label, cls: extension.cls }));

  // bob-chips Live Preview via its production onload registration path.
  const chips = new ChipsPlugin(fakeApp());
  chips.copyChipEditorViews = new Set();
  const chipsReady = chips.onload();
  const settleChips = () =>
    Promise.resolve(chipsReady).then(() => {
      assert.ok(
        Array.isArray(chips.extensions) && chips.extensions.length > 0,
        "bob-chips must register editor extensions",
      );
      const chipsViews = chips.extensions.filter((entry) => entry && entry._syntheticViewPlugin);
      assert.ok(chipsViews.length > 0, "bob-chips must register its Live Preview ViewPlugin");
      chipsViews.forEach((extension, index) => {
        const clsName = (extension.cls && extension.cls.name) || `view${index}`;
        const label = /PluginClass/.test(clsName) ? "chips:livePreview" : `chips:${clsName}`;
        viewPlugins.push({ label, cls: extension.cls });
        registered.push({ label, extension });
      });
    });

  return { ledger, chips, registered, viewPlugins, updateListeners, settleChips };
}

function decorationSize(decorations) {
  if (!decorations) return 0;
  if (Array.isArray(decorations.adds)) return decorations.adds.length;
  if (decorations._decorationNone) return 0;
  return 1;
}

function instantiateAll(viewPlugins, view) {
  return viewPlugins.map(({ label, cls }) => {
    const instance = new cls(view);
    return { label, instance, updateCalls: 0 };
  });
}

function dispatchTyping(instances, updateListeners, view) {
  const startState = view.state;
  const line = view._lines[view._typingLine];
  const at = view._typingAt === null
    ? Math.min(line.length, Math.max(8, Math.floor(line.length / 2)))
    : view._typingAt;
  view._typingAt = at;
  const nextLine = view._typingToggle
    ? `${line.slice(0, at)}${line.slice(at + 1)}`
    : `${line.slice(0, at)}x${line.slice(at)}`;
  if (view._typingToggle) assert.equal(line[at], "x", "the prior insert must be removed from the document");
  view._typingToggle = !view._typingToggle;
  view._lines = view._lines.slice();
  view._lines[view._typingLine] = nextLine;
  const doc = makeDoc(view._lines);
  const cursor = lineOffset(view._lines, view._typingLine) + at + (view._typingToggle ? 1 : 0);
  const state = stateFor(doc, { path: startState.field(editorInfoField).file.path, cursor });
  view.state = state;
  const transaction = { startState, state, docChanged: true, selectionSet: true, effects: [], changes: { empty: false } };
  const update = { docChanged: true, viewportChanged: false, selectionSet: true, view, state, startState, transactions: [transaction] };
  for (const entry of instances) {
    entry.instance.update(update);
    entry.updateCalls += 1;
  }
  for (const { listener } of updateListeners) listener(update);
}

function dispatchCursor(instances, updateListeners, view) {
  const startState = view.state;
  view._cursorFar = !view._cursorFar;
  view._cursorStep += 1;
  const longNote = view._lines.length > CURSOR_FAR_TO_LINE;
  const fromLine = longNote
    ? (view._cursorFar ? CURSOR_FAR_FROM_LINE : VISIBLE_FROM_LINE)
    : (view._cursorFar ? Math.floor(view._lines.length * 0.7) : 0);
  const toLine = longNote
    ? (view._cursorFar ? CURSOR_FAR_TO_LINE : VISIBLE_TO_LINE)
    : (view._cursorFar ? view._lines.length - 1 : Math.min(50, view._lines.length - 1));
  const cursor = lineOffset(view._lines, Math.min(toLine, fromLine + (view._cursorFar ? 5 : 25)));
  const state = stateFor(startState.doc, { path: startState.field(editorInfoField).file.path, cursor });
  view.state = state;
  view.visibleRanges = [{
    from: lineOffset(view._lines, fromLine),
    to: lineOffset(view._lines, toLine) + view._lines[toLine].length,
  }];
  const transaction = { startState, state, docChanged: false, selectionSet: true, effects: [], changes: { empty: true } };
  const update = { docChanged: false, viewportChanged: true, selectionSet: true, view, state, startState, transactions: [transaction] };
  for (const entry of instances) {
    entry.instance.update(update);
    entry.updateCalls += 1;
  }
  for (const { listener } of updateListeners) listener(update);
}

// Budgets: max baseline best x 1.25, rounded UP to the next 0.5 ms.
// Historical budget evidence (athena, Node 22.14.0, SHA 460476d8, 2000-line
// daily note with 183 chips + 126-line bank note, batch 20 ops across two
// daily views and one bank view, 3 warmups, 7 samples per run):
//   typing bests: 1.92 / 1.69 / 1.66 / 1.66 ms per op -> 1.92*1.25=2.40 -> 2.5 ms
//   cursor bests: 10.76 / 8.24 / 8.17 / 8.14 ms per op -> 10.76*1.25=13.45 -> 13.5 ms
// Current calibration (unchanged tree, athena, Node 20.19.2, process.cpuUsage,
// load averages 2.0/2.1/2.8, 64 CPUs; 3 warmups and 7 batches of 20 ops each):
//   typing per-run bests 10.91 / 11.12 / 10.54 ms/op -> 11.12*1.25=13.90 -> 14 ms
//   cursor per-run bests 10.72 / 10.53 / 11.04 ms/op -> 11.04*1.25=13.80 -> 14 ms
// These runs use production registration paths, persistent editor instances,
// actual document transitions, and home/far viewport crossings. The previous
// 2.5/13.5 ms budgets used a narrower synthetic workload and are not comparable.
const TYPING_BUDGET_MS = 14;
const CURSOR_BUDGET_MS = 14;

test("synthetic editor updates fit CPU budgets (typing vs cursor)", async () => {
  const { lines: dailyLines, chips } = buildDailyLines();
  assert.equal(dailyLines.length, DAILY_LINES);
  assert.ok(chips >= 100, `fixture must carry chips for the Live Preview path (saw ${chips})`);
  const bankLines = buildBankLines();

  const workload = buildWorkload(dailyLines, bankLines);
  await workload.settleChips();
  assert.ok(workload.registered.length >= 11, `expected >=11 registered extensions, saw ${workload.registered.length}`);
  for (const name of LEDGER_HOTSPOTS) {
    assert.ok(workload.registered.some((entry) => entry.label === `ledger:${name}`), `${name} must be registered`);
  }

  const dailyView = makeView(dailyLines, { fromLine: VISIBLE_FROM_LINE, toLine: VISIBLE_TO_LINE });
  const bankView = makeView(bankLines, { fromLine: 0, toLine: bankLines.length - 1, path: "bank/2026-11.md" });

  // Correctness: each actual setup API registered its target extension, and
  // the fixture produces output from every required production renderer.
  const mailLine = dailyLines.findIndex((line) => line.includes("mail/2026/261107_lease_renewal"));
  const mailCursor = lineOffset(dailyLines, mailLine);
  dailyView.state = stateFor(dailyView.state.doc, { cursor: mailCursor });
  const probe = instantiateAll(workload.viewPlugins, dailyView);
  const bankPlugins = workload.viewPlugins.filter((entry) => entry.label === "ledger:createBankMarkExtension");
  assert.equal(bankPlugins.length, 1, "bank marks must be registered once via setupBankMarks");
  const bankProbe = new bankPlugins[0].cls(bankView);
  const probeUpdate = {
    docChanged: true,
    viewportChanged: false,
    selectionSet: false,
    view: dailyView,
    state: dailyView.state,
    startState: dailyView.state,
    transactions: [],
  };
  for (const entry of probe) {
    entry.instance.update(probeUpdate);
    entry.updateCalls += 1;
  }
  for (const { listener } of workload.updateListeners) listener(probeUpdate);
  bankProbe.update({ docChanged: true, view: bankView, state: bankView.state, startState: bankView.state, transactions: [] });
  for (const entry of probe) {
    assert.ok(entry.updateCalls >= 1, `${entry.label} must receive updates`);
  }
  const coverage = probe.map((entry) => ({ label: entry.label, decorations: decorationSize(entry.instance.decorations) }));
  coverage.push({ label: "ledger:createBankMarkExtension(bank-note)", decorations: decorationSize(bankProbe.decorations) });
  for (const name of LEDGER_HOTSPOTS) {
    if (name === "createBankMarkExtension") continue;
    const rendered = coverage.find((entry) => entry.label === `ledger:${name}`);
    assert.ok(rendered && rendered.decorations > 0, `${name} must render fixture output: ${JSON.stringify(coverage)}`);
  }
  assert.ok(coverage.find((entry) => entry.label.includes("chips:livePreview"))?.decorations > 0, "bob-chips must render fixture output");
  assert.ok(coverage.find((entry) => entry.label === "ledger:createBankMarkExtension(bank-note)")?.decorations > 0, "bank-note renderer must render fixture rows");
  const totalDecorations = coverage.reduce((sum, entry) => sum + entry.decorations, 0);
  assert.ok(totalDecorations > 0, `expected nonempty decoration output, saw ${JSON.stringify(coverage)}`);

  // First-use cost is captured separately (cold construction + first dispatch).
  const coldStart = process.hrtime.bigint();
  const coldView = makeView(dailyLines);
  const coldInstances = instantiateAll(workload.viewPlugins, coldView);
  dispatchTyping(coldInstances, workload.updateListeners, coldView);
  const firstUseMs = Number(process.hrtime.bigint() - coldStart) / 1e6;

  // Steady-state typing: insertion/deletion batches outside fixture setup.
  // Every batch fans out across daily + bank views so each sample has
  // identical composition (no cross-sample view alternation).
  const typingDaily = makeView(dailyLines);
  const typingBank = makeView(bankLines, { toLine: bankLines.length - 1, path: "bank/2026-11.md" });
  const typingDailySecond = makeView(dailyLines);
  const typingSets = [
    { view: typingDaily, instances: instantiateAll(workload.viewPlugins, typingDaily) },
    { view: typingDailySecond, instances: instantiateAll(workload.viewPlugins, typingDailySecond) },
    { view: typingBank, instances: instantiateAll(workload.viewPlugins, typingBank) },
  ];
  const typingRun = () => {
    for (let i = 0; i < BATCH_OPS; i += 1) {
      const set = typingSets[i % typingSets.length];
      dispatchTyping(set.instances, workload.updateListeners, set.view);
    }
  };
  const typing = sampleCpuWork(() => typingRun, { warmups: 3, samples: 7 });
  const typingPerOp = typing.cpuSamples.map((sample) => sample / BATCH_OPS);
  const typingBest = Math.min(...typingPerOp);
  const typingSorted = typingPerOp.slice().sort((a, b) => a - b);
  const typingMedian = typingSorted[Math.floor(typingSorted.length / 2)];
  const typingP95 = typingSorted[Math.min(typingSorted.length - 1, Math.ceil(0.95 * typingSorted.length) - 1)];

  // Steady-state cursor: pure selection movement, including a viewport jump.
  // Every batch covers both the home viewport and the far viewport so each
  // sample includes the boundary crossing.
  const cursorDaily = makeView(dailyLines);
  const cursorSets = [
    { view: cursorDaily, instances: instantiateAll(workload.viewPlugins, cursorDaily) },
  ];
  const cursorRun = () => {
    for (let i = 0; i < BATCH_OPS; i += 1) {
      const set = cursorSets[i % cursorSets.length];
      dispatchCursor(set.instances, workload.updateListeners, set.view);
    }
  };
  const cursor = sampleCpuWork(() => cursorRun, { warmups: 3, samples: 7 });
  const cursorPerOp = cursor.cpuSamples.map((sample) => sample / BATCH_OPS);
  const cursorBest = Math.min(...cursorPerOp);
  const cursorSorted = cursorPerOp.slice().sort((a, b) => a - b);
  const cursorMedian = cursorSorted[Math.floor(cursorSorted.length / 2)];
  const cursorP95 = cursorSorted[Math.min(cursorSorted.length - 1, Math.ceil(0.95 * cursorSorted.length) - 1)];

  const sha = require("node:child_process")
    .execSync("git rev-parse HEAD", { encoding: "utf8", cwd: require("node:path").resolve(__dirname, "..") })
    .trim();
  const detail =
    `synthetic editor updates: typing best ${typingBest.toFixed(2)} median ${typingMedian.toFixed(2)} p95 ${typingP95.toFixed(2)} ms/op ` +
    `(budget ${TYPING_BUDGET_MS} ms; batch ${BATCH_OPS} ops x${typing.cpuSamples.length}; per-op [${typingPerOp.map((v) => v.toFixed(2)).join(", ")}]); ` +
    `cursor best ${cursorBest.toFixed(2)} median ${cursorMedian.toFixed(2)} p95 ${cursorP95.toFixed(2)} ms/op ` +
    `(budget ${CURSOR_BUDGET_MS} ms; batch ${BATCH_OPS} ops x${cursorPerOp.length}; per-op [${cursorPerOp.map((v) => v.toFixed(2)).join(", ")}]); ` +
    `first-use ${firstUseMs.toFixed(2)} ms total for all target extensions and one daily-note update; ` +
    `coverage ${JSON.stringify(coverage)}; fixture ${DAILY_LINES} daily lines (${chips} chips) + ${bankLines.length} bank lines; ` +
    `visible ${VISIBLE_FROM_LINE}-${VISIBLE_TO_LINE} then ${CURSOR_FAR_FROM_LINE}-${CURSOR_FAR_TO_LINE}; ` +
    `clock ${cpuClockSource()}; load ${os.loadavg().map((v) => v.toFixed(1)).join("/")} on ${os.cpus().length} cpus; ` +
    `node ${process.version} sha ${sha}`;

  assert.ok(
    isWithinCpuBudget(typingPerOp, TYPING_BUDGET_MS),
    `typing budget exceeded: ${cpuBudgetDiagnostic("typing", typingPerOp, typing.wallSamples.map((w) => w / BATCH_OPS), TYPING_BUDGET_MS)} | ${detail}`,
  );
  assert.ok(
    isWithinCpuBudget(cursorPerOp, CURSOR_BUDGET_MS),
    `cursor budget exceeded: ${cpuBudgetDiagnostic("cursor", cursorPerOp, cursor.wallSamples.map((w) => w / BATCH_OPS), CURSOR_BUDGET_MS)} | ${detail}`,
  );
  console.log(`[budgets] ${detail}`);
});

test("a deliberately expensive update breaches the gate", async () => {
  const { lines: dailyLines } = buildDailyLines();
  const workload = buildWorkload(dailyLines, buildBankLines());
  await workload.settleChips();
  const instances = instantiateAll(workload.viewPlugins, makeView(dailyLines));
  const view = makeView(dailyLines);
  const makeExpensiveRun = () => () => {
    const end = performance.now() + TYPING_BUDGET_MS + 25;
    while (performance.now() < end) {
      // Busy-loop: simulate a pathological decoration pass.
    }
    dispatchTyping(instances, workload.updateListeners, view);
  };
  const { cpuSamples } = sampleCpuWork(makeExpensiveRun, { warmups: 1, samples: 3 });
  const perOp = cpuSamples;
  assert.ok(
    !isWithinCpuBudget(perOp, TYPING_BUDGET_MS),
    `expensive workload should breach the typing budget ${TYPING_BUDGET_MS} ms (saw best ${Math.min(...perOp).toFixed(2)} ms)`,
  );
});
