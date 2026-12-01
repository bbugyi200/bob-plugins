// Moving-label fail-closed guard (policy phase of
// plan:202612/obsidian_moving_relations.md). Kept here so
// 426-picker-relation-stage.js stays under the 1000-line cap. Until the
// moving-close delegation (phase commit, 429b) is installed, a configured
// `dependents: move` cancel/complete on an open source must never fall
// through to the plain JS close writer.
const RELATION_MOVE_UPDATE_MESSAGE = "Update Bob Navigation Hotkeys to move dependents";

function relationMovingCloseAllClosed(stage) {
  try {
    const linkedFrom = typeof stage.isLinkedFromSession === "function"
      ? stage.isLinkedFromSession()
      : false;
    const labelTargets = Array.isArray(stage.relationLabelTargets)
      ? stage.relationLabelTargets
      : [];
    const stageSources = typeof stage.relationStageSourceRefs === "function"
      ? stage.relationStageSourceRefs()
      : [];
    const closingSources = linkedFrom ? labelTargets : stageSources;
    if (!Array.isArray(closingSources) || closingSources.length === 0) return false;
    const statuses = [];
    for (const source of closingSources) {
      let rawLine = source && typeof source.rawLine === "string" ? source.rawLine : null;
      if (rawLine == null && typeof stage.relationCancelContentForRef === "function") {
        try {
          const content = stage.relationCancelContentForRef(source);
          const lines = String(content || "").split(/\r?\n/);
          let lineIndex = Number(source && source.line);
          if ((!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= lines.length) &&
            source && (source.blockId || source.existingBlockId) &&
            typeof findTaskLineByTrailingBlockId === "function") {
            const found = findTaskLineByTrailingBlockId(
              lines,
              source.blockId || source.existingBlockId,
            );
            if (found !== null) lineIndex = found;
          }
          if (Number.isInteger(lineIndex) && lineIndex >= 0 && lineIndex < lines.length) {
            rawLine = String(lines[lineIndex] || "");
          }
        } catch (_movingContentError) {
          rawLine = null;
        }
      }
      if (typeof rawLine !== "string" || rawLine === "") {
        statuses.push(null);
        continue;
      }
      let status = "";
      try {
        if (typeof relationCancelSourceStatus === "function") {
          status = relationCancelSourceStatus(rawLine);
        } else if (typeof getObsidianTaskCheckboxStatus === "function") {
          status = getObsidianTaskCheckboxStatus(rawLine);
        }
      } catch (_movingStatusError) {
        status = "";
      }
      statuses.push(status);
    }
    return statuses.length > 0 && statuses.every((status) =>
      status !== "" && status !== null &&
      typeof OPEN_OBSIDIAN_TASK_STATUSES !== "undefined" &&
      typeof OPEN_OBSIDIAN_TASK_STATUSES.has === "function" &&
      !OPEN_OBSIDIAN_TASK_STATUSES.has(status));
  } catch (_movingClosedError) {
    return false;
  }
}
