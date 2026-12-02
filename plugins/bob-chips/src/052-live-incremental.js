// Incremental Live Preview chip updates. Local equivalent of the shared
// editor-facts helpers so bob-chips still loads standalone. Maps retained
// decorations through the ChangeSet and rebuilds only dirty visible lines.
function copyChipVisibleLineSpans(doc, ranges) {
  try {
    if (!doc || typeof doc.lineAt !== "function") return [];
    const length = Number.isFinite(doc.length) ? doc.length : 0;
    const spans = [];
    for (const range of Array.isArray(ranges) ? ranges : []) {
      try {
        if (!range || !Number.isFinite(range.from)) continue;
        const from = Math.max(0, Math.min(range.from, length));
        const to = Math.max(from, Math.min(Number.isFinite(range.to) ? range.to : from, length));
        const first = copyChipLineAt(doc, from);
        const last = copyChipLineAt(doc, to);
        if (!first || !last || !Number.isFinite(first.number) || !Number.isFinite(last.number)) continue;
        spans.push({
          fromLine: first.number,
          toLine: last.number,
          from: first.from,
          to: last.to,
        });
      } catch (error) {
        continue;
      }
    }
    spans.sort((left, right) => left.fromLine - right.fromLine || left.toLine - right.toLine);
    const merged = [];
    for (const span of spans) {
      const previous = merged[merged.length - 1];
      if (previous && span.fromLine <= previous.toLine + 1) {
        previous.toLine = Math.max(previous.toLine, span.toLine);
        previous.to = Math.max(previous.to, span.to);
      } else {
        merged.push({ ...span });
      }
    }
    return merged.map((span) => Object.freeze(span));
  } catch (error) {
    return [];
  }
}

function copyChipSpanLineNumbers(spans) {
  const numbers = [];
  const seen = new Set();
  for (const span of Array.isArray(spans) ? spans : []) {
    if (!span) continue;
    for (let number = span.fromLine; number <= span.toLine; number += 1) {
      if (!seen.has(number)) {
        seen.add(number);
        numbers.push(number);
      }
    }
  }
  return numbers;
}

function copyChipLineSpansForNumbers(doc, lineNumbers) {
  try {
    const numbers = Array.from(new Set((Array.isArray(lineNumbers) ? lineNumbers : [])
      .filter((number) => Number.isInteger(number) && number > 0))).sort((a, b) => a - b);
    const spans = [];
    for (const number of numbers) {
      const line = copyChipDocLine(doc, number);
      if (line) spans.push({ fromLine: number, toLine: number, from: line.from, to: line.to });
    }
    const merged = [];
    for (const span of spans) {
      const previous = merged[merged.length - 1];
      if (previous && span.fromLine <= previous.toLine + 1) {
        previous.toLine = span.toLine;
        previous.to = span.to;
      } else {
        merged.push({ ...span });
      }
    }
    return merged.map((span) => Object.freeze(span));
  } catch (error) {
    return [];
  }
}

function copyChipSelectionDirtyLineNumbers(update) {
  try {
    const result = new Set();
    const changes = update && update.changes;
    const currentDoc = update && update.state && update.state.doc;
    const collect = (state, mapPositions) => {
      const doc = state && state.doc;
      const ranges = state && state.selection && state.selection.ranges;
      for (const range of Array.isArray(ranges) ? ranges : []) {
        if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) continue;
        let from = Math.min(range.from, range.to);
        let to = Math.max(range.from, range.to);
        if (mapPositions && changes && typeof changes.mapPos === "function") {
          from = changes.mapPos(from, -1);
          to = changes.mapPos(to, 1);
        }
        const targetDoc = currentDoc || doc;
        const first = copyChipLineAt(targetDoc, from);
        const last = copyChipLineAt(targetDoc, to);
        if (!first || !last) continue;
        for (let number = first.number; number <= last.number; number += 1) result.add(number);
      }
    };
    collect(update && update.startState, Boolean(update && update.docChanged));
    collect(update && update.state, false);
    return Array.from(result).sort((a, b) => a - b);
  } catch (error) {
    return [];
  }
}

function copyChipChangedLineNumbers(update, includeNeighbors = true) {
  try {
    const result = new Set();
    const changes = update && update.changes;
    const oldDoc = update && update.startState && update.startState.doc;
    const newDoc = update && update.state && update.state.doc;
    if (!changes || typeof changes.iterChangedRanges !== "function" || !newDoc) {
      return copyChipSelectionDirtyLineNumbers(update);
    }
    const collect = (doc, from, to, neighbor) => {
      if (!doc) return;
      const first = copyChipLineAt(doc, from);
      const last = copyChipLineAt(doc, to);
      if (!first || !last) return;
      const count = Number.isFinite(doc.lines) ? doc.lines : last.number;
      const start = Math.max(1, first.number - (neighbor ? 1 : 0));
      const end = Math.min(count, last.number + (neighbor ? 1 : 0));
      for (let number = start; number <= end; number += 1) result.add(number);
    };
    changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      collect(oldDoc, fromA, toA, includeNeighbors);
      collect(newDoc, fromB, toB, includeNeighbors);
    });
    return Array.from(result).sort((a, b) => a - b);
  } catch (error) {
    return [];
  }
}

function copyChipMapLineSpans(spans, changes, doc) {
  try {
    const mapped = [];
    for (const span of Array.isArray(spans) ? spans : []) {
      let from = span.from;
      let to = span.to;
      if (changes && typeof changes.mapPos === "function") {
        from = changes.mapPos(from, -1);
        to = changes.mapPos(to, 1);
      }
      const first = copyChipLineAt(doc, from);
      const last = copyChipLineAt(doc, to);
      if (first && last) mapped.push({ from, to, fromLine: first.number, toLine: last.number });
    }
    return copyChipVisibleLineSpans(doc, mapped);
  } catch (error) {
    return [];
  }
}

function copyChipDecorationRange(decoration, from, to) {
  try {
    if (decoration && typeof decoration.range === "function") return decoration.range(from, to);
  } catch (error) {
    return null;
  }
  if (decoration) return { from, to, value: decoration };
  return null;
}

// Point reused widgets at their mapped ranges after an edit. Mapping moves
// the decoration range but keeps the widget instance, whose cached spans
// (and the run mount/edit context derived from them) would otherwise verify
// the pre-edit slice and refuse Alt+Click opens. Unmoved widgets are a
// no-op: no repaint, no budget cost.
function copyChipSyncMappedWidgetSpans(decorations, doc) {
  try {
    if (!decorations || !doc) return;
    const walk = (from, to, value) => {
      try {
        const widget =
          (value && value.spec && value.spec.widget) || (value && value.widget) || null;
        if (!widget || typeof widget !== "object" || typeof widget.resync !== "function") return;
        const first = copyChipLineAt(doc, from);
        if (!first) return;
        if (Number.isFinite(Number(widget.lineFrom))) {
          widget.resync(from, to, first.from, first.number - 1);
        } else {
          widget.resync(from, to);
        }
      } catch (error) {
        // One bad widget never breaks the pass.
      }
    };
    if (typeof decorations.between === "function") {
      const end = Number.isFinite(doc.length) ? doc.length : Number.MAX_SAFE_INTEGER;
      decorations.between(0, end, walk);
    } else if (Array.isArray(decorations.adds)) {
      for (const range of decorations.adds) {
        if (range) walk(range.from, range.to, range.value);
      }
    }
  } catch (error) {
    // Span sync never breaks the update.
  }
}

function copyChipMapAndReplaceDecorations(decorations, changes, replacementSpans, additions) {
  try {
    let mapped = decorations;
    if (changes && mapped && typeof mapped.map === "function") mapped = mapped.map(changes);
    if (!mapped || typeof mapped.update !== "function") return mapped;
    const spans = Array.isArray(replacementSpans) ? replacementSpans.filter(Boolean) : [];
    if (spans.length === 0) return mapped;
    const from = Math.min(...spans.map((span) => span.from));
    const to = Math.max(...spans.map((span) => span.to));
    return mapped.update({
      filterFrom: from,
      filterTo: to,
      filter: (rangeFrom, rangeTo) => !spans.some((span) => rangeFrom <= span.to && rangeTo >= span.from),
      add: Array.isArray(additions) ? additions.filter(Boolean) : [],
      sort: true,
    });
  } catch (error) {
    return decorations;
  }
}

function copyChipLiveSyntaxTree(view) {
  try {
    if (typeof CopyChipsSyntaxTree === "function") return CopyChipsSyntaxTree(view.state);
    if (CopyChipsSyntaxTree && typeof CopyChipsSyntaxTree.resolveInner === "function") return CopyChipsSyntaxTree;
    return null;
  } catch (error) {
    return null;
  }
}

function copyChipLineLooksLikeFence(text) {
  try {
    if (copyChipCursorFenceOpening(text)) return true;
    const trimmed = String(text || "").trim();
    if (trimmed === "---" || trimmed === "...") return true;
    return Boolean(String(text || "").match(/^(\s*)(`{3,}|~{3,})\s*$/));
  } catch (error) {
    return false;
  }
}

function copyChipChangeTouchesFence(update) {
  try {
    const changes = update && update.changes;
    if (!changes || typeof changes.iterChangedRanges !== "function") return false;
    const oldDoc = update.startState && update.startState.doc;
    const newDoc = update.state && update.state.doc;
    let touches = false;
    const inspect = (doc, from, to) => {
      if (!doc) return false;
      const first = copyChipLineAt(doc, from);
      const last = copyChipLineAt(doc, to);
      if (!first || !last) return false;
      for (let number = first.number; number <= last.number; number += 1) {
        const line = typeof doc.line === "function" ? doc.line(number) : copyChipLineAt(doc, first.from);
        if (line && copyChipLineLooksLikeFence(line.text)) return true;
      }
      return false;
    };
    changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (inspect(oldDoc, fromA, toA) || inspect(newDoc, fromB, toB)) touches = true;
    });
    return touches;
  } catch (error) {
    return false;
  }
}

function copyChipLiveUpdateNeedsFullRender(update) {
  try {
    if (!update || typeof update !== "object") return false;
    const refresh = copyChipEnsureLiveRefresh();
    for (const transaction of update.transactions || []) {
      const effects = transaction && transaction.effects;
      const list = !effects ? [] : Array.isArray(effects) ? effects : [effects];
      for (const effect of list) {
        try {
          if (effect === refresh || (refresh && typeof effect.is === "function" && effect.is(refresh))) {
            return true;
          }
        } catch (error) {
          continue;
        }
      }
    }
    if (
      CopyChipsEditorLivePreviewField &&
      update.startState &&
      update.state &&
      typeof update.startState.field === "function" &&
      typeof update.state.field === "function"
    ) {
      try {
        if (update.startState.field(CopyChipsEditorLivePreviewField) !== update.state.field(CopyChipsEditorLivePreviewField)) {
          return true;
        }
      } catch (error) {
        // Mode comparison is best-effort.
      }
    }
    if (
      CopyChipsEditorInfoField &&
      update.startState &&
      update.state &&
      typeof update.startState.field === "function" &&
      typeof update.state.field === "function"
    ) {
      try {
        const before = update.startState.field(CopyChipsEditorInfoField);
        const after = update.state.field(CopyChipsEditorInfoField);
        const beforePath = before && before.file ? before.file.path : null;
        const afterPath = after && after.file ? after.file.path : null;
        if (beforePath !== afterPath) return true;
      } catch (error) {
        // Path comparison is best-effort.
      }
    }
    return false;
  } catch (error) {
    return false;
  }
}

function copyChipDecorationsAreMappable(decorations) {
  return Boolean(decorations && typeof decorations.map === "function" && typeof decorations.update === "function");
}

function copyChipUpdateLiveDecorations(previous, update, plugin, instance) {
  try {
    const view = update && update.view;
    const doc = view && view.state && view.state.doc;
    if (!view || !doc || !instance) {
      copyChipLiveCounters.fullRebuilds += 1;
      return copyChipBuildLiveDecorations(view, plugin);
    }
    if (!copyChipDecorationsAreMappable(previous)) {
      copyChipLiveCounters.fullRebuilds += 1;
      const rebuilt = copyChipBuildLiveDecorations(view, plugin);
      instance.visibleSpans = copyChipVisibleLineSpans(doc, view.visibleRanges);
      instance.syntaxTree = copyChipLiveSyntaxTree(view);
      return rebuilt;
    }
    const currentSpans = copyChipVisibleLineSpans(doc, view.visibleRanges);
    const currentLines = copyChipSpanLineNumbers(currentSpans);
    const currentSet = new Set(currentLines);
    const changes = update.docChanged ? update.changes : null;
    const oldSpans = update.docChanged
      ? copyChipMapLineSpans(instance.visibleSpans, changes, doc)
      : (instance.visibleSpans || []);
    const oldSet = new Set(copyChipSpanLineNumbers(oldSpans));
    const dirty = new Set();
    const full = copyChipLiveUpdateNeedsFullRender(update);
    if (full) {
      for (const number of oldSet) dirty.add(number);
      for (const number of currentSet) dirty.add(number);
    } else if (update.docChanged) {
      for (const number of copyChipChangedLineNumbers(update, true)) dirty.add(number);
      for (const number of copyChipSelectionDirtyLineNumbers(update)) dirty.add(number);
      for (const number of oldSet) if (!currentSet.has(number)) dirty.add(number);
      for (const number of currentSet) if (!oldSet.has(number)) dirty.add(number);
      if (copyChipChangeTouchesFence(update)) {
        for (const number of oldSet) dirty.add(number);
        for (const number of currentSet) dirty.add(number);
      }
    } else if (update.viewportChanged) {
      for (const number of oldSet) if (!currentSet.has(number)) dirty.add(number);
      for (const number of currentSet) if (!oldSet.has(number)) dirty.add(number);
      const nextTree = copyChipLiveSyntaxTree(view);
      if (nextTree !== instance.syntaxTree) {
        for (const number of currentSet) dirty.add(number);
      }
      instance.syntaxTree = nextTree;
    } else if (update.selectionSet) {
      for (const number of copyChipSelectionDirtyLineNumbers(update)) dirty.add(number);
    }
    const dirtyLines = Array.from(dirty).sort((a, b) => a - b);
    if (dirtyLines.length === 0) {
      instance.visibleSpans = currentSpans;
      copyChipLiveCounters.incrementalUpdates += 1;
      return previous;
    }
    const replacementSpans = copyChipLineSpansForNumbers(doc, dirtyLines);
    const recomputeLines = dirtyLines.filter((number) => currentSet.has(number));
    const additions = [];
    copyChipBuildLiveDecorations(view, plugin, {
      updateToken: update,
      lineNumbers: recomputeLines,
      additions,
    });
    const next = copyChipMapAndReplaceDecorations(previous, changes, replacementSpans, additions);
    if (update.docChanged) copyChipSyncMappedWidgetSpans(next, doc);
    instance.visibleSpans = currentSpans;
    if (!update.docChanged && update.viewportChanged) instance.syntaxTree = copyChipLiveSyntaxTree(view);
    copyChipLiveCounters.incrementalUpdates += 1;
    return next;
  } catch (error) {
    try {
      copyChipLiveCounters.fullRebuilds += 1;
      return copyChipBuildLiveDecorations(update && update.view, plugin);
    } catch (inner) {
      return previous;
    }
  }
}
