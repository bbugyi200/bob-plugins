// Cabinet Live Preview absorption (bob-cli-qq absorption): one StateField
// that hides a claimed catalog region at render time. Modeled on the title
// ownership kit (240i): a pure reducer with injectable deps, a refresh
// effect, strict-inside reveal, and atomic ranges (ladder rung b) so Vim
// motion never strands an invisible cursor. Fail-open everywhere: Source
// mode, embeds, hover, canvas, and print carry no claim, so the stored
// section renders natively. Never throws.
const PROPERTY_CARD_CABINET_ABSORB_ATTRS = Object.freeze({ class: "bob-cabinet-absorbed" });

// Lazy CodeMirror pieces, created on first use like the title kit.
let propertyCardCabinetAbsorbEffectType = null;
let propertyCardCabinetAbsorbFieldType = null;
let propertyCardCabinetAbsorbGeneration = 0;
const propertyCardCabinetAbsorbOwners = new WeakMap();

function propertyCardCabinetAbsorbEnsureEffect() {
  if (!propertyCardCabinetAbsorbEffectType) {
    try {
      if (typeof StateEffect !== "undefined" && StateEffect && typeof StateEffect.define === "function") {
        propertyCardCabinetAbsorbEffectType = StateEffect.define();
      }
    } catch (_) {
      propertyCardCabinetAbsorbEffectType = null;
    }
  }
  return propertyCardCabinetAbsorbEffectType;
}

function propertyCardCabinetAbsorbFieldCreate() {
  return { claim: null, claims: [], ranges: [], revealed: false };
}

function propertyCardCabinetAbsorbStateField(state, field) {
  if (!field || !state || typeof state.field !== "function") return undefined;
  try {
    return state.field(field, false);
  } catch (_) {
    return undefined;
  }
}

function propertyCardCabinetAbsorbLineStarts(text) {
  const starts = [0];
  const source = String(text);
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

// Hidden doc ranges for one hide plan: the heading when hideable, the
// callout, and one following blank line so no empty gap remains.
function propertyCardCabinetAbsorbRangesForPlan(text, plan) {
  if (!plan || plan.startLine == null || plan.endLine == null) return [];
  const source = String(text == null ? "" : text);
  const starts = propertyCardCabinetAbsorbLineStarts(source);
  const lineStart = (line) => starts[Math.min(Math.max(line - 1, 0), starts.length - 1)] ?? source.length;
  const lineEnd = (line) => {
    const at = Math.min(Math.max(line - 1, 0), starts.length - 1);
    const next = starts[at + 1];
    let end = next == null ? source.length : next;
    if (end > starts[at] && source[end - 1] === "\n") end -= 1;
    if (end > starts[at] && source[end - 1] === "\r") end -= 1;
    return end;
  };
  const from = lineStart(plan.headingLine != null ? plan.headingLine : plan.startLine);
  let toLine = plan.endLine;
  const after = String(source.split(/\r\n|\r|\n/)[plan.endLine] ?? "");
  if (after.trim() === "") toLine = plan.endLine + 1;
  return [{ from, to: lineEnd(toLine) }];
}

// Strictly inside: both selection ends are strictly within the range.
// Boundary contact never reveals, so a cursor parked at the edge of a
// hidden range keeps the cabinet standing in for it.
function propertyCardCabinetSelectionStrictlyInside(selection, range) {
  try {
    if (!selection || !range) return false;
    const points = [];
    if (typeof selection.anchor === "number" && typeof selection.head === "number") {
      points.push(selection.anchor, selection.head);
    }
    for (const sub of selection.ranges || []) {
      if (typeof sub?.from === "number" && typeof sub?.to === "number") points.push(sub.from, sub.to);
      if (typeof sub?.anchor === "number" && typeof sub?.head === "number") points.push(sub.anchor, sub.head);
    }
    if (points.length === 0) return false;
    return points.every((point) => point > range.from && point < range.to);
  } catch (_) {
    return false;
  }
}

// Pure reducer behind the StateField. A host card mounts one cabinet per
// catalog kind in the same editor, so the field keeps one claim per kind
// (`claims`); `claim` is the most recent one. Each hidden range carries its
// kind and rung, and the strict-inside reveal applies per range, so revealing
// one catalog never unhides the others. tr needs effects, docChanged, state
// ({ doc, selection, field }), and startState. deps may inject { effect,
// livePreviewField, infoField, text } for tests.
function propertyCardCabinetAbsorbFieldReduce(value, tr, deps = {}) {
  const current = value && typeof value === "object" ? value : propertyCardCabinetAbsorbFieldCreate();
  try {
    const effectType = deps.effect || propertyCardCabinetAbsorbEffectType;
    const liveField = Object.prototype.hasOwnProperty.call(deps, "livePreviewField")
      ? deps.livePreviewField
      : (typeof editorLivePreviewField !== "undefined" ? editorLivePreviewField : undefined);
    const infoField = Object.prototype.hasOwnProperty.call(deps, "infoField")
      ? deps.infoField
      : (typeof editorInfoField !== "undefined" ? editorInfoField : undefined);
    const before = Array.isArray(current.claims) ? current.claims : (current.claim ? [current.claim] : []);
    let claims = before;
    for (const effect of tr?.effects || []) {
      if (!effectType || typeof effect?.is !== "function" || !effect.is(effectType)) continue;
      const payload = effect.value || {};
      if (payload.absorb && typeof payload.absorb.path === "string" && typeof payload.absorb.kind === "string") {
        const next = {
          path: payload.absorb.path,
          kind: payload.absorb.kind,
          fingerprint: payload.absorb.fingerprint == null ? null : String(payload.absorb.fingerprint),
          generation: payload.absorb.generation == null ? null : payload.absorb.generation,
          rung: payload.absorb.rung === "replace" ? "replace" : "atomic",
        };
        claims = claims.filter((claim) => claim.kind !== next.kind).concat([next]);
      } else if (payload.release !== undefined) {
        claims = claims.filter((claim) => claim.generation !== payload.release);
      }
    }
    const state = tr?.state;
    if (claims.length && propertyCardCabinetAbsorbStateField(state, liveField) === false) claims = [];
    if (claims.length) {
      const info = propertyCardCabinetAbsorbStateField(state, infoField);
      if (info) claims = claims.filter((claim) => (info.file?.path ?? null) === claim.path);
    }
    let claimsChanged = claims.length !== before.length || claims.some((claim, index) => claim !== before[index]);
    let ranges = current.ranges || [];
    if (!claims.length) {
      ranges = [];
    } else if (claimsChanged || tr?.docChanged) {
      const doc = state?.doc;
      const text = deps.text !== undefined
        ? deps.text
        : (doc && typeof doc.toString === "function"
          ? doc.toString()
          : (typeof doc?.sliceString === "function" && typeof doc?.length === "number"
            ? doc.sliceString(0, doc.length)
            : (typeof state?.doc === "string" ? state.doc : "")));
      const kept = [];
      const built = [];
      for (const claim of claims) {
        const plan = propertyCardCatalogRegionForHide(text, claim.kind, { path: claim.path });
        if (!plan || plan.damage || (claim.fingerprint != null && plan.fingerprint !== claim.fingerprint)) continue;
        kept.push(claim);
        for (const range of propertyCardCabinetAbsorbRangesForPlan(text, plan)) {
          built.push({ from: range.from, to: range.to, kind: claim.kind, rung: claim.rung });
        }
      }
      if (kept.length !== claims.length) {
        claims = kept;
        claimsChanged = claims.length !== before.length || claims.some((claim, index) => claim !== before[index]);
      }
      ranges = built.sort((a, b) => a.from - b.from);
    }
    if (!claimsChanged) claims = before;
    const selection = state?.selection;
    const flags = ranges.map((range) => propertyCardCabinetSelectionStrictlyInside(selection, range));
    // While Find is open, reveal everything so the search can land strictly
    // inside a hidden span. The observer pokes each view when the panel
    // opens/closes so this re-evaluates even though the panel itself issues
    // no editor transaction.
    let searchOpen = false;
    try {
      const doc = typeof document !== "undefined" ? document : null;
      searchOpen = Boolean(doc?.querySelector?.(".document-search-container, .cm-panel.cm-search"));
    } catch (_) {}
    const effective = searchOpen ? ranges.map(() => true) : flags;
    if (effective.some((flag, index) => ranges[index].revealed !== flag)) {
      ranges = ranges.map((range, index) => ({ ...range, revealed: effective[index] }));
    }
    const revealed = effective.some(Boolean);
    if (!claimsChanged && ranges === current.ranges && revealed === current.revealed) return current;
    return { claim: claims.length ? claims[claims.length - 1] : null, claims, ranges, revealed };
  } catch (_) {
    return propertyCardCabinetAbsorbFieldCreate();
  }
}

// The ranges a field value actually hides: every claimed range except one
// the selection sits strictly inside. A value without per-range flags (an
// older shape) treats `revealed` as covering all of its ranges.
function propertyCardCabinetAbsorbHiddenRanges(value) {
  try {
    if (!value || !Array.isArray(value.ranges) || value.ranges.length === 0) return [];
    const claimed = Boolean(value.claim) || (Array.isArray(value.claims) && value.claims.length > 0);
    if (!claimed) return [];
    const perRange = value.ranges.some((range) => typeof range?.revealed === "boolean");
    if (!perRange && value.revealed) return [];
    return value.ranges.filter((range) => range && !(perRange && range.revealed));
  } catch (_) {
    return [];
  }
}

function propertyCardCabinetAbsorbFieldDecorations(value) {
  let none = null;
  try {
    none = (typeof Decoration !== "undefined" && Decoration && Decoration.none !== undefined) ? Decoration.none : null;
  } catch (_) {
    none = null;
  }
  // While Find is open, fail open: show the stored source so the editor
  // search can place its selection strictly inside the hidden span, which
  // then reveals via the normal strict-inside path. Without this, a replaced
  // range can hide the match from the search jump.
  try {
    const doc = typeof document !== "undefined" ? document : null;
    if (doc && typeof doc.querySelector === "function"
      && doc.querySelector(".document-search-container, .cm-panel.cm-search")) {
      return none;
    }
  } catch (_) {}
  try {
    const hidden = propertyCardCabinetAbsorbHiddenRanges(value);
    if (hidden.length === 0) return none;
    if (typeof Decoration === "undefined" || !Decoration || typeof Decoration.replace !== "function") return none;
    const built = hidden.map((range) => {
      const replace = Decoration.replace({ block: true });
      if (replace && typeof replace.range === "function") return replace.range(range.from, range.to);
      return { from: range.from, to: range.to, value: replace };
    });
    if (typeof Decoration.set === "function") return Decoration.set(built, true);
    if (typeof RangeSetBuilder !== "undefined" && RangeSetBuilder) {
      const builder = new RangeSetBuilder();
      for (const span of built) {
        if (span && typeof span.from === "number") builder.add(span.from, span.to, span.value !== undefined ? span.value : span);
        else if (span && typeof builder.add === "function") builder.add(span.from, span.to, span);
      }
      return builder.finish();
    }
    return built;
  } catch (_) {
    return none;
  }
}

// Obsidian Find (`editor:open-search`) and CodeMirror's search panel must be
// able to place the selection strictly inside a hidden span so 240wg can
// reveal the stored source. Atomic ranges would bounce that selection to the
// boundary (which never reveals), so they lift while a search panel is open.
function propertyCardCabinetAbsorbSearchPanelOpen(view) {
  try {
    const root = view?.dom || view?.contentDOM;
    const doc = root?.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc || typeof doc.querySelector !== "function") return false;
    return Boolean(doc.querySelector(".document-search-container, .cm-panel.cm-search"));
  } catch (_) {
    return false;
  }
}

// Atomic ranges for the same hidden spans (ladder rung b): the cursor maps
// around them, so Vim motion never lands inside a replaced range. Rung
// "replace" (ladder rung a) skips them, so the spike can measure the bare
// replace behavior against the atomic one.
function propertyCardCabinetAbsorbAtomicRanges(value) {
  try {
    return propertyCardCabinetAbsorbHiddenRanges(value)
      .filter((range) => (range.rung || value.claim?.rung || "atomic") !== "replace")
      .map((range) => ({ from: range.from, to: range.to }));
  } catch (_) {
    return [];
  }
}

// CodeMirror's atomicRanges facet must yield a RangeSet: cursor motion calls
// `.between()` on every provider's result, so a plain array throws on every
// Vim or arrow motion in every Live Preview editor.
function propertyCardCabinetAbsorbAtomicRangeSet(ranges) {
  try {
    const list = (Array.isArray(ranges) ? ranges : []).filter((range) => range
      && Number.isInteger(range.from) && Number.isInteger(range.to) && range.to > range.from);
    if (!list.length) return Decoration.none;
    const atom = Decoration.mark({});
    return Decoration.set(list.map((range) => atom.range(range.from, range.to)), true);
  } catch (_) {
    return Decoration.none;
  }
}

// True when a document position falls strictly inside a hidden span: the
// navigation hook calls the claim's reveal() instead of moving the cursor.
function propertyCardCabinetAbsorbShouldReveal(value, pos) {
  try {
    if (typeof pos !== "number" || !value?.ranges) return false;
    return value.ranges.some((range) => pos > range.from && pos < range.to);
  } catch (_) {
    return false;
  }
}

// The StateField plus atomic ranges for every Live Preview editor. Returns
// null (the caller registers nothing) when any CodeMirror piece is missing.
function propertyCardCabinetAbsorbEditorExtension() {
  try {
    if (propertyCardCabinetAbsorbFieldType) return propertyCardCabinetAbsorbFieldType;
    if (typeof StateField === "undefined" || !StateField || typeof StateField.define !== "function") return null;
    if (typeof Decoration === "undefined" || !Decoration || typeof Decoration.replace !== "function") return null;
    if (typeof EditorView === "undefined" || !EditorView) return null;
    if (typeof EditorView.decorations?.from !== "function") return null;
    if (!propertyCardCabinetAbsorbEnsureEffect()) return null;
    const field = StateField.define({
      create: () => propertyCardCabinetAbsorbFieldCreate(),
      update: (value, tr) => propertyCardCabinetAbsorbFieldReduce(value, tr),
      provide: (defined) => {
        const extensions = [EditorView.decorations.from(defined, (value) => propertyCardCabinetAbsorbFieldDecorations(value))];
        if (EditorView.atomicRanges && typeof EditorView.atomicRanges.of === "function") {
          extensions.push(EditorView.atomicRanges.of((view) => {
            try {
              if (propertyCardCabinetAbsorbSearchPanelOpen(view)) {
                return propertyCardCabinetAbsorbAtomicRangeSet([]);
              }
              return propertyCardCabinetAbsorbAtomicRangeSet(
                propertyCardCabinetAbsorbAtomicRanges(view.state.field(defined, false)),
              );
            } catch (_) {
              return propertyCardCabinetAbsorbAtomicRangeSet([]);
            }
          }));
        }
        return extensions;
      },
    });
    propertyCardCabinetAbsorbFieldType = field;
    return field;
  } catch (_) {
    propertyCardCabinetAbsorbFieldType = null;
    return null;
  }
}

function propertyCardCabinetAbsorbDefer(callback) {
  if (typeof queueMicrotask === "function") queueMicrotask(callback);
  else Promise.resolve().then(callback);
}

function propertyCardCabinetAbsorbEditorDispatch(view, payload) {
  const effect = propertyCardCabinetAbsorbEnsureEffect();
  if (!effect) return;
  try {
    view.dispatch({ effects: effect.of(payload) });
  } catch (_) {}
}

// Claim a region in one Live Preview editor, one claim per (view, kind): a
// host card's Areas, Projects, Notebooks, and Albums cabinets all stand in
// at once. The claim only hides while a mounted cabinet vouches for it: pass
// the cabinet's release alongside so a failed body build unhides in the same
// frame. `options.rung` selects the
// hide ladder rung ("atomic" by default, "replace" for the bare rung a).
// Returns an idempotent release function (with .generation) per call; the
// editor claim lifts when every caller has released. Null when the editor
// cannot carry it.
function propertyCardCabinetAbsorbInEditor(view, options = {}) {
  try {
    if (!view || typeof view.dispatch !== "function") return null;
    const path = String(options?.path || "");
    const kind = String(options?.kind || "");
    if (!path || !kind || !propertyCardCabinetRegionSpec(kind)) return null;
    if (!propertyCardCabinetAbsorbEnsureEffect()) return null;
    try {
      if (typeof editorLivePreviewField !== "undefined" && propertyCardCabinetAbsorbStateField(view.state, editorLivePreviewField) === false) return null;
    } catch (_) {
      return null;
    }
    if (typeof propertyCardCabinetAbsorbEditorExtension !== "function") return null;
    if (!propertyCardCabinetAbsorbEditorExtension()) return null;
    const defer = typeof options.defer === "function" ? options.defer : propertyCardCabinetAbsorbDefer;
    let owners = propertyCardCabinetAbsorbOwners.get(view);
    if (!owners) {
      owners = new Map();
      propertyCardCabinetAbsorbOwners.set(view, owners);
    }
    const current = owners.get(kind);
    if (current && !current.released && current.path === path) {
      // The field is the source of truth: it drops claims when the editor
      // shows another file or the document drifts, while a still-registered
      // stack can keep the owner entry alive. Re-assert the claim then.
      if (options?.fingerprint != null) current.fingerprint = String(options.fingerprint);
      if (!current.pending && !propertyCardCabinetAbsorbFieldHolds(view, kind, current.generation, current.fingerprint)) {
        propertyCardCabinetAbsorbSchedule(current, owners);
      }
      return propertyCardCabinetAbsorbLease(current);
    }
    propertyCardCabinetAbsorbGeneration += 1;
    const entry = {
      view, path, kind, defer,
      fingerprint: options?.fingerprint == null ? null : String(options.fingerprint),
      rung: options?.rung === "replace" ? "replace" : "atomic",
      generation: propertyCardCabinetAbsorbGeneration, pending: false, released: false, refs: 0, release: null,
    };
    if (current && !current.released) {
      current.released = true;
      current.defer(() => propertyCardCabinetAbsorbEditorDispatch(current.view, { release: current.generation }));
    }
    entry.release = () => {
      if (entry.released) return;
      entry.released = true;
      if (owners.get(kind) !== entry) return;
      owners.delete(kind);
      entry.defer(() => propertyCardCabinetAbsorbEditorDispatch(entry.view, { release: entry.generation }));
      if (!owners.size) {
        // The view holds no claims anymore: stop watching it, and stop the
        // shared observer once no claimed view remains.
        try {
          propertyCardCabinetAbsorbOwners.delete(entry.view);
          propertyCardCabinetAbsorbSearchViews.delete(entry.view);
          propertyCardCabinetAbsorbWatchSearchPanel();
        } catch (_) {}
      }
    };
    owners.set(kind, entry);
    try {
      propertyCardCabinetAbsorbSearchViews.add(view);
      propertyCardCabinetAbsorbWatchSearchPanel();
    } catch (_) {}
    propertyCardCabinetAbsorbSchedule(entry, owners);
    return propertyCardCabinetAbsorbLease(entry);
  } catch (_) {
    return null;
  }
}

// Dispatch an entry's absorb effect on the next microtask, unless the entry
// was released or replaced first.
function propertyCardCabinetAbsorbSchedule(entry, owners) {
  entry.pending = true;
  entry.defer(() => {
    entry.pending = false;
    if (entry.released || owners.get(entry.kind) !== entry) return;
    propertyCardCabinetAbsorbEditorDispatch(entry.view, {
      absorb: { path: entry.path, kind: entry.kind, fingerprint: entry.fingerprint, generation: entry.generation, rung: entry.rung },
    });
  });
}

// True when the editor's absorb field currently holds this exact claim.
function propertyCardCabinetAbsorbFieldHolds(view, kind, generation, fingerprint) {
  try {
    const field = propertyCardCabinetAbsorbFieldType;
    if (!field || typeof view?.state?.field !== "function") return false;
    const value = view.state.field(field, false);
    const claims = Array.isArray(value?.claims) ? value.claims : [];
    return claims.some((claim) => claim.kind === kind && claim.generation === generation
      && (fingerprint == null || claim.fingerprint === fingerprint));
  } catch (_) {
    return false;
  }
}

// While Find is open the editor must lift its hidden ranges before Enter
// jumps, but opening the search panel issues no editor transaction, so the
// atomic and decoration facets would stay stale and the jump would land
// outside. Watch for the panel and poke every claimed view once so both
// facets re-evaluate with the panel present.
//
// The watcher stays scoped: it observes each claimed view's editor root
// (subtree, where the in-editor `.cm-panel.cm-search` mounts) plus each
// observed document's body (shallow, where the global
// `.document-search-container` mounts) — never the whole document. The
// callback inspects only the mutation records, coalesces bursts behind one
// animation frame, and disconnects once the last claim releases. Never
// throws.
const PROPERTY_CARD_CABINET_ABSORB_SEARCH_SELECTOR = ".document-search-container, .cm-panel.cm-search";
let propertyCardCabinetAbsorbSearchObserver = null;
let propertyCardCabinetAbsorbSearchObserved = null;
const propertyCardCabinetAbsorbSearchViews = new Set();
const propertyCardCabinetAbsorbSearchOpenByDoc = new Map();
let propertyCardCabinetAbsorbSearchFlushScheduled = false;

function propertyCardCabinetAbsorbNodeIsSearchPanel(node) {
  try {
    if (!node || node.nodeType !== 1) return false;
    if (typeof node.matches === "function") {
      try {
        if (node.matches(PROPERTY_CARD_CABINET_ABSORB_SEARCH_SELECTOR)) return true;
      } catch (_) {
        // Comma selectors are unsupported in this host; fall through to
        // the per-class check below.
      }
    }
    let raw = "";
    try {
      raw = typeof node.getAttribute === "function" ? node.getAttribute("class") : "";
    } catch (_) {
      raw = "";
    }
    const classes = String(raw || "").split(/\s+/).filter(Boolean);
    if (classes.includes("document-search-container")) return true;
    return classes.includes("cm-panel") && classes.includes("cm-search");
  } catch (_) {
    return false;
  }
}

function propertyCardCabinetAbsorbSubtreeHoldsSearchPanel(node) {
  try {
    if (propertyCardCabinetAbsorbNodeIsSearchPanel(node)) return true;
    if (!node || typeof node.querySelectorAll !== "function") return false;
    const found = node.querySelectorAll(".document-search-container, .cm-panel, .cm-search");
    const list = Array.isArray(found) ? found : Array.from(found || []);
    return list.some((candidate) => propertyCardCabinetAbsorbNodeIsSearchPanel(candidate));
  } catch (_) {
    return false;
  }
}

function propertyCardCabinetAbsorbSearchRecordTouchesPanel(record) {
  try {
    if (!record || typeof record !== "object") return false;
    if (propertyCardCabinetAbsorbNodeIsSearchPanel(record.target)) return true;
    for (const key of ["addedNodes", "removedNodes"]) {
      let nodes = null;
      try {
        nodes = record[key];
      } catch (_) {
        nodes = null;
      }
      const items = !nodes ? [] : (Array.isArray(nodes) ? nodes : Array.from(nodes));
      for (const node of items) {
        if (propertyCardCabinetAbsorbSubtreeHoldsSearchPanel(node)) return true;
      }
    }
    return false;
  } catch (_) {
    return false;
  }
}

function propertyCardCabinetAbsorbSearchRecordsTouchPanel(records) {
  try {
    const list = Array.isArray(records) ? records : Array.from(records || []);
    return list.some((record) => propertyCardCabinetAbsorbSearchRecordTouchesPanel(record));
  } catch (_) {
    return false;
  }
}

function propertyCardCabinetAbsorbSearchRoots() {
  const roots = [];
  const seen = new Set();
  const add = (node, options) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    roots.push({ node, options });
  };
  try {
    for (const view of propertyCardCabinetAbsorbSearchViews) {
      try {
        const host = view?.dom || view?.contentDOM;
        if (host) add(host, { childList: true, subtree: true });
        const doc = host?.ownerDocument;
        if (doc?.body) add(doc.body, { childList: true, subtree: false });
      } catch (_) {}
    }
  } catch (_) {}
  return roots;
}

function propertyCardCabinetAbsorbSearchObserverCtor() {
  try {
    for (const view of propertyCardCabinetAbsorbSearchViews) {
      try {
        const host = view?.dom || view?.contentDOM;
        const ctor = host?.ownerDocument?.defaultView?.MutationObserver;
        if (typeof ctor === "function") return ctor;
      } catch (_) {}
    }
  } catch (_) {}
  try {
    if (typeof MutationObserver === "function") return MutationObserver;
  } catch (_) {}
  return null;
}

function propertyCardCabinetAbsorbUnwatchSearchPanel() {
  try {
    if (propertyCardCabinetAbsorbSearchObserver &&
      typeof propertyCardCabinetAbsorbSearchObserver.disconnect === "function") {
      propertyCardCabinetAbsorbSearchObserver.disconnect();
    }
  } catch (_) {}
  propertyCardCabinetAbsorbSearchObserver = null;
  propertyCardCabinetAbsorbSearchObserved = null;
  try {
    propertyCardCabinetAbsorbSearchOpenByDoc.clear();
  } catch (_) {}
  propertyCardCabinetAbsorbSearchFlushScheduled = false;
}

function propertyCardCabinetAbsorbTeardownSearchPanel() {
  try {
    propertyCardCabinetAbsorbSearchViews.clear();
  } catch (_) {}
  propertyCardCabinetAbsorbUnwatchSearchPanel();
}

function propertyCardCabinetAbsorbWatchSearchPanel() {
  try {
    if (!propertyCardCabinetAbsorbSearchViews.size) {
      propertyCardCabinetAbsorbUnwatchSearchPanel();
      return;
    }
    const ObserverCtor = propertyCardCabinetAbsorbSearchObserverCtor();
    if (!ObserverCtor) return;
    const roots = propertyCardCabinetAbsorbSearchRoots();
    if (!roots.length) return;
    propertyCardCabinetAbsorbUnwatchSearchPanel();
    const observer = new ObserverCtor((records) => {
      try {
        if (!propertyCardCabinetAbsorbSearchRecordsTouchPanel(records)) return;
        propertyCardCabinetAbsorbScheduleSearchFlush();
      } catch (_) {}
    });
    for (const { node, options } of roots) {
      try {
        observer.observe(node, options);
      } catch (_) {}
    }
    propertyCardCabinetAbsorbSearchObserver = observer;
    propertyCardCabinetAbsorbSearchObserved = roots;
  } catch (_) {}
}

function propertyCardCabinetAbsorbScheduleSearchFlush() {
  try {
    if (propertyCardCabinetAbsorbSearchFlushScheduled) return;
    propertyCardCabinetAbsorbSearchFlushScheduled = true;
    const run = () => {
      propertyCardCabinetAbsorbSearchFlushScheduled = false;
      propertyCardCabinetAbsorbFlushSearchPanel();
    };
    let raf = null;
    try {
      raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null;
    } catch (_) {
      raf = null;
    }
    if (raf) {
      try {
        raf(run);
        return;
      } catch (_) {}
    }
    propertyCardCabinetAbsorbDefer(run);
  } catch (_) {
    try {
      propertyCardCabinetAbsorbSearchFlushScheduled = false;
    } catch (_) {}
  }
}

function propertyCardCabinetAbsorbFlushSearchPanel() {
  try {
    const byDoc = new Map();
    for (const view of propertyCardCabinetAbsorbSearchViews) {
      try {
        const host = view?.dom || view?.contentDOM;
        const doc = host?.ownerDocument || (typeof document !== "undefined" ? document : null);
        if (!doc) continue;
        if (!byDoc.has(doc)) byDoc.set(doc, []);
        byDoc.get(doc).push(view);
      } catch (_) {}
    }
    for (const [doc, views] of byDoc) {
      let open = false;
      try {
        open = Boolean(doc.querySelector?.(PROPERTY_CARD_CABINET_ABSORB_SEARCH_SELECTOR));
      } catch (_) {
        continue;
      }
      if (open === propertyCardCabinetAbsorbSearchOpenByDoc.get(doc)) continue;
      propertyCardCabinetAbsorbSearchOpenByDoc.set(doc, open);
      for (const view of views) {
        try {
          if (view && typeof view.dispatch === "function" && view.state?.selection) {
            view.dispatch({ selection: view.state.selection });
          }
        } catch (_) {}
      }
    }
  } catch (_) {}
}

// One idempotent release per mount. A card repaint mounts the new stack (and
// re-claims) before the old stack releases its providers, so the shared
// editor claim stays up until its last lease is released.
function propertyCardCabinetAbsorbLease(entry) {
  entry.refs = (entry.refs || 0) + 1;
  let done = false;
  const lease = () => {
    if (done) return;
    done = true;
    entry.refs -= 1;
    if (entry.refs <= 0) entry.release?.();
  };
  lease.generation = entry.generation;
  return lease;
}
