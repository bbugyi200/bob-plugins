function taskMovedDisplayName(lineText, fallbackId) {
  const name = String(lineText || "")
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[[^\]\r\n]\][ \t]*/u, "")
    .replace(/(?:^|\s)#task(?=\s|$)/gu, " ")
    .replace(/[ \t]+\[[A-Za-z][A-Za-z0-9_-]*::[^\]\r\n]*\]/gu, "")
    .replace(/[ \t]+\^[A-Za-z0-9_-]+[ \t]*$/u, "")
    .trim();
  return name || `^${String(fallbackId || "task")}`;
}

class TaskStatusCyclerMovedNoticeMixin {
  async showMovedDependentsReopenNotice(resolvedTarget, context) {
    try {
      if (!resolvedTarget || !resolvedTarget.file || !Number.isInteger(resolvedTarget.line)) return;
      const sourceText = String(resolvedTarget.sourceText || "");
      const lines = sourceText.split(/\r?\n/);
      const parentLine = String(lines[resolvedTarget.line] || "");
      const parentIndent = (parentLine.match(/^[ \t]*/) || [""])[0].replace(/\t/g, "    ").length;
      let childIndent = null;
      const counts = new Map();
      for (let index = resolvedTarget.line + 1; index < lines.length; index += 1) {
        const line = String(lines[index] || "");
        if (!line.trim()) continue;
        const rawIndent = (line.match(/^[ \t]*/) || [""])[0];
        const indent = rawIndent.replace(/\t/g, "    ").length;
        if (indent <= parentIndent) break;
        if (!/^(?:[-*+]|\d+[.)])[ \t]+/.test(line.slice(rawIndent.length))) continue;
        if (childIndent === null) childIndent = indent;
        if (indent !== childIndent) continue;
        const parts = taskMovedLineNoticeParts(line);
        if (!parts) continue;
        const target = parts.target;
        const key = `${target.pathPart || ""}#^${target.blockId}`;
        const entry = counts.get(key) || { target, dependents: 0 };
        entry.dependents += parts.dependents;
        counts.set(key, entry);
      }
      if (counts.size === 0) return;
      const originPath = String(resolvedTarget.file.path || "");
      const baseContext = {
        ...(context && typeof context === "object" ? context : {}),
        activePath: String((context && context.activePath) || originPath),
        originPath,
      };
      const clauses = [];
      for (const entry of counts.values()) {
        let targetName = `^${entry.target.blockId}`;
        try {
          const target = await this.resolveTranscludedBlockTarget(entry.target, baseContext, {
            taskStatusPredicate: () => true,
          });
          if (target && target.lineText) {
            targetName = taskMovedDisplayName(target.lineText, entry.target.blockId);
          }
        } catch (error) {
          // Keep the block id as a useful fallback when the target is unreadable.
        }
        clauses.push(`· its ${entry.dependents} moved dependents keep waiting on “${targetName}”`);
      }
      new Notice(`Task reopened ${clauses.join(" ")}`);
    } catch (error) {
      // A failed notice never blocks the reopen that already landed.
    }
  }
}
