// Task-relate writes through bob (`docs/task-relations.md` §23 MD9,
// the bridge phase of plan:202612/obsidian_moving_relations.md). The
// Links stage later previews and commits a moving cancel/complete
// label through `bob task relate` JSON, the way `api.taskMerge` runs
// `bob task merge`. Desktop-only: elsewhere every call resolves
// `desktop_only` and writes nothing. A binary missing planned write
// scope is an update-bob refusal, never a partial Undo.
const TASK_RELATE_API_VERSION = 1;
const TASK_RELATE_API_VIA = "bob-ledger-tools";
const TASK_RELATE_MOBILE_MESSAGE = "⛓ moving dependents needs the desktop app";
const TASK_RELATE_UPDATE_BOB_MESSAGE = "Update bob to move dependents";
const TASK_RELATE_UPDATE_LEDGER_MESSAGE = "Update Bob Ledger Tools to move dependents";

function taskRelateSha256Value(value) {
  return value === null || (typeof value === "string" && /^[0-9a-f]{64}$/.test(value));
}

function taskRelateVaultRelativePathValid(path) {
  if (typeof path !== "string" || path.length === 0) return false;
  if (path.includes("\0") || path !== path.trim()) return false;
  if (path.startsWith("/") || path.startsWith("\\") || path.startsWith("~")) return false;
  if (/^[a-zA-Z]:/.test(path)) return false;
  const normalized = path.replace(/\\/g, "/").replace(/\/+/g, "/");
  if (normalized.startsWith("/") || normalized.startsWith("./") || normalized.endsWith("/")) {
    return false;
  }
  const parts = normalized.split("/");
  if (parts.length === 0) return false;
  for (const part of parts) {
    if (!part || part === "." || part === "..") return false;
  }
  return true;
}

function taskRelateWriteImagesValid(images, plannedPaths) {
  if (!Array.isArray(images) || !Array.isArray(plannedPaths)) return false;
  const planned = new Set();
  for (const path of plannedPaths) {
    if (typeof path !== "string" || !taskRelateVaultRelativePathValid(path)) return false;
    if (planned.has(path)) return false;
    planned.add(path);
  }
  const seen = new Set();
  for (const image of images) {
    if (!image || typeof image !== "object" || Array.isArray(image)) return false;
    if (typeof image.path !== "string" || !taskRelateVaultRelativePathValid(image.path)) return false;
    if (!taskRelateSha256Value(image.before_sha256)) return false;
    if (!taskRelateSha256Value(image.after_sha256)) return false;
    if (seen.has(image.path)) return false;
    seen.add(image.path);
  }
  for (const path of planned) {
    if (!seen.has(path)) return false;
  }
  return true;
}

function taskRelateHasWriteScope(body) {
  return Array.isArray(body.planned_paths) &&
    taskRelateWriteImagesValid(body.write_images, body.planned_paths);
}

function taskRelateUnsupported(stderr) {
  return {
    ok: false,
    code: "unsupported",
    message: TASK_RELATE_UPDATE_BOB_MESSAGE,
    detail: statsFirstLine(stderr),
  };
}

function taskRelateDecodeReport(stdout, stderr) {
  const label = "bob task relate";
  let body;
  try {
    body = JSON.parse(String(stdout === undefined ? "" : stdout));
  } catch (_error) {
    return taskRelateUnsupported(stderr);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      code: "bad-shape",
      message: `${label} returned an unexpected JSON shape.`,
      detail: statsFirstLine(stderr),
    };
  }
  if (body.schema_version !== TASK_RELATE_API_VERSION) {
    return {
      ok: false,
      code: "bad-version",
      message: `${label} returned an unsupported schema version.`,
      detail: statsFirstLine(stderr),
    };
  }
  if (body.ok === false) {
    const error = body.error && typeof body.error === "object" && !Array.isArray(body.error)
      ? body.error
      : {};
    const outcome = {
      ok: false,
      code: typeof error.code === "string" && error.code ? error.code : "bob-error",
      message: typeof error.message === "string" && error.message
        ? error.message
        : `${label} reported an error.`,
      detail: statsFirstLine(stderr),
      error,
    };
    if (Array.isArray(body.applied)) outcome.applied = body.applied;
    if (Array.isArray(body.warnings)) outcome.warnings = body.warnings;
    if (taskRelateHasWriteScope(body)) {
      outcome.planned_paths = body.planned_paths;
      outcome.write_images = body.write_images;
    }
    return outcome;
  }
  if (
    !Array.isArray(body.relation_updates) ||
    !Array.isArray(body.relation_cancels) ||
    !Array.isArray(body.relation_completes)
  ) {
    return {
      ok: false,
      code: "bad-shape",
      message: `${label} returned a report without relation rows.`,
      detail: statsFirstLine(stderr),
    };
  }
  if (!taskRelateHasWriteScope(body)) {
    return taskRelateUnsupported(stderr);
  }
  return { ok: true, report: body };
}

// `bob task relate --help` is the capability probe. A successful spawn
// has a null exit code in bobSpawnJson, so treat null as success and
// look for the subcommand in stdout.
function taskRelateDecodeHelp(stdout, stderr, exitCode) {
  if (exitCode !== null && exitCode !== 0) {
    return taskRelateUnsupported(stderr);
  }
  const text = String(stdout === undefined ? "" : stdout);
  if (/\btask relate\b/i.test(text) || /\bbob-task-relate\b/i.test(text)) {
    return { ok: true, report: { present: true } };
  }
  return taskRelateUnsupported(stderr);
}

function taskRelateLocatorList(refs) {
  const seen = new Set();
  const out = [];
  const list = Array.isArray(refs) ? refs : null;
  if (!list) {
    return { ok: false, locators: [] };
  }
  for (const ref of list) {
    const locator = taskMergeLocatorText(ref);
    if (!locator) {
      return { ok: false, locators: [] };
    }
    if (seen.has(locator)) continue;
    seen.add(locator);
    out.push(locator);
  }
  return { ok: true, locators: out };
}

function taskRelatePicksArg(picks) {
  if (picks === undefined || picks === null) return null;
  if (picks === "none") return "none";
  if (typeof picks === "string") {
    const text = picks.trim();
    return text ? text : null;
  }
  if (!Array.isArray(picks)) return null;
  const keys = [];
  for (const pick of picks) {
    if (pick === "none") {
      if (!keys.includes("none")) keys.push("none");
      continue;
    }
    const key = String((pick && pick.key) || "").trim();
    if (key && !keys.includes(key)) keys.push(key);
  }
  if (keys.length === 0) return null;
  if (keys.length === 1 && keys[0] === "none") return "none";
  return keys.join(",");
}

function taskRelateArgs(request) {
  const input = request && typeof request === "object" ? request : {};
  const sources = taskRelateLocatorList(input.sources);
  const target = taskMergeLocatorText(input.target);
  if (!sources.ok || sources.locators.length === 0 || !target) {
    return {
      ok: false,
      code: "missing",
      message: "Relating needs source tasks and one target task.",
    };
  }
  const args = ["task", "relate"];
  if (input.dryRun === true) args.push("--dry-run");
  else args.push("-o");
  args.push("-f", "json");
  const label = input.label === undefined || input.label === null
    ? ""
    : String(input.label);
  if (label) args.push("-l", label);
  const picks = taskRelatePicksArg(input.picks);
  if (picks !== null) args.push("-p", picks);
  args.push("-t", target, ...sources.locators);
  return { ok: true, args };
}

class BobLedgerToolsTaskRelateMixin {
  taskRelateApi() {
    if (!this.taskRelateApiValue) {
      const plugin = this;
      this.taskRelateApiValue = Object.freeze({
        version: TASK_RELATE_API_VERSION,
        capability: () => plugin.apiTaskRelateCapability(),
        preview: (sources, target, label, picks, options) =>
          plugin.apiTaskRelatePreview(sources, target, label, picks, options),
        apply: (sources, target, label, picks, options) =>
          plugin.apiTaskRelateApply(sources, target, label, picks, options),
      });
    }
    return this.taskRelateApiValue;
  }

  taskRelateIsDesktop() {
    try {
      return typeof Platform !== "undefined" && Platform && Platform.isDesktopApp === true;
    } catch (_error) {
      return false;
    }
  }

  taskRelateResolvedBobPath() {
    try {
      const resolved = typeof this.apiStatsBobPath === "function"
        ? this.apiStatsBobPath()
        : { path: "bob", source: "path" };
      if (resolved && typeof resolved.path === "string" && resolved.path) {
        return resolved.path;
      }
    } catch (_error) {
      // Fall through to the PATH name.
    }
    return "bob";
  }

  taskRelateSpawn(args, spawnOptions = {}) {
    if (!this.taskRelateIsDesktop()) {
      return Promise.resolve({
        ok: false,
        code: "desktop_only",
        message: TASK_RELATE_MOBILE_MESSAGE,
      });
    }
    const opts = spawnOptions && typeof spawnOptions === "object" ? spawnOptions : {};
    return bobSpawnJson(args, opts.decode || taskRelateDecodeReport, {
      commandLabel: typeof opts.commandLabel === "string" && opts.commandLabel
        ? opts.commandLabel
        : "bob task relate",
      resolveBobPath: () =>
        typeof this.apiStatsBobPath === "function"
          ? this.apiStatsBobPath()
          : { path: "bob", source: "path" },
      getVaultPath: () => this.statsVaultBasePath(),
      timeout: BOB_SPAWN_TIMEOUT_MS,
      maxBuffer: BOB_SPAWN_MAX_BUFFER,
      firstLine: statsFirstLine,
    });
  }

  taskRelateRememberCapability(result) {
    if (!result || result.ok !== true) return;
    const path = this.taskRelateResolvedBobPath();
    this.taskRelateCapabilityCache = {
      path,
      result: { ok: true, present: true },
    };
  }

  taskRelateWarmCapability() {
    try {
      if (!this.taskRelateIsDesktop()) return;
      void this.apiTaskRelateCapability();
    } catch (_error) {
      // Capability probe is best-effort at load.
    }
  }

  async apiTaskRelateCapability() {
    if (!this.taskRelateIsDesktop()) {
      return {
        ok: false,
        code: "desktop_only",
        message: TASK_RELATE_MOBILE_MESSAGE,
        present: false,
      };
    }
    const path = this.taskRelateResolvedBobPath();
    if (this.taskRelateCapabilityCache && this.taskRelateCapabilityCache.path === path) {
      return this.taskRelateCapabilityCache.result;
    }
    if (this.taskRelateCapabilityPending && this.taskRelateCapabilityPending.path === path) {
      return this.taskRelateCapabilityPending.promise;
    }
    const promise = (async () => {
      const probed = await this.taskRelateSpawn(["task", "relate", "--help"], {
        decode: taskRelateDecodeHelp,
        commandLabel: "bob task relate --help",
      });
      if (probed && probed.ok === true) {
        const result = { ok: true, present: true };
        this.taskRelateCapabilityCache = { path, result };
        return result;
      }
      const code = probed && probed.code ? String(probed.code) : "failed";
      if (code === "desktop_only") {
        return {
          ok: false,
          code: "desktop_only",
          message: TASK_RELATE_MOBILE_MESSAGE,
          present: false,
        };
      }
      if (code === "unsupported" || code === "bad-shape" || code === "bad-version") {
        const result = {
          ok: false,
          code: "unsupported",
          message: TASK_RELATE_UPDATE_BOB_MESSAGE,
          present: false,
        };
        this.taskRelateCapabilityCache = { path, result };
        return result;
      }
      return {
        ok: false,
        code: code || "pending",
        message: (probed && probed.message) || "bob task relate is not confirmed yet.",
        present: false,
        pending: true,
      };
    })();
    this.taskRelateCapabilityPending = { path, promise };
    try {
      return await promise;
    } finally {
      if (this.taskRelateCapabilityPending && this.taskRelateCapabilityPending.path === path) {
        this.taskRelateCapabilityPending = null;
      }
    }
  }

  async apiTaskRelatePreview(sources, target, label, picks, options = {}) {
    try {
      const planned = taskRelateArgs({
        dryRun: true,
        sources,
        target,
        label,
        picks,
      });
      if (!planned.ok) return planned;
      const result = await this.taskRelateSpawn(planned.args);
      this.taskRelateRememberCapability(result);
      const opts = options && typeof options === "object" ? options : {};
      if (opts.via !== undefined && result && typeof result === "object") {
        return { ...result, via: TASK_RELATE_API_VIA };
      }
      return result;
    } catch (_error) {
      return { ok: false, code: "failed", message: "bob task relate preview failed." };
    }
  }

  async apiTaskRelateApply(sources, target, label, picks, options = {}) {
    try {
      const planned = taskRelateArgs({
        dryRun: false,
        sources,
        target,
        label,
        picks,
      });
      if (!planned.ok) return planned;
      const result = await this.taskRelateSpawn(planned.args);
      this.taskRelateRememberCapability(result);
      const opts = options && typeof options === "object" ? options : {};
      if (opts.via !== undefined && result && typeof result === "object") {
        return { ...result, via: TASK_RELATE_API_VIA };
      }
      return result;
    } catch (_error) {
      return { ok: false, code: "failed", message: "bob task relate failed." };
    }
  }
}
