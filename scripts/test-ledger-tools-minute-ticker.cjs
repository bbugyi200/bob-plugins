// Minute ticker acceptance: one shared timer, hidden discipline,
// restoration coalescing, failure isolation, eligibility, unload/reload,
// and the mandatory hide-before-midnight regression.
"use strict";
const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const { LedgerToolsPlugin } = require("./ledger-tools-harness.cjs");

const { MINUTE_TICK_MS, MINUTE_TICKER_RESTORE_DEDUP_MS } = LedgerToolsPlugin.helpers;

function makeFakeTimers() {
  let nextId = 1;
  const live = new Map();
  return {
    live,
    setCalls: 0,
    clearCalls: 0,
    setInterval(callback, ms) {
      this.setCalls += 1;
      const id = nextId++;
      live.set(id, { callback, ms });
      return id;
    },
    clearInterval(id) {
      this.clearCalls += 1;
      live.delete(id);
    },
    fireAll() {
      for (const { callback } of Array.from(live.values())) callback();
    },
    liveCount() {
      return live.size;
    },
  };
}

function makeFakeDoc(initial = "visible") {
  const listeners = new Map();
  const doc = {
    visibilityState: initial,
    hidden: initial === "hidden",
    listeners,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) || [];
      const at = list.indexOf(handler);
      if (at >= 0) list.splice(at, 1);
    },
    setVisible(state) {
      this.visibilityState = state;
      this.hidden = state === "hidden";
    },
    emit(type) {
      for (const handler of Array.from(this.listeners.get(type) || [])) handler();
    },
    listenerCount(type) {
      return (this.listeners.get(type) || []).length;
    },
  };
  return doc;
}

function makeFakeWindow() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) || [];
      const at = list.indexOf(handler);
      if (at >= 0) list.splice(at, 1);
    },
    emit(type) {
      for (const handler of Array.from(this.listeners.get(type) || [])) handler();
    },
    listenerCount(type) {
      return (this.listeners.get(type) || []).length;
    },
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
  };
}

function dailyPathFor(now) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}/${year}${month}${day}.md`;
}

const openTickers = [];

function makeTicker({ visible = "visible", now = null } = {}) {
  const timers = makeFakeTimers();
  const doc = makeFakeDoc(visible);
  const fakeWindow = makeFakeWindow();
  const previousWindow = Object.prototype.hasOwnProperty.call(global, "window")
    ? global.window
    : undefined;
  global.window = fakeWindow;
  let current = now instanceof Date ? new Date(now.getTime()) : new Date(2026, 4, 15, 12, 0, 0);
  const plugin = Object.create(LedgerToolsPlugin.prototype);
  plugin.minuteTickerTimers = timers;
  plugin.minuteTickerDocOverride = doc;
  plugin.minuteTickerNowOverride = () => new Date(current.getTime());
  plugin.registerInterval = (handle) => handle;
  plugin.setClock = (date) => {
    current = new Date(date.getTime());
  };
  plugin.getClock = () => new Date(current.getTime());
  plugin._timers = timers;
  plugin._doc = doc;
  plugin._window = fakeWindow;
  plugin._restoreWindow = () => {
    if (plugin._windowRestored) return;
    plugin._windowRestored = true;
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  };
  openTickers.push(plugin);
  return plugin;
}

afterEach(() => {
  while (openTickers.length) {
    const plugin = openTickers.pop();
    try {
      plugin.teardownMinuteTicker();
    } catch (error) {
      // Test already tore the ticker down.
    }
    try {
      plugin._restoreWindow();
    } catch (error) {
      // Host restore is best-effort.
    }
  }
});

function hideDocument(plugin) {
  plugin._doc.setVisible("hidden");
  plugin._doc.emit("visibilitychange");
}

function showDocument(plugin) {
  plugin._doc.setVisible("visible");
  plugin._doc.emit("visibilitychange");
}

function focusWindow(plugin) {
  plugin._window.emit("focus");
}

function wireRealLifecycle(plugin) {
  const todayRebuilds = [];
  const snoozeRevalidates = [];
  const freshnessClocks = [];
  const periodEnsures = [];
  const planRenders = [];
  plugin.currentTodayDailyPath = (now) =>
    dailyPathFor(now instanceof Date ? now : plugin.getClock());
  const seed = plugin.getClock();
  plugin.todayCache = {
    dailyPath: dailyPathFor(seed),
    date: plugin.todayLocalDate(seed),
    keys: [],
    rank: new Map(),
  };
  plugin.snoozedCache = {
    dailyPath: dailyPathFor(seed),
    date: plugin.todayLocalDate(seed),
    byKey: new Map(),
    nowMinutes: seed.getHours() * 60 + seed.getMinutes(),
  };
  plugin.freshnessMemo = { dateText: plugin.freshnessTodayText(seed) };
  plugin.freshnessEnsureMemo = (now) => {
    plugin.freshnessMemo = { dateText: plugin.freshnessTodayText(now) };
    return plugin.freshnessMemo;
  };
  plugin.isTodayCacheReady = () => true;
  plugin.refreshTodayCacheFromDaily = (now) => {
    const clock = now instanceof Date ? now : plugin.getClock();
    const path = plugin.currentTodayDailyPath(clock);
    todayRebuilds.push(path);
    plugin.todayCache = {
      dailyPath: path,
      date: plugin.todayLocalDate(clock),
      keys: [],
      rank: new Map(),
    };
    return Promise.resolve(true);
  };
  const originalSnooze = plugin.revalidateSnoozedCache.bind(plugin);
  plugin.revalidateSnoozedCache = (now) => {
    const clock = now instanceof Date ? now : plugin.getClock();
    snoozeRevalidates.push(clock.getTime());
    return originalSnooze(clock);
  };
  const originalFresh = plugin.refreshFreshnessForRollover.bind(plugin);
  plugin.refreshFreshnessForRollover = (now) => {
    const clock = now instanceof Date ? now : plugin.getClock();
    freshnessClocks.push(clock.getTime());
    return originalFresh(clock);
  };
  plugin.periodNotesRunEnsure = (reason) => {
    periodEnsures.push(reason === undefined ? "daily" : reason);
    return Promise.resolve({ ok: true });
  };
  plugin.schedulePlanBlockRerender = (options) => {
    planRenders.push(options && options.bypass === true ? "bypass" : "passive");
  };
  plugin.scheduleSnoozedRefresh = () => {};
  plugin.checkReadyCapsAndDay = () => false;
  plugin.refreshReadyBadges = () => {};
  plugin.refreshDashboardLaneBadges = () => {};
  plugin.refreshReviewChips = () => {};
  plugin.refreshDateMarksForRollover = () => {};
  plugin.refreshProgressMarksForRollover = () => {};
  plugin.refreshUnblockedGlyphForRollover = () => {};
  plugin.refreshDashboardCollectionChips = () => {};
  plugin.subscribeMinuteTick("lifecycle-minute", (now) => plugin.lifecycleMinuteTick(now));
  plugin.periodNotesWatchMidnight();
  return { todayRebuilds, snoozeRevalidates, freshnessClocks, periodEnsures, planRenders };
}

test("ticker exposes the one-minute contract", () => {
  assert.equal(MINUTE_TICK_MS, 60 * 1000);
  assert.equal(MINUTE_TICKER_RESTORE_DEDUP_MS, 1000);
});

test("one underlying timer fans out to many subscribers with one time", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  assert.equal(plugin._timers.liveCount(), 1);
  assert.equal(plugin._timers.setCalls, 1);
  const seen = [];
  plugin.subscribeMinuteTick("a", (now) => seen.push(["a", now.getTime()]));
  plugin.subscribeMinuteTick("b", (now) => seen.push(["b", now.getTime()]));
  // Resubscribing the same name keeps one entry; timer count stays one.
  plugin.subscribeMinuteTick("a", (now) => seen.push(["a2", now.getTime()]));
  assert.equal(plugin.minuteTickerSubs.size, 2);
  const before = plugin._timers.setCalls;
  plugin.minuteTickerEnsureTimer();
  assert.equal(plugin._timers.setCalls, before);
  const tickNow = new Date(2026, 4, 15, 12, 1, 0);
  plugin.setClock(tickNow);
  const ran = plugin.minuteTickerTick(plugin.getClock(), "interval");
  assert.equal(ran, true);
  assert.equal(seen.length, 2);
  assert.equal(seen[0][1], tickNow.getTime());
  assert.equal(seen[1][1], tickNow.getTime());
  plugin.teardownMinuteTicker();
});

test("hidden documents own no minute timer and see no interval wakeups", () => {
  const plugin = makeTicker({ visible: "hidden" });
  plugin.setupMinuteTicker();
  assert.equal(plugin.minuteTickerIsHidden(), true);
  assert.equal(plugin._timers.liveCount(), 0);
  let calls = 0;
  plugin.subscribeMinuteTick("hidden-check", () => {
    calls += 1;
  });
  // Subscribing while hidden must not arm a wakeup.
  assert.equal(plugin._timers.liveCount(), 0);
  const ran = plugin.minuteTickerTick(plugin.getClock(), "interval");
  assert.equal(ran, false);
  assert.equal(calls, 0);
  plugin.teardownMinuteTicker();
});

test("restoration runs one immediate catch-up and schedules the next minute", () => {
  const plugin = makeTicker({ visible: "hidden" });
  plugin.setupMinuteTicker();
  let calls = 0;
  plugin.subscribeMinuteTick("restore-check", () => {
    calls += 1;
  });
  assert.equal(plugin._timers.liveCount(), 0);
  plugin._doc.setVisible("visible");
  const now = new Date(2026, 4, 15, 12, 5, 0);
  plugin.setClock(now);
  const ran = plugin.minuteTickerHandleRestore("visibility");
  assert.equal(ran, true);
  assert.equal(calls, 1);
  assert.equal(plugin._timers.liveCount(), 1);
  plugin.teardownMinuteTicker();
});

test("visibility and focus coalesce for the same restoration", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let calls = 0;
  plugin.subscribeMinuteTick("coalesce", () => {
    calls += 1;
  });
  const now = new Date(2026, 4, 15, 12, 10, 0);
  plugin.setClock(now);
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "visibility"), true);
  assert.equal(calls, 1);
  // Same instant focus is not another catch-up.
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "focus"), false);
  assert.equal(calls, 1);
  // A regular timer firing at that same instant is coalesced with the restoration.
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), false);
  assert.equal(calls, 1);
  calls = 0;
  plugin.minuteTickerLastTickMs = now.getTime();
  assert.equal(plugin.minuteTickerTick(new Date(now.getTime() + 500), "focus"), false);
  assert.equal(calls, 0);
  assert.equal(plugin.minuteTickerTick(new Date(now.getTime() + 500), "visibility"), false);
  assert.equal(calls, 0);
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});

test("repeated focus while already current is not another catch-up", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let calls = 0;
  plugin.subscribeMinuteTick("focus-dedup", () => {
    calls += 1;
  });
  const base = new Date(2026, 4, 15, 14, 0, 0);
  plugin.setClock(base);
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), true);
  assert.equal(calls, 1);
  plugin.setClock(new Date(base.getTime() + 5000));
  assert.equal(plugin.minuteTickerHandleRestore("focus"), false);
  assert.equal(calls, 1);
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});

test("focus after the document was hidden runs one catch-up", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let calls = 0;
  plugin.subscribeMinuteTick("after-hidden", () => {
    calls += 1;
  });
  const base = new Date(2026, 4, 15, 14, 0, 0);
  plugin.setClock(base);
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), true);
  assert.equal(calls, 1);
  hideDocument(plugin);
  assert.equal(plugin._timers.liveCount(), 0);
  assert.equal(plugin.minuteTickerWasHidden, true);
  plugin._doc.setVisible("visible");
  plugin.setClock(new Date(base.getTime() + 5000));
  assert.equal(plugin.minuteTickerHandleRestore("focus"), true);
  assert.equal(calls, 2);
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});

test("focus 60 s or more after the last tick runs one catch-up", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let calls = 0;
  plugin.subscribeMinuteTick("overdue", () => {
    calls += 1;
  });
  const base = new Date(2026, 4, 15, 14, 0, 0);
  plugin.setClock(base);
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), true);
  plugin.setClock(new Date(base.getTime() + MINUTE_TICK_MS));
  assert.equal(plugin.minuteTickerHandleRestore("focus"), true);
  assert.equal(calls, 2);
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});

test("focus after a local-day change on a visible document runs one catch-up", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let calls = 0;
  plugin.subscribeMinuteTick("day-change", () => {
    calls += 1;
  });
  const beforeMidnight = new Date(2026, 4, 15, 23, 59, 30);
  plugin.setClock(beforeMidnight);
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), true);
  plugin.setClock(new Date(2026, 4, 16, 0, 0, 10));
  assert.equal(plugin.minuteTickerHandleRestore("focus"), true);
  assert.equal(calls, 2);
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});

test("subscriber removal stops callbacks without stopping the ticker", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let a = 0;
  let b = 0;
  plugin.subscribeMinuteTick("keep", () => {
    a += 1;
  });
  plugin.subscribeMinuteTick("drop", () => {
    b += 1;
  });
  plugin.minuteTickerTick(plugin.getClock(), "interval");
  assert.equal(a, 1);
  assert.equal(b, 1);
  plugin.unsubscribeMinuteTick("drop");
  plugin.minuteTickerTick(new Date(plugin.getClock().getTime() + 61000), "interval");
  assert.equal(a, 2);
  assert.equal(b, 1);
  assert.equal(plugin._timers.liveCount(), 1);
  plugin.teardownMinuteTicker();
});

test("callback failures are isolated and eligibility gates the tick", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  let good = 0;
  let gated = 0;
  let eligible = false;
  plugin.subscribeMinuteTick("bad", () => {
    throw new Error("boom");
  });
  plugin.subscribeMinuteTick("good", () => {
    good += 1;
  });
  plugin.subscribeMinuteTick("gated", () => {
    gated += 1;
  }, { eligible: () => eligible });
  plugin.minuteTickerTick(plugin.getClock(), "interval");
  assert.equal(good, 1);
  assert.equal(gated, 0);
  eligible = true;
  plugin.minuteTickerTick(new Date(plugin.getClock().getTime() + 61000), "interval");
  assert.equal(good, 2);
  assert.equal(gated, 1);
  // Eligibility flips back off without unsubscribing.
  eligible = false;
  plugin.minuteTickerTick(new Date(plugin.getClock().getTime() + 122000), "interval");
  assert.equal(good, 3);
  assert.equal(gated, 1);
  plugin.teardownMinuteTicker();
});

test("unload clears the timer and listeners; reload starts clean", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  plugin.subscribeMinuteTick("reload", () => {});
  assert.equal(plugin._timers.liveCount(), 1);
  assert.equal(plugin._doc.listenerCount("visibilitychange"), 1);
  plugin.teardownMinuteTicker();
  assert.equal(plugin._timers.liveCount(), 0);
  assert.equal(plugin._doc.listenerCount("visibilitychange"), 0);
  assert.equal(plugin.minuteTickerSubs.size, 0);
  plugin.setupMinuteTicker();
  assert.equal(plugin._timers.liveCount(), 1);
  assert.equal(plugin._doc.listenerCount("visibilitychange"), 1);
  plugin.setupMinuteTicker();
  // Second setup is idempotent: no second timer, no extra listeners.
  assert.equal(plugin._timers.liveCount(), 1);
  assert.equal(plugin._doc.listenerCount("visibilitychange"), 1);
  plugin.teardownMinuteTicker();
});

test("hide before midnight and show after: one catch-up across the day boundary", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  const calls = wireRealLifecycle(plugin);
  const beforeMidnight = new Date(2026, 4, 15, 23, 59, 0);
  plugin.setClock(beforeMidnight);
  plugin.minuteTickerTick(plugin.getClock(), "interval");
  assert.equal(calls.periodEnsures.length, 1);
  hideDocument(plugin);
  assert.equal(plugin._timers.liveCount(), 0, "no minute timer is live while hidden");
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), false);
  const afterMidnight = new Date(2026, 4, 16, 0, 1, 0);
  plugin.setClock(afterMidnight);
  const periodBefore = calls.periodEnsures.length;
  const todayBefore = calls.todayRebuilds.length;
  const snoozeBefore = calls.snoozeRevalidates.length;
  const freshnessBefore = calls.freshnessClocks.length;
  const planBefore = calls.planRenders.length;
  showDocument(plugin);
  focusWindow(plugin);
  assert.equal(calls.todayRebuilds.length, todayBefore + 1);
  assert.equal(calls.todayRebuilds[calls.todayRebuilds.length - 1], dailyPathFor(afterMidnight));
  assert.equal(calls.snoozeRevalidates.length, snoozeBefore + 1);
  assert.equal(calls.snoozeRevalidates[calls.snoozeRevalidates.length - 1], afterMidnight.getTime());
  assert.equal(calls.freshnessClocks.length, freshnessBefore + 1);
  assert.equal(calls.freshnessClocks[calls.freshnessClocks.length - 1], afterMidnight.getTime());
  assert.equal(calls.planRenders.slice(planBefore).includes("bypass"), true);
  assert.equal(calls.periodEnsures.length, periodBefore + 1);
  assert.equal(calls.periodEnsures[calls.periodEnsures.length - 1], "midnight");
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});

test("hidden within the same day still revalidates snooze on show", () => {
  const plugin = makeTicker();
  plugin.setupMinuteTicker();
  const calls = wireRealLifecycle(plugin);
  const morning = new Date(2026, 4, 15, 10, 0, 0);
  plugin.setClock(morning);
  plugin.minuteTickerTick(plugin.getClock(), "interval");
  const snoozeBeforeHide = calls.snoozeRevalidates.length;
  hideDocument(plugin);
  assert.equal(plugin._timers.liveCount(), 0);
  plugin.setClock(new Date(2026, 4, 15, 10, 5, 0));
  assert.equal(plugin.minuteTickerTick(plugin.getClock(), "interval"), false);
  assert.equal(calls.snoozeRevalidates.length, snoozeBeforeHide);
  showDocument(plugin);
  assert.equal(calls.snoozeRevalidates.length, snoozeBeforeHide + 1);
  assert.equal(
    calls.snoozeRevalidates[calls.snoozeRevalidates.length - 1],
    plugin.getClock().getTime(),
  );
  plugin.teardownMinuteTicker();
  plugin._restoreWindow();
});
