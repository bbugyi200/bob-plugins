// Track Card build fragment (bob-cli-tz track_card): rail, card element,
// foot adapter, claim-region wiring, and mount/signature helpers. Same script
// scope as the host core; installed as BobLedgerToolsTrackCardBuildMixin.
class BobLedgerToolsTrackCardBuildMixin {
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
        {
          plugin: this,
          component: this,
          readingScope: options.readingScope || null,
          view: options.view || null,
          species: "track",
        },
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
}
