// Root Card shared foot adapter: silent-missing created stamp, lint slot, and
// the Properties drawer. Path-canonical like bank; no capture route.
const ROOT_CARD_FOOT_KIND = "root";
const ROOT_CARD_MANAGED_KEYS = Object.freeze({ template: true, generated_from_zorg: true });

class BobLedgerToolsRootCardFootMixin {
  rootCardFootBind() {
    if (!(this.rootCardSourceCache instanceof Map)) this.rootCardSourceCache = new Map();
    if (!(this.rootCardSourceFlights instanceof Map)) this.rootCardSourceFlights = new Map();
    if (!(this.rootCardFootTracked instanceof Set)) this.rootCardFootTracked = new Set();
    propertyCardFootAdapterBind(this, {
      pendingKey: "rootCardFootPendingScroll",
      untoggleKey: "rootCardFootUntoggle",
      unresolverKey: "rootCardFootUnresolver",
      refresh: () => this.scheduleRootCardRefresh?.(),
      livePath: (view) => this.rootCardLivePath?.(view) || "",
    });
    try {
      const cache = this.app?.metadataCache;
      if (cache && typeof cache.on === "function" && typeof this.registerEvent === "function" && !this.rootCardFootMetaBound) {
        this.rootCardFootMetaBound = true;
        this.registerEvent(cache.on("changed", (file) => {
          const path = vaultRootPathText(file?.path);
          if (!vaultRootIsPath(path)) return;
          this.rootCardSourceCache?.delete?.(path);
          this.rootCardSourceFlights?.delete?.(path);
          this.scheduleRootCardRefresh?.();
        }));
      }
    } catch (_) {}
    try {
      const vault = this.app?.vault;
      if (vault && typeof vault.on === "function" && typeof this.registerEvent === "function" && !this.rootCardFootVaultBound) {
        this.rootCardFootVaultBound = true;
        this.registerEvent(vault.on("rename", (file, oldPath) => {
          try { propertyCardFootRenamePath?.(oldPath, file?.path); } catch (_) {}
          const next = vaultRootPathText(file?.path);
          const previous = vaultRootPathText(oldPath);
          if (previous && previous !== next) {
            this.rootCardSourceCache?.delete?.(previous);
            this.rootCardSourceFlights?.delete?.(previous);
          }
          this.scheduleRootCardRefresh?.();
        }));
        this.registerEvent(vault.on("delete", (file) => {
          try { propertyCardFootReleasePath?.(file?.path); } catch (_) {}
          const path = vaultRootPathText(file?.path);
          this.rootCardSourceCache?.delete?.(path);
          this.rootCardSourceFlights?.delete?.(path);
          this.scheduleRootCardRefresh?.();
        }));
      }
    } catch (_) {}
  }

  rootCardFootUnbind() {
    propertyCardFootAdapterUnbind(this, {
      pendingKey: "rootCardFootPendingScroll",
      untoggleKey: "rootCardFootUntoggle",
      unresolverKey: "rootCardFootUnresolver",
      tracked: this.rootCardFootTracked,
      cache: this.rootCardSourceCache,
      flights: this.rootCardSourceFlights,
    });
    this.rootCardFootMetaBound = false;
    this.rootCardFootVaultBound = false;
  }

  rootCardRememberSource(path, text) {
    if (!(this.rootCardSourceCache instanceof Map)) this.rootCardSourceCache = new Map();
    return propertyCardFootAdapterRememberSource(this.rootCardSourceCache, path, text);
  }

  rootCardEnsureSource(path) {
    if (!(this.rootCardSourceCache instanceof Map)) this.rootCardSourceCache = new Map();
    if (!(this.rootCardSourceFlights instanceof Map)) this.rootCardSourceFlights = new Map();
    return propertyCardFootAdapterEnsureSource(this, path, {
      cache: this.rootCardSourceCache,
      flights: this.rootCardSourceFlights,
      active: () => this.rootCardActive === true,
      refresh: () => this.scheduleRootCardRefresh?.(),
    });
  }

  rootCardFrontmatter(path) {
    try { return propertyCardFootAdapterFrontmatter(this, path) || {}; } catch (_) { return {}; }
  }

  rootCardFootSpec(path, model) {
    const filePath = vaultRootPathText(path);
    const frontmatter = this.rootCardFrontmatter(filePath);
    const managed = { ...ROOT_CARD_MANAGED_KEYS };
    for (const key of Object.keys(frontmatter)) {
      if (/^zorg_/i.test(key) || /^generated_from_zorg/i.test(key)) managed[key] = true;
    }
    return propertyCardFootAdapterSpec({
      path: filePath,
      kind: ROOT_CARD_FOOT_KIND,
      sourceText: this.rootCardSourceCache?.get?.(filePath),
      frontmatter,
      where: model?.where || {},
      managed,
      contractIssues: [],
    });
  }

  rootCardFootExtra(path, model) {
    try {
      const filePath = vaultRootPathText(path);
      const extra = propertyCardFootAdapterExtra(path, this.rootCardFootSpec(filePath, model));
      try {
        extra.cabinetDigest = propertyCardCabinetHostDigest?.(
          this, filePath, this.rootCardSourceCache?.get?.(filePath),
        ) || "";
      } catch (_) { extra.cabinetDigest = ""; }
      try {
        const derived = propertyCardCabinetDerivedDigest?.(this, filePath) || "";
        if (derived) extra.cabinetDigest = `${extra.cabinetDigest || ""}\n${derived}`;
      } catch (_) {}
      return extra;
    } catch (_) {
      return propertyCardFootAdapterExtra(path, {
        path: vaultRootPathText(path), inventory: propertyCardFootAdapterPendingInventory(), stamp: null,
      });
    }
  }

  rootCardFootHandlers(path) {
    const filePath = vaultRootPathText(path);
    return propertyCardFootAdapterHandlers(this, filePath, {
      species: "root",
      pendingScroll: this.rootCardFootPendingScroll,
      refresh: () => this.scheduleRootCardRefresh?.(),
      hoverSource: "bob-root-card",
      jumpYaml: (key, line) => { void this.rootCardJumpYaml?.(filePath, key, line); },
      jumpRecovery: () => { void this.rootCardJumpYaml?.(filePath, "", 1); },
      openPath: (target, event) => { void this.rootCardOpenPath?.(target, filePath, event); },
    });
  }

  rootCardTrackFoot(container, path, card) {
    return propertyCardFootAdapterTrack(container, path, card, this.rootCardFootTracked, "root");
  }

  rootCardAppendFoot(card, path, model, doc, footSpec, options = {}) {
    const filePath = vaultRootPathText(path);
    const spec = footSpec || this.rootCardFootSpec(filePath, model);
    return propertyCardFootAdapterAppend(
      card, filePath, doc, options.keyLive === true ? { ...spec, keyLive: true } : spec,
      this.rootCardFootHandlers(filePath), this.rootCardFootPendingScroll,
      { species: "root", plugin: this },
    );
  }
}
