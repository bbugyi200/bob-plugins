require("./hermetic-bob-env.cjs");
const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const { ModalStub } = require("./modal-harness.cjs");

// GapNoteModal extends the Obsidian Modal base at load: stub Obsidian with
// the modal-harness Modal BEFORE the shared harness loads (and caches) the
// bundle. Track opened modals so the dismissal tests can skip the card.
const openedModals = [];
class TestModal extends ModalStub {
  constructor(...args) {
    super(...args);
    openedModals.push(this);
  }
}
class TestNotice {
  constructor(message) {
    TestNotice.messages.push(String(message));
  }
}
TestNotice.messages = [];
class TestPlugin {
  constructor(app) {
    this.app = app;
  }
}
const originalLoad = Module._load;
Module._load = function loadGapNotePromptObsidian(request, parent, isMain) {
  if (request === "obsidian") {
    return {
      MarkdownView: class TestMarkdownView {},
      MarkdownRenderer: { render: () => Promise.resolve() },
      Modal: TestModal,
      Notice: TestNotice,
      Platform: { isDesktopApp: true },
      Plugin: TestPlugin,
      normalizePath: (value) => value,
      parseYaml: (text) => JSON.parse(text),
    };
  }
  if (request === "@codemirror/state") {
    return { Prec: { highest: (value) => value } };
  }
  if (request === "@codemirror/view") {
    return {
      EditorView: { updateListener: { of: (listener) => ({ listener }) } },
      keymap: { of: (value) => value },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};
require("../plugins/bob-ledger-tools/main.js");
const { helpers } = require("./ledger-tools-harness.cjs");

function sampleOffer(overrides = {}) {
  return {
    key: "2026-12-01@1115",
    date: "2026-12-01",
    pin: "1115",
    start: "11:15",
    end: "13:15",
    open: false,
    minutes: 120,
    fill: "x=~1115",
    before: { name: "MEET", start: "10:45", end: "11:15", clock: "worked", hue: "#123456" },
    after: { name: "BUILD", start: "13:15", end: "13:15", clock: "worked", hue: "#654321", running: true },
    display: {
      kicker: "GAP · 11:15–13:15 · 2h 00m",
      prompt: "What filled it?",
      hint: "◦ gap 11:15–13:15 · 2h 00m · note it: bob gaps note -- <what filled it>",
    },
    ...overrides,
  };
}

function offerReport(offer, threshold = 15) {
  return JSON.stringify({
    schema_version: 1,
    ok: true,
    threshold_minutes: threshold,
    offer,
  });
}

test("gap offer decode matches the bob gaps offer contract", () => {
  const decoded = helpers.gapNoteOfferDecodeReport(offerReport(sampleOffer()), "");
  assert.equal(decoded.ok, true);
  assert.equal(decoded.offer.key, "2026-12-01@1115");
  assert.equal(decoded.offer.pin, "1115");
  assert.equal(decoded.thresholdMinutes, 15);
  const empty = helpers.gapNoteOfferDecodeReport(offerReport(null), "");
  assert.equal(empty.ok, true);
  assert.equal(empty.offer, null);
  assert.equal(helpers.gapNoteOfferDecodeReport("not json", "boom").code, "bad-json");
  assert.equal(helpers.gapNoteOfferDecodeReport(JSON.stringify({ schema_version: 2, ok: true }), "").code, "schema-mismatch");
  const refused = helpers.gapNoteOfferDecodeReport(
    JSON.stringify({ schema_version: 1, ok: false, error: { code: "no_daily_note", message: "no note" } }),
    "",
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.code, "no_daily_note");
  const malformed = helpers.gapNoteOfferDecodeReport(offerReport({ bogus: true }), "");
  assert.equal(malformed.ok, false);
  assert.equal(malformed.code, "bad-shape");
});

function promptHost(overrides = {}) {
  const host = Object.create(helpers.BobLedgerToolsGapNotePromptsMixin.prototype);
  return Object.assign(host, {
    app: { plugins: { plugins: {} }, vault: {}, workspace: {} },
    gapNoteDismissals: null,
    supportResult: true,
    fetchResult: { ok: true, offer: null, thresholdMinutes: 15 },
    fetchCalls: [],
    logHistoryIsDesktop: () => true,
    async gapNotesSupported() {
      return this.supportResult;
    },
    async gapNotesSpawnFetch(args) {
      this.fetchCalls.push(args);
      return this.fetchResult;
    },
    ...overrides,
  });
}

test("offerForLine rejects bad lines, mobile, and unsupported bobs", async () => {
  assert.deepEqual((await promptHost().gapNoteOfferForLine(0)).reason, "invalid-line");
  assert.deepEqual((await promptHost().gapNoteOfferForLine("abc")).reason, "invalid-line");
  const mobile = promptHost({ logHistoryIsDesktop: () => false });
  assert.deepEqual((await mobile.gapNoteOfferForLine(12)).reason, "unavailable");
  assert.equal(mobile.fetchCalls.length, 0);
  const old = promptHost({ supportResult: false });
  assert.deepEqual((await old.gapNoteOfferForLine(12)).reason, "unsupported");
  assert.equal(old.fetchCalls.length, 0);
});

test("offerForLine spawns bob gaps offer with the 1-based line", async () => {
  const host = promptHost({
    fetchResult: { ok: true, offer: helpers.gapNoteNormalizeOffer(sampleOffer()), thresholdMinutes: 15 },
  });
  const result = await host.gapNoteOfferForLine(13);
  assert.equal(result.ok, true);
  assert.equal(result.offer.key, "2026-12-01@1115");
  assert.deepEqual(host.fetchCalls, [["gaps", "offer", "-l", "13", "-f", "json"]]);
});

test("offerForLine reports fetch failures without throwing", async () => {
  const host = promptHost({ fetchResult: { ok: false, code: "no_daily_note", message: "no note" } });
  const result = await host.gapNoteOfferForLine(13);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "fetch-failed");
});

test("dismissals suppress the same key until the gap grows a threshold", async () => {
  const host = promptHost({
    fetchResult: { ok: true, offer: helpers.gapNoteNormalizeOffer(sampleOffer()), thresholdMinutes: 15 },
  });
  assert.equal(host.gapNoteOfferSuppressed(host.fetchResult.offer, 15), false);
  host.gapNoteOfferRemember(host.fetchResult.offer);
  assert.equal(host.gapNoteOfferSuppressed(host.fetchResult.offer, 15), true);
  const grown = helpers.gapNoteNormalizeOffer(sampleOffer({ minutes: 140 }));
  assert.equal(host.gapNoteOfferSuppressed(grown, 15), false);
  const short = helpers.gapNoteNormalizeOffer(sampleOffer({ minutes: 134 }));
  assert.equal(host.gapNoteOfferSuppressed(short, 15), true);
  const dismissed = await host.gapNoteOfferForLine(13);
  assert.equal(dismissed.ok, true);
  assert.equal(dismissed.offer, null);
  assert.equal(dismissed.reason, "dismissed");
});

test("gapNotes.open records a dismissal when an offer card is skipped", async () => {
  openedModals.length = 0;
  const host = promptHost({ supportResult: true });
  // gapNotesOpen lives on the card mixin: borrow it onto the prompts host.
  host.gapNotesOpen = helpers.BobLedgerToolsGapNoteCardMixin.prototype.gapNotesOpen;
  host.gapNotesSupport = null;
  const offer = helpers.gapNoteNormalizeOffer(sampleOffer());
  const opened = await host.gapNotesOpen({ offer });
  assert.equal(opened.ok, true);
  assert.equal(openedModals.length, 1);
  openedModals[0].skipNote();
  assert.equal(host.gapNoteDismissals.get("2026-12-01@1115"), 120);
});

test("maybePrompt stays silent off today, without a line, and without an offer", async () => {
  const host = promptHost();
  host.gapNotePathIsToday = () => false;
  const offToday = await host.gapNoteMaybePromptForLine(13, { path: "2026/20261201.md" });
  assert.deepEqual(offToday, { prompted: false, reason: "not-today" });
  assert.equal(host.fetchCalls.length, 0);
  host.gapNotePathIsToday = () => true;
  assert.deepEqual(
    (await host.gapNoteMaybePromptForLine(0, { path: "today.md" })).reason,
    "invalid-line",
  );
  const silent = await host.gapNoteMaybePromptForLine(13, { path: "today.md", view: null });
  assert.deepEqual(silent, { prompted: false, reason: "no-offer" });
});

test("maybePrompt saves the view and opens the card for an offer", async () => {
  const host = promptHost({
    fetchResult: { ok: true, offer: helpers.gapNoteNormalizeOffer(sampleOffer()), thresholdMinutes: 15 },
  });
  host.gapNotePathIsToday = () => true;
  const saved = [];
  const opened = [];
  host.gapNotesOpen = async (args) => {
    opened.push(args);
    return { ok: true };
  };
  const view = { save: async () => { saved.push(true); } };
  const result = await host.gapNoteMaybePromptForLine(13, { path: "today.md", view });
  assert.deepEqual(result, { prompted: true });
  assert.equal(saved.length, 1);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].offer.key, "2026-12-01@1115");
});

test("maybePrompt restores the snippet caret when the card is skipped", async () => {
  const host = promptHost({
    fetchResult: { ok: true, offer: helpers.gapNoteNormalizeOffer(sampleOffer()), thresholdMinutes: 15 },
  });
  host.gapNotePathIsToday = () => true;
  let done = null;
  host.gapNotesOpen = async (args, options) => {
    done = options && options.onDone;
    return { ok: true };
  };
  const cursors = [];
  const editor = {
    getCursor: () => ({ line: 41, ch: 7 }),
    setCursor: (pos) => { cursors.push(pos); },
  };
  const result = await host.gapNoteMaybePromptForLine(42, {
    path: "today.md",
    view: null,
    editor,
    restoreCaret: true,
  });
  assert.deepEqual(result, { prompted: true });
  assert.equal(typeof done, "function");
  done({ ok: true, skipped: true });
  assert.deepEqual(cursors, [{ line: 41, ch: 7 }]);
});

test("snippet wrapper prompts only for range expansions that land", () => {
  const prompted = [];
  const host = Object.create(helpers.BobLedgerToolsGapNotePromptsMixin.prototype);
  Object.assign(host, {
    pending: null,
    expanded: true,
    findEditorExpansion: () => host.pending,
    expandFromEditor: () => host.expanded,
    gapNoteMaybePromptForLine: (line, opts) => {
      prompted.push({ line, opts });
      return Promise.resolve({ prompted: true });
    },
  });
  const editor = { getCursor: () => ({ line: 9, ch: 3 }) };
  host.pending = { range: "09:00–09:25" };
  assert.equal(host.expandEditorSnippetWithGapNotePrompt(editor, null, { path: "today.md" }, null), true);
  assert.equal(prompted.length, 1);
  assert.equal(prompted[0].line, 10);
  host.pending = { text: "09:00" };
  host.expandEditorSnippetWithGapNotePrompt(editor, null, { path: "today.md" }, null);
  assert.equal(prompted.length, 1);
  host.pending = { range: "09:00–09:25" };
  host.expanded = false;
  host.expandEditorSnippetWithGapNotePrompt(editor, null, { path: "today.md" }, null);
  assert.equal(prompted.length, 1);
});
