function gcalEventsCarryScanForLine(plugin, view, lines, isToday, nowMinutes, path, update) {
  try {
    const oldDoc = update && update.startState && update.startState.doc;
    const doc = update && update.state && update.state.doc;
    const changes = update && update.changes;
    if (!oldDoc || !doc || oldDoc === doc || oldDoc.lines !== doc.lines || !changes || typeof changes.iterChangedRanges !== "function") return null;
    const oldStore = typeof dailyContextStore === "function" ? dailyContextStore(oldDoc) : null;
    const previous = oldStore && oldStore.gcalScan;
    if (
      !previous || previous.doc !== oldDoc || previous.path !== path ||
      previous.isToday !== isToday || previous.nowMinutes !== nowMinutes ||
      !previous.scanned || !previous.scanned.section || !Array.isArray(previous.scanned.rows)
    ) return null;

    let range = null;
    let rangeCount = 0;
    changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      rangeCount += 1;
      range = { fromA, toA, fromB, toB };
    });
    if (rangeCount !== 1 || !range) return null;
    const oldStart = oldDoc.lineAt(range.fromA);
    const oldEnd = oldDoc.lineAt(Math.max(range.fromA, range.toA - 1));
    const newStart = doc.lineAt(range.fromB);
    const newEnd = doc.lineAt(Math.max(range.fromB, range.toB - 1));
    if (
      !oldStart || !oldEnd || !newStart || !newEnd ||
      oldStart.number !== oldEnd.number || newStart.number !== newEnd.number ||
      oldStart.number !== newStart.number
    ) return null;
    const lineIndex = newStart.number - 1;
    const section = previous.scanned.section;
    const newText = String(newStart.text || "");
    if (lineIndex < section.start || lineIndex >= section.end) {
      // Calendar rows and the sync stamp are scoped to the Events section.
      // A one-line edit elsewhere cannot change that scan unless it creates a
      // heading that may move or replace the section boundary.
      if (gcalEventsIsAtxHeading(newText)) return null;
      const docState = typeof dailyContextDocState === "function" ? dailyContextDocState(doc) : null;
      if (!docState) return null;
      const entry = { doc, path, isToday, nowMinutes, scanned: previous.scanned, starts: docState.starts, lines };
      if (typeof dailyContextScanStore === "function") dailyContextScanStore(doc, entry);
      plugin.calendarEventScanCache = entry;
      return entry;
    }
    const previousRow = previous.scanned.rows.find((row) => row && row.line === lineIndex);
    // The full parser proved that this old row is an event. New event rows
    // and structural edits use the full scanner.
    if (!previousRow) return null;
    if (
      gcalEventsIsAtxHeading(newText) ||
      /^ {0,3}(?:`{3,}|~{3,})/.test(newText) ||
      gcalEventsRecognizeStampLine(newText)
    ) return null;

    const oneLine = gcalEventsScanMarkdown(["## Events", newText], { isToday, nowMinutes });
    if (oneLine.stamp) return null;
    const replacementRows = oneLine.rows.map((row) => ({ ...row, line: lineIndex }));
    if (typeof gcalEventsEnrichScannedClocks === "function") {
      gcalEventsEnrichScannedClocks({ rows: replacementRows }, lines, {
        path,
        metadataCache: plugin.app && plugin.app.metadataCache,
        vault: plugin.app && plugin.app.vault,
      });
    }
    const scanned = {
      ...previous.scanned,
      rows: previous.scanned.rows
        .filter((row) => !row || row.line !== lineIndex)
        .concat(replacementRows)
        .sort((left, right) => left.line - right.line),
    };
    const docState = typeof dailyContextDocState === "function" ? dailyContextDocState(doc) : null;
    if (!docState) return null;
    const entry = { doc, path, isToday, nowMinutes, scanned, starts: docState.starts, lines };
    if (typeof dailyContextScanStore === "function") dailyContextScanStore(doc, entry);
    plugin.calendarEventScanCache = entry;
    return entry;
  } catch (error) {
    return null;
  }
}

function gcalEventsScanForView(plugin, view, lines, isToday, nowMinutes, path, update) {
  const sourcePath = typeof path === "string" ? path : "";
  const doc = view && view.state && view.state.doc ? view.state.doc : null;
  try {
    const cached = typeof dailyContextScanCached === "function"
      ? dailyContextScanCached(doc, lines, sourcePath, isToday, nowMinutes, plugin.calendarEventScanCache)
      : plugin.calendarEventScanCache;
    if (cached) {
      plugin.calendarEventScanCache = cached;
      return cached;
    }
  } catch (error) {
    // A cache miss rescans below.
  }
  const carried = gcalEventsCarryScanForLine(plugin, view, lines, isToday, nowMinutes, sourcePath, update);
  if (carried) return carried;
  const docState = doc && typeof dailyContextDocState === "function" ? dailyContextDocState(doc) : null;
  const scanLines = docState && typeof docState.fullLines === "function" ? docState.fullLines() : lines;
  const scanned = gcalEventsScanMarkdown(scanLines, { isToday, nowMinutes });
  gcalEventsEnrichScannedClocks(scanned, scanLines, {
    path: sourcePath,
    metadataCache: plugin.app && plugin.app.metadataCache,
    vault: plugin.app && plugin.app.vault,
  });
  let starts = docState && docState.starts;
  if (!starts) {
    starts = [];
    let offset = 0;
    for (const line of lines) { starts.push(offset); offset += line.length + 1; }
  }
  const entry = { doc, path: sourcePath, isToday, nowMinutes, scanned, starts, lines };
  if (typeof dailyContextScanStore === "function") dailyContextScanStore(entry.doc, entry);
  plugin.calendarEventScanCache = entry;
  return entry;
}
