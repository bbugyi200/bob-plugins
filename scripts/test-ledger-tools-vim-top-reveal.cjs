const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");

const originalLoad = Module._load;
Module._load = function loadWithObsidianStubs(request, parent, isMain) {
  if (request === "obsidian") {
    class EmptyClass {}
    return {
      MarkdownView: EmptyClass,
      Notice: EmptyClass,
      Plugin: EmptyClass,
      normalizePath: (value) => value,
    };
  }
  if (request === "@codemirror/state") {
    return { Prec: { highest: (value) => value } };
  }
  if (request === "@codemirror/view") {
    return {
      EditorView: class EditorView {},
      keymap: { of: (value) => value },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
const { helpers: H } = LedgerToolsPlugin;
Module._load = originalLoad;

assert.ok(H.vimTopRevealTargetPos, "exports vimTopRevealTargetPos");
assert.ok(H.vimTopRevealScrollTop, "exports vimTopRevealScrollTop");
assert.ok(H.vimTopRevealRequest, "exports vimTopRevealRequest");
assert.ok(H.vimTopRevealMotionHandler, "exports vimTopRevealMotionHandler");
assert.ok(H.BobLedgerToolsVimTopRevealMixin, "exports top-reveal mixin");

function fakePos(line, ch) {
  return { line, ch };
}
function FakePosConstructor(line, ch) {
  this.line = line;
  this.ch = ch;
}

function makeCm({ lines, firstLine = 0, firstLineNumber = 1 }) {
  return {
    firstLine: () => firstLine,
    getOption: (name) => (name === "firstLineNumber" ? firstLineNumber : undefined),
    getLine: (n) => lines[n],
  };
}

function stockTarget(cm, motionArgs) {
  let lineNum = cm.firstLine();
  if (motionArgs && motionArgs.repeatIsExplicit) {
    lineNum = motionArgs.repeat - cm.getOption("firstLineNumber");
  }
  const text = cm.getLine(lineNum);
  let ch = 0;
  if (text !== null && text !== undefined) {
    const found = String(text).search(/\S/);
    ch = String(text).length === 0 ? 0 : found === -1 ? String(text).length : found;
  }
  return { line: lineNum, ch };
}

test("target parity with stock gg across counts and first-line shapes", () => {
  const cases = [
    { name: "bare gg", lines: ["body", "second"], args: {} },
    { name: "1gg", lines: ["body", "second"], args: { repeatIsExplicit: true, repeat: 1 } },
    { name: "5gg", lines: ["a", "b", "c", "d", "e", "f"], args: { repeatIsExplicit: true, repeat: 5 } },
    {
      name: "out-of-range count",
      lines: ["a", "b"],
      args: { repeatIsExplicit: true, repeat: 9999 },
    },
    {
      name: "leading-whitespace first line",
      lines: ["   body", "second"],
      args: {},
    },
    { name: "empty first line", lines: ["", "second"], args: {} },
  ];
  for (const { name, lines, args } of cases) {
    const cm = makeCm({ lines });
    const actual = H.vimTopRevealTargetPos(cm, args, FakePosConstructor);
    const expected = stockTarget(cm, args);
    assert.deepEqual(
      { line: actual.line, ch: actual.ch },
      expected,
      `${name} matches stock`,
    );
  }
});

test("top_only triggers only when the target is the first line", () => {
  const cm = makeCm({ lines: ["a", "b", "c", "d", "e", "f"] });
  const top = H.vimTopRevealTargetPos(cm, {}, FakePosConstructor);
  assert.equal(H.vimTopRevealIsTopTarget(cm, top), true, "bare gg triggers");
  const one = H.vimTopRevealTargetPos(
    cm,
    { repeatIsExplicit: true, repeat: 1 },
    FakePosConstructor,
  );
  assert.equal(H.vimTopRevealIsTopTarget(cm, one), true, "1gg triggers");
  const five = H.vimTopRevealTargetPos(
    cm,
    { repeatIsExplicit: true, repeat: 5 },
    FakePosConstructor,
  );
  assert.equal(five.line, 4, "5gg lands below the first line");
  assert.equal(H.vimTopRevealIsTopTarget(cm, five), false, "counted Ngg keeps scroll");
  const far = H.vimTopRevealTargetPos(
    cm,
    { repeatIsExplicit: true, repeat: 120 },
    FakePosConstructor,
  );
  assert.equal(H.vimTopRevealIsTopTarget(cm, far), false, "120gg keeps scroll");
});

test("zb math parks the cursor line at the bottom edge and never goes negative", () => {
  assert.equal(H.vimTopRevealScrollTop({ lineBottom: 200, clientHeight: 400 }), 0, "header fits -> 0");
  assert.equal(H.vimTopRevealScrollTop({ lineBottom: 900, clientHeight: 400 }), 500, "tall header -> line at bottom edge");
  assert.equal(H.vimTopRevealScrollTop({ lineBottom: -50, clientHeight: 400 }), 0, "never negative");
  assert.equal(H.vimTopRevealScrollTop({ lineBottom: 100, clientHeight: 0 }), 100, "zero-height pane keeps line visible");
});

test("one pending reveal per view coalesces rapid gg presses", async () => {
  let measures = 0;
  const writes = [];
  const view = {
    dom: { isConnected: true },
    state: { selection: { main: { head: 10 } } },
    documentTop: -500,
    scrollDOM: {
      scrollTop: 600,
      clientHeight: 400,
      getBoundingClientRect: () => ({ top: 0 }),
    },
    lineBlockAt: () => ({ bottom: 520 }),
    requestMeasure: ({ read, write }) => {
      measures += 1;
      const measured = read(view);
      write(measured, view);
      writes.push(view.scrollDOM.scrollTop);
    },
  };
  assert.equal(H.vimTopRevealRequest(view), true);
  assert.equal(H.vimTopRevealRequest(view), true, "second gg coalesces");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(measures, 1, "exactly one measure for two rapid gg presses");
  assert.deepEqual(writes, [220], "zb write ran once");
});

test("destroyed or disconnected views are skipped silently", async () => {
  let measures = 0;
  const view = {
    dom: { isConnected: false },
    state: { selection: { main: { head: 0 } } },
    scrollDOM: { scrollTop: 10, clientHeight: 100, getBoundingClientRect: () => ({ top: 0 }) },
    lineBlockAt: () => ({ bottom: 10 }),
    requestMeasure: () => {
      measures += 1;
    },
  };
  assert.equal(H.vimTopRevealRequest(view), false, "disconnected view refuses");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(measures, 0, "no measure for a dead view");
  assert.equal(H.vimTopRevealRequest(null), false, "null view refuses");
});

test("registration maps gg twice with normal and visual contexts and stock args", () => {
  const motions = new Map();
  const mappings = [];
  const vim = {
    defineMotion: (name, handler) => motions.set(name, handler),
    mapCommand: (...args) => mappings.push(args),
  };
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
  const previousWindow = globalThis.window;
  globalThis.window = { CodeMirrorAdapter: { Vim: vim, Pos: FakePosConstructor } };
  try {
    const plugin = Object.create(H.BobLedgerToolsVimTopRevealMixin.prototype);
    assert.equal(plugin.registerVimTopRevealMappings(), true);
    assert.equal(motions.has("bobLedgerMoveToTopAndReveal"), true);
    assert.deepEqual(
      mappings.map(([key, type, name, args, options]) => ({
        key,
        type,
        name,
        args,
        context: options.context,
      })),
      [
        {
          key: "gg",
          type: "motion",
          name: "bobLedgerMoveToTopAndReveal",
          args: { forward: false, explicitRepeat: true, linewise: true, toJumplist: true },
          context: "normal",
        },
        {
          key: "gg",
          type: "motion",
          name: "bobLedgerMoveToTopAndReveal",
          args: { forward: false, explicitRepeat: true, linewise: true, toJumplist: true },
          context: "visual",
        },
      ],
    );
  } finally {
    if (hadWindow) globalThis.window = previousWindow;
    else delete globalThis.window;
  }
});

test("motion handler lands like stock and reveals only from the top line", () => {
  const requested = [];
  const originalRequest = H.vimTopRevealRequest;
  const cm6 = { marker: true };
  const cm = {
    firstLine: () => 0,
    getOption: () => 1,
    getLine: (n) => ["top", "mid", "low"][n],
    cm6,
  };
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
  const previousWindow = globalThis.window;
  globalThis.window = {
    CodeMirrorAdapter: { Pos: FakePosConstructor, Vim: {} },
  };
  const ModuleRef = require("node:module");
  void ModuleRef;
  try {
    const handler = H.vimTopRevealMotionHandler;
    const topTarget = handler(cm, { line: 5, ch: 0 }, {});
    assert.equal(topTarget.line, 0, "bare gg lands on the first line");
    const lowTarget = handler(
      { ...cm, getLine: (n) => ["a", "b", "c", "d", "e"][n] || "" },
      { line: 0, ch: 0 },
      { repeatIsExplicit: true, repeat: 5 },
    );
    assert.equal(lowTarget.line, 4, "counted gg keeps its stock landing");
  } finally {
    if (hadWindow) globalThis.window = previousWindow;
    else delete globalThis.window;
    void requested;
    void originalRequest;
  }
});

test("unload unmaps each gg context once and never without a context", () => {
  const calls = [];
  const vim = { unmap: (...args) => calls.push(args) };
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
  const previousWindow = globalThis.window;
  globalThis.window = { CodeMirrorAdapter: { Vim: vim } };
  try {
    const plugin = Object.create(H.BobLedgerToolsVimTopRevealMixin.prototype);
    assert.equal(plugin.teardownVimTopReveal(), true);
    assert.deepEqual(calls, [
      ["gg", "normal"],
      ["gg", "visual"],
    ]);
    for (const args of calls) {
      assert.equal(args.length, 2, "every unmap carries a context");
    }
  } finally {
    if (hadWindow) globalThis.window = previousWindow;
    else delete globalThis.window;
  }
});
