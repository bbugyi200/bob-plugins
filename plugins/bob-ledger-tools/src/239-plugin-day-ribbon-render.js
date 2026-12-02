// Shared day-ribbon painter: one `day_span` per the Gap Time visual
// language. The Period weave and the Dash day panel reuse this renderer.
// Accepted intervals and displays arrive computed; only time-to-pixel
// projection and supplied segment styling happen here. Never derives gaps,
// totals, rankings, or coverage. Never throws into Obsidian.
function dayRibbonTrackDomain(ribbon, liveMinute, axisOverride) {
  try {
    if (axisOverride && typeof axisOverride === "object") {
      const start = periodStripWhenAxisMinute(axisOverride.start);
      const end = periodStripWhenAxisMinute(axisOverride.end);
      if (start !== null && end !== null && end > start) return { start, end, startText: "", endText: "" };
    }
    const daySpan = ribbon && ribbon.daySpan ? ribbon.daySpan : null;
    const span = daySpan && daySpan.span ? daySpan.span : null;
    if (!span || !span.start || !span.end) return null;
    const start = dayRibbonMinutes(span.start);
    let end = dayRibbonMinutes(span.end);
    if (start === null || end === null) return null;
    if (ribbon.isToday) {
      const now = dayRibbonMinutes(typeof liveMinute === "string" && liveMinute ? liveMinute : ribbon.liveMinute);
      if (now !== null && now > end) end = now;
      const live = ribbon.live && typeof ribbon.live === "object" ? ribbon.live : null;
      if (live && (live.kind === "running" || live.kind === "open_gap")) {
        const since = dayRibbonMinutes(live.since);
        if (since !== null && since < start) return { start: since, end, startText: live.since, endText: span.end };
      }
    }
    if (!(end > start)) return null;
    return { start, end, startText: span.start, endText: span.end };
  } catch (error) {
    return null;
  }
}

function dayRibbonHueFor(segment, view, handlers) {
  try {
    if (segment && (segment.clock === "off-clock" || segment.clock === "off_clock" || segment.clock === "off")) {
      return typeof segment.hue === "string" && segment.hue ? segment.hue : "gray";
    }
    if (view === "themes" || view === "types") {
      const type = segment && typeof segment.type === "string" ? segment.type : "";
      if (type && handlers && typeof handlers.themeHueFor === "function") {
        try {
          const resolved = handlers.themeHueFor(type, type);
          const hue = resolved && typeof resolved.hue === "string" ? resolved.hue : "";
          if (hue) return hue;
        } catch (error) {
          // Fall through to the supplied hue.
        }
      }
      if (type && typeof statsThemeRef === "function") {
        try {
          const ref = statsThemeRef(null, type, null);
          if (ref && typeof ref.hue === "string" && ref.hue && ref.gray !== true) return ref.hue;
        } catch (error) {
          // Fall through to the supplied hue.
        }
      }
    }
    if (segment && typeof segment.hue === "string" && segment.hue) return segment.hue;
    return "gray";
  } catch (error) {
    return "gray";
  }
}

function dayRibbonOffClock(segment) {
  try {
    const clock = segment && typeof segment.clock === "string" ? segment.clock : "";
    return clock === "off-clock" || clock === "off_clock" || clock === "off";
  } catch (error) {
    return false;
  }
}

function dayRibbonLabelMinutes(text) {
  try {
    const match = /^(\d+)h (\d+)m$/.exec(typeof text === "string" ? text : "");
    if (match) return Number(match[1]) * 60 + Number(match[2]);
    const short = /^(\d+)m$/.exec(typeof text === "string" ? text : "");
    if (short) return Number(short[1]);
    return 0;
  } catch (error) {
    return 0;
  }
}

// Painted label text for a labelled gap: bob's duration display derived
// from supplied minutes (presentation only). Hidden at paint time when the
// segment cannot fit ~44 px at a 540 px reference width.
function dayRibbonGapLabel(segment, domainMinutes) {
  try {
    if (!segment || segment.labelled !== true) return "";
    const minutes = typeof segment.minutes === "number" ? segment.minutes : 0;
    if (!(minutes >= 30)) return "";
    if (domainMinutes > 0) {
      const px = (minutes / domainMinutes) * 540;
      if (px < 44) return "";
    }
    if (minutes >= 60) return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m";
    return minutes + "m";
  } catch (error) {
    return "";
  }
}

// Hollow ring at each attached note's slice midpoint. Hidden when the
// slice is narrower than the ring plus 2 px at the 540 px reference
// width; the tooltip still carries the note. Compact week rows use the
// 3.5 px ring.
function dayRibbonNoteRingPx(compact) {
  return compact === true ? 3.5 : 5;
}

function dayRibbonNoteSliceMinutes(note, gapStart, gapEnd) {
  try {
    if (note && typeof note.minutes === "number" && Number.isFinite(note.minutes) && note.minutes > 0) {
      return note.minutes;
    }
    const start = dayRibbonMinutes(note && note.start);
    const end = dayRibbonMinutes(note && note.end);
    const lo = start === null ? gapStart : Math.max(start, gapStart);
    const hi = end === null ? gapEnd : Math.min(end, gapEnd);
    return hi > lo ? hi - lo : 0;
  } catch (error) {
    return 0;
  }
}

function dayRibbonNoteRingVisible(note, domainMinutes, compact, gapStart, gapEnd) {
  try {
    if (!(domainMinutes > 0)) return false;
    const slice = dayRibbonNoteSliceMinutes(note, gapStart, gapEnd);
    if (!(slice > 0)) return false;
    return (slice / domainMinutes) * 540 >= dayRibbonNoteRingPx(compact) + 2;
  } catch (error) {
    return false;
  }
}

function dayRibbonAppendNoteRings(doc, part, notes, rangeStart, rangeEnd, domainMinutes, compact) {
  try {
    if (!part) return;
    const list = Array.isArray(notes) ? notes : [];
    if (!list.length) return;
    const gapStart = rangeStart;
    const gapEnd = rangeEnd;
    if (!(gapEnd > gapStart)) return;
    for (const note of list) {
      if (!dayRibbonNoteRingVisible(note, domainMinutes, compact, gapStart, gapEnd)) continue;
      const noteStart = dayRibbonMinutes(note && note.start);
      const noteEnd = dayRibbonMinutes(note && note.end);
      const lo = noteStart === null ? gapStart : Math.max(noteStart, gapStart);
      const hi = noteEnd === null ? gapEnd : Math.min(noteEnd, gapEnd);
      const mid = lo + (hi > lo ? (hi - lo) / 2 : 0);
      const leftPct = ((mid - gapStart) / (gapEnd - gapStart)) * 100;
      const ring = statsEl(doc, "span", {
        class: "bob-day-strip-ribbon-note" + (compact ? " bob-day-strip-ribbon-note-compact" : ""),
        "aria-hidden": "true",
      });
      if (ring && ring.style) ring.style.left = String(leftPct) + "%";
      dayStripAppend(part, ring);
    }
  } catch (error) {
    // Rings are decoration; a failure never drops the gap.
  }
}

function dayRibbonOpenNote(target, ribbon, handlers) {
  try {
    const date = ribbon && ribbon.daySpan && typeof ribbon.daySpan.date === "string"
      ? ribbon.daySpan.date
      : "";
    const pin = typeof dayRibbonPinFor === "function" ? dayRibbonPinFor(target) : "";
    if (!date || !pin) return;
    if (handlers && typeof handlers.openGapNote === "function") handlers.openGapNote({ date, pin });
  } catch (error) {
    // Opening the card is best-effort.
  }
}

function dayRibbonFlashCopied(doc, anchor, text) {
  try {
    if (!doc || typeof doc.createElement !== "function") return;
    const node = doc.createElement("span");
    if (!node) return;
    if (typeof node.setAttribute === "function") node.setAttribute("class", "bob-day-strip-ribbon-flash");
    if ("textContent" in node) node.textContent = text || "Copied ✓";
    const parent = anchor && anchor.parentNode ? anchor.parentNode : null;
    if (parent && typeof parent.appendChild === "function") {
      parent.appendChild(node);
      const remove = () => {
        try {
          if (node.parentNode === parent && typeof parent.removeChild === "function") parent.removeChild(node);
          else if (typeof node.remove === "function") node.remove();
        } catch (error) {
          // Flash cleanup is best-effort.
        }
      };
      try {
        if (typeof window !== "undefined" && typeof window.setTimeout === "function") window.setTimeout(remove, 1600);
        else if (typeof setTimeout === "function") setTimeout(remove, 1600);
      } catch (error) {
        // A stuck flash is cosmetic.
      }
    }
  } catch (error) {
    // Flash is best-effort.
  }
}

function dayRibbonCopyText(handlers, text) {
  try {
    if (!text) return Promise.resolve({ ok: false, reason: "empty" });
    if (handlers && typeof handlers.copyText === "function") {
      try {
        const result = handlers.copyText(text);
        if (result && typeof result.then === "function") return result;
        return Promise.resolve(result);
      } catch (error) {
        // Fall through to the API below.
      }
    }
    const api = handlers && handlers.copyApi ? handlers.copyApi : null;
    if (api && typeof api.copy === "function") {
      try {
        const result = api.copy(text);
        if (result && typeof result.then === "function") return result;
        return Promise.resolve(result);
      } catch (error) {
        // Fall through to the clipboard below.
      }
    }
    try {
      const nav = typeof navigator !== "undefined" ? navigator : null;
      const clipboard = nav && nav.clipboard && typeof nav.clipboard.writeText === "function" ? nav.clipboard : null;
      if (clipboard) return clipboard.writeText(text).then(() => ({ ok: true }), () => ({ ok: false, reason: "unavailable" }));
    } catch (error) {
      // Fall through to failure.
    }
    return Promise.resolve({ ok: false, reason: "unavailable" });
  } catch (error) {
    return Promise.resolve({ ok: false, reason: "copy failed" });
  }
}

function dayRibbonSelectedIndex(record, count) {
  try {
    const raw = record && Number.isInteger(record.ribbonSelected) ? record.ribbonSelected : -1;
    if (raw >= 0 && raw < count) return raw;
    return -1;
  } catch (error) {
    return -1;
  }
}

// The ribbon node: one tab stop, `role="img"`, bob's `display.summary`
// as its accessible label. Left/Right walk segments with a moving
// tooltip; Enter performs the supported action. Never one tab stop per
// bead. Selection is perceivable without color (outline + visible
// tooltip text). Never throws.
function dayRibbonRenderNode(doc, ribbon, view, handlers, record, liveMinute, options) {
  const settings = options && typeof options === "object" ? options : {};
  const compact = settings.compact === true;
  const interactive = settings.interactive !== false;
  const node = statsEl(doc, "div", { class: "bob-day-strip-ribbon" + (compact ? " bob-day-strip-ribbon-compact" : "") });
  if (!node) return null;
  try {
    const summary = ribbon && typeof ribbon.summary === "string" && ribbon.summary ? ribbon.summary : "Day span";
    if (node.setAttribute) {
      if (interactive) {
        node.setAttribute("role", "img");
        node.setAttribute("tabindex", "0");
        node.setAttribute("aria-label", summary);
      } else {
        node.setAttribute("aria-hidden", "true");
      }
      node.setAttribute("data-day-strip-ribbon", "true");
    }
    const legend = compact ? null : statsEl(doc, "div", { class: "bob-day-strip-ribbon-legend", "aria-hidden": "true" });
    const coverage = ribbon && ribbon.quality === "partial"
      ? statsEl(doc, "span", { class: "bob-day-strip-ribbon-coverage bob-day-strip-ribbon-warning", title: "Doubtful day" }, "◆")
      : null;
    const left = statsEl(doc, "span", { class: "bob-day-strip-ribbon-legend-left" }, ribbon.legendLeft || "");
    dayStripAppend(legend, left);
    const rightText = ribbon.legendRight || "";
    const right = statsEl(doc, "span", { class: "bob-day-strip-ribbon-legend-right" }, rightText);
    if (coverage && right && typeof right.appendChild === "function") {
      // Partial quality replaces the coverage label with the warning mark.
      try {
        right.textContent = "";
      } catch (error) {
        // Text reset is best-effort.
      }
      dayStripAppend(right, coverage);
      const rest = (ribbon.legendRight || "").replace(/^[^·]*·\s*/, "");
      if (rest) dayStripAppend(right, statsEl(doc, "span", {}, " " + rest));
    }
    dayStripAppend(legend, right);
    dayStripAppend(node, legend);
    const track = statsEl(doc, "div", { class: "bob-day-strip-ribbon-track" + (compact ? " bob-day-strip-ribbon-track-compact" : ""), "aria-hidden": "true" });
    const domain = dayRibbonTrackDomain(ribbon, liveMinute, settings.axis);
    if (!domain) {
      dayStripAppend(node, track);
      return node;
    }
    const domainMinutes = domain.end - domain.start;
    const hourTicks = [];
    if (!compact) {
      try {
        const firstHour = Math.ceil(domain.start / 60) * 60;
        for (let tick = firstHour; tick < domain.end; tick += 60) hourTicks.push(tick);
      } catch (error) {
        // Ticks are cosmetic.
      }
    }
    for (const tick of hourTicks) {
      const tickNode = statsEl(doc, "span", { class: "bob-day-strip-ribbon-tick", "aria-hidden": "true" });
      if (tickNode && tickNode.style) {
        tickNode.style.left = String(((tick - domain.start) / domainMinutes) * 100) + "%";
      }
      dayStripAppend(track, tickNode);
    }
    const segments = Array.isArray(ribbon.segments) ? ribbon.segments : [];
    const selected = dayRibbonSelectedIndex(record, segments.length + (ribbon.live ? 1 : 0));
    const tooltip = statsEl(doc, "div", { class: "bob-day-strip-ribbon-tip", "aria-hidden": "true" });
    const showTip = (text) => {
      try {
        if (tooltip && "textContent" in tooltip) tooltip.textContent = text || "";
      } catch (error) {
        // Tooltip text is best-effort.
      }
    };
    const activateIndex = (index, viaKeyboard, event) => {
      try {
        if (record) record.ribbonSelected = index;
        const total = segments.length + (ribbon.live && ribbon.live.kind === "open_gap" ? 1 : 0);
        const safe = index >= 0 && index < total ? index : -1;
        const kids = track && track.children ? Array.from(track.children) : [];
        for (const kid of kids) {
          try {
            if (kid && typeof kid.setAttribute === "function") {
              const kidIndex = Number(kid.getAttribute("data-ribbon-index"));
              if (Number.isInteger(kidIndex) && kidIndex === safe) kid.setAttribute("data-selected", "true");
              else kid.removeAttribute("data-selected");
            }
          } catch (error) {
            // Selection paint is best-effort.
          }
        }
        if (safe < 0) {
          showTip("");
          return;
        }
        if (safe < segments.length) {
          const segment = segments[safe];
          showTip(segment.tooltip || "");
          if (!viaKeyboard) dayRibbonActivateSegment(segment, ribbon, handlers, node, showTip, event);
          return;
        }
        showTip(ribbon.live && ribbon.live.tooltip ? ribbon.live.tooltip : "");
        if (!viaKeyboard) dayRibbonActivateOpenGap(ribbon, handlers, node, showTip, event);
      } catch (error) {
        // Activation is best-effort.
      }
    };
    segments.forEach((segment, index) => {
      const startMin = dayRibbonMinutes(segment.start);
      let endMin = dayRibbonMinutes(segment.end);
      if (startMin === null || endMin === null) return;
      if (segment.kind === "session" && segment.running === true && ribbon.isToday) {
        const now = dayRibbonMinutes(typeof liveMinute === "string" && liveMinute ? liveMinute : ribbon.liveMinute);
        if (now !== null && now > startMin) endMin = Math.min(Math.max(now, startMin), domain.end);
      }
      const clampedStart = Math.max(startMin, domain.start);
      const clampedEnd = Math.min(endMin, domain.end);
      if (!(clampedEnd > clampedStart)) return;
      const isGap = segment.kind === "gap";
      const offClock = dayRibbonOffClock(segment);
      const hue = dayRibbonHueFor(segment, view, handlers);
      // Bead hues reuse the established `bob-day-strip-hue-*` lane
      // classes, never a hash or a vault scan; unknown slots fall back
      // to the faint default.
      const hueClass = !isGap && typeof hue === "string" && /^[a-z]+$/.test(hue)
        ? "bob-day-strip-hue-" + hue
        : "";
      const classes = ["bob-day-strip-ribbon-segment",
        isGap ? "bob-day-strip-ribbon-gap" : "bob-day-strip-ribbon-session",
        hueClass,
        offClock ? "bob-day-strip-ribbon-off-clock" : "",
        segment.running === true ? "bob-day-strip-ribbon-running" : "",
        segment.labelled === true && isGap ? "bob-day-strip-ribbon-labelled" : "",
      ].filter(Boolean).join(" ");
      const part = statsEl(doc, "span", { class: classes, title: segment.tooltip || null });
      if (part && part.setAttribute) {
        part.setAttribute("data-ribbon-index", String(index));
        part.setAttribute("data-ribbon-kind", segment.kind);
        if (hueClass) part.setAttribute("data-hue", hue);
        if (offClock) part.setAttribute("data-off-clock", "true");
        if (segment.running === true) part.setAttribute("data-running", "true");
        if (index === selected) part.setAttribute("data-selected", "true");
      }
      if (part && part.style) {
        part.style.left = String(((clampedStart - domain.start) / domainMinutes) * 100) + "%";
        part.style.width = String(((clampedEnd - clampedStart) / domainMinutes) * 100) + "%";
      }
      if (!isGap) {
        const label = segment.labelled === true && isGap ? "" : "";
        void label;
      } else if (!compact) {
        const labelText = dayRibbonGapLabel(segment, domainMinutes);
        if (labelText) dayStripAppend(part, statsEl(doc, "span", { class: "bob-day-strip-ribbon-label" }, labelText));
      }
      if (isGap) {
        dayRibbonAppendNoteRings(doc, part, segment.notes, clampedStart, clampedEnd, domainMinutes, compact);
      }
      if (interactive && part && typeof part.addEventListener === "function") {
        part.addEventListener("mouseenter", () => showTip(segment.tooltip || ""));
        part.addEventListener("mouseleave", () => {
          const current = dayRibbonSelectedIndex(record, segments.length + (ribbon.live ? 1 : 0));
          if (current < 0) showTip("");
          else if (current < segments.length) showTip(segments[current].tooltip || "");
          else showTip(ribbon.live && ribbon.live.tooltip ? ribbon.live.tooltip : "");
        });
        part.addEventListener("click", (event) => {
          try {
            if (event && event.stopPropagation) event.stopPropagation();
          } catch (error) {
            // Stop is best-effort.
          }
          activateIndex(index, false, event);
        });
      }
      dayStripAppend(track, part);
    });
    if (ribbon.live && (ribbon.live.kind === "open_gap" || ribbon.live.kind === "open") && ribbon.isToday) {
      const sinceMin = dayRibbonMinutes(ribbon.live.since);
      const nowMin = dayRibbonMinutes(typeof liveMinute === "string" && liveMinute ? liveMinute : ribbon.liveMinute);
      if (sinceMin !== null && nowMin !== null && nowMin > sinceMin) {
        const thread = statsEl(doc, "span", {
          class: "bob-day-strip-ribbon-open",
          title: ribbon.live.tooltip || null,
        });
        if (thread && thread.setAttribute) {
          thread.setAttribute("data-ribbon-index", String(segments.length));
          thread.setAttribute("data-ribbon-kind", "open-gap");
          if (segments.length === selected) thread.setAttribute("data-selected", "true");
        }
        if (thread && thread.style) {
          thread.style.left = String((Math.max(sinceMin, domain.start) - domain.start) / domainMinutes * 100) + "%";
          thread.style.width = String((Math.min(nowMin, domain.end) - Math.max(sinceMin, domain.start)) / domainMinutes * 100) + "%";
        }
        dayRibbonAppendNoteRings(
          doc,
          thread,
          ribbon.live && ribbon.live.notes,
          Math.max(sinceMin, domain.start),
          Math.min(nowMin, domain.end),
          domainMinutes,
          compact,
        );
        if (interactive && thread && typeof thread.addEventListener === "function") {
          thread.addEventListener("mouseenter", () => showTip(ribbon.live.tooltip || ""));
          thread.addEventListener("mouseleave", () => showTip(""));
          thread.addEventListener("click", (event) => {
            try {
              if (event && event.stopPropagation) event.stopPropagation();
            } catch (error) {
              // Stop is best-effort.
            }
            activateIndex(segments.length, false, event);
          });
        }
        dayStripAppend(track, thread);
        const tickNode = statsEl(doc, "span", { class: "bob-day-strip-ribbon-now", "aria-hidden": "true" });
        if (tickNode && tickNode.style) {
          tickNode.style.left = String((Math.min(nowMin, domain.end) - domain.start) / domainMinutes * 100) + "%";
        }
        dayStripAppend(track, tickNode);
      }
    }
    if (interactive && track && typeof track.addEventListener === "function") {
      // Blank track opens Stats pinned to D with gaps focused. Segment
      // events stop propagation so they never also open Stats.
      track.addEventListener("click", () => {
        try {
          if (handlers && typeof handlers.openStats === "function") {
            handlers.openStats({ metric: "gaps", panel: undefined, clock: "worked" });
          }
        } catch (error) {
          // Blank-track navigation is best-effort.
        }
      });
    }
    dayStripAppend(node, track);
    if (interactive) dayStripAppend(node, tooltip);
    const warnings = ribbon.daySpan && Array.isArray(ribbon.daySpan.warnings) ? ribbon.daySpan.warnings : [];
    if (!compact && ribbon.quality === "partial" && warnings.length) {
      const first = warnings[0] || {};
      const message = typeof first.message === "string" && first.message ? first.message : "Doubtful day";
      const line = typeof first.line === "number" && Number.isFinite(first.line) ? first.line : null;
      if (line !== null && handlers && typeof handlers.openLedgerLine === "function") {
        const warnNode = dayStripLink(doc, "bob-day-strip-ribbon-warning", message, message);
        if (warnNode) {
          dayStripActivate(warnNode, () => handlers.openLedgerLine(line));
          dayStripAppend(warnNode, statsEl(doc, "span", {}, "◆ " + message));
          dayStripAppend(node, warnNode);
        }
      } else {
        dayStripAppend(node, statsEl(doc, "span", { class: "bob-day-strip-ribbon-warning", title: message }, "◆ " + message));
      }
    }
    if (interactive && node && typeof node.addEventListener === "function") {
      node.addEventListener("keydown", (event) => {
        try {
          if (!event || (event.key !== "ArrowLeft" && event.key !== "ArrowRight" &&
            event.key !== "Home" && event.key !== "End" &&
            event.key !== "Enter" && event.key !== " " &&
            event.key !== "n" && event.key !== "N")) return;
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          const total = segments.length + (ribbon.live && ribbon.live.kind === "open_gap" ? 1 : 0);
          if (total <= 0) return;
          let current = dayRibbonSelectedIndex(record, total);
          if (event.key === "ArrowRight") current = current < 0 ? 0 : Math.min(total - 1, current + 1);
          else if (event.key === "ArrowLeft") current = current < 0 ? total - 1 : Math.max(0, current - 1);
          else if (event.key === "Home") current = 0;
          else if (event.key === "End") current = total - 1;
          else if (event.key === "n" || event.key === "N") {
            if (current < 0) current = 0;
            if (record) record.ribbonSelected = current;
            activateIndex(current, true);
            if (current < segments.length) {
              if (segments[current] && segments[current].kind === "gap") {
                dayRibbonOpenNote(segments[current], ribbon, handlers);
              }
            } else {
              dayRibbonOpenNote(ribbon.live, ribbon, handlers);
            }
            return;
          } else {
            if (current < 0) current = 0;
            activateIndex(current, false, event);
            return;
          }
          if (record) record.ribbonSelected = current;
          activateIndex(current, true);
        } catch (error) {
          // Keyboard navigation is best-effort.
        }
      });
      node.addEventListener("focus", () => {
        try {
          const total = segments.length + (ribbon.live && ribbon.live.kind === "open_gap" ? 1 : 0);
          const current = dayRibbonSelectedIndex(record, total);
          if (current >= 0 && current < segments.length) showTip(segments[current].tooltip || "");
          else if (current >= segments.length && ribbon.live) showTip(ribbon.live.tooltip || "");
        } catch (error) {
          // Focus restore is best-effort.
        }
      });
    }
    return node;
  } catch (error) {
    return node;
  }
}

function dayRibbonActivateSegment(segment, ribbon, handlers, anchor, showTip, event) {
  try {
    if (!segment) return;
    if (segment.kind === "gap") {
      const fill = typeof segment.fill === "string" ? segment.fill : "";
      const alt = Boolean(event && event.altKey);
      const canCopy = Boolean(ribbon && ribbon.isToday && fill);
      if (alt || !canCopy) {
        dayRibbonOpenNote(segment, ribbon, handlers);
        return;
      }
      dayRibbonCopyText(handlers, fill).then((result) => {
        try {
          if (result && result.ok === true) {
            dayRibbonFlashCopied(anchor && anchor.ownerDocument ? anchor.ownerDocument : null, anchor, "Copied ✓");
            if (showTip) showTip(segment.tooltip + " · copied");
          } else if (showTip) {
            showTip(segment.tooltip + " · copy unavailable");
          }
        } catch (error) {
          // Flash is best-effort.
        }
      });
      return;
    }
    if (segment.kind === "session" && typeof segment.line === "number" && handlers &&
      typeof handlers.openLedgerLine === "function") {
      handlers.openLedgerLine(segment.line);
    }
  } catch (error) {
    // Activation is best-effort.
  }
}

// Shared handler builders for the Day strip registry: ledger-line
// navigation (with the 1-based to 0-based conversion at the navigation
// boundary), the copy stack (bob-chips API with clipboard fallback), and
// theme-hue resolution. Extracted so the registry fragment stays within
// its 1000-line budget. Never throws.
function dayStripRibbonLedgerHandlers(plugin, record) {
  return {
    openLedgerLine: (line) => {
      try {
        const target = Number(line);
        if (!Number.isFinite(target) || target < 1) return;
        const workspace = plugin && plugin.app && plugin.app.workspace;
        const path = record && record.path;
        if (!path || !workspace || typeof workspace.openLinkText !== "function") return;
        // Bob reports 1-based ledger lines; the editor is 0-based.
        const openResult = workspace.openLinkText(path, path, false);
        const jump = () => {
          try {
            const leaf = workspace.activeLeaf ||
              (typeof workspace.getMostRecentLeaf === "function" && workspace.getMostRecentLeaf());
            const editor = leaf && leaf.view && leaf.view.editor;
            const zeroBased = Math.max(0, Math.floor(target) - 1);
            if (editor && typeof editor.setCursor === "function") {
              editor.setCursor({ line: zeroBased, ch: 0 });
              if (typeof editor.scrollIntoView === "function") {
                editor.scrollIntoView({ from: { line: zeroBased, ch: 0 }, to: { line: zeroBased, ch: 0 } }, true);
              }
            }
          } catch (error) {
            // Opening the daily note is still useful if the editor cannot jump.
          }
        };
        if (openResult && typeof openResult.then === "function") openResult.then(jump, () => {});
        else if (typeof window !== "undefined" && typeof window.setTimeout === "function") window.setTimeout(jump, 0);
        else jump();
      } catch (error) {
        // Ledger navigation is best-effort.
      }
    },
    copyApi: (() => {
      try {
        const api = plugin && plugin.api;
        if (api && api.copyChips && typeof api.copyChips.copy === "function") return api.copyChips;
        return null;
      } catch (error) {
        return null;
      }
    })(),
    copyText: (text) => {
      try {
        const api = plugin && plugin.api;
        const copier = api && api.copyChips && typeof api.copyChips.copy === "function" ? api.copyChips : null;
        if (copier) {
          try {
            const result = copier.copy(text);
            if (result && typeof result.then === "function") return result;
            return Promise.resolve(result);
          } catch (error) {
            // Fall through to the clipboard below.
          }
        }
        const nav = typeof navigator !== "undefined" ? navigator : null;
        const clipboard = nav && nav.clipboard && typeof nav.clipboard.writeText === "function" ? nav.clipboard : null;
        if (clipboard) {
          return clipboard.writeText(text).then(() => ({ ok: true }), () => ({ ok: false, reason: "unavailable" }));
        }
        return Promise.resolve({ ok: false, reason: "unavailable" });
      } catch (error) {
        return Promise.resolve({ ok: false, reason: "copy failed" });
      }
    },
    themeHueFor: (key, name) => {
      try {
        if (plugin && typeof plugin.pomodoroThemeHueFor === "function") return plugin.pomodoroThemeHueFor(key, name);
      } catch (error) {
        // Hue resolution is best-effort.
      }
      return null;
    },
    openGapNote: (args) => {
      try {
        if (plugin && typeof plugin.gapNotesOpen === "function") plugin.gapNotesOpen(args);
      } catch (error) {
        // Opening the card is best-effort.
      }
    },
  };
}

function dayRibbonActivateOpenGap(ribbon, handlers, anchor, showTip, event) {
  try {
    const live = ribbon && ribbon.live ? ribbon.live : null;
    const fill = live && typeof live.fill === "string" ? live.fill : "";
    const alt = Boolean(event && event.altKey);
    const canCopy = Boolean(ribbon && ribbon.isToday && fill);
    if (alt || !canCopy) {
      dayRibbonOpenNote(live, ribbon, handlers);
      return;
    }
    dayRibbonCopyText(handlers, fill).then((result) => {
      try {
        if (result && result.ok === true) {
          dayRibbonFlashCopied(anchor && anchor.ownerDocument ? anchor.ownerDocument : null, anchor, "Copied ✓");
          if (showTip) showTip((live.tooltip || "Open gap") + " · copied");
        } else if (showTip) {
          showTip((live.tooltip || "Open gap") + " · copy unavailable");
        }
      } catch (error) {
        // Flash is best-effort.
      }
    });
  } catch (error) {
    // Activation is best-effort.
  }
}
