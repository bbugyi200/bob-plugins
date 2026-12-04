// Shared per-document context and incremental decoration driver for the
// daily-context renderer family (phase bob-cli-s9.15.1.2): calendar events,
// Pomodoro theme/home chips, ledger-type marks, mail receipt marks, the Gmail
// open hint, and no-reply pills.
//
// Each provider keeps its own grammar, widgets, and refresh effects. This
// fragment only shares the expensive input scans: one cached source-row table
// per CodeMirror document identity, one namespaced sidecar store per document
// for section/model/link caches, and one update driver that maps retained
// decorations through the transaction ChangeSet and rebuilds dirty visible
// lines. View-specific selections, visible spans, and syntax trees stay on the
// view/update side. Never throws.
const dailyContextDocStates = new WeakMap();
const dailyContextDocStores = new WeakMap();

// Per-document scan slots for providers whose whole-document parse is keyed
// by more than document identity (day path, minute clock). The single-slot
// plugin field stays the fallback mirror for older readers.
function dailyContextScanCached(doc, lines, path, isToday, nowMinutes, fallback) {
  try {
    const store = dailyContextStore(doc);
    const byDoc = store ? store.gcalScan : null;
    if (
      byDoc &&
      byDoc.doc === doc &&
      byDoc.lines === lines &&
      byDoc.isToday === isToday &&
      byDoc.nowMinutes === nowMinutes &&
      byDoc.path === path
    ) {
      return byDoc;
    }
    if (
      !store &&
      fallback &&
      fallback.doc === doc &&
      fallback.isToday === isToday &&
      fallback.nowMinutes === nowMinutes &&
      fallback.path === path
    ) {
      return fallback;
    }
  } catch (error) {
    // A cache miss rescans below.
  }
  return null;
}

function dailyContextScanStore(doc, entry) {
  try {
    const store = dailyContextStore(doc);
    if (store) store.gcalScan = entry;
  } catch (error) {
    // The plugin-wide field remains the fallback.
  }
}

function dailyContextDocState(doc) {
  try {
    if (!doc || (typeof doc !== "object" && typeof doc !== "function")) return null;
    const cached = dailyContextDocStates.get(doc);
    if (cached) return cached;
    const facts = typeof editorDocumentFacts === "function" ? editorDocumentFacts(doc) : null;
    let fallbackLines = null;
    let count = facts && Number.isInteger(facts.lineCount) ? facts.lineCount : null;
    if (!Number.isInteger(count) && Number.isInteger(doc.lines)) count = doc.lines;
    // Lightweight editor/test documents may expose only toString(). The shared
    // facts wrapper can infer their line count from that string without
    // providing line facts, so retain the same source as a fallback for lazy
    // row reads instead of returning empty strings for every requested line.
    // `lineAt` alone is not enough: lightweight views sometimes expose it only
    // to return a line number for cursor logic, without row text or offsets.
    const hasLineAccess = typeof doc.line === "function";
    if ((!Number.isInteger(count) || !hasLineAccess) && typeof doc.toString === "function" && doc.toString !== Object.prototype.toString) {
      try {
        fallbackLines = String(doc.toString()).split("\n");
        if (!Number.isInteger(count)) count = fallbackLines.length;
      } catch (error) {
        return null;
      }
    }
    if (!Number.isInteger(count) || count < 0) {
      // No trustworthy line count; callers fall back to `lineAt` walks.
      return null;
    }
    const lineCache = new Map();
    const startCache = new Map();
    const lineTextAt = (index) => {
      if (lineCache.has(index)) return lineCache.get(index);
      let text = null;
      try {
        const fact = facts && typeof facts.line === "function" ? facts.line(index + 1) : null;
        if (fact && fact.hasText) text = fact.text;
        else if (fallbackLines && index < fallbackLines.length) text = fallbackLines[index];
        else if (typeof doc.line === "function") {
          const line = doc.line(index + 1);
          if (line && typeof line.text === "string") text = line.text;
        }
        if (typeof text !== "string" && typeof doc.toString === "function" && doc.toString !== Object.prototype.toString) {
          if (!fallbackLines) {
            const source = facts && typeof facts.text === "function" ? facts.text() : doc.toString();
            fallbackLines = String(source).split("\n");
          }
          if (index < fallbackLines.length) text = fallbackLines[index];
        }
      } catch (error) {
        text = null;
      }
      const value = typeof text === "string" ? text : "";
      lineCache.set(index, value);
      return value;
    };
    const lineStartAt = (index) => {
      if (startCache.has(index)) return startCache.get(index);
      let start = null;
      try {
        const fact = facts && typeof facts.line === "function" ? facts.line(index + 1) : null;
        if (fact && Number.isFinite(fact.from)) start = fact.from;
        else if (typeof doc.line === "function") {
          const line = doc.line(index + 1);
          if (line && Number.isFinite(line.from)) start = line.from;
        }
      } catch (error) {
        start = null;
      }
      if (!Number.isFinite(start)) {
        start = 0;
        for (let previous = 0; previous < index; previous += 1) {
          start += lineTextAt(previous).length + 1;
        }
      }
      startCache.set(index, start);
      return start;
    };
    const indexFromProperty = (property) => {
      if (typeof property !== "string" || !/^(?:0|[1-9]\d*)$/.test(property)) return -1;
      const index = Number(property);
      return Number.isSafeInteger(index) && index >= 0 && index < count ? index : -1;
    };
    // Array-shaped lazy views preserve the existing provider API (`map`, index
    // reads, and Array.isArray) while asking shared facts for only requested rows.
    const lines = new Proxy(new Array(count).fill(undefined), {
      get(target, property, receiver) {
        const index = indexFromProperty(property);
        return index >= 0 ? lineTextAt(index) : Reflect.get(target, property, receiver);
      },
    });
    const starts = new Proxy(new Array(count).fill(undefined), {
      get(target, property, receiver) {
        const index = indexFromProperty(property);
        return index >= 0 ? lineStartAt(index) : Reflect.get(target, property, receiver);
      },
    });
    let materializedLines = fallbackLines;
    const entry = {
      lines,
      starts,
      get text() {
        if (facts && typeof facts.text === "function") return facts.text();
        if (fallbackLines) return fallbackLines.join("\n");
        try {
          return typeof doc.toString === "function" ? String(doc.toString()) : "";
        } catch (error) {
          return "";
        }
      },
      fullLines() {
        if (materializedLines) return materializedLines;
        let source = "";
        try {
          if (facts && typeof facts.text === "function") source = facts.text();
          else if (typeof doc.toString === "function") source = String(doc.toString());
        } catch (error) {
          source = "";
        }
        materializedLines = String(source).split("\n");
        return materializedLines;
      },
      count,
    };
    dailyContextDocStates.set(doc, entry);
    return entry;
  } catch (error) {
    return null;
  }
}

function dailyContextStore(doc) {
  try {
    if (!doc || (typeof doc !== "object" && typeof doc !== "function")) return null;
    let store = dailyContextDocStores.get(doc);
    if (!store) {
      store = {};
      dailyContextDocStores.set(doc, store);
    }
    return store;
  } catch (error) {
    return null;
  }
}

// Fallback row resolution for minimal docs that only implement `lineAt`
// (harness stubs without `toString`/`line`). Walks the named visible ranges
// in order, deduplicating by line start. Returns null when even that is
// impossible. Row indexes are -1 here; callers must not use them for lookup.
function dailyContextLineAtRows(view, doc, lineNumbers) {
  try {
    if (!doc || typeof doc.lineAt !== "function") return null;
    if (Array.isArray(lineNumbers)) return null;
    const ranges = view && view.visibleRanges;
    if (!Array.isArray(ranges) || ranges.length === 0) return null;
    const length = typeof doc.length === "number" ? doc.length : Number.MAX_SAFE_INTEGER;
    const rows = [];
    const seen = new Set();
    for (const range of ranges) {
      try {
        if (!range || typeof range.from !== "number") continue;
        let pos = Math.max(0, range.from);
        const end = Math.min(typeof range.to === "number" ? range.to : length, length);
        let guard = 0;
        while (pos <= end && guard < 10000) {
          guard += 1;
          let line = null;
          try {
            line = doc.lineAt(pos);
          } catch (error) {
            break;
          }
          if (!line || typeof line.text !== "string" || typeof line.from !== "number") break;
          if (!seen.has(line.from)) {
            seen.add(line.from);
            rows.push({
              index: -1,
              text: line.text,
              from: line.from,
              number: typeof line.number === "number" ? line.number : -1,
            });
          }
          if (typeof line.to !== "number" || line.to >= end) break;
          if (line.to < pos) break;
          pos = line.to + 1;
        }
      } catch (error) {
        continue;
      }
    }
    return rows;
  } catch (error) {
    return null;
  }
}

// Visible source rows for a build. `lineNumbers` (1-based, from an incremental
// update) wins. Without it, a view that names usable visible ranges resolves
// to those whole lines; a view without ranges (direct model calls and reading
// fallbacks) means every row. Returns null for "every row", an array otherwise.
function dailyContextVisibleRows(view, doc, lineNumbers) {
  try {
    const docState = dailyContextDocState(doc);
    if (!docState) return dailyContextLineAtRows(view, doc, lineNumbers);
    const toRow = (number) => {
      if (!Number.isInteger(number) || number < 1 || number > docState.count) return null;
      return { index: number - 1, text: docState.lines[number - 1], from: docState.starts[number - 1] };
    };
    if (Array.isArray(lineNumbers)) {
      const rows = [];
      for (const number of lineNumbers) {
        const row = toRow(number);
        if (row) rows.push(row);
      }
      return rows;
    }
    const ranges = view && view.visibleRanges;
    if (!Array.isArray(ranges) || ranges.length === 0) return null;
    if (!doc || typeof doc.lineAt !== "function") return null;
    const spans = typeof editorVisibleLineSpans === "function"
      ? editorVisibleLineSpans(doc, ranges)
      : [];
    const numbers = typeof editorSpanLineNumbers === "function"
      ? editorSpanLineNumbers(spans)
      : [];
    if (numbers.length === 0) return [];
    const rows = [];
    for (const number of numbers) {
      const row = toRow(number);
      if (row) rows.push(row);
    }
    return rows;
  } catch (error) {
    return null;
  }
}

function dailyContextWantedIndexes(view, doc, options) {
  try {
    const lineNumbers = options && Array.isArray(options.lineNumbers) ? options.lineNumbers : null;
    if (lineNumbers) {
      const wanted = new Set();
      const docState = dailyContextDocState(doc);
      const count = docState ? docState.count : 0;
      for (const number of lineNumbers) {
        if (Number.isInteger(number) && number >= 1 && number <= count) wanted.add(number - 1);
      }
      return wanted;
    }
    const rows = dailyContextVisibleRows(view, doc, null);
    if (rows === null) return null;
    return new Set(rows.map((row) => row.index));
  } catch (error) {
    return null;
  }
}

function dailyContextCursorLineNumber(view, doc) {
  try {
    const head = view && view.state && view.state.selection && view.state.selection.main
      ? view.state.selection.main.head
      : null;
    if (!Number.isFinite(head)) return -1;
    if (doc && typeof doc.lineAt === "function") {
      const line = doc.lineAt(head);
      if (line && Number.isInteger(line.number)) return line.number;
    }
    const docState = dailyContextDocState(doc);
    if (!docState) return -1;
    let lineNumber = 1;
    for (let index = 0; index < docState.count; index += 1) {
      if (docState.starts[index] <= head) lineNumber = index + 1;
      else break;
    }
    return lineNumber;
  } catch (error) {
    return -1;
  }
}

function dailyContextEmit(decorations, additions, from, to, decoration) {
  try {
    if (decorations && typeof decorations.add === "function") decorations.add(from, to, decoration);
    if (additions && decoration && typeof decoration.range === "function") {
      try {
        const range = decoration.range(from, to);
        if (range) additions.push(range);
      } catch (error) {
        // The full builder still carries this decoration.
      }
    }
  } catch (error) {
    // One bad decoration never breaks the build.
  }
}

// Provider refresh effects plus Live Preview and source-path transitions force
// a full visible rebuild. Document, viewport, and selection changes are
// handled incrementally by the driver below.
function dailyContextNeedsFullRender(update, spec) {
  try {
    if (update && typeof update === "object" && spec && typeof spec.refreshEffect === "function") {
      let refresh = null;
      try {
        refresh = spec.refreshEffect();
      } catch (error) {
        refresh = null;
      }
      if (refresh) {
        const transactions = update.transactions || [];
        for (const transaction of transactions) {
          const effects = transaction && transaction.effects;
          const list = Array.isArray(effects) ? effects : effects ? [effects] : [];
          for (const effect of list) {
            if (!effect) continue;
            try {
              if (effect === refresh) return true;
              if (typeof effect.is === "function" && effect.is(refresh)) return true;
            } catch (error) {
              continue;
            }
          }
        }
      }
    }
    if (spec && typeof spec.extraFullRender === "function") {
      try {
        if (spec.extraFullRender(update)) return true;
      } catch (error) {
        // Fall through to the field comparisons.
      }
    }
    try {
      if (typeof editorLivePreviewField !== "undefined" && editorLivePreviewField &&
          update && update.startState && update.state) {
        let before = null;
        let after = null;
        try {
          before = update.startState.field(editorLivePreviewField);
        } catch (error) {
          before = null;
        }
        try {
          after = update.state.field(editorLivePreviewField);
        } catch (error) {
          after = null;
        }
        if (before !== after) return true;
      }
    } catch (error) {
      // A missing field never forces a rebuild.
    }
    try {
      if (typeof editorInfoField !== "undefined" && editorInfoField &&
          update && update.startState && update.state) {
        let beforePath = null;
        let afterPath = null;
        try {
          const before = update.startState.field(editorInfoField);
          beforePath = before && before.file ? before.file.path : null;
        } catch (error) {
          beforePath = null;
        }
        try {
          const after = update.state.field(editorInfoField);
          afterPath = after && after.file ? after.file.path : null;
        } catch (error) {
          afterPath = null;
        }
        if (beforePath !== afterPath) return true;
      }
    } catch (error) {
      // A missing editor-info field never forces a rebuild.
    }
    return false;
  } catch (error) {
    return false;
  }
}

// Incremental driver shared by the daily-context providers. Maps retained
// decorations through the transaction ChangeSet, then rebuilds only dirty
// visible lines: every visible line on document edits (offscreen owners,
// section boundaries, and same-note targets can change visible output),
// added/removed lines on viewport movement, and selection-dirty lines for
// selection-sensitive marks. Selection-independent marks keep their set on
// pure cursor movement. Falls back to a full build when span mapping is
// unavailable. Never throws.
function updateDailyContextDecorations(plugin, previous, update, instance, spec) {
  try {
    const view = update && update.view;
    const doc = view && view.state && view.state.doc;
    if (!view || !doc || !spec || typeof spec.build !== "function") return previous;
    const target = instance || {};
    const spansNow = typeof editorVisibleLineSpans === "function"
      ? editorVisibleLineSpans(doc, view.visibleRanges)
      : [];
    const setNow = new Set(
      typeof editorSpanLineNumbers === "function" ? editorSpanLineNumbers(spansNow) : [],
    );
    const noViewportInfo = !view || !Array.isArray(view.visibleRanges) || view.visibleRanges.length === 0;
    const changes = update.docChanged ? update.changes : null;
    let spansBefore = Array.isArray(target.visibleSpans) ? target.visibleSpans : [];
    if (update.docChanged && typeof editorMapLineSpans === "function") {
      spansBefore = editorMapLineSpans(spansBefore, changes, doc);
    }
    const setBefore = new Set(
      typeof editorSpanLineNumbers === "function" ? editorSpanLineNumbers(spansBefore) : [],
    );
    const dirty = new Set();
    const markFullVisible = () => {
      for (const number of setBefore) dirty.add(number);
      for (const number of setNow) dirty.add(number);
      if (noViewportInfo) {
        const docState = dailyContextDocState(doc);
        const count = docState ? docState.count : 0;
        for (let number = 1; number <= count; number += 1) dirty.add(number);
      }
    };
    // Cursor-owned marks render one line wherever it sits, even outside the
    // viewport. Name the old and new cursor rows so an offscreen cursor edit
    // still replaces its stale widget instead of leaking a duplicate.
    const markCursorLines = (mapChanges) => {
      try {
        if (!spec.cursorLineOnly) return;
        const states = mapChanges
          ? [update.startState, update.state]
          : [update.state, update.state];
        for (const stateItem of states) {
          try {
            const selection = stateItem && stateItem.selection;
            const main = selection && selection.main;
            const head = main ? main.head : null;
            if (!Number.isFinite(head)) continue;
            let pos = head;
            if (mapChanges && typeof mapChanges.mapPos === "function") {
              try {
                pos = mapChanges.mapPos(head, -1);
              } catch (error) {
                pos = head;
              }
            }
            const line = typeof editorLineAt === "function" ? editorLineAt(doc, pos) : null;
            if (line && Number.isInteger(line.number)) dirty.add(line.number);
          } catch (error) {
            continue;
          }
        }
      } catch (error) {
        // Cursor lines are best-effort; visible lines are already dirty.
      }
    };
    let keepPrevious = false;
    if (dailyContextNeedsFullRender(update, spec) || update.docChanged) {
      markFullVisible();
      markCursorLines(changes);
    } else {
      if (update.viewportChanged && spec.viewportSensitive !== false) {
        for (const number of setBefore) {
          if (!setNow.has(number)) dirty.add(number);
        }
        for (const number of setNow) {
          if (!setBefore.has(number)) dirty.add(number);
        }
        if (spec.usesSyntax && typeof editorSyntaxTree === "function") {
          const nextTree = editorSyntaxTree(view, update);
          if (nextTree !== target.syntaxTree) {
            for (const number of setNow) dirty.add(number);
          }
          target.syntaxTree = nextTree;
        }
      }
      if (update.selectionSet && spec.selectionSensitive) {
        if (typeof editorSelectionDirtyLineNumbers === "function") {
          for (const number of editorSelectionDirtyLineNumbers(update)) dirty.add(number);
        }
        if (spec.cursorLineOnly) {
          const cursor = dailyContextCursorLineNumber(view, doc);
          if (cursor > 0) dirty.add(cursor);
        }
      }
      if (dirty.size === 0) keepPrevious = true;
    }
    target.visibleSpans = spansNow;
    if (keepPrevious) return previous;
    const dirtyLines = Array.from(dirty).sort((a, b) => a - b);
    const cursorLine = spec.cursorLineOnly ? dailyContextCursorLineNumber(view, doc) : -1;
    const recompute = dirtyLines.filter((number) => {
      if (setNow.has(number)) return true;
      if (noViewportInfo) return true;
      return spec.cursorLineOnly && number === cursorLine;
    });
    if (recompute.length === 0) {
      if (dirtyLines.length === 0) return previous;
      const removals = typeof editorLineSpansForNumbers === "function"
        ? editorLineSpansForNumbers(doc, dirtyLines)
        : [];
      if (removals.length > 0 && typeof mapAndReplaceEditorDecorations === "function") {
        return mapAndReplaceEditorDecorations(previous, changes, removals, []);
      }
      return previous;
    }
    const additions = [];
    spec.build(view, { updateToken: update, lineNumbers: recompute, additions });
    const replacementSpans = typeof editorLineSpansForNumbers === "function"
      ? editorLineSpansForNumbers(doc, dirtyLines)
      : [];
    if (replacementSpans.length === 0) {
      // Without mappable spans the filtered update cannot apply additions,
      // so a full visible build carries them instead.
      if (additions.length > 0 || update.docChanged) return spec.build(view);
      return previous;
    }
    if (typeof mapAndReplaceEditorDecorations === "function") {
      return mapAndReplaceEditorDecorations(previous, changes, replacementSpans, additions);
    }
    return spec.build(view);
  } catch (error) {
    return previous;
  }
}
