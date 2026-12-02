// Lifecycle-owned minute ticker: one underlying 60 s timer per loaded plugin.
// Hidden documents own no minute timer. Restoration from hidden/suspended
// runs one immediate catch-up and schedules the next minute. Visibility and
// focus restorations coalesce, including a regular timer firing at that
// instant. Repeated focus while already current is not another catch-up.
// Passes one current time to all callbacks in a tick so they agree across
// a minute/day boundary. Callback failures are isolated. Testable clock,
// timer, and visibility seams for headless hosts; all events cleaned up
// on unload so reload never accumulates handlers.

const MINUTE_TICK_MS = 60 * 1000;
const MINUTE_TICKER_RESTORE_DEDUP_MS = 1000;

function minuteTickerIsValidDate(value) {
  try {
    return value instanceof Date && Number.isFinite(value.getTime());
  } catch (error) {
    return false;
  }
}

class BobLedgerToolsMinuteTickerMixin {
  minuteTickerTimerHost() {
    try {
      if (this.minuteTickerTimers && typeof this.minuteTickerTimers === "object") {
        return this.minuteTickerTimers;
      }
    } catch (error) {
      // Fall through to window/global.
    }
    try {
      if (typeof window !== "undefined" && window) return window;
    } catch (error) {
      // No window on headless hosts.
    }
    return null;
  }

  minuteTickerClockNow() {
    try {
      if (typeof this.minuteTickerNowOverride === "function") {
        const value = this.minuteTickerNowOverride();
        if (minuteTickerIsValidDate(value)) return value;
      } else if (minuteTickerIsValidDate(this.minuteTickerNowOverride)) {
        return new Date(this.minuteTickerNowOverride.getTime());
      }
    } catch (error) {
      // Fall through to injected clock.
    }
    try {
      if (
        this.minuteTickerClock &&
        typeof this.minuteTickerClock.now === "function"
      ) {
        const value = this.minuteTickerClock.now();
        if (minuteTickerIsValidDate(value)) return value;
      }
    } catch (error) {
      // Fall through to wall clock.
    }
    return new Date();
  }

  minuteTickerDoc() {
    try {
      if (this.minuteTickerDocOverride && typeof this.minuteTickerDocOverride === "object") {
        return this.minuteTickerDocOverride;
      }
    } catch (error) {
      // Fall through to global document.
    }
    try {
      if (typeof document !== "undefined" && document) return document;
    } catch (error) {
      return null;
    }
    return null;
  }

  minuteTickerIsHidden() {
    try {
      const doc = this.minuteTickerDoc();
      if (!doc) return false;
      if (typeof doc.visibilityState === "string") {
        return doc.visibilityState === "hidden";
      }
      if (typeof doc.hidden === "boolean") return doc.hidden === true;
      return false;
    } catch (error) {
      return false;
    }
  }

  minuteTickerDedupMs() {
    try {
      const value = Number(this.minuteTickerDedupMsOverride);
      if (Number.isFinite(value) && value >= 0) return value;
    } catch (error) {
      // Fall through to default.
    }
    return MINUTE_TICKER_RESTORE_DEDUP_MS;
  }

  setupMinuteTicker() {
    if (this.minuteTickerSetup === true) {
      this.minuteTickerEnsureTimer();
      return;
    }
    this.minuteTickerSetup = true;
    if (!(this.minuteTickerSubs instanceof Map)) {
      this.minuteTickerSubs = new Map();
    }
    this.minuteTickerTimer = null;
    this.minuteTickerLastTickMs = 0;
    this.minuteTickerWasHidden = this.minuteTickerIsHidden();
    if (!Array.isArray(this.minuteTickerDomCleans)) {
      this.minuteTickerDomCleans = [];
    }
    const handleRestore = (source) => {
      try {
        this.minuteTickerHandleRestore(source);
      } catch (error) {
        // Restoration is best-effort.
      }
    };
    try {
      if (typeof this.registerDomEvent === "function") {
        try {
          if (typeof document !== "undefined" && document) {
            this.registerDomEvent(document, "visibilitychange", () => {
              if (this.minuteTickerIsHidden()) {
                this.minuteTickerWasHidden = true;
                this.minuteTickerClearTimer();
              } else {
                handleRestore("visibility");
              }
            });
          }
        } catch (error) {
          // Visibility wiring is best-effort.
        }
        try {
          if (typeof window !== "undefined" && window) {
            this.registerDomEvent(window, "focus", () => handleRestore("focus"));
          }
        } catch (error) {
          // Focus wiring is best-effort.
        }
      } else {
        try {
          const doc = this.minuteTickerDoc();
          if (doc && typeof doc.addEventListener === "function") {
            const onVisibility = () => {
              if (this.minuteTickerIsHidden()) {
                this.minuteTickerWasHidden = true;
                this.minuteTickerClearTimer();
              } else {
                handleRestore("visibility");
              }
            };
            doc.addEventListener("visibilitychange", onVisibility);
            this.minuteTickerDomCleans.push(() => {
              try {
                doc.removeEventListener("visibilitychange", onVisibility);
              } catch (error) {
                // Cleanup is best-effort.
              }
            });
          }
        } catch (error) {
          // Visibility wiring is best-effort.
        }
        try {
          if (typeof window !== "undefined" && window && typeof window.addEventListener === "function") {
            const onFocus = () => handleRestore("focus");
            window.addEventListener("focus", onFocus);
            this.minuteTickerDomCleans.push(() => {
              try {
                window.removeEventListener("focus", onFocus);
              } catch (error) {
                // Cleanup is best-effort.
              }
            });
          }
        } catch (error) {
          // Focus wiring is best-effort.
        }
      }
    } catch (error) {
      // Listener wiring never breaks startup.
    }
    this.minuteTickerEnsureTimer();
  }

  teardownMinuteTicker() {
    try {
      this.minuteTickerClearTimer();
    } catch (error) {
      // Timer cleanup is best-effort.
    }
    try {
      if (Array.isArray(this.minuteTickerDomCleans)) {
        for (const cleanup of this.minuteTickerDomCleans.splice(0)) {
          try {
            if (typeof cleanup === "function") cleanup();
          } catch (error) {
            // One cleanup never blocks the others.
          }
        }
      }
    } catch (error) {
      // Listener cleanup is best-effort.
    }
    try {
      if (this.minuteTickerSubs instanceof Map) {
        this.minuteTickerSubs.clear();
      }
    } catch (error) {
      // Map cleanup is best-effort.
    }
    this.minuteTickerTimer = null;
    this.minuteTickerLastTickMs = 0;
    this.minuteTickerWasHidden = false;
    this.minuteTickerSetup = false;
  }

  subscribeMinuteTick(name, callback, options = {}) {
    try {
      if (typeof name !== "string" || !name) return () => {};
      if (typeof callback !== "function") return () => {};
      if (!(this.minuteTickerSubs instanceof Map)) {
        this.minuteTickerSubs = new Map();
      }
      const eligible =
        options && typeof options.eligible === "function" ? options.eligible : null;
      const allowGlobalFallback =
        options && options.allowGlobalFallback === true;
      this.minuteTickerSubs.set(name, { callback, eligible, allowGlobalFallback });
      this.minuteTickerEnsureTimer();
      const self = this;
      let done = false;
      return function unsubscribeMinuteTick() {
        if (done) return;
        done = true;
        try {
          self.unsubscribeMinuteTick(name);
        } catch (error) {
          // Unsubscribe is best-effort.
        }
      };
    } catch (error) {
      return () => {};
    }
  }

  unsubscribeMinuteTick(name) {
    try {
      if (this.minuteTickerSubs instanceof Map) {
        this.minuteTickerSubs.delete(name);
      }
    } catch (error) {
      // Map cleanup is best-effort.
    }
    try {
      if (this.minuteTickerSubs instanceof Map && this.minuteTickerSubs.size === 0) {
        // The last subscriber leaving clears the single timer so headless
        // and unloaded hosts keep no wakeup behind.
        this.minuteTickerClearTimer();
      }
    } catch (error) {
      // Best-effort only.
    }
  }

  minuteTickerEnsureTimer() {
    try {
      if (this.minuteTickerTimer !== null && this.minuteTickerTimer !== undefined) {
        return this.minuteTickerTimer;
      }
      if (this.minuteTickerIsHidden()) {
        return null;
      }
      const host = this.minuteTickerTimerHost();
      let setFn = null;
      if (host && typeof host.setInterval === "function") {
        setFn = host.setInterval.bind(host);
      } else if (
        typeof this.registerInterval === "function" &&
        typeof setInterval === "function" &&
        this.minuteTickerSubs instanceof Map &&
        Array.from(this.minuteTickerSubs.values()).some(
          (entry) => entry && entry.allowGlobalFallback === true,
        )
      ) {
        // Global fallback only for hosts that can register (and so clear on
        // unload) and only when a subscriber opts in (matching the fragments
        // that historically used a bare global interval): an unregistered
        // interval would outlive the plugin and keep test hosts alive.
        setFn = setInterval;
      }
      if (!setFn) return null;
      const handle = setFn(() => this.minuteTickerHandleInterval(), MINUTE_TICK_MS);
      this.minuteTickerTimer = handle;
      try {
        if (handle && typeof handle.unref === "function") {
          handle.unref();
        }
      } catch (error) {
        // A rollover poll must never keep a host process alive by itself.
      }
      try {
        if (typeof this.registerInterval === "function") {
          this.registerInterval(handle);
        }
      } catch (error) {
        // Registration is best-effort; the ticker still clears on teardown.
      }
      return handle;
    } catch (error) {
      this.minuteTickerTimer = null;
      return null;
    }
  }

  minuteTickerClearTimer() {
    const handle = this.minuteTickerTimer;
    this.minuteTickerTimer = null;
    if (handle === null || handle === undefined) return;
    try {
      const host = this.minuteTickerTimerHost();
      const clearFn =
        host && typeof host.clearInterval === "function"
          ? host.clearInterval.bind(host)
          : typeof clearInterval === "function"
            ? clearInterval
            : null;
      if (clearFn) clearFn(handle);
    } catch (error) {
      // Timer cleanup is best-effort.
    }
  }

  minuteTickerTick(now, reason = "interval") {
    let clock = now;
    try {
      if (!minuteTickerIsValidDate(clock)) clock = this.minuteTickerClockNow();
      if (!minuteTickerIsValidDate(clock)) return false;
    } catch (error) {
      return false;
    }
    try {
      const ms = clock.getTime();
      const dedup = this.minuteTickerDedupMs();
      const isRestore =
        reason === "restore" || reason === "visibility" || reason === "focus";
      if (reason === "interval" && this.minuteTickerIsHidden()) {
        return false;
      }
      if (isRestore && this.minuteTickerIsHidden()) {
        return false;
      }
      if (
        Number.isFinite(this.minuteTickerLastTickMs) &&
        this.minuteTickerLastTickMs > 0 &&
        Math.abs(ms - this.minuteTickerLastTickMs) < dedup
      ) {
        // Visibility-plus-focus is one catch-up. An interval firing at
        // the same instant as a restoration is the same tick.
        if (isRestore || reason === "interval") return false;
      }
      this.minuteTickerLastTickMs = ms;
      this.minuteTickerWasHidden = false;
      if (!(this.minuteTickerSubs instanceof Map) || this.minuteTickerSubs.size === 0) {
        return true;
      }
      for (const entry of Array.from(this.minuteTickerSubs.values())) {
        try {
          if (entry && typeof entry.eligible === "function") {
            let ok = false;
            try {
              ok = entry.eligible(clock) === true;
            } catch (error) {
              ok = false;
            }
            if (!ok) continue;
          }
        } catch (error) {
          continue;
        }
        try {
          entry.callback(clock);
        } catch (error) {
          // One failing subscriber never breaks the others.
        }
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  minuteTickerHandleInterval() {
    try {
      if (this.minuteTickerIsHidden()) {
        this.minuteTickerWasHidden = true;
        return false;
      }
      return this.minuteTickerTick(this.minuteTickerClockNow(), "interval");
    } catch (error) {
      return false;
    }
  }

  minuteTickerRestoreNeedsCatchUp(now) {
    try {
      if (this.minuteTickerWasHidden === true) return true;
    } catch (error) {
      // Fall through to the last-tick checks.
    }
    const last = this.minuteTickerLastTickMs;
    if (!Number.isFinite(last) || last <= 0) return true;
    let ms = NaN;
    try {
      ms = now instanceof Date ? now.getTime() : NaN;
    } catch (error) {
      return true;
    }
    if (!Number.isFinite(ms)) return true;
    if (ms - last >= MINUTE_TICK_MS) return true;
    try {
      const lastDate = new Date(last);
      let currentDay;
      let lastDay;
      if (typeof this.todayLocalDate === "function") {
        currentDay = this.todayLocalDate(now);
        lastDay = this.todayLocalDate(lastDate);
      } else {
        const key = (date) =>
          `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        currentDay = key(now);
        lastDay = key(lastDate);
      }
      if (currentDay !== lastDay) return true;
    } catch (error) {
      return true;
    }
    return false;
  }

  minuteTickerHandleRestore(source = "restore") {
    try {
      if (this.minuteTickerIsHidden()) {
        this.minuteTickerWasHidden = true;
        this.minuteTickerClearTimer();
        return false;
      }
      const reason = source === "visibility" || source === "focus" ? source : "restore";
      const now = this.minuteTickerClockNow();
      if (!this.minuteTickerRestoreNeedsCatchUp(now)) {
        this.minuteTickerEnsureTimer();
        return false;
      }
      const ran = this.minuteTickerTick(now, reason);
      if (ran) {
        // Restart so the next interval lands one minute after this catch-up.
        this.minuteTickerClearTimer();
      }
      this.minuteTickerEnsureTimer();
      return ran;
    } catch (error) {
      return false;
    }
  }
}
