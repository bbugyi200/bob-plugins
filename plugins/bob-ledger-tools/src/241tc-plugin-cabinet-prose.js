// Derived Prose cabinet (bob-cli-rz prose_cabinet): a passive content
// provider that lists direct child prose notes on area, project, and prose
// cards. No absorption claim, no Sync action, nothing hidden: extracted
// children's authored stubs in the parent stay visible and untouched. The
// label reuses the nav-groups ring label (prose title rule: title:, else
// alias, else stem); the dek is the child's one-line summary: from the
// metadata cache. Synchronous, never throws, never writes, never spawns bob.
const CABINET_PROSE_KIND = "prose";
const CABINET_PROSE_ELIGIBLE_SPECIES = Object.freeze(["area", "project", "prose"]);

// Last painted child digest per host path. `paintKey` and the OnBuilt repaint
// walk read it; a changed membership rebuilds the body. An unpainted or cold
// host counts as empty.
const cabinetProseLastDigests = new Map();

// Last warm child snapshot per host path. Any vault change invalidates the
// tree index until its next build; during that cold window a card that
// repaints (its own edit, a report refresh) keeps the children it last saw
// instead of dropping the cabinet and flashing it back after the build. A
// host never seen warm still gets no cabinet. Bounded; cleared on release.
const cabinetProseWarmChildren = new Map();
const CABINET_PROSE_WARM_LIMIT = 512;

function cabinetProseDigestOf(children) {
  try {
    if (!Array.isArray(children) || children.length === 0) return "";
    const parts = [];
    for (const child of children) {
      try {
        const path = child && typeof child.path === "string" ? child.path : "";
        if (path) parts.push(path);
      } catch (_) {}
    }
    return parts.join("\n");
  } catch (_) {
    return "";
  }
}

function cabinetProseReadChildren(plugin, path) {
  try {
    if (!plugin || typeof plugin.navGroupsTreeChildrenOf !== "function") return null;
    if (typeof path !== "string" || !path) return null;
    const children = plugin.navGroupsTreeChildrenOf(CABINET_PROSE_KIND, path);
    if (!Array.isArray(children)) {
      const snapshot = cabinetProseWarmChildren.get(path);
      return Array.isArray(snapshot) ? snapshot : null;
    }
    try {
      cabinetProseWarmChildren.delete(path);
      cabinetProseWarmChildren.set(path, children);
      while (cabinetProseWarmChildren.size > CABINET_PROSE_WARM_LIMIT) {
        cabinetProseWarmChildren.delete(cabinetProseWarmChildren.keys().next().value);
      }
    } catch (_) {}
    return children;
  } catch (_) {
    return null;
  }
}

function cabinetProseSummaryFor(count) {
  try {
    const total = Number(count);
    if (!Number.isInteger(total) || total < 0) return "Prose";
    return total === 1 ? "1 prose note" : `${total} prose notes`;
  } catch (_) {
    return "Prose";
  }
}

// The provider applies result for one host card, or null when no cabinet
// applies. Synchronous over the warmed index only: a host never seen warm
// (cold index, no snapshot) or an empty ring returns null (no cabinet, no
// flash, nothing latched). A later cold window reuses the last warm snapshot.
function cabinetProseAppliesFor(plugin, context = {}) {
  try {
    const path = typeof context.path === "string" ? context.path : "";
    if (!path) return null;
    const species = String(context.species || "");
    if (!CABINET_PROSE_ELIGIBLE_SPECIES.includes(species)) return null;
    const children = cabinetProseReadChildren(plugin, path);
    if (!Array.isArray(children) || children.length === 0) return null;
    const digest = cabinetProseDigestOf(children);
    if (!digest) return null;
    cabinetProseLastDigests.set(path, digest);
    return { summary: cabinetProseSummaryFor(children.length), count: children.length };
  } catch (_) {
    return null;
  }
}

// The paint key reflects the children `applies` and `buildBody` would use
// right now (warm ring, else the last warm snapshot), so it also serves as
// the card-signature digest for this derived cabinet. Pure: it records no
// painted digest; `applies` and `buildBody` do.
function cabinetProsePaintKeyFor(plugin, path) {
  try {
    const key = typeof path === "string" ? path : "";
    if (!key) return "prose-empty";
    const digest = cabinetProseDigestOf(cabinetProseReadChildren(plugin, key));
    return digest ? `prose:${digest.length}:${digest}` : "prose-empty";
  } catch (_) {
    return "prose-empty";
  }
}

function cabinetProseChildDek(plugin, childPath) {
  try {
    if (!plugin || typeof childPath !== "string" || !childPath) return "";
    const app = plugin.app;
    if (!app) return "";
    let file = null;
    try {
      file = app.vault && typeof app.vault.getAbstractFileByPath === "function"
        ? app.vault.getAbstractFileByPath(childPath)
        : null;
    } catch (_) {
      file = null;
    }
    if (!file) return "";
    let cache = null;
    try {
      cache = app.metadataCache && typeof app.metadataCache.getFileCache === "function"
        ? app.metadataCache.getFileCache(file)
        : null;
    } catch (_) {
      cache = null;
    }
    const frontmatter = cache && cache.frontmatter && typeof cache.frontmatter === "object" && !Array.isArray(cache.frontmatter)
      ? cache.frontmatter
      : {};
    const raw = frontmatter.summary;
    if (raw === null || raw === undefined) return "";
    if (typeof proseNoteCardOneLine === "function") {
      try {
        return proseNoteCardOneLine(raw) || "";
      } catch (_) {}
    }
    try {
      return String(raw).split(/\r?\n/, 1)[0].trim();
    } catch (_) {
      return "";
    }
  } catch (_) {
    return "";
  }
}

// The lazy provider body: one row per child from the same snapshot the
// applies result used. Plain text nodes plus internal links with hover
// preview; click and Mod-click open through the shared cabinet link binder.
// Fully synchronous, so no stale async build can attach after a note switch.
function cabinetProseBuildBody(plugin, options = {}) {
  try {
    const doc = options.doc || null;
    const container = options.container || null;
    const path = typeof options.path === "string" ? options.path : "";
    if (!plugin || !doc || !container || !path) return;
    while (container.firstChild) {
      try { container.removeChild(container.firstChild); } catch (_) { break; }
    }
    const children = cabinetProseReadChildren(plugin, path);
    if (!Array.isArray(children) || children.length === 0) {
      try {
        if (typeof propertyCardCabinetRenderFailureLine === "function") {
          const line = propertyCardCabinetRenderFailureLine(doc, "No prose notes yet");
          if (line) container.appendChild(line);
        }
      } catch (_) {}
      return;
    }
    cabinetProseLastDigests.set(path, cabinetProseDigestOf(children));
    const list = typeof propertyCardCabinetCreateEl === "function"
      ? propertyCardCabinetCreateEl(doc, "ul", "bob-cabinet-prose-list")
      : null;
    if (!list) return;
    for (const child of children) {
      try {
        const childPath = child && typeof child.path === "string" ? child.path : "";
        if (!childPath) continue;
        const label = child && typeof child.label === "string" && child.label
          ? child.label
          : childPath.split("/").pop().replace(/\.md$/i, "");
        const row = doc.createElement("li");
        try { row.setAttribute("class", "bob-cabinet-prose-row"); } catch (_) {}
        const link = doc.createElement("a");
        try {
          link.setAttribute("class", "internal-link");
          link.setAttribute("data-href", childPath);
          link.setAttribute("href", childPath);
        } catch (_) {}
        try {
          if (typeof propertyCardCabinetSetText === "function") propertyCardCabinetSetText(link, label);
          else link.textContent = label;
        } catch (_) {}
        try { row.appendChild(link); } catch (_) {}
        const dek = cabinetProseChildDek(plugin, childPath);
        if (dek) {
          try {
            const dekEl = doc.createElement("span");
            try { dekEl.setAttribute("class", "bob-cabinet-prose-dek"); } catch (_) {}
            try {
              if (typeof propertyCardCabinetSetText === "function") propertyCardCabinetSetText(dekEl, ` — ${dek}`);
              else dekEl.textContent = ` — ${dek}`;
            } catch (_) {}
            row.appendChild(dekEl);
          } catch (_) {}
        }
        try { list.appendChild(row); } catch (_) {}
      } catch (_) {}
    }
    try { container.appendChild(list); } catch (_) {}
    try {
      if (typeof propertyCardCabinetBindBodyLinks === "function") {
        propertyCardCabinetBindBodyLinks(container, path, plugin);
      }
    } catch (_) {}
  } catch (_) {}
}

// Walk registered cabinet mounts on eligible hosts and request a repaint
// wherever the current child digest differs from the last painted one.
// Creating, renaming, or reparenting a prose note therefore repaints both
// the old and the new parent cards; a cold first paint gains its cabinet
// once the index warms. Never throws.
function cabinetProseHandleBuilt(plugin) {
  try {
    if (!plugin) return 0;
    let mounts = null;
    try {
      mounts = typeof propertyCardCabinetMounts !== "undefined" ? propertyCardCabinetMounts : null;
    } catch (_) {
      mounts = null;
    }
    if (!mounts || typeof mounts[Symbol.iterator] !== "function") return 0;
    let requested = 0;
    for (const mount of Array.from(mounts)) {
      try {
        if (!mount || mount.plugin !== plugin) continue;
        const mountPath = typeof mount.path === "string" ? mount.path : "";
        if (!mountPath) continue;
        const current = cabinetProseReadChildren(plugin, mountPath);
        const digest = cabinetProseDigestOf(current);
        const hasLast = cabinetProseLastDigests.has(mountPath);
        const last = hasLast ? cabinetProseLastDigests.get(mountPath) : "";
        if ((hasLast && digest === last) || (!hasLast && !digest)) continue;
        try {
          if (digest) cabinetProseLastDigests.set(mountPath, digest);
          else cabinetProseLastDigests.delete(mountPath);
        } catch (_) {}
        let ok = false;
        try {
          if (typeof propertyCardCabinetRequestRepaint === "function") {
            ok = propertyCardCabinetRequestRepaint(mount.view, mountPath, CABINET_PROSE_KIND) === true;
          }
        } catch (_) {
          ok = false;
        }
        if (ok) requested += 1;
      } catch (_) {}
    }
    return requested;
  } catch (_) {
    return 0;
  }
}

function cabinetProseScheduleMountedReconcile(plugin) {
  try {
    const reconcile = () => {
      try { cabinetProseHandleBuilt(plugin); } catch (_) {}
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(reconcile);
      return true;
    }
    if (typeof setTimeout === "function") {
      setTimeout(reconcile, 0);
      return true;
    }
    reconcile();
    return true;
  } catch (_) {
    return false;
  }
}

function cabinetProseClearLastDigests() {
  try { cabinetProseLastDigests.clear(); } catch (_) {}
  try { cabinetProseWarmChildren.clear(); } catch (_) {}
  return true;
}

function cabinetProseResetForTests() {
  return cabinetProseClearLastDigests();
}

// Register the prose provider for one plugin instance. Idempotent per
// plugin; the release unregisters the provider slot and both tree
// subscriptions. Never throws.
function cabinetProseRegisterProvider(plugin) {
  try {
    if (!plugin || typeof plugin !== "object") return () => false;
    if (typeof propertyCardRegisterCabinetProvider !== "function") return () => false;
    if (typeof plugin.cabinetProseUnregister === "function") return plugin.cabinetProseUnregister;
    const provider = {
      // Derived: no stored catalog backs this cabinet, so card signatures
      // fold in its paint key (propertyCardCabinetDerivedDigest).
      derived: true,
      applies: (context) => cabinetProseAppliesFor(plugin, context || {}),
      paintKey: (path) => cabinetProsePaintKeyFor(plugin, path),
      // The tree can finish its first build while a card is being assembled,
      // before the stack enters the mount registry. Reconcile once the stack
      // is registered so that build notification cannot be lost in that gap.
      onStackMounted: () => cabinetProseScheduleMountedReconcile(plugin),
      buildBody: ({ doc, path, view, component, container, readingScope }) => {
        cabinetProseBuildBody(plugin, { doc, path, view, component, container, readingScope });
      },
    };
    const unregister = propertyCardRegisterCabinetProvider(plugin, CABINET_PROSE_KIND, provider);
    if (typeof unregister !== "function") return () => false;
    let onChangeRelease = null;
    let onBuiltRelease = null;
    try {
      if (typeof plugin.navGroupsTreeOnChange === "function") {
        onChangeRelease = plugin.navGroupsTreeOnChange(() => {
          try {
            // A card can repaint while the index is cold and temporarily lose
            // this derived cabinet. Mark every known host stale so the next
            // completed build restores it even when membership is unchanged.
            for (const path of cabinetProseLastDigests.keys()) {
              cabinetProseLastDigests.set(path, null);
            }
            if (typeof plugin.navGroupsTreeScheduleWarm === "function") plugin.navGroupsTreeScheduleWarm();
          } catch (_) {}
        });
      }
    } catch (_) {
      onChangeRelease = null;
    }
    try {
      if (typeof plugin.navGroupsTreeOnBuilt === "function") {
        onBuiltRelease = plugin.navGroupsTreeOnBuilt(() => cabinetProseHandleBuilt(plugin));
      }
    } catch (_) {
      onBuiltRelease = null;
    }
    const release = () => {
      let ok = false;
      try { ok = unregister() === true; } catch (_) {}
      try {
        if (typeof onChangeRelease === "function") onChangeRelease();
      } catch (_) {}
      try {
        if (typeof onBuiltRelease === "function") onBuiltRelease();
      } catch (_) {}
      // A later plugin generation can mount a host while the tree index is
      // cold. Its OnBuilt repaint must not mistake a prior generation's
      // digest for content that this mount has already painted.
      if (ok) cabinetProseClearLastDigests();
      try {
        if (plugin.cabinetProseUnregister === release) plugin.cabinetProseUnregister = null;
      } catch (_) {}
      return ok;
    };
    try {
      plugin.cabinetProseUnregister = release;
    } catch (_) {}
    return release;
  } catch (_) {
    return () => false;
  }
}

function cabinetProseTeardownPlugin(plugin) {
  try {
    if (plugin && typeof plugin.cabinetProseUnregister === "function") {
      const release = plugin.cabinetProseUnregister;
      plugin.cabinetProseUnregister = null;
      try { release(); } catch (_) {}
    }
  } catch (_) {}
  try {
    if (plugin && typeof propertyCardCabinetProvidersReleasePlugin === "function") {
      propertyCardCabinetProvidersReleasePlugin(plugin);
    }
  } catch (_) {}
}

class BobLedgerToolsCabinetProseMixin {
  setupCabinetProse() {
    if (this.cabinetProseSetupDone === true) return false;
    this.cabinetProseSetupDone = true;
    try {
      if (typeof cabinetProseRegisterProvider === "function") cabinetProseRegisterProvider(this);
    } catch (_) {}
    return true;
  }

  teardownCabinetProse() {
    this.cabinetProseSetupDone = false;
    try {
      if (typeof cabinetProseTeardownPlugin === "function") cabinetProseTeardownPlugin(this);
    } catch (_) {}
    return true;
  }
}
