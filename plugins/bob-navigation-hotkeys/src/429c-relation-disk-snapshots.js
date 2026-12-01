// Uncached vault-disk snapshots for relation Undo (bridge phase of
// plan:202612/obsidian_moving_relations.md). Merge postimages and the
// later moving-close commit read these bytes, never `cachedRead` or an
// editor `getValue`. Created files are a null preimage. Duplicate open
// editors that disagree are a refusal, not an arbitrary choice.
const RELATION_DISK_EDITOR_CONFLICT_MESSAGE =
  "Open notes disagree; save or close the duplicate editors before moving dependents.";
const RELATION_DISK_SAVE_FAILED_MESSAGE =
  "Could not save the open notes before moving dependents.";

function sha256HexExactBytes(bytes) {
  if (bytes == null) return null;
  const nodeCrypto = requireOptionalNodeModule("crypto");
  if (!nodeCrypto || typeof nodeCrypto.createHash !== "function") return null;
  try {
    const hash = nodeCrypto.createHash("sha256");
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(bytes)) {
      hash.update(bytes);
    } else if (typeof Uint8Array !== "undefined" && bytes instanceof Uint8Array) {
      hash.update(bytes);
    } else if (typeof ArrayBuffer !== "undefined" && bytes instanceof ArrayBuffer) {
      hash.update(typeof Buffer !== "undefined" ? Buffer.from(bytes) : new Uint8Array(bytes));
    } else if (typeof bytes === "string") {
      hash.update(bytes, "utf8");
    } else {
      return null;
    }
    return hash.digest("hex");
  } catch (_error) {
    return null;
  }
}

function relationDiskWantedPaths(paths) {
  const wanted = [];
  const seen = new Set();
  for (const raw of Array.isArray(paths) ? paths : []) {
    const path = normalizeVaultRelativePath(String(raw || ""));
    if (!path || seen.has(path)) continue;
    seen.add(path);
    wanted.push(path);
  }
  return wanted;
}

function collectRelationDiskEditorTexts(app, wanted) {
  const wantedSet = new Set(Array.isArray(wanted) ? wanted : []);
  const byPath = new Map();
  const workspace = app && app.workspace;
  if (!workspace) return { ok: true, texts: byPath };
  const leaves = [];
  try {
    if (typeof workspace.iterateAllLeaves === "function") {
      workspace.iterateAllLeaves((leaf) => leaves.push(leaf));
    } else if (typeof workspace.getLeavesOfType === "function") {
      for (const type of ["markdown"]) {
        try {
          for (const leaf of workspace.getLeavesOfType(type) || []) leaves.push(leaf);
        } catch (_typeError) {
          // Other leaf types are not Markdown editors.
        }
      }
    }
  } catch (_error) {
    return { ok: true, texts: byPath };
  }
  for (const leaf of leaves) {
    try {
      const view = leaf && leaf.view;
      const file = view && view.file;
      const editor = view && view.editor;
      if (!file || !editor || typeof editor.getValue !== "function") continue;
      const path = normalizeVaultRelativePath(file.path || "");
      if (!path || (wantedSet.size > 0 && !wantedSet.has(path))) continue;
      const value = String(editor.getValue() || "");
      if (!byPath.has(path)) {
        byPath.set(path, { text: value, views: [view] });
        continue;
      }
      const entry = byPath.get(path);
      if (entry.text !== value) {
        return { ok: false, code: "editor-conflict", message: RELATION_DISK_EDITOR_CONFLICT_MESSAGE };
      }
      entry.views.push(view);
    } catch (_leafError) {
      // An unreadable buffer is not disk text.
    }
  }
  return { ok: true, texts: byPath };
}

async function readVaultDiskText(app, path) {
  const normalized = normalizeVaultRelativePath(path || "");
  if (!normalized) return null;
  try {
    const vault = app && app.vault;
    if (!vault) return null;
    if (vault.adapter && typeof vault.adapter.read === "function") {
      try {
        return String(await vault.adapter.read(normalized));
      } catch (_missing) {
        return null;
      }
    }
    if (typeof vault.read === "function") {
      const file = typeof vault.getAbstractFileByPath === "function"
        ? vault.getAbstractFileByPath(normalized)
        : null;
      if (!file) return null;
      try {
        return String(await vault.read(file));
      } catch (_missing) {
        return null;
      }
    }
    return null;
  } catch (_error) {
    return null;
  }
}

async function readVaultDiskBytes(app, path) {
  const normalized = normalizeVaultRelativePath(path || "");
  if (!normalized) return null;
  try {
    const vault = app && app.vault;
    if (!vault) return null;
    if (vault.adapter && typeof vault.adapter.readBinary === "function") {
      try {
        const bytes = await vault.adapter.readBinary(normalized);
        if (bytes == null) return null;
        if (typeof Buffer !== "undefined" && Buffer.isBuffer(bytes)) return bytes;
        if (typeof Uint8Array !== "undefined" && bytes instanceof Uint8Array) return bytes;
        if (typeof ArrayBuffer !== "undefined" && bytes instanceof ArrayBuffer) {
          return typeof Buffer !== "undefined" ? Buffer.from(bytes) : new Uint8Array(bytes);
        }
      } catch (_missing) {
        return null;
      }
    }
    const text = await readVaultDiskText(app, normalized);
    if (text === null) return null;
    return typeof Buffer !== "undefined" ? Buffer.from(text, "utf8") : text;
  } catch (_error) {
    return null;
  }
}

async function saveRelationDiskEditors(app, wanted) {
  const collected = collectRelationDiskEditorTexts(app, wanted);
  if (!collected.ok) return collected;
  const seen = new Set();
  for (const entry of collected.texts.values()) {
    for (const view of entry.views || []) {
      if (!view || seen.has(view)) continue;
      seen.add(view);
      if (typeof view.save !== "function") {
        return { ok: false, code: "save-failed", message: RELATION_DISK_SAVE_FAILED_MESSAGE };
      }
      try {
        await view.save();
      } catch (_error) {
        return { ok: false, code: "save-failed", message: RELATION_DISK_SAVE_FAILED_MESSAGE };
      }
    }
  }
  return { ok: true };
}

async function snapshotVaultDiskPaths(app, paths, options = {}) {
  const wanted = relationDiskWantedPaths(paths);
  const collected = collectRelationDiskEditorTexts(app, wanted);
  if (!collected.ok) return collected;
  const opts = options && typeof options === "object" ? options : {};
  if (opts.save === true) {
    const saved = await saveRelationDiskEditors(app, wanted);
    if (!saved || saved.ok !== true) return saved;
  }
  const snapshots = [];
  for (const path of wanted) {
    const text = await readVaultDiskText(app, path);
    let sha256 = null;
    if (text !== null) {
      const bytes = await readVaultDiskBytes(app, path);
      sha256 = sha256HexExactBytes(bytes != null ? bytes : text);
    }
    snapshots.push({ path, text, sha256 });
  }
  return { ok: true, snapshots };
}
