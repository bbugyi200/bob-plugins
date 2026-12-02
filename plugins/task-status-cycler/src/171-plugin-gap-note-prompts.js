// Gap Note prompt after a Ctrl+Enter Pomodoro close: once the close has
// landed and the successor UI has settled, save the note, ask bob for the
// open tail the close left behind (`bob gaps offer -l LINE`), and open the
// note card when an undismissed offer comes back. Best effort throughout:
// a missing view, an older Bob Ledger Tools without the offer API, a stale
// disk read, or a relocated line all stay silent and never block the close.

function gapNoteCloseLedgerApi(app) {
  try {
    const plugins = app && app.plugins;
    const holder = plugins && plugins.plugins && plugins.plugins["bob-ledger-tools"]
      ? plugins.plugins["bob-ledger-tools"]
      : plugins && typeof plugins.getPlugin === "function"
        ? plugins.getPlugin("bob-ledger-tools")
        : null;
    const api = holder && holder.api ? holder.api : null;
    const gapNotes = api && api.gapNotes ? api.gapNotes : null;
    if (!gapNotes || Number(gapNotes.version) < 2) return null;
    if (typeof gapNotes.offerForLine !== "function") return null;
    if (typeof gapNotes.open !== "function") return null;
    return gapNotes;
  } catch (_error) {
    return null;
  }
}

class TaskStatusCyclerGapNotePromptsMixin {
  async maybePromptGapNoteAfterPomodoroClose(context = {}) {
    try {
      const active = context && typeof context === "object" ? context : {};
      const editor = active.editor || null;
      const sourcePath = typeof active.sourcePath === "string" ? active.sourcePath : "";
      const closingEntry = active.closingEntry || null;
      if (!editor || !sourcePath || !closingEntry) return { prompted: false };
      let dailyPath = null;
      try {
        dailyPath = todayDailyPath(this.app);
      } catch (_error) {
        dailyPath = null;
      }
      if (!dailyPath || sourcePath !== dailyPath) {
        return { prompted: false, reason: "not-today" };
      }
      const gapNotes = gapNoteCloseLedgerApi(this.app);
      if (!gapNotes) return { prompted: false, reason: "unavailable" };
      let view = active.markdownView || null;
      if (!view) {
        try {
          const workspace = this.app && this.app.workspace;
          const candidate = workspace && typeof workspace.getActiveViewOfType === "function"
            ? workspace.getActiveViewOfType(MarkdownView)
            : null;
          if (candidate && candidate.file && candidate.file.path === sourcePath) {
            view = candidate;
          }
        } catch (_error) {
          view = null;
        }
      }
      if (view && typeof view.save === "function") {
        try {
          await view.save();
        } catch (_error) {}
      }
      let lines = [];
      try {
        lines = this.getEditorLineTexts(editor) || [];
      } catch (_error) {
        lines = [];
      }
      let relocated = null;
      try {
        relocated = this.relocateSuccessorClosingEntry(lines, {
          lineText: closingEntry.lineText,
          name: closingEntry.name,
        });
      } catch (_error) {
        relocated = null;
      }
      if (!Number.isInteger(relocated)) {
        return { prompted: false, reason: "line-unknown" };
      }
      let fetched = null;
      try {
        fetched = await gapNotes.offerForLine(relocated + 1);
      } catch (_error) {
        fetched = null;
      }
      if (!fetched || !fetched.offer) {
        return { prompted: false, reason: (fetched && fetched.reason) || "no-offer" };
      }
      let opened = null;
      try {
        opened = await gapNotes.open({ offer: fetched.offer });
      } catch (_error) {
        opened = null;
      }
      if (!opened || opened.ok !== true) {
        return { prompted: false, reason: (opened && opened.reason) || "open-failed" };
      }
      return { prompted: true };
    } catch (_error) {
      return { prompted: false, reason: "failed" };
    }
  }
}
