// Shared day-ribbon live clock: one 60 s timer per plugin while a
// visible, enabled current-day ribbon has a live block. Advances only the
// live edge, now tick, and associated live elapsed copy from bob's
// `as_of`; supplied settled gaps/coverage/typical/summary stay
// authoritative. Never spawns bob and never recomputes totals. Testable
// now seam: tests set `dayRibbonNowOverride`. Never throws.
const DAY_RIBBON_TICK_MS = 60 * 1000;

class BobLedgerToolsDayRibbonMixin {
  dayRibbonNowMinute() {
    try {
      if (typeof this.dayRibbonNowOverride === "string" && /^\d{2}:\d{2}$/.test(this.dayRibbonNowOverride)) {
        return this.dayRibbonNowOverride;
      }
      const now = new Date();
      if (!Number.isFinite(now.getTime())) return "";
      return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    } catch (error) {
      return "";
    }
  }

  dayRibbonLocalToday() {
    try {
      if (typeof this.dayStripLocalNow === "function") return this.dayStripLocalNow();
      return dayStripLocalToday(new Date());
    } catch (error) {
      return "";
    }
  }

  dayRibbonSessionOn() {
    try {
      return this.dayRibbonSessionEnabled !== false;
    } catch (error) {
      return true;
    }
  }

  dayRibbonEffectiveOn() {
    try {
      const config = typeof this.dayRibbonConfigEnabled === "function"
        ? this.dayRibbonConfigEnabled()
        : statsReadConfigValue("day_ribbon") !== false;
      return config && this.dayRibbonSessionOn();
    } catch (error) {
      return true;
    }
  }

  dayRibbonLiveKind(record) {
    try {
      const model = record && record.lastRibbon ? record.lastRibbon : null;
      if (!model || model.present !== true || model.isToday !== true) return "";
      const live = model.live && typeof model.live === "object" ? model.live : null;
      const kind = live && typeof live.kind === "string" ? live.kind : "";
      if (kind === "running" || kind === "open_gap" || kind === "open") return kind;
      const segments = Array.isArray(model.segments) ? model.segments : [];
      if (segments.some((segment) => segment && segment.running === true)) return "running";
      return "";
    } catch (error) {
      return "";
    }
  }

  dayRibbonHasLiveRecord() {
    try {
      if (this.dayRibbonEffectiveOn() !== true) return false;
      const store = typeof this.dayStripViewsStore === "function" ? this.dayStripViewsStore() : null;
      if (!store || typeof store[Symbol.iterator] !== "function") return false;
      for (const record of Array.from(store)) {
        try {
          if (!record || !record.el) continue;
          if (record.visible === false) continue;
          if (typeof this.dayStripRecordIsShown === "function" && !this.dayStripRecordIsShown(record)) continue;
          if (this.dayRibbonLiveKind(record)) return true;
        } catch (error) {
          // One unreadable record never keeps the timer alive.
        }
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  dayRibbonTickOnce(now) {
    try {
      const clock = now instanceof Date ? now : null;
      let today = "";
      try {
        if (clock) {
          if (typeof this.dayStripLocalNow === "function") {
            const override = this.dayStripLocalNow;
            try {
              this.dayStripLocalNow = () => {
                try {
                  return dayStripLocalToday(clock);
                } catch (error) {
                  return "";
                }
              };
              today = this.dayRibbonLocalToday();
            } finally {
              this.dayStripLocalNow = override;
            }
          } else {
            today = dayStripLocalToday(clock);
          }
        } else {
          today = this.dayRibbonLocalToday();
        }
      } catch (error) {
        today = this.dayRibbonLocalToday();
      }
      if (today && this.dayRibbonLastToday && this.dayRibbonLastToday !== today) {
        this.dayRibbonLastToday = today;
        try {
          if (typeof this.dayStripHandleRollover === "function") this.dayStripHandleRollover();
        } catch (error) {
          // Rollover is best-effort.
        }
        try {
          this.dayRibbonEnsureTick();
        } catch (error) {
          // Reschedule is best-effort.
        }
        return;
      }
      if (today) this.dayRibbonLastToday = today;
      if (!this.dayRibbonHasLiveRecord()) {
        this.dayRibbonStopTick();
        return;
      }
      let minute = "";
      try {
        if (clock) {
          minute =
            String(clock.getHours()).padStart(2, "0") + ":" + String(clock.getMinutes()).padStart(2, "0");
        } else {
          minute = this.dayRibbonNowMinute();
        }
      } catch (error) {
        minute = this.dayRibbonNowMinute();
      }
      if (!minute) return;
      const store = typeof this.dayStripViewsStore === "function" ? this.dayStripViewsStore() : null;
      if (!store || typeof store[Symbol.iterator] !== "function") return;
      for (const record of Array.from(store)) {
        try {
          if (!record || !record.el) continue;
          if (!this.dayRibbonLiveKind(record)) continue;
          if (record.visible === false) continue;
          if (typeof this.dayStripRecordIsShown === "function" && !this.dayStripRecordIsShown(record)) continue;
          record.ribbonLiveMinute = minute;
          try {
            if (typeof this.dayStripPaint === "function") this.dayStripPaint(record);
          } catch (error) {
            // One stale strip never breaks the others.
          }
        } catch (error) {
          // One stale strip never breaks the others.
        }
      }
    } catch (error) {
      // Ticks never throw.
    }
  }

  dayRibbonEnsureTick() {
    try {
      if (typeof this.subscribeMinuteTick === "function") {
        if (this.dayRibbonHasLiveRecord()) {
          if (this.minuteTickerSubs?.has("day-ribbon")) return;
          // A hidden live record never polls: eligibility gates the shared
          // tick, and unsubscribing when unneeded keeps the hidden document
          // without a minute wakeup. Resubscribe on paint/show.
          this.subscribeMinuteTick(
            "day-ribbon",
            (now) => this.dayRibbonTickOnce(now),
            { eligible: () => this.dayRibbonHasLiveRecord() === true, allowGlobalFallback: true },
          );
          this.dayRibbonTimer = this.minuteTickerTimer ?? null;
          if (!this.dayRibbonLastToday) {
            try {
              this.dayRibbonLastToday = this.dayRibbonLocalToday();
            } catch (error) {
              // Today tracking is best-effort.
            }
          }
        } else {
          this.dayRibbonStopTick();
        }
        return;
      }
      if (this.dayRibbonHasLiveRecord()) {
        if (this.dayRibbonTimer !== null && this.dayRibbonTimer !== undefined) return;
        const scheduler = typeof window !== "undefined" && window && typeof window.setInterval === "function"
          ? window.setInterval.bind(window)
          : (typeof setInterval === "function" ? setInterval : null);
        if (!scheduler) return;
        this.dayRibbonTimer = scheduler(() => this.dayRibbonTickOnce(), DAY_RIBBON_TICK_MS);
        try {
          if (typeof this.registerInterval === "function") this.registerInterval(this.dayRibbonTimer);
        } catch (error) {
          // Interval registration is best-effort.
        }
        if (!this.dayRibbonLastToday) {
          try {
            this.dayRibbonLastToday = this.dayRibbonLocalToday();
          } catch (error) {
            // Today tracking is best-effort.
          }
        }
      } else {
        this.dayRibbonStopTick();
      }
    } catch (error) {
      // Scheduling is best-effort.
    }
  }

  dayRibbonStopTick() {
    try {
      if (typeof this.unsubscribeMinuteTick === "function") {
        try {
          this.unsubscribeMinuteTick("day-ribbon");
        } catch (error) {
          // Unsubscribe is best-effort.
        }
      }
    } catch (error) {
      // Cleanup is best-effort.
    }
    try {
      if (
        this.dayRibbonTimer !== null &&
        this.dayRibbonTimer !== undefined &&
        this.dayRibbonTimer !== this.minuteTickerTimer
      ) {
        const clearer = typeof window !== "undefined" && window && typeof window.clearInterval === "function"
          ? window.clearInterval.bind(window)
          : (typeof clearInterval === "function" ? clearInterval : null);
        if (clearer) {
          try {
            clearer(this.dayRibbonTimer);
          } catch (error) {
            // Timer cleanup is best-effort.
          }
        }
      }
    } catch (error) {
      // Cleanup is best-effort.
    }
    this.dayRibbonTimer = null;
  }

  dayRibbonNotePainted(record, ribbon) {
    try {
      if (record) record.lastRibbon = ribbon || null;
    } catch (error) {
      // Bookkeeping is best-effort.
    }
    try {
      this.dayRibbonEnsureTick();
    } catch (error) {
      // Scheduling is best-effort.
    }
  }

  dayRibbonNoteRemoved(record) {
    try {
      if (record) record.lastRibbon = null;
    } catch (error) {
      // Bookkeeping is best-effort.
    }
    try {
      this.dayRibbonEnsureTick();
    } catch (error) {
      // Scheduling is best-effort.
    }
  }

  dayRibbonTeardown() {
    try {
      this.dayRibbonStopTick();
    } catch (error) {
      // Teardown is best-effort.
    }
    try {
      this.dayRibbonLastToday = null;
    } catch (error) {
      // Reset is best-effort.
    }
  }
}
