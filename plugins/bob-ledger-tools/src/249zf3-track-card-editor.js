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
    try { trackCardReleaseHeaderClaim(scope); } catch (_) {}
    try { this.trackCardTrackFoot?.(scope, path, null); } catch (_) {}
    try { propertyCardAdoptRelease?.(scope, path || undefined, TRACK_CARD_HOST_KIND, { preserveFallback: true }); } catch (_) {}
    try { propertyCardFrontmatterReleaseMounted?.(scope, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
    try { this.trackCardPropertyHost().cleanEditor(view, { unmark: (root) => root?.classList?.remove?.(TRACK_CARD_HOST_SURFACE_CLASS) }); } catch (_) {}
  }

  trackCardFallbackAnchor(text) {
    const source = String(text || "");
    const lines = source.split(/\r\n|\r|\n/);
    if (String(lines[0] || "").replace(/^\uFEFF/, "").trim() !== "---") return { line: 0, after: false };
    for (let index = 1; index < lines.length; index += 1) {
      const value = String(lines[index] || "").trim();
      if (value === "---" || value === "...") return { line: index, after: true };
    }
    return { line: 0, after: false };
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
    try { this.trackCardRememberSource(path, sourceText); } catch (_) {}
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
      try { trackCardReleaseHeaderClaim(view.dom); } catch (_) {}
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
        } catch (_) {
          return Decoration.none;
        }
      } else {
        card = fresh;
        trackCardNodeSignatures.set(card, signature);
      }
    }
    const plugin = this;
    const currentPath = () => plugin.trackCardLivePath(view) || "";
    const adoption = typeof propertyCardAdoptTitle === "function"
      ? propertyCardAdoptTitle(view.dom, card, {
        path,
        kind: TRACK_CARD_HOST_KIND,
        view,
        currentPath,
        recognizer: trackCardTitleRecognizer(path, model.title),
        onLost: () => plugin.scheduleTrackCardRefresh(),
        onMount: () => plugin.trackCardOwnMounted(view.dom, view, path, card, view?.state?.doc?.toString?.() || sourceText, currentPath),
      })
      : { mode: "fallback" };
    this.trackCardTrackFoot?.(view.dom, path, card);
    if (adoption?.mode === "slot") {
      void this.trackCardOwnMounted(view.dom, view, path, card, sourceText, currentPath);
      return Decoration.none;
    }
    // A fallback widget never owns the page: native Properties and the stored
    // header stay visible below it.
    try { propertyCardFrontmatterReleaseMounted?.(view.dom, { plugin: this, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
    try { trackCardReleaseHeaderClaim(view.dom); } catch (_) {}
    try { propertyCardDemoteTitleHeading?.(card); } catch (_) {}
    let at = 0;
    const anchor = this.trackCardFallbackAnchor(sourceText);
    if (anchor && view.state.doc?.line) {
      try {
        const line = view.state.doc.line(anchor.line + 1);
        at = anchor.after ? line.to : line.from;
      } catch (_) {}
    }
    const widget = new class extends WidgetType {
      constructor() { super(); this.path = path; this.signature = signature; }
      eq(other) { return Boolean(other && other.path === this.path && other.signature === this.signature); }
      toDOM() {
        card.setAttribute?.("data-cm-widget", "true");
        card.setAttribute?.(TRACK_CARD_MOUNT_ATTR, path);
        return card;
      }
      destroy() {
        try { propertyCardFrontmatterReleaseMounted?.(view.dom, { plugin, kind: TRACK_CARD_HOST_KIND, path }); } catch (_) {}
        try { trackCardReleaseHeaderClaim(view.dom, { path }); } catch (_) {}
      }
    }();
    const builder = new RangeSetBuilder();
    builder.add(at, at, Decoration.widget({ widget, side: -1 }));
    return builder.finish();
  }
}
