// Track Card lifecycle fragment (bob-cli-tz track_card): setup/teardown and
// refresh scheduling. Same script scope as the host core; installed as
// BobLedgerToolsTrackCardLifecycleMixin.
class BobLedgerToolsTrackCardLifecycleMixin {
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
