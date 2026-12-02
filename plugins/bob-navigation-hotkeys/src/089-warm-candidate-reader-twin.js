// Shared warm candidate reader for dependency gestures. Keep this fragment
// byte-identical in bob-navigation-hotkeys and task-status-cycler.
//
// The reader never writes. It maintains path-keyed metadata hints and
// verified content facts so navigation (590/427) and cycler (120/130/135)
// can read warm candidate notes instead of scanning the whole vault. Every
// behavior below is conservative: metadata alone never certifies a
// negative, a globally unique id, or a complete inbound set. Consumers that
// need such a proof run a content-backed pass over unknown/dirty eligible
// notes and fall back to the standalone full scan on a requested-id miss
// (the phase GUARD). Open buffers win over persisted text on every request,
// and an explicit source map overlays last.

const WARM_CANDIDATE_PARALLEL_LIMIT = 8;
const WARM_CANDIDATE_TWIN_VERSION = 1;

function warmCandidateNormalizePath(path) {
  const text = String(path || "").replace(/\\/g, "/").trim();
  if (!text) {
    return "";
  }
  const collapsed = text.replace(/\/{2,}/g, "/").replace(/^\.\//, "");
  if (
    !collapsed ||
    collapsed === "." ||
    collapsed.startsWith("/") ||
    /(^|\/)\.\.(\/|$)/.test(collapsed)
  ) {
    return "";
  }
  return collapsed;
}

function warmCandidateYield() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function warmCandidateEventPath(file) {
  if (!file) {
    return "";
  }
  if (typeof file === "string") {
    return warmCandidateNormalizePath(file);
  }
  return warmCandidateNormalizePath(file.path || "");
}

function warmCandidateSortedPaths(paths) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(paths) ? paths : []) {
    const normalized = warmCandidateNormalizePath(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  out.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  return out;
}

// Create one reader. Callbacks adapt the reader to the host plugin:
// - listEligiblePaths() returns the vault-relative markdown paths the
//   caller would scan (its existing path policy). A non-array return means
//   the vault list is unavailable and the next pass reports incomplete.
// - readMetadataHint(path) returns a plain hint object (listItems, block
//   ids, links/embeds) or null when metadata is unavailable, removed, or
//   the API is absent in the harness. Null never counts as a negative.
// - recognizeContent(text, path) returns compact facts for verified notes,
//   including verified negatives. A throw marks the note unreadable.
// - collectOpenBuffers() returns a Map of path to unsaved editor text.
// - readContent(path) reads one closed note (vault.cachedRead first).
// - shouldAbort() reports caller cancellation between batches.
// - prioritize(hint, path) scores eligible notes (higher reads first).
function createWarmCandidateReader(callbacks = {}) {
  const options = callbacks && typeof callbacks === "object" ? callbacks : {};
  const listEligiblePaths =
    typeof options.listEligiblePaths === "function"
      ? options.listEligiblePaths
      : () => [];
  const readMetadataHint =
    typeof options.readMetadataHint === "function"
      ? options.readMetadataHint
      : () => null;
  const recognizeContent =
    typeof options.recognizeContent === "function"
      ? options.recognizeContent
      : (text) => ({ text: String(text == null ? "" : text) });
  const collectOpenBuffers =
    typeof options.collectOpenBuffers === "function"
      ? options.collectOpenBuffers
      : () => new Map();
  const readContent =
    typeof options.readContent === "function"
      ? options.readContent
      : () => Promise.resolve(null);
  const shouldAbort =
    typeof options.shouldAbort === "function" ? options.shouldAbort : () => false;
  const prioritize =
    typeof options.prioritize === "function" ? options.prioritize : () => 0;

  let generation = 0;
  const hints = new Map();
  const facts = new Map();
  const failures = new Map();
  const dirty = new Set();
  let subscriptions = [];

  const bump = () => {
    generation += 1;
  };

  const markDirty = (path) => {
    const normalized = warmCandidateNormalizePath(path);
    if (!normalized) {
      return false;
    }
    dirty.add(normalized);
    bump();
    return true;
  };

  const reader = {
    get generation() {
      return generation;
    },

    invalidatePath(path) {
      return markDirty(path);
    },

    invalidateAll() {
      for (const path of facts.keys()) {
        dirty.add(path);
      }
      for (const path of hints.keys()) {
        dirty.add(path);
      }
      bump();
    },

    handleSettingsChanged() {
      reader.invalidateAll();
    },

    handleVaultCreate(file) {
      markDirty(warmCandidateEventPath(file));
    },

    handleVaultModify(file) {
      markDirty(warmCandidateEventPath(file));
    },

    handleVaultDelete(file) {
      const normalized = warmCandidateEventPath(file);
      if (!normalized) {
        return;
      }
      facts.delete(normalized);
      hints.delete(normalized);
      failures.delete(normalized);
      dirty.delete(normalized);
      bump();
    },

    handleVaultRename(file, oldPath) {
      const next = warmCandidateEventPath(file);
      const previous =
        typeof oldPath === "string"
          ? warmCandidateNormalizePath(oldPath)
          : warmCandidateEventPath(oldPath);
      if (previous) {
        facts.delete(previous);
        hints.delete(previous);
        failures.delete(previous);
        dirty.delete(previous);
      }
      if (next) {
        dirty.add(next);
      }
      bump();
    },

    handleMetadataChanged(file) {
      markDirty(warmCandidateEventPath(file));
    },

    attach(app) {
      reader.detach();
      const vault = app && app.vault ? app.vault : null;
      const cache = app && app.metadataCache ? app.metadataCache : null;
      const nextSubscriptions = [];
      const track = (subscribe) => {
        try {
          const ref = subscribe();
          if (ref) {
            nextSubscriptions.push(ref);
          }
        } catch (_error) {
          // Older harnesses lack event APIs; explicit invalidation still
          // keeps the reader conservative.
        }
      };
      if (vault && typeof vault.on === "function") {
        const off = (ref) => {
          try {
            if (
              vault.offref &&
              typeof vault.offref === "function" &&
              ref !== true
            ) {
              vault.offref(ref);
            } else if (typeof vault.off === "function" && ref && ref.name) {
              vault.off(ref.name, ref.handler);
            }
          } catch (_error) {
            // Best effort: unload clears local state regardless.
          }
        };
        for (const event of ["modify", "create", "delete", "rename"]) {
          track(() => {
            const handler = (file, oldPath) => {
              if (event === "delete") {
                reader.handleVaultDelete(file);
              } else if (event === "rename") {
                reader.handleVaultRename(file, oldPath);
              } else if (event === "create") {
                reader.handleVaultCreate(file);
              } else {
                reader.handleVaultModify(file);
              }
            };
            const ref = vault.on(event, handler);
            if (ref === undefined) {
              return true;
            }
            return () => off(ref);
          });
        }
      }
      if (cache && typeof cache.on === "function") {
        track(() => {
          const ref = cache.on("changed", (file) =>
            reader.handleMetadataChanged(file),
          );
          if (ref === undefined) {
            return true;
          }
          if (
            ref &&
            typeof ref === "object" &&
            typeof cache.offref === "function"
          ) {
            return () => {
              try {
                cache.offref(ref);
              } catch (_error) {
                // Best effort.
              }
            };
          }
          return () => {
            try {
              if (typeof cache.off === "function") {
                cache.off("changed", ref);
              }
            } catch (_error) {
              // Best effort.
            }
          };
        });
      }
      subscriptions = nextSubscriptions;
      return nextSubscriptions.length;
    },

    detach() {
      for (const dispose of subscriptions) {
        try {
          if (typeof dispose === "function") {
            dispose();
          }
        } catch (_error) {
          // Best effort.
        }
      }
      subscriptions = [];
    },

    unload() {
      reader.detach();
      hints.clear();
      facts.clear();
      failures.clear();
      dirty.clear();
      bump();
    },

    hintFor(path) {
      const normalized = warmCandidateNormalizePath(path);
      if (!normalized || !hints.has(normalized)) {
        return null;
      }
      return hints.get(normalized);
    },

    getFact(path) {
      const normalized = warmCandidateNormalizePath(path);
      if (!normalized || !facts.has(normalized)) {
        return undefined;
      }
      return facts.get(normalized);
    },

    hasVerified(path) {
      const normalized = warmCandidateNormalizePath(path);
      return Boolean(normalized) && facts.has(normalized) && !dirty.has(normalized);
    },

    verifiedPaths() {
      const out = [];
      for (const path of facts.keys()) {
        if (!dirty.has(path)) {
          out.push(path);
        }
      }
      out.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
      return out;
    },

    stats() {
      return Object.freeze({
        version: WARM_CANDIDATE_TWIN_VERSION,
        generation,
        hints: hints.size,
        verified: reader.verifiedPaths().length,
        dirty: dirty.size,
        failures: failures.size,
      });
    },

    // Content-backed discovery over unknown/dirty eligible notes. Open
    // buffers are recognized without a disk read; explicit sources overlay
    // last so the edited note being committed always wins. Closed notes
    // read in bounded parallel batches with a yield between batches.
    // Staged results publish only when no invalidation or cancellation
    // landed mid-pass; otherwise the pass reports superseded/aborted and
    // publishes nothing.
    async ensureContentInventory(request = {}) {
      const passGeneration = generation;
      const params =
        request && typeof request === "object" ? request : {};
      const explicitSources =
        params.explicitSources instanceof Map
          ? params.explicitSources
          : new Map();
      // Cold document consumers may need the note bodies they are already
      // required to read. Return those bodies to that one caller without
      // retaining a second copy in the reader's long-lived verified index.
      const includeContents = params.includeContents === true;
      let concurrency = Math.floor(
        params.concurrency == null
          ? WARM_CANDIDATE_PARALLEL_LIMIT
          : params.concurrency,
      );
      if (!Number.isFinite(concurrency) || concurrency < 1) {
        concurrency = WARM_CANDIDATE_PARALLEL_LIMIT;
      }
      const emptyResult = (extra = {}) => ({
        aborted: false,
        superseded: false,
        complete: false,
        unavailable: false,
        facts: new Map(),
        failures: [],
        readPaths: [],
        ...(includeContents ? { contents: new Map() } : {}),
        reused: 0,
        generation: passGeneration,
        ...extra,
      });
      if (shouldAbort()) {
        return emptyResult({ aborted: true });
      }
      let eligibleRaw = null;
      try {
        eligibleRaw = listEligiblePaths();
      } catch (_error) {
        eligibleRaw = null;
      }
      if (!Array.isArray(eligibleRaw)) {
        return emptyResult({ unavailable: true });
      }
      const eligible = warmCandidateSortedPaths(eligibleRaw);
      const eligibleSet = new Set(eligible);
      for (const path of [...facts.keys()]) {
        if (!eligibleSet.has(path)) {
          facts.delete(path);
          failures.delete(path);
          dirty.delete(path);
        }
      }
      for (const path of [...hints.keys()]) {
        if (!eligibleSet.has(path)) {
          hints.delete(path);
        }
      }

      let buffers = new Map();
      try {
        const collected = collectOpenBuffers();
        if (collected instanceof Map) {
          buffers = collected;
        }
      } catch (_error) {
        buffers = new Map();
      }
      const overlay = new Map();
      for (const [rawPath, content] of buffers) {
        const normalized = warmCandidateNormalizePath(rawPath);
        if (normalized && eligibleSet.has(normalized)) {
          overlay.set(normalized, String(content == null ? "" : content));
        }
      }
      for (const [rawPath, content] of explicitSources) {
        const normalized = warmCandidateNormalizePath(rawPath);
        if (normalized && eligibleSet.has(normalized)) {
          overlay.set(normalized, String(content == null ? "" : content));
        }
      }

      try {
        for (const path of eligible) {
          let hint = null;
          try {
            hint = readMetadataHint(path);
          } catch (_error) {
            hint = null;
          }
          hints.set(path, hint == null ? null : hint);
        }
      } catch (_error) {
        // Best effort: missing hints only change read order, never reuse.
      }

      const staged = new Map();
      const stagedFailures = new Map();
      const stagedContents = new Map();
      const scoreOf = (path) => {
        try {
          const score = prioritize(hints.get(path), path);
          return Number.isFinite(score) ? score : 0;
        } catch (_error) {
          return 0;
        }
      };
      for (const [path, text] of overlay) {
        if (shouldAbort() || generation !== passGeneration) {
          return emptyResult({
            aborted: shouldAbort(),
            superseded: generation !== passGeneration,
          });
        }
        try {
          staged.set(path, recognizeContent(text, path));
          if (includeContents) {
            stagedContents.set(path, text);
          }
          stagedFailures.delete(path);
        } catch (error) {
          staged.delete(path);
          stagedFailures.set(
            path,
            error && error.message ? error.message : String(error),
          );
        }
      }

      const queue = eligible.filter(
        (path) =>
          !overlay.has(path) &&
          (includeContents || !facts.has(path) || dirty.has(path)),
      );
      queue.sort((left, right) => {
        const delta = scoreOf(right) - scoreOf(left);
        if (delta !== 0) {
          return delta;
        }
        return left < right ? -1 : left > right ? 1 : 0;
      });

      const readPaths = [];
      for (let start = 0; start < queue.length; start += concurrency) {
        if (shouldAbort() || generation !== passGeneration) {
          return emptyResult({
            aborted: shouldAbort(),
            superseded: generation !== passGeneration,
          });
        }
        const batch = queue.slice(start, start + concurrency);
        const outcomes = await Promise.all(
          batch.map(async (path) => {
            let text = null;
            let failed = false;
            let message = "";
            try {
              text = await readContent(path);
            } catch (error) {
              failed = true;
              message = error && error.message ? error.message : String(error);
            }
            return { path, text, failed, message };
          }),
        );
        if (shouldAbort() || generation !== passGeneration) {
          return emptyResult({
            aborted: shouldAbort(),
            superseded: generation !== passGeneration,
          });
        }
        for (const outcome of batch.map(
          (path) => outcomes.find((entry) => entry.path === path),
        )) {
          if (!outcome) {
            continue;
          }
          readPaths.push(outcome.path);
          if (outcome.failed || typeof outcome.text !== "string") {
            staged.delete(outcome.path);
            stagedContents.delete(outcome.path);
            stagedFailures.set(
              outcome.path,
              outcome.message || "note could not be read",
            );
            continue;
          }
          try {
            staged.set(
              outcome.path,
              recognizeContent(outcome.text, outcome.path),
            );
            if (includeContents) {
              stagedContents.set(outcome.path, outcome.text);
            }
            stagedFailures.delete(outcome.path);
          } catch (error) {
            staged.delete(outcome.path);
            stagedContents.delete(outcome.path);
            stagedFailures.set(
              outcome.path,
              error && error.message ? error.message : String(error),
            );
          }
        }
        if (start + concurrency < queue.length) {
          await warmCandidateYield();
        }
      }
      if (shouldAbort() || generation !== passGeneration) {
        return emptyResult({
            aborted: shouldAbort(),
            superseded: generation !== passGeneration,
          });
      }

      for (const [path, value] of staged) {
        facts.set(path, value);
        failures.delete(path);
        dirty.delete(path);
      }
      for (const [path, message] of stagedFailures) {
        facts.delete(path);
        failures.set(path, message);
        dirty.delete(path);
      }
      for (const path of eligible) {
        if (!staged.has(path) && !stagedFailures.has(path)) {
          dirty.delete(path);
        }
      }

      const published = new Map();
      const publishedContents = includeContents ? new Map() : null;
      for (const path of eligible) {
        if (facts.has(path)) {
          published.set(path, facts.get(path));
        }
        if (includeContents && stagedContents.has(path)) {
          publishedContents.set(path, stagedContents.get(path));
        }
      }
      const failureList = [...failures]
        .filter(([path]) => eligibleSet.has(path))
        .map(([path, message]) => ({ path, message }))
        .sort((left, right) =>
          left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
        );
      const reused = eligible.filter(
        (path) => !overlay.has(path) && !readPaths.includes(path),
      ).length;
      return {
        aborted: false,
        superseded: false,
        complete: failureList.length === 0,
        unavailable: false,
        facts: published,
        failures: failureList,
        readPaths,
        ...(includeContents ? { contents: publishedContents } : {}),
        reused,
        generation: passGeneration,
      };
    },
  };

  return reader;
}
