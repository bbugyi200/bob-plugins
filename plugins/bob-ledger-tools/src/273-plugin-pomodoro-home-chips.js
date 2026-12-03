// --- Pomodoro home chips: Live Preview and lifecycle ---------------------
// The pure resolver is in 142-pomodoro-home-chips.js; this mixin renders its
// read-time result and never edits the daily note.

let pomodoroHomeChipsRefreshEffect = null;
function ensurePomodoroHomeChipsRefresh() {
  if (pomodoroHomeChipsRefreshEffect) {
    return pomodoroHomeChipsRefreshEffect;
  }
  try {
    if (StateEffect && typeof StateEffect.define === "function") {
      pomodoroHomeChipsRefreshEffect = StateEffect.define();
    }
  } catch (error) {
    pomodoroHomeChipsRefreshEffect = null;
  }
  return pomodoroHomeChipsRefreshEffect;
}

let PomodoroHomeChipWidget = null;
if (WidgetType && typeof WidgetType === "function") {
  PomodoroHomeChipWidget = class extends WidgetType {
    constructor(model) {
      super();
      this.model = model || {};
      this.key = `${this.model.chip || ""}|${this.model.state || ""}|${this.model.hue || ""}|${this.model.off_clock ? `off-clock:${this.model.minutes}` : ""}|${this.model.tooltip || ""}`;
    }

    eq(other) {
      return Boolean(
        other &&
          other instanceof PomodoroHomeChipWidget &&
          other.key === this.key,
      );
    }

    toDOM() {
      return buildPomodoroHomeChipElement(
        typeof document !== "undefined" ? document : null,
        this.model,
      );
    }
  };
}

class BobLedgerToolsPomodoroHomeChipsMixin {
  pomodoroClockApi() {
    return Object.freeze({
      version: 1,
      // `{ offClock, source, notePath }` for a task line in `path`.
      taskEffectiveOffClock: (path, line) =>
        taskEffectiveOffClock(
          path,
          line,
          this.app && this.app.metadataCache,
          this.app && this.app.vault,
        ),
    });
  }

  setupPomodoroHomeChips() {
    try {
      if (typeof this.pomodoroHomeChipsEnabled !== "boolean") {
        this.pomodoroHomeChipsEnabled = true;
      }
      if (!(this.pomodoroHomeChipWarnings instanceof Set)) {
        this.pomodoroHomeChipWarnings = new Set();
      }
      if (!Number.isFinite(this.pomodoroHomeChipCacheSeq)) {
        this.pomodoroHomeChipCacheSeq = 0;
      }
      if (!(this.pomodoroHomeChipReadingWidgets instanceof Set)) {
        this.pomodoroHomeChipReadingWidgets = new Set();
      }
      this.setPomodoroHomeChipBodyClass();
      try {
        if (typeof this.addCommand === "function") {
          this.addCommand({
            id: "toggle-pomodoro-home-chips",
            name: "Toggle Pomodoro home chips",
            callback: () => this.togglePomodoroHomeChips(),
          });
        }
      } catch (error) {
        // The command is best-effort on older hosts.
      }
      try {
        const extension = this.createPomodoroHomeChipExtension();
        if (extension && typeof this.registerEditorExtension === "function") {
          this.registerEditorExtension(extension);
        }
      } catch (error) {
        // Live Preview is best-effort.
      }
      try {
        if (typeof this.registerMarkdownPostProcessor === "function") {
          this.registerMarkdownPostProcessor(
            (el, ctx) => this.renderPomodoroHomeChipsIn(el, ctx),
            50,
          );
        }
      } catch (error) {
        // Reading view is best-effort.
      }
      try {
        const cache = this.app && this.app.metadataCache;
        if (cache && typeof cache.on === "function" && typeof this.registerEvent === "function") {
          this.registerEvent(
            cache.on("changed", () => this.schedulePomodoroHomeChipRefresh()),
          );
        }
      } catch (error) {
        // Cache invalidation is best-effort.
      }
    } catch (error) {
      // Home-chip setup never throws.
    }
  }

  setPomodoroHomeChipBodyClass() {
    try {
      const body = typeof document !== "undefined" && document ? document.body : null;
      const classes = body && body.classList;
      if (!classes) {
        return false;
      }
      if (this.pomodoroHomeChipsEnabled) {
        classes.add("bob-pomodoro-home-chips");
      } else {
        classes.remove("bob-pomodoro-home-chips");
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  togglePomodoroHomeChips() {
    try {
      this.pomodoroHomeChipsEnabled = !this.pomodoroHomeChipsEnabled;
      this.setPomodoroHomeChipBodyClass();
      this.refreshPomodoroHomeChips();
      try {
        new Notice(
          this.pomodoroHomeChipsEnabled
            ? "Pomodoro home chips on"
            : "Pomodoro home chips off",
        );
      } catch (error) {
        // Notice is best-effort.
      }
      return this.pomodoroHomeChipsEnabled;
    } catch (error) {
      return Boolean(this.pomodoroHomeChipsEnabled);
    }
  }

  pomodoroHomeChipTaskLineForBlock(path, blockId) {
    try {
      const metadataCache = this.app && this.app.metadataCache;
      const vault = this.app && this.app.vault;
      const line = pomodoroHomeBlockLine(path, blockId, metadataCache, vault);
      if (!Number.isInteger(line)) {
        return null;
      }
      const text = this.taskThemeLineTextFor(path, line, null);
      if (typeof text === "string") {
        return text;
      }
      if (typeof this.taskThemeRequestSourceText === "function") {
        this.taskThemeRequestSourceText(path);
      }
      return null;
    } catch (error) {
      return null;
    }
  }

  // The full line of the task another note's Task Link names, for the session
  // clock rule (`se<X>` starts). Null when the link or its note text is not
  // resolvable yet, which the rule reads as unresolved (the session stays
  // worked); the source-text request fills the cache for the next gesture.
  pomodoroClockResolveTaskLine(link) {
    try {
      const app = this.app || {};
      const workspace = app.workspace;
      const active =
        workspace && typeof workspace.getActiveFile === "function" ? workspace.getActiveFile() : null;
      const sourcePath = active && typeof active.path === "string" ? active.path : "";
      return this.pomodoroClockResolveTaskLineFrom(link, sourcePath);
    } catch (error) {
      return null;
    }
  }

  pomodoroClockResolveTaskLineFrom(link, sourcePath) {
    try {
      const app = this.app || {};
      const path = String(sourcePath || "");
      if (!path || !link || !link.blockId) return null;
      const file = pomodoroHomeResolveFile(
        link.pathPart,
        path,
        path,
        app.metadataCache,
        app.vault,
      );
      if (!file || typeof file.path !== "string") {
        return null;
      }
      return this.pomodoroHomeChipTaskLineForBlock(file.path, link.blockId);
    } catch (error) {
      return null;
    }
  }

  // Resolve the effective clock for a counted task link. Starts keep the
  // explicit-tag result when the note cache or target file is unavailable.
  pomodoroClockResolveLinkClock(link, line) {
    try {
      const app = this.app || {};
      const workspace = app.workspace;
      const active = workspace && typeof workspace.getActiveFile === "function"
        ? workspace.getActiveFile()
        : null;
      const sourcePath = active && typeof active.path === "string" ? active.path : "";
      return this.pomodoroClockResolveLinkClockFrom(link, line, sourcePath);
    } catch (error) {
      return pomodoroClockTagOnlyResolution(line);
    }
  }

  pomodoroClockResolveLinkClockFrom(link, line, sourcePath, planCaps) {
    try {
      const app = this.app || {};
      const path = String(sourcePath || "");
      if (!path) return pomodoroClockTagOnlyResolution(line);
      const file = link && link.pathPart
        ? pomodoroHomeResolveFile(link.pathPart, path, path, app.metadataCache, app.vault)
        : (app.vault && typeof app.vault.getAbstractFileByPath === "function"
          ? app.vault.getAbstractFileByPath(path)
          : { path });
      if (!file || typeof file.path !== "string") return pomodoroClockTagOnlyResolution(line);
      return taskEffectiveClockResolution(file.path, line, app.metadataCache, app.vault, planCaps);
    } catch (error) {
      return pomodoroClockTagOnlyResolution(line);
    }
  }

  pomodoroHomeChipModels(content, dailyPath) {
    try {
      const app = this.app || {};
      const model = pomodoroHomeModels(
        content,
        dailyPath,
        app.metadataCache,
        app.vault,
        (path, blockId) => this.pomodoroHomeChipTaskLineForBlock(path, blockId),
      );
      this.logPomodoroHomeChipWarnings(model && model.warnings);
      return model;
    } catch (error) {
      return { entries: [], warnings: [], health: {} };
    }
  }

  pomodoroHomeChipModelForEntry(entry, dailyPath) {
    try {
      const warnings = [];
      const model = pomodoroHomeSessionModel(
        entry,
        dailyPath,
        this.app && this.app.metadataCache,
        this.app && this.app.vault,
        warnings,
        new Set(),
        {
          unfiled_links: 0,
          ambiguous_links: 0,
          unresolved_links: 0,
          area_color_invalid: 0,
        },
        (path, blockId) => this.pomodoroHomeChipTaskLineForBlock(path, blockId),
      );
      this.logPomodoroHomeChipWarnings(warnings);
      return model;
    } catch (error) {
      return null;
    }
  }

  logPomodoroHomeChipWarnings(warnings) {
    try {
      const known = this.pomodoroHomeChipWarnings;
      for (const warning of Array.isArray(warnings) ? warnings : []) {
        if (!warning || warning.code !== "area_color_invalid") {
          continue;
        }
        const key = `${warning.code}:${warning.path || ""}`;
        if (known && known.has(key)) {
          continue;
        }
        if (known) {
          known.add(key);
        }
        try {
          console.warn(`[bob-ledger-tools] ${warning.code}: ${warning.message}`);
        } catch (error) {
          // Console output is best-effort.
        }
      }
    } catch (error) {
      // Lint reporting never interrupts rendering.
    }
  }

  pomodoroHomeChipDailyPath(path) {
    try {
      return typeof path === "string" && PLAN_DAILY_PATH_RE.test(path);
    } catch (error) {
      return false;
    }
  }

  pomodoroHomeChipAvailable() {
    try {
      return Boolean(
        this.pomodoroHomeChipsEnabled &&
          ViewPlugin &&
          Decoration &&
          WidgetType &&
          RangeSetBuilder &&
          editorInfoField &&
          editorLivePreviewField &&
          PomodoroHomeChipWidget,
      );
    } catch (error) {
      return false;
    }
  }

  createPomodoroHomeChipExtension() {
    try {
      if (!this.pomodoroHomeChipAvailable()) {
        return null;
      }
      if (
        !ViewPlugin ||
        typeof ViewPlugin.fromClass !== "function" ||
        !Prec ||
        typeof Prec.highest !== "function"
      ) {
        return null;
      }
      const plugin = this;
      const HomeChipView = class {
        constructor(view) {
          try {
            this.decorations = plugin.buildPomodoroHomeChipDecorations(view);
          } catch (error) {
            this.decorations = Decoration.none;
          }
          this.visibleSpans = typeof editorVisibleLineSpans === "function"
            ? editorVisibleLineSpans(view.state.doc, view.visibleRanges)
            : [];
        }

        update(update) {
          try {
            if (plugin.pomodoroHomeChipShouldRebuild(update)) {
              if (update && update.docChanged) plugin.pomodoroHomeChipCarryModel(update);
              this.decorations = updateDailyContextDecorations(plugin, this.decorations, update, this, {
                build: (view, options) => plugin.buildPomodoroHomeChipDecorations(view, options),
                refreshEffect: () => ensurePomodoroHomeChipsRefresh(),
                selectionSensitive: false,
              });
            }
          } catch (error) {
            // Keep the last good decoration set.
          }
        }
      };
      return Prec.highest(
        ViewPlugin.fromClass(HomeChipView, {
          decorations: (value) => value.decorations,
        }),
      );
    } catch (error) {
      return null;
    }
  }

  pomodoroHomeChipShouldRebuild(update) {
    try {
      if (!update || typeof update !== "object") {
        return false;
      }
      if (update.docChanged || update.viewportChanged) {
        return true;
      }
      const refresh = ensurePomodoroHomeChipsRefresh();
      for (const transaction of update.transactions || []) {
        const effects = transaction && transaction.effects;
        for (const effect of Array.isArray(effects) ? effects : effects ? [effects] : []) {
          if (
            effect === refresh ||
            (refresh && effect && typeof effect.is === "function" && effect.is(refresh))
          ) {
            return true;
          }
        }
      }
      try {
        if (editorLivePreviewField && update.startState && update.state) {
          if (
            update.startState.field(editorLivePreviewField) !==
            update.state.field(editorLivePreviewField)
          ) {
            return true;
          }
        }
      } catch (error) {
        // A missing field does not force a rebuild.
      }
      try {
        if (editorInfoField && update.startState && update.state) {
          const before = update.startState.field(editorInfoField);
          const after = update.state.field(editorInfoField);
          const beforePath = before && before.file ? before.file.path : null;
          const afterPath = after && after.file ? after.file.path : null;
          if (beforePath !== afterPath) {
            return true;
          }
        }
      } catch (error) {
        // A missing editor-info field does not force a rebuild.
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  pomodoroHomeChipCachedModel(doc, dailyPath) {
    try {
      const store = typeof dailyContextStore === "function" ? dailyContextStore(doc) : null;
      const seq = Number.isFinite(this.pomodoroHomeChipCacheSeq) ? this.pomodoroHomeChipCacheSeq : 0;
      const cached = store ? store.home : null;
      if (cached && cached.doc === doc && cached.path === dailyPath && cached.seq === seq) {
        return cached.model;
      }
      const docState = typeof dailyContextDocState === "function" ? dailyContextDocState(doc) : null;
      const content = docState ? docState.text : String(doc.toString());
      const model = this.pomodoroHomeChipModels(content, dailyPath);
      const section = typeof planSectionRange === "function" ? planSectionRange(content.split("\n")) : null;
      if (store) store.home = { doc, path: dailyPath, seq, section, model };
      return model;
    } catch (error) {
      return { entries: [], warnings: [], health: {} };
    }
  }

  pomodoroHomeChipCarryModel(update) {
    try {
      const oldDoc = update && update.startState && update.startState.doc;
      const doc = update && update.state && update.state.doc;
      const changes = update && update.changes;
      if (!oldDoc || !doc || oldDoc === doc || !changes || typeof changes.iterChangedRanges !== "function") return false;
      const oldStore = typeof dailyContextStore === "function" ? dailyContextStore(oldDoc) : null;
      const cached = oldStore && oldStore.home;
      if (!cached || cached.doc !== oldDoc || !cached.model) return false;
      let safe = true;
      let changed = false;
      changes.iterChangedRanges((fromA, toA, fromB, toB) => {
        changed = true;
        if (!safe) return;
        if (typeof oldDoc.sliceString !== "function" || typeof doc.sliceString !== "function") {
          safe = false;
          return;
        }
        const removed = oldDoc.sliceString(fromA, toA);
        const inserted = doc.sliceString(fromB, toB);
        if (/[\r\n]/.test(removed) || /[\r\n]/.test(inserted)) {
          safe = false;
          return;
        }
        let before = null;
        let after = null;
        try {
          before = typeof oldDoc.lineAt === "function" ? oldDoc.lineAt(fromA) : null;
          after = typeof doc.lineAt === "function" ? doc.lineAt(fromB) : null;
        } catch (error) {
          safe = false;
          return;
        }
        if (!before || !after || before.number !== after.number) {
          safe = false;
          return;
        }
        const lineIndex = before.number - 1;
        const inSection = cached.section && lineIndex >= cached.section.start && lineIndex <= cached.section.end;
        for (const line of [before.text, after.text]) {
          if (/^#{1,6}\s/.test(line) || /^\s{0,3}(?:`{3,}|~{3,})/.test(line) || /^---\s*$/.test(line) || inSection) {
            safe = false;
            return;
          }
        }
      });
      if (!safe || !changed) return false;
      const store = typeof dailyContextStore === "function" ? dailyContextStore(doc) : null;
      if (!store) return false;
      store.home = { ...cached, doc };
      return true;
    } catch (error) {
      return false;
    }
  }

  buildPomodoroHomeChipDecorations(view, options = {}) {
    try {
      if (!this.pomodoroHomeChipAvailable() || !Decoration || !RangeSetBuilder) {
        return Decoration ? Decoration.none : null;
      }
      try {
        if (editorLivePreviewField && view && view.state) {
          if (!view.state.field(editorLivePreviewField)) {
            return Decoration.none;
          }
        }
      } catch (error) {
        return Decoration.none;
      }
      const info = view && view.state ? view.state.field(editorInfoField) : null;
      const dailyPath = info && info.file && info.file.path;
      if (!this.pomodoroHomeChipDailyPath(dailyPath)) {
        return Decoration.none;
      }
      const doc = view.state.doc;
      const docState = typeof dailyContextDocState === "function" ? dailyContextDocState(doc) : null;
      const model = this.pomodoroHomeChipCachedModel(doc, dailyPath);
      const wanted = typeof dailyContextWantedIndexes === "function"
        ? dailyContextWantedIndexes(view, doc, options)
        : null;
      const builder = new RangeSetBuilder();
      const additions = options && Array.isArray(options.additions) ? options.additions : null;
      for (const entry of model.entries) {
        if (!entry.chip) {
          continue;
        }
        if (wanted && !wanted.has(entry.line)) continue;
        let to = -1;
        if (docState && Number.isInteger(entry.line) && entry.line >= 0 && entry.line < docState.count) {
          to = docState.starts[entry.line] + docState.lines[entry.line].length;
        } else {
          try {
            to = view.state.doc.line(entry.line + 1).to;
          } catch (error) {
            continue;
          }
        }
        const widget = Decoration.widget({
          widget: new PomodoroHomeChipWidget(entry),
          side: 1,
        });
        builder.add(to, to, widget);
        if (additions && typeof dailyContextEmit === "function") {
          dailyContextEmit(null, additions, to, to, widget);
        }
      }
      return builder.finish();
    } catch (error) {
      return Decoration ? Decoration.none : null;
    }
  }

  refreshPomodoroHomeChipEditors() {
    try {
      this.pomodoroHomeChipCacheSeq = (Number.isFinite(this.pomodoroHomeChipCacheSeq)
        ? this.pomodoroHomeChipCacheSeq
        : 0) + 1;
      const workspace = this.app && this.app.workspace;
      if (!workspace || typeof workspace.getLeavesOfType !== "function") {
        return false;
      }
      const refresh = ensurePomodoroHomeChipsRefresh();
      if (!refresh) {
        return false;
      }
      let refreshed = false;
      for (const leaf of workspace.getLeavesOfType("markdown") || []) {
        try {
          const view = leaf && leaf.view;
          const path = view && view.file && view.file.path;
          if (!this.pomodoroHomeChipDailyPath(path)) {
            continue;
          }
          const cm = view && view.editor && view.editor.cm;
          if (cm && typeof cm.dispatch === "function") {
            cm.dispatch({ effects: refresh.of(null) });
            refreshed = true;
          }
        } catch (error) {
          continue;
        }
      }
      return refreshed;
    } catch (error) {
      return false;
    }
  }

  refreshPomodoroHomeChips() {
    try {
      this.refreshPomodoroHomeReadingChips();
      this.refreshPomodoroHomeChipEditors();
      return true;
    } catch (error) {
      return false;
    }
  }

  schedulePomodoroHomeChipRefresh() {
    try {
      if (this.pomodoroHomeChipRefreshTimer !== null && this.pomodoroHomeChipRefreshTimer !== undefined) {
        return;
      }
      const schedule =
        typeof window !== "undefined" && typeof window.setTimeout === "function"
          ? window.setTimeout
          : setTimeout;
      this.pomodoroHomeChipRefreshTimer = schedule(() => {
        this.pomodoroHomeChipRefreshTimer = null;
        this.refreshPomodoroHomeChips();
      }, 120);
    } catch (error) {
      // A missing timer host simply leaves the current rendering in place.
    }
  }
}
