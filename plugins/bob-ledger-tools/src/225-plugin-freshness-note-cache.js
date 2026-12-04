// Per-note freshness input snapshots and cache keys. A cheap O(task-count)
// signature pass identifies which notes still match their last adapted
// rows and full evaluations. Validity is never the Tasks array identity,
// a task object identity, or a block id alone.

function freshnessSnapshotUnrepresentable() {
  return { unrepresentable: true };
}

function freshnessSnapshotAtom(value) {
  if (value === undefined) {
    return ["u"];
  }
  if (value === null) {
    return ["n"];
  }
  const kind = typeof value;
  if (kind === "string") {
    return ["s", value];
  }
  if (kind === "boolean") {
    return ["b", value];
  }
  if (kind === "number") {
    return Number.isFinite(value) ? ["num", value] : ["num", String(value)];
  }
  if (kind === "bigint") {
    return freshnessSnapshotUnrepresentable();
  }
  if (kind === "function" || kind === "symbol") {
    return freshnessSnapshotUnrepresentable();
  }
  if (value instanceof Date) {
    const time = value.getTime();
    if (Number.isNaN(time)) {
      return ["date", "invalid"];
    }
    try {
      return ["date", formatLocalDate(value)];
    } catch (error) {
      return freshnessSnapshotUnrepresentable();
    }
  }
  if (Array.isArray(value)) {
    const items = [];
    for (const entry of value) {
      const atom = freshnessSnapshotAtom(entry);
      if (atom && atom.unrepresentable) {
        return atom;
      }
      items.push(atom);
    }
    return ["a", items];
  }
  return freshnessSnapshotUnrepresentable();
}

// A Tasks `TasksDate` wrapper: what Tasks 8.x returns from `task.due`,
// `task.start`, `task.scheduled`, and `task.created`. It exposes only a
// `moment` getter, which is `null` when the task has no such date.
function freshnessSnapshotIsTasksDate(value) {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    !Array.isArray(value) &&
    typeof value.isSameOrBefore !== "function" &&
    "moment" in value
  );
}

// An invalid moment, which Tasks keeps for a malformed date such as
// `📅 2026-02-30`. The row adapter reads it as no date at all.
function freshnessSnapshotIsInvalidMoment(value) {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (
    typeof value.isSameOrBefore !== "function" ||
    typeof value.isValid !== "function"
  ) {
    return false;
  }
  try {
    return value.isValid() === false;
  } catch (error) {
    return false;
  }
}

function freshnessSnapshotDateField(value, depth = 0) {
  if (value === undefined) {
    return ["u"];
  }
  if (value === null) {
    return ["n"];
  }
  if (typeof value === "string" || typeof value === "number") {
    return freshnessSnapshotAtom(value);
  }
  if (freshnessSnapshotIsTasksDate(value)) {
    // `planCoerceDate` reads a wrapper as its moment, so the wrapper's
    // snapshot is its moment's snapshot. An undated wrapper is a null
    // field: the row adapter skips both alike.
    if (depth > 2) {
      return freshnessSnapshotUnrepresentable();
    }
    let moment = null;
    try {
      moment = value.moment;
    } catch (error) {
      return freshnessSnapshotUnrepresentable();
    }
    if (moment === undefined || moment === null) {
      return ["n"];
    }
    return freshnessSnapshotDateField(moment, depth + 1);
  }
  try {
    const coerced = planCoerceDate(value);
    if (coerced) {
      return ["date", formatLocalDate(coerced)];
    }
  } catch (error) {
    return freshnessSnapshotUnrepresentable();
  }
  if (freshnessSnapshotIsInvalidMoment(value)) {
    return ["date", "invalid"];
  }
  return freshnessSnapshotUnrepresentable();
}

// Tasks keeps `task.recurrence` as a `Recurrence` object. The row adapter
// reads only its truthiness; the rule text keeps the signature exact.
function freshnessSnapshotRecurrence(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value instanceof Date
  ) {
    return freshnessSnapshotAtom(value);
  }
  let text = null;
  try {
    text = typeof value.toText === "function" ? value.toText() : null;
  } catch (error) {
    text = null;
  }
  return ["recurrence", typeof text === "string" ? text : null];
}

function freshnessSnapshotStatus(task) {
  const status =
    task && task.status && typeof task.status === "object" ? task.status : null;
  if (!status) {
    return ["status", null, null, null];
  }
  const typeAtom = freshnessSnapshotAtom(status.type);
  const nameAtom = freshnessSnapshotAtom(status.name);
  const symbolAtom = freshnessSnapshotAtom(status.symbol);
  if (
    (typeAtom && typeAtom.unrepresentable) ||
    (nameAtom && nameAtom.unrepresentable) ||
    (symbolAtom && symbolAtom.unrepresentable)
  ) {
    return freshnessSnapshotUnrepresentable();
  }
  return ["status", typeAtom, nameAtom, symbolAtom];
}

function freshnessTaskIdentityKey(task) {
  try {
    const path = planTaskPath(task) || "";
    const blockId = planTaskBlockId(task);
    if (blockId) {
      return path + "#" + blockId;
    }
    if (Number.isInteger(task && task.lineNumber)) {
      return path + ":" + (task.lineNumber + 1);
    }
    return path ? path + ":?" : null;
  } catch (error) {
    return null;
  }
}

function freshnessTaskIdentityFact(task, list) {
  let blocked = false;
  try {
    blocked = planTaskIsBlocked(task, list);
  } catch (error) {
    return freshnessSnapshotUnrepresentable();
  }
  let done = false;
  try {
    done = planTaskIsDone(task);
  } catch (error) {
    return freshnessSnapshotUnrepresentable();
  }
  const status =
    task && task.status && typeof task.status === "object" ? task.status : null;
  return {
    key: freshnessTaskIdentityKey(task),
    path: planTaskPath(task) || "",
    blockId: planTaskBlockId(task),
    done,
    statusType: status && typeof status.type === "string" ? status.type : null,
    blocked: Boolean(blocked),
  };
}

function freshnessDependencyTokens(task, rawLine) {
  const tokens = [];
  const pushToken = (value) => {
    if (typeof value !== "string") {
      return false;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return true;
    }
    tokens.push(trimmed);
    return true;
  };
  try {
    const dependsOn = task && task.dependsOn;
    if (Array.isArray(dependsOn)) {
      for (const item of dependsOn) {
        if (typeof item === "string") {
          if (!pushToken(item)) {
            return freshnessSnapshotUnrepresentable();
          }
          continue;
        }
        if (item && typeof item === "object") {
          if (typeof item.id === "string") {
            if (!pushToken(item.id)) {
              return freshnessSnapshotUnrepresentable();
            }
            continue;
          }
          if (typeof item.blockId === "string") {
            if (!pushToken(item.blockId)) {
              return freshnessSnapshotUnrepresentable();
            }
            continue;
          }
          return freshnessSnapshotUnrepresentable();
        }
        if (item === undefined || item === null) {
          continue;
        }
        return freshnessSnapshotUnrepresentable();
      }
    } else if (typeof dependsOn === "string") {
      if (!pushToken(dependsOn)) {
        return freshnessSnapshotUnrepresentable();
      }
    } else if (dependsOn !== undefined && dependsOn !== null) {
      return freshnessSnapshotUnrepresentable();
    }
    const blockedBy = task && task.blockedBy;
    if (Array.isArray(blockedBy)) {
      for (const item of blockedBy) {
        if (typeof item === "string") {
          pushToken(item);
        } else if (item && typeof item === "object" && typeof item.id === "string") {
          pushToken(item.id);
        } else if (item !== undefined && item !== null) {
          return freshnessSnapshotUnrepresentable();
        }
      }
    } else if (typeof blockedBy === "string") {
      pushToken(blockedBy);
    } else if (blockedBy !== undefined && blockedBy !== null) {
      return freshnessSnapshotUnrepresentable();
    }
    const text = typeof rawLine === "string" ? rawLine : "";
    const field = /\[dependsOn::\s*([^\]]*)\]/i.exec(text);
    if (field) {
      for (const part of field[1].split(/[\s,]+/)) {
        pushToken(part);
      }
    }
    const wiki = text.matchAll(/#\^([A-Za-z0-9-]+)/g);
    for (const match of wiki) {
      pushToken(match[1]);
    }
    return { tokens };
  } catch (error) {
    return freshnessSnapshotUnrepresentable();
  }
}

function freshnessTaskInputSnapshot(task, index, context, list) {
  if (!task || typeof task !== "object") {
    return {
      value: ["missing", Number.isInteger(index) ? index : null],
      identity: null,
      tokens: [],
    };
  }
  const rawLine =
    typeof task.originalMarkdown === "string"
      ? task.originalMarkdown
      : typeof planTaskDescription(task) === "string"
        ? planTaskDescription(task)
        : "";
  const identity = freshnessTaskIdentityFact(task, list);
  if (identity && identity.unrepresentable) {
    return identity;
  }
  const tokens = freshnessDependencyTokens(task, rawLine);
  if (tokens && tokens.unrepresentable) {
    return tokens;
  }
  let noteRefreshRaw = undefined;
  try {
    noteRefreshRaw =
      context && typeof context.noteRefreshRawFor === "function"
        ? context.noteRefreshRawFor(planTaskPath(task) || "")
        : undefined;
  } catch (error) {
    noteRefreshRaw = undefined;
  }
  let isToday = false;
  try {
    isToday =
      context && typeof context.isToday === "function"
        ? Boolean(context.isToday(task))
        : false;
  } catch (error) {
    isToday = false;
  }
  let isSnoozed = false;
  try {
    isSnoozed =
      context && typeof context.isSnoozed === "function"
        ? Boolean(context.isSnoozed(task))
        : false;
  } catch (error) {
    isSnoozed = false;
  }
  const status = freshnessSnapshotStatus(task);
  if (status && status.unrepresentable) {
    return status;
  }
  const tags = freshnessSnapshotAtom(Array.isArray(task.tags) ? task.tags : []);
  if (tags && tags.unrepresentable) {
    return tags;
  }
  const lineKey = Number.isInteger(task.lineNumber)
    ? ["lineNumber", task.lineNumber]
    : ["lineFallback", Number.isInteger(index) ? index : null];
  const dependsOnValue =
    typeof task.dependsOn === "string" ||
    Array.isArray(task.dependsOn) ||
    task.dependsOn === undefined ||
    task.dependsOn === null
      ? task.dependsOn
      : null;
  const blockedByValue =
    typeof task.blockedBy === "string" ||
    Array.isArray(task.blockedBy) ||
    task.blockedBy === undefined ||
    task.blockedBy === null
      ? task.blockedBy
      : null;
  if (
    (task.dependsOn !== undefined &&
      task.dependsOn !== null &&
      dependsOnValue === null) ||
    (task.blockedBy !== undefined &&
      task.blockedBy !== null &&
      blockedByValue === null)
  ) {
    return freshnessSnapshotUnrepresentable();
  }
  const fields = [
    ["path", planTaskPath(task) || ""],
    lineKey,
    ["description", freshnessSnapshotAtom(planTaskDescription(task))],
    ["originalMarkdown", freshnessSnapshotAtom(task.originalMarkdown)],
    ["rawLine", freshnessSnapshotAtom(rawLine)],
    status,
    ["done", Boolean(task.done === true)],
    ["recurrence", freshnessSnapshotRecurrence(task.recurrence)],
    ["isRecurring", Boolean(task.isRecurring === true)],
    ["recurring", Boolean(task.recurring === true)],
    ["blockLink", freshnessSnapshotAtom(task.blockLink)],
    ["blockId", freshnessSnapshotAtom(task.blockId)],
    ["tags", tags],
    ["scheduledDate", freshnessSnapshotDateField(task.scheduledDate)],
    ["scheduled", freshnessSnapshotDateField(task.scheduled)],
    ["scheduledDay", freshnessSnapshotDateField(task.scheduledDay)],
    ["dueDate", freshnessSnapshotDateField(task.dueDate)],
    ["due", freshnessSnapshotDateField(task.due)],
    ["dueDay", freshnessSnapshotDateField(task.dueDay)],
    ["startDate", freshnessSnapshotDateField(task.startDate)],
    ["start", freshnessSnapshotDateField(task.start)],
    ["startDay", freshnessSnapshotDateField(task.startDay)],
    ["createdDate", freshnessSnapshotDateField(task.createdDate)],
    ["created", freshnessSnapshotDateField(task.created)],
    ["createdDay", freshnessSnapshotDateField(task.createdDay)],
    ["dependsOn", freshnessSnapshotAtom(dependsOnValue)],
    ["blockedBy", freshnessSnapshotAtom(blockedByValue)],
    ["blockedFlag", Boolean(task.isBlocked === true || task.blocked === true)],
    ["isBlocked", Boolean(identity && identity.blocked)],
    ["noteRefreshRaw", freshnessSnapshotAtom(noteRefreshRaw)],
    ["isToday", isToday],
    ["isSnoozed", isSnoozed],
    ["tokens", tokens && Array.isArray(tokens.tokens) ? tokens.tokens.slice().sort() : []],
  ];
  for (const field of fields) {
    if (field && field.unrepresentable) {
      return field;
    }
    if (Array.isArray(field)) {
      for (const part of field) {
        if (part && typeof part === "object" && part.unrepresentable) {
          return part;
        }
      }
    }
  }
  return {
    value: fields,
    identity,
    tokens: tokens && Array.isArray(tokens.tokens) ? tokens.tokens : [],
  };
}

function freshnessNoteInputSignature(entries, context, list) {
  const parts = [];
  const identities = [];
  const tokens = [];
  for (const entry of entries) {
    const snapshot = freshnessTaskInputSnapshot(
      entry.task,
      entry.index,
      context,
      list,
    );
    if (!snapshot || snapshot.unrepresentable) {
      return freshnessSnapshotUnrepresentable();
    }
    parts.push(snapshot.value);
    if (snapshot.identity) {
      identities.push(snapshot.identity);
    }
    if (Array.isArray(snapshot.tokens)) {
      for (const token of snapshot.tokens) {
        tokens.push(token);
      }
    }
  }
  try {
    return {
      key: JSON.stringify(parts),
      identities,
      tokens,
    };
  } catch (error) {
    return freshnessSnapshotUnrepresentable();
  }
}

function freshnessGroupTasksByPath(list) {
  const groups = new Map();
  const items = Array.isArray(list) ? list : [];
  for (let index = 0; index < items.length; index += 1) {
    const task = items[index];
    let path = "";
    try {
      path = planTaskPath(task) || "";
    } catch (error) {
      path = "";
    }
    if (!groups.has(path)) {
      groups.set(path, []);
    }
    groups.get(path).push({ task, index });
  }
  return groups;
}

function freshnessChangedIdentityKeys(previousFacts, currentFacts) {
  const changed = new Set();
  const currentMap = new Map();
  const facts = Array.isArray(currentFacts) ? currentFacts : [];
  for (const fact of facts) {
    if (!fact || typeof fact !== "object") {
      continue;
    }
    if (!fact.key) {
      continue;
    }
    currentMap.set(fact.key, fact);
    const previous =
      previousFacts instanceof Map ? previousFacts.get(fact.key) : null;
    if (
      !previous ||
      previous.done !== fact.done ||
      previous.statusType !== fact.statusType ||
      previous.blocked !== fact.blocked ||
      previous.path !== fact.path ||
      previous.blockId !== fact.blockId
    ) {
      changed.add(fact.key);
      if (fact.blockId) {
        changed.add(fact.blockId);
      }
      if (previous && previous.blockId) {
        changed.add(previous.blockId);
      }
    }
  }
  if (previousFacts instanceof Map) {
    for (const [key, previous] of previousFacts) {
      if (!currentMap.has(key)) {
        changed.add(key);
        if (previous && previous.blockId) {
          changed.add(previous.blockId);
        }
      }
    }
  }
  return changed;
}

function freshnessNoteDependsOnIdentities(cached, changed) {
  if (!(changed instanceof Set) || changed.size === 0) {
    return false;
  }
  const tokens = cached && Array.isArray(cached.tokens) ? cached.tokens : [];
  for (const token of tokens) {
    if (changed.has(token)) {
      return true;
    }
  }
  return false;
}

function freshnessLookupFromEvaluated(evaluated) {
  const safe = evaluated && typeof evaluated === "object" ? evaluated : {};
  return {
    state: safe.state,
    bucket: freshnessBucketForState(safe.state),
    tier: safe.tier || null,
    lane: safe.lane || null,
    fresh: safe.fresh,
    dueOn: safe.dueOn,
    daysOverdue: safe.daysOverdue,
    intervalDays: safe.intervalDays,
    intervalSource: safe.intervalSource,
    returnedBy: safe.returnedBy || null,
    unblockedOn: safe.unblockedOn || null,
  };
}

function freshnessPathFromVaultRef(file, fallback) {
  if (typeof file === "string" && file) {
    return file;
  }
  if (file && typeof file.path === "string" && file.path) {
    return file.path;
  }
  if (typeof fallback === "string" && fallback) {
    return fallback;
  }
  return "";
}

function freshnessResolvedEvaluation(row, todayText, config, cached) {
  if (cached && typeof cached === "object") {
    return cached;
  }
  return freshnessEvaluate(row, todayText, config);
}
