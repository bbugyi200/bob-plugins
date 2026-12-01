// Task anatomy forest helpers, exported beside the task-req surface.
try {
  if (module.exports && module.exports.helpers) {
    Object.assign(module.exports.helpers, {
      taskAnatomyForest,
      taskAnatomyForestForDoc,
    });
  }
} catch (error) {
  // Test exports are best-effort.
}
