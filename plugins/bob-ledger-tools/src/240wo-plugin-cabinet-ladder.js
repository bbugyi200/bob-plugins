// Pure `--` ladder resolver plus session heading memory with a settle overlay.
// Session-only view state: never writes frontmatter, never spawns bob, never
// moves stored catalog bytes. The pick preview (240wm) and the `--` executor
// (a later phase) share this one resolver so the preview is a promise.
//
// Snapshot: { path, properties: { open } | null, rungs, rungSource }.
// Plan: five rules against the snapshot plus the heading entry.
// Memory: per-path { membership, open, heading, pending } with a 1000 ms
// settle overlay so a fast `----` stays exactly two steps.
const PROPERTY_CARD_CABINET_LADDER_SETTLE_MS = 1000;
const propertyCardCabinetLadderMemories = new Map();

function propertyCardCabinetLadderPath(value) {
  try {
    if (typeof propertyCardCabinetPath === "function") return propertyCardCabinetPath(value);
  } catch (_) {}
  return typeof value === "string" ? value.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "") : "";
}

function propertyCardCabinetLadderHeadingOf(entry) {
  const heading = typeof entry === "string" ? entry : entry?.heading;
  return heading === "up" || heading === "down" ? heading : null;
}

function propertyCardCabinetLadderDetailsNoun(details) {
  try {
    const element = details?.element;
    const nounEl = element?.querySelector?.(".bob-property-card-fold-noun, .bob-cabinet-noun");
    const text = typeof nounEl?.textContent === "string" ? nounEl.textContent.trim() : "";
    if (text) return text;
  } catch (_) {}
  try {
    const kind = typeof details?.kind === "string" ? details.kind.trim() : "";
    if (kind && kind !== "details") {
      const spec = typeof PROPERTY_CARD_CABINET_KINDS !== "undefined" ? PROPERTY_CARD_CABINET_KINDS[kind] : null;
      if (spec?.noun) return spec.noun;
    }
  } catch (_) {}
  return "details";
}

function propertyCardCabinetLadderRungNoun(kind) {
  try {
    const spec = typeof PROPERTY_CARD_CABINET_KINDS !== "undefined" ? PROPERTY_CARD_CABINET_KINDS[kind] : null;
    if (spec?.noun) return spec.noun;
  } catch (_) {}
  return typeof kind === "string" && kind ? kind : "details";
}

// Snapshot the ladder for one view. Rungs come from
// propertyCardCabinetsInView in ascending number order. Properties comes
// from the stack row when present, else from the mounted foot so a day
// card (whose Properties may not sit inside a cabinet stack) still reports
// it. With no extras but a details fold, the single rung is
// { kind: "details", number: null }. Never throws.
function propertyCardCabinetLadderSnapshot(view) {
  const empty = { path: "", properties: null, rungs: [], rungSource: "none" };
  try {
    let collected = null;
    try {
      collected = typeof propertyCardCabinetsInView === "function" ? propertyCardCabinetsInView(view) : null;
    } catch (_) { collected = null; }
    if (!collected || typeof collected.path !== "string" || !collected.path) return empty;
    const path = collected.path;
    const extras = Array.isArray(collected.extras) ? collected.extras : [];
    let properties = null;
    try {
      if (collected.properties && typeof collected.properties.open === "boolean") {
        properties = { open: collected.properties.open === true };
      } else if (typeof propertyCardCanToggleProperties === "function" && propertyCardCanToggleProperties(view)) {
        let species = "";
        try {
          if (typeof propertyCardFootSpeciesForView === "function") species = propertyCardFootSpeciesForView(view, path) || "";
        } catch (_) { species = ""; }
        let open = false;
        try {
          open = typeof propertyCardFootIsOpen === "function" ? propertyCardFootIsOpen(path, species) === true : false;
        } catch (_) { open = false; }
        properties = { open };
      }
    } catch (_) { properties = null; }
    if (extras.length > 0) {
      const ordered = extras.slice().sort((a, b) => (a?.number || 0) - (b?.number || 0));
      const rungs = [];
      for (const row of ordered) {
        const kind = row?.kind;
        if (typeof kind !== "string" || !kind) continue;
        rungs.push({
          kind,
          number: typeof row.number === "number" ? row.number : null,
          noun: propertyCardCabinetLadderRungNoun(kind),
          open: row.open === true,
        });
      }
      return { path, properties, rungs, rungSource: "cabinets" };
    }
    let details = null;
    try { details = collected.details || null; } catch (_) { details = null; }
    if (details && details.element) {
      return {
        path,
        properties,
        rungs: [{
          kind: "details",
          number: null,
          noun: propertyCardCabinetLadderDetailsNoun(details),
          open: details.open === true,
        }],
        rungSource: "details",
      };
    }
    return { path, properties, rungs: [], rungSource: "none" };
  } catch (_) {
    return empty;
  }
}

function propertyCardCabinetLadderSortRungs(rungs) {
  return (Array.isArray(rungs) ? rungs.slice() : []).sort((a, b) => {
    const left = typeof a?.number === "number" ? a.number : -1;
    const right = typeof b?.number === "number" ? b.number : -1;
    return left - right;
  });
}

// The five ladder rules. Rule 2 opens Properties on a card with no rungs.
// Returns
// { action: "open" | "close" | "none", kind, number, noun, heading, reason }
// plus `signature` ("action:kind") used for the preview promise check.
// Properties-close and no-op never read or change the heading. Properties
// never steers the heading.
function propertyCardCabinetLadderPlan(snapshot, entry) {
  const heading = propertyCardCabinetLadderHeadingOf(entry);
  try {
    const propertiesOpen = snapshot?.properties?.open === true;
    if (propertiesOpen) {
      return {
        action: "close", kind: "properties", number: null, noun: "Properties",
        heading, reason: "properties-open", signature: "close:properties",
      };
    }
    const rungs = propertyCardCabinetLadderSortRungs(snapshot?.rungs);
    if (!rungs.length) {
      if (snapshot?.properties == null) {
        return {
          action: "none", kind: null, number: null, noun: null,
          heading, reason: "no-rungs", signature: "none:none",
        };
      }
      return {
        action: "open", kind: "properties", number: null, noun: "Properties",
        heading, reason: "no-rungs", signature: "open:properties",
      };
    }
    const openRungs = rungs.filter((row) => row.open === true);
    const closedRungs = rungs.filter((row) => row.open !== true);
    if (!openRungs.length) {
      const target = propertyCardCabinetLadderSortRungs(closedRungs)[0];
      return {
        action: "open", kind: target.kind,
        number: typeof target.number === "number" ? target.number : null,
        noun: target.noun, heading: "up", reason: "all-closed",
        signature: `open:${target.kind}`,
      };
    }
    if (!closedRungs.length) {
      const sorted = propertyCardCabinetLadderSortRungs(openRungs);
      const target = sorted[sorted.length - 1];
      return {
        action: "close", kind: target.kind,
        number: typeof target.number === "number" ? target.number : null,
        noun: target.noun, heading: "down", reason: "all-open",
        signature: `close:${target.kind}`,
      };
    }
    if (heading === "down") {
      const sorted = propertyCardCabinetLadderSortRungs(openRungs);
      const target = sorted[sorted.length - 1];
      return {
        action: "close", kind: target.kind,
        number: typeof target.number === "number" ? target.number : null,
        noun: target.noun, heading: "down", reason: "follow-down",
        signature: `close:${target.kind}`,
      };
    }
    const sorted = propertyCardCabinetLadderSortRungs(closedRungs);
    const target = sorted[0];
    return {
      action: "open", kind: target.kind,
      number: typeof target.number === "number" ? target.number : null,
      noun: target.noun, heading: "up",
      reason: heading === "up" ? "follow-up" : "follow-none-up",
      signature: `open:${target.kind}`,
    };
  } catch (_) {
    return {
      action: "none", kind: null, number: null, noun: null,
      heading, reason: "plan-error", signature: "none:none",
    };
  }
}

function propertyCardCabinetLadderSetsEqual(left, right) {
  const a = Array.isArray(left) ? left : [];
  const b = Array.isArray(right) ? right : [];
  if (a.length !== b.length) return false;
  const set = new Set(a);
  for (const item of b) if (!set.has(item)) return false;
  return true;
}

function propertyCardCabinetLadderEntryForTests(entry) {
  if (!entry || typeof entry !== "object") return null;
  return {
    membership: Array.isArray(entry.membership) ? entry.membership.slice() : [],
    open: Array.isArray(entry.open) ? entry.open.slice() : [],
    heading: entry.heading === "up" || entry.heading === "down" ? entry.heading : null,
    pending: entry.pending && typeof entry.pending === "object" ? { ...entry.pending } : null,
  };
}

function propertyCardCabinetLadderGetEntry(path) {
  const normalized = propertyCardCabinetLadderPath(path);
  if (!normalized) return null;
  return propertyCardCabinetLadderMemories.get(normalized) || null;
}

// Settle overlay: until the DOM agrees with an unconfirmed step, for at
// most 1000 ms, use the recorded expectation for that one kind. After that
// the DOM wins. Clears the pending mark once the DOM agrees or the window
// passes. Never throws.
function propertyCardCabinetLadderEffective(path, snapshot, now) {
  try {
    if (!snapshot || !Array.isArray(snapshot.rungs)) return snapshot;
    const normalized = propertyCardCabinetLadderPath(path);
    if (!normalized) return snapshot;
    const entry = propertyCardCabinetLadderMemories.get(normalized);
    if (!entry || !entry.pending) return snapshot;
    const at = typeof now === "number" ? now : Date.now();
    const pending = entry.pending;
    if (!pending || typeof pending.kind !== "string") {
      entry.pending = null;
      return snapshot;
    }
    if (typeof pending.until === "number" && at > pending.until) {
      entry.pending = null;
      return snapshot;
    }
    const rung = snapshot.rungs.find((row) => row && row.kind === pending.kind);
    if (!rung) {
      entry.pending = null;
      return snapshot;
    }
    if ((rung.open === true) === (pending.expectedOpen === true)) {
      entry.pending = null;
      return snapshot;
    }
    return {
      ...snapshot,
      properties: snapshot.properties ? { ...snapshot.properties } : snapshot.properties,
      rungs: snapshot.rungs.map((row) => (
        row && row.kind === pending.kind ? { ...row, open: pending.expectedOpen === true } : { ...row }
      )),
    };
  } catch (_) {
    return snapshot;
  }
}

// Observe on every arm. Membership changes clear the heading. Otherwise
// only new opens steer up, only new closes steer down; both or neither
// keep the heading. Properties never steers. Uses the settle overlay so an
// unconfirmed step reads as its expectation. Never throws.
function propertyCardCabinetLadderObserve(path, snapshot, now) {
  try {
    const normalized = propertyCardCabinetLadderPath(path);
    if (!normalized) return null;
    const at = typeof now === "number" ? now : Date.now();
    const effective = propertyCardCabinetLadderEffective(normalized, snapshot, at);
    const rungs = Array.isArray(effective?.rungs) ? effective.rungs : [];
    const membership = [...new Set(rungs.map((row) => row?.kind).filter(Boolean))].sort();
    const open = rungs.filter((row) => row?.open === true).map((row) => row.kind).sort();
    let entry = propertyCardCabinetLadderMemories.get(normalized) || null;
    if (!entry) {
      entry = { membership, open, heading: null, pending: null };
      propertyCardCabinetLadderMemories.set(normalized, entry);
      return propertyCardCabinetLadderEntryForTests(entry);
    }
    if (!propertyCardCabinetLadderSetsEqual(entry.membership, membership)) {
      entry.membership = membership;
      entry.open = open;
      entry.heading = null;
      entry.pending = null;
      return propertyCardCabinetLadderEntryForTests(entry);
    }
    const previous = new Set(Array.isArray(entry.open) ? entry.open : []);
    const current = new Set(open);
    const newlyOpened = open.filter((kind) => !previous.has(kind));
    const newlyClosed = (entry.open || []).filter((kind) => !current.has(kind));
    if (newlyOpened.length > 0 && newlyClosed.length === 0) entry.heading = "up";
    else if (newlyClosed.length > 0 && newlyOpened.length === 0) entry.heading = "down";
    entry.open = open;
    return propertyCardCabinetLadderEntryForTests(entry);
  } catch (_) {
    return null;
  }
}

// Record after every successful rung toggle. Opening steers up, closing
// steers down, and the expected open set is stored with an unconfirmed
// step for the settle overlay. Properties and unknown kinds record
// nothing. Never throws.
function propertyCardCabinetLadderRecord(path, snapshot, kind, nowOpen, now) {
  try {
    const normalized = propertyCardCabinetLadderPath(path);
    if (!normalized || typeof kind !== "string" || !kind || kind === "properties") {
      return propertyCardCabinetLadderEntryForTests(propertyCardCabinetLadderMemories.get(normalized) || null);
    }
    const at = typeof now === "number" ? now : Date.now();
    const rungs = Array.isArray(snapshot?.rungs) ? snapshot.rungs : [];
    const membership = [...new Set(rungs.map((row) => row?.kind).filter(Boolean))].sort();
    if (!membership.includes(kind)) membership.push(kind);
    membership.sort();
    const base = new Set(rungs.filter((row) => row?.open === true).map((row) => row.kind));
    if (nowOpen === true) base.add(kind);
    else base.delete(kind);
    const expected = [...base].filter((name) => membership.includes(name)).sort();
    let entry = propertyCardCabinetLadderMemories.get(normalized) || null;
    if (!entry) entry = { membership, open: expected, heading: null, pending: null };
    entry.membership = membership;
    entry.open = expected;
    entry.heading = nowOpen === true ? "up" : "down";
    entry.pending = { kind, expectedOpen: nowOpen === true, until: at + PROPERTY_CARD_CABINET_LADDER_SETTLE_MS };
    propertyCardCabinetLadderMemories.set(normalized, entry);
    return propertyCardCabinetLadderEntryForTests(entry);
  } catch (_) {
    return null;
  }
}

function propertyCardCabinetLadderForget(path) {
  try {
    const normalized = propertyCardCabinetLadderPath(path);
    if (!normalized) return false;
    return propertyCardCabinetLadderMemories.delete(normalized);
  } catch (_) {
    return false;
  }
}

function propertyCardCabinetLadderRenamePath(oldPath, newPath) {
  try {
    const from = propertyCardCabinetLadderPath(oldPath);
    const to = propertyCardCabinetLadderPath(newPath);
    if (!from || !to || from === to) return false;
    if (!propertyCardCabinetLadderMemories.has(from)) return false;
    const entry = propertyCardCabinetLadderMemories.get(from);
    propertyCardCabinetLadderMemories.delete(from);
    propertyCardCabinetLadderMemories.set(to, entry);
    return true;
  } catch (_) {
    return false;
  }
}

function propertyCardCabinetLadderResetForTests() {
  propertyCardCabinetLadderMemories.clear();
  return true;
}
