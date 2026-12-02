// Gap time family for Stats: selected-day detail, copy fills, size
// buckets, and the hour heatmap. Window panels always read the parent
// report's gap_time; day detail uses the supplied (or drill-fetched)
// day_spans block. Copy chips fire only for today's nonempty fill.
// Never invents a span, never averages daily percentages.
function statsSpanCopyVia(plugin, text) {
  try {
    const payload = typeof text === "string" ? text : "";
    if (!payload) return Promise.resolve({ ok: false, reason: "empty" });
    const api = plugin && plugin.api;
    const copier = api && api.copyChips && typeof api.copyChips.copy === "function" ? api.copyChips : null;
    if (copier) {
      try {
        const result = copier.copy(payload);
        if (result && typeof result.then === "function") return result;
        return Promise.resolve(result && result.ok === false ? result : { ok: true });
      } catch (error) {
        // Fall through to the clipboard below.
      }
    }
    const nav = typeof navigator !== "undefined" ? navigator : null;
    const clipboard = nav && nav.clipboard && typeof nav.clipboard.writeText === "function" ? nav.clipboard : null;
    if (clipboard) {
      return clipboard.writeText(payload).then(() => ({ ok: true }), () => ({ ok: false, reason: "unavailable" }));
    }
    return Promise.resolve({ ok: false, reason: "unavailable" });
  } catch (error) {
    return Promise.resolve({ ok: false, reason: "copy failed" });
  }
}

function statsSpanFlashCopied(anchor, label) {
  try {
    if (!anchor || !anchor.setAttribute) return;
    const previous = anchor.getAttribute("data-stats-span-copied") || "";
    anchor.setAttribute("data-stats-span-copied", "true");
    const original = anchor.textContent;
    if (label) anchor.textContent = label;
    const later = typeof window !== "undefined" && typeof window.setTimeout === "function"
      ? window.setTimeout.bind(window)
      : (typeof setTimeout === "function" ? setTimeout : null);
    if (!later) return;
    later(() => {
      try {
        if (label && anchor.textContent === label) anchor.textContent = original;
        if (previous) anchor.setAttribute("data-stats-span-copied", previous);
        else if (anchor.removeAttribute) anchor.removeAttribute("data-stats-span-copied");
      } catch (error) {
        // Flash cleanup is best-effort.
      }
    }, 1200);
  } catch (error) {
    // Flash is best-effort.
  }
}

class BobLedgerToolsStatsSpanMixin {
  statsPanelSpan(doc, view, report, metric, section) {
    try {
      if (!doc || !section) return false;
      section.appendChild(this.statsPanelTitle(doc, "Gap time"));
      const working = this.statsSpanReportForView(view, report);
      if (!statsSpanHasExtension(working)) {
        section.appendChild(this.statsPanelNote(doc, "Update bob for Gap Time."));
        return true;
      }
      this.statsPanelSpanDay(doc, view, working, metric, section);
      this.statsPanelSpanSizes(doc, working, section);
      this.statsPanelSpanHours(doc, working, section);
      this.statsPanelSpanTopGaps(doc, view, working, section);
      this.statsPanelSpanByNote(doc, working, section);
      return true;
    } catch (error) {
      return false;
    }
  }

  statsSpanReportForView(view, report) {
    try {
      const extra = view && view.spanDayBlocks && typeof view.spanDayBlocks === "object"
        ? view.spanDayBlocks[this.statsPanelCursorDay(view)]
        : null;
      if (!extra || extra.missing === true) return report;
      return statsSpanWorkingReport(report, extra);
    } catch (error) {
      return report;
    }
  }

  statsPanelSpanSelectedDate(view, report, metric) {
    try {
      const state = this.statsViewStateFor(view && view.sourcePath);
      const cursor = this.statsPanelCursorDay(view);
      if (cursor) return cursor;
      const points = typeof statsChartDailyPoints === "function"
        ? statsChartDailyPoints(metric, report)
        : (metric && Array.isArray(metric.points) ? metric.points : []);
      if (state && state.pinnedDay) return state.pinnedDay;
      return points.length && points[points.length - 1] && points[points.length - 1].date
        ? points[points.length - 1].date
        : (report && report.today) || "";
    } catch (error) {
      return "";
    }
  }

  statsPanelSpanDay(doc, view, report, metric, section) {
    const wrap = statsEl(doc, "div", { class: "bob-stats-panel-group bob-stats-span-day" });
    wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-panel-heading" }, "Selected day"));
    const date = this.statsPanelSpanSelectedDate(view, report, metric);
    const today = report && typeof report.today === "string" ? report.today : (typeof this.dayRibbonLocalToday === "function" ? this.dayRibbonLocalToday() : "");
    const fetching = view && view.spanFetch && view.spanFetch.date === date && view.spanFetch.status === "loading";
    if (fetching) {
      wrap.appendChild(this.statsPanelNote(doc, "Loading day span…"));
      section.appendChild(wrap);
      return wrap;
    }
    const missingCached = view && view.spanDayBlocks && view.spanDayBlocks[date] && view.spanDayBlocks[date].missing === true;
    const detail = statsSpanDetailModel(report, date, today);
    if (detail.status === "unsupported") {
      wrap.appendChild(this.statsPanelNote(doc, "This Bob version does not include a usable day span."));
      section.appendChild(wrap);
      return wrap;
    }
    if (!date) {
      wrap.appendChild(this.statsPanelNote(doc, "No day is selected."));
      section.appendChild(wrap);
      return wrap;
    }
    const heading = statsEl(doc, "div", { class: "bob-stats-span-day-title" }, date + (detail.isToday ? " · today" : ""));
    wrap.appendChild(heading);
    if (detail.status === "empty" || !detail.daySpan) {
      wrap.appendChild(this.statsPanelNote(doc, missingCached
        ? "No recorded span on this day."
        : "No recorded span on this day."));
      this.statsPanelSpanWarnings(doc, view, detail, wrap);
      section.appendChild(wrap);
      return wrap;
    }
    const daySpan = detail.daySpan;
    const display = daySpan.display && typeof daySpan.display === "object" ? daySpan.display : {};
    const summary = typeof display.summary === "string" && display.summary
      ? display.summary
      : [
        display.span ? "span " + display.span : "",
        display.tracked ? "tracked " + display.tracked : "",
        display.gaps ? "gaps " + display.gaps : "",
        display.coverage ? "coverage " + display.coverage : "",
      ].filter(Boolean).join(" · ");
    if (summary) wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-span-summary" }, summary));
    const nowMinute = typeof this.dayRibbonNowMinute === "function" ? this.dayRibbonNowMinute() : "";
    const openGap = detail.isToday ? statsSpanLiveOpenGap(daySpan, nowMinute) : statsSpanOpenGap(daySpan);
    this.statsPanelSpanGaps(doc, view, detail, openGap, wrap);
    if (openGap) this.statsPanelSpanOpenGap(doc, view, detail, openGap, wrap);
    this.statsPanelSpanWarnings(doc, view, detail, wrap);
    const overlap = detail.overlap;
    if (overlap && statsFinite(overlap.minutes) && overlap.minutes > 0) {
      wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-span-overlap" },
        "Overlap " + (overlap.display || statsSpanFormatMinutes(overlap.minutes)) + " (diagnostic)"));
    }
    const open = statsEl(doc, "button", {
      class: "bob-stats-chip",
      type: "button",
      "data-stats-focus-key": "open-daily-note",
    }, "Open daily note");
    open.addEventListener("click", (event) => {
      if (typeof this.statsOpenDailyNote === "function") this.statsOpenDailyNote(view, date, event);
    });
    wrap.appendChild(open);
    section.appendChild(wrap);
    return wrap;
  }

  statsPanelSpanCopyButton(doc, view, fill, label, focusKey) {
    const button = statsEl(doc, "button", {
      class: "bob-stats-chip bob-stats-span-copy",
      type: "button",
      "data-stats-focus-key": focusKey,
      "data-stats-span-fill": fill,
      title: fill,
    }, label);
    button.addEventListener("click", (event) => {
      if (event && event.preventDefault) event.preventDefault();
      if (event && event.stopPropagation) event.stopPropagation();
      statsSpanCopyVia(this, fill).then((result) => {
        if (result && result.ok === true) statsSpanFlashCopied(button, "Copied ✓");
      });
    });
    return button;
  }

  statsSpanGapNotesChipsVisible() {
    try {
      const cache = this.gapNotesSupport;
      if (cache && cache.checked === true && cache.supported === false) return false;
      return true;
    } catch (error) {
      return true;
    }
  }

  statsPanelSpanNoteChip(doc, view, target, host, focusKey) {
    try {
      if (!host || !this.statsSpanGapNotesChipsVisible()) return;
      const date = target && typeof target.date === "string" ? target.date : "";
      const pin = target && typeof target.pin === "string" ? target.pin : "";
      if (!date || !pin) return;
      const notes = target && Array.isArray(target.notes) ? target.notes : [];
      const editing = notes.some((note) => note && typeof note.text === "string" && note.text.trim());
      const kind = editing ? "edit" : "add";
      const button = statsEl(doc, "button", {
        class: "bob-stats-chip bob-stats-span-note",
        type: "button",
        "data-stats-focus-key": focusKey,
        "data-stats-span-note": kind,
        "data-stats-span-pin": pin,
      }, editing ? "Edit note" : "Add note");
      button.addEventListener("click", (event) => {
        if (event && event.preventDefault) event.preventDefault();
        if (event && event.stopPropagation) event.stopPropagation();
        if (typeof this.gapNotesOpen === "function") this.gapNotesOpen({ date, pin });
      });
      host.appendChild(button);
    } catch (error) {
      // Note chips are best-effort.
    }
  }

  statsPanelSpanGaps(doc, view, detail, openGap, wrap) {
    const gaps = Array.isArray(detail.gaps) ? detail.gaps : [];
    if (!gaps.length && !openGap) {
      wrap.appendChild(this.statsPanelNote(doc, "No numbered gaps on this day."));
      return;
    }
    const list = statsEl(doc, "ul", { class: "bob-stats-span-gaps", "aria-label": "Ranked gaps" });
    for (const gap of gaps) {
      const item = statsEl(doc, "li", { class: "bob-stats-span-gap" });
      const rank = statsFinite(gap.rank) ? "~" + gap.rank + " " : "";
      const range = (gap.start || "") + (gap.end ? "–" + gap.end : "");
      const notes = typeof statsSpanNotesSuffix === "function" ? statsSpanNotesSuffix(gap.notes) : "";
      item.appendChild(statsEl(doc, "span", { class: "bob-stats-span-gap-text" },
        rank + range + (gap.display ? " · " + gap.display : "") + notes));
      if (detail.isToday && gap.fill) {
        item.appendChild(this.statsPanelSpanCopyButton(doc, view, gap.fill, "Copy fill", "span-copy-" + gap.rank));
      }
      this.statsPanelSpanNoteChip(doc, view, {
        date: detail.date,
        pin: gap.pin,
        notes: gap.notes,
      }, item, "span-note-" + gap.rank);
      list.appendChild(item);
    }
    wrap.appendChild(list);
  }

  statsPanelSpanOpenGap(doc, view, detail, openGap, wrap) {
    const row = statsEl(doc, "div", {
      class: "bob-stats-span-open",
      "data-stats-span-open-gap": "true",
    });
    const minutes = statsEl(doc, "span", {
      class: "bob-stats-span-open-minutes",
      "data-stats-span-open-minutes": "true",
    }, openGap.display || statsSpanFormatMinutes(openGap.minutes));
    const notes = typeof statsSpanNotesSuffix === "function" ? statsSpanNotesSuffix(openGap.notes) : "";
    row.appendChild(statsEl(doc, "span", { class: "bob-stats-span-open-label" },
      "Open gap since " + (openGap.since || "now") + " · "));
    row.appendChild(minutes);
    if (openGap.hint) row.appendChild(statsEl(doc, "span", { class: "bob-stats-span-open-hint" }, " · " + openGap.hint));
    if (notes) row.appendChild(statsEl(doc, "span", { class: "bob-stats-span-gap-note" }, notes));
    if (detail.isToday && openGap.fill) {
      row.appendChild(this.statsPanelSpanCopyButton(doc, view, openGap.fill, "Copy fill", "span-copy-open"));
    }
    this.statsPanelSpanNoteChip(doc, view, {
      date: detail.date,
      pin: openGap.pin,
      notes: openGap.notes,
    }, row, "span-note-open");
    wrap.appendChild(row);
  }

  statsPanelSpanWarnings(doc, view, detail, wrap) {
    const warnings = Array.isArray(detail.warnings) ? detail.warnings : [];
    if (!warnings.length) return;
    const list = statsEl(doc, "ul", { class: "bob-stats-span-warnings", "aria-label": "Span warnings" });
    for (const warning of warnings) {
      const item = statsEl(doc, "li", { class: "bob-stats-span-warning" }, warning.message || "Doubtful row");
      if (warning.path || statsFinite(warning.line)) {
        item.setAttribute("title", [warning.path, warning.line ? "line " + warning.line : ""].filter(Boolean).join(" · "));
      }
      list.appendChild(item);
    }
    wrap.appendChild(list);
  }

  statsPanelSpanSizes(doc, report, section) {
    const rows = statsSpanSizeRows(report);
    const wrap = statsEl(doc, "div", { class: "bob-stats-panel-group bob-stats-span-sizes" });
    wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-panel-heading" }, "Gaps by size"));
    if (!rows.length) {
      wrap.appendChild(this.statsPanelNote(doc, "No size breakdown is in this report."));
      section.appendChild(wrap);
      return wrap;
    }
    const list = statsEl(doc, "ul", { class: "bob-stats-panel-bars", "aria-label": "Gaps by size" });
    for (const row of rows) {
      const item = statsEl(doc, "li", { class: "bob-stats-panel-bar-row" });
      const track = statsEl(doc, "span", { class: "bob-stats-panel-bar-track", "aria-hidden": "true" });
      const fill = statsEl(doc, "span", { class: "bob-stats-panel-bar-fill bob-stats-svg-hue-gray", "aria-hidden": "true" });
      const width = row.share > 0 ? Math.max(4, Math.round(row.share * 100)) : 0;
      try { fill.setAttribute("style", "width: " + width + "%"); } catch (error) {}
      track.appendChild(fill);
      item.appendChild(track);
      item.appendChild(statsEl(doc, "span", { class: "bob-stats-panel-bar-text" },
        row.label + " — " + row.display + (row.count ? " · " + row.count : "")));
      list.appendChild(item);
    }
    wrap.appendChild(list);
    section.appendChild(wrap);
    return wrap;
  }

  statsPanelSpanHours(doc, report, section) {
    const cells = statsSpanHourCells(report);
    const wrap = statsEl(doc, "div", { class: "bob-stats-panel-group bob-stats-span-hours" });
    wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-panel-heading" }, "Coverage by hour"));
    if (!cells.length) {
      wrap.appendChild(this.statsPanelNote(doc, "No hour breakdown is in this report."));
      section.appendChild(wrap);
      return wrap;
    }
    const grid = statsEl(doc, "div", { class: "bob-stats-span-hour-grid", role: "list", "aria-label": "Coverage by hour of day" });
    for (const cell of cells) {
      const node = statsEl(doc, "div", {
        class: "bob-stats-span-hour" + (cell.observed ? " bob-stats-span-hour-observed" : " bob-stats-span-hour-unobserved"),
        role: "listitem",
        title: statsSpanHourLabel(cell),
        "aria-label": statsSpanHourLabel(cell),
        "data-hour": String(cell.hour),
        "data-observed": cell.observed ? "true" : "false",
      }, cell.label);
      if (cell.observed && statsFinite(cell.tint)) {
        try {
          node.setAttribute("style", "--bob-stats-span-hour-tint: " + Math.round(cell.tint * 100) + "%");
        } catch (error) {
          // Tint is best-effort.
        }
      }
      grid.appendChild(node);
    }
    wrap.appendChild(grid);
    section.appendChild(wrap);
    return wrap;
  }

  statsPanelSpanTopGaps(doc, view, report, section) {
    const source = report && report.gap_time && Array.isArray(report.gap_time.top_gaps) ? report.gap_time.top_gaps : [];
    const wrap = statsEl(doc, "div", { class: "bob-stats-panel-group bob-stats-span-top" });
    wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-panel-heading" }, "Largest gaps"));
    if (!source.length) {
      wrap.appendChild(this.statsPanelNote(doc, "No ranked window gaps are in this report."));
      section.appendChild(wrap);
      return wrap;
    }
    const list = statsEl(doc, "ul", { class: "bob-stats-span-top-list", "aria-label": "Largest gaps in this window" });
    for (const row of source.slice(0, 8)) {
      if (!row || typeof row !== "object") continue;
      const date = typeof row.date === "string" ? row.date : "";
      const range = (row.start || "") + (row.end ? "–" + row.end : "");
      const display = typeof row.display === "string" && row.display ? row.display : statsSpanFormatMinutes(row.minutes);
      const notes = typeof statsSpanDecodeNotes === "function" ? statsSpanDecodeNotes(row.notes) : [];
      const suffix = typeof statsSpanNotesSuffix === "function" ? statsSpanNotesSuffix(notes) : "";
      const pin = typeof statsSpanPinFor === "function"
        ? statsSpanPinFor({ notes, start: row.start })
        : "";
      const item = this.statsPanelDayCell(doc, view, report, {
        date,
        className: "bob-stats-span-top-row",
        focusKey: "span-top:" + date + ":" + (row.start || ""),
        label: date + " " + range + " " + display + suffix,
        text: date + " · " + range + " · " + display + suffix,
        innerClass: "bob-stats-span-top-text",
      });
      this.statsPanelSpanNoteChip(doc, view, { date, pin, notes }, item, "span-top-note:" + date + ":" + (row.start || ""));
      list.appendChild(item);
    }
    wrap.appendChild(list);
    section.appendChild(wrap);
    return wrap;
  }

  statsPanelSpanByNote(doc, report, section) {
    try {
      const rows = typeof statsSpanByNoteRows === "function" ? statsSpanByNoteRows(report) : null;
      if (!rows) return null;
      const wrap = statsEl(doc, "div", { class: "bob-stats-panel-group bob-stats-span-by-note" });
      wrap.appendChild(statsEl(doc, "div", { class: "bob-stats-panel-heading" }, "Where the gaps went"));
      const list = statsEl(doc, "ul", { class: "bob-stats-span-by-note-list", "aria-label": "Where the gaps went" });
      for (const row of rows) {
        const item = statsEl(doc, "li", {
          class: "bob-stats-span-by-note-row" + (row.unnoted ? " bob-stats-span-by-note-unnoted" : ""),
        }, row.phrase + " — " + row.display + (row.count ? " · " + row.count : ""));
        list.appendChild(item);
      }
      wrap.appendChild(list);
      section.appendChild(wrap);
      return wrap;
    } catch (error) {
      return null;
    }
  }
}
