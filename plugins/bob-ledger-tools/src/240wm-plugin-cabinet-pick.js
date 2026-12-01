// Atomic cabinet grammar: `-` always arms, `-0` toggles Properties, and `--`
// takes one resolver-planned ladder step. The card and footer previews share
// that resolver; the second dash acts only on the promised, still-valid target.
// Painting, toggling, arming, and cancelling never write the vault or spawn bob.
const propertyCardCabinetPickState = {
  active: false,
  view: null,
  plugin: null,
  path: "",
  stack: null,
  paintRoots: [],
  detailsControl: null,
  snapshot: [],
  rungKinds: [],
  previewSignature: null,
  generation: 0,
  scope: null,
  keyHandler: null,
  blurHandler: null,
  visibilityHandler: null,
  mouseHandler: null,
  workspaceRefs: [],
  workspaceOffs: [],
  delayTimer: null,
  overlayToken: null,
  overlayPushed: false,
  handledEvents: null,
  unloadRelease: null,
  announceText: "",
};

let propertyCardCabinetPickDelayMs = 150;

function propertyCardCabinetPickSetDelayForTests(ms) {
  if (typeof ms === "number" && ms >= 0 && ms <= 5000) propertyCardCabinetPickDelayMs = ms;
  return propertyCardCabinetPickDelayMs;
}

function propertyCardCabinetPickActive() {
  return propertyCardCabinetPickState.active === true;
}

function propertyCardCabinetPickSnapshotForTests() {
  return {
    active: propertyCardCabinetPickState.active === true,
    path: propertyCardCabinetPickState.path,
    snapshot: (propertyCardCabinetPickState.snapshot || []).map((row) => ({ ...row })),
    overlayPushed: propertyCardCabinetPickState.overlayPushed === true,
    announce: propertyCardCabinetPickState.announceText,
  };
}

function propertyCardCabinetPickResetForTests() {
  try { propertyCardCabinetPickDisarmPick({ silent: true }); } catch (_) {}
  try { delete propertyCardCabinetPickState._workspaceHandlers; } catch (_) {}
  propertyCardCabinetPickState.active = false;
  propertyCardCabinetPickState.view = null;
  propertyCardCabinetPickState.plugin = null;
  propertyCardCabinetPickState.path = "";
  propertyCardCabinetPickState.stack = null;
  propertyCardCabinetPickState.paintRoots = [];
  propertyCardCabinetPickState.detailsControl = null;
  propertyCardCabinetPickState.snapshot = [];
  propertyCardCabinetPickState.rungKinds = [];
  propertyCardCabinetPickState.previewSignature = null;
  propertyCardCabinetPickState.scope = null;
  propertyCardCabinetPickState.overlayToken = null;
  propertyCardCabinetPickState.overlayPushed = false;
  propertyCardCabinetPickState.announceText = "";
  propertyCardCabinetPickDelayMs = 150;
  return true;
}

function propertyCardCabinetPickPluginForView(view, hint) {
  if (hint && typeof hint === "object") return hint;
  try {
    for (const mount of propertyCardCabinetMounts || []) {
      if (mount && mount.view === view && mount.plugin) return mount.plugin;
    }
  } catch (_) {}
  return null;
}

function propertyCardCabinetPickFooterPayload(snapshot, plan) {
  const propertiesOpen = snapshot?.properties?.open === true;
  const rungs = Array.isArray(snapshot?.rungs) ? snapshot.rungs.slice() : [];
  const targetAction = plan?.action === "open" || plan?.action === "close" ? plan.action : null;
  const targetKind = targetAction ? plan.kind : null;
  const lead = targetAction
    ? { key: "-", verb: targetAction, noun: plan.noun || targetKind, muted: false }
    : { key: "-", verb: "no other cabinets", noun: "", muted: true };
  const chips = [{
    key: "0",
    noun: "Properties",
    state: propertiesOpen ? "open" : "closed",
    target: targetKind === "properties" ? targetAction : null,
    role: "properties",
  }];
  for (const row of rungs.slice().sort((a, b) => (a.number ?? 0) - (b.number ?? 0))) {
    const noun = row.noun || (PROPERTY_CARD_CABINET_KINDS[row.kind] || {}).noun || row.kind;
    chips.push({
      key: row.number == null ? "" : String(row.number),
      noun,
      state: row.open === true ? "open" : "closed",
      target: row.kind === targetKind ? targetAction : null,
      role: "rung",
    });
  }
  const leadText = targetAction ? `[-] ${targetAction} ${lead.noun}` : "[-] no other cabinets";
  const chipText = chips.map((chip) => `${chip.key} ${chip.noun} ${chip.state === "open" ? "▾" : "▸"}`).join(" · ");
  return {
    kind: "cabinets",
    label: "▤ Cabinets",
    lead,
    chips,
    cancel: "esc",
    text: `▤ Cabinets   ${leadText}   ${chipText}   esc`,
    announce: propertyCardCabinetPickAnnounceText(snapshot, plan),
  };
}

function propertyCardCabinetPickFooterText(snapshot, plan) {
  return propertyCardCabinetPickFooterPayload(snapshot, plan).text;
}

function propertyCardCabinetPickStackVisible(stack, view) {
  try {
    const roots = Array.isArray(stack) ? stack.filter(Boolean) : stack ? [stack] : [];
    if (!roots.length) return false;
    const host = view && (view.contentEl || view.containerEl || view.dom);
    let scroller = null;
    try {
      scroller = host?.querySelector?.(".cm-scroller")
        || host?.querySelector?.(".markdown-preview-view")
        || host?.querySelector?.(".markdown-reading-view")
        || host;
    } catch (_) {
      scroller = host;
    }
    if (!scroller || typeof scroller.getBoundingClientRect !== "function") return true;
    const port = scroller.getBoundingClientRect();
    const portTop = Number(port.top);
    const portBottom = Number(port.bottom ?? portTop + Number(port.height || 0));
    const portLeft = Number(port.left);
    const portRight = Number(port.right ?? portLeft + Number(port.width || 0));
    if (![portTop, portBottom, portLeft, portRight].every(Number.isFinite)) {
      return true;
    }
    return roots.some((root) => {
      if (typeof root.getBoundingClientRect !== "function") return false;
      const rect = root.getBoundingClientRect();
      const top = Number(rect.top);
      const bottom = Number(rect.bottom ?? top + Number(rect.height || 0));
      const left = Number(rect.left);
      const right = Number(rect.right ?? left + Number(rect.width || 0));
      if (![top, bottom, left, right].every(Number.isFinite)) return true;
      return bottom > portTop && top < portBottom && right > portLeft && left < portRight;
    });
  } catch (_) {
    return true;
  }
}

function propertyCardCabinetPickAnnounceText(snapshot, plan) {
  const properties = snapshot?.properties?.open === true ? "open" : "closed";
  const rungs = (Array.isArray(snapshot?.rungs) ? snapshot.rungs : [])
    .slice().sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const names = rungs.map((row) => `${row.number == null ? "" : `${row.number} `}${row.noun || (PROPERTY_CARD_CABINET_KINDS[row.kind] || {}).noun || row.kind}, ${row.open === true ? "open" : "closed"}`);
  const action = plan?.action === "open" || plan?.action === "close"
    ? `Minus ${plan.action}s ${plan.noun || plan.kind}.`
    : "Minus: no other cabinets.";
  return `Cabinets. ${action} 0 Properties, ${properties}.${names.length ? ` ${names.join(". ")}.` : ""} Escape cancels.`;
}

function propertyCardCabinetPickNotify(message) {
  if (!message) return false;
  try {
    if (typeof Notice === "function") {
      try { new Notice(String(message)); return true; } catch (_) { return false; }
    }
  } catch (_) {}
  return false;
}

function propertyCardCabinetPickConsume(event) {
  try { event?.preventDefault?.(); } catch (_) {}
  try { event?.stopPropagation?.(); } catch (_) {}
  try {
    if (typeof event?.stopImmediatePropagation === "function") event.stopImmediatePropagation();
  } catch (_) {}
}

function propertyCardCabinetPickScopeCtor(app) {
  try {
    if (typeof Scope === "function") return Scope;
  } catch (_) {}
  try {
    const ctor = app && app.scope && app.scope.constructor;
    if (typeof ctor === "function") return ctor;
  } catch (_) {}
  return null;
}

function propertyCardCabinetPickPushScope(plugin) {
  if (propertyCardCabinetPickState.scope) return propertyCardCabinetPickState.scope;
  try {
    const app = plugin && plugin.app;
    const keymap = app && app.keymap;
    const Ctor = propertyCardCabinetPickScopeCtor(app);
    if (!Ctor || !keymap || typeof keymap.pushScope !== "function") return null;
    let scope = null;
    try { scope = new Ctor(app && app.scope); } catch (_) {
      try { scope = new Ctor(); } catch (_) { return null; }
    }
    if (!scope || typeof scope.register !== "function") return null;
    const handler = (event) => propertyCardCabinetPickOnScopeKey(event);
    try { scope.register(null, null, handler); } catch (_) { return null; }
    try { keymap.pushScope(scope); } catch (_) { return null; }
    propertyCardCabinetPickState.scope = scope;
    propertyCardCabinetPickState.scopeHandler = handler;
    return scope;
  } catch (_) {
    return null;
  }
}

function propertyCardCabinetPickPopScope(plugin) {
  const scope = propertyCardCabinetPickState.scope;
  propertyCardCabinetPickState.scope = null;
  propertyCardCabinetPickState.scopeHandler = null;
  if (!scope) return false;
  try {
    const keymap = plugin && plugin.app && plugin.app.keymap;
    if (keymap && typeof keymap.popScope === "function") {
      try { keymap.popScope(scope); } catch (_) {}
      return true;
    }
  } catch (_) {}
  return false;
}

function propertyCardCabinetPickEventTargets() {
  const targets = [];
  try {
    const win = typeof window !== "undefined" ? window : null;
    if (win && typeof win.addEventListener === "function") targets.push(win);
  } catch (_) {}
  try {
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && typeof doc.addEventListener === "function") targets.push(doc);
  } catch (_) {}
  return targets;
}

function propertyCardCabinetPickOverlayPush(plugin, view, payload) {
  try {
    if (plugin && typeof plugin.walkerFooterOverlayPush === "function") {
      return plugin.walkerFooterOverlayPush(payload, { view: view || null });
    }
    if (typeof walkerFooterOverlayPush === "function") {
      return walkerFooterOverlayPush(plugin, payload, { view: view || null });
    }
  } catch (_) {}
  return null;
}

function propertyCardCabinetPickOverlayPop(plugin, token) {
  try {
    if (plugin && typeof plugin.walkerFooterOverlayPop === "function") {
      return plugin.walkerFooterOverlayPop(token);
    }
    if (typeof walkerFooterOverlayPop === "function") {
      return walkerFooterOverlayPop(plugin, token);
    }
  } catch (_) {}
  return false;
}

function propertyCardCabinetPickPaintRoots(view, path, collected) {
  const roots = [];
  const add = (node) => {
    if (node && !roots.includes(node)) roots.push(node);
  };
  try { add(propertyCardCabinetStackForView(view, path)); } catch (_) {}
  try {
    for (const mount of propertyCardFootLiveMountsFor(path) || []) {
      if (propertyCardFootViewContains(view, mount.node)) add(mount.node);
    }
  } catch (_) {}
  try { add(collected?.details?.element || null); } catch (_) {}
  return roots;
}

function propertyCardCabinetPickScheduleOverlay(plugin, view, snapshot, plan) {
  try {
    if (propertyCardCabinetPickState.delayTimer) {
      try { clearTimeout(propertyCardCabinetPickState.delayTimer); } catch (_) {}
      propertyCardCabinetPickState.delayTimer = null;
    }
  } catch (_) {}
  const payload = propertyCardCabinetPickFooterPayload(snapshot, plan);
  propertyCardCabinetPickState.announceText = payload.announce || "";
  const push = () => {
    propertyCardCabinetPickState.delayTimer = null;
    if (propertyCardCabinetPickState.active !== true) return;
    try {
      if (propertyCardCabinetPickState.paintRoots.some((root) => root?.isConnected === false)) return;
    } catch (_) {}
    const token = propertyCardCabinetPickOverlayPush(plugin, view, payload);
    propertyCardCabinetPickState.overlayToken = token;
    propertyCardCabinetPickState.overlayPushed = token !== null && token !== undefined;
  };
  const visible = propertyCardCabinetPickStackVisible(propertyCardCabinetPickState.paintRoots, view);
  const delay = visible ? propertyCardCabinetPickDelayMs : 0;
  if (delay <= 0) {
    push();
    return;
  }
  try {
    propertyCardCabinetPickState.delayTimer = setTimeout(push, delay);
  } catch (_) {
    push();
  }
}

function propertyCardCabinetPickNudge(message) {
  const text = typeof message === "string" && message ? message : "";
  if (!text) return false;
  try {
    const plugin = propertyCardCabinetPickState.plugin;
    if (typeof walkerFooterOverlayNudge === "function" && walkerFooterOverlayNudge(plugin, text)) {
      return true;
    }
    const overlay = plugin && plugin.freshnessStatusEl
      && plugin.freshnessStatusEl.querySelector
      ? plugin.freshnessStatusEl.querySelector(".bob-walker-footer-overlay")
      : (plugin && plugin.walkerFooterOverlayFallback);
    const slot = overlay && overlay.querySelector
      ? overlay.querySelector(".bob-walker-footer-overlay-nudge")
      : null;
    if (slot) {
      const base = slot.textContent || "";
      if (!base.includes(text)) slot.textContent = base ? `${base} · ${text}` : text;
      return true;
    }
  } catch (_) {}
  propertyCardCabinetPickNotify(text);
  return true;
}

function propertyCardCabinetPickFreshExtras(view, path) {
  try {
    const currentPath = propertyCardCabinetPath(view?.file?.path || "");
    if (currentPath && currentPath !== propertyCardCabinetPath(path)) return null;
    const collected = propertyCardCabinetsInView(view);
    if (!collected || collected.path !== path) return null;
    return collected;
  } catch (_) {
    return null;
  }
}

function propertyCardCabinetPickAfterToggle(view, kind, wasOpen) {
  try {
    const noun = (PROPERTY_CARD_CABINET_KINDS[kind] || {}).noun || kind;
    propertyCardCabinetPickNotify(`${noun} ${wasOpen === true ? "closed" : "opened"}`);
  } catch (_) {}
  if (wasOpen === true) return;
  try {
    const collected = propertyCardCabinetsInView(view);
    const row = (collected && collected.extras ? collected.extras : []).find((item) => item && item.kind === kind);
    const details = kind === "details" ? propertyCardFoldTarget(view)?.element : null;
    const head = row && row.element ? (row.element.closest ? row.element.closest("[data-cabinet-kind]") || row.element : row.element) : null;
    const target = head || (row && row.element) || details || null;
    if (target && typeof target.scrollIntoView === "function") {
      try { target.scrollIntoView({ block: "nearest" }); } catch (_) {}
    } else if (target && typeof target.getBoundingClientRect === "function") {
      try {
        const rect = target.getBoundingClientRect();
        const viewHeight = (typeof window !== "undefined" && window.innerHeight) || 800;
        if (rect && (rect.top < 0 || rect.bottom > viewHeight) && typeof target.scrollIntoView === "function") {
          target.scrollIntoView({ block: "nearest" });
        }
      } catch (_) {}
    }
  } catch (_) {}
}

function propertyCardCabinetPickToggleKind(view, kind, options = {}) {
  let wasOpen = null;
  let before = null;
  try {
    before = options.snapshot || propertyCardCabinetLadderSnapshot(view);
    if (typeof options.wasOpen === "boolean") wasOpen = options.wasOpen;
    else if (kind === "properties") wasOpen = before?.properties?.open === true;
    else wasOpen = before?.rungs?.find((row) => row?.kind === kind)?.open === true;
  } catch (_) {}
  let ok = false;
  try {
    ok = kind === "details"
      ? propertyCardToggleDetails(view) === true
      : propertyCardCabinetToggle(view, kind) === true;
  } catch (_) {
    ok = false;
  }
  if (ok) {
    if (kind !== "properties" && before?.path) {
      const nowOpen = typeof options.nowOpen === "boolean" ? options.nowOpen : wasOpen !== true;
      try {
        propertyCardCabinetLadderRecord(before.path, before, kind, nowOpen);
        // Keep the settle overlay only while the host has not painted this
        // step yet. Once the DOM agrees, a later manual toggle must become
        // the source of truth instead of inheriting this stale expectation.
        propertyCardCabinetLadderObserve(before.path, propertyCardCabinetLadderSnapshot(view));
      } catch (_) {}
    }
    propertyCardCabinetPickAfterToggle(view, kind, wasOpen);
  }
  return ok;
}

function propertyCardCabinetPickResolvePlan(view) {
  let snapshot = null;
  try { snapshot = propertyCardCabinetLadderSnapshot(view); } catch (_) { snapshot = null; }
  if (!snapshot || !snapshot.path) return null;
  let entry = null;
  try { entry = propertyCardCabinetLadderObserve(snapshot.path, snapshot); } catch (_) {}
  let effective = snapshot;
  try { effective = propertyCardCabinetLadderEffective(snapshot.path, snapshot); } catch (_) {}
  let plan = null;
  try { plan = propertyCardCabinetLadderPlan(effective, entry); } catch (_) {}
  return plan ? { snapshot, effective, entry, plan } : null;
}

function propertyCardCabinetPickExecuteStep(view, expectedSignature = null) {
  const resolved = propertyCardCabinetPickResolvePlan(view);
  if (!resolved) return { ok: false, changed: true, plan: null };
  const { snapshot, effective, plan } = resolved;
  if (expectedSignature != null && plan.signature !== expectedSignature) {
    return { ok: false, changed: true, plan };
  }
  if (plan.action === "none") return { ok: true, noOp: true, plan };
  const row = plan.kind === "properties"
    ? effective.properties
    : (effective.rungs || []).find((item) => item?.kind === plan.kind);
  if (!row || row.open !== (plan.action === "close")) {
    return { ok: false, changed: true, plan };
  }
  if (propertyCardCabinetPickToggleKind(view, plan.kind, {
    snapshot: effective,
    wasOpen: row.open === true,
    nowOpen: plan.action === "open",
  }) !== true) {
    return { ok: false, changed: true, plan };
  }
  return { ok: true, noOp: false, plan, snapshot };
}

function propertyCardCabinetStep(view) {
  if (propertyCardCabinetPickState.active === true) propertyCardCabinetPickDisarmPick({ silent: true });
  const result = propertyCardCabinetPickExecuteStep(view);
  if (result.ok && result.noOp) {
    try { if (typeof Notice === "function") new Notice("No cabinets to step"); } catch (_) {}
    return true;
  }
  if (!result.ok) {
    propertyCardCabinetPickNotify("Cabinets changed — press - again");
    return false;
  }
  return true;
}

function propertyCardCabinetPickDisarmPick(options = {}) {
  const wasActive = propertyCardCabinetPickState.active === true;
  const stack = propertyCardCabinetPickState.stack;
  const paintRoots = propertyCardCabinetPickState.paintRoots.slice();
  const detailsControl = propertyCardCabinetPickState.detailsControl;
  const plugin = propertyCardCabinetPickState.plugin;
  propertyCardCabinetPickState.active = false;
  propertyCardCabinetPickState.view = null;
  propertyCardCabinetPickState.path = "";
  propertyCardCabinetPickState.snapshot = [];
  propertyCardCabinetPickState.rungKinds = [];
  propertyCardCabinetPickState.previewSignature = null;
  try {
    if (propertyCardCabinetPickState.delayTimer) {
      try { clearTimeout(propertyCardCabinetPickState.delayTimer); } catch (_) {}
      propertyCardCabinetPickState.delayTimer = null;
    }
  } catch (_) {}
  try {
    if (propertyCardCabinetPickState.keyHandler) {
      for (const target of propertyCardCabinetPickEventTargets()) {
        try { target.removeEventListener("keydown", propertyCardCabinetPickState.keyHandler, true); } catch (_) {}
      }
    }
  } catch (_) {}
  propertyCardCabinetPickState.keyHandler = null;
  try {
    const win = typeof window !== "undefined" ? window : null;
    if (win && propertyCardCabinetPickState.blurHandler) {
      try { win.removeEventListener("blur", propertyCardCabinetPickState.blurHandler); } catch (_) {}
    }
  } catch (_) {}
  propertyCardCabinetPickState.blurHandler = null;
  try {
    const doc = typeof document !== "undefined" ? document : null;
    if (doc) {
      if (propertyCardCabinetPickState.visibilityHandler) {
        try { doc.removeEventListener("visibilitychange", propertyCardCabinetPickState.visibilityHandler); } catch (_) {}
      }
      if (propertyCardCabinetPickState.mouseHandler) {
        try { doc.removeEventListener("mousedown", propertyCardCabinetPickState.mouseHandler, true); } catch (_) {}
      }
    }
  } catch (_) {}
  propertyCardCabinetPickState.visibilityHandler = null;
  propertyCardCabinetPickState.mouseHandler = null;
  try {
    for (const off of propertyCardCabinetPickState.workspaceOffs || []) {
      try { if (typeof off === "function") off(); } catch (_) {}
    }
  } catch (_) {}
  propertyCardCabinetPickState.workspaceRefs = [];
  propertyCardCabinetPickState.workspaceOffs = [];
  try { delete propertyCardCabinetPickState._workspaceHandlers; } catch (_) {}
  try { propertyCardCabinetPickPopScope(plugin); } catch (_) {}
  try {
    if (paintRoots.length) propertyCardCabinetPaintPick(paintRoots, null);
    else if (stack) propertyCardCabinetPaintPick(stack, null);
    if (detailsControl && typeof propertyCardFoldPaintNext === "function") propertyCardFoldPaintNext(detailsControl, null);
  } catch (_) {}
  try {
    if (propertyCardCabinetPickState.overlayPushed === true) {
      propertyCardCabinetPickOverlayPop(plugin, propertyCardCabinetPickState.overlayToken);
    }
  } catch (_) {}
  propertyCardCabinetPickState.overlayToken = null;
  propertyCardCabinetPickState.overlayPushed = false;
  propertyCardCabinetPickState.paintRoots = [];
  propertyCardCabinetPickState.detailsControl = null;
  propertyCardCabinetPickState.stack = null;
  try {
    if (propertyCardCabinetPickState.unloadRelease) {
      try { propertyCardCabinetPickState.unloadRelease(); } catch (_) {}
    }
  } catch (_) {}
  propertyCardCabinetPickState.unloadRelease = null;
  propertyCardCabinetPickState.plugin = null;
  propertyCardCabinetPickState.handledEvents = null;
  return wasActive;
}

function propertyCardCabinetPickReleasePlugin(plugin) {
  if (!plugin || propertyCardCabinetPickState.plugin !== plugin) return false;
  propertyCardCabinetPickDisarmPick({ silent: true });
  return true;
}

function propertyCardCabinetPickRegisterWorkspaceDisarm(plugin) {
  propertyCardCabinetPickState.workspaceRefs = [];
  propertyCardCabinetPickState.workspaceOffs = [];
  let workspace = null;
  try { workspace = plugin && plugin.app && plugin.app.workspace; } catch (_) {}
  if (!workspace || typeof workspace.on !== "function") return;
  const events = ["active-leaf-change", "layout-change", "file-open"];
  for (const name of events) {
    try {
      const ref = workspace.on(name, () => propertyCardCabinetPickDisarmPick({ silent: true }));
      if (!ref) continue;
      propertyCardCabinetPickState.workspaceRefs.push(ref);
      if (typeof workspace.offref === "function") {
        propertyCardCabinetPickState.workspaceOffs.push(() => {
          try { workspace.offref(ref); } catch (_) {}
        });
      } else if (typeof ref.off === "function") {
        propertyCardCabinetPickState.workspaceOffs.push(() => { try { ref.off(); } catch (_) {} });
      } else if (typeof plugin.registerEvent === "function") {
        try { plugin.registerEvent(ref); } catch (_) {}
      }
    } catch (_) {}
  }
  try { delete propertyCardCabinetPickState._workspaceHandlers; } catch (_) {}
  if (typeof plugin.register === "function" && propertyCardCabinetPickState.unloadRelease == null) {
    try {
      let released = false;
      const release = () => {
        if (released) return false;
        released = true;
        return propertyCardCabinetPickReleasePlugin(plugin);
      };
      plugin.register(release);
      propertyCardCabinetPickState.unloadRelease = release;
    } catch (_) {}
  }
}

function propertyCardCabinetPickArm(view, collected, plugin) {
  if (propertyCardCabinetPickState.active === true) propertyCardCabinetPickDisarmPick({ silent: true });
  const extras = (collected && collected.extras ? collected.extras : []).slice();
  const path = collected.path || "";
  if (!path) return false;
  const paintRoots = propertyCardCabinetPickPaintRoots(view, path, collected);
  if (!paintRoots.length) return false;
  const ladder = propertyCardCabinetPickResolvePlan(view);
  if (!ladder || ladder.snapshot.path !== path) return false;
  const stack = propertyCardCabinetStackForView(view, path) || paintRoots[0];
  const numbering = extras.map((row) => ({ kind: row.kind, number: row.number }));
  const rungKinds = ladder.effective.rungs.map((row) => row.kind).sort();
  const target = ladder.plan.action === "open" || ladder.plan.action === "close"
    ? { kind: ladder.plan.kind, verb: ladder.plan.action }
    : null;
  const detailsControl = collected.details?.element || null;
  propertyCardCabinetPickState.active = true;
  propertyCardCabinetPickState.view = view;
  propertyCardCabinetPickState.plugin = plugin || null;
  propertyCardCabinetPickState.path = path;
  propertyCardCabinetPickState.stack = stack;
  propertyCardCabinetPickState.paintRoots = paintRoots;
  propertyCardCabinetPickState.detailsControl = detailsControl;
  propertyCardCabinetPickState.snapshot = numbering;
  propertyCardCabinetPickState.rungKinds = rungKinds;
  propertyCardCabinetPickState.previewSignature = ladder.plan.signature;
  propertyCardCabinetPickState.generation += 1;
  propertyCardCabinetPickState.handledEvents = typeof WeakSet === "function" ? new WeakSet() : null;
  try {
    propertyCardCabinetPaintPick(paintRoots, {
      numbering,
      propertiesKey: "0",
      target,
      detailsControl,
    });
  } catch (_) {}
  propertyCardCabinetPickScheduleOverlay(plugin, view, ladder.effective, ladder.plan);
  propertyCardCabinetPickPushScope(plugin);
  const handler = (event) => propertyCardCabinetPickOnCaptureKey(event);
  propertyCardCabinetPickState.keyHandler = handler;
  for (const target of propertyCardCabinetPickEventTargets()) {
    try { target.addEventListener("keydown", handler, true); } catch (_) {}
  }
  try {
    const win = typeof window !== "undefined" ? window : null;
    if (win && typeof win.addEventListener === "function") {
      const onBlur = () => propertyCardCabinetPickDisarmPick({ silent: true });
      propertyCardCabinetPickState.blurHandler = onBlur;
      win.addEventListener("blur", onBlur);
    }
  } catch (_) {}
  try {
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && typeof doc.addEventListener === "function") {
      const onVis = () => {
        try { if (doc.hidden) propertyCardCabinetPickDisarmPick({ silent: true }); } catch (_) {}
      };
      const onMouse = () => propertyCardCabinetPickDisarmPick({ silent: true });
      propertyCardCabinetPickState.visibilityHandler = onVis;
      propertyCardCabinetPickState.mouseHandler = onMouse;
      doc.addEventListener("visibilitychange", onVis);
      doc.addEventListener("mousedown", onMouse, true);
    }
  } catch (_) {}
  try { propertyCardCabinetPickRegisterWorkspaceDisarm(plugin); } catch (_) {}
  if (propertyCardCabinetPickState.scope == null) {
    // Scope is best-effort (Obsidian-only); the window capture listener alone
    // still swallows digits so none reach Vim.
  }
  return true;
}

function propertyCardCabinetPickOnScopeKey(event) {
  if (propertyCardCabinetPickState.active !== true) return true;
  return propertyCardCabinetPickOnCaptureKey(event);
}

function propertyCardCabinetPickOnCaptureKey(event) {
  if (propertyCardCabinetPickState.active !== true) return true;
  try {
    if (propertyCardCabinetPickState.handledEvents && event) {
      if (propertyCardCabinetPickState.handledEvents.has(event)) return false;
      try { propertyCardCabinetPickState.handledEvents.add(event); } catch (_) {}
    }
  } catch (_) {}
  try {
    if (event && (event.isComposing || event.keyCode === 229)) return false;
  } catch (_) {}
  try {
    if (event && event.repeat) {
      propertyCardCabinetPickConsume(event);
      return false;
    }
  } catch (_) {}
  let closeKind = null;
  try {
    closeKind = typeof bobCardCloseKey === "function" ? bobCardCloseKey(event) : (event && event.key === "Escape" ? "escape" : null);
  } catch (_) {
    closeKind = null;
  }
  if (closeKind === "escape" || closeKind === "q" || closeKind === "ctrl-bracket") {
    propertyCardCabinetPickConsume(event);
    propertyCardCabinetPickDisarmPick({ silent: true });
    return false;
  }
  try {
    const modified = event && (event.ctrlKey === true || event.metaKey === true || event.altKey === true);
    if (modified) {
      propertyCardCabinetPickDisarmPick({ silent: true });
      return true;
    }
  } catch (_) {}
  const key = event && typeof event.key === "string" ? event.key : "";
  const view = propertyCardCabinetPickState.view;
  const snapshot = propertyCardCabinetPickState.snapshot || [];
  const byNumber = new Map(snapshot.map((row) => [row.number, row.kind]));
  const maxNumber = snapshot.reduce((max, row) => Math.max(max, row.number || 0), 0);
  if (key === "0") {
    const fresh = view ? propertyCardCabinetPickFreshExtras(view, propertyCardCabinetPickState.path) : null;
    if (!fresh || typeof propertyCardCanToggleProperties !== "function"
      || propertyCardCanToggleProperties(view) !== true) {
      propertyCardCabinetPickConsume(event);
      propertyCardCabinetPickDisarmPick({ silent: true });
      propertyCardCabinetPickNotify("Cabinets changed — press - again");
      return false;
    }
    propertyCardCabinetPickConsume(event);
    propertyCardCabinetPickDisarmPick({ silent: true });
    propertyCardCabinetPickToggleKind(view, "properties");
    return false;
  }
  if (key >= "1" && key <= "9" && key.length === 1) {
    const kind = byNumber.get(parseInt(key, 10));
    if (!kind) {
      propertyCardCabinetPickConsume(event);
      propertyCardCabinetPickNudge(maxNumber > 0 ? `Choose 0–${maxNumber}` : "Choose 0");
      return false;
    }
    const fresh = view ? propertyCardCabinetPickFreshExtras(view, propertyCardCabinetPickState.path) : null;
    const extras = fresh && Array.isArray(fresh.extras) ? fresh.extras : [];
    if (!fresh || !extras.some((row) => row && row.kind === kind)) {
      propertyCardCabinetPickConsume(event);
      propertyCardCabinetPickDisarmPick({ silent: true });
      propertyCardCabinetPickNotify("Cabinets changed — press - again");
      return false;
    }
    propertyCardCabinetPickConsume(event);
    propertyCardCabinetPickDisarmPick({ silent: true });
    propertyCardCabinetPickToggleKind(view, kind);
    return false;
  }
  if (key === "-") {
    const fresh = view ? propertyCardCabinetPickFreshExtras(view, propertyCardCabinetPickState.path) : null;
    let current = null;
    try { current = view ? propertyCardCabinetLadderSnapshot(view) : null; } catch (_) {}
    const currentKinds = (current?.rungs || []).map((row) => row.kind).sort();
    const membershipMatches = fresh && current
      && current.path === propertyCardCabinetPickState.path
      && currentKinds.length === propertyCardCabinetPickState.rungKinds.length
      && currentKinds.every((kind, index) => kind === propertyCardCabinetPickState.rungKinds[index]);
    const result = membershipMatches
      ? propertyCardCabinetPickExecuteStep(view, propertyCardCabinetPickState.previewSignature)
      : { ok: false, changed: true };
    propertyCardCabinetPickConsume(event);
    propertyCardCabinetPickDisarmPick({ silent: true });
    if (!result.ok) propertyCardCabinetPickNotify("Cabinets changed — press - again");
    return false;
  }
  if (key === "_") {
    try { event.__bobCabinetWasArmed = true; } catch (_) {}
  }
  propertyCardCabinetPickDisarmPick({ silent: true });
  return true;
}

function propertyCardCabinetCanRoute(view) {
  try {
    const collected = propertyCardCabinetsInView(view);
    if (!collected || !collected.path) return false;
    const extras = collected.extras || [];
    const hasProperties = typeof propertyCardCanToggleProperties === "function"
      && propertyCardCanToggleProperties(view) === true;
    const hasRung = extras.length > 0
      || (extras.length === 0 && Boolean(collected.details) && typeof propertyCardToggleDetails === "function");
    return hasProperties || hasRung;
  } catch (_) {
    return false;
  }
}

// Every actionable card arms, including cards with no numbered extras or one
// extra. `--` is the single ladder step; `-0` toggles Properties, and `--`
// also toggles Properties on a card with no rungs.
// The command runs this same dispatch, so arming works in Reading too.
function propertyCardCabinetRoute(view, pluginHint, reportOutcome) {
  let collected = null;
  try { collected = propertyCardCabinetsInView(view); } catch (_) { collected = null; }
  if (!collected || !collected.path) return false;
  if (!propertyCardCabinetCanRoute(view)) return false;
  let plugin = null;
  try { plugin = propertyCardCabinetPickPluginForView(view, pluginHint); } catch (_) { plugin = null; }
  try {
    if (propertyCardCabinetPickArm(view, collected, plugin) !== true) return false;
    if (typeof reportOutcome === "function") reportOutcome("armed");
    return true;
  } catch (_) { return false; }
}
