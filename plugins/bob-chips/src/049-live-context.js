// Document-scoped Live Preview context: fence and frontmatter membership
// cached by CodeMirror document identity. Built once per immutable Text,
// then O(1) per visible line. Never stringifies the note.
const copyChipDocumentContextCache = new WeakMap();
const copyChipLiveCounters = {
  fullTextMaterializations: 0,
  fenceContextBuilds: 0,
  lineDiscoveries: 0,
  fullRebuilds: 0,
  incrementalUpdates: 0,
};

function copyChipLiveCountersReset() {
  copyChipLiveCounters.fullTextMaterializations = 0;
  copyChipLiveCounters.fenceContextBuilds = 0;
  copyChipLiveCounters.lineDiscoveries = 0;
  copyChipLiveCounters.fullRebuilds = 0;
  copyChipLiveCounters.incrementalUpdates = 0;
}

function copyChipLiveCountersSnapshot() {
  return Object.freeze({ ...copyChipLiveCounters });
}

function copyChipLineRecord(raw, number) {
  const text = raw && typeof raw.text === "string" ? raw.text : "";
  const from = raw && Number.isFinite(raw.from) ? raw.from : 0;
  const to = raw && Number.isFinite(raw.to) ? raw.to : from + text.length;
  return { number, from, to, text };
}

// Visit every document line once without materializing the full string.
// Prefers CodeMirror Text.line(n); falls back to a lineAt walk.
function copyChipWalkDocumentLines(doc, visit) {
  try {
    if (!doc || typeof visit !== "function") return 0;
    if (typeof doc.line === "function" && Number.isInteger(doc.lines) && doc.lines >= 0) {
      for (let number = 1; number <= doc.lines; number += 1) {
        let raw = null;
        try {
          raw = doc.line(number);
        } catch (error) {
          raw = null;
        }
        visit(number, copyChipLineRecord(raw, number));
      }
      return doc.lines;
    }
    if (typeof doc.lineAt !== "function") return 0;
    const length = Number.isFinite(doc.length) ? doc.length : 0;
    let pos = 0;
    let number = 1;
    let guard = 0;
    const max = Math.max(2, length + 2);
    while (pos <= length && guard < max) {
      guard += 1;
      let raw = null;
      try {
        raw = doc.lineAt(pos);
      } catch (error) {
        break;
      }
      if (!raw) break;
      const record = copyChipLineRecord(raw, number);
      visit(number, record);
      if (!Number.isFinite(record.to) || record.to >= length || record.to < pos) break;
      pos = record.to + 1;
      number += 1;
    }
    return number;
  } catch (error) {
    return 0;
  }
}

function copyChipDocumentContext(doc) {
  try {
    if (!doc || (typeof doc !== "object" && typeof doc !== "function")) return null;
    let facts = copyChipDocumentContextCache.get(doc);
    if (facts) return facts;
    copyChipLiveCounters.fenceContextBuilds += 1;
    const records = [null];
    let inFence = null;
    let frontmatterOpen = false;
    let frontmatterClosed = false;
    copyChipWalkDocumentLines(doc, (number, record) => {
      const text = record.text;
      let frontmatter = false;
      if (number === 1 && String(text).trim() === "---") {
        frontmatterOpen = true;
        frontmatter = true;
      } else if (frontmatterOpen && !frontmatterClosed) {
        frontmatter = true;
        const trimmed = String(text).trim();
        if (trimmed === "---" || trimmed === "...") frontmatterClosed = true;
      }
      let fenced = false;
      if (inFence) {
        fenced = true;
        try {
          if (copyChipCursorFenceCloses(text, inFence)) inFence = null;
        } catch (error) {
          // Closing is best-effort; stay inside the fence.
        }
      } else {
        let opening = null;
        try {
          opening = copyChipCursorFenceOpening(text);
        } catch (error) {
          opening = null;
        }
        if (opening) {
          inFence = opening;
          fenced = true;
        }
      }
      records[number] = Object.freeze({
        number,
        from: record.from,
        to: record.to,
        text,
        fenced,
        frontmatter,
        excluded: Boolean(fenced || frontmatter),
      });
    });
    const lineCount = records.length - 1;
    facts = Object.freeze({
      doc,
      lineCount,
      line(number) {
        try {
          if (!Number.isInteger(number) || number < 1 || number > lineCount) return null;
          return records[number] || null;
        } catch (error) {
          return null;
        }
      },
      excluded(number) {
        try {
          const line = this.line(number);
          return Boolean(line && line.excluded);
        } catch (error) {
          return false;
        }
      },
    });
    copyChipDocumentContextCache.set(doc, facts);
    return facts;
  } catch (error) {
    return null;
  }
}

function copyChipLineAt(doc, position) {
  try {
    if (!doc || typeof doc.lineAt !== "function") return null;
    const length = Number.isFinite(doc.length) ? doc.length : 0;
    return doc.lineAt(Math.max(0, Math.min(Number(position) || 0, length)));
  } catch (error) {
    return null;
  }
}

function copyChipDocLine(doc, number) {
  try {
    if (!doc || !Number.isInteger(number) || number < 1) return null;
    const context = copyChipDocumentContext(doc);
    if (context) {
      const cached = context.line(number);
      if (cached) return cached;
    }
    if (typeof doc.line === "function") {
      const raw = doc.line(number);
      return raw ? copyChipLineRecord(raw, number) : null;
    }
    return null;
  } catch (error) {
    return null;
  }
}
