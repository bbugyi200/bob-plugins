// Test-facing exports for the Vim `gg` header reveal (top_only).
try {
  if (typeof module !== "undefined" && module.exports && typeof module.exports === "function") {
    module.exports.helpers = Object.assign({}, module.exports.helpers || {}, {
      BOB_LEDGER_VIM_TOP_REVEAL_MOTION,
      BOB_LEDGER_VIM_TOP_REVEAL_MEASURE_KEY,
      BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS,
      vimTopRevealFindFirstNonWhiteSpaceCharacter,
      vimTopRevealTargetPos,
      vimTopRevealIsTopTarget,
      vimTopRevealScrollTop,
      vimTopRevealRequest,
      vimTopRevealMotionHandler,
      BobLedgerToolsVimTopRevealMixin,
    });
  }
} catch (_) {}
