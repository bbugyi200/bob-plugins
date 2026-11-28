// Backwards-compatible freshness refresh plan. `summary` is ignored because
// freshness gestures never write the Work Log; the optional stamp seam keeps
// the old API additive while defaulting to one current write minute.
function planFreshStampBatchWithWorkLogs(content, targetLines, stamper, dateText, summary, options = {}) {
  void summary;
  const input = options && typeof options === "object" ? options : {};
  const now = input.now instanceof Date ? input.now : new Date();
  const stampText = input.stampText || formatTaskLogStamp(now);
  return planFreshStampBatchWithLogs(content, targetLines, stamper, dateText, {
    ...input,
    stampText,
  });
}
