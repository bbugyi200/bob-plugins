// Gap Note post-gesture prompts: the `bob gaps offer` client-protocol fetch,
// per-session dismissal memory with the re-offer rule, and the gates shared
// by the Ctrl+Enter close prompt (task-status-cycler, through the gapNotes
// API) and the start-snippet prompt (expandFromEditor). Bob decides offers
// and validates pins; this namespace only fetches, gates, and opens the card.

function gapNoteOfferDecodeReport(stdout, stderr) {
  let body = null;
  try {
    body = JSON.parse(String(stdout == null ? "" : stdout));
  } catch (_error) {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      code: "bad-json",
      message: "bob gaps offer returned output that is not JSON.",
      detail: gapNoteFirstLine(stderr),
    };
  }
  if (body.schema_version !== 1) {
    return {
      ok: false,
      code: "schema-mismatch",
      message: `bob gaps offer returned schema ${String(body.schema_version)}; this plugin reads schema 1.`,
      detail: gapNoteFirstLine(stderr),
    };
  }
  if (body.ok !== true) {
    const error = body.error && typeof body.error === "object" ? body.error : {};
    const code = typeof error.code === "string" && error.code ? error.code : "refused";
    const message = typeof error.message === "string" && error.message
      ? error.message
      : "bob gaps offer refused the line — nothing offered.";
    return { ok: false, code, message, detail: gapNoteFirstLine(stderr) };
  }
  const threshold = Number(body.threshold_minutes);
  if (body.offer == null) {
    return {
      ok: true,
      offer: null,
      thresholdMinutes: Number.isFinite(threshold) && threshold > 0 ? threshold : 15,
    };
  }
  const offer = gapNoteNormalizeOffer(body.offer);
  if (!offer) {
    return {
      ok: false,
      code: "bad-shape",
      message: "bob gaps offer returned an unexpected offer shape.",
      detail: gapNoteFirstLine(stderr),
    };
  }
  return {
    ok: true,
    offer,
    thresholdMinutes: Number.isFinite(threshold) && threshold > 0 ? threshold : 15,
  };
}

class BobLedgerToolsGapNotePromptsMixin {
  gapNoteDismissalsStore() {
    if (!this.gapNoteDismissals || !(this.gapNoteDismissals instanceof Map)) {
      this.gapNoteDismissals = new Map();
    }
    return this.gapNoteDismissals;
  }

  gapNoteOfferSuppressed(offer, thresholdMinutes) {
    try {
      if (!offer || typeof offer.key !== "string" || !offer.key) return false;
      const store = this.gapNoteDismissalsStore();
      if (!store.has(offer.key)) return false;
      const at = Number(store.get(offer.key));
      if (!Number.isFinite(at)) return false;
      const floor = Number(thresholdMinutes);
      const step = Number.isFinite(floor) && floor > 0 ? floor : 15;
      return Number(offer.minutes) < at + step;
    } catch (_error) {
      return false;
    }
  }

  gapNoteOfferRemember(offer) {
    try {
      if (!offer || typeof offer.key !== "string" || !offer.key) return;
      const minutes = Number(offer.minutes);
      if (!Number.isFinite(minutes)) return;
      this.gapNoteDismissalsStore().set(offer.key, minutes);
    } catch (_error) {}
  }

  async gapNoteOfferForLine(line) {
    try {
      const oneBased = Number(line);
      if (!Number.isInteger(oneBased) || oneBased < 1) {
        return { ok: false, reason: "invalid-line" };
      }
      if (typeof this.logHistoryIsDesktop === "function" && !this.logHistoryIsDesktop()) {
        return { ok: false, reason: "unavailable" };
      }
      const supported = await this.gapNotesSupported();
      if (!supported) return { ok: false, reason: "unsupported" };
      const fetched = await this.gapNotesSpawnFetch(
        ["gaps", "offer", "-l", String(oneBased), "-f", "json"],
        gapNoteOfferDecodeReport,
        "bob gaps offer",
      );
      if (!fetched || fetched.ok !== true) {
        if (fetched && gapNoteIsUnsupportedResult(fetched)) {
          return { ok: false, reason: "unsupported" };
        }
        return {
          ok: false,
          reason: "fetch-failed",
          code: fetched && fetched.code,
          message: fetched && fetched.message,
        };
      }
      if (!fetched.offer) {
        return { ok: true, offer: null, thresholdMinutes: fetched.thresholdMinutes };
      }
      if (this.gapNoteOfferSuppressed(fetched.offer, fetched.thresholdMinutes)) {
        return { ok: true, offer: null, thresholdMinutes: fetched.thresholdMinutes, reason: "dismissed" };
      }
      return { ok: true, offer: fetched.offer, thresholdMinutes: fetched.thresholdMinutes };
    } catch (_error) {
      return { ok: false, reason: "fetch-failed" };
    }
  }

  gapNotePathIsToday(path) {
    try {
      if (typeof path !== "string" || !path) return false;
      const options = typeof getDailyNotesOptions === "function" ? getDailyNotesOptions(this.app) : {};
      const dailyPath = typeof todayDailyPath === "function"
        ? todayDailyPath(new Date(), options || {})
        : null;
      return typeof dailyPath === "string" && dailyPath.length > 0 && path === dailyPath;
    } catch (_error) {
      return false;
    }
  }

  async gapNoteMaybePromptForLine(line, opts = {}) {
    try {
      const options = opts && typeof opts === "object" ? opts : {};
      if (typeof this.logHistoryIsDesktop === "function" && !this.logHistoryIsDesktop()) {
        return { prompted: false, reason: "unavailable" };
      }
      const path = typeof options.path === "string" && options.path ? options.path : null;
      if (!path || !this.gapNotePathIsToday(path)) {
        return { prompted: false, reason: "not-today" };
      }
      const oneBased = Number(line);
      if (!Number.isInteger(oneBased) || oneBased < 1) {
        return { prompted: false, reason: "invalid-line" };
      }
      const view = options.view && typeof options.view === "object" ? options.view : null;
      if (view && typeof view.save === "function") {
        try {
          await view.save();
        } catch (_error) {}
      }
      const fetched = await this.gapNoteOfferForLine(oneBased);
      if (!fetched || !fetched.offer) {
        return { prompted: false, reason: (fetched && fetched.reason) || "no-offer" };
      }
      const editor = options.editor || null;
      let restore = null;
      if (
        options.restoreCaret === true &&
        editor &&
        typeof editor.getCursor === "function" &&
        typeof editor.setCursor === "function"
      ) {
        try {
          const cursor = editor.getCursor();
          if (cursor && Number.isInteger(cursor.line)) {
            restore = { line: cursor.line, ch: cursor.ch };
          }
        } catch (_error) {
          restore = null;
        }
      }
      const opened = await this.gapNotesOpen({ offer: fetched.offer }, restore ? {
        onDone: (result) => {
          if (!result || result.skipped !== true || !restore) return;
          try {
            editor.setCursor(restore);
          } catch (_error) {}
        },
      } : undefined);
      if (!opened || opened.ok !== true) {
        return { prompted: false, reason: (opened && opened.reason) || "open-failed" };
      }
      return { prompted: true };
    } catch (_error) {
      return { prompted: false, reason: "failed" };
    }
  }

  // Start-snippet prompt: wraps expandFromEditor so a range-writing expansion
  // (a Pomodoro start) offers the Gap Note card once the expansion lands. The
  // wrapper stays synchronous like expandFromEditor; the save, offer fetch,
  // and card open run best-effort in the background, and skipping the card
  // returns the caret exactly where the snippet left it.
  expandEditorSnippetWithGapNotePrompt(editor, cmView = null, options = {}, view = null) {
    let startsGap = false;
    try {
      const pending = typeof this.findEditorExpansion === "function"
        ? this.findEditorExpansion(editor)
        : null;
      startsGap = Boolean(pending && typeof pending.range === "string" && pending.range.length > 0);
    } catch (_error) {
      startsGap = false;
    }
    const expanded = this.expandFromEditor(editor, cmView, options);
    if (expanded && startsGap) {
      let line = null;
      try {
        const cursor = editor && typeof editor.getCursor === "function" ? editor.getCursor() : null;
        if (cursor && Number.isInteger(cursor.line)) line = cursor.line + 1;
      } catch (_error) {
        line = null;
      }
      if (line !== null) {
        try {
          void this.gapNoteMaybePromptForLine(line, {
            path: options && options.path,
            view,
            editor,
            restoreCaret: true,
          }).catch(() => {});
        } catch (_error) {}
      }
    }
    return expanded;
  }
}
