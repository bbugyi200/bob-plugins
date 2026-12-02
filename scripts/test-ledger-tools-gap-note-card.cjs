require("./hermetic-bob-env.cjs");
const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const { ModalStub } = require("./modal-harness.cjs");

// GapNoteModal extends the Obsidian Modal base at load: stub Obsidian with
// the modal-harness Modal BEFORE the shared harness loads (and caches) the
// bundle. The shared ledger-tools harness intentionally stays Modal-free so
// modal base-class branches elsewhere keep their stub-env fallback path.
class TestModal extends ModalStub {}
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
Module._load = function loadGapNoteCardObsidian(request, parent, isMain) {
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

test("gap note offer normalization keeps the card anatomy", () => {
  const offer = helpers.gapNoteNormalizeOffer(sampleOffer());
  assert.equal(offer.pin, "1115");
  assert.equal(offer.fill, "x=~1115");
  assert.equal(offer.display.kicker, "GAP · 11:15–13:15 · 2h 00m");
  assert.equal(offer.before.name, "MEET");
  assert.equal(offer.after.running, true);
  assert.equal(helpers.gapNoteNormalizeOffer({ offer: sampleOffer() }).key, "2026-12-01@1115");
  assert.equal(helpers.gapNoteNormalizeOffer({ pin: "9999" }), null);
  assert.equal(helpers.gapNoteNormalizeOffer(null), null);
  assert.equal(helpers.gapNoteNormalizeOffer({ ...sampleOffer(), pin: "8:45" }).pin, "0845");
});

test("gap note open requests accept an offer or an explicit date and pin", () => {
  const viaOffer = helpers.gapNoteOpenRequest({ offer: sampleOffer() });
  assert.equal(viaOffer.kind, "offer");
  const viaPin = helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "1115" });
  assert.equal(viaPin.kind, "pin");
  assert.equal(helpers.gapNoteCardPin(viaPin), "1115");
  assert.equal(helpers.gapNoteCardDate(viaOffer), "2026-12-01");
  assert.equal(helpers.gapNoteOpenRequest({ date: "2026-13-40", pin: "1115" }), null);
  assert.equal(helpers.gapNoteOpenRequest({ date: "2026-12-01" }), null);
  assert.equal(helpers.gapNoteOpenRequest({}), null);
});

test("gap note receipt and refusal copy follow the card contract", () => {
  assert.equal(
    helpers.gapNoteReceiptText({ start: "11:15", end: "13:15", text: "lunch with Sam" }),
    "◦ Noted 11:15–13:15 · lunch with Sam",
  );
  assert.equal(helpers.gapNoteReceiptText(null), null);
  assert.match(helpers.gapNoteRefusalMessage("gap_note_pin_covered"), /covered/);
  assert.match(helpers.gapNoteRefusalMessage("gap_note_too_long"), /200/);
  assert.match(helpers.gapNoteRefusalMessage("stale_note", "the daily note changed"), /changed/);
  assert.equal(helpers.gapNoteRefusalMessage("unknown-code", "bob says no"), "bob says no");
  assert.equal(helpers.gapNoteFillText("1115"), "x=~1115");
  assert.equal(helpers.gapNoteFillText("25:00"), null);
  assert.match(helpers.gapNoteMiniRibbonText(sampleOffer()), /MEET.*◦.*BUILD.*now/);
});

test("gap note spawn args and dry-run decode match the CLI contract", () => {
  assert.deepEqual(
    helpers.gapNoteSpawnArgs("2026-12-01", "1115", "lunch", true),
    ["gaps", "note", "-D", "2026-12-01", "-a", "1115", "-f", "json", "-d", "--", "lunch"],
  );
  const receipt = { at: "1115", text: "lunch", line: 9, start: "11:15", end: "13:15", minutes: 120, open: false };
  const decoded = helpers.gapNoteDecodeNoteReport(
    JSON.stringify({ schema_version: 1, ok: true, date: "2026-12-01", note: receipt, replaced: false, cleared: false, dry_run: true }),
    "",
  );
  assert.equal(decoded.ok, true);
  assert.equal(decoded.dryRun, true);
  assert.deepEqual(decoded.note, receipt);
  const refused = helpers.gapNoteDecodeNoteReport(
    JSON.stringify({ schema_version: 1, ok: false, error: { code: "gap_note_pin_covered", message: "covered" } }),
    "",
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.code, "gap_note_pin_covered");
  assert.equal(helpers.gapNoteDecodeNoteReport("not json", "boom").code, "bad-json");
  assert.equal(helpers.gapNoteDecodeNoteReport(JSON.stringify({ schema_version: 2, ok: true }), "").code, "schema-mismatch");
});

function stubApp(overrides = {}) {
  return {
    plugins: { plugins: {} },
    vault: {},
    workspace: {},
    ...overrides,
  };
}

function openCard(app, plugin, request) {
  const modal = new helpers.GapNoteModal(app, plugin, request);
  modal.open();
  return modal;
}

function findByClass(root, name) {
  if (root.classes && root.classes.includes(name)) return root;
  for (const child of root.children || []) {
    const found = findByClass(child, name);
    if (found) return found;
  }
  return null;
}

function textOf(root) {
  const parts = [];
  if (root.textContent) parts.push(root.textContent);
  for (const child of root.children || []) parts.push(textOf(child));
  return parts.join("");
}

function keyEvent(key, target, extra = {}) {
  return {
    key,
    target,
    preventDefault() {},
    stopPropagation() {},
    ...extra,
  };
}

function stubPlugin(app, overrides = {}) {
  return {
    app,
    saves: [],
    async gapNoteCardSave(request, text) {
      this.saves.push({ request, text });
      return { ok: true, receipt: { at: "1115", text, line: 9, start: "11:15", end: "13:15", minutes: 120, open: false } };
    },
    async gapNoteCardCopyFill() {
      return true;
    },
    ...overrides,
  };
}

test("gap note modal renders the kicker, prompt, and fill chip", () => {
  const app = stubApp();
  const modal = openCard(app, stubPlugin(app), helpers.gapNoteOpenRequest({ offer: sampleOffer() }));
  assert.match(textOf(modal.contentEl), /GAP · 11:15–13:15 · 2h 00m/);
  assert.equal(modal.inputEl.attributes.placeholder, "What filled it?");
  assert.match(textOf(modal.contentEl), /MEET/);
  assert.match(textOf(modal.contentEl), /record it x=~1115/);
  modal.close();
});

test("gap note modal renders a pin request without an offer ribbon", () => {
  const app = stubApp();
  const modal = openCard(app, stubPlugin(app), helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "0845" }));
  assert.match(textOf(modal.contentEl), /GAP · 08:45/);
  assert.equal(modal.inputEl.attributes.placeholder, "What filled it?");
  assert.match(textOf(modal.contentEl), /record it x=~0845/);
  modal.close();
});

test("blank enter skips without saving", async () => {
  const app = stubApp();
  const plugin = stubPlugin(app);
  const modal = openCard(app, plugin, helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "0845" }));
  modal.inputEl.value = "   ";
  modal.handleCardKey(keyEvent("Enter", modal.inputEl));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(plugin.saves.length, 0);
  assert.equal(modal.isOpen, false);
});

test("enter saves the visible text and closes with a receipt", async () => {
  TestNotice.messages.length = 0;
  const app = stubApp();
  const plugin = stubPlugin(app);
  const modal = openCard(app, plugin, helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "0845" }));
  modal.inputEl.value = "coffee with Sam";
  modal.handleCardKey(keyEvent("Enter", modal.inputEl));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(plugin.saves.length, 1);
  assert.equal(plugin.saves[0].text, "coffee with Sam");
  assert.equal(modal.isOpen, false);
  assert.ok(TestNotice.messages.some((message) => message.includes("◦ Noted")), "receipt notice shows the noted range");
});

test("a refusal shows bob's message inline and keeps the draft", async () => {
  const app = stubApp();
  const plugin = stubPlugin(app, {
    async gapNoteCardSave() {
      return { ok: false, error: { code: "gap_note_pin_covered", message: "That minute is inside a session now." } };
    },
  });
  const modal = openCard(app, plugin, helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "0845" }));
  modal.inputEl.value = "coffee";
  await modal.confirmNote();
  assert.equal(modal.isOpen, true);
  assert.match(textOf(modal.errorEl), /inside a session/);
  assert.equal(modal.inputEl.value, "coffee");
  modal.close();
});

test("escape skips and q types in the input", () => {
  const app = stubApp();
  const plugin = stubPlugin(app);
  const modal = openCard(app, plugin, helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "0845" }));
  modal.inputEl.value = "q";
  const event = keyEvent("q", modal.inputEl);
  modal.handleCardKey(event);
  assert.equal(event.defaultPrevented, undefined);
  assert.equal(modal.isOpen, true);
  modal.handleCardKey(keyEvent("Escape", modal.inputEl));
  assert.equal(modal.isOpen, false);
  assert.equal(plugin.saves.length, 0);
});

test("ctrl+[ backs out like escape", () => {
  const app = stubApp();
  const modal = openCard(app, stubPlugin(app), helpers.gapNoteOpenRequest({ date: "2026-12-01", pin: "0845" }));
  modal.handleCardKey(keyEvent("[", modal.inputEl, { code: "BracketLeft", ctrlKey: true }));
  assert.equal(modal.isOpen, false);
});

test("recall band attaches with the gap kind when nav is present", () => {
  const attached = [];
  const app = stubApp({
    plugins: {
      plugins: {
        "bob-navigation-hotkeys": {
          api: {
            version: 3,
            logRecall: {
              version: 1,
              attach: (options) => {
                attached.push(options);
                return { detach() {}, handleKeydown: () => false, backOut: () => false, isRecalling: () => false };
              },
            },
          },
        },
      },
    },
  });
  const modal = openCard(app, stubPlugin(app), helpers.gapNoteOpenRequest({ offer: sampleOffer() }));
  assert.equal(attached.length, 1);
  assert.equal(attached[0].kind, "gap");
  assert.equal(attached[0].ownKeys, false);
  modal.close();
  assert.equal(modal.recallHandle, null);
});

function mixinHost(overrides = {}) {
  const host = Object.create(helpers.BobLedgerToolsGapNoteCardMixin.prototype);
  return Object.assign(host, {
    app: stubApp(),
    gapNotesSupport: null,
    supportResult: true,
    opened: [],
    async gapNotesSpawnFetch() {
      return { ok: this.supportResult };
    },
    logHistoryIsDesktop: () => true,
    ...overrides,
  });
}

test("gapNotes.supported caches one probe per session", async () => {
  let calls = 0;
  const host = mixinHost({
    async gapNotesSpawnFetch() {
      calls += 1;
      return { ok: true };
    },
  });
  assert.equal(await host.gapNotesSupported(), true);
  assert.equal(await host.gapNotesSupported(), true);
  assert.equal(calls, 1);
});

test("gapNotes.supported stays false on an older bob", async () => {
  const host = mixinHost({
    async gapNotesSpawnFetch() {
      return { ok: false, code: "bad-json", message: "error: unrecognized subcommand 'gaps'", detail: "" };
    },
  });
  assert.equal(await host.gapNotesSupported(), false);
  assert.equal(host.gapNotesSupport.checked, true);
});

test("gapNotes.open refuses invalid requests and unsupported bobs", async () => {
  const host = mixinHost();
  assert.deepEqual((await host.gapNotesOpen({})).reason, "invalid-request");
  const old = mixinHost({
    async gapNotesSpawnFetch() {
      return { ok: false, code: "bad-json", message: "error: unrecognized subcommand 'gaps'", detail: "" };
    },
  });
  assert.deepEqual((await old.gapNotesOpen({ date: "2026-12-01", pin: "0845" })).reason, "unsupported");
});
