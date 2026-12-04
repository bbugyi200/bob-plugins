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
      return trackCardModel({ path: key, frontmatter: this.trackCardFrontmatter(key), report: this.trackCardReport(), sourceText: cachedSource });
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

  trackCardRailStepItem(stop) {
    if (!stop || typeof stop.path !== "string" || !stop.path) return null;
    return {
      label: stop.label || stop.path,
      shortLabel: stop.label || stop.path,
      target: stop.path.replace(/\.md$/i, ""),
      state: this.trackCardVaultHas(stop.path) ? "exists" : "ghost",
      ghostReason: this.trackCardVaultHas(stop.path)
        ? null
        : `${stop.label || stop.path} is not in the vault — run Sync albums to generate it`,
    };
  }

  trackCardRailSpec(model, doc) {
    try {
      if (!model || !model.ring) return null;
      const ring = model.ring;
      const onNavigate = (direction, item, event) => {
        try { event?.preventDefault?.(); } catch (_) {}
        void this.trackCardOpenPath(item?.target ? `${item.target}.md` : "", model.path, event);
      };
      const prev = ring.prev ? this.trackCardRailStepItem(ring.prev) : null;
      const next = ring.next ? this.trackCardRailStepItem(ring.next) : null;
      const parent = {
        label: model.albumTitle || "Album",
        shortLabel: model.albumTitle || "Album",
        target: String(model.albumPath || "").replace(/\.md$/i, ""),
        state: "exists",
      };
      let group = null;
      try {
        const answer = typeof navGroupsTrackResolve === "function"
          ? navGroupsTrackResolve(this, { path: model.path })
          : null;
        if (answer && answer.ok === true && answer.group) {
          const current = answer.group;
          const arm = (stop, side) => {
            if (!stop) return null;
            return {
              groupLabel: stop.groupLabel || "",
              landingLabel: stop.landingLabel || "",
              shortLabel: stop.shortLabel || stop.landingLabel || "",
              target: String(stop.target || ""),
              state: stop.state === "exists" ? "exists" : "ghost",
              ghostReason: stop.ghostReason || null,
              wraps: stop.wraps === true,
              tooltip: side === "prev"
                ? `[N · previous field: ${stop.groupLabel || ""}${stop.landingLabel ? ` → ${stop.landingLabel}` : ""}`
                : `]N · next field: ${stop.groupLabel || ""}${stop.landingLabel ? ` → ${stop.landingLabel}` : ""}`,
              ariaLabel: side === "prev"
                ? `Previous field group: ${stop.groupLabel || ""}`
                : `Next field group: ${stop.groupLabel || ""}`,
            };
          };
            group = {
              label: `${model.fieldLabel || "Track"} groups`,
              prev: arm(answer.prevGroup, "prev"),
              next: arm(answer.nextGroup, "next"),
              center: Number(current.size) > 1 ? {
                text: `${current.position} of ${current.size}`,
                shortText: `${current.position}/${current.size}`,
                ariaLabel: `${current.position} of ${current.size} in this ${model.fieldLabel || "field"}`,
                tooltip: `${model.fieldLabel || ""} · ${current.position} of ${current.size}: ${model.label || ""}`,
                position: current.position,
                size: current.size,
                members: Array.isArray(current.members)
                  ? current.members.map((member) => ({ label: member.label, state: member.state }))
                  : null,
              } : null,
              onActivate: (direction, item, event) => {
                try { event?.stopPropagation?.(); } catch (_) {}
                try { event?.preventDefault?.(); } catch (_) {}
                void this.trackCardOpenPath(item?.target ? `${item.target}.md` : "", model.path, event);
              },
            };
        }
      } catch (_) {
        group = null;
      }
      void doc;
      const spec = { prev, parent, next, onNavigate };
      if (group) spec.group = group;
      if (!prev && !parent && !next && !group) return null;
      return spec;
    } catch (_) {
      return null;
    }
  }

  trackCardBuildEl(doc, model, options = {}) {
    try {
      if (!doc || typeof doc.createElement !== "function" || typeof doc.createTextNode !== "function") return null;
      if (!model || model.kind !== TRACK_CARD_HOST_KIND || !String(model.title || "").trim()) return null;
      if (typeof propertyCardBuildTitleBlock !== "function") return null;
      const card = doc.createElement("section");
      card.setAttribute("class", "bob-track-card-surface bob-track-card bob-property-card");
      card.setAttribute(TRACK_CARD_MOUNT_ATTR, model.path);
      try {
        const hue = typeof trackCardAlbumHue === "function" ? trackCardAlbumHue(this, model) : "";
        trackCardApplyHue(card, null, hue);
      } catch (_) {}
      try { propertyCardApplyIdentity?.(card, { kind: TRACK_CARD_HOST_KIND, title: model.title }); } catch (_) {}
      const block = propertyCardBuildTitleBlock(doc, {
        kind: TRACK_CARD_HOST_KIND,
        title: model.title,
        kicker: Array.isArray(model.kicker) ? model.kicker : [],
        tile: { emoji: model.emoji },
        subtitle: model.dek || "",
        pill: model.pill || undefined,
        onLink: (target, event) => { void this.trackCardOpenPath(target, model.path, event); },
      });
      if (!block) return null;
      try {
        if (block.actions && typeof this.trackCardOpenRecordFromCard === "function") {
          const open = doc.createElement("button");
          open.type = "button"; open.className = "bob-track-card-open-record"; open.textContent = "↗ Record";
          open.setAttribute("aria-label", "Open the record under the cursor"); open.setAttribute("title", "Open the record under the cursor");
          open.addEventListener("click", (event) => { try { event.preventDefault?.(); event.stopPropagation?.(); } catch (_) {} void this.trackCardOpenRecordFromCard(model.path, event); });
          block.actions.appendChild(open);
        }
      } catch (_) {}
      if (model.state === "edited" && typeof options.onRestore === "function" && block.pill?.parentNode) {
        const restore = doc.createElement("button");
        restore.type = "button";
        restore.className = "bob-track-card-restore";
        restore.textContent = "Restore";
        restore.setAttribute("aria-label", "Restore generated track");
        restore.addEventListener("click", (event) => {
          try { event.preventDefault?.(); event.stopPropagation?.(); } catch (_) {}
          options.onRestore();
        });
        block.pill.parentNode.appendChild(restore);
      }
      card.appendChild(block.element);
      try {
        options.appendFoot?.(card, model, doc);
      } catch (_) {}
      const railSpec = this.trackCardRailSpec(model, doc);
      if (railSpec && typeof propertyCardBuildRail === "function") {
        try {
          const rail = propertyCardBuildRail(doc, railSpec);
          if (rail && rail.element) {
            if (typeof propertyCardFloorDock === "function") propertyCardFloorDock(card, rail.element);
            else card.appendChild(rail.element);
          }
        } catch (_) {}
      }
      return card;
    } catch (_) {
      return null;
    }
  }

  trackCardFootSpec(path, model) {
    const filePath = trackCardPath(path);
    const frontmatter = model && model.frontmatter && typeof model.frontmatter === "object"
      ? model.frontmatter
      : this.trackCardFrontmatter(filePath);
    const withFrontmatter = { ...frontmatter };
    const spec = propertyCardFootAdapterSpec({
      path: filePath,
      kind: TRACK_CARD_HOST_KIND,
      sourceText: undefined,
      frontmatter: withFrontmatter,
      where: { title: "title" },
      managed: typeof TRACK_CARD_MANAGED_KEYS !== "undefined" ? TRACK_CARD_MANAGED_KEYS : {},
    });
    return spec;
  }

  trackCardFootExtra(path, model) {
    try {
      const spec = this.trackCardFootSpec(path, model)
        || { path: trackCardPath(path), inventory: propertyCardFootAdapterPendingInventory(), stamp: null };
      return propertyCardFootAdapterExtra(path, spec, "track");
    } catch (_) {
      return null;
    }
  }

  trackCardFootHandlers(path) {
    const filePath = trackCardPath(path);
    return propertyCardFootAdapterHandlers(this, filePath, {
      species: "track",
      pendingScroll: this.trackCardFootPendingScroll,
      refresh: () => this.scheduleTrackCardRefresh?.(),
      hoverSource: "bob-track-card",
      jumpYaml: (key, line) => { void this.homeCardJumpYaml?.(filePath, key, line); },
      jumpRecovery: () => { void this.homeCardJumpYaml?.(filePath, "", 1); },
      openPath: (target, event) => { void this.trackCardOpenPath?.(target, filePath, event); },
    });
  }

  trackCardTrackFoot(container, path, card) {
    try {
      return propertyCardFootAdapterTrack(container, path, card, this.trackCardFootTracked, "track");
    } catch (_) {
      return null;
    }
  }

  trackCardAppendFoot(card, path, model, doc, footSpec, options = {}) {
    const key = trackCardPath(path);
    if (!card || !key) return null;
    try {
      const spec = footSpec || this.trackCardFootSpec(key, model);
      return propertyCardFootAdapterAppend(
        card,
        key,
        doc,
        options.keyLive === true ? { ...spec, keyLive: true } : spec,
        this.trackCardFootHandlers(key),
        this.trackCardFootPendingScroll,
        { species: "track" },
      );
    } catch (_) {
      return null;
    }
  }

  trackCardClaimRegion(view, container, scope, path, sourceText) {
    try {
      const plan = trackCardRegionPlanFor(sourceText);
      if (!plan) return null;
      const scoped = trackCardClaimScoped(path, true);
      const key = trackCardClaimBodyKey(view);
      const previous = scoped.get(key);
      if (previous) {
        trackCardReleaseClaimEntry(previous);
        scoped.delete(key);
      }
      const entry = {
        plugin: this,
        view: view && typeof view.dispatch === "function" ? view : null,
        path,
        fingerprint: plan.fingerprint,
        plan,
        tagged: [],
        editorHandle: null,
        releaseClaim: null,
        released: false,
      };
      scoped.set(key, entry);
      try {
        if (typeof propertyCardCatalogClaim === "function") {
          entry.releaseClaim = propertyCardCatalogClaim({
            view: view || container,
            path,
            kind: "track",
            fingerprint: plan.fingerprint,
            reveal: () => {
              try { this.scheduleTrackCardRefresh?.(); } catch (_) {}
            },
          }) || null;
        }
      } catch (_) {
        entry.releaseClaim = null;
      }
      try {
        if (entry.view && typeof propertyCardCabinetAbsorbInEditor === "function") {
          const handle = propertyCardCabinetAbsorbInEditor(entry.view, {
            path,
            kind: "track",
            fingerprint: plan.fingerprint,
          });
          entry.editorHandle = typeof handle === "function" ? handle : null;
        }
      } catch (_) {
        entry.editorHandle = null;
      }
      try {
        if (scope && typeof propertyCardCabinetAbsorbPaintReading === "function") {
          entry.tagged = propertyCardCabinetAbsorbPaintReading(scope, plan, true) || [];
        }
      } catch (_) {
        entry.tagged = [];
      }
      const release = () => trackCardReleaseClaimBody(view, path);
      entry.release = release;
      return release;
    } catch (_) {
      return null;
    }
  }

  trackCardMountedInSurface(root, sourcePath) {
    const path = trackCardPath(sourcePath);
    if (!root || !path) return false;
    try {
      for (const node of Array.from(root.querySelectorAll?.(`.${TRACK_CARD_HOST_SURFACE_CLASS}`) || [])) {
        if (trackCardPath(node.getAttribute?.(TRACK_CARD_MOUNT_ATTR)) !== path) continue;
        if (node.getAttribute?.("data-cm-widget") === "true") {
          if (root.matches?.(".cm-editor") && root.contains?.(node)) return true;
          continue;
        }
        if (typeof propertyCardNodeBelongs === "function" && propertyCardNodeBelongs(node, root)) return true;
      }
    } catch (_) {}
    return false;
  }

  trackCardReadingCards(root, path, exclude = null) {
    const key = trackCardPath(path);
    try {
      return Array.from(root?.querySelectorAll?.(`.${TRACK_CARD_HOST_SURFACE_CLASS}`) || []).filter((node) => {
        if (node === exclude || (typeof propertyCardNodeBelongs === "function" && !propertyCardNodeBelongs(node, root))) return false;
        if (node.getAttribute?.("data-cm-widget") === "true") return false;
        const owner = trackCardPath(node.getAttribute?.(TRACK_CARD_MOUNT_ATTR));
        return !key || !owner || owner === key;
      });
    } catch (_) {
      return [];
    }
  }

  trackCardReadOptions(path, model, keyLive) {
    return {
      keyLive: keyLive === true,
      onLink: (target, event) => { void this.trackCardOpenPath?.(target, path, event); },
      onRestore: () => this.trackCardConfirmRestore?.(path),
    };
  }

  trackCardSignature(model, extra, options) {
    try {
      return JSON.stringify([
        model,
        extra?.footDigest || "",
        extra?.footOpen === true,
        options?.keyLive === true,
      ]);
    } catch (_) {
      return "";
    }
  }

  trackCardFocusKey(node, doc) {
    try {
      const active = doc?.activeElement;
      if (!active || !node?.contains?.(active)) return "";
      return active.getAttribute?.("aria-label") || "";
    } catch (_) {
      return "";
    }
  }

  trackCardRestoreFocus(node, key) {
    if (!key || !node?.querySelector) return;
    try {
      const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(key) : key.replace(/["\\]/g, "\\$&");
      node.querySelector(`[aria-label="${escaped}"]`)?.focus?.();
    } catch (_) {}
  }

  trackCardReadingAnchor(root) {
    try {
      return Array.from(root?.querySelectorAll?.("h1") || []).find((node) => {
        try {
          if (typeof notebookInsideCode === "function" && notebookInsideCode(node)) return false;
        } catch (_) {}
        return true;
      }) || null;
    } catch (_) {
      return null;
    }
  }

  trackCardOwnMounted(scope, view, path, mount, sourceText, currentPath) {
    if (typeof propertyCardFrontmatterOwnMounted !== "function") return null;
    const plugin = this;
    const key = trackCardPath(path);
    return propertyCardFrontmatterOwnMounted(plugin, {
      scope,
      view: view && view.dom === scope ? view : null,
      path: key,
      kind: TRACK_CARD_HOST_KIND,
      mount,
      sourceText,
      getSource: () => {
        try {
          if (view?.state?.doc && typeof view.state.doc.toString === "function") return view.state.doc.toString();
        } catch (_) {}
        return sourceText;
      },
      currentPath,
      isCurrent: () => Boolean(plugin.trackCardActive === true
        && plugin.trackCardModelFor(key, typeof sourceText === "string" ? sourceText : "")),
      active: () => plugin.trackCardActive === true,
    });
  }

  trackCardBuildMounted(model, options, doc, footSpec) {
    const card = this.trackCardBuildEl(doc, {
      ...model,
      frontmatter: this.trackCardFrontmatter(model.path),
    }, {
      ...options,
      appendFoot: (parent, currentModel, ownerDoc) => this.trackCardAppendFoot(
        parent, model.path, currentModel, ownerDoc, footSpec, options,
      ),
    });
    if (!card) return null;
    card.setAttribute(TRACK_CARD_MOUNT_ATTR, model.path);
    try {
      const footEl = card.querySelector?.(".bob-property-card-foot");
      if (footEl && typeof propertyCardCabinetsAssemble === "function") {
        propertyCardCabinetsAssemble(card, model.path, footEl, {
          frontmatter: this.trackCardFrontmatter(model.path),
          readingScope: options.readingScope || null,
          view: options.view || null,
          component: this,
          plugin: this,
        });
      }
    } catch (_) {}
    return card;
  }

  paintTrackCardReading(el, sourcePath) {
    const path = trackCardPath(sourcePath);
    const root = this.trackCardReadingRoot(el);
    const scope = this.trackCardReadingScope(root);
    if (!root || !scope || !path || !this.trackCardDesktop()
      || !this.trackCardEligible(path, this.trackCardFrontmatter(path))) {
      this.trackCardRemoveReading(root, scope, path);
      return null;
    }
    const reading = scope.classList?.contains?.("markdown-preview-view")
      ? this.trackCardReadingView(scope)
      : null;
    const currentPath = reading?.currentPath?.() || "";
    const model = this.trackCardModelFor(path);
    if (!model || (currentPath && trackCardPath(currentPath) !== path)) {
      this.trackCardRemoveReading(root, scope, path);
      return null;
    }
    const doc = root.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc || typeof doc.createElement !== "function") {
      this.trackCardRemoveReading(root, scope, path);
      return null;
    }
    const extra = this.trackCardFootExtra(path, model);
    const options = this.trackCardReadOptions(path, model, false);
    const signature = this.trackCardSignature(model, extra, options);
    const adopted = typeof propertyCardAdoptedEntry === "function" ? propertyCardAdoptedEntry(scope) : null;
    const slotNode = adopted && adopted.path === path && adopted.kind === TRACK_CARD_HOST_KIND
      && adopted.mode === "slot" ? adopted.node : null;
    const bodyNodes = this.trackCardReadingCards(root, path, slotNode);
    let card = slotNode || bodyNodes[0] || null;
    const focus = this.trackCardFocusKey(card, doc);
    if (!card || trackCardNodeSignatures.get(card) !== signature) {
      const fresh = this.trackCardBuildMounted(model, { ...options, readingScope: scope }, doc, extra?.footSpec);
      if (!fresh) {
        this.trackCardRemoveReading(root, scope, path);
        return null;
      }
      card = card && typeof propertyCardAdoptPatch === "function" ? propertyCardAdoptPatch(card, fresh) : fresh;
      trackCardNodeSignatures.set(card, signature);
    }
    for (const node of bodyNodes) if (node !== card) { try { node.remove?.(); } catch (_) {} }
    const plugin = this;
    const current = reading?.currentPath || (() => "");
    const adoption = typeof propertyCardAdoptTitle === "function" ? propertyCardAdoptTitle(scope, card, {
      path,
      kind: TRACK_CARD_HOST_KIND,
      view: reading?.view || null,
      currentPath: current,
      recognizer: typeof propertyCardHomeTitleRecognizer === "function"
        ? propertyCardHomeTitleRecognizer(model.title)
        : null,
      onLost: () => this.scheduleTrackCardRefresh(),
      onMount: (mount) => plugin.trackCardOwnMounted(scope, reading?.view || null, path, mount, "", current),
    }) : { mode: "insert" };
    if (!adoption || adoption.mode === "slot") {
      void this.trackCardOwnMounted(scope, reading?.view || null, path, card, "", current);
    } else {
      try { propertyCardFrontmatterReleaseMounted?.(scope, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
      try { propertyCardDemoteTitleHeading?.(card); } catch (_) {}
      const anchor = this.trackCardReadingAnchor(root);
      try {
        if (anchor?.parentNode?.insertBefore) anchor.parentNode.insertBefore(card, anchor);
        else if (root.insertBefore) root.insertBefore(card, root.firstChild || null);
        else root.prepend?.(card);
      } catch (_) {
        this.trackCardRemoveReading(root, scope, path);
        return null;
      }
    }
    try { scope.classList?.add?.(TRACK_CARD_HOST_SURFACE_CLASS); } catch (_) {}
    try {
      const hue = typeof trackCardAlbumHue === "function" ? trackCardAlbumHue(this, model) : "";
      trackCardApplyHue(card, scope, hue);
    } catch (_) {}
    try { this.trackCardSurfaceScopes?.add?.(scope); } catch (_) {}
    try { this.trackCardTrackFoot?.(scope, path, card); } catch (_) {}
    try {
      const sourceText = typeof this.trackCardSourceTextFor === "function"
        ? this.trackCardSourceTextFor(path, scope)
        : "";
      if (sourceText) this.trackCardClaimRegion(null, card, scope, path, sourceText);
    } catch (_) {}
    this.trackCardRestoreFocus(card, focus);
    return card;
  }

  trackCardSourceTextFor(path, scope) {
    try {
      if (typeof this.trackCardSourceCache?.get === "function") {
        const cached = this.trackCardSourceCache.get(trackCardPath(path));
        if (typeof cached === "string" && cached) return cached;
      }
    } catch (_) {}
    return "";
  }

  trackCardReadingView(scope) {
    try { return propertyCardReadingViewFor(this.app, scope); } catch (_) { return null; }
  }

  trackCardRemoveReading(root, scope = root, sourcePath = "") {
    const path = trackCardPath(sourcePath);
    if (!root && !scope) return;
    try { this.trackCardTrackFoot?.(scope, path, null); } catch (_) {}
    try { propertyCardAdoptRelease?.(scope, path || undefined, TRACK_CARD_HOST_KIND, { preserveFallback: true }); } catch (_) {}
    try { propertyCardFrontmatterReleaseMounted?.(scope, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
    try { trackCardReleaseClaimBody(null, path); } catch (_) {}
    try {
      for (const node of this.trackCardReadingCards(root, path)) {
        try { node.remove?.(); } catch (_) { try { node.parentNode?.removeChild?.(node); } catch (_) {} }
      }
    } catch (_) {}
    try {
      const anotherOwner = Array.from(this.trackCardReading || []).some((item) => item.surface === root && item.path !== path);
      if (!anotherOwner) {
        scope?.classList?.remove?.(TRACK_CARD_HOST_SURFACE_CLASS);
        this.trackCardSurfaceScopes?.delete?.(scope);
      }
    } catch (_) {}
  }

  trackCardRemoveStrays(root, path) {
    const key = trackCardPath(path);
    try {
      for (const node of Array.from(root?.querySelectorAll?.(`.${TRACK_CARD_HOST_SURFACE_CLASS}`) || [])) {
        if (node.getAttribute?.("data-cm-widget") !== "true") continue;
        if (trackCardPath(node.getAttribute?.(TRACK_CARD_MOUNT_ATTR)) !== key) continue;
        try { node.remove?.(); } catch (_) {}
      }
    } catch (_) {}
  }

  trackCardSetEditorScope(view, enabled) {
    try {
      return this.trackCardPropertyHost().setEditorScope(view, enabled, {
        scopeOf: (root) => root?.closest?.(".markdown-source-view") || root,
        mark: (scope) => scope?.classList?.add?.(TRACK_CARD_HOST_SURFACE_CLASS),
        unmark: (scope) => scope?.classList?.remove?.(TRACK_CARD_HOST_SURFACE_CLASS),
      });
    } catch (_) {
      return null;
    }
  }

  trackCardCleanEditor(view) {
    const scope = view?.dom || null;
    const path = trackCardPath(this.trackCardLivePath(view) || "");
    try { trackCardReleaseClaimBody(view, path); } catch (_) {}
    try { this.trackCardTrackFoot?.(scope, path, null); } catch (_) {}
    try { propertyCardAdoptRelease?.(scope, path || undefined, TRACK_CARD_HOST_KIND, { preserveFallback: true }); } catch (_) {}
    try { propertyCardFrontmatterReleaseMounted?.(scope, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
    try { this.trackCardPropertyHost().cleanEditor(view, { unmark: (root) => root?.classList?.remove?.(TRACK_CARD_HOST_SURFACE_CLASS) }); } catch (_) {}
  }

  trackCardFallbackAnchor(text) {
    try {
      if (typeof notebookHeaderLiveAnchor === "function") {
        const anchor = notebookHeaderLiveAnchor(text);
        if (Number.isInteger(anchor) && anchor >= 0) return { line: anchor, after: false };
      }
    } catch (_) {}
    try {
      if (typeof notebookHeaderFrontmatterEnd === "function") {
        const end = notebookHeaderFrontmatterEnd(text);
        if (Number.isInteger(end) && end >= 0) return { line: end + 1, after: false };
      }
    } catch (_) {}
    return null;
  }

  buildTrackCardDecorations(view, update) {
    const path = this.trackCardLivePath(view);
    try { this.trackCardCacheEditorSpecies?.(view, path ? TRACK_CARD_HOST_KIND : null); } catch (_) {}
    if (!path) {
      this.trackCardCleanEditor(view);
      return (typeof Decoration !== "undefined" ? Decoration?.none : null) || null;
    }
    let sourceText = "";
    try { sourceText = view.state.doc.toString(); } catch (_) {}
    if (!sourceText) {
      this.trackCardCleanEditor(view);
      return (typeof Decoration !== "undefined" ? Decoration?.none : null) || null;
    }
    try {
      if (!(this.trackCardSourceCache instanceof Map)) this.trackCardSourceCache = new Map();
      this.trackCardSourceCache.set(path, sourceText);
    } catch (_) {}
    const model = this.trackCardModelFor(path, sourceText);
    this.trackCardSetEditorScope(view, Boolean(model));
    try {
      if (model) {
        const hue = typeof trackCardAlbumHue === "function" ? trackCardAlbumHue(this, model) : "";
        const scope = view?.dom || null;
        trackCardApplyHue(null, scope, hue);
      }
    } catch (_) {}
    if (!model) {
      try { propertyCardAdoptRelease?.(view.dom, path, TRACK_CARD_HOST_KIND, { preserveFallback: true }); } catch (_) {}
      try { propertyCardFrontmatterReleaseMounted?.(view.dom, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
      try { this.trackCardTrackFoot?.(view.dom, path, null); } catch (_) {}
      try { trackCardReleaseClaimBody(view, path); } catch (_) {}
      return (typeof Decoration !== "undefined" ? Decoration?.none : null) || null;
    }
    if (typeof Decoration === "undefined" || !Decoration || typeof WidgetType === "undefined" || typeof RangeSetBuilder === "undefined") {
      return (typeof Decoration !== "undefined" ? Decoration?.none : null) || null;
    }
    const doc = view.dom?.ownerDocument || (typeof document !== "undefined" ? document : null);
    const extra = this.trackCardFootExtra(path, model);
    const options = this.trackCardReadOptions(path, model, true);
    const signature = this.trackCardSignature(model, extra, options);
    const adopted = typeof propertyCardAdoptedEntry === "function" ? propertyCardAdoptedEntry(view.dom) : null;
    let card = adopted && adopted.path === path && adopted.kind === TRACK_CARD_HOST_KIND && adopted.mode === "slot"
      ? adopted.node
      : null;
    if (!card || trackCardNodeSignatures.get(card) !== signature) {
      const fresh = this.trackCardBuildMounted(model, { ...options, view }, doc, extra?.footSpec);
      if (!fresh) {
        this.trackCardCleanEditor(view);
        return Decoration.none;
      }
      if (card && typeof propertyCardAdoptPatch === "function") {
        try {
          card = propertyCardAdoptPatch(card, fresh);
          trackCardNodeSignatures.set(card, signature);
          const effect = this.trackCardPropertyHost().ensureRefreshEffect?.();
          if (effect && typeof view.dispatch === "function") view.dispatch({ effects: effect.of({ refresh: true }) });
          else this.scheduleTrackCardRefresh();
        } catch (_) {
          return Decoration.none;
        }
      } else {
        card = fresh;
        trackCardNodeSignatures.set(card, signature);
      }
    }
    try { this.trackCardClaimRegion(view, card, null, path, sourceText); } catch (_) {}
    try {
      const mount = card.querySelector?.(".bob-property-card-foot");
      if (mount) {
        void this.trackCardOwnMounted(view.dom, view, path, mount, sourceText, () => path);
      }
    } catch (_) {}
    return Decoration.none;
  }

  trackCardOnSetup() {
    this.trackCardActive = true;
    this.trackCardEpoch = (this.trackCardEpoch || 0) + 1;
    if (!(this.trackCardSourceCache instanceof Map)) this.trackCardSourceCache = new Map();
    if (!(this.trackCardSurfaceScopes instanceof Set)) this.trackCardSurfaceScopes = new Set();
    if (!(this.trackCardFootTracked instanceof Set)) this.trackCardFootTracked = new Set();
    try { this.setupTrackCardUx?.(); } catch (_) {}
    try { propertyCardFrontmatterCoordinatorBind?.(this, TRACK_CARD_HOST_KIND); } catch (_) {}
    try {
      if (typeof propertyCardFootAdapterBind === "function") {
        propertyCardFootAdapterBind(this, {
          pendingKey: "trackCardFootPendingScroll",
          untoggleKey: "trackCardFootUntoggle",
          unresolverKey: "trackCardFootUnresolver",
          refresh: () => this.scheduleTrackCardRefresh?.(),
          livePath: (view) => this.trackCardLivePath?.(view) || "",
        });
      }
    } catch (_) {}
    try {
      if (typeof this.apiAlbumSubscribe === "function" && typeof this.register === "function") {
        const release = this.apiAlbumSubscribe((state) => {
          try { this.trackCardClearSyncedEpisodes?.(state); } catch (_) {}
          this.scheduleTrackCardRefresh();
        });
        if (typeof release === "function") this.register(release);
      }
    } catch (_) {}
    try {
      const cache = this.app?.metadataCache;
      if (cache && typeof cache.on === "function" && typeof this.registerEvent === "function" && !this.trackCardMetaBound) {
        this.trackCardMetaBound = true;
        this.registerEvent(cache.on("resolved", () => this.scheduleTrackCardRefresh()));
        this.registerEvent(cache.on("changed", () => this.scheduleTrackCardRefresh()));
      }
      const vault = this.app?.vault;
      if (vault && typeof vault.on === "function" && typeof this.registerEvent === "function" && !this.trackCardVaultBound) {
        this.trackCardVaultBound = true;
        for (const event of ["create", "modify", "delete", "rename"]) {
          this.registerEvent(vault.on(event, () => this.scheduleTrackCardRefresh()));
        }
      }
    } catch (_) {}
  }

  trackCardOnDisposeStart() {
    this.trackCardActive = false;
    this.trackCardEpoch = (this.trackCardEpoch || 0) + 1;
    try { this.teardownTrackCardUx?.(); } catch (_) {}
    try { propertyCardFrontmatterCoordinatorReleaseKind?.(this, TRACK_CARD_HOST_KIND); } catch (_) {}
    try {
      if (typeof propertyCardFootAdapterUnbind === "function") {
        propertyCardFootAdapterUnbind(this, {
          pendingKey: "trackCardFootPendingScroll",
          untoggleKey: "trackCardFootUntoggle",
          unresolverKey: "trackCardFootUnresolver",
          tracked: this.trackCardFootTracked,
        });
      }
    } catch (_) {}
    this.trackCardMetaBound = false;
    this.trackCardVaultBound = false;
  }

  trackCardOnDisposeEnd() {
    try { this.trackCardSourceCache?.clear?.(); } catch (_) {}
    try { this.trackCardSurfaceScopes?.clear?.(); } catch (_) {}
    try { this.trackCardFootTracked?.clear?.(); } catch (_) {}
    try {
      for (const scoped of trackCardClaimBodies.values()) {
        for (const entry of scoped.values()) trackCardReleaseClaimEntry(entry);
      }
      trackCardClaimBodies.clear();
    } catch (_) {}
  }

  scheduleTrackCardRefresh() {
    try { this.trackCardPropertyHost()?.scheduleRefresh?.(); } catch (_) {}
  }
}
