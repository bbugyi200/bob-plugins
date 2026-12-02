// Test-facing exports for the shared bob spawn environment (mail-observer).
try {
  if (typeof module !== "undefined" && module.exports && typeof module.exports === "function") {
    Object.assign(module.exports.helpers, {
      isBareDateCommandValue,
      bobSpawnWithoutBareDateCommand,
      dailyContextDocState,
      dailyContextStore,
      dailyContextLineAtRows,
      dailyContextVisibleRows,
      dailyContextWantedIndexes,
      dailyContextCursorLineNumber,
      dailyContextEmit,
      dailyContextNeedsFullRender,
      updateDailyContextDecorations,
      dailyContextScanCached,
      dailyContextScanStore,
      editorDocumentFacts,
      editorVisibleLineSpans,
      editorVisibleLineFacts,
      editorSyntaxTree,
      editorPositionExcludedBySyntax,
      editorLineSpansForNumbers,
      editorSelectionDirtyLineNumbers,
      editorChangedLineNumbers,
      editorMapLineSpans,
      editorDecorationRange,
      mapAndReplaceEditorDecorations,
      editorFactsTestCountersReset,
      editorFactsTestCountersSnapshot,
    });
  }
} catch (error) {
  // Test exports are best-effort.
}
