// `relations.cancel_labels` loader (`docs/task-relations.md` §17 CL2).
// Missing/null/empty is a valid empty policy. Invalid containers warn once
// and cancel nothing; invalid entries warn and are skipped; duplicate keys
// collapse. Read/parse failures never keep an older effectful policy.
// Independent of `linked_from_lines`. Cache by mtime/size so the next
// gesture sees an edit, and cache warnings so an unchanged bad file does
// not spam.

const RELATIONS_CANCEL_LABELS_LIST_WARNING =
  "invalid relations.cancel_labels in %s: expected a list of relation labels; cancelling nothing";

let relationsCancelLabelsConfigCache = {
  key: null,
  value: emptyRelationsCancelLabels(),
};
let relationsCancelLabelsWarnedKey = null;

function emptyRelationsCancelLabels() {
  return Object.freeze({
    keys: Object.freeze([]),
    labels: Object.freeze({}),
    moving: Object.freeze([]),
  });
}

function resetRelationsCancelLabelsConfigCache() {
  if (typeof resetSharedConfigSnapshotCache === "function") { try { resetSharedConfigSnapshotCache(); } catch (_error) {} }
  if (typeof resetRelationsCloseLabelsConfigCache === "function") {
    resetRelationsCloseLabelsConfigCache();
    return;
  }
  relationsCancelLabelsConfigCache = {
    key: null,
    value: emptyRelationsCancelLabels(),
  };
  relationsCancelLabelsWarnedKey = null;
}

function freezeRelationsCancelLabels(keys, labels, moving) {
  const movingKeys = Array.isArray(moving) ? moving.slice() : [];
  return Object.freeze({
    keys: Object.freeze(keys.slice()),
    labels: Object.freeze({ ...labels }),
    moving: Object.freeze(movingKeys),
  });
}

function relationCloseMovesDependents(key, closeConfig) {
  const normalized = relationCancelLabelKey(key);
  if (!normalized || !closeConfig) return false;
  const inMoving = (list) => {
    if (!list) return false;
    if (Array.isArray(list.moving)) return list.moving.includes(normalized);
    return false;
  };
  return inMoving(closeConfig.cancel) || inMoving(closeConfig.complete);
}

function emitRelationsCancelLabelWarnings(messages, cacheKey, emit) {
  if (!Array.isArray(messages) || messages.length === 0) return;
  if (cacheKey != null && relationsCancelLabelsWarnedKey === cacheKey) return;
  if (cacheKey != null) relationsCancelLabelsWarnedKey = cacheKey;
  const warn =
    typeof emit === "function"
      ? emit
      : typeof console !== "undefined" && typeof console.warn === "function"
        ? (text) => console.warn(text)
        : null;
  if (!warn) return;
  for (const message of messages) warn(message);
}

function loadRelationsCancelLabels(options = {}) {
  if (typeof loadRelationsCloseLabels === "function") {
    return loadRelationsCloseLabels(options).cancel;
  }
  const empty = emptyRelationsCancelLabels();
  const env =
    options.env ||
    (typeof process !== "undefined" && process.env ? process.env : {});
  const osModule =
    options.osModule === undefined
      ? requireOptionalNodeModule("os")
      : options.osModule;
  const fsModule =
    options.fsModule === undefined
      ? requireOptionalNodeModule("fs")
      : options.fsModule;
  if (!fsModule || typeof fsModule.readFileSync !== "function") {
    relationsCancelLabelsConfigCache = { key: null, value: empty };
    return empty;
  }
  const configPath =
    options.configPath || getBulletPropertyConfigPath({ env, osModule });
  if (typeof sharedConfigSnapshot === "function") {
    try {
      const parseOpt = options.parseYaml === undefined ? parseYaml : options.parseYaml;
      const snapshot = sharedConfigSnapshot({ configPath, env, osModule, fsModule, parseYaml: typeof parseOpt === "function" ? parseOpt : null });
      if (snapshot && (snapshot.status === "missing" || snapshot.status === "invalid" || snapshot.status === "unreadable" || snapshot.status === "unstable" || snapshot.status === "unavailable")) {
        const fingerprint = snapshot.fingerprint;
        const key = fingerprint == null ? null : `${configPath}|${fingerprint}`;
        const empty = emptyRelationsCancelLabels();
        if (key != null) relationsCancelLabelsConfigCache = { key, value: empty };
        else relationsCancelLabelsConfigCache = { key: null, value: empty };
        return empty;
      }
      if (snapshot && snapshot.status === "ok" && typeof snapshot.raw === "string") {
        // Fall through to shared parsed path below by reusing snapshot raw/parsed.
        // Mark shared use so the legacy read is skipped.
        options = { ...options, __sharedRaw: snapshot.raw, __sharedParsed: snapshot.parsed, __sharedKey: snapshot.fingerprint == null ? null : `${configPath}|${snapshot.fingerprint}` };
      }
    } catch (_error) {}
  }
  const sharedKey = options.__sharedKey !== undefined ? options.__sharedKey : null;
  const statKey = sharedKey !== null ? sharedKey.split("|").slice(1).join("|") || null : blocksLinesConfigStatKey(fsModule, configPath);
  const key = options.__sharedKey !== undefined ? options.__sharedKey : (statKey == null ? null : `${configPath}|${statKey}`);
  if (key != null && relationsCancelLabelsConfigCache.key === key) {
    return relationsCancelLabelsConfigCache.value;
  }

  const storeEmpty = () => {
    if (key != null) {
      relationsCancelLabelsConfigCache = { key, value: empty };
    } else {
      relationsCancelLabelsConfigCache = { key: null, value: empty };
    }
    return empty;
  };

  let rawConfig = options.__sharedRaw !== undefined ? options.__sharedRaw : null;
  let config = options.__sharedParsed !== undefined ? options.__sharedParsed : null;
  if (rawConfig === null || config === null) {
    try {
      rawConfig = fsModule.readFileSync(configPath, "utf8");
    } catch (_error) {
      return storeEmpty();
    }

    const parse = options.parseYaml === undefined ? parseYaml : options.parseYaml;
    if (typeof parse !== "function") {
      return storeEmpty();
    }

    try {
      config = parse(rawConfig);
    } catch (_error) {
      return storeEmpty();
    }
  }

  const warn = options.warn;
  const warnings = [];
  const relations = config && config.relations;
  if (!relations || relations.cancel_labels === undefined) {
    return storeEmpty();
  }
  const value = relations.cancel_labels;
  if (value === null) {
    return storeEmpty();
  }
  if (!Array.isArray(value)) {
    warnings.push(
      RELATIONS_CANCEL_LABELS_LIST_WARNING.replace("%s", configPath),
    );
    emitRelationsCancelLabelWarnings(warnings, key, warn);
    return storeEmpty();
  }

  const keys = [];
  const labels = {};
  const seen = new Set();
  for (const entry of value) {
    if (typeof entry !== "string") {
      warnings.push(
        `invalid relations.cancel_labels entry in ${configPath}: expected a relation label string`,
      );
      continue;
    }
    const normalized = normalizeRelationLabel(entry);
    if (!normalized) {
      warnings.push(
        `invalid relations.cancel_labels entry in ${configPath}: not a legal relation label`,
      );
      continue;
    }
    const labelKey = relationCancelLabelKey(normalized);
    if (!labelKey || seen.has(labelKey)) continue;
    seen.add(labelKey);
    keys.push(labelKey);
    labels[labelKey] = normalized;
  }
  emitRelationsCancelLabelWarnings(warnings, key, warn);

  const loaded = freezeRelationsCancelLabels(keys, labels);
  if (key != null) {
    relationsCancelLabelsConfigCache = { key, value: loaded };
  } else {
    relationsCancelLabelsConfigCache = { key: null, value: loaded };
  }
  return loaded;
}
