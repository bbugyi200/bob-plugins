// Gap section paint in Live Preview (gap-notes phase `obsidian_section`).
// Modelled on the Snoozed row paint (`278a` model, `278b` Reading): a ring
// replaces the bullet dot, the pin renders quiet `HH:MM`, an extent pill
// rides the row end, and ghost rows open the Gap Note card. Decoration
// only: Markdown is never rewritten and ghost rows never write. Data comes
// from the Day Strip's stats fetch and cache for that day; this surface
// never spawns bob per keystroke. Contract: bob-cli `docs/gap-notes.md`.

class BobLedgerToolsGapSectionPaintMixin {
  setupGapSectionPaint() {
    try {
      if (typeof this.gapSectionPaintViews === "undefined") {
        this.gapSectionPaintViews = null;
      }
      const extension = this.createGapSectionPaintExtension();
      if (
        extension &&
        typeof this.registerEditorExtension === "function"
      ) {
        this.registerEditorExtension(extension);
      }
      if (typeof this.register === "function") {
        this.register(() => {
          this.gapSectionPaintViews = null;
        });
      }
    } catch (error) {
      // A failed decorative surface never blocks startup.
    }
  }

  gapSectionPaintAvailable() {
    try {
      return Boolean(
        ViewPlugin &&
          Decoration &&
          WidgetType &&
          RangeSetBuilder &&
          editorInfoField &&
          editorLivePreviewField &&
          ensureSnoozeMarksRefresh(),
      );
    } catch (error) {
      return false;
    }
  }

  // Peek the Day Strip's stats cache for one day: the shared default entry
  // when it covers the day, otherwise the explicit 8-day `-g day` range.
  // Synchronous and spawn-free; null on a cold cache. Never throws.
  gapSectionDayReport(day) {
    try {
      if (
        typeof day !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(day)
      ) {
        return null;
      }
      let localToday = "";
      try {
        localToday =
          typeof this.dayStripLocalNow === "function"
            ? this.dayStripLocalNow()
            : "";
      } catch (error) {
        localToday = "";
      }
      if (!localToday) {
        try {
          localToday = formatLocalDate(new Date());
        } catch (error) {
          localToday = "";
        }
      }
      let peek = null;
      try {
        peek =
          typeof this.statsPeek === "function"
            ? this.statsPeek({})
            : null;
      } catch (error) {
        peek = null;
      }
      let selection = null;
      try {
        selection =
          typeof dayStripRequestFor === "function"
            ? dayStripRequestFor(day, localToday, peek)
            : { source: "none" };
      } catch (error) {
        selection = { source: "none" };
      }
      let options = null;
      if (selection && selection.source === "default") {
        options = {};
      } else if (
        selection &&
        selection.source === "range" &&
        selection.options
      ) {
        options = selection.options;
      } else {
        return null;
      }
      let key = null;
      try {
        const resolved =
          typeof statsRequestFor === "function"
            ? statsRequestFor(options || {})
            : null;
        key = resolved && resolved.key ? resolved.key : null;
      } catch (error) {
        key = null;
      }
      if (!key || typeof this.statsCacheGet !== "function") {
        return null;
      }
      let entry = null;
      try {
        entry = this.statsCacheGet(key);
      } catch (error) {
        entry = null;
      }
      if (!entry || !entry.report) {
        return null;
      }
      return { report: entry.report, fetchedAt: entry.fetchedAt };
    } catch (error) {
      return null;
    }
  }

  // Open the Gap Note card for one ghost row. Delegates to the card API,
  // which validates support and keeps the dismissal contract. Never throws.
  gapSectionOpenGhost(date, pin) {
    try {
      if (typeof this.gapNotesOpen === "function") {
        this.gapNotesOpen({ date, pin });
      }
    } catch (error) {
      // Card opens are best-effort.
    }
  }

  // Classify the current daily-note document for gap paint. Returns the
  // flattened rows of every `## Gaps` section plus the ribbon model for
  // the day, or null when paint stays neutral (no section, non-daily
  // path). A cold stats cache still paints structural rings and pins.
  // Never throws.
  gapSectionClassify(sourcePath, text) {
    try {
      if (
        typeof sourcePath !== "string" ||
        !sourcePath ||
        !PLAN_DAILY_PATH_RE.test(sourcePath)
      ) {
        return null;
      }
      const content = typeof text === "string" ? text : "";
      if (!content) {
        return null;
      }
      let sections = null;
      try {
        sections =
          typeof gapNotesParseAllSections === "function"
            ? gapNotesParseAllSections(content)
            : null;
      } catch (error) {
        sections = null;
      }
      if (!Array.isArray(sections) || sections.length === 0) {
        return null;
      }
      const first = sections[0] || null;
      if (!first) {
        return null;
      }
      const rows = [];
      for (const section of sections) {
        const list =
          section && Array.isArray(section.rows)
            ? section.rows
            : [];
        for (const row of list) {
          rows.push(row);
        }
      }
      let noteDate = "";
      try {
        noteDate =
          typeof snoozedNoteDateFromDailyPath === "function"
            ? snoozedNoteDateFromDailyPath(sourcePath) || ""
            : "";
      } catch (error) {
        noteDate = "";
      }
      let today = "";
      try {
        today =
          typeof this.dayStripLocalNow === "function"
            ? this.dayStripLocalNow()
            : formatLocalDate(new Date());
      } catch (error) {
        today = "";
      }
      const cached =
        noteDate && /^\d{4}-\d{2}-\d{2}$/.test(noteDate)
          ? this.gapSectionDayReport(noteDate)
          : null;
      let ribbon = null;
      let decoded = null;
      if (cached && cached.report) {
        try {
          ribbon =
            typeof dayRibbonBuild === "function"
              ? dayRibbonBuild(cached.report, noteDate, {
                  localToday: today,
                  fetchedAt: cached.fetchedAt,
                })
              : null;
        } catch (error) {
          ribbon = null;
        }
        if (!ribbon || ribbon.present !== true) {
          ribbon = null;
        }
        try {
          decoded =
            ribbon && ribbon.daySpan
              ? gapSectionDecodeNotes(ribbon.daySpan)
              : null;
        } catch (error) {
          decoded = null;
        }
      }
      return {
        sections,
        headerNumber: Number.isInteger(first.headerNumber)
          ? first.headerNumber
          : null,
        rows,
        noteDate,
        today,
        ribbon,
        decoded,
      };
    } catch (error) {
      return null;
    }
  }

  createGapSectionPaintExtension() {
    try {
      if (
        !this.gapSectionPaintAvailable() ||
        !ViewPlugin ||
        typeof ViewPlugin.fromClass !== "function" ||
        !Prec ||
        typeof Prec.highest !== "function"
      ) {
        return null;
      }
      const plugin = this;
      const RowPaintPluginClass = class {
        constructor(view) {
          try {
            if (plugin.gapSectionPaintViews instanceof Set) {
              plugin.gapSectionPaintViews.add(view);
            }
          } catch (error) {
            // View tracking is best-effort.
          }
          try {
            this.decorations =
              plugin.buildGapSectionDecorations(view);
            try { this.visibleSpans = editorVisibleLineSpans(view.state.doc, view.visibleRanges); } catch (error) { this.visibleSpans = []; }
            try { this.syntaxTree = editorSyntaxTree(view, view.state); } catch (error) { this.syntaxTree = null; }
          } catch (error) {
            this.decorations = Decoration.none;
          }
        }

        update(update) {
          try {
            if (plugin.gapSectionPaintShouldRebuild(update)) {
              this.decorations = updateTaskMarkDecorations(plugin, this.decorations, update, this, "buildGapSectionDecorations", { selectionSensitive: true, refresh: (typeof ensureSnoozeMarksRefresh === "function" ? ensureSnoozeMarksRefresh() : null) });
            }
          } catch (error) {
            // Keep the last valid decoration set.
          }
        }

        destroy() {
          try {
            if (
              plugin.gapSectionPaintViews instanceof Set &&
              this.view
            ) {
              plugin.gapSectionPaintViews.delete(this.view);
            }
          } catch (error) {
            // Teardown is best-effort.
          }
        }
      };
      return Prec.highest(
        ViewPlugin.fromClass(RowPaintPluginClass, {
          decorations: (value) => value.decorations,
        }),
      );
    } catch (error) {
      return null;
    }
  }

  gapSectionPaintShouldRebuild(update) {
    try {
      if (!update || typeof update !== "object") {
        return false;
      }
      if (update.docChanged || update.viewportChanged) {
        return true;
      }
      const refresh = ensureSnoozeMarksRefresh();
      const transactions = update.transactions || [];
      for (const transaction of transactions) {
        const effects =
          transaction && transaction.effects !== undefined
            ? transaction.effects
            : null;
        const list = Array.isArray(effects)
          ? effects
          : effects
            ? [effects]
            : [];
        for (const effect of list) {
          if (
            effect === refresh ||
            (refresh &&
              effect &&
              typeof effect.is === "function" &&
              effect.is(refresh))
          ) {
            return true;
          }
        }
      }
      if (editorLivePreviewField && update.startState && update.state) {
        try {
          if (
            update.startState.field(editorLivePreviewField) !==
            update.state.field(editorLivePreviewField)
          ) {
            return true;
          }
        } catch (error) {
          // Field comparison is best-effort.
        }
      }
      if (editorInfoField && update.startState && update.state) {
        try {
          const before = update.startState.field(editorInfoField);
          const after = update.state.field(editorInfoField);
          const beforePath =
            before && before.file ? before.file.path : null;
          const afterPath =
            after && after.file ? after.file.path : null;
          if (beforePath !== afterPath) {
            return true;
          }
        } catch (error) {
          // Field comparison is best-effort.
        }
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  buildGapSectionDecorations(view, options = {}) {
    try {
      if (
        !Decoration ||
        !RangeSetBuilder ||
        !view ||
        !view.state
      ) {
        return Decoration.none;
      }
      let livePreview = false;
      try {
        livePreview = Boolean(
          view.state.field(editorLivePreviewField),
        );
      } catch (error) {
        livePreview = false;
      }
      if (!livePreview) {
        return Decoration.none;
      }
      let sourcePath = "";
      try {
        const info = view.state.field(editorInfoField);
        sourcePath =
          info && info.file && typeof info.file.path === "string"
            ? info.file.path
            : "";
      } catch (error) {
        sourcePath = "";
      }
      if (!sourcePath || !PLAN_DAILY_PATH_RE.test(sourcePath)) {
        return Decoration.none;
      }
      const doc = view.state.doc;
      if (!doc || typeof doc.toString !== "function") {
        return Decoration.none;
      }
      let rawText = "";
      try { const facts = editorDocumentFacts(doc); rawText = facts ? facts.text() : doc.toString(); } catch (error) { rawText = doc.toString(); }
      const text = rawText.replace(/\r\n/g, "\n");
      const model = this.gapSectionClassify(sourcePath, text);
      if (!model || !Array.isArray(model.rows)) {
        return Decoration.none;
      }
      const segments =
        model.ribbon && Array.isArray(model.ribbon.segments)
          ? model.ribbon.segments
          : [];
      const builder = new RangeSetBuilder();
      const additions = options && Array.isArray(options.additions) ? options.additions : null;
      try {
        const rawAdd = builder.add.bind(builder);
        builder.add = (from, to, value) => {
          try { const range = editorDecorationRange(value, from, to); if (range && additions) additions.push(range); } catch (error) {}
          return rawAdd(from, to, value);
        };
      } catch (error) {}
      let ranges = Array.isArray(view.visibleRanges) ? view.visibleRanges : [];
      try { if (options && Array.isArray(options.lineNumbers) && options.lineNumbers.length > 0) ranges = editorLineSpansForNumbers(doc, options.lineNumbers); } catch (error) {}
      const inRange = (pos) => {
        if (!ranges.length) {
          return true;
        }
        for (const range of ranges) {
          try {
            if (pos >= range.from && pos <= range.to) {
              return true;
            }
          } catch (error) {
            continue;
          }
        }
        return false;
      };
      let caretLine = null;
      try {
        const head =
          view.state.selection &&
          view.state.selection.main
            ? view.state.selection.main.head
            : null;
        if (Number.isInteger(head)) {
          caretLine = doc.lineAt(head).number;
        }
      } catch (error) {
        caretLine = null;
      }
      const self = this;
      const paintByLine = new Map();
      for (const row of model.rows) {
        try {
          if (!row || !Number.isInteger(row.line)) {
            continue;
          }
          const located = gapSectionLocateNote(
            row,
            segments,
            model.decoded,
          );
          paintByLine.set(
            row.line,
            gapSectionRowPaint(row, located),
          );
        } catch (error) {
          continue;
        }
      }
      // Heading summary chip after the `## Gaps` header line, added
      // first: RangeSetBuilder requires ascending positions.
      try {
        const summary =
          model.decoded &&
          typeof model.decoded.summary === "string"
            ? model.decoded.summary
            : "";
        if (summary && Number.isInteger(model.headerNumber)) {
          let headerLine = null;
          try {
            headerLine = doc.line(model.headerNumber);
          } catch (error) {
            headerLine = null;
          }
          if (headerLine && inRange(headerLine.from)) {
            const chip = buildGapSectionHeadingChipElement(
              typeof document !== "undefined" ? document : null,
              summary,
            );
            if (chip && typeof WidgetType === "function") {
              const key = "gap-heading|" + summary;
              const widget = new (class extends WidgetType {
                constructor() {
                  super();
                  this.key = key;
                }
                eq(other) {
                  return Boolean(other && other.key === this.key);
                }
                toDOM() {
                  return chip;
                }
                ignoreEvent() {
                  return true;
                }
              })();
              builder.add(
                headerLine.to,
                headerLine.to,
                Decoration.widget({ widget, side: 1 }),
              );
            }
          }
        }
      } catch (error) {
        // Heading summary is best-effort.
      }
      let lastRowLine = null;
      const ordered = Array.from(paintByLine.entries()).sort(
        (left, right) => left[0] - right[0],
      );
      for (const [lineNumber, paint] of ordered) {
        try {
          if (!paint || paint.tone === "none") {
            continue;
          }
          let line = null;
          try {
            line = doc.line(lineNumber);
          } catch (error) {
            line = null;
          }
          if (!line) {
            continue;
          }
          if (!inRange(line.from)) {
            continue;
          }
          lastRowLine = line;
          try {
            builder.add(
              line.from,
              line.from,
              Decoration.line({
                class:
                  "bob-gap-row bob-gap-row--" + paint.tone,
              }),
            );
          } catch (error) {
            // Line paint is best-effort.
          }
          if (
            paint.pin &&
            caretLine !== lineNumber &&
            typeof WidgetType === "function"
          ) {
            try {
              const pinText = paint.pin;
              const widget = new (class extends WidgetType {
                constructor() {
                  super();
                  this.key = "gap-pin|" + pinText;
                }
                eq(other) {
                  return Boolean(other && other.key === this.key);
                }
                toDOM() {
                  return (
                    buildGapSectionPinElement(
                      typeof document !== "undefined"
                        ? document
                        : null,
                      pinText,
                    ) ||
                    (typeof document !== "undefined" && document
                      ? document.createElement("span")
                      : null)
                  );
                }
                ignoreEvent() {
                  return true;
                }
              })();
              const lineText = line.text || "";
              const match = /^-\s*(\*\*[^*]+\*\*)/.exec(lineText);
              if (match) {
                const boldStart =
                  line.from + match[0].indexOf("**");
                const boldEnd = boldStart + match[1].length;
                builder.add(
                  boldStart,
                  boldEnd,
                  Decoration.replace({ widget }),
                );
              }
            } catch (error) {
              // Pin paint is best-effort.
            }
          }
          const chipText = paint.pill || paint.label;
          if (chipText && typeof WidgetType === "function") {
            try {
              const tone = paint.tone;
              const chip = buildGapSectionPillElement(
                typeof document !== "undefined" ? document : null,
                { tone, text: chipText },
              );
              if (chip) {
                const key = [
                  "gap-pill",
                  tone,
                  chipText,
                  lineNumber,
                ].join("|");
                const widget = new (class extends WidgetType {
                  constructor() {
                    super();
                    this.key = key;
                  }
                  eq(other) {
                    return Boolean(other && other.key === this.key);
                  }
                  toDOM() {
                    return chip;
                  }
                  ignoreEvent() {
                    return true;
                  }
                })();
                builder.add(
                  line.to,
                  line.to,
                  Decoration.widget({ widget, side: 1 }),
                );
              }
            } catch (error) {
              // Pill paint is best-effort.
            }
          }
        } catch (error) {
          continue;
        }
      }
      // Ghost rows: one block widget after the last row (or the heading
      // when the section holds no rows yet). Decoration only — clicking
      // opens the card, never writes.
      try {
        const threshold =
          model.decoded &&
          Number.isFinite(model.decoded.thresholdMinutes)
            ? model.decoded.thresholdMinutes
            : null;
        const ghosts =
          threshold === null
            ? []
            : gapSectionGhosts(segments, threshold);
        if (ghosts.length > 0 && typeof WidgetType === "function") {
          let anchor = lastRowLine;
          if (!anchor && Number.isInteger(model.headerNumber)) {
            try {
              anchor = doc.line(model.headerNumber);
            } catch (error) {
              anchor = null;
            }
          }
          if (anchor && inRange(anchor.from)) {
            const date = model.noteDate;
            const ghostKey = ghosts
              .map((ghost) => ghost.pin + ":" + ghost.minutes)
              .join(",");
            const widget = new (class extends WidgetType {
              constructor() {
                super();
                this.key = "gap-ghosts|" + date + "|" + ghostKey;
              }
              eq(other) {
                return Boolean(other && other.key === this.key);
              }
              toDOM() {
                const host =
                  typeof document !== "undefined" && document
                    ? document.createElement("div")
                    : null;
                if (!host) {
                  return null;
                }
                host.setAttribute("class", "bob-gap-ghosts");
                for (const ghost of ghosts) {
                  try {
                    const node = buildGapSectionGhostElement(
                      typeof document !== "undefined"
                        ? document
                        : null,
                      ghost,
                      ({ pin }) =>
                        self.gapSectionOpenGhost(date, pin),
                    );
                    if (
                      node &&
                      typeof host.appendChild === "function"
                    ) {
                      host.appendChild(node);
                    }
                  } catch (error) {
                    continue;
                  }
                }
                return host;
              }
              ignoreEvent() {
                return false;
              }
            })();
            builder.add(
              anchor.to,
              anchor.to,
              Decoration.widget({ widget, side: 1, block: true }),
            );
          }
        }
      } catch (error) {
        // Ghost paint is best-effort.
      }
      return builder.finish();
    } catch (error) {
      try {
        return Decoration.none;
      } catch (inner) {
        return null;
      }
    }
  }

  refreshGapSectionEditors() {
    try {
      const refresh = ensureSnoozeMarksRefresh();
      const workspace = this.app && this.app.workspace;
      if (
        !refresh ||
        !workspace ||
        typeof workspace.getLeavesOfType !== "function"
      ) {
        return;
      }
      let leaves = [];
      try {
        leaves = workspace.getLeavesOfType("markdown") || [];
      } catch (error) {
        leaves = [];
      }
      for (const leaf of leaves) {
        try {
          const leafPath =
            leaf && leaf.view && leaf.view.file &&
            typeof leaf.view.file.path === "string"
              ? leaf.view.file.path
              : "";
          if (!leafPath || !PLAN_DAILY_PATH_RE.test(leafPath)) {
            continue;
          }
          const cm =
            leaf && leaf.view && leaf.view.editor
              ? leaf.view.editor.cm
              : null;
          if (cm && typeof cm.dispatch === "function") {
            cm.dispatch({ effects: refresh.of(null) });
          }
        } catch (error) {
          continue;
        }
      }
    } catch (error) {
      // Editor refresh is best-effort.
    }
  }
}
