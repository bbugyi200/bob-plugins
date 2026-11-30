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
    this.rect = { width: 20, height: 10 };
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
    if (selector === ".bob-property-card-cabinets") return this.className.split(/\s+/).includes("bob-property-card-cabinets");
    if (selector === "[data-card-fold]") return this.getAttribute("data-card-fold") !== null;
    if (selector === "[data-cabinet-kind]") return this.getAttribute("data-cabinet-kind") !== null;
    return false;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const all = [];
    const visit = (node) => {
      for (const child of node.children || []) {
        const role = child.getAttribute?.("data-card-fold-role");
        const kind = child.getAttribute?.("data-cabinet-kind");
        const fold = child.getAttribute?.("data-card-fold");
        const keycap = child.getAttribute?.("data-cabinet-keycap");
        if (selector === ".bob-property-card-cabinets" && child.matches?.(selector)) all.push(child);
        else if (selector === "[data-cabinet-kind]" && kind !== null) all.push(child);
        else if (selector === "[data-card-fold-role='cabinet'][data-card-fold]" && role === "cabinet" && fold !== null) all.push(child);
        else if (selector === "[data-card-fold]" && fold !== null) all.push(child);
        else if (selector === "[data-cabinet-keycap]" && keycap !== null) all.push(child);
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

function panelRow(kind, source = "Areas/work.md", open = false, number = null) {
  const button = new FakeElement({
    "data-card-fold": kind === "properties" ? "properties" : kind,
    "data-card-fold-role": "cabinet",
    "data-card-fold-source": source,
    "aria-expanded": open ? "true" : "false",
  });
  const keycap = new FakeElement({ "data-cabinet-keycap": "true", "data-cabinet-rest-key": "-" });
  button.appendChild(keycap);
  // Mirror the cabinet chrome's disclosure: a click owns the session-state
  // write and flips aria-expanded, which is what keyboard picks route through.
  button.clicks = 0;
  button.click = () => {
    button.clicks += 1;
    const next = button.getAttribute("aria-expanded") !== "true";
    H.propertyCardCabinetSetOpen(source, kind, next);
    button.setAttribute("aria-expanded", String(next));
  };
  const panel = new FakeElement({ "data-cabinet-kind": kind }, [button]);
  if (number !== null) panel.appendChild(new FakeElement({}));
  return { panel, button, keycap };
}

function pickView(rows, details = null, source = "Areas/work.md") {
  const stack = new FakeElement({ "data-cabinet-source": source }, rows.map((row) => row.panel));
  stack.className = "bob-property-card-cabinets";
  const children = [stack];
  if (details) children.push(details);
  const root = new FakeElement({}, children);
  root.querySelectorAll = function querySelectorAll(selector) {
    if (selector === ".bob-property-card-cabinets") return [stack];
    if (selector === "[data-card-fold]") return rows.map((row) => row.button).concat(details ? [details] : []);
    return FakeElement.prototype.querySelectorAll.call(this, selector);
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

test("pick footer and announce text order chips bottom-up with properties and esc", () => {
  const snapshot = [{ kind: "areas", number: 2 }, { kind: "albums", number: 1 }];
  const byKind = new Map([["areas", false], ["albums", true]]);
  const text = H.propertyCardCabinetPickFooterText(snapshot, byKind, 2);
  const payload = H.propertyCardCabinetPickFooterPayload(snapshot, byKind, 2);
  assert.equal(payload.kind, "cabinets");
  assert.equal(payload.lead, null);
  assert.equal(payload.text, text);
  assert.equal(text, "▤ Cabinets   1 Albums ▾ · 2 Areas ▸   _ Properties   esc");
  assert.match(text, /1 Albums ▾/);
  assert.match(text, /2 Areas ▸/);
  assert.ok(text.indexOf("1 Albums") < text.indexOf("2 Areas"));
  assert.match(text, /_ Properties/);
  assert.match(text, /esc/);
  assert.deepEqual(payload.chips.map((chip) => [chip.key, chip.noun, chip.state, chip.role]), [
    ["1", "Albums", "open", "rung"],
    ["2", "Areas", "closed", "rung"],
    ["_", "Properties", "closed", "properties"],
  ]);
  const announce = H.propertyCardCabinetPickAnnounceText(snapshot);
  assert.equal(payload.announce, announce);
  assert.match(announce, /1 Albums/);
  assert.match(announce, /Escape to cancel/);
});

test("minus routes zero extras to details, one to direct toggle, two to arm", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);

  let detailsToggles = 0;
  const unregister = H.propertyCardRegisterFoldKind({}, "area", { toggle: () => { detailsToggles += 1; return true; } });
  const details = new FakeElement({
    "data-card-fold": "area", "data-card-fold-role": "details",
    "data-card-fold-source": "Areas/work.md", "aria-expanded": "false",
  });
  const zero = pickView([], details);
  assert.equal(H.propertyCardCabinetCanRoute(zero.view), true);
  assert.equal(H.propertyCardCabinetRoute(zero.view, fakePlugin()), true);
  assert.equal(detailsToggles, 1);
  unregister();

  const single = pickView([panelRow("areas")]);
  const plugin = fakePlugin();
  H.propertyCardRegisterCabinetProvider(plugin, "areas", { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => "areas" });
  const stack = single.stack;
  const unmount = H.propertyCardCabinetRegisterMount(plugin, single.view, "Areas/work.md", stack, () => true);
  assert.equal(H.propertyCardCabinetRoute(single.view, plugin), true);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  assert.equal(H.propertyCardCabinetIsOpen("Areas/work.md", "areas"), true);

  const two = pickView([panelRow("areas"), panelRow("albums")]);
  const plugin2 = fakePlugin();
  H.propertyCardRegisterCabinetProvider(plugin2, "albums", { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => "albums" });
  const unmount2 = H.propertyCardCabinetRegisterMount(plugin2, two.view, "Areas/work.md", two.stack, () => true);
  assert.equal(H.propertyCardCabinetCanRoute(two.view), true);
  assert.equal(H.propertyCardCabinetRoute(two.view, plugin2), true);
  assert.equal(H.propertyCardCabinetPickActive(), true);
  const snap = H.propertyCardCabinetPickSnapshotForTests();
  assert.equal(snap.snapshot.length, 2);
  H.propertyCardCabinetPickDisarmPick({ silent: true });
  assert.equal(H.propertyCardCabinetPickActive(), false);

  unmount(); unmount2();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetProvidersReleasePlugin(plugin2);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("armed pick: digits toggle, minus closes or opens a cabinet, underscore toggles properties", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);
  const rows = [panelRow("areas"), panelRow("albums")];
  const { view, stack } = pickView(rows);
  const plugin = fakePlugin();
  for (const kind of ["areas", "albums"]) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => kind });
  }
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Areas/work.md", stack, () => true);
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  assert.equal(H.propertyCardCabinetPickActive(), true);
  assert.equal(plugin.pushes.length, 1);

  const bad = keyEvent("9");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(bad), false);
  assert.equal(bad.prevented, true);
  assert.equal(H.propertyCardCabinetPickActive(), true);

  const zero = keyEvent("0");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(zero), false);
  assert.equal(H.propertyCardCabinetPickActive(), true);

  const one = keyEvent("1");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(one), false);
  assert.equal(one.prevented, true);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  assert.equal(plugin.pops.length, 1);
  // Numbers count up from the bottom extra, so 1 is Albums.
  assert.equal(rows[1].button.clicks, 1);
  assert.equal(rows[0].button.clicks, 0);
  assert.equal(H.propertyCardCabinetIsOpen("Areas/work.md", "albums"), true);
  assert.equal(H.propertyCardCabinetIsOpen("Areas/work.md", "areas"), false);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  const closeTop = keyEvent("-");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(closeTop), false);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  assert.equal(H.propertyCardCabinetIsOpen("Areas/work.md", "albums"), false, "-- closes the topmost open cabinet");

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  const openFirst = keyEvent("-");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(openFirst), false);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  assert.equal(H.propertyCardCabinetIsOpen("Areas/work.md", "albums"), true, "when all extras are closed, -- opens cabinet 1");

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  const under = keyEvent("_");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(under), false);
  assert.equal(H.propertyCardCabinetPickActive(), false);

  unmount();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("-- closes open cabinets top down, ignores Properties, then opens cabinet 1", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardFootResetAll();
  H.propertyCardCabinetPickSetDelayForTests(0);
  const path = "Areas/work.md";
  const rows = [panelRow("areas"), panelRow("notebooks"), panelRow("albums"), panelRow("properties")];
  const { view, stack, root } = pickView(rows);
  const plugin = fakePlugin();
  for (const kind of ["areas", "notebooks", "albums"]) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => kind });
  }
  const foot = new FakeElement();
  root.appendChild(foot);
  H.propertyCardFootRegisterMount(foot, path);
  H.propertyCardFootSetOpen(path, true);
  rows[3].button.setAttribute("aria-expanded", "true");
  rows[0].button.click(); // cabinet 3
  rows[2].button.click(); // cabinet 1
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, path, stack, () => true);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  H.propertyCardCabinetPickOnCaptureKey(keyEvent("-"));
  assert.equal(H.propertyCardCabinetIsOpen(path, "areas"), false, "the highest open number closes first");
  assert.equal(H.propertyCardCabinetIsOpen(path, "albums"), true);
  assert.equal(H.propertyCardFootIsOpen(path), true, "Properties is outside the -- search");

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  H.propertyCardCabinetPickOnCaptureKey(keyEvent("-"));
  assert.equal(H.propertyCardCabinetIsOpen(path, "albums"), false);
  assert.equal(H.propertyCardFootIsOpen(path), true);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  H.propertyCardCabinetPickOnCaptureKey(keyEvent("-"));
  assert.equal(H.propertyCardCabinetIsOpen(path, "albums"), true, "with no extras open, -- opens number 1");
  assert.equal(H.propertyCardFootIsOpen(path), true);

  unmount();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardFootResetAll();
});

test("armed pick cancels on escape, q, ctrl-bracket and passes other keys through", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);
  const { view, stack } = pickView([panelRow("areas"), panelRow("albums")]);
  const plugin = fakePlugin();
  for (const kind of ["areas", "albums"]) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => kind });
  }
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Areas/work.md", stack, () => true);

  for (const key of ["Escape", "q", "Q"]) {
    assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
    const event = keyEvent(key === "Escape" ? "Escape" : key);
    assert.equal(H.propertyCardCabinetPickOnCaptureKey(event), false);
    assert.equal(event.prevented, true);
    assert.equal(H.propertyCardCabinetPickActive(), false);
  }
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  const bracket = keyEvent("[", { ctrlKey: true, code: "BracketLeft" });
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(bracket), false);
  assert.equal(H.propertyCardCabinetPickActive(), false);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  const other = keyEvent("j");
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(other), true);
  assert.equal(other.prevented, undefined);
  assert.equal(H.propertyCardCabinetPickActive(), false);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  const combo = keyEvent("1", { ctrlKey: true });
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(combo), true);
  assert.equal(H.propertyCardCabinetPickActive(), false);

  const repeat = keyEvent("2", { repeat: true });
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  assert.equal(H.propertyCardCabinetPickOnCaptureKey(repeat), false);
  assert.equal(H.propertyCardCabinetPickActive(), true);
  H.propertyCardCabinetPickDisarmPick({ silent: true });

  unmount();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("vanished kind cancels with notice and mid-pick repaint keeps snapshot numbering", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);
  capturedNotices.length = 0;
  const { view, stack } = pickView([panelRow("areas"), panelRow("albums")]);
  const plugin = fakePlugin();
  for (const kind of ["areas", "albums"]) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => kind });
  }
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Areas/work.md", stack, () => true);
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  view.file.path = "Areas/renamed.md";
  const digit = keyEvent("1");
  H.propertyCardCabinetPickOnCaptureKey(digit);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  assert.equal(capturedNotices.includes("Cabinets changed — press - again"), true);
  unmount();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("pick disarms on release and leaves no overlay or scope behind", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);
  const { view, stack } = pickView([panelRow("areas"), panelRow("albums")]);
  const plugin = fakePlugin();
  for (const kind of ["areas", "albums"]) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => kind });
  }
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Areas/work.md", stack, () => true);
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  assert.equal(H.propertyCardCabinetPickActive(), true);
  assert.equal(H.propertyCardCabinetPickReleasePlugin(plugin), true);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  assert.equal(plugin.pops.length, 1);
  unmount();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("outline routes through the delegated prose fold, whatever its role", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);
  let folds = 0;
  const unregister = H.propertyCardRegisterFoldKind({}, "prose", { toggle: () => { folds += 1; return true; } });
  const { view, stack } = pickView([panelRow("outline", "Prose/note.md")], null, "Prose/note.md");
  const plugin = fakePlugin();
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Prose/note.md", stack, () => true);
  assert.equal(H.propertyCardCabinetToggle(view, "outline"), true);
  assert.equal(folds, 1);
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  assert.equal(folds, 2);
  assert.equal(H.propertyCardCabinetPickActive(), false);
  unmount();
  unregister();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("prose card pick: digits toggle Outline and Prose; -- toggles the highest open", () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(0);
  let folds = 0;
  const unregister = H.propertyCardRegisterFoldKind({}, "prose", { toggle: () => { folds += 1; return true; } });
  const rows = [panelRow("prose", "Prose/note.md"), panelRow("outline", "Prose/note.md")];
  const { view, stack } = pickView(rows, null, "Prose/note.md");
  const plugin = fakePlugin();
  H.propertyCardRegisterCabinetProvider(plugin, "prose", { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => "prose" });
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Prose/note.md", stack, () => true);
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  assert.equal(H.propertyCardCabinetPickActive(), true);
  const snap = H.propertyCardCabinetPickSnapshotForTests();
  assert.deepEqual(snap.snapshot.map((row) => row.kind).sort(), ["outline", "prose"]);
  const byKind = new Map(snap.snapshot.map((row) => [row.kind, row.number]));
  assert.equal(byKind.get("outline"), 1);
  assert.equal(byKind.get("prose"), 2);
  H.propertyCardCabinetPickOnCaptureKey(keyEvent("1"));
  assert.equal(folds, 1);
  assert.equal(rows[1].button.clicks, 0);
  assert.equal(rows[0].button.clicks, 0);
  assert.equal(H.propertyCardCabinetPickActive(), false);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  H.propertyCardCabinetPickOnCaptureKey(keyEvent("2"));
  assert.equal(rows[0].button.clicks, 1);
  assert.equal(folds, 1);
  assert.equal(H.propertyCardCabinetPickActive(), false);

  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  H.propertyCardCabinetPickOnCaptureKey(keyEvent("-"));
  assert.equal(folds, 1);
  assert.equal(rows[0].button.clicks, 2, "-- closes the highest-numbered open cabinet, Prose");
  assert.equal(H.propertyCardCabinetPickActive(), false);

  unmount();
  unregister();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});

test("an off-screen stack pushes the overlay at 0 ms and a visible stack waits", async () => {
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetProvidersResetForTests();
  H.propertyCardCabinetPickResetForTests();
  H.propertyCardCabinetPickSetDelayForTests(40);
  const rows = [panelRow("areas"), panelRow("albums")];
  const { view, stack } = pickView(rows);
  view.contentEl = {
    getBoundingClientRect: () => ({ top: 0, bottom: 800, left: 0, right: 800, width: 800, height: 800 }),
    querySelector: () => null,
  };
  const plugin = fakePlugin();
  for (const kind of ["areas", "albums"]) {
    H.propertyCardRegisterCabinetProvider(plugin, kind, { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => kind });
  }
  const unmount = H.propertyCardCabinetRegisterMount(plugin, view, "Areas/work.md", stack, () => true);
  stack.rect = { top: 2000, bottom: 2120, left: 0, right: 400, width: 400, height: 120 };
  assert.equal(H.propertyCardCabinetRoute(view, plugin), true);
  assert.equal(plugin.pushes.length, 1, "off-screen stack pushes immediately");
  assert.equal(plugin.pushes[0].text.kind, "cabinets");
  H.propertyCardCabinetPickDisarmPick({ silent: true });

  const plugin2 = fakePlugin();
  H.propertyCardRegisterCabinetProvider(plugin2, "areas", { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => "areas" });
  H.propertyCardRegisterCabinetProvider(plugin2, "albums", { applies: () => ({ summary: "1" }), buildBody() {}, paintKey: () => "albums" });
  stack.rect = { top: 80, bottom: 200, left: 0, right: 400, width: 400, height: 120 };
  assert.equal(H.propertyCardCabinetRoute(view, plugin2), true);
  assert.equal(plugin2.pushes.length, 0, "visible stack waits for the anti-flash delay");
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(plugin2.pushes.length, 1, "visible stack pushes after the delay");
  H.propertyCardCabinetPickDisarmPick({ silent: true });
  unmount();
  H.propertyCardCabinetProvidersReleasePlugin(plugin);
  H.propertyCardCabinetProvidersReleasePlugin(plugin2);
  H.propertyCardCabinetStateResetForTests();
  H.propertyCardCabinetPickResetForTests();
});
