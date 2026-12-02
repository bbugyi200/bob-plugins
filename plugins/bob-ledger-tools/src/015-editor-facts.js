// Shared CodeMirror document and visible-line facts for editor renderers.
// Document facts are keyed by immutable Text identity; mutable viewport,
// selection, and syntax-tree state is scoped to one view update.
const editorDocumentFactsCache = new WeakMap();
const editorUpdateFactsCache = new WeakMap();
const editorFactsCounters = {
  fullTextMaterializations: 0,
  commonLineScans: 0,
  providerEvaluations: 0,
};

function editorFactsObject(value) {
  return Boolean(value && (typeof value === "object" || typeof value === "function"));
}

function editorLineSourceFact(line, number) {
  const text = line && typeof line.text === "string" ? line.text : "";
  const from = line && Number.isFinite(line.from) ? line.from : 0;
  const to = line && Number.isFinite(line.to) ? line.to : from + text.length;
  const taskCheckboxes = [];
  const checkboxPattern = /\[[ xX?*-]\]/g;
  let match;
  while ((match = checkboxPattern.exec(text)) !== null) {
    taskCheckboxes.push(Object.freeze({ from: match.index, to: match.index + match[0].length }));
  }
  const wikiLinks = [];
  const wikiPattern = /\[\[[^\]\n]+\]\]/g;
  while ((match = wikiPattern.exec(text)) !== null) {
    wikiLinks.push(Object.freeze({ from: match.index, to: match.index + match[0].length }));
  }
  const inlineFieldMarkers = [];
  let markerAt = text.indexOf("::");
  while (markerAt !== -1) {
    inlineFieldMarkers.push(markerAt);
    markerAt = text.indexOf("::", markerAt + 2);
  }
  editorFactsCounters.commonLineScans += 1;
  return Object.freeze({
    number,
    from,
    to,
    text,
    taskCheckboxes: Object.freeze(taskCheckboxes),
    wikiLinks: Object.freeze(wikiLinks),
    inlineFieldMarkers: Object.freeze(inlineFieldMarkers),
  });
}

function editorDocumentFacts(doc) {
  try {
    if (!editorFactsObject(doc)) return null;
    let facts = editorDocumentFactsCache.get(doc);
    if (facts) return facts;
    const lines = new Map();
    let textMaterialized = false;
    let text = null;
    facts = Object.freeze({
      doc,
      lineCount: Number.isFinite(doc.lines) ? doc.lines : null,
      line(number) {
        try {
          const index = Number(number);
          if (!Number.isInteger(index) || index < 1) return null;
          if (lines.has(index)) return lines.get(index);
          let raw = null;
          if (typeof doc.line === "function") {
            raw = doc.line(index);
          } else if (typeof doc.lineAt === "function") {
            let pos = 0;
            let current = 1;
            for (let previous = index - 1; previous >= 1; previous -= 1) {
              const cached = lines.get(previous);
              if (!cached) continue;
              pos = cached.to + 1;
              current = previous + 1;
              break;
            }
            while (current <= index) {
              const walked = doc.lineAt(pos);
              if (!walked || typeof walked.text !== "string") return null;
              const walkedNumber = Number.isFinite(walked.number) ? walked.number : current;
              if (!lines.has(walkedNumber)) {
                lines.set(walkedNumber, editorLineSourceFact(walked, walkedNumber));
              }
              if (walkedNumber === index) return lines.get(index);
              if (walked.to < pos) return null;
              pos = walked.to + 1;
              current = walkedNumber + 1;
            }
            return lines.get(index) || null;
          } else {
            return null;
          }
          const lineFact = editorLineSourceFact(raw, index);
          lines.set(index, lineFact);
          return lineFact;
        } catch (error) {
          return null;
        }
      },
      text() {
        try {
          if (!textMaterialized) {
            const ownToString = typeof doc.toString === "function" && doc.toString !== Object.prototype.toString;
            if (ownToString) {
              text = String(doc.toString());
            } else if (typeof doc.sliceString === "function") {
              text = String(doc.sliceString(0));
            } else if (typeof doc.toString === "function") {
              text = String(doc.toString());
            } else {
              text = "";
            }
            textMaterialized = true;
            editorFactsCounters.fullTextMaterializations += 1;
          }
          return text;
        } catch (error) {
          textMaterialized = true;
          text = "";
          return text;
        }
      },
    });
    editorDocumentFactsCache.set(doc, facts);
    return facts;
  } catch (error) {
    return null;
  }
}

function editorLineAt(doc, position) {
  try {
    if (!doc || typeof doc.lineAt !== "function") return null;
    const length = Number.isFinite(doc.length) ? doc.length : 0;
    return doc.lineAt(Math.max(0, Math.min(Number(position) || 0, length)));
  } catch (error) {
    return null;
  }
}

function editorVisibleLineSpans(doc, ranges) {
  try {
    if (!doc || typeof doc.lineAt !== "function") return [];
    const length = Number.isFinite(doc.length) ? doc.length : 0;
    const spans = [];
    for (const range of Array.isArray(ranges) ? ranges : []) {
      try {
        if (!range || !Number.isFinite(range.from)) continue;
        const from = Math.max(0, Math.min(range.from, length));
        const to = Math.max(from, Math.min(Number.isFinite(range.to) ? range.to : from, length));
        const first = editorLineAt(doc, from);
        const last = editorLineAt(doc, to);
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

function editorSpanLineNumbers(spans) {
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

function editorUpdateFacts(view, updateToken) {
  try {
    const state = view && view.state;
    const doc = state && state.doc;
    const document = editorDocumentFacts(doc);
    if (!document) return null;
    const token = editorFactsObject(updateToken) ? updateToken : state;
    let views = editorFactsObject(token) ? editorUpdateFactsCache.get(token) : null;
    if (!views && editorFactsObject(token)) {
      views = new WeakMap();
      editorUpdateFactsCache.set(token, views);
    }
    let context = views && editorFactsObject(view) ? views.get(view) : null;
    if (!context || context.doc !== doc || context.state !== state) {
      context = {
        doc,
        state,
        document,
        spans: editorVisibleLineSpans(doc, view.visibleRanges),
        syntaxTreeReady: false,
        syntaxTreeValue: null,
        syntaxPositions: new Map(),
      };
      if (views && editorFactsObject(view)) views.set(view, context);
    }
    return context;
  } catch (error) {
    return null;
  }
}

function editorVisibleLineFacts(view, updateToken, requestedLineNumbers) {
  try {
    editorFactsCounters.providerEvaluations += 1;
    const context = editorUpdateFacts(view, updateToken);
    if (!context) return null;
    const lineNumbers = Array.isArray(requestedLineNumbers)
      ? Array.from(new Set(requestedLineNumbers.filter((value) => Number.isInteger(value) && value > 0))).sort((a, b) => a - b)
      : editorSpanLineNumbers(context.spans);
    const lines = [];
    const byNumber = new Map();
    for (const number of lineNumbers) {
      const line = context.document.line(number);
      if (!line) continue;
      lines.push(line);
      byNumber.set(number, line);
    }
    return Object.freeze({
      doc: context.doc,
      document: context.document,
      spans: context.spans,
      lines: Object.freeze(lines),
      lineNumbers: Object.freeze(lines.map((line) => line.number)),
      getLine(number) {
        return byNumber.get(number) || context.document.line(number);
      },
    });
  } catch (error) {
    return null;
  }
}

function editorSyntaxTree(view, updateToken) {
  try {
    const context = editorUpdateFacts(view, updateToken);
    if (!context) return null;
    if (!context.syntaxTreeReady) {
      context.syntaxTreeReady = true;
      try {
        context.syntaxTreeValue = typeof syntaxTree === "function" ? syntaxTree(context.state) : null;
      } catch (error) {
        context.syntaxTreeValue = null;
      }
    }
    return context.syntaxTreeValue;
  } catch (error) {
    return null;
  }
}

function editorPositionExcludedBySyntax(view, updateToken, position) {
  try {
    const context = editorUpdateFacts(view, updateToken);
    if (!context) return false;
    const at = Number(position);
    if (!Number.isFinite(at)) return false;
    if (context.syntaxPositions.has(at)) return context.syntaxPositions.get(at);
    const tree = editorSyntaxTree(view, updateToken);
    let excluded = false;
    try {
      if (tree && typeof freshnessMarkPosInCode === "function") {
        excluded = Boolean(freshnessMarkPosInCode(tree, at));
      } else if (tree && typeof tree.resolveInner === "function") {
        let node = tree.resolveInner(at, 1);
        let guard = 0;
        while (node && guard < 32) {
          guard += 1;
          const name = String(node.name || "").toLowerCase();
          if (name.indexOf("code") !== -1) {
            excluded = true;
            break;
          }
          node = node.parent || null;
        }
      }
    } catch (error) {
      excluded = false;
    }
    context.syntaxPositions.set(at, excluded);
    return excluded;
  } catch (error) {
    return false;
  }
}

function editorLineSpansForNumbers(doc, lineNumbers) {
  try {
    const facts = editorDocumentFacts(doc);
    if (!facts) return [];
    const numbers = Array.from(new Set((Array.isArray(lineNumbers) ? lineNumbers : [])
      .filter((number) => Number.isInteger(number) && number > 0))).sort((a, b) => a - b);
    const spans = [];
    for (const number of numbers) {
      const line = facts.line(number);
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

function editorSelectionDirtyLineNumbers(update) {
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
        const first = editorLineAt(targetDoc, from);
        const last = editorLineAt(targetDoc, to);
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

function editorChangedLineNumbers(update, includeNeighbors = true) {
  try {
    const result = new Set();
    const changes = update && update.changes;
    const oldDoc = update && update.startState && update.startState.doc;
    const newDoc = update && update.state && update.state.doc;
    if (!changes || typeof changes.iterChangedRanges !== "function" || !newDoc) {
      return editorSelectionDirtyLineNumbers(update);
    }
    const collect = (doc, from, to, neighbor) => {
      if (!doc) return;
      const first = editorLineAt(doc, from);
      const last = editorLineAt(doc, to);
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

function editorMapLineSpans(spans, changes, doc) {
  try {
    const mapped = [];
    for (const span of Array.isArray(spans) ? spans : []) {
      let from = span.from;
      let to = span.to;
      if (changes && typeof changes.mapPos === "function") {
        from = changes.mapPos(from, -1);
        to = changes.mapPos(to, 1);
      }
      const first = editorLineAt(doc, from);
      const last = editorLineAt(doc, to);
      if (first && last) mapped.push({ from, to, fromLine: first.number, toLine: last.number });
    }
    return editorVisibleLineSpans(doc, mapped);
  } catch (error) {
    return [];
  }
}

function editorDecorationRange(decoration, from, to) {
  try {
    if (decoration && typeof decoration.range === "function") return decoration.range(from, to);
  } catch (error) {
    return null;
  }
  return null;
}

function mapAndReplaceEditorDecorations(decorations, changes, replacementSpans, additions) {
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

function editorFactsTestCountersReset() {
  editorFactsCounters.fullTextMaterializations = 0;
  editorFactsCounters.commonLineScans = 0;
  editorFactsCounters.providerEvaluations = 0;
}

function editorFactsTestCountersSnapshot() {
  return Object.freeze({ ...editorFactsCounters });
}
