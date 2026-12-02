// Test and preview entry points for the shared day ribbon. Kept in its
// own fragment so the generated 350-exports registry stays within its
// 1000-line budget. Runtime behavior is unchanged: these names join the
// same `helpers` object every other fragment extends.
try {
  if (typeof module !== "undefined" && module.exports && typeof module.exports === "function") {
    module.exports.helpers = Object.assign({}, module.exports.helpers || {}, {
      dayRibbonMinutes,
      dayRibbonSelectDaySpan,
      dayRibbonOpenHint,
      dayRibbonDecodeNotes,
      dayRibbonDecodeGapNotes,
      dayRibbonNotesSuffix,
      dayRibbonNotedCaption,
      dayRibbonNotedOfLabel,
      dayRibbonPinFor,
      dayRibbonNoteRingVisible,
      dayRibbonGapTooltip,
      dayRibbonOpenTooltip,
      dayRibbonSessionTooltip,
      dayRibbonBuild,
      dayRibbonDedupKey,
      dayRibbonTrackDomain,
      dayRibbonRenderNode,
      dayStripRibbonLedgerHandlers,
      dayStripRenderRibbon,
      BobLedgerToolsDayRibbonMixin,
    });
  }
} catch (_) {}
