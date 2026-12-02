// Pure Stats Gap Time helpers. Bob owns every total; this layer matches
// coverage num/den by date and bucket end, arranges span-bar geometry on a
// minutes axis, and shapes the Gap time family from supplied day_spans and
// gap_time. Never averages daily percentages, never treats a missing
// denominator as zero, and never invents a span.
function statsSpanIsFocus(metric) {
  try {
    return Boolean(metric && metric.kind === "span");
  } catch (error) {
    return false;
  }
}

function statsSpanCoverageMetric(report) {
  try {
    const metrics = report && Array.isArray(report.metrics) ? report.metrics : [];
    return metrics.find((metric) => metric && metric.id === "coverage" && metric.kind === "span") ||
      metrics.find((metric) => metric && metric.kind === "span" && metric.unit === "ratio") ||
      null;
  } catch (error) {
    return null;
  }
}

function statsSpanPointEnd(point) {
  const safe = point && typeof point === "object" ? point : {};
  const date = typeof safe.date === "string" ? safe.date : "";
  return typeof safe.end === "string" && safe.end ? safe.end : date;
}

function statsSpanMatchPoint(points, point) {
  try {
    const date = point && typeof point.date === "string" ? point.date : "";
    if (!date) return null;
    const end = statsSpanPointEnd(point);
    const list = Array.isArray(points) ? points : [];
    return list.find((candidate) => candidate && candidate.date === date && statsSpanPointEnd(candidate) === end) || null;
  } catch (error) {
    return null;
  }
}

function statsSpanCoveragePointFor(metric, report, point) {
  try {
    if (metric && metric.id === "coverage" && metric.kind === "span") {
      return point && typeof point === "object" ? point : null;
    }
    const coverage = statsSpanCoverageMetric(report);
    if (!coverage) return null;
    const group = (metric && metric.chart && metric.chart.group) || (report && report.range && report.range.group) || "day";
    const series = group === "day" || !group
      ? (Array.isArray(coverage.points) ? coverage.points : [])
      : (Array.isArray(coverage.points) ? coverage.points : []);
    return statsSpanMatchPoint(series, point);
  } catch (error) {
    return null;
  }
}

function statsSpanMinutes(coveragePoint) {
  try {
    const safe = coveragePoint && typeof coveragePoint === "object" ? coveragePoint : null;
    if (!safe) return { tracked: null, span: null, gaps: null, missing: true };
    const span = statsFinite(safe.den) && safe.den > 0 ? safe.den : null;
    const tracked = statsFinite(safe.num) && safe.num >= 0 ? safe.num : null;
    if (span === null) {
      return { tracked, span: null, gaps: null, missing: true };
    }
    const gaps = tracked === null ? null : Math.max(0, span - tracked);
    return { tracked, span, gaps, missing: false };
  } catch (error) {
    return { tracked: null, span: null, gaps: null, missing: true };
  }
}

function statsSpanChartValues(metric, report, points) {
  const values = [];
  try {
    const list = Array.isArray(points) ? points : [];
    for (const point of list) {
      const minutes = statsSpanMinutes(statsSpanCoveragePointFor(metric, report, point));
      if (statsFinite(minutes.span)) values.push(minutes.span);
      if (statsFinite(minutes.tracked)) values.push(minutes.tracked);
    }
  } catch (error) {
    // Domain collection is best-effort.
  }
  return values;
}

function statsSpanChartDomain(metric, report, points) {
  return statsChartDomain(statsSpanChartValues(metric, report, points), "minutes");
}

function statsSpanValueMarkSpecs(slot, point, metric, report, baseline, domain, margin, plotHeight, color) {
  const specs = [];
  try {
    const minutes = statsSpanMinutes(statsSpanCoveragePointFor(metric, report, point));
    if (!slot || minutes.missing || !statsFinite(minutes.span)) return specs;
    const hue = "bob-stats-svg-hue-" + color;
    const width = Math.max(1, slot.width);
    const provisional = point && point.provisional === true;
    const spanY = statsChartY(minutes.span, domain, margin.top, plotHeight);
    const tracked = statsFinite(minutes.tracked) ? Math.max(0, Math.min(minutes.span, minutes.tracked)) : 0;
    const trackedY = statsChartY(tracked, domain, margin.top, plotHeight);
    if (minutes.span === 0) {
      specs.push({
        tag: "line",
        attrs: {
          x1: slot.center - Math.max(1, width / 2),
          x2: slot.center + Math.max(1, width / 2),
          y1: baseline,
          y2: baseline,
          class: "bob-stats-chart-zero " + hue + (provisional ? " bob-stats-chart-today" : ""),
          "stroke-width": 2,
        },
      });
      return specs;
    }
    const gapPath = statsRoundedTerminalBarPath(slot.x, baseline, spanY, width, 4);
    if (gapPath) {
      specs.push({
        tag: "path",
        attrs: {
          d: gapPath,
          class: "bob-stats-chart-bar bob-stats-chart-bar-gap " + hue,
          "data-span": String(minutes.span),
          "data-tracked": statsFinite(minutes.tracked) ? String(minutes.tracked) : "",
        },
      });
    }
    if (tracked > 0) {
      const trackedPath = statsRoundedTerminalBarPath(slot.x, baseline, trackedY, width, tracked >= minutes.span ? 4 : 0);
      if (trackedPath) {
        specs.push({
          tag: "path",
          attrs: {
            d: trackedPath,
            class: "bob-stats-chart-bar bob-stats-chart-bar-tracked " + hue + (provisional ? " bob-stats-chart-today" : ""),
            "data-span": String(minutes.span),
            "data-tracked": String(tracked),
          },
        });
      }
    }
    if (provisional) {
      specs.push({
        tag: "rect",
        attrs: {
          x: slot.x,
          y: Math.min(baseline, spanY),
          width,
          height: Math.max(1, Math.abs(baseline - spanY)),
          class: "bob-stats-chart-today " + hue,
          fill: "none",
        },
      });
    }
  } catch (error) {
    return specs;
  }
  return specs;
}

function statsSpanTooltip(metric, point, report) {
  try {
    const safeMetric = metric && typeof metric === "object" ? metric : {};
    const safe = point && typeof point === "object" ? point : {};
    const date = statsChartSpokenDate(safe);
    const coveragePoint = statsSpanCoveragePointFor(safeMetric, report, safe);
    const minutes = statsSpanMinutes(coveragePoint);
    const coverageDisplay = coveragePoint && typeof coveragePoint.display === "string" && coveragePoint.display
      ? coveragePoint.display
      : "–";
    const gapsMetric = statsPanelMetricById(report, "gaps");
    const gapsPoint = statsSpanMatchPoint(gapsMetric && gapsMetric.points, safe);
    const gapsDisplay = gapsPoint && typeof gapsPoint.display === "string" && gapsPoint.display
      ? gapsPoint.display
      : (safeMetric.id === "gaps" && typeof safe.display === "string" ? safe.display : "–");
    const spanDisplay = coveragePoint && statsFinite(coveragePoint.den)
      ? (typeof statsPanelFormatMinutes === "function" ? statsPanelFormatMinutes(coveragePoint.den) : String(coveragePoint.den) + "m")
      : "–";
    const trackedDisplay = coveragePoint && statsFinite(coveragePoint.num)
      ? (typeof statsPanelFormatMinutes === "function" ? statsPanelFormatMinutes(coveragePoint.num) : String(coveragePoint.num) + "m")
      : "–";
    const lines = [
      date,
      "span " + spanDisplay,
      "tracked " + trackedDisplay,
      "gaps " + gapsDisplay,
      "coverage " + coverageDisplay,
    ];
    if (safe.provisional === true) lines.push("Provisional today");
    if (safe.partial === true) lines.push("Partial bucket");
    if (safe.quality && safe.quality !== "ok") {
      lines.push(String(safe.quality) + (safe.reason ? ": " + safe.reason : ""));
    } else if (safe.reason) {
      lines.push(String(safe.reason));
    }
    if (minutes.missing) lines.push("No recorded span");
    return lines.join("\n");
  } catch (error) {
    return "Gap time";
  }
}

function statsSpanHasExtension(report) {
  try {
    if (!report || typeof report !== "object") return false;
    if (report.gap_time && typeof report.gap_time === "object") return true;
    if (Object.prototype.hasOwnProperty.call(report, "day_spans")) return true;
    return false;
  } catch (error) {
    return false;
  }
}

function statsSpanRawDayBlock(report, date) {
  try {
    if (!date || typeof date !== "string") return null;
    const blocks = report && Array.isArray(report.day_spans) ? report.day_spans : [];
    return blocks.find((block) => block && typeof block === "object" && block.date === date) || null;
  } catch (error) {
    return null;
  }
}

function statsSpanDayBlock(report, date) {
  try {
    if (typeof dayRibbonSelectDaySpan === "function") {
      const selected = dayRibbonSelectDaySpan(report, date);
      if (selected) return selected;
    }
    const raw = statsSpanRawDayBlock(report, date);
    if (!raw || raw.version !== 1) return null;
    return raw;
  } catch (error) {
    return null;
  }
}

function statsSpanWorkingReport(report, extraBlock) {
  try {
    if (!extraBlock || typeof extraBlock !== "object") return report;
    const date = typeof extraBlock.date === "string" ? extraBlock.date : "";
    if (!date) return report;
    const parent = report && typeof report === "object" ? report : {};
    const blocks = Array.isArray(parent.day_spans) ? parent.day_spans.slice() : [];
    const index = blocks.findIndex((block) => block && block.date === date);
    if (index >= 0) blocks[index] = extraBlock;
    else blocks.push(extraBlock);
    return { ...parent, day_spans: blocks };
  } catch (error) {
    return report;
  }
}

function statsSpanLiveOpenGap(daySpan, nowMinute) {
  try {
    const open = statsSpanOpenGap(daySpan);
    if (!open) return null;
    const since = typeof dayRibbonMinutes === "function" ? dayRibbonMinutes(open.since) : null;
    const now = typeof dayRibbonMinutes === "function" ? dayRibbonMinutes(nowMinute) : null;
    if (since === null || now === null) return open;
    const minutes = Math.max(0, now - since);
    return { ...open, minutes, display: statsSpanFormatMinutes(minutes) };
  } catch (error) {
    return statsSpanOpenGap(daySpan);
  }
}

function statsSpanNeedsDayFetch(report, date) {
  try {
    if (!statsSpanHasExtension(report)) return false;
    if (typeof statsChartValidDay === "function" && !statsChartValidDay(date)) return false;
    if (statsSpanRawDayBlock(report, date)) return false;
    const group = (report.range && report.range.group) || "day";
    if (group !== "day") return true;
    return report.day_spans_truncated === true;
  } catch (error) {
    return false;
  }
}

function statsSpanDayFetchOptions(date) {
  return {
    range: date + ".." + date,
    group: "day",
    offset: 0,
    compare: false,
    clock: "worked",
  };
}

function statsSpanFormatMinutes(minutes) {
  try {
    if (typeof statsPanelFormatMinutes === "function") return statsPanelFormatMinutes(minutes);
    if (!statsFinite(minutes) || minutes < 0) return "–";
    const value = Math.round(minutes);
    if (value < 60) return value + "m";
    const hours = Math.floor(value / 60);
    const rest = value % 60;
    return rest ? hours + "h " + String(rest).padStart(2, "0") + "m" : hours + "h";
  } catch (error) {
    return "–";
  }
}

function statsSpanDecodeNotes(raw) {
  try {
    if (typeof dayRibbonDecodeNotes === "function") return dayRibbonDecodeNotes(raw);
    return [];
  } catch (error) {
    return [];
  }
}

function statsSpanPinFor(target) {
  try {
    if (typeof dayRibbonPinFor === "function") return dayRibbonPinFor(target) || "";
    return "";
  } catch (error) {
    return "";
  }
}

function statsSpanNotesSuffix(notes) {
  try {
    if (typeof dayRibbonNotesSuffix === "function") return dayRibbonNotesSuffix(notes);
    return "";
  } catch (error) {
    return "";
  }
}

function statsSpanRankedGaps(daySpan) {
  try {
    const segments = daySpan && Array.isArray(daySpan.segments) ? daySpan.segments : [];
    return segments
      .filter((segment) => segment && segment.kind === "gap" && statsFinite(segment.rank))
      .slice()
      .sort((a, b) => a.rank - b.rank || String(a.start || "").localeCompare(String(b.start || "")))
      .map((segment) => {
        const notes = statsSpanDecodeNotes(segment.notes);
        return {
          rank: segment.rank,
          start: typeof segment.start === "string" ? segment.start : "",
          end: typeof segment.end === "string" ? segment.end : "",
          minutes: statsFinite(segment.minutes) ? segment.minutes : null,
          display: statsSpanFormatMinutes(segment.minutes),
          fill: typeof segment.fill === "string" ? segment.fill : "",
          labelled: segment.labelled === true,
          notes,
          pin: statsSpanPinFor({ notes, start: segment.start }),
        };
      });
  } catch (error) {
    return [];
  }
}

function statsSpanOpenGap(daySpan) {
  try {
    const live = daySpan && daySpan.live && typeof daySpan.live === "object" ? daySpan.live : null;
    if (!live || (live.kind !== "open_gap" && live.kind !== "open")) return null;
    const notes = statsSpanDecodeNotes(live.notes);
    return {
      kind: "open_gap",
      since: typeof live.since === "string" ? live.since : "",
      minutes: statsFinite(live.minutes) ? live.minutes : null,
      display: daySpan.display && typeof daySpan.display.open === "string" ? daySpan.display.open : statsSpanFormatMinutes(live.minutes),
      fill: typeof live.fill === "string" ? live.fill : "",
      hint: daySpan.display && typeof daySpan.display.openHint === "string"
        ? daySpan.display.openHint
        : (daySpan.display && typeof daySpan.display.open_hint === "string" ? daySpan.display.open_hint : ""),
      notes,
      pin: statsSpanPinFor({ notes, since: live.since, start: live.since }),
    };
  } catch (error) {
    return null;
  }
}

function statsSpanByNoteRows(report) {
  try {
    const source = report && report.gap_time && Array.isArray(report.gap_time.by_note)
      ? report.gap_time.by_note
      : null;
    if (!source) return null;
    const rows = [];
    for (const row of source) {
      if (!row || typeof row !== "object") continue;
      const phrase = typeof row.phrase === "string" ? row.phrase.trim() : "";
      if (!phrase) continue;
      rows.push({
        phrase,
        count: statsFinite(row.count) ? row.count : 0,
        minutes: statsFinite(row.minutes) ? row.minutes : 0,
        display: typeof row.display === "string" && row.display
          ? row.display
          : statsSpanFormatMinutes(row.minutes || 0),
        unnoted: phrase === "unnoted",
      });
    }
    return rows.length ? rows : null;
  } catch (error) {
    return null;
  }
}

function statsSpanWarnings(daySpan, report, date) {
  const rows = [];
  const seen = new Set();
  const push = (row) => {
    if (!row) return;
    const key = String(row.path || "") + ":" + String(row.line == null ? "" : row.line) + ":" + String(row.message || "");
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };
  try {
    const warnings = daySpan && Array.isArray(daySpan.warnings) ? daySpan.warnings : [];
    for (const warning of warnings) {
      if (!warning || typeof warning !== "object") continue;
      push({
        code: typeof warning.code === "string" ? warning.code : "",
        message: typeof warning.message === "string" && warning.message ? warning.message : "Doubtful row",
        line: statsFinite(warning.line) ? warning.line : null,
        path: typeof warning.path === "string" ? warning.path : "",
      });
    }
    const health = report && report.health && report.health.homes && typeof report.health.homes === "object"
      ? report.health.homes
      : {};
    const openRows = Array.isArray(health.open_past_pomodoro_rows) ? health.open_past_pomodoro_rows : [];
    for (const row of openRows) {
      if (!row || row.date !== date) continue;
      push({
        code: "open_past_pomodoro",
        message: typeof row.time_range === "string" && row.time_range
          ? "Open past Pomodoro " + row.time_range
          : "Open past Pomodoro",
        line: statsFinite(row.line) ? row.line : null,
        path: typeof row.path === "string" ? row.path : "",
      });
    }
  } catch (error) {
    return rows;
  }
  return rows;
}

function statsSpanOverlap(daySpan, report, date) {
  try {
    const tracked = daySpan && daySpan.tracked && typeof daySpan.tracked === "object" ? daySpan.tracked : null;
    const minutes = tracked && statsFinite(tracked.overlap) ? tracked.overlap : null;
    const health = report && report.health && report.health.homes && typeof report.health.homes === "object"
      ? report.health.homes
      : {};
    const rows = (Array.isArray(health.overlaps) ? health.overlaps : []).filter((row) => row && row.date === date);
    return {
      minutes,
      display: minutes === null ? "" : statsSpanFormatMinutes(minutes),
      rows,
    };
  } catch (error) {
    return { minutes: null, display: "", rows: [] };
  }
}

function statsSpanDetailModel(report, date, localToday) {
  try {
    const block = statsSpanDayBlock(report, date);
    const raw = statsSpanRawDayBlock(report, date);
    if (raw && !block) {
      return { date, status: "unsupported", isToday: date === localToday, daySpan: null, ribbon: null, gaps: [], openGap: null, warnings: statsSpanWarnings(null, report, date), overlap: statsSpanOverlap(null, report, date) };
    }
    if (!block) {
      const warnings = statsSpanWarnings(null, report, date);
      return {
        date,
        status: warnings.length ? "warnings" : "empty",
        isToday: date === localToday,
        daySpan: null,
        ribbon: null,
        gaps: [],
        openGap: null,
        warnings,
        overlap: statsSpanOverlap(null, report, date),
      };
    }
    const daySpan = block;
    const hasSpan = Boolean(daySpan.span);
    return {
      date,
      status: hasSpan ? "ready" : (statsSpanWarnings(daySpan, report, date).length ? "warnings" : "empty"),
      isToday: date === localToday,
      daySpan,
      gaps: statsSpanRankedGaps(daySpan),
      openGap: statsSpanOpenGap(daySpan),
      warnings: statsSpanWarnings(daySpan, report, date),
      overlap: statsSpanOverlap(daySpan, report, date),
    };
  } catch (error) {
    return { date, status: "empty", isToday: false, daySpan: null, gaps: [], openGap: null, warnings: [], overlap: { minutes: null, display: "", rows: [] } };
  }
}

function statsSpanSizeRows(report) {
  try {
    const source = report && report.gap_time && Array.isArray(report.gap_time.by_size) ? report.gap_time.by_size : [];
    const defaults = [
      { key: "under_15m", label: "Under 15m" },
      { key: "15m_to_1h", label: "15m–1h" },
      { key: "1h_to_3h", label: "1–3h" },
      { key: "3h_plus", label: "3h+" },
    ];
    const byKey = new Map();
    for (const row of source) {
      if (row && typeof row.key === "string") byKey.set(row.key, row);
    }
    const rows = defaults.map((spec) => {
      const row = byKey.get(spec.key) || {};
      return {
        key: spec.key,
        label: typeof row.label === "string" && row.label ? row.label : spec.label,
        minutes: statsFinite(row.minutes) ? row.minutes : 0,
        count: statsFinite(row.count) ? row.count : 0,
        display: typeof row.display === "string" && row.display ? row.display : statsSpanFormatMinutes(row.minutes || 0),
      };
    });
    const max = rows.reduce((high, row) => Math.max(high, row.minutes), 0);
    return rows.map((row) => ({ ...row, share: max > 0 ? row.minutes / max : 0 }));
  } catch (error) {
    return [];
  }
}

function statsSpanHourCells(report) {
  try {
    const source = report && report.gap_time && Array.isArray(report.gap_time.by_hour) ? report.gap_time.by_hour : [];
    const byHour = new Map();
    for (const row of source) {
      if (row && statsFinite(row.hour)) byHour.set(Number(row.hour), row);
    }
    const cells = [];
    for (let hour = 0; hour < 24; hour += 1) {
      const row = byHour.get(hour) || null;
      const coverageBp = row && statsFinite(row.coverage_bp) ? row.coverage_bp : null;
      const display = row && row.display && typeof row.display === "object" ? row.display : {};
      const observed = Boolean(row) && coverageBp !== null;
      cells.push({
        hour,
        label: String(hour).padStart(2, "0"),
        tracked: row && statsFinite(row.tracked) ? row.tracked : 0,
        gaps: row && statsFinite(row.gaps) ? row.gaps : 0,
        coverageBp,
        observed,
        display: {
          tracked: typeof display.tracked === "string" ? display.tracked : "0m",
          gaps: typeof display.gaps === "string" ? display.gaps : "0m",
          coverage: typeof display.coverage === "string" ? display.coverage : "–",
        },
        tint: observed ? Math.max(0, Math.min(1, coverageBp / 10000)) : null,
      });
    }
    return cells;
  } catch (error) {
    return [];
  }
}

function statsSpanHourLabel(cell) {
  try {
    const hour = cell && statsFinite(cell.hour) ? cell.hour : 0;
    const next = String((hour + 1) % 24).padStart(2, "0");
    const start = String(hour).padStart(2, "0");
    const coverage = cell && cell.display ? cell.display.coverage : "–";
    const tracked = cell && cell.display ? cell.display.tracked : "–";
    const gaps = cell && cell.display ? cell.display.gaps : "–";
    if (!cell || cell.observed !== true) {
      return start + "–" + next + " · unobserved · coverage " + coverage;
    }
    return start + "–" + next + " · tracked " + tracked + " · gaps " + gaps + " · coverage " + coverage;
  } catch (error) {
    return "Hour";
  }
}

function statsSpanDailyPath(date, hint) {
  try {
    if (hint && typeof hint.path === "string" && hint.path.trim()) return hint.path.trim();
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
    return date.slice(0, 4) + "/" + date.replace(/-/g, "") + ".md";
  } catch (error) {
    return "";
  }
}
