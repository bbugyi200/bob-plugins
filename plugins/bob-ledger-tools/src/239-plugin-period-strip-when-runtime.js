// Extend the Day ribbon's one shared timer for visible current-week When
// views. Period records reuse the cached Bob response and only move today's
// live edge; they never spawn a process on a minute tick.
function periodStripWhenRecordIsLive(record, plugin) {
  try {
    if (!record || record.surface === "table" || record.visible === false || record.whenViewActive !== true) return false;
    if (plugin && typeof plugin.periodStripRecordIsShown === "function" && !plugin.periodStripRecordIsShown(record)) return false;
    const when = record.lastWhenModel;
    if (!when || when.available !== true || when.kind !== "weave") return false;
    const today = plugin && typeof plugin.dayRibbonLocalToday === "function" ? plugin.dayRibbonLocalToday() : "";
    return when.rows.some((row) => row && row.date === today && row.ribbon && row.ribbon.present &&
      row.ribbon.isToday && row.ribbon.live && (row.ribbon.live.kind === "running" || row.ribbon.live.kind === "open_gap"));
  } catch (error) {
    return false;
  }
}

BobLedgerToolsDayRibbonMixin.prototype.periodStripWhenHasLiveRecord = function () {
  try {
    const records = typeof this.periodStripViewsStore === "function" ? this.periodStripViewsStore() : null;
    if (!records || typeof records[Symbol.iterator] !== "function") return false;
    return Array.from(records).some((record) => periodStripWhenRecordIsLive(record, this));
  } catch (error) {
    return false;
  }
};

const dayRibbonHasLiveRecordBeforeWhen = BobLedgerToolsDayRibbonMixin.prototype.dayRibbonHasLiveRecord;
BobLedgerToolsDayRibbonMixin.prototype.dayRibbonHasLiveRecord = function () {
  try {
    if (dayRibbonHasLiveRecordBeforeWhen.call(this)) return true;
  } catch (error) {
    // Period records may still keep the shared timer alive.
  }
  return this.periodStripWhenHasLiveRecord();
};

BobLedgerToolsDayRibbonMixin.prototype.periodStripWhenTickOnce = function () {
  try {
    const today = this.dayRibbonLocalToday();
    if (this.periodStripWhenLastToday && today && this.periodStripWhenLastToday !== today) {
      const previous = this.periodStripWhenLastToday;
      this.periodStripWhenLastToday = today;
      for (const record of Array.from(this.periodStripViewsStore())) {
        if (!record || record.whenViewActive !== true) continue;
        const when = record.lastWhenModel;
        const hadLivePrevious = when && Array.isArray(when.rows) && when.rows.some((row) => row && row.date === previous &&
          row.ribbon && row.ribbon.present && row.ribbon.live);
        if (!hadLivePrevious) continue;
        record.whenLiveMinute = "";
        record.paintedKey = null;
        this.periodStripCheck(record, { force: true });
      }
      return;
    }
    if (today) this.periodStripWhenLastToday = today;
    if (!this.periodStripWhenHasLiveRecord()) return;
    const minute = this.dayRibbonNowMinute();
    if (!minute) return;
    for (const record of Array.from(this.periodStripViewsStore())) {
      if (!periodStripWhenRecordIsLive(record, this)) continue;
      record.whenLiveMinute = minute;
      try { this.periodStripPaint(record); } catch (error) {}
    }
  } catch (error) {
    // A period tick never interrupts the Day ribbon scheduler.
  }
};

const dayRibbonTickOnceBeforeWhen = BobLedgerToolsDayRibbonMixin.prototype.dayRibbonTickOnce;
BobLedgerToolsDayRibbonMixin.prototype.dayRibbonTickOnce = function () {
  dayRibbonTickOnceBeforeWhen.call(this);
  this.periodStripWhenTickOnce();
};
