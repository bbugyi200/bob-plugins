// Ctrl+Shift+O note-key planner (bob-cli-q4.12 follow-up). Pure: no Obsidian,
// no clock, no `this`. Headlines and managed lines use the task note home;
// req, drawer, and note lines open a child; everything outside a task block
// keeps getChildBulletOpenLinePrefix bytes on the next line.

function openLineSubtreeBlockEnd(doc, lineIndex) {
  const end = openLineSubtreeEnd(doc, lineIndex);
  if (!doc.spans.length) return 0;
  const span = doc.spans[Math.min(Math.max(end, 0), doc.spans.length - 1)];
  return span ? span.end : 0;
}

function openLineChildNotePlan(doc, originLine) {
  const parentIndent = taskReqLeadingWhitespace(doc.texts[originLine] || "");
  const indent = taskBlockNestedIndentation(
    doc,
    originLine,
    openLineSubtreeBlockEnd(doc, originLine),
    parentIndent,
  );
  const line = openLineBulletLine(indent);
  return openLineInsertPlan({
    originLine,
    insertBeforeLine: openLineSubtreeEnd(doc, originLine) + 1,
    lines: [line],
    cursorCh: line.length,
    scaffoldKind: "note",
  });
}

function openLineDrawerChildNotePlan(contents, originLine, classified) {
  const drawers = taskBlockDrawers(contents, classified.task);
  const drawer = drawers.find((entry) => entry.lineIndex === originLine);
  if (!drawer) return openLineChildNotePlan(classified.doc, originLine);
  const insertion = taskBlockDrawerInsertion(contents, drawer);
  const line = openLineBulletLine(insertion.indentation);
  return openLineInsertPlan({
    originLine,
    insertBeforeLine: openLineLineIndexAtOffset(classified.doc, insertion.offset),
    lines: [line],
    cursorCh: line.length,
    scaffoldKind: "note",
  });
}

function openLineChildBulletNextPlan(doc, originLine) {
  const prefix = getChildBulletOpenLinePrefix(doc.texts[originLine] || "");
  return openLineInsertPlan({
    originLine,
    insertBeforeLine: originLine + 1,
    lines: [prefix],
    cursorCh: prefix.length,
    scaffoldKind: "legacy",
  });
}

function planOpenNoteKey(contents, lineIndex) {
  const text = String(contents == null ? "" : contents);
  const classified = openLineClassify(text, lineIndex);
  const originLine = lineIndex;
  switch (classified.kind) {
    case "root-task":
    case "nested-task":
    case "grouped-task":
    case "prj":
    case "managed":
      return openLineNoteSlotPlan(text, originLine, classified.task);
    case "req":
    case "note":
      return openLineChildNotePlan(classified.doc, originLine);
    case "drawer":
      return openLineDrawerChildNotePlan(text, originLine, classified);
    case "plain":
    case "item":
    default:
      return openLineChildBulletNextPlan(classified.doc, originLine);
  }
}

function planOpenTaskNote(contents, lineIndex) {
  return planOpenNoteKey(contents, lineIndex);
}
