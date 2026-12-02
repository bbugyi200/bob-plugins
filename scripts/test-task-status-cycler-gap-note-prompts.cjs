require("./hermetic-bob-env.cjs");
const assert = require("node:assert/strict");
const test = require("node:test");
const {
  TaskStatusCyclerPlugin,
  helpers,
  createTextEditor,
  createCompleteAtCursorPlugin,
} = require("./task-status-cycler-harness.cjs");

function todayDailyPathGuess() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}/${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.md`;
}

const CLOSED_LINE = "- [x] 🍅 09:00–09:25 MEET standup";

function closeEditor() {
  return createTextEditor(
    ["## Pomodoros", "- [ ] 🍅 10:00–10:25 BUILD stuff", CLOSED_LINE].join("\n"),
    { line: 2, ch: 0 },
  );
}

function closePlugin(editor, { path = todayDailyPathGuess(), gapNotes = null, view = null } = {}) {
  const plugin = createCompleteAtCursorPlugin(editor, { path });
  plugin.app.plugins = {
    plugins: gapNotes ? { "bob-ledger-tools": { api: { gapNotes } } } : {},
  };
  plugin.app.workspace.getActiveViewOfType = () => view;
  return plugin;
}

function closingEntry() {
  return { line: 2, lineText: CLOSED_LINE, name: "MEET" };
}

test("gapNoteCloseLedgerApi accepts only the v2 offer API", () => {
  assert.equal(helpers.gapNoteCloseLedgerApi(null), null);
  assert.equal(helpers.gapNoteCloseLedgerApi({}), null);
  const v1 = { plugins: { plugins: { "bob-ledger-tools": { api: { gapNotes: { version: 1 } } } } } };
  assert.equal(helpers.gapNoteCloseLedgerApi(v1), null);
  const noOffer = {
    plugins: { plugins: { "bob-ledger-tools": { api: { gapNotes: { version: 2, open: async () => ({}) } } } } },
  };
  assert.equal(helpers.gapNoteCloseLedgerApi(noOffer), null);
  const good = {
    plugins: {
      plugins: {
        "bob-ledger-tools": {
          api: { gapNotes: { version: 2, offerForLine: async () => ({}), open: async () => ({}) } },
        },
      },
    },
  };
  assert.ok(helpers.gapNoteCloseLedgerApi(good));
});

test("close prompt stays silent outside today's note", async () => {
  const editor = closeEditor();
  const calls = [];
  const plugin = closePlugin(editor, {
    path: "2020/20200101.md",
    gapNotes: {
      version: 2,
      offerForLine: async (line) => { calls.push(line); return { ok: true, offer: null }; },
      open: async () => { throw new Error("must not open"); },
    },
  });
  const result = await plugin.maybePromptGapNoteAfterPomodoroClose({
    editor,
    sourcePath: "2020/20200101.md",
    markdownView: null,
    closingEntry: closingEntry(),
  });
  assert.deepEqual(result, { prompted: false, reason: "not-today" });
  assert.equal(calls.length, 0);
});

test("close prompt stays silent without the ledger API", async () => {
  const editor = closeEditor();
  const plugin = closePlugin(editor, { gapNotes: null });
  const result = await plugin.maybePromptGapNoteAfterPomodoroClose({
    editor,
    sourcePath: todayDailyPathGuess(),
    markdownView: null,
    closingEntry: closingEntry(),
  });
  assert.deepEqual(result, { prompted: false, reason: "unavailable" });
});

test("close prompt saves, fetches the relocated line, and opens the card", async () => {
  const editor = closeEditor();
  const saved = [];
  const fetched = [];
  const opened = [];
  const offer = { key: "2026-12-01@0925", date: "2026-12-01", pin: "0925", minutes: 35 };
  const plugin = closePlugin(editor, {
    gapNotes: {
      version: 2,
      offerForLine: async (line) => { fetched.push(line); return { ok: true, offer, thresholdMinutes: 15 }; },
      open: async (args) => { opened.push(args); return { ok: true }; },
    },
    view: { file: { path: todayDailyPathGuess() }, save: async () => { saved.push(true); } },
  });
  const result = await plugin.maybePromptGapNoteAfterPomodoroClose({
    editor,
    sourcePath: todayDailyPathGuess(),
    markdownView: null,
    closingEntry: closingEntry(),
  });
  assert.deepEqual(result, { prompted: true });
  assert.equal(saved.length, 1);
  assert.deepEqual(fetched, [3]);
  assert.deepEqual(opened, [{ offer }]);
});

test("close prompt asks nothing when bob offers nothing", async () => {
  const editor = closeEditor();
  let opened = 0;
  const plugin = closePlugin(editor, {
    gapNotes: {
      version: 2,
      offerForLine: async () => ({ ok: true, offer: null, thresholdMinutes: 15 }),
      open: async () => { opened += 1; return { ok: true }; },
    },
    view: null,
  });
  const result = await plugin.maybePromptGapNoteAfterPomodoroClose({
    editor,
    sourcePath: todayDailyPathGuess(),
    markdownView: null,
    closingEntry: closingEntry(),
  });
  assert.deepEqual(result, { prompted: false, reason: "no-offer" });
  assert.equal(opened, 0);
});

test("close prompt reports a line it cannot relocate", async () => {
  const editor = closeEditor();
  let fetched = 0;
  const plugin = closePlugin(editor, {
    gapNotes: {
      version: 2,
      offerForLine: async () => { fetched += 1; return { ok: true, offer: null }; },
      open: async () => ({ ok: true }),
    },
    view: null,
  });
  const result = await plugin.maybePromptGapNoteAfterPomodoroClose({
    editor,
    sourcePath: todayDailyPathGuess(),
    markdownView: null,
    closingEntry: { line: 99, lineText: "- [x] 🍅 07:00–07:25 MISSING entry", name: "MISSING" },
  });
  assert.deepEqual(result, { prompted: false, reason: "line-unknown" });
  assert.equal(fetched, 0);
});
