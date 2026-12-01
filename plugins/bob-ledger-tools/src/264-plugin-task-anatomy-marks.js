// --- Task anatomy marks: role attributes and log marks --------------------
// The taskAnatomyForest is the one row-role authority. This phase paints
// managed log headers and entries; link and wire rows receive attributes for
// the next phase but keep their current appearance here.

const TASK_ANATOMY_MARK_ROLES = new Set(["link", "wire", "log-header", "log-entry"]);
const TASK_ANATOMY_MARK_ATTRS = Object.freeze([
  "data-bob-anatomy-role",
  "data-bob-anatomy-kind",
  "data-bob-anatomy-origin",
  "data-bob-anatomy-owner-state",
  "data-bob-anatomy-depth",
  "data-bob-anatomy-count",
]);
const TASK_ANATOMY_LOG_EMOJI = Object.freeze({
  cancel: "❌",
  schedule: "🗓️",
  work: "🛠️",
  rotten: "🥀",
  reopen: "📬",
});
const TASK_ANATOMY_READING_EMOJI_ATTR = "data-bob-anatomy-source-emoji";

function taskAnatomyLogEmojiRange(line, kind) {
  try {
    const text = String(line == null ? "" : line);
    const emoji = TASK_ANATOMY_LOG_EMOJI[kind];
    if (!emoji) return null;
    const marker = text.match(/^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)(.*)$/);
    if (!marker || !marker[2].startsWith(emoji)) return null;
    const afterEmoji = marker[2].slice(emoji.length);
    if (!/^[ \t]/.test(afterEmoji)) return null;
    return {
      from: marker[1].length,
      to: marker[1].length + emoji.length + 1,
    };
  } catch (error) {
    return null;
  }
}

function taskAnatomyDirectLogCounts(rows) {
  const counts = new Map();
  try {
    for (let index = 0; index < rows.length; index += 1) {
      const header = rows[index];
      if (!header || header.role !== "log-header") continue;
      let count = 0;
      for (let next = index + 1; next < rows.length; next += 1) {
        const row = rows[next];
        if (!row || row.ownerLine !== header.ownerLine || row.depth <= header.depth) break;
        if (row.role === "log-entry" && row.depth === header.depth + 1) count += 1;
      }
      counts.set(header.lineIndex, count);
    }
  } catch (error) {
    return counts;
  }
  return counts;
}

class BobLedgerToolsTaskAnatomyMarksMixin {
  setupTaskAnatomyMarks() {
    try {
      this.taskAnatomyMarksActive = true;
      this.taskAnatomyMarksEnabled = true;
      this.taskAnatomyMarksEpoch = (this.taskAnatomyMarksEpoch || 0) + 1;
      this.taskAnatomyRenderedModels = new WeakMap();
      this.applyMarkGateClass("bob-task-anatomy-marks", true);
      this.registerMarkGatePopoutSync("bob-task-anatomy-marks", () => this.taskAnatomyMarksEnabled);
      if (typeof this.addCommand === "function") {
        this.addCommand({
          id: "toggle-task-anatomy-marks",
          name: "Toggle task anatomy marks",
          callback: () => this.toggleTaskAnatomyMarks(),
        });
      }
      const extension = this.createTaskAnatomyMarkExtension();
      if (extension && typeof this.registerEditorExtension === "function") {
        this.registerEditorExtension(extension);
      }
      if (typeof this.registerMarkdownPostProcessor === "function") {
        this.registerMarkdownPostProcessor((el, ctx) => this.renderTaskAnatomyIn(el, ctx), 53);
      }
      if (typeof this.register === "function") {
        this.register(() => {
          this.taskAnatomyMarksActive = false;
          this.taskAnatomyMarksEnabled = false;
          this.taskAnatomyMarksEpoch = (this.taskAnatomyMarksEpoch || 0) + 1;
          this.applyMarkGateClass("bob-task-anatomy-marks", false);
          this.taskAnatomyRefreshRenderedRows(false);
          this.refreshTaskTagMarkEditors();
        });
      }
      void this.loadTaskAnatomyMarksSetting();
    } catch (error) {
      // Anatomy marks never break plugin startup.
    }
  }

  async loadTaskAnatomyMarksSetting() {
    const epoch = this.taskAnatomyMarksEpoch || 0;
    try {
      const stored = await this.loadLedgerToolsPluginData();
      if (this.taskAnatomyMarksActive === false || (this.taskAnatomyMarksEpoch || 0) !== epoch) {
        return this.taskAnatomyMarksEnabled;
      }
      this.taskAnatomyMarksEnabled = !(stored && stored.taskAnatomyMarks === false);
      this.applyMarkGateClass("bob-task-anatomy-marks", this.taskAnatomyMarksEnabled);
      this.taskAnatomyRefreshRenderedRows(this.taskAnatomyMarksEnabled);
      this.refreshTaskTagMarkEditors();
      return this.taskAnatomyMarksEnabled;
    } catch (error) {
      return this.taskAnatomyMarksEnabled !== false;
    }
  }

  async saveTaskAnatomyMarksSetting(enabled) {
    const nextEnabled = enabled !== false;
    this.taskAnatomyMarksEnabled = nextEnabled;
    this.taskAnatomyMarksEpoch = (this.taskAnatomyMarksEpoch || 0) + 1;
    this.applyMarkGateClass("bob-task-anatomy-marks", nextEnabled);
    this.taskAnatomyRefreshRenderedRows(nextEnabled);
    try {
      this.refreshTaskTagMarkEditors();
    } catch (error) {
      // Editor refresh is best-effort.
    }
    try {
      await this.saveLedgerToolsPluginDataPatch({ taskAnatomyMarks: nextEnabled });
    } catch (error) {
      // The visible setting still applies if Obsidian cannot persist data.
    }
    return nextEnabled;
  }

  toggleTaskAnatomyMarks() {
    return this.saveTaskAnatomyMarksSetting(!this.taskAnatomyMarksEnabled);
  }

  taskAnatomyMarksAvailable() {
    try {
      return Boolean(
        ViewPlugin && Decoration && typeof Decoration.line === "function" &&
        typeof Decoration.replace === "function" && RangeSetBuilder &&
        editorInfoField && editorLivePreviewField
      );
    } catch (error) {
      return false;
    }
  }

  createTaskAnatomyMarkExtension() {
    try {
      if (!this.taskAnatomyMarksAvailable() || !ViewPlugin || typeof ViewPlugin.fromClass !== "function"
        || !Prec || typeof Prec.highest !== "function") return null;
      const plugin = this;
      const AnatomyMarkPlugin = class {
        constructor(view) {
          this.view = view;
          this.decorations = plugin.buildTaskAnatomyDecorations(view);
        }
        update(update) {
          try {
            if (plugin.taskAnatomyMarkShouldRebuild(update)) {
              this.decorations = plugin.buildTaskAnatomyDecorations(update.view);
            }
          } catch (error) {
            // Keep the last valid decoration set if a refresh fails.
          }
        }
      };
      return Prec.highest(ViewPlugin.fromClass(AnatomyMarkPlugin, {
        decorations: (value) => value.decorations,
      }));
    } catch (error) {
      return null;
    }
  }

  taskAnatomyMarkShouldRebuild(update) {
    try {
      if (!update || typeof update !== "object") return false;
      if (update.docChanged || update.viewportChanged || update.selectionSet) return true;
      const refresh = typeof ensureTaskTagMarksRefresh === "function" ? ensureTaskTagMarksRefresh() : null;
      for (const transaction of update.transactions || []) {
        const rawEffects = transaction && transaction.effects;
        const effects = !rawEffects ? [] : Array.isArray(rawEffects) ? rawEffects : [rawEffects];
        for (const effect of effects) {
          if (refresh && (effect === refresh || (typeof effect.is === "function" && effect.is(refresh)))) return true;
        }
      }
      if (editorLivePreviewField && update.startState && update.state
        && update.startState.field(editorLivePreviewField) !== update.state.field(editorLivePreviewField)) return true;
      if (editorInfoField && update.startState && update.state) {
        const before = update.startState.field(editorInfoField);
        const after = update.state.field(editorInfoField);
        if ((before && before.file && before.file.path) !== (after && after.file && after.file.path)) return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  taskAnatomyMarkAttributes(row, count) {
    const attributes = {
      "data-bob-anatomy-role": row.role,
      "data-bob-anatomy-kind": row.kind || "",
      "data-bob-anatomy-origin": row.origin || "",
      "data-bob-anatomy-owner-state": row.ownerState || "open",
      "data-bob-anatomy-depth": String(row.depth || 1),
    };
    if (row.role === "log-header") attributes["data-bob-anatomy-count"] = String(count || 0);
    return attributes;
  }

  taskAnatomyBuildCounts(rows) {
    return taskAnatomyDirectLogCounts(rows);
  }

  taskAnatomyCaretOnLine(view, line) {
    try {
      const ranges = view && view.state && view.state.selection && view.state.selection.ranges;
      if (!ranges) return false;
      for (const range of ranges) {
        if (range && range.head >= line.from && range.head <= line.to) return true;
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  buildTaskAnatomyDecorations(view) {
    try {
      if (!this.taskAnatomyMarksActive || !this.taskAnatomyMarksEnabled || !view || !view.state || !view.state.doc
        || !Decoration || !RangeSetBuilder || !editorInfoField || !editorLivePreviewField) {
        return Decoration && Decoration.none ? Decoration.none : null;
      }
      let live = false;
      let info = null;
      try {
        live = view.state.field(editorLivePreviewField) === true;
        info = view.state.field(editorInfoField);
      } catch (error) {
        return Decoration.none;
      }
      const path = info && info.file && typeof info.file.path === "string" ? info.file.path : "";
      const archived = path === "done" || path.startsWith("done/");
      const doc = view.state.doc;
      if (!live || !path || archived || !doc || typeof doc.lineAt !== "function") return Decoration.none;
      const rows = taskAnatomyForestForDoc(doc);
      if (!rows.length) return Decoration.none;
      const byLine = new Map(rows.map((row) => [row.lineIndex, row]));
      const counts = this.taskAnatomyBuildCounts(rows);
      const builder = new RangeSetBuilder();
      const seen = new Set();
      const docLength = typeof doc.length === "number" ? doc.length : Number.MAX_SAFE_INTEGER;
      for (const range of view.visibleRanges || []) {
        try {
          if (!range || typeof range.from !== "number") continue;
          let pos = Math.max(0, range.from);
          const end = Math.min(typeof range.to === "number" ? range.to : docLength, docLength);
          let guard = 0;
          while (pos <= end && guard < 10000) {
            guard += 1;
            const line = doc.lineAt(pos);
            if (!line || typeof line.text !== "string") break;
            const lineIndex = line.number - 1;
            const row = byLine.get(lineIndex);
            if (row && TASK_ANATOMY_MARK_ROLES.has(row.role) && !seen.has(row.lineIndex)) {
              seen.add(row.lineIndex);
              builder.add(line.from, line.from, Decoration.line({
                attributes: this.taskAnatomyMarkAttributes(row, counts.get(row.lineIndex)),
              }));
              if (row.role === "log-header" && !this.taskAnatomyCaretOnLine(view, line)) {
                const emoji = taskAnatomyLogEmojiRange(line.text, row.kind);
                if (emoji) {
                  builder.add(
                    line.from + emoji.from,
                    line.from + emoji.to,
                    Decoration.replace({}),
                  );
                }
              }
            }
            if (line.to >= end || line.to < pos) break;
            pos = line.to + 1;
          }
        } catch (error) {
          continue;
        }
      }
      return builder.finish();
    } catch (error) {
      try { return Decoration.none; } catch (inner) { return null; }
    }
  }

  taskAnatomyReadAttr(node, name) {
    try {
      return node && typeof node.getAttribute === "function" ? node.getAttribute(name) : null;
    } catch (error) {
      return null;
    }
  }

  taskAnatomySetAttr(node, name, value) {
    try {
      if (!node) return;
      if (value === null || value === undefined || value === "") node.removeAttribute(name);
      else node.setAttribute(name, String(value));
    } catch (error) {
      // Rendered attributes are best-effort.
    }
  }

  taskAnatomyRenderedRows(root) {
    try {
      const rows = [];
      const stack = [root];
      while (stack.length) {
        const node = stack.pop();
        if (!node || node.nodeType !== 1) continue;
        if (String(node.tagName || node.nodeName || "").toUpperCase() === "LI") rows.push(node);
        const children = node.childNodes || [];
        for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]);
      }
      return rows;
    } catch (error) {
      return [];
    }
  }

  taskAnatomyReadingSectionLine(li, info, lines) {
    try {
      if (!info || !Array.isArray(lines)) return null;
      const dataLine = Number(this.taskAnatomyReadAttr(li, "data-line"));
      if (!Number.isInteger(dataLine) || dataLine < 0) return null;
      const lineStart = Number.isInteger(info.lineStart) ? info.lineStart : 0;
      const lineEnd = Number.isInteger(info.lineEnd) ? info.lineEnd : lineStart + lines.length - 1;
      const fileLine = lineStart + dataLine;
      const index = lines.length === lineEnd - lineStart + 1 ? fileLine - lineStart : fileLine;
      const sourceLine = lines[index];
      return typeof sourceLine === "string" ? { sourceLine, lineIndex: index } : null;
    } catch (error) {
      return null;
    }
  }

  taskAnatomyUnwrapRenderedEmoji(li) {
    try {
      if (!li || typeof li.querySelectorAll !== "function") return;
      const spans = [...li.querySelectorAll("span[" + TASK_ANATOMY_READING_EMOJI_ATTR + "=\"true\"]")];
      for (const span of spans) {
        const parent = span.parentNode;
        if (!parent) continue;
        while (span.firstChild) parent.insertBefore(span.firstChild, span);
        parent.removeChild(span);
      }
    } catch (error) {
      // Reading-view emoji restoration is best-effort.
    }
  }

  taskAnatomyClearRenderedRow(li) {
    try {
      if (!li) return;
      for (const name of TASK_ANATOMY_MARK_ATTRS) li.removeAttribute(name);
      this.taskAnatomyUnwrapRenderedEmoji(li);
    } catch (error) {
      // Only anatomy-owned attributes and wrappers are cleared.
    }
  }

  taskAnatomyWrapRenderedEmoji(li, kind) {
    try {
      const emoji = TASK_ANATOMY_LOG_EMOJI[kind];
      if (!emoji || !li || typeof li.querySelector !== "function") return;
      if (li.querySelector("span[" + TASK_ANATOMY_READING_EMOJI_ATTR + "=\"true\"]")) return;
      const paragraph = li.querySelector(":scope > p");
      if (!paragraph || !paragraph.ownerDocument) return;
      const doc = paragraph.ownerDocument;
      const walker = doc.createTreeWalker(paragraph, 4);
      let node = walker.nextNode();
      while (node) {
        const text = String(node.nodeValue || "");
        const suffix = text.slice(emoji.length);
        if (text.startsWith(emoji) && /^[ \t]/.test(suffix)) {
          const leading = node.splitText(emoji.length + 1);
          const span = doc.createElement("span");
          span.setAttribute(TASK_ANATOMY_READING_EMOJI_ATTR, "true");
          node.parentNode.insertBefore(span, node);
          span.appendChild(node);
          if (!leading) return;
          return;
        }
        node = walker.nextNode();
      }
    } catch (error) {
      // One unwrappable row never breaks Reading view.
    }
  }

  taskAnatomyApplyRenderedRow(li, row, count) {
    const attrs = this.taskAnatomyMarkAttributes(row, count);
    for (const [name, value] of Object.entries(attrs)) this.taskAnatomySetAttr(li, name, value);
    if (row.role === "log-header") this.taskAnatomyWrapRenderedEmoji(li, row.kind);
  }

  renderTaskAnatomyIn(root, ctx) {
    try {
      if (!root) return;
      if (!ctx || typeof ctx.getSectionInfo !== "function") {
        for (const li of this.taskAnatomyRenderedRows(root)) {
          this.taskAnatomyClearRenderedRow(li);
          this.taskAnatomyRenderedModels.delete(li);
        }
        return;
      }
      const path = typeof ctx.sourcePath === "string" ? ctx.sourcePath : "";
      const archived = path === "done" || path.startsWith("done/");
      const sectionCache = new Map();
      for (const li of this.taskAnatomyRenderedRows(root)) {
        this.taskAnatomyClearRenderedRow(li);
        this.taskAnatomyRenderedModels.delete(li);
        if (archived) continue;
        let info = null;
        try { info = ctx.getSectionInfo(li) || null; } catch (error) { info = null; }
        if (!info || typeof info.text !== "string") continue;
        const cacheKey = String(info.lineStart || 0) + "\0" + String(info.lineEnd || "") + "\0" + info.text;
        let model = sectionCache.get(cacheKey);
        if (!model) {
          const lines = info.text.split(/\r?\n/);
          const rows = taskAnatomyForest(info.text);
          model = {
            lines,
            byLine: new Map(rows.map((row) => [row.lineIndex, row])),
            counts: this.taskAnatomyBuildCounts(rows),
          };
          sectionCache.set(cacheKey, model);
        }
        const mapped = this.taskAnatomyReadingSectionLine(li, info, model.lines);
        if (!mapped) continue;
        const row = model.byLine.get(mapped.lineIndex);
        if (!row || !TASK_ANATOMY_MARK_ROLES.has(row.role)) continue;
        this.taskAnatomyRenderedModels.set(li, { row, count: model.counts.get(row.lineIndex) });
        if (this.taskAnatomyMarksActive && this.taskAnatomyMarksEnabled) {
          this.taskAnatomyApplyRenderedRow(li, row, model.counts.get(row.lineIndex));
        }
      }
    } catch (error) {
      // One bad rendered row never breaks the post-processor.
    }
  }

  taskAnatomyRefreshRenderedRows(enabled = this.taskAnatomyMarksEnabled) {
    try {
      for (const doc of this.markGateDocuments()) {
        if (!doc || typeof doc.querySelectorAll !== "function") continue;
        for (const li of doc.querySelectorAll("li")) {
          this.taskAnatomyClearRenderedRow(li);
          const model = this.taskAnatomyRenderedModels && this.taskAnatomyRenderedModels.get(li);
          if (enabled && model && this.taskAnatomyMarksActive !== false) {
            this.taskAnatomyApplyRenderedRow(li, model.row, model.count);
          }
        }
      }
    } catch (error) {
      // Detached or partially rendered panes are best-effort.
    }
  }
}

try {
  if (module.exports && module.exports.helpers) {
    Object.assign(module.exports.helpers, {
      TASK_ANATOMY_MARK_ROLES,
      TASK_ANATOMY_MARK_ATTRS,
      TASK_ANATOMY_LOG_EMOJI,
      taskAnatomyLogEmojiRange,
      taskAnatomyDirectLogCounts,
      BobLedgerToolsTaskAnatomyMarksMixin,
    });
  }
} catch (error) {
  // Test exports are best-effort.
}
