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
const {
  cpuBudgetDiagnostic,
  cpuClockSource,
  isWithinCpuBudget,
  sampleCpuWork,
} = require("./cpu-work-perf-support.cjs");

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
  lines.push("## Events", "");
  for (let i = 0; i < 40; i += 1) {
    lines.push(
      `- [ ] #task Event ${i} standup 09:${String(i % 60).padStart(2, "0")} [scheduled:: 2026-11-30] ^ev-${i}`,
    );
  }
  lines.push("", "## Pomodoros", "");
  const themes = ["FOCUS", "WRITING", "DECKS", "ADMIN"];
  for (let i = 0; i < 60; i += 1) {
    lines.push(
      `- [ ] (25m) \u2014 ${themes[i % themes.length]} +${themes[i % themes.length]} on [[Project ${i % 12}]] ^pom-${i}`,
    );
  }
  lines.push("", "## Tasks", "");
  let chips = 0;
  while (lines.length < DAILY_LINES - 60) {
    const n = lines.length;
    const kind = n % 10;
    if (kind === 0 && chips < 200) {
      lines.push(`- [ ] #task Task ${n} with \`copy: payload-${n}\` and notes ^task-${n}`);
      chips += 1;
    } else if (kind === 1) {
      lines.push(`- [ ] #task Task ${n} [scheduled:: 2026-11-30] [dependsOn:: ^task-${n - 1}] ^task-${n}`);
    } else if (kind === 2) {
      lines.push(`- [?] #task Waiting ${n} [scheduled:: 2026-12-01] ^task-${n}`);
    } else if (kind === 3) {
      lines.push(`- [ ] #task Mail follow-up ${n} [mail:: thread-${n}] ^task-${n}`);
    } else if (kind === 4) {
      lines.push(`- [ ] #task Read [[Note ${n % 50}]] and summarize **point ${n}** ^task-${n}`);
    } else if (kind === 5) {
      lines.push(`- [ ] $61.20 ShopRite [cat:: groceries] ^bank-${n}`);
    } else if (kind === 6) {
      lines.push(`\`copy: fenced-${n}\` stays inline but ≠ a chip row ${n}`);
    } else if (kind === 7) {
      lines.push(`- [x] #task Done ${n} [completed:: 2026-11-29] ^task-${n}`);
    } else if (kind === 8) {
      lines.push(`Prose line ${n} with [[Link ${n % 25}]] and enough words to resemble a real note body.`);
    } else {
      lines.push(`- [ ] #task Task ${n} plain row with #task tag ^task-${n}`);
    }
  }
  while (lines.length < DAILY_LINES) {
    lines.push(`Prose filler ${lines.length} with [[Link]] and plain words.`);
  }
  return { lines: lines.slice(0, DAILY_LINES), chips };
}

function buildBankLines() {
  const lines = ["---", "bank: checking", "---", "", "# 2026-11", ""];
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
    sliceString: () => source,
    toString: () => source,
    lineAt(pos) {
      const point = Math.max(0, Math.min(Number(pos) || 0, source.length));
      let index = 0;
      for (let i = 0; i < starts.length; i += 1) {
        if (starts[i] <= point) index = i;
        else break;
      }
      return { text: lines[index], from: starts[index], to: starts[index] + lines[index].length, number: index + 1 };
    },
  };
}

function lineOffset(lines, lineIndex) {
  let offset = 0;
  for (let i = 0; i < lineIndex; i += 1) offset += lines[i].length + 1;
  return offset;
}

function stateFor(doc, { live = true, path = "daily/2026-11-30.md" } = {}) {
  return {
    doc,
    field(field) {
      if (field === editorLivePreviewField) return live;
      if (field === editorInfoField) return { file: { path } };
      throw new Error("Unknown state field");
    },
    selection: { ranges: [] },
  };
}

function makeView(lines, { fromLine = VISIBLE_FROM_LINE, toLine = VISIBLE_TO_LINE, path = "daily/2026-11-30.md" } = {}) {
  const doc = makeDoc(lines);
  const from = lineOffset(lines, fromLine);
  const lastLine = lines[toLine] || "";
  const to = lineOffset(lines, toLine) + lastLine.length;
  return {
    state: stateFor(doc, { path }),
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
    metadataCache: { getFileCache: () => null, on: () => ({}) },
    workspace: { on: () => ({}), onLayoutReady: () => {}, getLeavesOfType: () => [], trigger: () => {} },
    plugins: { plugins: { "obsidian-tasks-plugin": { getTasks: () => [] } } },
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

  const registered = [];
  const register = (label, extension) => {
    assert.ok(extension, `${label} must register (missing CodeMirror dependency or empty set must fail, not silently idle)`);
    registered.push({ label, extension });
  };

  const viewPlugins = [];
  for (const name of LEDGER_HOTSPOTS) {
    const extension = ledger[name]();
    register(`ledger:${name}`, extension);
    assert.ok(extension._syntheticViewPlugin && typeof extension.cls === "function", `${name} must be a ViewPlugin spec`);
    viewPlugins.push({ label: `ledger:${name}`, cls: extension.cls });
  }

  // One production updateListener, registered by onload in production.
  const titleSlotExtension = LedgerToolsPlugin.helpers.propertyCardTitleSlotEditorExtension();
  register("ledger:updateListener:titleSlot", titleSlotExtension);
  assert.ok(titleSlotExtension._syntheticUpdateListener, "title-slot extension must be an updateListener");
  const updateListeners = [{ label: "ledger:updateListener:titleSlot", listener: titleSlotExtension.listener }];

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
  const update = { docChanged: true, viewportChanged: false, selectionSet: false, view, state: view.state, startState: view.state, transactions: [] };
  for (const entry of instances) {
    entry.instance.update(update);
    entry.updateCalls += 1;
  }
  for (const { listener } of updateListeners) {
    try {
      listener(update);
    } catch {
      // Production listeners are best-effort; delivery still counts.
    }
  }
}

function dispatchCursor(instances, updateListeners, view) {
  const update = { docChanged: false, viewportChanged: true, selectionSet: true, view, state: view.state, startState: view.state, transactions: [] };
  for (const entry of instances) {
    entry.instance.update(update);
    entry.updateCalls += 1;
  }
  for (const { listener } of updateListeners) {
    try {
      listener(update);
    } catch {
      // Best-effort delivery still counts.
    }
  }
}

// Budgets: max baseline best x 1.25, rounded UP to the next 0.5 ms.
// Baseline evidence (athena, Node 22.14.0, SHA 460476d8, 2000-line daily note
// with 183 chips + 126-line bank note, batch 20 ops fanning out across
// daily/bank views, 3 warmups, 7 samples per run):
//   typing bests: 1.92 / 1.69 / 1.66 / 1.66 ms per op -> 1.92*1.25=2.40 -> 2.5 ms
//   cursor bests: 10.76 / 8.24 / 8.17 / 8.14 ms per op -> 10.76*1.25=13.45 -> 13.5 ms
// Cursor costs more than typing because every cursor op carries viewportChanged
// across two viewports, rebuilding all twelve ViewPlugins per op. Lower these
// ceilings only with new measured evidence, never to silence a failure.
const TYPING_BUDGET_MS = 2.5;
const CURSOR_BUDGET_MS = 13.5;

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

  const dailyView = () => makeView(dailyLines, { fromLine: VISIBLE_FROM_LINE, toLine: VISIBLE_TO_LINE });
  const bankView = () => makeView(bankLines, { fromLine: 0, toLine: bankLines.length - 1, path: "bank/2026-11.md" });
  const farView = () => makeView(dailyLines, { fromLine: CURSOR_FAR_FROM_LINE, toLine: CURSOR_FAR_TO_LINE });

  // Correctness: every required extension receives updates; output is nonempty.
  const probe = instantiateAll(workload.viewPlugins, dailyView());
  const bankCls = workload.viewPlugins.find((entry) => entry.label === "ledger:createBankMarkExtension").cls;
  const bankProbe = new bankCls(bankView());
  dispatchTyping(probe, workload.updateListeners, dailyView());
  bankProbe.update({ docChanged: true, view: bankView(), state: bankView().state, startState: bankView().state });
  for (const entry of probe) {
    assert.ok(entry.updateCalls >= 1, `${entry.label} must receive updates`);
  }
  const coverage = probe.map((entry) => ({ label: entry.label, decorations: decorationSize(entry.instance.decorations) }));
  coverage.push({ label: "ledger:createBankMarkExtension(bank-note)", decorations: decorationSize(bankProbe.decorations) });
  const totalDecorations = coverage.reduce((sum, entry) => sum + entry.decorations, 0);
  assert.ok(totalDecorations > 0, `expected nonempty decoration output, saw ${JSON.stringify(coverage)}`);

  // First-use cost is captured separately (cold construction + first dispatch).
  const coldStart = process.hrtime.bigint();
  const coldInstances = instantiateAll(workload.viewPlugins, dailyView());
  dispatchTyping(coldInstances, workload.updateListeners, dailyView());
  const firstUseMs = Number(process.hrtime.bigint() - coldStart) / 1e6;

  // Steady-state typing: insertion/deletion batches outside fixture setup.
  // Every batch fans out across daily + bank views so each sample has
  // identical composition (no cross-sample view alternation).
  const typingViews = [dailyView(), dailyView(), bankView()];
  const makeTypingRun = () => {
    const sets = typingViews.map((view) => ({ view, instances: instantiateAll(workload.viewPlugins, view) }));
    return () => {
      for (let i = 0; i < BATCH_OPS; i += 1) {
        const set = sets[i % sets.length];
        dispatchTyping(set.instances, workload.updateListeners, set.view);
      }
    };
  };
  const typing = sampleCpuWork(makeTypingRun, { warmups: 3, samples: 7 });
  const typingPerOp = typing.cpuSamples.map((sample) => sample / BATCH_OPS);
  const typingBest = Math.min(...typingPerOp);
  const typingSorted = typingPerOp.slice().sort((a, b) => a - b);
  const typingMedian = typingSorted[Math.floor(typingSorted.length / 2)];
  const typingP95 = typingSorted[Math.min(typingSorted.length - 1, Math.ceil(0.95 * typingSorted.length) - 1)];

  // Steady-state cursor: pure selection movement, including a viewport jump.
  // Every batch covers both the home viewport and the far viewport so each
  // sample includes the boundary crossing.
  const cursorViews = [dailyView(), farView()];
  const makeCursorRun = () => {
    const sets = cursorViews.map((view) => ({ view, instances: instantiateAll(workload.viewPlugins, view) }));
    return () => {
      for (let i = 0; i < BATCH_OPS; i += 1) {
        const set = sets[i % sets.length];
        dispatchCursor(set.instances, workload.updateListeners, set.view);
      }
    };
  };
  const cursor = sampleCpuWork(makeCursorRun, { warmups: 3, samples: 7 });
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
    `first-use ${(firstUseMs / BATCH_OPS).toFixed(2)} ms/op cold batch; ` +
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
    const end = Date.now() + TYPING_BUDGET_MS + 25;
    while (Date.now() < end) {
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
