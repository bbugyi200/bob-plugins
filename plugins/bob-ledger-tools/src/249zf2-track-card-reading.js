// Track Card Reading fragment (bob-cli-tz track_card): title-slot adoption,
// Reading mount/removal, source-text access, and stray cleanup. Same script
// scope as the host core; installed as BobLedgerToolsTrackCardReadingMixin.
class BobLedgerToolsTrackCardReadingMixin {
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

  // Frontmatter ownership for the mounted card itself, plus the stored-header
  // claim that rides on it: accepted ownership (now, re-asserted, or after a
  // deferred Reading attach) claims the walk line and callout for this exact
  // scope; losing it, or failing to acquire it, releases them. `view` is the
  // Live Preview EditorView, or the Reading renderer that maps rendered
  // sections back to source lines.
  trackCardOwnMounted(scope, view, path, mount, sourceText, currentPath) {
    const key = trackCardPath(path);
    if (typeof propertyCardFrontmatterOwnMounted !== "function") {
      trackCardReleaseHeaderClaim(scope);
      return null;
    }
    const plugin = this;
    const editorView = view && view.dom === scope && typeof view.dispatch === "function" ? view : null;
    const renderer = !editorView && view && typeof view.getSectionInfo === "function" ? view : null;
    const getSource = () => {
      try {
        if (editorView?.state?.doc && typeof editorView.state.doc.toString === "function") return editorView.state.doc.toString();
      } catch (_) {}
      try { return plugin.trackCardSourceCache?.get?.(key) ?? sourceText; } catch (_) { return sourceText; }
    };
    const release = propertyCardFrontmatterOwnMounted(plugin, {
      scope,
      view: editorView,
      path: key,
      kind: TRACK_CARD_HOST_KIND,
      mount,
      sourceText,
      getSource,
      currentPath,
      isCurrent: () => Boolean(plugin.trackCardActive === true
        && plugin.trackCardModelFor(key, typeof sourceText === "string" ? sourceText : plugin.trackCardSourceCache?.get?.(key) || "")),
      active: () => plugin.trackCardActive === true,
      onOwned: () => { plugin.trackCardClaimHeader(scope, editorView, key, getSource(), { renderer, mount }); },
      onRelease: () => { trackCardReleaseHeaderClaim(scope, { path: key }); },
    });
    if (typeof release !== "function") trackCardReleaseHeaderClaim(scope);
    return release;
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
    void this.trackCardEnsureSource?.(path);
    const sourceText = this.trackCardSourceTextFor(path, scope);
    const model = this.trackCardModelFor(path, sourceText);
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
      recognizer: typeof trackCardTitleRecognizer === "function"
        ? trackCardTitleRecognizer(path, model.title)
        : null,
      onLost: () => this.scheduleTrackCardRefresh(),
      onMount: () => plugin.trackCardOwnMounted(scope, reading?.view || null, path, card, sourceText, current),
    }) : { mode: "insert" };
    try { this.trackCardEnsureLiveRegion?.(card, path, doc, scope); } catch (_) {}
    if (!adoption || adoption.mode === "slot") {
      void this.trackCardOwnMounted(scope, reading?.view || null, path, card, sourceText, current);
      try { scope.classList?.add?.(TRACK_CARD_HOST_SURFACE_CLASS); } catch (_) {}
      try { this.trackCardSurfaceScopes?.add?.(scope); } catch (_) {}
    } else {
      // A body-inserted fallback card never owns the page: native Properties
      // and the stored header stay visible.
      try { propertyCardFrontmatterReleaseMounted?.(scope, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
      try { trackCardReleaseHeaderClaim(scope); } catch (_) {}
      try { propertyCardDemoteTitleHeading?.(card); } catch (_) {}
      try { scope.classList?.remove?.(TRACK_CARD_HOST_SURFACE_CLASS); } catch (_) {}
      try { this.trackCardSurfaceScopes?.delete?.(scope); } catch (_) {}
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
    try {
      const hue = typeof trackCardAlbumHue === "function" ? trackCardAlbumHue(this, model) : "";
      trackCardApplyHue(card, scope, hue);
    } catch (_) {}
    try { this.trackCardTrackFoot?.(scope, path, card); } catch (_) {}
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
    try { return typeof this.trackCardSourceCache?.get === "function" ? this.trackCardSourceCache.get(trackCardPath(path)) || "" : ""; }
    catch (_) { return ""; }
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
    try { this.trackCardReleaseLiveRegionsForScope?.(scope, path); } catch (_) {}
    try { trackCardReleaseHeaderClaim(scope); } catch (_) {}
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

}
