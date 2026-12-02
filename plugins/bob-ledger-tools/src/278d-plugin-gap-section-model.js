// Gap section paint model: pure display helpers for the daily `## Gaps`
// section (gap-notes phase `obsidian_section`). Readers never repair and
// writers never reorder: the parser twin owns the rows, bob's `day_span`
// owns the geometry, and this model only presents. Covered pins are kept
// and never moved; ghost rows are decoration only and never write.
// Contract: bob-cli `docs/gap-notes.md`. This file never touches Obsidian
// state and never throws: bad input yields neutral paint.

// Minutes into `35m` / `2h 00m`, mirroring bob's `format_minutes` in
// `src/native/stats/series.rs`. Never throws.
function gapSectionFormatMinutes(value) {
  try {
    const raw = Number(value);
    if (!Number.isFinite(raw) || raw < 0) {
      return "0m";
    }
    const whole = Math.floor(raw);
    if (whole < 60) {
      return whole + "m";
    }
    const hours = Math.floor(whole / 60);
    const rest = whole % 60;
    return hours + "h " + String(rest).padStart(2, "0") + "m";
  } catch (error) {
    return "0m";
  }
}

// A pin (`0845`, `8:45`, minutes) into quiet `HH:MM` clock text, or null.
// Never throws.
function gapSectionColonPin(pin) {
  try {
    if (typeof gapNotesParsePin === "function") {
      const minutes = gapNotesParsePin(pin);
      if (
        minutes !== null &&
        Number.isInteger(minutes) &&
        minutes >= 0 &&
        minutes < 1440
      ) {
        const hhmm = gapNotesFormatHhmm(minutes);
        return hhmm.slice(0, 2) + ":" + hhmm.slice(2, 4);
      }
    }
    const raw = String(pin == null ? "" : pin).trim();
    const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
    if (match) {
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      if (hours <= 23 && minutes <= 59) {
        return String(hours).padStart(2, "0") + ":" + match[2];
      }
    }
    return null;
  } catch (error) {
    return null;
  }
}

// A pin into compact `HHMM` for card opens, or null. Never throws.
function gapSectionCompactPin(pin) {
  try {
    if (typeof gapNotesParsePin === "function") {
      const minutes = gapNotesParsePin(pin);
      if (
        minutes !== null &&
        Number.isInteger(minutes) &&
        minutes >= 0 &&
        minutes < 1440
      ) {
        return gapNotesFormatHhmm(minutes);
      }
    }
    const raw = String(pin == null ? "" : pin).trim();
    if (/^([01]\d|2[0-3])[0-5]\d$/.test(raw)) {
      return raw;
    }
    const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
    if (match) {
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      if (hours <= 23 && minutes <= 59) {
        return String(hours).padStart(2, "0") + match[2];
      }
    }
    return null;
  } catch (error) {
    return null;
  }
}

// Decode bob's raw `day_span.gap_notes` block into covered and outside
// rows plus the offer threshold. Older bob sends no block and degrades to
// null: structural paint only, no pills, no ghosts, no chip. Never throws.
function gapSectionDecodeNotes(block) {
  try {
    const source =
      block && typeof block === "object" &&
      block.gap_notes && typeof block.gap_notes === "object"
        ? block.gap_notes
        : null;
    if (!source) {
      return null;
    }
    const asCount = (value) =>
      typeof value === "number" && Number.isFinite(value)
        ? Math.max(0, Math.floor(value))
        : 0;
    const threshold =
      typeof source.threshold_minutes === "number" &&
      Number.isFinite(source.threshold_minutes)
        ? Math.max(0, Math.floor(source.threshold_minutes))
        : null;
    const display =
      source.display && typeof source.display === "object"
        ? source.display
        : {};
    const covered = [];
    if (Array.isArray(source.covered)) {
      for (const entry of source.covered) {
        try {
          if (!entry || typeof entry !== "object") {
            continue;
          }
          const at =
            typeof entry.at === "string" ? entry.at : "";
          const text =
            typeof entry.text === "string"
              ? entry.text.trim()
              : "";
          if (!at || !text) {
            continue;
          }
          const session =
            entry.session && typeof entry.session === "object"
              ? entry.session
              : null;
          covered.push({
            at,
            text,
            line:
              typeof entry.line === "number" &&
              Number.isFinite(entry.line)
                ? entry.line
                : null,
            sessionName:
              session && typeof session.name === "string"
                ? session.name
                : "",
            sessionStart:
              session && typeof session.start === "string"
                ? session.start
                : "",
            sessionEnd:
              session && typeof session.end === "string"
                ? session.end
                : "",
          });
        } catch (error) {
          continue;
        }
      }
    }
    const outside = [];
    if (Array.isArray(source.outside)) {
      for (const entry of source.outside) {
        try {
          if (!entry || typeof entry !== "object") {
            continue;
          }
          const at =
            typeof entry.at === "string" ? entry.at : "";
          const text =
            typeof entry.text === "string"
              ? entry.text.trim()
              : "";
          if (!at || !text) {
            continue;
          }
          outside.push({
            at,
            text,
            line:
              typeof entry.line === "number" &&
              Number.isFinite(entry.line)
                ? entry.line
                : null,
            reason:
              typeof entry.reason === "string" &&
              entry.reason.trim()
                ? entry.reason.trim()
                : "no_span",
          });
        } catch (error) {
          continue;
        }
      }
    }
    return {
      noted: asCount(source.noted),
      noteworthy: asCount(source.noteworthy),
      notedMinutes: asCount(source.noted_minutes),
      thresholdMinutes: threshold,
      summary:
        typeof display.summary === "string" &&
        display.summary.trim()
          ? display.summary
          : "",
      covered,
      outside,
    };
  } catch (error) {
    return null;
  }
}

// Locate one parsed row in the day's join output: an attached slice first
// (source line, then the `(pin, text)` fallback), then a covered row, then
// an outside row. Returns `{kind, ...}` or null when the row is a plain
// unnoted note with no join data. Never throws.
function gapSectionLocateNote(row, segments, decoded) {
  try {
    if (!row || row.kind !== "note") {
      return null;
    }
    const colon = gapSectionColonPin(
      typeof row.hhmm === "string" ? row.hhmm : row.minutes,
    );
    const rowText =
      typeof row.text === "string" ? row.text.trim() : "";
    const list = Array.isArray(segments) ? segments : [];
    const notesOf = (segment) =>
      segment && Array.isArray(segment.notes)
        ? segment.notes
        : [];
    if (Number.isInteger(row.line)) {
      for (const segment of list) {
        if (!segment || segment.kind !== "gap") {
          continue;
        }
        for (const note of notesOf(segment)) {
          if (
            note &&
            note.line === row.line &&
            typeof note.start === "string" &&
            typeof note.end === "string"
          ) {
            return { kind: "attached", segment, note };
          }
        }
      }
    }
    if (colon && rowText) {
      for (const segment of list) {
        if (!segment || segment.kind !== "gap") {
          continue;
        }
        for (const note of notesOf(segment)) {
          if (
            note &&
            note.at === colon &&
            typeof note.text === "string" &&
            note.text.trim() === rowText
          ) {
            return { kind: "attached", segment, note };
          }
        }
      }
    }
    if (decoded && typeof decoded === "object") {
      const covered = Array.isArray(decoded.covered)
        ? decoded.covered
        : [];
      const outside = Array.isArray(decoded.outside)
        ? decoded.outside
        : [];
      if (Number.isInteger(row.line)) {
        for (const entry of covered) {
          if (entry && entry.line === row.line) {
            return { kind: "covered", entry };
          }
        }
        for (const entry of outside) {
          if (entry && entry.line === row.line) {
            return { kind: "outside", entry };
          }
        }
      }
      if (colon && rowText) {
        for (const entry of covered) {
          if (
            entry &&
            entry.at === colon &&
            entry.text === rowText
          ) {
            return { kind: "covered", entry };
          }
        }
        for (const entry of outside) {
          if (
            entry &&
            entry.at === colon &&
            entry.text === rowText
          ) {
            return { kind: "outside", entry };
          }
        }
      }
    }
    return null;
  } catch (error) {
    return null;
  }
}

// An outside reason into its quiet label. Never throws.
function gapSectionOutsideLabel(reason) {
  try {
    const raw = String(reason == null ? "" : reason).trim();
    if (raw === "before_span") {
      return "before the first session";
    }
    if (raw === "after_span") {
      return "after the last session";
    }
    if (raw === "future") {
      return "in the future";
    }
    if (raw === "no_span") {
      return "no span that day";
    }
    if (raw) {
      return raw.replace(/_/g, " ");
    }
    return "no span that day";
  } catch (error) {
    return "no span that day";
  }
}

// One parsed row into paint: `tone` selects the row class, `pill` the
// extent chip, `label` the muted chip, and `pin` the quiet colon pin.
// Tones: `noted`, `covered`, `outside`, `muted` (diagnostics), `plain`
// (structural only: ring plus pin, no join data). Never throws.
function gapSectionRowPaint(row, located) {
  try {
    if (!row || typeof row !== "object") {
      return { tone: "none", pill: null, label: null, pin: null };
    }
    if (row.kind !== "note") {
      let label = "needs **HHMM** text";
      const reason =
        typeof row.malformedReason === "string"
          ? row.malformedReason
          : "";
      if (row.duplicatePin === true) {
        label = "duplicate pin \u2014 first owns the slice";
      } else if (row.tooLong === true) {
        label = "over 200 characters";
      } else if (reason === "indented") {
        label = "indented \u2014 column 0 only";
      }
      return { tone: "muted", pill: null, label, pin: null };
    }
    const pin = gapSectionColonPin(
      typeof row.hhmm === "string" ? row.hhmm : row.minutes,
    );
    // Untouched diagnostics on a note row (a too-long or duplicate pin
    // bob reported): muted even with no join data, never silent.
    if (row.duplicatePin === true) {
      return {
        tone: "muted",
        pill: null,
        label: "duplicate pin \u2014 first owns the slice",
        pin,
      };
    }
    if (row.tooLong === true) {
      return {
        tone: "muted",
        pill: null,
        label: "over 200 characters",
        pin,
      };
    }
    if (!located || typeof located !== "object") {
      return { tone: "plain", pill: null, label: null, pin };
    }
    if (located.kind === "attached" && located.note) {
      const note = located.note;
      const pill =
        note.start + "\u2013" + note.end + " \u00b7 " +
        gapSectionFormatMinutes(note.minutes);
      return { tone: "noted", pill, label: null, pin };
    }
    if (located.kind === "covered" && located.entry) {
      const name =
        typeof located.entry.sessionName === "string"
          ? located.entry.sessionName.trim()
          : "";
      return {
        tone: "covered",
        pill: null,
        label: name ? "covered by " + name : "covered",
        pin,
      };
    }
    if (located.kind === "outside" && located.entry) {
      return {
        tone: "outside",
        pill: null,
        label: gapSectionOutsideLabel(located.entry.reason),
        pin,
      };
    }
    return { tone: "plain", pill: null, label: null, pin };
  } catch (error) {
    return { tone: "none", pill: null, label: null, pin: null };
  }
}

// Unnoted gaps at or above the threshold into clickable ghost rows:
// `＋ 14:15–14:50 · 35m`. The pin is the gap start, the same identity
// `bob gaps note -a` takes. Never throws.
function gapSectionGhosts(segments, thresholdMinutes) {
  try {
    const threshold = Number(thresholdMinutes);
    if (!Number.isFinite(threshold) || threshold <= 0) {
      return [];
    }
    const list = Array.isArray(segments) ? segments : [];
    const ghosts = [];
    for (const segment of list) {
      try {
        if (!segment || segment.kind !== "gap") {
          continue;
        }
        const notes = Array.isArray(segment.notes)
          ? segment.notes
          : [];
        if (notes.length > 0) {
          continue;
        }
        const minutes = Number(segment.minutes);
        if (!Number.isFinite(minutes) || minutes < threshold) {
          continue;
        }
        const start =
          typeof segment.start === "string" ? segment.start : "";
        const end =
          typeof segment.end === "string" ? segment.end : "";
        const pin = gapSectionCompactPin(start);
        if (!start || !end || !pin) {
          continue;
        }
        ghosts.push({
          pin,
          start,
          end,
          minutes,
          label:
            "\uff0b " + start + "\u2013" + end + " \u00b7 " +
            gapSectionFormatMinutes(minutes),
        });
      } catch (error) {
        continue;
      }
    }
    return ghosts;
  } catch (error) {
    return [];
  }
}

// Listener-free extent pill: an empty `span.bob-gap-pill` with an
// accessible label and a `data-bob-gap-pill` attribute for CSS `::after`
// words, so copying a row never picks up the paint. `doc` provides
// `createElement` so tests can pass a fake document. Never throws: bad
// input yields null.
function buildGapSectionPillElement(doc, options) {
  try {
    if (!doc || typeof doc.createElement !== "function") {
      return null;
    }
    const opts =
      options && typeof options === "object" ? options : {};
    const tone = typeof opts.tone === "string" ? opts.tone : "";
    if (
      tone !== "noted" &&
      tone !== "covered" &&
      tone !== "outside" &&
      tone !== "muted"
    ) {
      return null;
    }
    const text =
      typeof opts.text === "string" ? opts.text.trim() : "";
    if (!text) {
      return null;
    }
    const span = doc.createElement("span");
    span.setAttribute(
      "class",
      "bob-gap-pill bob-gap-pill--" + tone,
    );
    span.setAttribute("role", "img");
    span.setAttribute("aria-label", text.replace(/:{2,}/g, ":"));
    span.setAttribute("data-tooltip-position", "top");
    span.setAttribute("data-bob-gap-pill", text.replace(/:{2,}/g, ":"));
    try {
      span.textContent = "";
    } catch (error) {
      // An empty host still renders.
    }
    return span;
  } catch (error) {
    return null;
  }
}

// Listener-free heading chip carrying bob's `display.summary` verbatim
// (`◦ 4 of 8 noted · 4h 55m of 7h 05m`). Never throws.
function buildGapSectionHeadingChipElement(doc, summary) {
  try {
    if (!doc || typeof doc.createElement !== "function") {
      return null;
    }
    if (typeof summary !== "string" || summary.trim() === "") {
      return null;
    }
    const clean = String(summary).replace(/:{2,}/g, ":");
    const span = doc.createElement("span");
    span.setAttribute("class", "bob-gap-heading-chip");
    span.setAttribute("role", "img");
    span.setAttribute("aria-label", clean);
    span.setAttribute("data-tooltip-position", "top");
    span.setAttribute("data-bob-gap-heading-summary", clean);
    try {
      span.textContent = "";
    } catch (error) {
      // An empty host still renders.
    }
    return span;
  } catch (error) {
    return null;
  }
}

// Quiet colon pin for the Live Preview replace widget: the source keeps
// `- **0845**`, the line shows `11:15`. The widget text is the pin, so a
// copy carries the same minute in colon form. Never throws.
function buildGapSectionPinElement(doc, colonText) {
  try {
    if (!doc || typeof doc.createElement !== "function") {
      return null;
    }
    if (!/^\d{2}:\d{2}$/.test(String(colonText || ""))) {
      return null;
    }
    const span = doc.createElement("span");
    span.setAttribute("class", "bob-gap-pin");
    span.setAttribute("aria-label", "Gap note pin " + colonText);
    try {
      span.textContent = String(colonText);
    } catch (error) {
      return null;
    }
    return span;
  } catch (error) {
    return null;
  }
}

// Ghost row widget content: a quiet clickable row. `onOpen` receives
// `{pin}` and opens the Gap Note card; binding lives here so Live
// Preview and Reading share one shape. Never throws: a missing `onOpen`
// still renders an inert row.
function buildGapSectionGhostElement(doc, ghost, onOpen) {
  try {
    if (!doc || typeof doc.createElement !== "function") {
      return null;
    }
    if (!ghost || typeof ghost !== "object") {
      return null;
    }
    const label =
      typeof ghost.label === "string" && ghost.label.trim()
        ? ghost.label
        : "";
    const pin =
      typeof ghost.pin === "string" && ghost.pin.trim()
        ? ghost.pin.trim()
        : "";
    if (!label || !pin) {
      return null;
    }
    const row = doc.createElement("div");
    row.setAttribute("class", "bob-gap-ghost");
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute(
      "aria-label",
      "Note gap " + String(ghost.start || "") + " to " +
        String(ghost.end || ""),
    );
    row.setAttribute("data-bob-gap-ghost-pin", pin);
    try {
      row.textContent = label;
    } catch (error) {
      return null;
    }
    const fire = () => {
      try {
        if (typeof onOpen === "function") {
          onOpen({ pin });
        }
      } catch (error) {
        // Card opens are best-effort.
      }
    };
    try {
      if (typeof row.addEventListener === "function") {
        row.addEventListener("click", (event) => {
          try {
            if (event && typeof event.preventDefault === "function") {
              event.preventDefault();
            }
            if (event && typeof event.stopPropagation === "function") {
              event.stopPropagation();
            }
          } catch (error) {
            // Event hygiene is best-effort.
          }
          fire();
        });
        row.addEventListener("keydown", (event) => {
          try {
            const key =
              event && typeof event.key === "string"
                ? event.key
                : "";
            if (key === "Enter" || key === " ") {
              if (typeof event.preventDefault === "function") {
                event.preventDefault();
              }
              fire();
            }
          } catch (error) {
            // Key handling is best-effort.
          }
        });
      }
    } catch (error) {
      // An inert row still renders.
    }
    return row;
  } catch (error) {
    return null;
  }
}
