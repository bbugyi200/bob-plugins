// Gap Time's period-only When model. Bob owns every value and spoken
// display; this layer validates capability and adapts producer rows to the
// shared day-ribbon painter without rebuilding ledger facts.
function periodStripWhenAxisMinute(value) {
  return Number.isInteger(value) && value >= 0 && value <= 1440 ? value : null;
}

function periodStripWhenRootHues(report, context) {
  try {
    const series = report && report.charts && report.charts.roots && Array.isArray(report.charts.roots.series)
      ? report.charts.roots.series : [];
    const roots = typeof periodStripChartSeries === "function"
      ? periodStripChartSeries(report, series, "roots", context && context.themeHueFor)
      : [];
    const hues = new Map();
    for (const root of roots) {
      if (!root || root.kind !== "root" || !root.hue) continue;
      hues.set(String(root.key), root.hue);
      if (root.label) hues.set(String(root.label), root.hue);
    }
    return hues;
  } catch (error) {
    return new Map();
  }
}

function periodStripWhenAdaptDaySpan(daySpan, rootHues) {
  if (!daySpan || typeof daySpan !== "object") return null;
  const source = Array.isArray(daySpan.segments) ? daySpan.segments : [];
  const segments = source.map((segment) => {
    if (!segment || typeof segment !== "object") return segment;
    if (typeof segment.hue === "string" && segment.hue) return segment;
    const root = typeof segment.root === "string" ? segment.root : "";
    const hue = rootHues && (rootHues.get(root) || rootHues.get(root.replace(/\\/g, "/")));
    return hue ? { ...segment, hue } : segment;
  });
  return { ...daySpan, segments };
}

function periodStripWhenLiveAxisEnd(axis, rows, today, liveMinute) {
  let end = axis.end;
  if (!today || !liveMinute || typeof dayRibbonMinutes !== "function") return end;
  const now = dayRibbonMinutes(liveMinute);
  if (now === null || now <= end) return end;
  const hasTodayLive = rows.some((row) => row && row.date === today && row.ribbon && row.ribbon.present &&
    row.ribbon.isToday && row.ribbon.live);
  if (!hasTodayLive) return end;
  return Math.min(1440, Math.ceil(now / 60) * 60);
}

function periodStripWhenModel(report, kind, context) {
  const safe = context && typeof context === "object" ? context : {};
  const when = report && report.charts && report.charts.when && typeof report.charts.when === "object"
    ? report.charts.when : null;
  if (!when) return { available: false, kind: "", rows: [], columns: [] };
  if (kind === "week" && when.kind === "weave" && Array.isArray(when.rows) && when.rows.length === 7) {
    const rawStart = periodStripWhenAxisMinute(when.axis && when.axis.start);
    const rawEnd = periodStripWhenAxisMinute(when.axis && when.axis.end);
    if (rawStart === null || rawEnd === null || rawEnd <= rawStart || rawStart % 60 !== 0 || rawEnd % 60 !== 0 || rawEnd - rawStart < 360) {
      return { available: false, kind: "", rows: [], columns: [] };
    }
    if (when.rows.some((row) => !row || typeof row !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.date || "")) || typeof row.path !== "string")) {
      return { available: false, kind: "", rows: [], columns: [] };
    }
    const rootHues = periodStripWhenRootHues(report, safe);
    const today = typeof safe.localToday === "string" ? safe.localToday : "";
    const rows = when.rows.map((row) => {
      const daySpan = periodStripWhenAdaptDaySpan(row.day_span, rootHues);
      const ribbon = daySpan && typeof dayRibbonBuild === "function"
        ? dayRibbonBuild({ day_spans: [daySpan] }, row.date, {
          localToday: today,
          fetchedAt: safe.fetchedAt,
          liveMinuteOverride: row.date === today ? safe.liveMinute : "",
        })
        : { present: false, daySpan: null, isToday: row.date === today, reason: "absent" };
      const display = row.display && typeof row.display === "object" ? row.display : {};
      return {
        ...row,
        id: row.date,
        kind: "day",
        label: typeof row.label === "string" && row.label ? row.label : row.date,
        state: typeof row.state === "string" ? row.state : "none",
        quality: typeof row.quality === "string" ? row.quality : (daySpan && daySpan.quality) || "ok",
        coverageDisplay: typeof display.coverage === "string" ? display.coverage : "–",
        summary: daySpan && daySpan.display && daySpan.display.summary || "",
        ribbon,
        metric: "gaps",
      };
    });
    const axis = { start: rawStart, end: periodStripWhenLiveAxisEnd({ start: rawStart, end: rawEnd }, rows, today, safe.liveMinute) };
    const hours = [];
    for (let minute = axis.start; minute <= axis.end; minute += 60) hours.push(minute);
    return { available: true, kind: "weave", axis, rows, columns: [], hours, today, liveMinute: safe.liveMinute || "" };
  }
  if (["quarter", "year", "all"].includes(kind) && when.kind === "spans" && Array.isArray(when.columns)) {
    const columns = when.columns.filter((column) => column && typeof column === "object" &&
      typeof column.id === "string" && typeof column.path === "string").map((column) => {
      const display = column.display && typeof column.display === "object" ? column.display : {};
      const span = typeof column.span === "number" && Number.isFinite(column.span) && column.span >= 0 ? column.span : null;
      const tracked = typeof column.tracked === "number" && Number.isFinite(column.tracked) && column.tracked >= 0 ? column.tracked : null;
      const gaps = typeof column.gaps === "number" && Number.isFinite(column.gaps) && column.gaps >= 0 ? column.gaps : null;
      const valid = column.state !== "future" && span !== null && tracked !== null && gaps !== null;
      const current = column.so_far === true || column.state === "current";
      const quality = typeof column.quality === "string" ? column.quality : "";
      const label = typeof column.label === "string" && column.label ? column.label : column.id;
      const parts = [label, "span " + (display.span || "–"), "tracked " + (display.tracked || "–"),
        "gaps " + (display.gaps || "–"), "coverage " + (display.coverage || "–")];
      if (current) parts.push("so far");
      if (quality && quality !== "ok") parts.push(quality);
      return {
        ...column,
        kind: typeof column.kind === "string" ? column.kind : (kind === "all" ? "quarter" : "week"),
        label,
        display: { tracked: typeof display.tracked === "string" ? display.tracked : "–", gaps: typeof display.gaps === "string" ? display.gaps : "–", span: typeof display.span === "string" ? display.span : "–", coverage: typeof display.coverage === "string" ? display.coverage : "–" },
        spanValue: valid ? span : null,
        trackedValue: valid ? tracked : null,
        gapsValue: valid ? gaps : null,
        current,
        missing: column.state !== "future" && !valid,
        ariaLabel: parts.join(" · "),
        tooltip: parts.join("\n"),
        metric: "gaps",
      };
    });
    const tallestSpan = columns.reduce((max, column) => Math.max(max, column.spanValue || 0), 0);
    return { available: true, kind: "spans", rows: [], columns, tallestSpan, groups: Array.isArray(when.groups) ? when.groups : [] };
  }
  return { available: false, kind: "", rows: [], columns: [] };
}
