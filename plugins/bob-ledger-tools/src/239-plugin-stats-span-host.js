// Stats Gap Time host: drill-down D..D fetch, cache, live open-gap tick,
// and disposal. Mixins cannot override host methods, so this fragment
// patches prototypes the same way period-strip-when-runtime.js does.
// Fetch never loops: a view-local cache records the selected day before
// the follow-up paint. Ticks move only the open-gap copy from as_of.
function statsSpanViewIsShown(view) {
  try {
    if (!view || !view.el) return false;
    if (typeof statsBlockViewIsShown === "function") return statsBlockViewIsShown(view);
    return true;
  } catch (error) {
    return Boolean(view && view.el);
  }
}

function statsSpanFocusMetric(plugin, view, report) {
  try {
    const state = plugin.statsViewStateFor(view && view.sourcePath);
    const metrics = (report && report.metrics) || [];
    return metrics.find((metric) => metric && metric.id === state.focus) || null;
  } catch (error) {
    return null;
  }
}

BobLedgerToolsStatsSpanMixin.prototype.statsSpanSelectedDate = function (view, report) {
  try {
    const metric = statsSpanFocusMetric(this, view, report);
    if (typeof this.statsPanelSpanSelectedDate === "function") {
      return this.statsPanelSpanSelectedDate(view, report, metric);
    }
    return this.statsPanelCursorDay(view) || (report && report.today) || "";
  } catch (error) {
    return "";
  }
};

BobLedgerToolsStatsSpanMixin.prototype.statsSpanRepaint = function (view, focusKey) {
  try {
    if (!view || view.spanRepainting) return;
    view.spanRepainting = true;
    try {
      if (typeof this.statsRenderLocally === "function") this.statsRenderLocally(view, focusKey || "span-day");
    } finally {
      view.spanRepainting = false;
    }
  } catch (error) {
    try { view.spanRepainting = false; } catch (inner) {}
  }
};

BobLedgerToolsStatsSpanMixin.prototype.statsSpanAfterPaint = function (view, report) {
  try {
    if (!view || !report || view.spanRepainting) return;
    const metric = statsSpanFocusMetric(this, view, report);
    if (!statsSpanIsFocus(metric)) return;
    const date = this.statsSpanSelectedDate(view, report);
    if (!date) return;
    if (view.spanDayBlocks && view.spanDayBlocks[date]) return;
    if (!statsSpanNeedsDayFetch(report, date)) return;
    if (view.spanFetch && view.spanFetch.date === date && (view.spanFetch.status === "loading" || view.spanFetch.status === "done")) {
      return;
    }
    const options = statsSpanDayFetchOptions(date);
    const request = typeof statsRequestFor === "function" ? statsRequestFor(options) : null;
    if (request && typeof this.statsCacheGet === "function") {
      const cached = this.statsCacheGet(request.key);
      if (cached && cached.report) {
        this.statsSpanRememberDay(view, date, cached.report);
        this.statsSpanRepaint(view, "span-day");
        return;
      }
    }
    if (typeof this.apiStatsFetch !== "function") return;
    view.spanFetch = { date, status: "loading" };
    const flight = this.apiStatsFetch(options);
    Promise.resolve(flight).then((result) => {
      try {
        if (!view.spanFetch || view.spanFetch.date !== date) return;
        this.statsSpanRememberDay(view, date, result && result.report);
        view.spanFetch.status = "done";
        this.statsSpanRepaint(view, "span-day");
      } catch (error) {
        try { view.spanFetch = { date, status: "done" }; } catch (inner) {}
      }
    }, () => {
      try {
        if (!view.spanDayBlocks) view.spanDayBlocks = {};
        view.spanDayBlocks[date] = { date, missing: true };
        view.spanFetch = { date, status: "done" };
      } catch (error) {
        // Negative cache is best-effort.
      }
    });
  } catch (error) {
    // After-paint fetch is best-effort.
  }
};

BobLedgerToolsStatsSpanMixin.prototype.statsSpanRememberDay = function (view, date, dayReport) {
  try {
    if (!view.spanDayBlocks) view.spanDayBlocks = {};
    const raw = statsSpanRawDayBlock(dayReport, date);
    if (raw && raw.version !== 1) {
      view.spanDayBlocks[date] = raw;
      return;
    }
    if (raw) {
      view.spanDayBlocks[date] = raw;
      return;
    }
    view.spanDayBlocks[date] = { date, missing: true };
  } catch (error) {
    try { view.spanDayBlocks[date] = { date, missing: true }; } catch (inner) {}
  }
};

BobLedgerToolsStatsSpanMixin.prototype.statsSpanHasLiveOpenGap = function (view) {
  try {
    if (!statsSpanViewIsShown(view)) return false;
    const report = view && view.report;
    const metric = statsSpanFocusMetric(this, view, report);
    if (!statsSpanIsFocus(metric)) return false;
    const today = typeof this.dayRibbonLocalToday === "function" ? this.dayRibbonLocalToday() : "";
    if (!today || (report && report.today && report.today !== today)) return false;
    const working = typeof this.statsSpanReportForView === "function" ? this.statsSpanReportForView(view, report) : report;
    const detail = statsSpanDetailModel(working, today, today);
    return Boolean(detail && detail.openGap);
  } catch (error) {
    return false;
  }
};

// Live-record and tick live on DayRibbonMixin so isolated ribbon tests
// keep the shared timer patch, matching period-strip-when-runtime.js.
BobLedgerToolsDayRibbonMixin.prototype.statsSpanHasLiveRecord = function () {
  try {
    const views = this.statsBlockViews;
    if (!views || typeof views[Symbol.iterator] !== "function") return false;
    return Array.from(views).some((view) => this.statsSpanHasLiveOpenGap(view));
  } catch (error) {
    return false;
  }
};

BobLedgerToolsDayRibbonMixin.prototype.statsSpanTickOnce = function () {
  try {
    const today = typeof this.dayRibbonLocalToday === "function" ? this.dayRibbonLocalToday() : "";
    if (this.statsSpanLastToday && today && this.statsSpanLastToday !== today) {
      this.statsSpanLastToday = today;
      return;
    }
    if (today) this.statsSpanLastToday = today;
    if (!this.statsSpanHasLiveRecord()) return;
    const minute = typeof this.dayRibbonNowMinute === "function" ? this.dayRibbonNowMinute() : "";
    if (!minute) return;
    const views = this.statsBlockViews;
    if (!views || typeof views[Symbol.iterator] !== "function") return;
    for (const view of Array.from(views)) {
      try {
        if (!this.statsSpanHasLiveOpenGap(view)) continue;
        view.spanLiveMinute = minute;
        const working = this.statsSpanReportForView(view, view.report);
        const detail = statsSpanDetailModel(working, today, today);
        const live = statsSpanLiveOpenGap(detail && detail.daySpan, minute);
        const root = view.el;
        const node = root && typeof root.querySelector === "function"
          ? root.querySelector("[data-stats-span-open-minutes]")
          : null;
        if (node && live) node.textContent = live.display || statsSpanFormatMinutes(live.minutes);
      } catch (error) {
        // One stale Stats view never breaks the others.
      }
    }
  } catch (error) {
    // A Stats tick never interrupts the Day ribbon scheduler.
  }
};

BobLedgerToolsStatsSpanMixin.prototype.statsSpanReleaseView = function (view) {
  try {
    if (!view) return;
    view.spanDayBlocks = null;
    view.spanFetch = null;
    view.spanLiveMinute = null;
  } catch (error) {
    // Release is best-effort.
  }
};

const statsRenderResultBeforeSpan = BobLedgerToolsStatsBlockMixin.prototype.renderStatsResult;
BobLedgerToolsStatsBlockMixin.prototype.renderStatsResult = function (view, result) {
  statsRenderResultBeforeSpan.call(this, view, result);
  try {
    this.statsSpanAfterPaint(view, result && result.report);
  } catch (error) {
    // After-paint fetch is best-effort.
  }
  try {
    if (typeof this.dayRibbonEnsureTick === "function") this.dayRibbonEnsureTick();
  } catch (error) {
    // Tick scheduling is best-effort.
  }
};

const teardownStatsBlockBeforeSpan = BobLedgerToolsStatsBlockMixin.prototype.teardownStatsBlock;
BobLedgerToolsStatsBlockMixin.prototype.teardownStatsBlock = function () {
  try {
    if (this.statsBlockViews instanceof Set) {
      for (const view of this.statsBlockViews) this.statsSpanReleaseView(view);
    }
  } catch (error) {
    // Span cache cleanup is best-effort.
  }
  return teardownStatsBlockBeforeSpan.call(this);
};

const dayRibbonHasLiveRecordBeforeSpan = BobLedgerToolsDayRibbonMixin.prototype.dayRibbonHasLiveRecord;
BobLedgerToolsDayRibbonMixin.prototype.dayRibbonHasLiveRecord = function () {
  try {
    if (dayRibbonHasLiveRecordBeforeSpan.call(this)) return true;
  } catch (error) {
    // Stats views may still keep the shared timer alive.
  }
  return this.statsSpanHasLiveRecord();
};

const dayRibbonTickOnceBeforeSpan = BobLedgerToolsDayRibbonMixin.prototype.dayRibbonTickOnce;
BobLedgerToolsDayRibbonMixin.prototype.dayRibbonTickOnce = function () {
  dayRibbonTickOnceBeforeSpan.call(this);
  this.statsSpanTickOnce();
};
