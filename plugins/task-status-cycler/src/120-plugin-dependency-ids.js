class TaskStatusCyclerDependencyIdsMixin {
  getDependencyCandidateReader() {
    const app = this.app;
    if (!app || !app.vault) {
      return null;
    }
    if (
      this.dependencyCandidateReader &&
      this.dependencyCandidateReaderApp === app
    ) {
      return this.dependencyCandidateReader;
    }
    if (this.dependencyCandidateReader) {
      this.dependencyCandidateReader.unload();
    }
    const vault = app.vault;
    const listFiles = () =>
      vault && typeof vault.getMarkdownFiles === "function"
        ? vault.getMarkdownFiles()
        : null;
    const getFile = (path) => {
      if (vault && typeof vault.getAbstractFileByPath === "function") {
        const file = vault.getAbstractFileByPath(path);
        if (file) return file;
      }
      const files = listFiles();
      return Array.isArray(files)
        ? files.find((file) => file && file.path === path) || null
        : null;
    };
    const reader = createWarmCandidateReader({
      listEligiblePaths: () => {
        const files = listFiles();
        if (!Array.isArray(files)) return null;
        return files
          .filter(
            (file) =>
              file &&
              typeof file.path === "string" &&
              MARKDOWN_EXTENSION_RE.test(file.path) &&
              !isExcludedSuccessorVaultPath(file.path),
          )
          .map((file) => file.path);
      },
      readMetadataHint: (path) => {
        const cache = app.metadataCache;
        if (!cache || typeof cache.getFileCache !== "function") return null;
        const file = getFile(path);
        if (!file) return null;
        const metadata = cache.getFileCache(file);
        if (!metadata || typeof metadata !== "object") return null;
        const links = Array.isArray(metadata.links) ? metadata.links.length : 0;
        const embeds = Array.isArray(metadata.embeds)
          ? metadata.embeds.length
          : 0;
        const listItems = Array.isArray(metadata.listItems)
          ? metadata.listItems.length
          : 0;
        const blocks =
          metadata.blocks && typeof metadata.blocks === "object"
            ? Object.keys(metadata.blocks).length
            : 0;
        return {
          hasListItems: listItems > 0,
          hasBlocks: blocks > 0,
          hasLinks: links + embeds > 0,
        };
      },
      recognizeContent: (text, path) =>
        this.dependencyCandidateContentFacts(text, path),
      collectOpenBuffers: () => this.getDependencyCandidateOpenBuffers({}),
      readContent: async (path) => {
        const file = getFile(path);
        if (!file) throw new Error("note disappeared before read");
        if (typeof vault.cachedRead === "function") {
          return vault.cachedRead(file);
        }
        if (typeof vault.read === "function") return vault.read(file);
        throw new Error("vault cannot read note");
      },
      prioritize: (hint) =>
        hint && hint.hasListItems
          ? 2
          : hint && hint.hasBlocks
            ? 1
            : hint && hint.hasLinks
              ? 0.5
              : 0,
    });
    reader.attach(app);
    this.dependencyCandidateReader = reader;
    this.dependencyCandidateReaderApp = app;
    this.dependencyCandidateWorkspaceSubscribed = false;
    const workspace = app.workspace;
    if (
      workspace &&
      typeof workspace.on === "function" &&
      !this.dependencyCandidateWorkspaceSubscribed
    ) {
      try {
        const ref = workspace.on("editor-change", (_editor, info) => {
          const file =
            (info && info.file) ||
            (typeof workspace.getActiveFile === "function"
              ? workspace.getActiveFile()
              : null);
          if (file && file.path) {
            reader.invalidatePath(file.path);
            this.invalidateDependencyAmbiguityCache(file.path);
          }
        });
        if (ref && typeof this.registerEvent === "function") {
          this.registerEvent(ref);
        }
        this.dependencyCandidateWorkspaceSubscribed = true;
      } catch (_error) {
        // Older workspace APIs may not expose events; buffers are still
        // re-read and overlaid on every candidate request.
      }
    }
    return reader;
  }

  getDependencyCandidateOpenBuffers(context = {}) {
    const buffers = new Map();
    if (typeof this.getOpenMarkdownEditors !== "function") return buffers;
    let editors = new Map();
    try {
      editors = this.getOpenMarkdownEditors(context || {});
    } catch (_error) {
      return buffers;
    }
    for (const [path, editor] of editors) {
      try {
        const text = editor && editor.getValue();
        if (typeof text === "string") buffers.set(path, text);
      } catch (_error) {
        // A failing editor read remains unknown and will use the disk path.
      }
    }
    return buffers;
  }

  dependencyCandidateContentFacts(sourceText, path) {
    const text = String(sourceText == null ? "" : sourceText);
    const lines = splitTextByLineEndings(text).map((line) => line.text);
    const fenced = getFencedLineNumbers(lines);
    const inlineIds = [];
    const blockIds = [];
    const dependencyRefs = new Set();
    const blockLinks = [];
    const dependsOnField = /\[dependsOn::([ \t]*)([^\]\n]*?)([ \t]*)\]/g;
    for (let lineNumber = 0; lineNumber < lines.length; lineNumber += 1) {
      const line = lines[lineNumber];
      // The legacy collision preflight counts any trailing block id, even
      // inside a fenced example; preserve that identity rule.
      const blockId = getTrailingBlockId(line);
      if (blockId) blockIds.push(blockId);
      if (fenced.has(lineNumber)) continue;
      const idMatch = line.match(INLINE_ID_FIELD_RE);
      if (idMatch) inlineIds.push(idMatch[2]);
      dependsOnField.lastIndex = 0;
      let dependencyMatch;
      while ((dependencyMatch = dependsOnField.exec(line)) !== null) {
        for (const part of dependencyMatch[2].split(",")) {
          const id = part.trim();
          if (id) dependencyRefs.add(id);
        }
      }
      for (const link of getBlockLinkTokenCandidates(line)) {
        if (link && link.blockId) {
          blockLinks.push({
            pathPart: String(link.pathPart || ""),
            blockId: String(link.blockId),
            embedded: link.embedded === true,
          });
        }
      }
    }
    return {
      inlineIds,
      blockIds,
      dependencyRefs: [...dependencyRefs],
      blockLinks,
      tasks: tasksFromDocuments([{ path, text }]),
    };
  }

  async getDependencyCandidateInventory(options = {}) {
    const reader = this.getDependencyCandidateReader();
    if (!reader) return null;
    const params = options && typeof options === "object" ? options : {};
    const collectExplicitSources = () => {
      const explicitSources = new Map(
        this.getDependencyCandidateOpenBuffers(params.context || {}),
      );
      if (params.explicitSources instanceof Map) {
        for (const [path, text] of params.explicitSources) {
          explicitSources.set(path, text);
        }
      }
      return explicitSources;
    };
    try {
      let inventory = await reader.ensureContentInventory({
        explicitSources: collectExplicitSources(),
      });
      if (inventory && inventory.superseded && !inventory.aborted) {
        inventory = await reader.ensureContentInventory({
          explicitSources: collectExplicitSources(),
        });
      }
      return inventory;
    } catch (_error) {
      return null;
    }
  }

  dependencyCandidateTasks(inventory) {
    const tasks = [];
    if (!inventory || !(inventory.facts instanceof Map)) return tasks;
    for (const [path, facts] of inventory.facts) {
      for (const task of facts && Array.isArray(facts.tasks) ? facts.tasks : []) {
        if (task && task.path === path) tasks.push(task);
      }
    }
    return tasks;
  }

  dependencyCandidateBlockLinkPaths(inventory, identities, files) {
    const paths = new Set();
    for (const file of Array.isArray(files) ? files : []) {
      if (file && file.path && isExcludedSuccessorVaultPath(file.path)) {
        paths.add(file.path);
      }
    }
    if (!inventory || !(inventory.facts instanceof Map)) return paths;
    for (const [path, facts] of inventory.facts) {
      if (
        facts &&
        Array.isArray(facts.blockLinks) &&
        facts.blockLinks.some((link) =>
          identities.some(
            (identity) =>
              identity &&
              String(identity.blockId || "") === String(link.blockId || ""),
          ),
        )
      ) {
        paths.add(path);
      }
    }
    return paths;
  }

  async dependencyCandidateReferencePaths(identities, context, openEditors, files) {
    const explicitSources = new Map();
    for (const [path, editor] of openEditors || []) {
      try {
        const text = editor.getValue();
        if (typeof text === "string") explicitSources.set(path, text);
      } catch (_error) {
        // Unreadable editor content remains unknown to the inventory.
      }
    }
    const inventory = await this.getDependencyCandidateInventory({
      context: context || {},
      explicitSources,
    });
    const reader = this.getDependencyCandidateReader();
    if (
      !inventory ||
      !inventory.complete ||
      inventory.superseded ||
      !reader ||
      reader.generation !== inventory.generation
    ) {
      return null;
    }
    return this.dependencyCandidateBlockLinkPaths(
      inventory,
      identities,
      files,
    );
  }

  scheduleActiveEditorDependencyNormalize(editor, info) {
    if (!editor) {
      return;
    }

    const file =
      (info && info.file) ||
      (this.app.workspace &&
      typeof this.app.workspace.getActiveFile === "function"
        ? this.app.workspace.getActiveFile()
        : null);
    this.invalidateDependencyAmbiguityCache(file && file.path);

    if (this.activeEditorDependencyTimer) {
      window.clearTimeout(this.activeEditorDependencyTimer);
    }
    this.activeEditorDependencyTimer = window.setTimeout(() => {
      this.activeEditorDependencyTimer = null;
      Promise.resolve(
        this.normalizeActiveEditorDependencyBlockIds(editor, file),
      ).catch(() => {});
    }, DEPENDENCY_NORMALIZE_DEBOUNCE_MS);
  }

  scheduleVaultFileDependencyNormalize(file) {
    if (!file || !file.path || !MARKDOWN_EXTENSION_RE.test(file.path)) {
      return;
    }
    this.invalidateDependencyAmbiguityCache(file.path);

    if (!this.vaultDependencyTimers) {
      this.vaultDependencyTimers = new Map();
    }

    const path = file.path;
    if (this.vaultDependencyTimers.has(path)) {
      window.clearTimeout(this.vaultDependencyTimers.get(path));
    }
    const timer = window.setTimeout(() => {
      this.vaultDependencyTimers.delete(path);
      Promise.resolve(
        this.normalizeVaultFileDependencyBlockIds(file),
      ).catch(() => {});
    }, DEPENDENCY_NORMALIZE_DEBOUNCE_MS);
    this.vaultDependencyTimers.set(path, timer);
  }

  invalidateDependencyAmbiguityCache(changedPath) {
    if (!this.dependencyAmbiguityCache) return;
    for (const path of this.dependencyAmbiguityCache.keys()) {
      if (!changedPath || path !== changedPath) {
        this.dependencyAmbiguityCache.delete(path);
      }
    }
  }

  notifyDependencyIssue(file, kind, values = []) {
    if (!this.dependencyIssueStates) this.dependencyIssueStates = new Map();
    const path = file && file.path ? file.path : "(active note)";
    const key = `${path}:${kind}`;
    const signature = [...values].sort().join(",");
    if (!signature) {
      this.dependencyIssueStates.delete(key);
      return;
    }
    if (this.dependencyIssueStates.get(key) === signature) return;
    this.dependencyIssueStates.set(key, signature);
    if (kind === "unsupported-path") {
      new Notice(
        `Dependency IDs were not normalized in ${path} because its path contains unsupported characters.`,
      );
      return;
    }
    new Notice(
      `Dependency IDs not normalized because they are ambiguous: ${signature}`,
    );
  }

  async normalizeActiveEditorDependencyBlockIds(editor, file) {
    if (!editor || typeof editor.getLine !== "function") {
      return false;
    }

    const oldLines = this.getEditorLineArray(editor);
    const snapshot = oldLines.join("\n");
    let result = normalizeTaskDependencyBlockIds(
      snapshot,
      file && file.path ? file.path : "Note.md",
    );
    const ambiguousIds = await this.findAmbiguousDependencyIds(
      Object.keys(result.idMap || {}),
      file,
      snapshot,
    );
    if (ambiguousIds.size > 0) {
      result = normalizeTaskDependencyBlockIds(
        oldLines.join("\n"),
        file && file.path ? file.path : "Note.md",
        { skipIds: ambiguousIds },
      );
    }
    this.notifyDependencyIssue(file, "ambiguity", ambiguousIds);
    this.notifyDependencyIssue(
      file,
      "unsupported-path",
      result.unsupportedPath ? [file && file.path ? file.path : "active"] : [],
    );

    if (this.getEditorLineArray(editor).join("\n") !== snapshot) {
      this.scheduleActiveEditorDependencyNormalize(editor, { file });
      return false;
    }

    if (result.changed) {
      const nextLines = result.text.split("\n");
      const cursor =
        typeof editor.getCursor === "function" ? editor.getCursor() : null;

      for (
        let line = 0;
        line < nextLines.length && line < oldLines.length;
        line += 1
      ) {
        if (
          nextLines[line] !== oldLines[line] &&
          typeof editor.replaceRange === "function"
        ) {
          editor.replaceRange(
            nextLines[line],
            { line, ch: 0 },
            { line, ch: oldLines[line].length },
          );
        }
      }

      if (cursor && typeof editor.setCursor === "function") {
        const cursorLineText =
          typeof editor.getLine === "function"
            ? editor.getLine(cursor.line) || ""
            : "";
        editor.setCursor({
          line: cursor.line,
          ch: Math.max(0, Math.min(cursor.ch, cursorLineText.length)),
        });
      }
    }

    await this.propagateDependencyBlockIds(result.idMap, file);
    return result.changed;
  }

  async normalizeVaultFileDependencyBlockIds(file) {
    if (!file || !this.app.vault) {
      return;
    }

    // Route the active file through the editor path so the cursor stays stable
    // and we never clobber an open editor buffer with a disk write.
    const activeView =
      this.app.workspace &&
      typeof this.app.workspace.getActiveViewOfType === "function"
        ? this.app.workspace.getActiveViewOfType(MarkdownView)
        : null;
    if (
      activeView &&
      activeView.editor &&
      activeView.file &&
      activeView.file.path === file.path
    ) {
      await this.normalizeActiveEditorDependencyBlockIds(activeView.editor, file);
      return;
    }

    const snapshot =
      typeof this.app.vault.cachedRead === "function"
        ? await this.app.vault.cachedRead(file)
        : await this.app.vault.read(file);
    let result = normalizeTaskDependencyBlockIds(snapshot, file.path);
    const ambiguousIds = await this.findAmbiguousDependencyIds(
      Object.keys(result.idMap || {}),
      file,
      snapshot,
    );
    if (ambiguousIds.size > 0) {
      result = normalizeTaskDependencyBlockIds(snapshot, file.path, {
        skipIds: ambiguousIds,
      });
    }
    this.notifyDependencyIssue(file, "ambiguity", ambiguousIds);
    this.notifyDependencyIssue(
      file,
      "unsupported-path",
      result.unsupportedPath ? [file.path] : [],
    );
    const idMap = result.idMap || {};
    await this.processVaultFileText(file, (text) =>
      text === snapshot && result.changed ? result.text : text,
    );

    await this.propagateDependencyBlockIds(idMap, file);
  }

  async findAmbiguousDependencyIds(ids, originFile, originText) {
    const candidates = new Set(ids || []);
    const originPath = originFile && originFile.path ? originFile.path : "(active note)";
    const idsKey = [...candidates].sort().join("\0");
    const originLines = splitTextByLineEndings(originText);
    const fenced = getFencedLineNumbers(originLines.map((line) => line.text));
    const identityLines = originLines
      .filter((line, lineNumber) => !fenced.has(lineNumber) && INLINE_ID_FIELD_RE.test(line.text))
      .map((line) => line.text)
      .join("\n");
    if (!this.dependencyAmbiguityCache) this.dependencyAmbiguityCache = new Map();
    const reader = this.getDependencyCandidateReader();
    let currentReader = reader;
    const generation = reader ? reader.generation : -1;
    const openIdentitySignature = JSON.stringify(
      [...this.getDependencyCandidateOpenBuffers({})]
        .map(([path, text]) => {
          const facts = this.dependencyCandidateContentFacts(text, path);
          return [path, facts.inlineIds];
        })
        .sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0,
        ),
    );
    const cached = this.dependencyAmbiguityCache.get(originPath);
    if (
      cached &&
      cached.idsKey === idsKey &&
      cached.identityLines === identityLines &&
      cached.generation === generation &&
      cached.openIdentitySignature === openIdentitySignature
    ) {
      return new Set(cached.ambiguousIds);
    }
    const counts = new Map([...candidates].map((id) => [id, 0]));
    const countText = (text) => {
      const lines = splitTextByLineEndings(text);
      const fencedLines = getFencedLineNumbers(lines.map((line) => line.text));
      for (let lineNumber = 0; lineNumber < lines.length; lineNumber += 1) {
        if (fencedLines.has(lineNumber)) continue;
        const line = lines[lineNumber];
        const match = line.text.match(INLINE_ID_FIELD_RE);
        if (match && candidates.has(match[2])) {
          counts.set(match[2], (counts.get(match[2]) || 0) + 1);
        }
      }
    };
    countText(originText);
    if (candidates.size > 0) {
      const explicitSources = new Map();
      if (originFile && originFile.path) {
        explicitSources.set(originFile.path, String(originText || ""));
      }
      const inventory = await this.getDependencyCandidateInventory({
        explicitSources,
      });
      currentReader = this.getDependencyCandidateReader();
      if (
        inventory &&
        inventory.complete &&
        !inventory.superseded &&
        currentReader &&
        currentReader.generation === inventory.generation
      ) {
        for (const [path, facts] of inventory.facts) {
          if (originFile && path === warmCandidateNormalizePath(originPath)) {
            continue;
          }
          for (const id of facts && Array.isArray(facts.inlineIds)
            ? facts.inlineIds
            : []) {
            if (candidates.has(id)) {
              counts.set(id, (counts.get(id) || 0) + 1);
            }
          }
        }
      } else {
        // A missing or unreadable candidate is never proof of uniqueness.
        // Re-run the standalone content scan with buffers first so the
        // existing conservative refusal remains authoritative.
        const vault = this.app && this.app.vault;
        const files =
          vault && typeof vault.getMarkdownFiles === "function"
            ? vault.getMarkdownFiles()
            : null;
        if (!Array.isArray(files)) return candidates;
        const buffers = this.getDependencyCandidateOpenBuffers({});
        for (const file of files) {
          if (
            !file ||
            (originFile && file.path === originFile.path) ||
            isExcludedSuccessorVaultPath(file.path)
          ) {
            continue;
          }
          try {
            const text = buffers.has(file.path)
              ? buffers.get(file.path)
              : typeof vault.cachedRead === "function"
                ? await vault.cachedRead(file)
                : await vault.read(file);
            countText(text);
          } catch (_error) {
            return candidates;
          }
        }
      }
    }
    const ambiguousIds = new Set(
      [...counts].filter(([, count]) => count !== 1).map(([id]) => id),
    );
    const finalOpenIdentitySignature = JSON.stringify(
      [...this.getDependencyCandidateOpenBuffers({})]
        .map(([path, text]) => {
          const facts = this.dependencyCandidateContentFacts(text, path);
          return [path, facts.inlineIds];
        })
        .sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0,
        ),
    );
    if (
      (currentReader && currentReader.generation !== generation) ||
      finalOpenIdentitySignature !== openIdentitySignature
    ) {
      return candidates;
    }
    this.dependencyAmbiguityCache.set(originPath, {
      idsKey,
      identityLines,
      generation: currentReader ? currentReader.generation : -1,
      openIdentitySignature,
      ambiguousIds: [...ambiguousIds],
    });
    return ambiguousIds;
  }

  async propagateDependencyBlockIds(idMap, originFile) {
    const ids = idMap ? Object.keys(idMap) : [];
    if (
      !ids.length ||
      !this.app.vault ||
      typeof this.app.vault.getMarkdownFiles !== "function"
    ) {
      return;
    }

    const originPath = originFile && originFile.path ? originFile.path : null;
    const allFiles = this.app.vault.getMarkdownFiles();
    const openPaths = new Set(this.getOpenMarkdownFilePaths());
    const inventory = await this.getDependencyCandidateInventory();
    const reader = this.getDependencyCandidateReader();
    let candidatePaths = null;
    if (
      inventory &&
      inventory.complete &&
      !inventory.superseded &&
      reader &&
      reader.generation === inventory.generation
    ) {
      candidatePaths = new Set();
      const requested = new Set(ids);
      for (const [path, facts] of inventory.facts) {
        if (
          facts &&
          Array.isArray(facts.dependencyRefs) &&
          facts.dependencyRefs.some((id) => requested.has(id))
        ) {
          candidatePaths.add(path);
        }
      }
    }
    // Preserve the open-first order, while a complete verified inventory
    // avoids visiting notes whose content has no matching dependency field.
    const orderedFiles = [
      ...allFiles.filter((candidate) => candidate && openPaths.has(candidate.path)),
      ...allFiles.filter((candidate) => candidate && !openPaths.has(candidate.path)),
    ];

    for (const candidate of orderedFiles) {
      if (
        !candidate ||
        candidate.path === originPath ||
        isExcludedSuccessorVaultPath(candidate.path) ||
        (candidatePaths instanceof Set &&
          !candidatePaths.has(warmCandidateNormalizePath(candidate.path)))
      ) {
        continue;
      }

      let cachedText;
      try {
        const openEditor = this.getOpenMarkdownEditor(candidate.path);
        cachedText = openEditor && typeof openEditor.getValue === "function"
          ? openEditor.getValue()
          : typeof this.app.vault.cachedRead === "function"
            ? await this.app.vault.cachedRead(candidate)
            : await this.app.vault.read(candidate);
      } catch (error) {
        continue;
      }
      if (typeof cachedText !== "string") continue;

      const present = ids.filter((id) => cachedText.includes(id));
      if (!present.length) {
        continue;
      }

      const subset = {};
      for (const id of present) {
        subset[id] = idMap[id];
      }

      const openEditor = this.getOpenMarkdownEditor(candidate.path);
      const changed = openEditor
        ? this.rewriteOpenEditorDependencyIds(openEditor, subset)
        : await this.processVaultFileText(candidate, (text) => {
            const rewrite = rewriteDependsOnBlockIdsInText(text, subset);
            return rewrite.changed ? rewrite.text : text;
          });

      void changed;
    }
  }

  getOpenMarkdownEditor(filePath) {
    if (!this.app.workspace) return null;
    const active = typeof this.app.workspace.getActiveViewOfType === "function"
      ? this.app.workspace.getActiveViewOfType(MarkdownView)
      : null;
    if (active && active.file && active.file.path === filePath) {
      return active.editor || null;
    }
    if (typeof this.app.workspace.getLeavesOfType !== "function") return null;
    const leaf = this.app.workspace.getLeavesOfType("markdown").find(
      (candidate) =>
        candidate &&
        candidate.view &&
        candidate.view.file &&
        candidate.view.file.path === filePath,
    );
    return leaf && leaf.view ? leaf.view.editor || null : null;
  }

  rewriteOpenEditorDependencyIds(editor, idMap) {
    if (!editor || typeof editor.replaceRange !== "function") return false;
    const lines = this.getEditorLineArray(editor);
    const cursor = typeof editor.getCursor === "function" ? editor.getCursor() : null;
    let changed = false;
    lines.forEach((lineText, line) => {
      const next = rewriteDependsOnIdsInLine(lineText, idMap);
      if (next !== lineText) {
        editor.replaceRange(next, { line, ch: 0 }, { line, ch: lineText.length });
        changed = true;
      }
    });
    if (cursor && typeof editor.setCursor === "function") {
      const text = editor.getLine(cursor.line) || "";
      editor.setCursor({ line: cursor.line, ch: Math.min(cursor.ch, text.length) });
    }
    return changed;
  }

  async reconcileRenamedDependencyIds(file, oldPath) {
    if (
      !file ||
      !file.path ||
      !MARKDOWN_EXTENSION_RE.test(file.path) ||
      !MARKDOWN_EXTENSION_RE.test(String(oldPath || ""))
    ) {
      return false;
    }
    const activeView =
      this.app.workspace &&
      typeof this.app.workspace.getActiveViewOfType === "function"
        ? this.app.workspace.getActiveViewOfType(MarkdownView)
        : null;
    const activeEditor =
      activeView && activeView.file && activeView.file.path === file.path
        ? activeView.editor
        : null;
    const activeLines = activeEditor ? this.getEditorLineArray(activeEditor) : null;
    const snapshot = activeLines
      ? activeLines.join("\n")
      : typeof this.app.vault.cachedRead === "function"
        ? await this.app.vault.cachedRead(file)
        : await this.app.vault.read(file);
    const result = rewriteRenamedDependencyIds(snapshot, oldPath, file.path);
    if (result.unsupportedPath) {
      this.notifyDependencyIssue(file, "unsupported-path", [file.path]);
      return false;
    }
    this.notifyDependencyIssue(file, "unsupported-path", []);
    if (!result.changed) return false;
    const collisions = await this.findDependencyIdentityCollisions(
      new Set(Object.values(result.idMap)),
      file,
    );
    if (collisions.size > 0) {
      throw new Error(
        `Dependency ID rename collision: ${[...collisions].join(", ")}`,
      );
    }
    if (
      activeEditor &&
      activeLines &&
      this.getEditorLineArray(activeEditor).join("\n") !== snapshot
    ) {
      this.scheduleRenamedDependencyReconcile(file, oldPath);
      return false;
    }
    let changed = false;
    if (activeEditor && activeLines) {
      const nextLines = result.text.split("\n");
      const cursor = typeof activeEditor.getCursor === "function"
        ? activeEditor.getCursor()
        : null;
      for (let line = 0; line < activeLines.length; line += 1) {
        if (nextLines[line] !== activeLines[line]) {
          activeEditor.replaceRange(
            nextLines[line],
            { line, ch: 0 },
            { line, ch: activeLines[line].length },
          );
          changed = true;
        }
      }
      if (cursor && typeof activeEditor.setCursor === "function") {
        const text = activeEditor.getLine(cursor.line) || "";
        activeEditor.setCursor({
          line: cursor.line,
          ch: Math.min(cursor.ch, text.length),
        });
      }
    } else {
      changed = await this.processVaultFileText(file, (text) =>
        text === snapshot ? result.text : text,
      );
    }
    await this.propagateDependencyBlockIds(result.idMap, file);
    return changed;
  }

  scheduleRenamedDependencyReconcile(file, oldPath) {
    if (!file || !file.path) return;
    if (!this.renamedDependencyTimers) this.renamedDependencyTimers = new Map();
    if (this.renamedDependencyTimers.has(file.path)) {
      window.clearTimeout(this.renamedDependencyTimers.get(file.path));
    }
    const timer = window.setTimeout(() => {
      this.renamedDependencyTimers.delete(file.path);
      Promise.resolve(this.reconcileRenamedDependencyIds(file, oldPath)).catch(
        () => {},
      );
    }, DEPENDENCY_NORMALIZE_DEBOUNCE_MS);
    this.renamedDependencyTimers.set(file.path, timer);
  }

  async findDependencyIdentityCollisions(newIds, originFile) {
    const collisions = new Set();
    if (
      !(newIds instanceof Set) ||
      newIds.size === 0 ||
      !this.app.vault ||
      typeof this.app.vault.getMarkdownFiles !== "function"
    ) {
      return collisions;
    }
    const files = this.app.vault.getMarkdownFiles();
    const inventory = await this.getDependencyCandidateInventory();
    const reader = this.getDependencyCandidateReader();
    let blockIdsByPath = null;
    if (
      inventory &&
      inventory.complete &&
      !inventory.superseded &&
      reader &&
      reader.generation === inventory.generation
    ) {
      blockIdsByPath = new Map();
      for (const [path, facts] of inventory.facts) {
        blockIdsByPath.set(
          path,
          facts && Array.isArray(facts.blockIds) ? facts.blockIds : [],
        );
      }
    }
    for (const file of files) {
      if (
        !file ||
        (originFile && file.path === originFile.path) ||
        isExcludedSuccessorVaultPath(file.path)
      ) {
        continue;
      }
      const cachedBlockIds = blockIdsByPath instanceof Map
        ? blockIdsByPath.get(warmCandidateNormalizePath(file.path))
        : undefined;
      if (cachedBlockIds !== undefined) {
        for (const blockId of cachedBlockIds) {
          const canonicalId = dependencyId(file.path, blockId);
          if (canonicalId && newIds.has(canonicalId)) collisions.add(canonicalId);
        }
        continue;
      }
      const openEditor = this.getOpenMarkdownEditor(file.path);
      const text = openEditor && typeof openEditor.getValue === "function"
        ? openEditor.getValue()
        : typeof this.app.vault.cachedRead === "function"
          ? await this.app.vault.cachedRead(file)
          : await this.app.vault.read(file);
      for (const line of splitTextByLineEndings(text)) {
        const blockId = getTrailingBlockId(line.text);
        if (blockId) {
          const canonicalId = dependencyId(file.path, blockId);
          if (canonicalId && newIds.has(canonicalId)) collisions.add(canonicalId);
        }
      }
    }
    return collisions;
  }

  getOpenMarkdownFilePaths() {
    const paths = [];
    if (!this.app.workspace) {
      return paths;
    }

    if (typeof this.app.workspace.getActiveFile === "function") {
      const active = this.app.workspace.getActiveFile();
      if (active && active.path) {
        paths.push(active.path);
      }
    }

    if (typeof this.app.workspace.getLeavesOfType === "function") {
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        const leafFile = leaf && leaf.view && leaf.view.file;
        if (leafFile && leafFile.path) {
          paths.push(leafFile.path);
        }
      }
    }

    return paths;
  }

  async processVaultFileText(file, transform) {
    if (!file || !this.app.vault || typeof transform !== "function") {
      return false;
    }

    let changed = false;
    const applyTransform = (text) => {
      const next = transform(text);
      if (typeof next === "string" && next !== text) {
        changed = true;
        return next;
      }
      return text;
    };

    try {
      const snapshot =
        typeof this.app.vault.cachedRead === "function"
          ? await this.app.vault.cachedRead(file)
          : typeof this.app.vault.read === "function"
            ? await this.app.vault.read(file)
            : null;
      if (typeof snapshot !== "string") return false;
      const planned = applyTransform(snapshot);
      if (planned === snapshot) return false;
      changed = false;
      if (typeof this.app.vault.process === "function") {
        await this.app.vault.process(file, (text) => {
          if (text === snapshot) {
            changed = true;
            return planned;
          }
          return applyTransform(text);
        });
        return changed;
      }

      if (
        typeof this.app.vault.read !== "function" ||
        typeof this.app.vault.modify !== "function"
      ) {
        return false;
      }

      const text = await this.app.vault.read(file);
      const nextText = applyTransform(text);
      if (!changed) {
        return false;
      }

      await this.app.vault.modify(file, nextText);
      return true;
    } catch (error) {
      return false;
    }
  }

}
