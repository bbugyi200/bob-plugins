// Test-facing exports for the shared bob spawn environment (mail-observer).
try {
  if (typeof module !== "undefined" && module.exports && typeof module.exports === "function") {
    Object.assign(module.exports.helpers, {
      isBareDateCommandValue,
      bobSpawnWithoutBareDateCommand,
    });
  }
} catch (error) {
  // Test exports are best-effort.
}
