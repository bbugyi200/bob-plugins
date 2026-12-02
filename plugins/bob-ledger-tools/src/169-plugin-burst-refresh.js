// Lifecycle-owned gate for expensive refresh lanes during closely spaced
// Markdown writes. File-specific invalidation stays in the event handlers;
// only the derived work is coalesced here.
function createBurstRefreshCoordinator(options = {}) {
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const schedule = typeof options.setTimeout === "function" ? options.setTimeout : (fn, ms) => setTimeout(fn, ms);
  const clear = typeof options.clearTimeout === "function" ? options.clearTimeout : (id) => clearTimeout(id);
  const windowMs = Number.isFinite(Number(options.windowMs)) && Number(options.windowMs) >= 0 ? Number(options.windowMs) : 100;
  const quietMs = Number.isFinite(Number(options.quietMs)) && Number(options.quietMs) >= 0 ? Number(options.quietMs) : 150;
  const maxDeferralMs = Number.isFinite(Number(options.maxDeferralMs)) && Number(options.maxDeferralMs) > 0 ? Number(options.maxDeferralMs) : 2000;
  const queued = new Map();
  let candidatePaths = new Set();
  let candidateStartedAt = null;
  let active = false;
  let disposed = false;
  let quietTimer = null;
  let maxTimer = null;
  let flushingLanes = null;

  function safeCall(work) {
    try {
      const result = work();
      if (result && typeof result.then === "function") result.catch(() => {});
      return result;
    } catch (_error) {
      return undefined;
    }
  }

  function clearTimer(timer) {
    if (timer === null || timer === undefined) return;
    try { clear(timer); } catch (_error) {}
  }

  function flushQueued() {
    const pending = Array.from(queued.entries());
    queued.clear();
    const previous = flushingLanes;
    flushingLanes = new Set();
    try {
      for (const [lane, work] of pending) {
        if (flushingLanes.has(lane)) continue;
        flushingLanes.add(lane);
        safeCall(work);
      }
    } finally {
      flushingLanes = previous;
    }
  }

  function scheduleQuietRelease() {
    clearTimer(quietTimer);
    quietTimer = schedule(() => {
      quietTimer = null;
      if (!active || disposed) return;
      active = false;
      clearTimer(maxTimer);
      maxTimer = null;
      candidatePaths = new Set();
      candidateStartedAt = null;
      if (typeof options.onModeChange === "function") safeCall(() => options.onModeChange(false));
      flushQueued();
    }, quietMs);
  }

  function scheduleMaximumFlush() {
    clearTimer(maxTimer);
    maxTimer = schedule(() => {
      maxTimer = null;
      if (!active || disposed) return;
      flushQueued();
      // A continuous stream gets another bounded interval in which to make
      // progress; the quiet timer still releases the burst as usual.
      scheduleMaximumFlush();
    }, maxDeferralMs);
  }

  return {
    observe(path) {
      if (disposed || typeof path !== "string" || !path) return false;
      const timestamp = Number(now());
      if (!Number.isFinite(timestamp)) return false;
      if (!active) {
        if (candidateStartedAt === null || timestamp < candidateStartedAt || timestamp - candidateStartedAt > windowMs) {
          candidateStartedAt = timestamp;
          candidatePaths = new Set();
        }
        candidatePaths.add(path);
        if (candidatePaths.size >= 2) {
          active = true;
          if (typeof options.onModeChange === "function") safeCall(() => options.onModeChange(true));
          scheduleMaximumFlush();
        } else {
          return false;
        }
      }
      // Same-path vault and metadata notifications do not increase the
      // distinct-path count, but they do mean the vault is still changing.
      scheduleQuietRelease();
      return active;
    },
    run(key, work, runOptions = {}) {
      if (disposed || typeof work !== "function") return false;
      const lane = String(key || "");
      if (!lane) return false;
      if (flushingLanes) {
        if (flushingLanes.has(lane)) return true;
        flushingLanes.add(lane);
        queued.delete(lane);
        safeCall(work);
        return true;
      }
      if (runOptions.bypass === true) {
        queued.delete(lane);
        safeCall(work);
        return true;
      }
      if (active) {
        queued.set(lane, work);
        return false;
      }
      safeCall(work);
      return true;
    },
    cancel(key) {
      return queued.delete(String(key || ""));
    },
    hasQueued(key) {
      return queued.has(String(key || ""));
    },
    isActive() {
      return active;
    },
    pendingLanes() {
      return Array.from(queued.keys());
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      active = false;
      clearTimer(quietTimer);
      clearTimer(maxTimer);
      quietTimer = null;
      maxTimer = null;
      candidatePaths.clear();
      candidateStartedAt = null;
      queued.clear();
      if (typeof options.onModeChange === "function") safeCall(() => options.onModeChange(false));
    },
  };
}

class BobLedgerToolsBurstRefreshMixin {
  setupBurstRefreshCoordinator(options = {}) {
    this.teardownBurstRefreshCoordinator();
    this.burstRefreshWasTornDown = false;
    const coordinator = createBurstRefreshCoordinator(options);
    this.burstRefreshCoordinator = coordinator;
    const observePath = (path) => {
      try {
        if (typeof path !== "string" || !/\.md$/i.test(path)) return;
        const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
        coordinator.observe(normalized);
      } catch (_error) {}
    };
    const observeRename = (file, oldPath) => {
      observePath(typeof oldPath === "string" ? oldPath : "");
      observePath(file && typeof file.path === "string" ? file.path : "");
    };
    const vault = this.app && this.app.vault;
    if (vault && typeof vault.on === "function") {
      for (const event of ["create", "modify", "delete"]) {
        try { this.registerEvent(vault.on(event, (file) => observePath(file && file.path))); } catch (_error) {}
      }
      try { this.registerEvent(vault.on("rename", observeRename)); } catch (_error) {}
    }
    const metadata = this.app && this.app.metadataCache;
    if (metadata && typeof metadata.on === "function") {
      for (const event of ["changed", "deleted"]) {
        try { this.registerEvent(metadata.on(event, (file) => observePath(file && file.path))); } catch (_error) {}
      }
    }
    return coordinator;
  }

  teardownBurstRefreshCoordinator() {
    const coordinator = this.burstRefreshCoordinator;
    this.burstRefreshCoordinator = null;
    this.burstRefreshWasTornDown = true;
    try { if (coordinator && typeof coordinator.dispose === "function") coordinator.dispose(); } catch (_error) {}
  }

  burstRefreshRunLane(key, work, options = {}) {
    const coordinator = this.burstRefreshCoordinator;
    if (!coordinator) {
      if (this.burstRefreshWasTornDown) return false;
      try { work(); } catch (_error) {}
      return true;
    }
    return coordinator.run(key, work, options);
  }

  burstRefreshScheduleLane(key, timerProperty, work, options = {}) {
    const coordinator = this.burstRefreshCoordinator;
    if (!coordinator || (!coordinator.isActive() && options.bypass !== true && !coordinator.hasQueued(key))) return false;
    const timer = this[timerProperty];
    if (timer !== null && timer !== undefined) {
      try {
        const cancel = typeof window !== "undefined" && typeof window.clearTimeout === "function" ? window.clearTimeout : clearTimeout;
        cancel(timer);
      } catch (_error) {}
      this[timerProperty] = null;
    }
    if (options.bypass === true) {
      coordinator.run(key, work, { bypass: true });
      return true;
    }
    coordinator.run(key, work);
    return true;
  }

  burstRefreshIsActive() {
    try { return Boolean(this.burstRefreshCoordinator && this.burstRefreshCoordinator.isActive()); } catch (_error) { return false; }
  }
}
