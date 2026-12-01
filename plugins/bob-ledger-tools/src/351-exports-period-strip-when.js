// Test and preview entry points for period Gap Time's When view.
try {
  if (typeof module !== "undefined" && module.exports && typeof module.exports === "function") {
    module.exports.helpers = Object.assign({}, module.exports.helpers || {}, {
      periodStripWhenAxisMinute,
      periodStripChartViewOf,
      periodStripNextChartViewIn,
      periodStripRenderFact,
      periodStripWhenRootHues,
      periodStripWhenAdaptDaySpan,
      periodStripWhenLiveAxisEnd,
      periodStripWhenModel,
      periodStripWhenClockLabel,
      periodStripWhenFocusedId,
      periodStripWhenRestoreFocus,
      periodStripWhenAxis,
      periodStripRenderWhenWeave,
      periodStripWhenSpanBar,
      periodStripWhenSpanCaption,
      periodStripRenderWhenSpans,
      periodStripRenderWhenFrame,
      periodStripWhenRecordIsLive,
    });
  }
} catch (_) {}
