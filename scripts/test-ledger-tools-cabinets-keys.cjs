"use strict";

const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const capturedNotices = [];

const originalLoad = Module._load;
Module._load = function loadWithStubs(request, parent, isMain) {
  if (request === "obsidian") return {
    MarkdownView: class {}, Modal: class {}, Notice: class { constructor(message) { capturedNotices.push(String(message)); } }, Plugin: class {},
    Platform: { isDesktopApp: true }, normalizePath: (value) => value, parseYaml: () => ({}),
  };
  if (request === "@codemirror/state") return {};
  if (request === "@codemirror/view") return {};
  return originalLoad.call(this, request, parent, isMain);
};
const LedgerToolsPlugin = require("../plugins/bob-ledger-tools/main.js");
const { helpers: H } = LedgerToolsPlugin;
Module._load = originalLoad;

class FakeElement {
  constructor(attrs = {}, children = []) {
    this.attrs = new Map(Object.entries(attrs));
    this.children = children;
    this.isConnected = true;
    this.disabled = false;
    this.rect = { width: 20, height: 10, top: 20, bottom: 30, left: 0, right: 20 };
    this.className = attrs.class || "";
    this.ownerDocument = {
      defaultView: { CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } } },
      createElement: () => new FakeElement(),
      createTextNode: (text) => ({ textContent: text }),
      activeElement: null,
    };
    for (const child of children) child.parentElement = this;
  }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  removeAttribute(name) { this.attrs.delete(name); }
  contains(node) {
    if (node === this) return true;
    return this.children.some((child) => child === node || child.contains?.(node) === true);
  }
  getBoundingClientRect() { return this.rect; }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child; }
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() { return true; }
  scrollIntoView() { this.scrolled = true; }
  matches(selector) {
    if (selector.startsWith(".")) return this.className.split(/\s+/).includes(selector.slice(1));
    if (selector === "[data-card-fold-role='cabinet'][data-card-fold]") {
      return this.getAttribute("data-card-fold-role") === "cabinet" && this.getAttribute("data-card-fold") !== null;
    }
    const attr = /^\[([\w-]+)(?:=['\"]([^'\"]*)['\"])?\]$/.exec(selector);
    if (attr) {
      const value = this.getAttribute(attr[1]);
      return value !== null && (attr[2] === undefined || value === attr[2]);
    }
    return false;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const all = [];
    const visit = (node) => {
      for (const child of node.children || []) {
        if (child.matches?.(selector)) all.push(child);
        visit(child);
      }
    };
    visit(this);
    return all;
  }
  closest(selector) {
    let node = this;
    while (node) {
      if (selector === "[data-cabinet-kind]" && node.getAttribute?.("data-cabinet-kind") !== null) return node;
      node = node.parentElement;
    }
    return null;
  }
}

function panelRow(kind, source, open = false) {
  const button = new FakeElement({
    "data-card-fold": kind,
    "data-card-fold-role": "cabinet",
    "data-card-fold-source": source,
    "aria-expanded": open ? "true" : "false",
  });
  const keycap = new FakeElement({ "data-cabinet-keycap": "true", "data-cabinet-rest-key": `-${kind}` });
  button.appendChild(keycap);
  button.clicks = 0;
  button.click = () => {
    button.clicks += 1;
    const next = button.getAttribute("aria-expanded") !== "true";
    H.propertyCardCabinetSetOpen(source, kind, next);
    button.setAttribute("aria-expanded", String(next));
  };
  const panel = new FakeElement({ "data-cabinet-kind": kind, "data-cabinet-source": source }, [button]);
  return { panel, button, keycap, kind };
}

function pickView(rows, details = null, source = "Areas/work.md") {
  const stack = new FakeElement({ "data-cabinet-source": source }, rows.map((row) => row.panel));
  stack.className = "bob-property-card-cabinets";
  const root = new FakeElement({}, [stack, ...(details ? [details] : [])]);
  const baseQuery = FakeElement.prototype.querySelectorAll;
  root.querySelectorAll = function querySelectorAll(selector) {
    if (selector === ".bob-property-card-cabinets") return [stack];
    if (selector === "[data-card-fold]") return rows.map((row) => row.button).concat(details ? [details] : []);
    return baseQuery.call(this, selector);
  };
  const view = { dom: root, file: { path: source } };
  return { view, root, stack };
}

function fakePlugin() {
  const pushes = [];
  const pops = [];
  return {
    pushes, pops,
    app: { vault: {}, workspace: { on: () => ({ off: () => {} }) } },
    walkerFooterOverlayPush(text, options) { pushes.push({ text, options }); return { token: pushes.length }; },
    walkerFooterOverlayPop(token) { pops.push(token); return true; },
    register(release) { this._release = release; return release; },
  };
}

function keyEvent(key, extra = {}) {
  return {
    key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false,
    repeat: false, isComposing: false, keyCode: 0, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; this.prevented = true; },
    stopPropagation() { this.stopped = true; },
    stopImmediatePropagation() { this.immediateStopped = true; },
    ...extra,
  };
}

function reset() {
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetLadderResetForTests();
  H.propertyCardFootResetAll();
  capturedNotices.length = 0;
  H.propertyCardCabinetPickSetDelayForTests(0);
}

function fixture(kinds = ["areas", "albums"], options = {}) {
  reset();
  const path = options.path || "Areas/work.md";
  const rows = kinds.map((kind) => panelRow(kind, path));
  const details = options.details ? new FakeElement({
    "data-card-fold": options.details.kind || "album",
    "data-card-fold-role": "details",
    "data-card-fold-source": path,
    "aria-expanded": options.details.open === true ? "true" : "false",
  }) : null;
  const { view, root, stack } = pickView(rows, details, path);
  const plugin = fakePlugin();
  for (const kind of kinds) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, {
      applies: () => ({ summary: "1" }),
      buildBody() {},
      paintKey: () => kind,
    });
  }
  let foot = null;
  let propertiesRow = null;
  if (options.properties !== false) {
    propertiesRow = panelRow("properties", path);
    foot = new FakeElement({ "data-foot-source": path }, [propertiesRow.panel]);
    foot.className = "bob-property-card-foot";
    root.appendChild(foot);
    H.propertyCardFootRegisterMount(foot, path);
  }
  let unregisterDetails = null;
  if (details) {
    const kind = options.details.kind || "album";
    unregisterDetails = H.propertyCardRegisterFoldKind(plugin, kind, {
      toggle(_path, targetView) {
        assert.equal(targetView, view);
        const next = details.getAttribute("aria-expanded") !== "true";
        details.setAttribute("aria-expanded", String(next));
        return true;
      },
    });
  }
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, path, stack, () => true);
  return {
    path, rows, view, root, stack, foot, propertiesRow, details, plugin,
    cleanup() {
      H.propertyCardCabinetPickDisarmPick({ silent: true });
      unmount?.();
      unregisterDetails?.();
      H.propertyCardCabinetProvidersReleasePlugin(plugin);
      reset();
    },
  };
}

function arm(f) {
  assert.equal(H.propertyCardCabinetRoute(f.view, f.plugin), true);
  assert.equal(H.propertyCardCabinetPickActive(), true);
  return H.propertyCardCabinetPickSnapshotForTests();
}

function pressArmed(f, key, extra = {}) {
  const event = keyEvent(key, extra);
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(event), false);
  return event;
}

function dashStep(f) {
  arm(f);
  return pressArmed(f, "-");
}

test("- always arms and previews Properties first with a target from the shared resolver", () => {
  const f = fixture(["areas", "albums"]);
  try {
    const armed = arm(f);
    assert.equal(f.plugin.pushes.length, 1);
    const payload = f.plugin.pushes[0].text;
    assert.equal(payload.kind, "cabinets");
    assert.deepEqual(payload.chips.map(({ key, noun, role }) => [key, noun, role]), [
      ["0", "Properties", "properties"],
      ["1", "Albums", "rung"],
      ["2", "Areas", "rung"],
    ]);
    assert.deepEqual(payload.lead, { key: "-", verb: "open", noun: "Albums", muted: false });
    assert.equal(armed.snapshot.length, 2);
    const properties = f.stack.querySelector('[data-cabinet-kind="properties"]');
    assert.equal(properties, null, "Properties is read from the mounted foot when it is outside the stack");
    assert.equal(f.propertiesRow.keycap.textContent, "0");
    assert.equal(f.stack.getAttribute("data-cabinet-pick"), "armed");
  } finally { f.cleanup(); }
});

test("-0 toggles Properties and a numbered digit toggles its rung; both disarm", () => {
  const f = fixture(["areas", "albums"]);
  try {
    arm(f);
    const zero = pressArmed(f, "0");
    assert.equal(zero.prevented, true);
    assert.equal(H.propertyCardFootIsOpen(f.path), true);
    assert.equal(f.propertiesRow.button.clicks, 0, "Properties uses its shared mounted-foot state");
    assert.equal(H.propertyCardCabinetPickActive(), false);

    arm(f);
    pressArmed(f, "1");
    assert.equal(f.rows[1].button.clicks, 1, "1 is the bottom rung, Albums");
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "albums"), true);
    assert.equal(H.propertyCardCabinetPickActive(), false);
  } finally { f.cleanup(); }
});

test("Root Card -1 is Branches, -2 is Areas, and -- follows that order", () => {
  const f = fixture(["areas", "branches"], { path: "root.md" });
  try {
    arm(f);
    assert.deepEqual(f.plugin.pushes.at(-1).text.chips.map(({ key, noun }) => [key, noun]), [
      ["0", "Properties"], ["1", "Branches"], ["2", "Areas"],
    ]);

    pressArmed(f, "1");
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "branches"), true);
    arm(f);
    pressArmed(f, "2");
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "areas"), true);

    dashStep(f);
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "areas"), false, "the first drain step closes the highest open cabinet");
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "branches"), true);
    dashStep(f);
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "branches"), false);
  } finally { f.cleanup(); }
});

test("-- follows the resolver up and down for one, two, and five rung stacks", () => {
  const available = ["areas", "projects", "notebooks", "albums", "prose"];
  for (const count of [1, 2, 5]) {
    const kinds = available.slice(0, count);
    const f = fixture(kinds);
    try {
      for (let index = 0; index < count; index += 1) dashStep(f);
      assert.ok(kinds.every((kind) => H.propertyCardCabinetIsOpen(f.path, kind)), `${count} rungs open bottom-up`);
      for (let index = 0; index < count; index += 1) dashStep(f);
      assert.ok(kinds.every((kind) => !H.propertyCardCabinetIsOpen(f.path, kind)), `${count} rungs close top-down`);
      dashStep(f);
      assert.equal(H.propertyCardCabinetIsOpen(f.path, kinds.at(-1)), true, "a cleared ladder starts again at rung 1");
    } finally { f.cleanup(); }
  }
});

test("Properties interrupts the ladder and the second dash honors its preview promise", () => {
  const f = fixture(["areas", "albums"]);
  try {
    dashStep(f);
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "albums"), true);
    H.propertyCardToggleProperties(f.view);
    arm(f);
    assert.deepEqual(f.plugin.pushes.at(-1).text.lead, { key: "-", verb: "close", noun: "Properties", muted: false });
    pressArmed(f, "-");
    assert.equal(H.propertyCardFootIsOpen(f.path), false);
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "albums"), true);

    arm(f);
    f.rows[0].button.click(); // The target now differs from the painted promise.
    const clicks = f.rows.map((row) => row.button.clicks);
    pressArmed(f, "-");
    assert.deepEqual(f.rows.map((row) => row.button.clicks), clicks, "a stale preview cannot toggle a new target");
    assert.equal(capturedNotices.at(-1), "Cabinets changed — press - again");
    assert.equal(H.propertyCardCabinetPickActive(), false);
  } finally { f.cleanup(); }
});

test("a settled keyboard step yields to a later manual cabinet toggle", () => {
  const f = fixture(["areas", "albums"]);
  try {
    dashStep(f);
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "albums"), true);

    f.rows.find((row) => row.kind === "albums").button.click();
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "albums"), false);
    arm(f);
    assert.deepEqual(f.plugin.pushes.at(-1).text.lead,
      { key: "-", verb: "open", noun: "Albums", muted: false });
    pressArmed(f, "-");
    assert.equal(H.propertyCardCabinetIsOpen(f.path, "albums"), true);
  } finally { f.cleanup(); }
});

test("other keys disarm and pass through; underscore is marked when it interrupts an arm", () => {
  const f = fixture(["areas"]);
  try {
    arm(f);
    const other = keyEvent("j");
    assert.equal(H.propertyCardCabinetPickOnCaptureKey(other), true);
    assert.equal(other.prevented, undefined);
    assert.equal(H.propertyCardCabinetPickActive(), false);

    arm(f);
    const under = keyEvent("_");
    assert.equal(H.propertyCardCabinetPickOnCaptureKey(under), true);
    assert.equal(under.__bobCabinetWasArmed, true);
    assert.equal(under.prevented, undefined);
    assert.equal(H.propertyCardCabinetPickActive(), false);

    arm(f);
    const invalid = pressArmed(f, "9");
    assert.equal(invalid.prevented, true);
    assert.equal(H.propertyCardCabinetPickActive(), true, "an invalid digit nudges without disarming");
    const repeat = pressArmed(f, "2", { repeat: true });
    assert.equal(repeat.prevented, true);
    assert.equal(H.propertyCardCabinetPickActive(), true, "a repeated key is swallowed while the pick stays armed");
  } finally { f.cleanup(); }
});

test("a details-only card exposes -- as its rung, while a property-only card toggles Properties", () => {
  const detail = fixture([], { details: { kind: "album" }, properties: false });
  try {
    arm(detail);
    assert.deepEqual(detail.plugin.pushes[0].text.lead, { key: "-", verb: "open", noun: "details", muted: false });
    pressArmed(detail, "-");
    assert.equal(detail.details.getAttribute("aria-expanded"), "true");
  } finally { detail.cleanup(); }

  const onlyProperties = fixture([]);
  try {
    arm(onlyProperties);
    assert.deepEqual(onlyProperties.plugin.pushes[0].text.lead, { key: "-", verb: "open", noun: "Properties", muted: false });
    const zeroChip = onlyProperties.plugin.pushes[0].text.chips.find((chip) => chip.key === "0");
    assert.equal(zeroChip.target, "open");
    assert.equal(onlyProperties.propertiesRow.panel.getAttribute("data-cabinet-next"), "open");
    pressArmed(onlyProperties, "-");
    assert.equal(H.propertyCardFootIsOpen(onlyProperties.path), true);
    assert.equal(H.propertyCardCabinetPickActive(), false);
    dashStep(onlyProperties);
    assert.equal(H.propertyCardFootIsOpen(onlyProperties.path), false);
    assert.equal(H.propertyCardCabinetPickActive(), false);
    assert.equal(H.propertyCardCabinetLadderObserve(onlyProperties.path, H.propertyCardCabinetLadderSnapshot(onlyProperties.view))?.heading, null);
  } finally { onlyProperties.cleanup(); }

  const stepFixture = fixture([]);
  try {
    assert.equal(H.propertyCardCabinetStep(stepFixture.view), true);
    assert.equal(H.propertyCardFootIsOpen(stepFixture.path), true);
    assert.equal(capturedNotices.at(-1), "Properties opened");
  } finally { stepFixture.cleanup(); }

  const rungless = fixture([], { properties: false });
  try {
    assert.equal(H.propertyCardCabinetRoute(rungless.view, rungless.plugin), false);
    assert.equal(H.propertyCardCabinetStep(rungless.view), true);
    assert.equal(capturedNotices.at(-1), "No cabinets to step");
  } finally { rungless.cleanup(); }
});

test("pick disarms on plugin release and removes its overlay", () => {
  const f = fixture(["areas", "albums"]);
  try {
    arm(f);
    assert.equal(H.propertyCardCabinetPickReleasePlugin(f.plugin), true);
    assert.equal(H.propertyCardCabinetPickActive(), false);
    assert.equal(f.plugin.pops.length, 1);
    assert.equal(f.stack.getAttribute("data-cabinet-pick"), null);
  } finally { f.cleanup(); }
});
