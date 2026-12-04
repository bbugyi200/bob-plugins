// Track Card host (bob-cli-tz track_card): a read-only property card for
// stored track pages. The shared property-card host owns Reading/Live
// Preview lifecycle and title adoption; this adapter paints local identity
// only (tile, kicker, title, tally dek, state pill), assembles the Records
// cabinet plus the read-only Properties foot through the shared stack, docks
// the walk rail as the card floor, and absorbs the stored `[!track]`
// callout while mounted. Never spawns bob, never writes the vault.
const TRACK_CARD_HOST_KIND = "track";
const TRACK_CARD_MOUNT_ATTR = "data-track-source";
const TRACK_CARD_HOST_SURFACE_CLASS = "bob-track-card-surface";
const TRACK_CARD_READING_PRIORITY = 46;
const trackCardNodeSignatures = new WeakMap();
// path -> Map(viewKey -> claim entry) for the absorbed `[!track]` region.
const trackCardClaimBodies = new Map();

function trackCardClaimBodyKey(view) {
  try {
    return view && typeof view.dispatch === "function" ? view : "__reading__";
  } catch (_) {
    return "__reading__";
  }
}

function trackCardClaimScoped(path, create) {
  let scoped = trackCardClaimBodies.get(path);
  if (!scoped && create) {
    scoped = new Map();
    trackCardClaimBodies.set(path, scoped);
  }
  return scoped || null;
}

function trackCardReleaseClaimEntry(entry) {
  if (!entry || entry.released) return;
  entry.released = true;
  try {
    if (typeof entry.editorHandle === "function") entry.editorHandle();
  } catch (_) {}
  try {
    if (typeof propertyCardCabinetAbsorbUntagReading === "function") {
      propertyCardCabinetAbsorbUntagReading(entry.tagged);
    }
  } catch (_) {}
  try {
    if (typeof entry.releaseClaim === "function") entry.releaseClaim();
  } catch (_) {}
  entry.tagged = [];
}

function trackCardReleaseClaimBody(view, path) {
  try {
    const scoped = trackCardClaimScoped(path, false);
    if (!scoped) return false;
    const entry = scoped.get(trackCardClaimBodyKey(view));
    if (!entry) return false;
    trackCardReleaseClaimEntry(entry);
    scoped.delete(trackCardClaimBodyKey(view));
    if (!scoped.size) trackCardClaimBodies.delete(path);
    return true;
  } catch (_) {
    return false;
  }
}

function trackCardRegionPlanFor(sourceText) {
  try {
    if (typeof propertyCardCatalogRegionForHide !== "function") return null;
    const plan = propertyCardCatalogRegionForHide(String(sourceText || ""), "track");
    if (!plan || plan.startLine == null || plan.endLine == null || plan.damage) return null;
    if (!plan.fingerprint) return null;
    return plan;
  } catch (_) {
    return null;
  }
}

function trackCardAlbumHue(plugin, model) {
  try {
    if (typeof notebookHostHueName !== "function") return "";
    const albumPath = model?.albumPath || "";
    if (!albumPath) return "";
    let cache = plugin?.app?.metadataCache || null;
    try { cache = typeof propertyCardSettledMetadataCache === "function" ? propertyCardSettledMetadataCache(plugin?.app) : cache; } catch (_) {}
    const hue = notebookHostHueName(albumPath, cache, plugin?.app?.vault);
    return typeof hue === "string" ? hue.trim() : "";
  } catch (_) { return ""; }
}

function trackCardApplyHue(card, scope, hue) {
  const value = typeof hue === "string" ? hue.trim() : "";
  for (const node of [card, scope]) {
    if (!node?.setAttribute) continue;
    try { if (value) node.setAttribute("data-root-hue", value); else node.removeAttribute?.("data-root-hue"); } catch (_) {}
    try { if (node.style?.setProperty) { if (value) node.style.setProperty("--bob-property-card-accent", `var(--bob-area-${value}, var(--interactive-accent))`); else node.style.removeProperty?.("--bob-property-card-accent"); } } catch (_) {}
  }
}

class BobLedgerToolsTrackCardMixin {
  trackCardPropertyHost() {
    if (this._trackCardPropertyHost) return this._trackCardPropertyHost;
    const plugin = this;
    this._trackCardPropertyHost = createPropertyCardHost({
      plugin,
      kind: TRACK_CARD_HOST_KIND,
      readingPriority: TRACK_CARD_READING_PRIORITY,
      allowEmbedDisplay: false,
      titleOwnership: true,
      fields: {
        active: "trackCardActive",
        reading: "trackCardReading",
        readingPending: "trackCardReadingPending",
        readingTimers: "trackCardReadingTimers",
        editors: "trackCardEditors",
        editorScopes: "trackCardEditorScopes",
        refreshTimer: "trackCardRefreshTimer",
      },
      setTimeout: (fn, ms) => plugin.albumSetTimeout?.(fn, ms),
      clearTimeout: (id) => plugin.albumClearTimeout?.(id),
      pathOf: trackCardPath,
      readingRoot: (el) => plugin.trackCardReadingRoot(el),
      readingScope: (root) => plugin.trackCardReadingScope(root),
      acceptReading: (el, ctx) => {
        const path = trackCardPath(ctx?.sourcePath);
        return Boolean(el && path && plugin.trackCardEligible(path, plugin.trackCardFrontmatter(path)));
      },
      paintReading: (el, path) => plugin.paintTrackCardReading(el, path),
      removeReading: (root, scope, path) => plugin.trackCardRemoveReading(root, scope, path),
      onResolveSurface: (widget, root) => {
        if (!root) plugin.trackCardRemoveStrays(widget.el, widget.path);
      },
      livePath: (view) => plugin.trackCardLivePath(view),
      buildDecorations: (view, update) => plugin.buildTrackCardDecorations(view, update),
      shouldRebuild: (update) => {
        if (!editorLivePreviewField || !update?.startState || !update?.state) return false;
        try { return update.startState.field(editorLivePreviewField) !== update.state.field(editorLivePreviewField); }
        catch (_) { return false; }
      },
      cleanEditor: (view) => plugin.trackCardCleanEditor(view),
      workspaceEvents: ["layout-change", "file-open", "active-leaf-change"],
      onSetup: () => plugin.trackCardOnSetup(),
      onDisposeStart: () => plugin.trackCardOnDisposeStart(),
      onDisposeEnd: () => plugin.trackCardOnDisposeEnd(),
    });
    return this._trackCardPropertyHost;
  }

  setupTrackCard() { this.trackCardPropertyHost().setup(); }
  teardownTrackCard() { this.trackCardPropertyHost().dispose(); }

  trackCardDesktop() {
    try { return typeof propertyCardDesktop === "function" && propertyCardDesktop() === true; }
    catch (_) { return false; }
  }

  trackCardReadingRoot(el) {
    try { return propertyCardReadingRoot(el); } catch (_) { return null; }
  }

  trackCardReadingScope(root) {
    try { return propertyCardReadingScope(root); } catch (_) { return root; }
  }

  trackCardFrontmatter(path) {
    try { return this.trackCardFrontmatterFor(path) || {}; } catch (_) { return {}; }
  }

  trackCardFrontmatterFor(path) {
    const key = trackCardPath(path);
    if (!key) return {};
    try {
      if (typeof this.homeCardFrontmatter === "function") {
        const frontmatter = this.homeCardFrontmatter(key);
        if (frontmatter && typeof frontmatter === "object") return frontmatter;
      }
    } catch (_) {}
    try {
      const cache = this.app?.metadataCache;
      const vault = this.app?.vault;
      const file = vault && typeof vault.getAbstractFileByPath === "function"
        ? vault.getAbstractFileByPath(key)
        : null;
      const entry = file && cache && typeof cache.getFileCache === "function"
        ? cache.getFileCache(file)
        : null;
      const frontmatter = entry && entry.frontmatter;
      if (frontmatter && typeof frontmatter === "object" && !Array.isArray(frontmatter)) return frontmatter;
    } catch (_) {}
    return {};
  }

  trackCardReport() {
    try {
      const state = typeof this.albumReportState === "function" ? this.albumReportState() : null;
      return state && state.report ? state.report : null;
    } catch (_) {
      return null;
    }
  }

  trackCardEligible(path, frontmatter) {
    const key = trackCardPath(path);
    if (!key || this.trackCardActive !== true) return false;
    try {
      return propertyCardNoteSpecies({
        path: key,
        frontmatter: frontmatter || this.trackCardFrontmatter(key),
      }) === TRACK_CARD_HOST_KIND;
    } catch (_) {
      return false;
    }
  }

  trackCardModelFor(path, sourceText) {
    const key = trackCardPath(path);
    if (!this.trackCardEligible(key, this.trackCardFrontmatter(key))) return null;
    try {
      let cachedSource = typeof sourceText === "string" ? sourceText : "";
      try { if (!cachedSource) cachedSource = this.trackCardSourceTextFor?.(key, null) || ""; } catch (_) {}
      const metadataCache = typeof propertyCardSettledMetadataCache === "function"
        ? propertyCardSettledMetadataCache(this.app) : this.app?.metadataCache;
      return trackCardModel({
        path: key,
        frontmatter: this.trackCardFrontmatter(key),
        report: this.trackCardReport(),
        sourceText: cachedSource,
        metadataCache,
        vault: this.app?.vault,
      });
    } catch (_) { return null; }
  }

  trackCardLivePath(view) {
    if (this.trackCardActive !== true || !this.trackCardDesktop()) return null;
    try {
      if (view?.dom?.closest?.(".markdown-embed, .internal-embed, .hover-popover, .canvas-node")) return null;
    } catch (_) {}
    let path = "";
    try { path = trackCardPath(this.notebookCatalogLivePath?.(view) || ""); } catch (_) {}
    if (!path || !this.trackCardEligible(path, this.trackCardFrontmatter(path))) return null;
    return path;
  }

  trackCardVaultHas(path) {
    try {
      const vault = this.app && this.app.vault;
      if (!vault || typeof vault.getAbstractFileByPath !== "function") return false;
      return vault.getAbstractFileByPath(path) != null;
    } catch (_) {
      return false;
    }
  }

  async trackCardOpenPath(target, sourcePath, event) {
    const link = String(target || "").replace(/\.md$/i, "");
    if (!link) return false;
    try {
      const modified = Boolean(event && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button === 1));
      await this.app?.workspace?.openLinkText?.(link, sourcePath, modified);
      return true;
    } catch (_) {
      return false;
    }
  }
}
