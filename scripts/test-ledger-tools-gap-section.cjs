// Tests for the bob-ledger-tools `## Gaps` section paint
// (`obsidian_section`). The model is pure: join geometry arrives from
// bob's `day_span` block, the parser twin owns the rows, and ghost rows
// are decoration that never write. Contract: bob-cli `docs/gap-notes.md`.
require("./hermetic-bob-env.cjs");
const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const { ModalStub } = require("./modal-harness.cjs");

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
Module._load = function loadGapSectionObsidian(request, parent, isMain) {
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

function fakeEl(tag) {
  const attrs = {};
  const el = {
    tag,
    attrs,
    children: [],
    textContent: "",
    handlers: {},
    setAttribute: (key, value) => {
      attrs[key] = String(value);
    },
    getAttribute: (key) =>
      Object.prototype.hasOwnProperty.call(attrs, key)
        ? attrs[key]
        : null,
    removeAttribute: (key) => {
      delete attrs[key];
    },
    appendChild: (child) => {
      el.children.push(child);
      return child;
    },
    addEventListener: (name, handler) => {
      el.handlers[name] = handler;
    },
    classList: {
      add: () => {},
      remove: () => {},
      contains: () => false,
    },
  };
  return el;
}

function fakeDoc() {
  return {
    createElement: (tag) => fakeEl(tag),
  };
}

function sampleSegments() {
  return [
    {
      kind: "session",
      start: "10:00",
      end: "10:45",
      minutes: 45,
      notes: [],
    },
    {
      kind: "gap",
      start: "10:45",
      end: "13:15",
      minutes: 150,
      notes: [
        {
          at: "11:15",
          text: "lunch + school pickup",
          line: 12,
          start: "10:45",
          end: "13:15",
          minutes: 150,
        },
      ],
    },
    {
      kind: "gap",
      start: "14:15",
      end: "14:50",
      minutes: 35,
      notes: [],
    },
    {
      kind: "gap",
      start: "15:00",
      end: "15:10",
      minutes: 10,
      notes: [],
    },
  ];
}

function sampleBlock() {
  return {
    gap_notes: {
      noted: 1,
      noteworthy: 3,
      noted_minutes: 150,
      threshold_minutes: 15,
      covered: [
        {
          at: "09:00",
          text: "standup coffee",
          line: 10,
          session: {
            name: "MEET",
            start: "08:30",
            end: "09:30",
            line: 4,
          },
        },
      ],
      outside: [
        {
          at: "07:00",
          text: "early pages",
          line: 8,
          reason: "before_span",
        },
      ],
      display: {
        summary: "\u25CB 1 of 3 noted \u00B7 2h 30m of 3h 35m",
      },
    },
  };
}

test("gap section minutes mirror bob format_minutes", () => {
  assert.equal(helpers.gapSectionFormatMinutes(0), "0m");
  assert.equal(helpers.gapSectionFormatMinutes(35), "35m");
  assert.equal(helpers.gapSectionFormatMinutes(59), "59m");
  assert.equal(helpers.gapSectionFormatMinutes(60), "1h 00m");
  assert.equal(helpers.gapSectionFormatMinutes(120), "2h 00m");
  assert.equal(helpers.gapSectionFormatMinutes(150), "2h 30m");
  assert.equal(helpers.gapSectionFormatMinutes(295), "4h 55m");
  assert.equal(helpers.gapSectionFormatMinutes(-3), "0m");
  assert.equal(helpers.gapSectionFormatMinutes("nope"), "0m");
});

test("gap section pins normalize to quiet HH:MM and compact HHMM", () => {
  assert.equal(helpers.gapSectionColonPin("0845"), "08:45");
  assert.equal(helpers.gapSectionColonPin("8:45"), "08:45");
  assert.equal(helpers.gapSectionColonPin(845), "14:05");
  assert.equal(helpers.gapSectionColonPin("2530"), null);
  assert.equal(helpers.gapSectionColonPin("nope"), null);
  assert.equal(helpers.gapSectionCompactPin("14:15"), "1415");
  assert.equal(helpers.gapSectionCompactPin("0845"), "0845");
  assert.equal(helpers.gapSectionCompactPin("25:00"), null);
});

test("gap section decode keeps covered, outside, threshold, and summary", () => {
  const decoded = helpers.gapSectionDecodeNotes(sampleBlock());
  assert.equal(decoded.noted, 1);
  assert.equal(decoded.noteworthy, 3);
  assert.equal(decoded.thresholdMinutes, 15);
  assert.equal(
    decoded.summary,
    "\u25CB 1 of 3 noted \u00B7 2h 30m of 3h 35m",
  );
  assert.equal(decoded.covered.length, 1);
  assert.equal(decoded.covered[0].sessionName, "MEET");
  assert.equal(decoded.outside.length, 1);
  assert.equal(decoded.outside[0].reason, "before_span");
  assert.equal(helpers.gapSectionDecodeNotes({}), null);
  assert.equal(helpers.gapSectionDecodeNotes(null), null);
});

test("gap section locate prefers the source line, then pin plus text", () => {
  const segments = sampleSegments();
  const decoded = helpers.gapSectionDecodeNotes(sampleBlock());
  const byLine = helpers.gapSectionLocateNote(
    { kind: "note", minutes: 675, hhmm: "1115", text: "lunch + school pickup", line: 12 },
    segments,
    decoded,
  );
  assert.equal(byLine.kind, "attached");
  assert.equal(byLine.note.start, "10:45");
  assert.equal(byLine.note.end, "13:15");
  const byPinText = helpers.gapSectionLocateNote(
    { kind: "note", minutes: 675, hhmm: "1115", text: "lunch + school pickup", line: 99 },
    segments,
    decoded,
  );
  assert.equal(byPinText.kind, "attached");
  const covered = helpers.gapSectionLocateNote(
    { kind: "note", minutes: 540, hhmm: "0900", text: "standup coffee", line: 10 },
    segments,
    decoded,
  );
  assert.equal(covered.kind, "covered");
  assert.equal(covered.entry.sessionName, "MEET");
  const outside = helpers.gapSectionLocateNote(
    { kind: "note", minutes: 420, hhmm: "0700", text: "early pages", line: 8 },
    segments,
    decoded,
  );
  assert.equal(outside.kind, "outside");
  const missing = helpers.gapSectionLocateNote(
    { kind: "note", minutes: 855, hhmm: "1415", text: "unmatched", line: 14 },
    segments,
    decoded,
  );
  assert.equal(missing, null);
});

test("gap section row paint covers noted, covered, outside, and diagnostics", () => {
  const segments = sampleSegments();
  const decoded = helpers.gapSectionDecodeNotes(sampleBlock());
  const noted = helpers.gapSectionRowPaint(
    { kind: "note", minutes: 675, hhmm: "1115", text: "lunch + school pickup", line: 12 },
    helpers.gapSectionLocateNote(
      { kind: "note", minutes: 675, hhmm: "1115", text: "lunch + school pickup", line: 12 },
      segments,
      decoded,
    ),
  );
  assert.equal(noted.tone, "noted");
  assert.equal(noted.pill, "10:45\u201313:15 \u00B7 2h 30m");
  assert.equal(noted.pin, "11:15");
  const covered = helpers.gapSectionRowPaint(
    { kind: "note", minutes: 540, hhmm: "0900", text: "standup coffee", line: 10 },
    { kind: "covered", entry: decoded.covered[0] },
  );
  assert.equal(covered.tone, "covered");
  assert.equal(covered.label, "covered by MEET");
  const outside = helpers.gapSectionRowPaint(
    { kind: "note", minutes: 420, hhmm: "0700", text: "early pages", line: 8 },
    { kind: "outside", entry: decoded.outside[0] },
  );
  assert.equal(outside.tone, "outside");
  assert.equal(outside.label, "before the first session");
  assert.equal(
    helpers.gapSectionOutsideLabel("after_span"),
    "after the last session",
  );
  assert.equal(helpers.gapSectionOutsideLabel("future"), "in the future");
  assert.equal(helpers.gapSectionOutsideLabel("no_span"), "no span that day");
  const plain = helpers.gapSectionRowPaint(
    { kind: "note", minutes: 675, hhmm: "1115", text: "lunch", line: 12 },
    null,
  );
  assert.equal(plain.tone, "plain");
  assert.equal(plain.pin, "11:15");
  assert.equal(
    helpers.gapSectionRowPaint({ kind: "malformed", line: 20 }, null).label,
    "needs **HHMM** text",
  );
  assert.equal(
    helpers.gapSectionRowPaint(
      { kind: "malformed", line: 20, malformedReason: "indented" },
      null,
    ).label,
    "indented \u2014 column 0 only",
  );
  assert.equal(
    helpers.gapSectionRowPaint(
      { kind: "note", line: 20, minutes: 600, hhmm: "1000", text: "x", tooLong: true },
      null,
    ).tone,
    "muted",
  );
  assert.equal(
    helpers.gapSectionRowPaint(
      {
        kind: "note",
        line: 21,
        minutes: 600,
        hhmm: "1000",
        text: "x",
        duplicatePin: true,
      },
      null,
    ).label,
    "duplicate pin \u2014 first owns the slice",
  );
});

test("gap section ghosts list only unnoted gaps at or above the threshold", () => {
  const ghosts = helpers.gapSectionGhosts(sampleSegments(), 15);
  assert.equal(ghosts.length, 1);
  assert.equal(ghosts[0].pin, "1415");
  assert.equal(ghosts[0].label, "\uFF0B 14:15\u201314:50 \u00B7 35m");
  assert.deepEqual(helpers.gapSectionGhosts(sampleSegments(), 60), []);
  assert.deepEqual(helpers.gapSectionGhosts(sampleSegments(), null), []);
  assert.deepEqual(helpers.gapSectionGhosts([], 15), []);
});

test("gap section builders stay listener-free except the ghost row", () => {
  const doc = fakeDoc();
  const pill = helpers.buildGapSectionPillElement(doc, {
    tone: "noted",
    text: "10:45\u201313:15 \u00B7 2h 30m",
  });
  assert.equal(pill.attrs.class, "bob-gap-pill bob-gap-pill--noted");
  assert.equal(
    pill.attrs["data-bob-gap-pill"],
    "10:45\u201313:15 \u00B7 2h 30m",
  );
  assert.equal(pill.textContent, "");
  assert.equal(helpers.buildGapSectionPillElement(doc, { tone: "nope", text: "x" }), null);
  const chip = helpers.buildGapSectionHeadingChipElement(
    doc,
    "\u25CB 1 of 3 noted",
  );
  assert.equal(chip.attrs.class, "bob-gap-heading-chip");
  assert.equal(
    chip.attrs["data-bob-gap-heading-summary"],
    "\u25CB 1 of 3 noted",
  );
  const pin = helpers.buildGapSectionPinElement(doc, "11:15");
  assert.equal(pin.textContent, "11:15");
  assert.equal(helpers.buildGapSectionPinElement(doc, "1115"), null);
  let opened = null;
  const ghost = helpers.buildGapSectionGhostElement(
    doc,
    { pin: "1415", start: "14:15", end: "14:50", minutes: 35, label: "\uFF0B 14:15\u201314:50 \u00B7 35m" },
    ({ pin: pinArg }) => {
      opened = pinArg;
    },
  );
  assert.equal(ghost.attrs["data-bob-gap-ghost-pin"], "1415");
  assert.equal(typeof ghost.handlers.click, "function");
  ghost.handlers.click({ preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(opened, "1415");
  opened = null;
  ghost.handlers.keydown({ key: "Enter", preventDefault: () => {} });
  assert.equal(opened, "1415");
  const inert = helpers.buildGapSectionGhostElement(
    doc,
    { pin: "1415", start: "14:15", end: "14:50", minutes: 35, label: "\uFF0B 14:15\u201314:50 \u00B7 35m" },
    null,
  );
  assert.equal(inert.attrs.class, "bob-gap-ghost");
});
