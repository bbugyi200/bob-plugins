// Incremental update policy for the priority-mark provider. Kept outside the
// mixin fragment so its hand-edited source remains below the fragment limit.
function priorityMarkUpdateNeedsFullRender(update) {
  try {
    if (!update || typeof update !== "object") return false;
    const refresh = ensurePriorityMarksRefresh();
    for (const transaction of update.transactions || []) {
      const effects = transaction && transaction.effects;
      for (const effect of Array.isArray(effects) ? effects : effects ? [effects] : []) {
        if (effect === refresh || (refresh && typeof effect?.is === "function" && effect.is(refresh))) return true;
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

function priorityMarkChangeTouchesFence(update) {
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

function updatePriorityMarkDecorations(plugin, previous, update, instance) {
  try {
    const view = update && update.view;
    const doc = view && view.state && view.state.doc;
    if (!view || !doc || !instance) return plugin.buildPriorityMarkDecorations(view);

    const currentSpans = editorVisibleLineSpans(doc, view.visibleRanges);
    const currentLines = editorSpanLineNumbers(currentSpans);
    const currentSet = new Set(currentLines);
    const changes = update.docChanged ? update.changes : null;
    const oldSpans = update.docChanged
      ? editorMapLineSpans(instance.visibleSpans, changes, doc)
      : (instance.visibleSpans || []);
    const oldSet = new Set(editorSpanLineNumbers(oldSpans));
    const dirty = new Set();

    if (priorityMarkUpdateNeedsFullRender(update)) {
      for (const number of [...oldSet, ...currentSet]) dirty.add(number);
    } else if (update.docChanged) {
      for (const number of editorChangedLineNumbers(update, true)) dirty.add(number);
      for (const number of editorSelectionDirtyLineNumbers(update)) dirty.add(number);
      for (const number of oldSet) if (!currentSet.has(number)) dirty.add(number);
      for (const number of currentSet) if (!oldSet.has(number)) dirty.add(number);
      if (priorityMarkChangeTouchesFence(update)) {
        for (const number of [...oldSet, ...currentSet]) dirty.add(number);
      }
    } else if (update.viewportChanged) {
      for (const number of oldSet) if (!currentSet.has(number)) dirty.add(number);
      for (const number of currentSet) if (!oldSet.has(number)) dirty.add(number);
      const nextTree = editorSyntaxTree(view, update);
      if (nextTree !== instance.syntaxTree) {
        for (const number of currentSet) dirty.add(number);
      }
      instance.syntaxTree = nextTree;
    } else if (update.selectionSet) {
      for (const number of editorSelectionDirtyLineNumbers(update)) dirty.add(number);
    }

    const dirtyLines = Array.from(dirty).sort((a, b) => a - b);
    const replacementSpans = editorLineSpansForNumbers(doc, dirtyLines);
    const recomputeLines = dirtyLines.filter((number) => currentSet.has(number));
    const additions = [];
    plugin.buildPriorityMarkDecorations(view, {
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
