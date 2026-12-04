// Track Card model (bob-cli-tz track_card): pure presentation input for one
// stored track page. The shell is local-first — title, kicker, tally, and
// rail come from the note frontmatter plus the cached album report item —
// and never spawns bob or writes the vault. The host makes species and
// capability decisions; the model only shapes an eligible track.
const TRACK_CARD_KIND = "track";
const TRACK_CARD_FALLBACK_TILE_EMOJI = "💿";
const TRACK_CARD_CAPABILITY = "album_tracks_v1";
// Every stored frontmatter key on a track page is bob-owned and read-only.
const TRACK_CARD_MANAGED_KEYS = Object.freeze({
  type: true,
  album: true,
  track_field: true,
  track_value: true,
  title: true,
  aliases: true,
});

function trackCardPath(value) {
  try {
    const raw = value && typeof value === "object" && typeof value.path === "string" ? value.path : value;
    return typeof raw === "string" ? raw.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "") : "";
  } catch (_) {
    return "";
  }
}

// `<stem>/tracks/<field>/<value>.md` with a root album stem: exactly four
// segments, no empty parts, `.md` suffix. Stems never contain a slash (a
// root `<stem>.md` note), so anything else is not a track path.
function trackCardParsePath(path) {
  try {
    const normalized = trackCardPath(path);
    if (!normalized || !/\.md$/i.test(normalized)) return null;
    const parts = normalized.split("/");
    if (parts.length !== 4) return null;
    const [stem, tracks, field, file] = parts;
    if (!stem || tracks !== "tracks" || !field || !file) return null;
    const value = file.replace(/\.md$/i, "");
    if (!value) return null;
    return Object.freeze({ stem, field, value });
  } catch (_) {
    return null;
  }
}

function trackCardFrontmatterText(value) {
  if (value === null || value === undefined) return "";
  try {
    return String(value).trim();
  } catch (_) {
    return "";
  }
}

// `[[eat]]`, `[[eat|Restaurants]]`, and `eat` all reduce to the bare stem.
function trackCardLinkStem(value) {
  try {
    let text = trackCardFrontmatterText(value);
    if (!text) return "";
    const wikilink = /^\[\[([^\]]+)\]\]$/.exec(text);
    if (wikilink) text = wikilink[1].split("|")[0].split("#")[0].trim();
    return text.replace(/\.md$/i, "").trim();
  } catch (_) {
    return "";
  }
}

function trackCardAlbumEntry(report, stem) {
  try {
    if (!report || typeof report !== "object" || !stem) return null;
    const byStem = report.albumsByStem;
    if (byStem && typeof byStem.get === "function") {
      const entry = byStem.get(stem);
      if (entry && typeof entry === "object") return entry;
    }
    const albums = Array.isArray(report.albums) ? report.albums : [];
    return albums.find((entry) => entry && entry.stem === stem) || null;
  } catch (_) {
    return null;
  }
}

function trackCardCapabilityOk(report) {
  try {
    const capabilities = report && Array.isArray(report.capabilities) ? report.capabilities : [];
    return capabilities.includes(TRACK_CARD_CAPABILITY);
  } catch (_) {
    return false;
  }
}

function trackCardFieldLabel(entry, field) {
  try {
    const fields = entry && Array.isArray(entry.fields) ? entry.fields : [];
    const match = fields.find((item) => item && item.key === field);
    const label = match && typeof match.label === "string" ? match.label.trim() : "";
    return label || field;
  } catch (_) {
    return field;
  }
}

function trackCardEntryPlural(entry) {
  try {
    const plural = entry && typeof entry.plural === "string" ? entry.plural.trim() : "";
    if (plural) return plural;
    const noun = entry && typeof entry.noun === "string" ? entry.noun.trim() : "";
    return noun ? `${noun}s` : "records";
  } catch (_) {
    return "records";
  }
}

function trackCardItemFor(entry, field, value) {
  try {
    const tracks = entry && entry.tracks && typeof entry.tracks === "object" ? entry.tracks : null;
    const items = tracks && Array.isArray(tracks.items) ? tracks.items : [];
    return items.find((item) => item && item.field === field && item.value === value) || null;
  } catch (_) {
    return null;
  }
}

function trackCardFieldItems(entry, field) {
  try {
    const tracks = entry && entry.tracks && typeof entry.tracks === "object" ? entry.tracks : null;
    const items = tracks && Array.isArray(tracks.items) ? tracks.items : [];
    return items.filter((item) => item && item.field === field);
  } catch (_) {
    return [];
  }
}

function trackCardReportState(entry, item) {
  try {
    const tracks = entry && entry.tracks && typeof entry.tracks === "object" ? entry.tracks : null;
    const state = item && typeof item.state === "string" ? item.state : "";
    if (["current", "missing", "stale", "edited", "orphan"].includes(state)) return state;
    if (tracks && typeof tracks.state === "string" && tracks.state) return tracks.state;
    return "unknown";
  } catch (_) {
    return "unknown";
  }
}

// The single `TRACK · 📇 <Album> · <Field>` kicker; the kit prepends the
// TRACK species word. Album and field entries link to their notes.
function trackCardKickerParts(model) {
  try {
    const parts = [];
    if (model.albumTitle) {
      parts.push({
        text: `${model.albumEmoji ? `${model.albumEmoji} ` : ""}${model.albumTitle}`,
        target: model.albumPath || "",
        tooltip: model.albumPath || undefined,
      });
    }
    if (model.fieldLabel) parts.push({ text: model.fieldLabel });
    return parts;
  } catch (_) {
    return [];
  }
}

// `3 zettels · 🌱 3 seed` — the full tally the stored `[!track]` head
// carries, reused for the dek. The count-only text is the fallback when the
// head is unavailable; the host reads the head from cached source text and
// never spawns bob.
function trackCardDekFromSource(sourceText) {
  try {
    const text = String(sourceText || "");
    if (!text) return "";
    const lines = text.split("\n");
    for (const line of lines) {
      const trimmed = String(line || "").trim();
      const match = /^>\s*\[!track\]\s*(.*)$/.exec(trimmed);
      if (!match) continue;
      let head = String(match[1] || "").trim();
      if (!head) continue;
      const every = head.search(/\sEvery\s/i);
      if (every >= 0) head = head.slice(0, every).trim();
      // Strip a trailing period left by empty-track instructions.
      head = head.replace(/\.\s*$/, "").trim();
      if (head) return head;
    }
    return "";
  } catch (_) {
    return "";
  }
}

function trackCardTallyText(count, plural) {
  try {
    const size = Number(count);
    const noun = String(plural || "records").trim() || "records";
    if (!Number.isInteger(size) || size < 0) return `· ${noun}`;
    const word = size === 1 ? noun.replace(/s$/, "") : noun;
    return `${size} ${word}`;
  } catch (_) {
    return "";
  }
}

// Shown only when not current: Refreshing… while a sync runs, Missing —
// syncing… for a planned-but-absent page, Edited by hand (red) with
// Restore for a hand edit. `null` keeps the title row quiet when current.
function trackCardStatePill(state) {
  try {
    if (state === "stale") return Object.freeze({ text: "Refreshing…", tone: "outline" });
    if (state === "missing") return Object.freeze({ text: "Missing — syncing…", tone: "outline" });
    if (state === "edited") return Object.freeze({ text: "Edited by hand", tone: "solid" });
    return null;
  } catch (_) {
    return null;
  }
}

// The field ring in declared choice order: position, size, and per-track
// stops for the rail step row. Registration order is the ring order —
// `bob albums sync` reconciles `items` in schema, then choice, order.
function trackCardRing(items, path) {
  try {
    const list = Array.isArray(items) ? items : [];
    const index = list.findIndex((item) => item && item.path === path);
    if (index < 0 || !list.length) return null;
    const stops = list.map((item) => ({
      path: String(item.path || ""),
      label: String(item.label || item.value || ""),
      value: String(item.value || ""),
    }));
    const prev = list.length > 1 ? stops[(index - 1 + list.length) % list.length] : null;
    const next = list.length > 1 ? stops[(index + 1) % list.length] : null;
    return Object.freeze({
      items: Object.freeze(stops),
      position: index + 1,
      size: list.length,
      wraps: list.length > 2,
      prev,
      next,
    });
  } catch (_) {
    return null;
  }
}

// One head per tracked field — the field's first declared track — for `]N`
// / `[N`. Fields arrive in schema order through the report.
function trackCardGroupHeads(entry) {
  try {
    const tracks = entry && entry.tracks && typeof entry.tracks === "object" ? entry.tracks : null;
    const fields = tracks && Array.isArray(tracks.fields) ? tracks.fields : [];
    const items = tracks && Array.isArray(tracks.items) ? tracks.items : [];
    const heads = [];
    for (const field of fields) {
      const key = field && typeof field.key === "string" ? field.key : "";
      if (!key) continue;
      const head = items.find((item) => item && item.field === key);
      if (head && head.path) heads.push(Object.freeze({ field: key, path: String(head.path) }));
    }
    return Object.freeze(heads);
  } catch (_) {
    return Object.freeze([]);
  }
}

// Pure presentation input for one eligible track page, or null when the
// path, type, or capability does not resolve. Never reads the vault.
function trackCardModel(input = {}) {
  try {
    const path = trackCardPath(input.path);
    if (!path) return null;
    const parsed = trackCardParsePath(path);
    if (!parsed) return null;
    const frontmatter = input.frontmatter && typeof input.frontmatter === "object" && !Array.isArray(input.frontmatter)
      ? input.frontmatter
      : {};
    if (typeof noteCardIsTrackKind === "function" && !noteCardIsTrackKind(frontmatter)) return null;
    const report = input.report && typeof input.report === "object" ? input.report : null;
    if (!trackCardCapabilityOk(report)) return null;
    const stem = trackCardLinkStem(frontmatter.album) || parsed.stem;
    const field = trackCardFrontmatterText(frontmatter.track_field) || parsed.field;
    const value = trackCardFrontmatterText(frontmatter.track_value) || parsed.value;
    if (!stem || !field || !value) return null;
    const entry = trackCardAlbumEntry(report, stem);
    if (!entry) return null;
    const item = trackCardItemFor(entry, field, value);
    const albumTitle = typeof entry.title === "string" && entry.title.trim()
      ? entry.title.trim()
      : stem;
    const albumEmoji = entry && typeof entry.emoji === "string" ? entry.emoji.trim() : "";
    const fieldLabel = trackCardFieldLabel(entry, field);
    const rawLabel = item && typeof item.label === "string" && item.label.trim()
      ? item.label.trim()
      : trackCardFrontmatterText(frontmatter.title) || value;
    let emoji = "";
    let title = rawLabel;
    try {
      if (typeof propertyCardSplitLeadingEmoji === "function") {
        const split = propertyCardSplitLeadingEmoji(rawLabel);
        emoji = split.emoji || "";
        title = split.rest || rawLabel;
      }
    } catch (_) {}
    if (!title) return null;
    const count = item && Number.isInteger(item.count) ? item.count : 0;
    const plural = trackCardEntryPlural(entry);
    const fallbackDek = trackCardTallyText(count, plural);
    let dek = fallbackDek;
    try {
      const head = typeof trackCardDekFromSource === "function"
        ? trackCardDekFromSource(input.sourceText)
        : "";
      if (head) dek = head;
    } catch (_) {}
    const state = trackCardReportState(entry, item);
    const ringItems = trackCardFieldItems(entry, field);
    const ring = trackCardRing(ringItems.length ? ringItems : (item ? [item] : []), path)
      || trackCardRing([{ path, label: rawLabel, value }], path);
    const model = {
      kind: TRACK_CARD_KIND,
      path,
      stem,
      albumPath: typeof entry.path === "string" ? entry.path : `${stem}.md`,
      albumTitle,
      albumEmoji,
      field,
      fieldLabel,
      value,
      label: rawLabel,
      emoji: emoji || TRACK_CARD_FALLBACK_TILE_EMOJI,
      title,
      dek,
      count,
      plural,
      state,
      pill: trackCardStatePill(state),
      ring,
      heads: trackCardGroupHeads(entry),
      managed: TRACK_CARD_MANAGED_KEYS,
    };
    model.kicker = trackCardKickerParts(model);
    return Object.freeze(model);
  } catch (_) {
    return null;
  }
}

// H2 rows for the Records cabinet: the page's members from the metadata
// cache, in document order. Level-2 headings only — demoted record bodies
// start at H3, so H2s are exactly the member sections.
function trackCardMemberRows(headings) {
  try {
    const list = Array.isArray(headings) ? headings : [];
    const rows = [];
    for (const heading of list) {
      const level = heading && Number(heading.level);
      const text = heading && typeof heading.heading === "string" ? heading.heading.trim() : "";
      if (level !== 2 || !text) continue;
      let line = null;
      try {
        const position = heading.position;
        const start = position && position.start;
        if (start && Number.isInteger(start.line)) line = start.line;
      } catch (_) {}
      rows.push(Object.freeze({ title: text, line }));
    }
    return Object.freeze(rows);
  } catch (_) {
    return Object.freeze([]);
  }
}
