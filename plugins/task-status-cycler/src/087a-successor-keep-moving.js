// Successor keep-moving loader (split from 087 to stay under the fragment cap). Uses the shared snapshot.
let successorKeepMovingCache = { key: null, result: true };

function resetSuccessorKeepMovingCache() {
  successorKeepMovingCache = { key: null, result: true };
  if (typeof resetSharedConfigSnapshotCache === "function") { try { resetSharedConfigSnapshotCache(); } catch (_error) {} }
}

function parseSuccessorKeepMoving(text) {
  let inPlan = false;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const top = line.match(/^([A-Za-z0-9_-]+)\s*:(.*)$/);
    if (top) {
      inPlan = top[1] === "plan";
      if (inPlan) {
        const rest = top[2].trim();
        const flow = rest.match(/keep_moving\s*:\s*([^,\s}]+)/i);
        if (flow) return parseSuccessorLinkUnblockedScalar(flow[1]);
        if (/^\{.*\}$/.test(rest)) return true;
      }
      continue;
    }
    if (inPlan) {
      const nested = line.match(/^\s+keep_moving\s*:\s*(\S+)/i);
      if (nested) return parseSuccessorLinkUnblockedScalar(nested[1]);
    }
  }
  return true;
}

// Same config path, stat cache, and conservative default as link_unblocked.
function loadKeepMoving(options = {}) {
  const env = options.env ||
    (typeof process !== "undefined" && process.env ? process.env : {});
  const osModule = options.osModule === undefined
    ? successorRequireOptionalNodeModule("os")
    : options.osModule;
  const fsModule = options.fsModule === undefined
    ? successorRequireOptionalNodeModule("fs")
    : options.fsModule;
  const configPath = options.configPath || successorPlanConfigPath({ env, osModule });
  if (!fsModule || typeof fsModule.readFileSync !== "function") return true;
  if (typeof sharedConfigSnapshot === "function") {
    try {
      const snapshot = sharedConfigSnapshot({ configPath, env, osModule, fsModule, parseYaml: null });
      if (snapshot && snapshot.status === "ok" && typeof snapshot.raw === "string") {
        let result = true;
        try {
          result = parseSuccessorKeepMoving(snapshot.raw);
        } catch (_error) {
          result = true;
        }
        const fingerprint = snapshot.fingerprint;
        const key = fingerprint == null ? null : `${configPath}|${fingerprint}`;
        if (key != null) successorKeepMovingCache = { key, result };
        return result;
      }
      if (snapshot && (snapshot.status === "missing" || snapshot.status === "invalid" || snapshot.status === "unreadable")) {
        const fingerprint = snapshot.fingerprint;
        const key = fingerprint == null ? null : `${configPath}|${fingerprint}`;
        const result = true;
        if (key != null) successorKeepMovingCache = { key, result };
        return result;
      }
    } catch (_error) {}
  }
  const statKey = successorConfigStatKey(fsModule, configPath);
  const key = statKey == null ? null : `${configPath}|${statKey}`;
  if (key != null && successorKeepMovingCache.key === key) return successorKeepMovingCache.result;
  let result = true;
  try {
    result = parseSuccessorKeepMoving(fsModule.readFileSync(configPath, "utf8"));
  } catch (_error) {
    result = true;
  }
  if (key != null) successorKeepMovingCache = { key, result };
  return result;
}
