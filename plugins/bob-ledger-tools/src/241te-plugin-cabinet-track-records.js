// Track Records cabinet (bob-cli-tz track_card): the content cabinet for
// the track species. Rows are the page's H2 member sections from the
// metadata cache, in document order; the header summary is the tally. Click
// a row to scroll to the section (and in Live Preview, move the cursor
// there). Never writes the vault, never spawns bob.
const TRACK_RECORDS_CABINET_KIND = "track-records";

// Last validated applies per track path: summary, count, and report
// generation, so `paintKey` and `buildBody` agree on one snapshot.
const trackRecordsLastApplies = new Map();

function trackRecordsReportState(plugin) {
  try {
    return typeof plugin?.albumReportState === "function" ? plugin.albumReportState() : null;
  } catch (_) {
    return null;
  }
}

function trackRecordsFrontmatter(plugin, path) {
  try {
    if (typeof plugin?.trackCardFrontmatterFor === "function") return plugin.trackCardFrontmatterFor(path) || {};
  } catch (_) {}
  try {
    const cache = plugin && plugin.app && plugin.app.metadataCache;
    const file = cache && typeof cache.getFileCache === "function"
      ? plugin.app.vault?.getAbstractFileByPath?.(path)
      : null;
    const entry = file && typeof cache.getFileCache === "function" ? cache.getFileCache(file) : null;
    const frontmatter = entry && entry.frontmatter;
    return frontmatter && typeof frontmatter === "object" && !Array.isArray(frontmatter) ? frontmatter : {};
  } catch (_) {
    return {};
  }
}

function trackRecordsHeadings(plugin, path) {
  try {
    const cache = plugin && plugin.app && plugin.app.metadataCache;
    const vault = plugin && plugin.app && plugin.app.vault;
    if (!cache || !vault || typeof vault.getAbstractFileByPath !== "function") return [];
    const file = vault.getAbstractFileByPath(path);
    if (!file || typeof cache.getFileCache !== "function") return [];
    const entry = cache.getFileCache(file);
    const headings = entry && Array.isArray(entry.headings) ? entry.headings : [];
    const links = entry && Array.isArray(entry.links) ? entry.links : [];
    return typeof trackCardMemberRows === "function" ? trackCardMemberRows(headings, links) : [];
  } catch (_) {
    return [];
  }
}

// The provider applies result for one track card, or null when no cabinet
// applies. Synchronous over confirmed model and cached reports only.
function trackRecordsAppliesFor(plugin, context = {}) {
  try {
    const path = typeof context.path === "string" ? context.path : "";
    if (!path) return null;
    if (String(context.species || "") !== "track") return null;
    const suppliedFrontmatter = context.frontmatter && typeof context.frontmatter === "object" && !Array.isArray(context.frontmatter)
      ? context.frontmatter
      : null;
    // The shared cabinet stack supplies `{}` when a card adapter has not
    // forwarded frontmatter. Treat that placeholder as absent so Track Card
    // identity comes from the metadata cache instead of rejecting the page.
    const frontmatter = suppliedFrontmatter && Object.keys(suppliedFrontmatter).length > 0
      ? suppliedFrontmatter
      : trackRecordsFrontmatter(plugin, path);
    const state = trackRecordsReportState(plugin);
    const report = state && state.report ? state.report : null;
    const sourceText = typeof context.source === "string" && context.source
      ? context.source
      : (() => {
        try {
          return plugin && plugin.trackCardSourceCache instanceof Map
            ? plugin.trackCardSourceCache.get(path) || ""
            : "";
        } catch (_) {
          return "";
        }
      })();
    const model = typeof trackCardModel === "function"
      ? trackCardModel({ path, frontmatter, report, sourceText })
      : null;
    if (!model) return null;
    // Empty tracks are valid pages with a teaching strip, not errors: an
    // empty catalog gets no cabinet.
    if (model.isEmpty === true) return null;
    const rows = trackRecordsHeadings(plugin, path);
    const record = {
      summary: model.dek || "Records",
      count: Number.isInteger(model.count) ? model.count : rows.length,
      rows,
      state: model.state || "unknown",
      generation: state && state.reportGeneration != null ? String(state.reportGeneration) : "",
      stale: Boolean(state && state.stale),
    };
    trackRecordsLastApplies.set(path, record);
    const result = { summary: record.summary, count: record.count };
    if (record.state === "edited") {
      result.attention = {
        icon: "✎",
        word: "edited",
        title: "Edited by hand — bob will not overwrite this page; delete it to regenerate",
      };
    } else if (record.stale || record.state === "stale" || record.state === "missing") {
      result.attention = { icon: "↻", word: "syncing", title: "Albums report is stale; sync to refresh" };
      result.actions = [{
        label: "↻ Sync",
        title: "Sync albums now",
        ariaLabel: "Sync albums now",
        onClick: () => {
          try { plugin?.apiAlbumSync?.({ automatic: false }); } catch (_) {}
        },
      }];
    }
    return result;
  } catch (_) {
    return null;
  }
}

function trackRecordsPaintKeyFor(plugin, path) {
  try {
    const record = trackRecordsLastApplies.get(path);
    const state = trackRecordsReportState(plugin);
    const generation = (record && record.generation)
      || (state && state.reportGeneration != null ? String(state.reportGeneration) : "-");
    const stale = record ? record.stale === true : Boolean(state && state.stale);
    const rows = record && Array.isArray(record.rows)
      ? record.rows.map((row) => `${row.title}#${row.line == null ? "-" : row.line}`).join("|")
      : "pending";
    const digest = `s${record ? record.summary : "-"} c${record ? record.count : "-"} ${record ? record.state : "-"}`;
    return `${digest} rows:${rows} r${generation} ${stale ? "stale" : "fresh"}`;
  } catch (_) {
    return "pending";
  }
}

function trackRecordsRowEl(doc, row) {
  try {
    const item = doc.createElement("div");
    item.setAttribute("class", "bob-cabinet-row bob-track-records-row");
    item.setAttribute("role", "listitem");
    if (Number.isInteger(row.line)) item.setAttribute("data-source-line", String(row.line));
    if (Number.isInteger(row.occurrence)) item.setAttribute("data-occurrence", String(row.occurrence));
    const button = doc.createElement("button");
    button.setAttribute("type", "button");
    button.setAttribute("class", "bob-track-records-link");
    if (row.title) button.setAttribute("title", row.title);
    if (row.title) button.appendChild(doc.createTextNode(row.title));
    item.appendChild(button);
    let open = null;
    if (typeof row.linkText === "string" && row.linkText.trim()) {
      open = doc.createElement("a");
      open.setAttribute("class", "bob-track-records-open internal-link");
      open.setAttribute("data-href", row.linkText);
      open.setAttribute("href", row.linkText);
      open.setAttribute("aria-label", `Open ${row.title || "record"} in its source note`);
      open.setAttribute("title", `Open ${row.title || "record"}`);
      open.appendChild(doc.createTextNode("↗"));
      item.appendChild(open);
    }
    return { item, button, open };
  } catch (_) {
    return null;
  }
}

function trackRecordsScrollReading(container, row, readingScope = null) {
  try {
    const mountedScope = container && typeof container.closest === "function"
      ? container.closest(".markdown-preview-view")
      : null;
    const explicitScope = readingScope && typeof readingScope.querySelectorAll === "function"
      && readingScope.isConnected !== false
      ? readingScope
      : null;
    const scope = mountedScope && mountedScope.isConnected !== false ? mountedScope : explicitScope;
    const root = scope || (typeof document !== "undefined" ? document : null);
    if (!root || typeof root.querySelectorAll !== "function") return false;
    const want = String(row.title || "").trim().toLocaleLowerCase();
    if (!want) return false;
    const headings = Array.from(root.querySelectorAll("h2") || []);
    const matches = headings.filter((heading) => String(heading.textContent || "").trim().toLocaleLowerCase() === want);
    let heading = Number.isInteger(row.headingIndex) ? headings[row.headingIndex] : null;
    if (!heading || String(heading.textContent || "").trim().toLocaleLowerCase() !== want) {
      const occurrence = Number.isInteger(row.occurrence) && row.occurrence > 0 ? row.occurrence : 1;
      heading = matches[occurrence - 1] || null;
    }
    if (!heading) return false;
    if (typeof heading.scrollIntoView === "function") heading.scrollIntoView({ block: "start" });
    return true;
  } catch (_) {}
  return false;
}

function trackRecordsJumpLive(view, row) {
  try {
    if (!view || typeof view.dispatch !== "function" || !view.state) return false;
    if (!Number.isInteger(row.line) || row.line < 0) return false;
    const doc = view.state.doc;
    const line = doc && typeof doc.line === "function" ? doc.line(Math.min(row.line + 1, doc.lines)) : null;
    if (!line) return false;
    const pos = line.from;
    view.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true });
    return true;
  } catch (_) {
    return false;
  }
}

// Build the H2 rows body. Clicking a row scrolls to the section in
// Reading; in Live Preview it moves the cursor there.
function trackRecordsBuildBody(plugin, options = {}) {
  const doc = options.doc || null;
  const container = options.container || null;
  const path = typeof options.path === "string" ? options.path : "";
  const view = options.view || null;
  const readingScope = options.readingScope || null;
  try {
    if (!plugin || !doc || !container || !path) return;
    const record = trackRecordsLastApplies.get(path);
    const rows = (record && Array.isArray(record.rows) ? record.rows : null)
      || trackRecordsHeadings(plugin, path);
    const list = doc.createElement("div");
    list.setAttribute("class", "bob-track-records-list");
    list.setAttribute("role", "list");
    if (!rows.length) {
      const empty = doc.createElement("div");
      empty.setAttribute("class", "bob-track-records-empty");
      empty.appendChild(doc.createTextNode("No record sections yet — sync the album to fill this track."));
      list.appendChild(empty);
    }
    for (const row of rows) {
      const built = trackRecordsRowEl(doc, row);
      if (!built) continue;
      built.button.addEventListener?.("click", (event) => {
        try { event?.preventDefault?.(); } catch (_) {}
        let reading = false;
        try { reading = view?.getMode?.() === "preview"; } catch (_) {}
        const previewScope = readingScope || (reading ? view?.previewMode?.containerEl : null);
        const inReading = Boolean(
          reading
          || previewScope?.matches?.(".markdown-preview-view")
          || previewScope?.closest?.(".markdown-preview-view")
          || container?.closest?.(".markdown-preview-view"),
        );
        try {
          if (!inReading && view && typeof view.dispatch === "function"
            && trackRecordsJumpLive(view, row)) {
            return;
          }
        } catch (_) {}
        trackRecordsScrollReading(container, row, previewScope);
      });
      built.open?.addEventListener?.("click", (event) => {
        try { event?.preventDefault?.(); } catch (_) {}
        try { event?.stopPropagation?.(); } catch (_) {}
        try { void plugin.trackCardOpenTarget?.({ linkText: row.linkText }, path, event); } catch (_) {}
      });
      list.appendChild(built.item);
    }
    container.appendChild(list);
  } catch (_) {}
}

// Release one track body snapshot. The rows hold no claims: the card host
// owns the `[!track]` absorption claim, so bodies release by dropping.
function trackRecordsReleaseBody(view, path) {
  try {
    if (typeof view !== "undefined" && view !== null) void view;
    return trackRecordsLastApplies.delete(path);
  } catch (_) {
    return false;
  }
}

function trackRecordsReleasePlugin(plugin) {
  let count = 0;
  try {
    for (const path of Array.from(trackRecordsLastApplies.keys())) {
      if (trackRecordsLastApplies.delete(path)) count += 1;
    }
  } catch (_) {}
  try {
    if (plugin && plugin.trackRecordsUnregister) {
      const unregister = plugin.trackRecordsUnregister;
      plugin.trackRecordsUnregister = null;
      if (typeof unregister === "function" && unregister() === true) count += 1;
    } else if (typeof propertyCardCabinetProvidersReleasePlugin === "function" && plugin) {
      count += propertyCardCabinetProvidersReleasePlugin(plugin);
    }
  } catch (_) {}
  return count;
}
