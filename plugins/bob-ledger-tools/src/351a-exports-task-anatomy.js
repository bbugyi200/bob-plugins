// Task anatomy forest helpers, exported beside the task-req surface.
try {
  if (module.exports && module.exports.helpers) {
    Object.assign(module.exports.helpers, {
      taskAnatomyForest,
      taskAnatomyForestForDoc,
      TASK_ANATOMY_MARK_ROLES,
      TASK_ANATOMY_MARK_ATTRS,
      TASK_ANATOMY_LOG_EMOJI,
      taskAnatomyLogEmojiRange,
      taskAnatomyDirectLogCounts,
      BobLedgerToolsTaskAnatomyMarksMixin,
    });
  }
} catch (error) {
  // Test exports are best-effort.
}
