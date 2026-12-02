// Minute ticker exports. Sibling fragment so the main exports file stays
// under the fragment cap; keeps the ticker constants available to tests.
if (typeof module !== "undefined" && module.exports && module.exports.helpers) {
  Object.assign(module.exports.helpers, {
    MINUTE_TICK_MS,
    MINUTE_TICKER_RESTORE_DEDUP_MS,
  });
}
