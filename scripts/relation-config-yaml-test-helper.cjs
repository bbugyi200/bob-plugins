// Shared minimal YAML subset for relation config vectors
// (`docs/task-relations.md` §23 MD2). Parses the block/flow forms the
// moving-label policy accepts and rejects: bare strings, block mappings
// (`- label: X` + indented `dependents: ...`), flow mappings
// (`- {label: X, dependents: move}`), flow sequences (`- [X]`,
// `key: [a, b]`), booleans, nulls, numbers, and quoted strings.
// Anything else (nested deeper structures) is out of scope: this helper
// only needs the `relations:` config shape.
function stripYamlCommentQuoteAware(line) {
  let inSingle = false;
  let inDouble = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (char === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (char === "#" && !inSingle && !inDouble) {
      if (index === 0 || /\s/.test(line[index - 1])) {
        return line.slice(0, index);
      }
    }
  }
  return line;
}

function splitTopLevel(text, delimiter) {
  const parts = [];
  let current = "";
  let depthSquare = 0;
  let depthCurly = 0;
  let inSingle = false;
  let inDouble = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
      current += char;
    } else if (char === '"' && !inSingle) {
      inDouble = !inDouble;
      current += char;
    } else if (!inSingle && !inDouble) {
      if (char === "[") {
        depthSquare += 1;
        current += char;
      } else if (char === "]") {
        depthSquare = Math.max(0, depthSquare - 1);
        current += char;
      } else if (char === "{") {
        depthCurly += 1;
        current += char;
      } else if (char === "}") {
        depthCurly = Math.max(0, depthCurly - 1);
        current += char;
      } else if (char === delimiter && depthSquare === 0 && depthCurly === 0) {
        parts.push(current);
        current = "";
      } else {
        current += char;
      }
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

function findColonOutsideQuotes(text) {
  let inSingle = false;
  let inDouble = false;
  let depthSquare = 0;
  let depthCurly = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (char === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble) {
      if (char === "[") depthSquare += 1;
      else if (char === "]") depthSquare = Math.max(0, depthSquare - 1);
      else if (char === "{") depthCurly += 1;
      else if (char === "}") depthCurly = Math.max(0, depthCurly - 1);
      else if (char === ":" && depthSquare === 0 && depthCurly === 0) {
        const next = text[index + 1];
        if (next === undefined || /\s/.test(next)) {
          return index;
        }
      }
    }
  }
  return -1;
}

function parseScalarToken(raw) {
  const value = String(raw ?? "").trim();
  if (value === "" || value === "null" || value === "~") return value === "" ? "" : null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "[]") return [];
  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ",").map((part) => parseScalarToken(part));
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    const inner = value.slice(1, -1).trim();
    const out = {};
    if (!inner) return out;
    for (const part of splitTopLevel(inner, ",")) {
      const colon = findColonOutsideQuotes(part);
      if (colon < 0) continue;
      const keyRaw = part.slice(0, colon).trim();
      const valueRaw = part.slice(colon + 1).trim();
      const key = parseScalarToken(keyRaw);
      out[String(key)] = parseScalarToken(valueRaw);
    }
    return out;
  }
  if (/^-?\d+$/.test(value)) return Number(value);
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function parseRelationConfigYaml(text) {
  const root = {};
  const stack = [{ indent: -1, container: root, kind: "map", pendingKey: null, pendingIndent: null }];
  for (const rawLine of String(text || "").split(/\n/)) {
    const stripped = stripYamlCommentQuoteAware(rawLine).replace(/\s+$/u, "");
    if (!stripped.trim()) continue;
    const indent = stripped.match(/^\s*/)[0].length;
    const body = stripped.trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    let parent = stack[stack.length - 1];
    if (body.startsWith("- ")) {
      const content = body.slice(2).trim();
      if (parent.kind === "map" && parent.pendingKey) {
        const list = [];
        parent.container[parent.pendingKey] = list;
        const listIndent = parent.pendingIndent != null ? parent.pendingIndent : parent.indent;
        parent.pendingKey = null;
        parent.pendingIndent = null;
        stack.push({ indent: listIndent, container: list, kind: "list", pendingKey: null, pendingIndent: null });
        parent = stack[stack.length - 1];
      }
      if (parent.kind !== "list") {
        throw new Error(`yaml list item without a list parent: ${body}`);
      }
      if (content === "") {
        const obj = {};
        parent.container.push(obj);
        stack.push({ indent, container: obj, kind: "map", pendingKey: null, pendingIndent: null });
        continue;
      }
      if (content.startsWith("{") && content.endsWith("}")) {
        parent.container.push(parseScalarToken(content));
        continue;
      }
      if (content.startsWith("[")) {
        parent.container.push(parseScalarToken(content));
        continue;
      }
      const colon = findColonOutsideQuotes(content);
      if (colon >= 0) {
        const key = content.slice(0, colon).trim();
        const rest = content.slice(colon + 1).trim();
        const obj = {};
        if (rest === "") {
          obj[key] = undefined;
          parent.container.push(obj);
          stack.push({ indent, container: obj, kind: "map", pendingKey: key, pendingIndent: indent });
        } else {
          obj[key] = parseScalarToken(rest);
          parent.container.push(obj);
          stack.push({ indent, container: obj, kind: "map", pendingKey: null, pendingIndent: null });
        }
        continue;
      }
      parent.container.push(parseScalarToken(content));
      continue;
    }
    const colon = findColonOutsideQuotes(body);
    if (colon < 0) continue;
    const key = body.slice(0, colon).trim();
    const rest = body.slice(colon + 1).trim();
    const value = rest === "" ? undefined : parseScalarToken(rest);
    if (parent.kind === "map" && parent.pendingKey && indent > parent.indent) {
      const nested = {};
      parent.container[parent.pendingKey] = nested;
      const nestedIndent = parent.pendingIndent != null ? parent.pendingIndent : parent.indent;
      parent.pendingKey = null;
      parent.pendingIndent = null;
      stack.push({ indent: nestedIndent, container: nested, kind: "map", pendingKey: null, pendingIndent: null });
      parent = stack[stack.length - 1];
    }
    // A block mapping continuation: `dependents: move` under `- label: X`.
    if (parent.kind === "map" && indent > parent.indent && stack.length >= 2) {
      const maybeListOwner = stack[stack.length - 2];
      if (maybeListOwner && maybeListOwner.kind === "list" && parent.container && typeof parent.container === "object" && !Array.isArray(parent.container)) {
        // parent is already the mapping object from the dash line; fall through.
      }
    }
    const owner = stack[stack.length - 1];
    if (owner.kind !== "map") continue;
    if (value === undefined) {
      // If the pending key belongs to a list-item mapping object, keep it there.
      owner.pendingKey = key;
      owner.pendingIndent = indent;
    } else {
      // Fill a pending list-item mapping placeholder (`- label:` with no value).
      if (owner.pendingKey && owner.container && typeof owner.container === "object" && !Array.isArray(owner.container) && owner.container[owner.pendingKey] === undefined) {
        owner.container[owner.pendingKey] = value;
        owner.pendingKey = null;
        owner.pendingIndent = null;
      } else {
        owner.container[key] = value;
        owner.pendingKey = null;
        owner.pendingIndent = null;
      }
      if (Array.isArray(value) && value.length === 0) {
        stack.push({ indent, container: value, kind: "list", pendingKey: null, pendingIndent: null });
      }
    }
  }
  return root;
}

module.exports = { parseRelationConfigYaml, parseScalarToken };
