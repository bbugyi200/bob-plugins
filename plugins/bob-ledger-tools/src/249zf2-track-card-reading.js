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

}
