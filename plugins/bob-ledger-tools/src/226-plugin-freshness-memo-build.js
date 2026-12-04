class BobLedgerToolsFreshnessMemoMixin {
  freshnessEnsureNoteCache() {
    if (!(this.freshnessNoteCache instanceof Map)) {
      this.freshnessNoteCache = new Map();
    }
    if (!(this.freshnessIdentityFacts instanceof Map)) {
      this.freshnessIdentityFacts = new Map();
    }
    return this.freshnessNoteCache;
  }

  freshnessClearNoteCache() {
    if (this.freshnessNoteCache instanceof Map) {
      this.freshnessNoteCache.clear();
    } else {
      this.freshnessNoteCache = new Map();
    }
    if (this.freshnessIdentityFacts instanceof Map) {
      this.freshnessIdentityFacts.clear();
    } else {
      this.freshnessIdentityFacts = new Map();
    }
    this.freshnessNoteCacheEpoch = null;
  }

  freshnessInvalidateNotePath(file, fallback) {
    const path = freshnessPathFromVaultRef(file, fallback);
    if (!path) {
      return false;
    }
    const cache = this.freshnessEnsureNoteCache();
    const had = cache.delete(path);
    this.freshnessNoteCacheGen = (this.freshnessNoteCacheGen || 0) + 1;
    return had;
  }

  setupFreshnessNoteCacheInvalidation() {
    this.freshnessEnsureNoteCache();
    const vault = this.app && this.app.vault;
    if (!vault || typeof vault.on !== "function") {
      return;
    }
    if (typeof this.registerEvent !== "function") {
      return;
    }
    try {
      this.registerEvent(
        vault.on("create", (file) => {
          this.freshnessInvalidateNotePath(file);
        }),
      );
      this.registerEvent(
        vault.on("modify", (file) => {
          this.freshnessInvalidateNotePath(file);
        }),
      );
      this.registerEvent(
        vault.on("delete", (file) => {
          this.freshnessInvalidateNotePath(file);
        }),
      );
      this.registerEvent(
        vault.on("rename", (file, oldPath) => {
          this.freshnessInvalidateNotePath(oldPath);
          this.freshnessInvalidateNotePath(file);
        }),
      );
    } catch (error) {
      // Older harnesses omit vault events; the Tasks generation still
      // drives rebuilds.
    }
  }

  freshnessEvaluateNoteTasks(entries, context, dateText, config) {
    const rows = [];
    const fullEvaluated = [];
    for (const entry of entries) {
      const row = freshnessRowFromTask(entry.task, entry.index, context);
      rows.push(row);
      try {
        fullEvaluated.push(freshnessEvaluate(row, dateText, config));
      } catch (error) {
        fullEvaluated.push(undefined);
      }
    }
    return { rows, fullEvaluated };
  }

  freshnessBuildMemo(tasks, dateText, snapshot, todayStamp) {
    const list = Array.isArray(tasks) ? tasks : [];
    const todayDay = freshnessDayNumberForDateText(dateText);
    const context = this.freshnessContextFor(list, dateText, todayDay);
    const cache = this.freshnessEnsureNoteCache();
    const groups = freshnessGroupTasksByPath(list);
    const signatures = new Map();
    const identities = [];
    let unrepresentable = false;
    for (const [path, entries] of groups) {
      const signed = freshnessNoteInputSignature(entries, context, list, path);
      if (!signed || signed.unrepresentable) {
        unrepresentable = true;
        break;
      }
      signatures.set(path, signed);
      for (const identity of signed.identities) {
        identities.push(identity);
      }
    }
    if (unrepresentable) {
      this.freshnessClearNoteCache();
    }
    const changedIdentities = unrepresentable
      ? new Set()
      : freshnessChangedIdentityKeys(this.freshnessIdentityFacts, identities);
    const dirty = new Set();
    if (!unrepresentable) {
      for (const [path, cached] of cache) {
        if (freshnessNoteDependsOnIdentities(cached, changedIdentities)) {
          dirty.add(path);
        }
      }
      for (const [path, signed] of signatures) {
        const cached = cache.get(path);
        const entries = groups.get(path) || [];
        if (
          !cached ||
          cached.signature !== signed.key ||
          dirty.has(path) ||
          !Array.isArray(cached.rows) ||
          cached.rows.length !== entries.length ||
          !Array.isArray(cached.fullEvaluated) ||
          cached.fullEvaluated.length !== entries.length
        ) {
          dirty.add(path);
        }
      }
    }

    const nextCache = new Map();
    const rows = new Array(list.length);
    const fullEvaluated = new Array(list.length);
    for (const [path, entries] of groups) {
      const signed = signatures.get(path);
      const cached = cache.get(path);
      const rebuild =
        unrepresentable ||
        dirty.has(path) ||
        !cached ||
        !signed ||
        cached.signature !== signed.key;
      const built = rebuild
        ? this.freshnessEvaluateNoteTasks(
            entries,
            context,
            dateText,
            snapshot.config,
          )
        : {
            rows: cached.rows,
            fullEvaluated: cached.fullEvaluated,
          };
      for (let local = 0; local < entries.length; local += 1) {
        const globalIndex = entries[local].index;
        rows[globalIndex] = built.rows[local];
        fullEvaluated[globalIndex] = built.fullEvaluated[local];
      }
      nextCache.set(path, {
        signature: signed ? signed.key : "",
        rows: built.rows,
        fullEvaluated: built.fullEvaluated,
        tokens: signed && Array.isArray(signed.tokens) ? signed.tokens : [],
        identities:
          signed && Array.isArray(signed.identities) ? signed.identities : [],
      });
    }
    this.freshnessNoteCache = nextCache;
    const identityFacts = new Map();
    for (const fact of identities) {
      if (fact && fact.key) {
        identityFacts.set(fact.key, fact);
      }
    }
    this.freshnessIdentityFacts = identityFacts;

    const queue = freshnessQueue(rows, dateText, snapshot.config, fullEvaluated);
    const counts = freshnessCounts(rows, dateText, snapshot.config, fullEvaluated);
    const lints = freshnessCollectLints(
      rows,
      dateText,
      snapshot.config,
      fullEvaluated,
    );
    const configLints = [];
    let configPath = "";
    if (
      (snapshot.config && snapshot.config.deprecatedStaleBudget) ||
      (snapshot.config &&
        Array.isArray(snapshot.config.stagesInvalid) &&
        snapshot.config.stagesInvalid.length > 0)
    ) {
      try {
        configPath =
          typeof planConfigPath === "function" ? planConfigPath() : "";
      } catch (error) {
        configPath = "";
      }
    }
    if (snapshot.config && snapshot.config.deprecatedStaleBudget) {
      configLints.push({
        code: "freshness_stale_daily_budget_deprecated",
        path: String(configPath || ""),
        line: null,
        message:
          FRESHNESS_LINT_MESSAGES[
            "freshness_stale_daily_budget_deprecated"
          ] || "freshness_stale_daily_budget_deprecated",
      });
    }
    for (const item of snapshot.config &&
    Array.isArray(snapshot.config.stagesInvalid)
      ? snapshot.config.stagesInvalid
      : []) {
      if (!item || typeof item.key !== "string" || typeof item.problem !== "string") {
        continue;
      }
      configLints.push({
        code: "freshness_stages_invalid",
        path: String(configPath || ""),
        line: null,
        message: freshnessStagesInvalidMessage(item),
      });
    }
    lints.unshift(...configLints);
    const rank = new Map(queue.map((entry, index) => [entry.key, index]));
    const indexByTask = new Map();
    for (let index = 0; index < list.length; index += 1) {
      const task = list[index];
      if (task && typeof task === "object" && !indexByTask.has(task)) {
        indexByTask.set(task, index);
      }
    }
    const keyCounts = new Map();
    for (const row of rows) {
      if (!row || typeof row !== "object") {
        continue;
      }
      const key = freshnessRowKey(row);
      keyCounts.set(key, (keyCounts.get(key) || 0) + 1);
    }
    const evaluatedByIndex = [];
    const evaluatedByKey = new Map();
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const evaluated = fullEvaluated[rowIndex];
      if (!row || !evaluated || typeof evaluated !== "object") {
        continue;
      }
      try {
        const entry = freshnessLookupFromEvaluated(evaluated);
        evaluatedByIndex[rowIndex] = entry;
        if (keyCounts.get(freshnessRowKey(row)) === 1) {
          evaluatedByKey.set(freshnessRowKey(row), entry);
        }
      } catch (error) {
        // One bad row never breaks the snapshot; lookups miss and use
        // the per-row fallback instead.
      }
    }
    return {
      tasks,
      dateText,
      frontGen: this.freshnessFrontGen || 0,
      configKey: JSON.stringify([snapshot.config, snapshot.invalid]),
      config: snapshot.config,
      invalid: snapshot.invalid,
      todayStamp: typeof todayStamp === "string" ? todayStamp : null,
      tasksGen: this.freshnessTasksGen || 0,
      noteCacheGen: this.freshnessNoteCacheGen || 0,
      tasksAvailable: Array.isArray(tasks),
      rows,
      indexByTask,
      evaluatedByIndex,
      evaluatedByKey,
      evaluatedFullByIndex: fullEvaluated,
      queue,
      counts,
      lints,
      rank,
      dueKeys: queue.map((entry) => entry.key),
    };
  }
}
