// Incremental decoration mapping shared by structural editor providers.
const editorDocumentIndexes = new WeakMap();

function editorDocumentIndex(doc, key, builder) {
  try {
    const facts = editorDocumentFacts(doc);
    if (!facts) {
      return typeof builder === "function" ? builder(null) : null;
    }
    let indexes = editorDocumentIndexes.get(doc);
    if (!indexes) {
      indexes = new Map();
      editorDocumentIndexes.set(doc, indexes);
    }
    const cacheKey = String(key || "");
    if (indexes.has(cacheKey)) return indexes.get(cacheKey);
    const value = typeof builder === "function" ? builder(facts) : null;
    indexes.set(cacheKey, value);
    return value;
  } catch (error) {
    return typeof builder === "function" ? builder(null) : null;
  }
}

function editorVisibleLinesFallback(doc, ranges, lineNumbers) {
  try {
    if (!doc || typeof doc.lineAt !== "function") return [];
    const wanted = Array.isArray(lineNumbers) ? new Set(lineNumbers) : null;
    const lines = [];
    const seen = new Set();
    const docLength = Number.isFinite(doc.length) ? doc.length : 0;
    for (const range of Array.isArray(ranges) ? ranges : []) {
      try {
        if (!range || typeof range.from !== "number") continue;
        let pos = Math.max(0, range.from);
        const end = Math.min(typeof range.to === "number" ? range.to : docLength, docLength);
        let guard = 0;
        while (pos <= end && guard < 10000) {
          guard += 1;
          const line = doc.lineAt(pos);
          if (!line || typeof line.text !== "string") break;
          const number = Number.isFinite(line.number) ? line.number : null;
          if (number && !seen.has(number) && (!wanted || wanted.has(number))) {
            seen.add(number);
            lines.push(Object.freeze({
              number,
              from: line.from,
              to: line.to,
              text: line.text,
            }));
          }
          if (line.to >= end || line.to < pos) break;
          pos = line.to + 1;
        }
      } catch (error) {
        continue;
      }
    }
    return lines;
  } catch (error) {
    return [];
  }
}

function editorLinesForDecorations(view, updateToken, lineNumbers) {
  try {
    const facts = editorVisibleLineFacts(view, updateToken, lineNumbers);
    const fromFacts = facts && Array.isArray(facts.lines) ? facts.lines : null;
    if (fromFacts && fromFacts.length) return fromFacts;
    const doc = view && view.state && view.state.doc;
    const fallback = editorVisibleLinesFallback(doc, view && view.visibleRanges, lineNumbers);
    if (fallback.length) return fallback;
    return fromFacts || [];
  } catch (error) {
    return [];
  }
}

function editorUpdateNeedsFullRender(update, refreshEffect) {
  try {
    if (!update || typeof update !== "object") return false;
    for (const transaction of update.transactions || []) {
      const effects = transaction && transaction.effects;
      for (const effect of Array.isArray(effects) ? effects : effects ? [effects] : []) {
        if (effect === refreshEffect || (refreshEffect && typeof effect?.is === "function" && effect.is(refreshEffect))) {
          return true;
        }
      }
    }
    for (const field of [editorLivePreviewField, editorInfoField]) {
      if (!field || !update.startState || !update.state) continue;
      let before = null;
      let after = null;
      try { before = update.startState.field(field); } catch (error) { before = null; }
      try { after = update.state.field(field); } catch (error) { after = null; }
      if (field === editorLivePreviewField) {
        if (before !== after) return true;
      } else {
        const beforePath = before && before.file ? before.file.path : null;
        const afterPath = after && after.file ? after.file.path : null;
        if (beforePath !== afterPath) return true;
      }
    }
    return false;
  } catch (error) {
    return false;
  }
}

function editorUpdateTouchesFence(update) {
  try {
    const changes = update && update.changes;
    if (!changes || typeof changes.iterChangedRanges !== "function") return false;
    const oldDoc = update.startState && update.startState.doc;
    const newDoc = update.state && update.state.doc;
    let touchesFence = false;
    const isFence = (doc, from, to) => {
      if (!doc) return false;
      const first = editorLineAt(doc, from);
      const last = editorLineAt(doc, to);
      if (!first || !last) return false;
      for (let number = first.number; number <= last.number; number += 1) {
        const line = typeof doc.line === "function" ? doc.line(number) : editorLineAt(doc, first.from);
        if (line && /^\s{0,3}(?:`{3,}|~{3,})/.test(line.text || "")) return true;
      }
      return false;
    };
    changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (isFence(oldDoc, fromA, toA) || isFence(newDoc, fromB, toB)) touchesFence = true;
    });
    return touchesFence;
  } catch (error) {
    return false;
  }
}

function updateIncrementalEditorDecorations(plugin, previous, update, instance, spec) {
  try {
    const view = update && update.view;
    const doc = view && view.state && view.state.doc;
    const build = spec && typeof spec.build === "function" ? spec.build : null;
    if (!view || !doc || !instance || !build) {
      return build && plugin ? build.call(plugin, view) : previous;
    }
    const currentSpans = editorVisibleLineSpans(doc, view.visibleRanges);
    const currentSet = new Set(editorSpanLineNumbers(currentSpans));
    const changes = update.docChanged ? update.changes : null;
    const oldSpans = update.docChanged
      ? editorMapLineSpans(instance.visibleSpans, changes, doc)
      : (instance.visibleSpans || []);
    const oldSet = new Set(editorSpanLineNumbers(oldSpans));
    const dirty = new Set();
    const selectionSensitive = !spec || spec.selectionSensitive !== false;
    const rebuildVisibleOnDocChange = Boolean(spec && spec.rebuildVisibleOnDocChange);
    const fenceSensitive = Boolean(spec && spec.fenceSensitive);
    const refreshEffect = typeof spec.refreshEffect === "function" ? spec.refreshEffect() : spec && spec.refreshEffect;
    const extraFull = spec && typeof spec.needsFullRender === "function" && spec.needsFullRender(update);

    if (extraFull || editorUpdateNeedsFullRender(update, refreshEffect)) {
      for (const number of [...oldSet, ...currentSet]) dirty.add(number);
    } else if (update.docChanged) {
      if (rebuildVisibleOnDocChange) {
        for (const number of [...oldSet, ...currentSet]) dirty.add(number);
      } else {
        for (const number of editorChangedLineNumbers(update, true)) dirty.add(number);
        if (selectionSensitive) {
          for (const number of editorSelectionDirtyLineNumbers(update)) dirty.add(number);
        }
        for (const number of oldSet) if (!currentSet.has(number)) dirty.add(number);
        for (const number of currentSet) if (!oldSet.has(number)) dirty.add(number);
        if (fenceSensitive && editorUpdateTouchesFence(update)) {
          for (const number of [...oldSet, ...currentSet]) dirty.add(number);
        }
      }
    } else if (update.viewportChanged) {
      for (const number of oldSet) if (!currentSet.has(number)) dirty.add(number);
      for (const number of currentSet) if (!oldSet.has(number)) dirty.add(number);
      const nextTree = editorSyntaxTree(view, update);
      if (nextTree !== instance.syntaxTree) {
        for (const number of currentSet) dirty.add(number);
      }
      instance.syntaxTree = nextTree;
    } else if (update.selectionSet && selectionSensitive) {
      for (const number of editorSelectionDirtyLineNumbers(update)) dirty.add(number);
    }

    if (dirty.size === 0) {
      instance.visibleSpans = currentSpans;
      return previous;
    }
    const dirtyLines = Array.from(dirty).sort((a, b) => a - b);
    const replacementSpans = editorLineSpansForNumbers(doc, dirtyLines);
    const recomputeLines = dirtyLines.filter((number) => currentSet.has(number));
    const additions = [];
    build.call(plugin, view, {
      updateToken: update,
      lineNumbers: recomputeLines,
      additions,
    });
    const next = mapAndReplaceEditorDecorations(previous, changes, replacementSpans, additions);
    instance.visibleSpans = currentSpans;
    if (!update.docChanged && update.viewportChanged) instance.syntaxTree = editorSyntaxTree(view, update);
    return next;
  } catch (error) {
    return previous;
  }
}
