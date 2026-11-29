// Inline ⌘↵ Highlights cue: a muted end-of-line capsule in the same family
// as ⌘↵ Gmail and ⌘↵ Run. Pure model plus a CM6 StateField so the cue and
// its Gmail-arbitration claim never linger on a line the cursor left.
const HIGHLIGHTS_OPEN_CUE_CLASS = "bob-highlights-open-hint";
const HIGHLIGHTS_OPEN_CUE_SIDE = 1;
const HIGHLIGHTS_OPEN_CUE_FADE_MS = 120;
const HIGHLIGHTS_OPEN_CUE_SCOPE = "every_open";

function freezeHighlightsOpenCueModel(model) {
  return Object.freeze({
    visible: model.visible === true,
    claim: model.claim === true,
    text: model.text || "",
    ariaLabel: model.ariaLabel || "",
  });
}

const HIGHLIGHTS_OPEN_CUE_HIDDEN = freezeHighlightsOpenCueModel({
  visible: false,
  claim: false,
  text: "",
  ariaLabel: "",
});

function formatHighlightsSpokenHotkey(hotkey) {
  try {
    const parsed = firstHighlightsHotkey(hotkey);
    if (!parsed) return "";
    const names = {
      Mod: "Cmd",
      Meta: "Cmd",
      Ctrl: "Ctrl",
      Control: "Ctrl",
      Alt: "Option",
      Shift: "Shift",
    };
    const words = [];
    for (const name of ["Mod", "Meta", "Ctrl", "Control", "Alt", "Shift"]) {
      if (!parsed.modifiers.includes(name)) continue;
      const word = names[name];
      if (word && !words.includes(word)) words.push(word);
    }
    const key = parsed.key === "Return" ? "Enter" : parsed.key;
    if (key) words.push(key);
    return words.join("+");
  } catch (_error) {
    return "";
  }
}

function highlightsOpenCueTitle(target) {
  try {
    const title = target && target.title && String(target.title).trim();
    return title || "Untitled";
  } catch (_error) {
    return "Untitled";
  }
}

function highlightsOpenCueKindOpenable(kind, scope) {
  if (kind === "reading") return true;
  if (scope === "reading_only") return false;
  return kind === "page";
}

function highlightsOpenCueModel(target, options = {}) {
  try {
    const keycap = options.keycap ? String(options.keycap) : "";
    const spoken = options.spoken ? String(options.spoken) : "";
    const scope =
      options.scope === "reading_only" ? "reading_only" : "every_open";
    if (!target || target.kind === "none") {
      return HIGHLIGHTS_OPEN_CUE_HIDDEN;
    }
    const claim = true;
    const kind = target.kind;
    const openable = highlightsOpenCueKindOpenable(kind, scope);
    if (!openable || !keycap) {
      return freezeHighlightsOpenCueModel({
        visible: false,
        claim,
        text: "",
        ariaLabel: "",
      });
    }
    const title = highlightsOpenCueTitle(target);
    const page =
      typeof normalizeHighlightsPageOption === "function"
        ? normalizeHighlightsPageOption(target.page)
        : null;
    let text = `${keycap} Highlights`;
    if (kind === "page" && page !== null) {
      text = `${keycap} Highlights \u00b7 p. ${page}`;
    }
    let ariaLabel;
    if (kind === "reading") {
      ariaLabel = `${spoken} opens \u201c${title}\u201d in Highlights \u2014 resumes where you left off`;
    } else if (page !== null) {
      ariaLabel = `${spoken} opens \u201c${title}\u201d at page ${page} in Highlights`;
    } else {
      ariaLabel = `${spoken} opens \u201c${title}\u201d in Highlights`;
    }
    return freezeHighlightsOpenCueModel({
      visible: true,
      claim,
      text,
      ariaLabel,
    });
  } catch (_error) {
    return HIGHLIGHTS_OPEN_CUE_HIDDEN;
  }
}

function highlightsOpenCueModelsEqual(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.visible === right.visible &&
    left.claim === right.claim &&
    left.text === right.text &&
    left.ariaLabel === right.ariaLabel
  );
}

function highlightsOpenCueValuesEqual(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.anchor === right.anchor &&
    left.to === right.to &&
    left.claim === right.claim &&
    highlightsOpenCueModelsEqual(left.cue, right.cue)
  );
}

function freezeHighlightsOpenCueValue(value) {
  if (!value) return null;
  try {
    return Object.freeze({
      anchor: value.anchor,
      to: value.to,
      claim: value.claim === true,
      cue: value.cue || null,
    });
  } catch (_error) {
    return null;
  }
}

function buildHighlightsOpenCueElement(doc, model) {
  try {
    if (!doc || typeof doc.createElement !== "function" || !model || !model.text) {
      return null;
    }
    const host = doc.createElement("span");
    host.setAttribute("class", HIGHLIGHTS_OPEN_CUE_CLASS);
    host.setAttribute("role", "img");
    host.setAttribute("aria-label", model.ariaLabel || model.text);
    host.setAttribute("data-tooltip-position", "top");
    host.textContent = String(model.text);
    return host;
  } catch (_error) {
    return null;
  }
}

let HighlightsOpenCueWidget = null;
if (typeof WidgetType === "function") {
  HighlightsOpenCueWidget = class extends WidgetType {
    constructor(model) {
      super();
      this.model = model || HIGHLIGHTS_OPEN_CUE_HIDDEN;
    }

    eq(other) {
      return Boolean(
        other &&
          other instanceof HighlightsOpenCueWidget &&
          highlightsOpenCueModelsEqual(other.model, this.model),
      );
    }

    toDOM() {
      const doc = typeof document !== "undefined" ? document : null;
      const dom = buildHighlightsOpenCueElement(doc, this.model);
      if (dom) return dom;
      try {
        return doc && typeof doc.createElement === "function"
          ? doc.createElement("span")
          : null;
      } catch (_error) {
        return null;
      }
    }

    ignoreEvent() {
      return true;
    }
  };
}

function highlightsOpenCueDecorationSet(value) {
  try {
    if (
      !value ||
      !value.cue ||
      value.cue.visible !== true ||
      !HighlightsOpenCueWidget ||
      !Decoration ||
      typeof Decoration.widget !== "function" ||
      typeof Decoration.set !== "function" ||
      !Number.isInteger(value.to)
    ) {
      return Decoration && Decoration.none ? Decoration.none : null;
    }
    const widget = Decoration.widget({
      widget: new HighlightsOpenCueWidget(value.cue),
      side: HIGHLIGHTS_OPEN_CUE_SIDE,
    });
    if (!widget || typeof widget.range !== "function") {
      return Decoration.none;
    }
    return Decoration.set([widget.range(value.to)]);
  } catch (_error) {
    try {
      return Decoration && Decoration.none ? Decoration.none : null;
    } catch (_inner) {
      return null;
    }
  }
}

function highlightsOpenCueLineAt(doc, pos) {
  try {
    if (!doc || typeof doc.lineAt !== "function" || !Number.isInteger(pos)) {
      return null;
    }
    if (typeof doc.length === "number" && (pos < 0 || pos > doc.length)) {
      return null;
    }
    const line = doc.lineAt(pos);
    if (
      !line ||
      typeof line.from !== "number" ||
      typeof line.to !== "number"
    ) {
      return null;
    }
    return line;
  } catch (_error) {
    return null;
  }
}

function highlightsOpenCueAfterTransaction(value, transaction) {
  if (!value) return null;
  let anchor = value.anchor;
  try {
    if (
      transaction &&
      transaction.docChanged &&
      transaction.changes &&
      typeof transaction.changes.mapPos === "function"
    ) {
      anchor = transaction.changes.mapPos(anchor, 1);
    }
  } catch (_error) {
    return null;
  }
  const doc = transaction && transaction.state && transaction.state.doc;
  const line = highlightsOpenCueLineAt(doc, anchor);
  if (!line) return null;
  let head = null;
  try {
    head =
      transaction.state &&
      transaction.state.selection &&
      transaction.state.selection.main &&
      transaction.state.selection.main.head;
  } catch (_error) {
    head = null;
  }
  if (Number.isInteger(head)) {
    const headLine = highlightsOpenCueLineAt(doc, head);
    if (!headLine) return null;
    if (
      typeof headLine.number === "number" &&
      typeof line.number === "number"
    ) {
      if (headLine.number !== line.number) return null;
    } else if (head < line.from || head > line.to) {
      return null;
    }
  }
  return freezeHighlightsOpenCueValue({
    anchor: line.from,
    to: line.to,
    claim: value.claim === true,
    cue: value.cue || null,
  });
}

const bobHighlightsOpenCueEffect =
  StateEffect && typeof StateEffect.define === "function"
    ? StateEffect.define()
    : null;

const bobHighlightsOpenCueField =
  StateField &&
  typeof StateField.define === "function" &&
  EditorView &&
  EditorView.decorations &&
  typeof EditorView.decorations.from === "function" &&
  bobHighlightsOpenCueEffect
    ? StateField.define({
        create: () => null,
        update: (value, transaction) => {
          let next = value;
          try {
            for (const effect of (transaction && transaction.effects) || []) {
              if (
                !effect ||
                typeof effect.is !== "function" ||
                !effect.is(bobHighlightsOpenCueEffect)
              ) {
                continue;
              }
              if (!effect.value || effect.value.clear) {
                next = null;
                continue;
              }
              next = freezeHighlightsOpenCueValue({
                anchor: effect.value.anchor,
                to: effect.value.to,
                claim: effect.value.claim === true,
                cue: effect.value.cue || null,
              });
            }
          } catch (_error) {
            next = null;
          }
          try {
            next = highlightsOpenCueAfterTransaction(next, transaction);
          } catch (_error) {
            next = null;
          }
          return next;
        },
        provide: (field) => {
          try {
            const decorations = EditorView.decorations.from(field, (held) =>
              highlightsOpenCueDecorationSet(held),
            );
            if (Prec && typeof Prec.highest === "function") {
              return Prec.highest(decorations);
            }
            return decorations;
          } catch (_error) {
            return [];
          }
        },
      })
    : null;

function createHighlightsOpenCueExtension() {
  try {
    if (!bobHighlightsOpenCueField) return null;
    if (Prec && typeof Prec.highest === "function") {
      return Prec.highest(bobHighlightsOpenCueField);
    }
    return bobHighlightsOpenCueField;
  } catch (_error) {
    return null;
  }
}

function highlightsCueClaimsCursor(state) {
  try {
    if (!state || !bobHighlightsOpenCueField) return false;
    const held =
      typeof state.field === "function"
        ? state.field(bobHighlightsOpenCueField, false)
        : null;
    if (!held || held.claim !== true) return false;
    let head = null;
    try {
      head = state.selection && state.selection.main && state.selection.main.head;
    } catch (_error) {
      head = null;
    }
    if (!Number.isInteger(head)) return false;
    const line = highlightsOpenCueLineAt(state.doc, held.anchor);
    const headLine = highlightsOpenCueLineAt(state.doc, head);
    if (!line || !headLine) return false;
    if (
      typeof line.number === "number" &&
      typeof headLine.number === "number"
    ) {
      return line.number === headLine.number;
    }
    return head >= line.from && head <= line.to;
  } catch (_error) {
    return false;
  }
}

function highlightsOpenCueCursorLine(editorView) {
  try {
    if (!editorView || !editorView.state) return null;
    const head =
      editorView.state.selection &&
      editorView.state.selection.main &&
      editorView.state.selection.main.head;
    return highlightsOpenCueLineAt(editorView.state.doc, head);
  } catch (_error) {
    return null;
  }
}

const createDependencyNavApiBeforeHighlightsCue = createDependencyNavApi;
createDependencyNavApi = function createDependencyNavApiWithHighlightsCue(plugin) {
  const api = createDependencyNavApiBeforeHighlightsCue(plugin);
  return Object.freeze({
    ...api,
    highlightsCue: Object.freeze({
      version: 1,
      field: bobHighlightsOpenCueField,
      claimsCursor(state) {
        try {
          return highlightsCueClaimsCursor(state) === true;
        } catch (_error) {
          return false;
        }
      },
    }),
  });
};

class BobNavigationHotkeysHighlightsOpenCueMixin {
  _dispatchHighlightsOpenCue(editorView, value) {
    if (
      !editorView ||
      !bobHighlightsOpenCueEffect ||
      typeof editorView.dispatch !== "function"
    ) {
      return;
    }
    try {
      editorView.dispatch({
        effects: bobHighlightsOpenCueEffect.of(
          value ? value : { clear: true },
        ),
      });
    } catch (_error) {
      // The cue is cosmetic.
    }
  }

  clearHighlightsOpenCue() {
    try {
      if (this._highlightsCueView) {
        this._dispatchHighlightsOpenCue(this._highlightsCueView, null);
      }
    } catch (_error) {
      // Best-effort.
    }
    this._highlightsCueView = null;
  }

  _paintHighlightsOpenCue(context, target) {
    try {
      const editorView = getEditorViewFromEditor(context && context.editor);
      if (this._highlightsCueView && this._highlightsCueView !== editorView) {
        this._dispatchHighlightsOpenCue(this._highlightsCueView, null);
      }
      this._highlightsCueView = editorView || null;
      if (!editorView) return;
      const enabled = this.highlightsHintsEnabled !== false;
      const onMac = typeof highlightsIsMacOS === "function" && highlightsIsMacOS();
      if (!enabled || !onMac || !context || !context.editor) {
        this._dispatchHighlightsOpenCue(editorView, null);
        return;
      }
      const hotkey =
        typeof getHighlightsCommandHotkey === "function"
          ? getHighlightsCommandHotkey(this.app)
          : null;
      const keycap =
        typeof formatHighlightsHotkey === "function"
          ? formatHighlightsHotkey(hotkey)
          : "";
      const spoken = formatHighlightsSpokenHotkey(hotkey);
      const model = highlightsOpenCueModel(target, {
        keycap,
        spoken,
        scope: HIGHLIGHTS_OPEN_CUE_SCOPE,
      });
      const line = highlightsOpenCueCursorLine(editorView);
      const next =
        line && model.claim
          ? freezeHighlightsOpenCueValue({
              anchor: line.from,
              to: line.to,
              claim: true,
              cue: model.visible ? model : null,
            })
          : null;
      let current = null;
      try {
        current =
          editorView.state && typeof editorView.state.field === "function"
            ? editorView.state.field(bobHighlightsOpenCueField, false)
            : null;
      } catch (_error) {
        current = null;
      }
      if (highlightsOpenCueValuesEqual(current, next)) return;
      this._dispatchHighlightsOpenCue(editorView, next);
    } catch (_error) {
      // The inline cue never throws.
    }
  }
}
