// Track Card editor fragment (bob-cli-tz track_card): Live Preview scope,
// cleanup, fallback anchor, and CodeMirror decorations. Same script scope
// as the host core; installed as BobLedgerToolsTrackCardEditorMixin.
class BobLedgerToolsTrackCardEditorMixin {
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
}
