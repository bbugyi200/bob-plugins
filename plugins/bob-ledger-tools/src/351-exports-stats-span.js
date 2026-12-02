// Test and preview entry points for Stats Gap Time. Kept in its own
// fragment so the generated 350-exports registry stays within its
// 1000-line budget.
try {
  if (typeof module !== "undefined" && module.exports && typeof module.exports === "function") {
    module.exports.helpers = Object.assign({}, module.exports.helpers || {}, {
      statsSpanIsFocus,
      statsSpanCoverageMetric,
      statsSpanMatchPoint,
      statsSpanCoveragePointFor,
      statsSpanMinutes,
      statsSpanChartValues,
      statsSpanChartDomain,
      statsSpanValueMarkSpecs,
      statsSpanTooltip,
      statsSpanHasExtension,
      statsSpanRawDayBlock,
      statsSpanDayBlock,
      statsSpanNeedsDayFetch,
      statsSpanDayFetchOptions,
      statsSpanFormatMinutes,
      statsSpanRankedGaps,
      statsSpanOpenGap,
      statsSpanLiveOpenGap,
      statsSpanByNoteRows,
      statsSpanNotesSuffix,
      statsSpanDecodeNotes,
      statsSpanPinFor,
      statsSpanWarnings,
      statsSpanOverlap,
      statsSpanDetailModel,
      statsSpanWorkingReport,
      statsSpanSizeRows,
      statsSpanHourCells,
      statsSpanHourLabel,
      statsSpanDailyPath,
      BobLedgerToolsStatsSpanMixin,
    });
  }
} catch (_) {}
