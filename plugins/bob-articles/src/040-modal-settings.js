function articleDefaultSettings() {
  return {
    formatOnSave: true,
    formatOnLeave: true,
    bobPath: "",
    articleTypeface: "serif",
    staleNumberHints: true,
  };
}

class BobArticleAdoptModal extends Modal {
  constructor(app, plugin, view, sent, formatted, changes, plan, requestGeneration, summarySupported = false) {
    super(app);
    this.plugin = plugin;
    this.view = view;
    this.sent = sent;
    this.formatted = formatted;
    this.changes = changes;
    this.plan = plan;
    this.requestGeneration = requestGeneration;
    this.summarySupported = summarySupported;
    this.summaryRequired = summarySupported && Boolean(
      plan.outline && plan.outline.summary === null,
    );
    this.previewTimer = null;
    this.previewGeneration = 0;
    this.previewPending = false;
    this.previewCurrent = !this.summaryRequired;
    this.confirming = false;
    this.statusMessage = "";
    this.summaryProse = null;
    this.built = false;
  }

  onOpen() {
    this.render();
    if (this.scope && typeof this.scope.register === "function") {
      this.scope.register([], "Escape", () => { this.close(); return false; });
      this.scope.register([], "q", (event) => {
        if (event && event.target === this.summaryInput) return false;
        this.close();
        return false;
      });
      this.scope.register(["Ctrl"], "[", () => { this.close(); return false; });
      this.scope.register([], "Enter", () => { void this.confirm(); return false; });
    }
    if (this.summaryRequired && this.summaryInput) {
      this.summaryProse = articleAttachProseField(
        this.app,
        this.summaryInput,
        this.view && this.view.file && this.view.file.path,
        "bob-articles-adopt-links",
      );
      if (typeof this.summaryInput.focus === "function") this.summaryInput.focus();
    }
  }

  render() {
    if (!this.built) this.build();
    this.renderDynamic();
  }

  build() {
    const content = this.contentEl;
    content.empty();
    content.createEl("h2", { text: "Convert note to prose note?" });
    this.noticeEl = content.createDiv({ cls: "bob-articles-adopt-notice" });
    this.statusEl = content.createDiv({ cls: "bob-articles-adopt-status" });

    if (this.summaryRequired) {
      const field = content.createEl("label", { cls: "bob-articles-adopt-summary" });
      field.createEl("span", { text: "Summary" });
      // bob-text: prose S18 — the adoption summary is authored prose written to frontmatter.
      this.summaryInput = field.createEl("input", {
        type: "text",
        value: "",
        placeholder: "One line on what this piece says",
      });
      this.summaryInput.addEventListener("input", () => this.queueSummaryPreview());
    } else {
      this.summaryInput = null;
    }

    this.diffEl = content.createDiv({ cls: "bob-articles-adopt-diff" });
    this.numbersEl = content.createDiv({ cls: "bob-articles-replaced-host" });
    const buttons = content.createEl("div", { cls: "modal-button-container" });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    this.convertButton = buttons.createEl("button", { text: "Convert", cls: "mod-cta" });
    this.convertButton.addEventListener("click", () => { void this.confirm(); });
    this.built = true;
  }

  renderDynamic() {
    if (!this.built) return;
    this.noticeEl.empty();
    this.noticeEl.createEl("p", { text: this.plan.notice || "Adopted as a prose note" });
    this.statusEl.empty();
    if (this.statusMessage) this.statusEl.createEl("p", { text: this.statusMessage });

    this.diffEl.empty();
    for (const item of articleEditPreviewLines(this.sent, this.plan.edits)) {
      this.diffEl.createEl("div", {
        cls: `bob-articles-diff-${item.kind}`,
        text: item.kind === "remove" ? `− ${item.text}` : item.kind === "add" ? `+ ${item.text}` : item.text,
      });
    }

    this.numbersEl.empty();
    const replaced = Array.isArray(this.plan.replaced) ? this.plan.replaced : [];
    const numbers = this.numbersEl.createEl("p", { cls: "bob-articles-replaced" });
    numbers.createEl("strong", { text: "Numbers replaced: " });
    numbers.appendText(replaced.length ? replaced.map((item) => `${item.token} → ${item.number}`).join(", ") : "none");

    const summaryReady = !this.summaryRequired || Boolean(String(this.summaryInput && this.summaryInput.value || "").trim());
    this.convertButton.disabled = this.confirming || this.previewPending || !this.previewCurrent || !summaryReady;
  }

  queueSummaryPreview() {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    const generation = ++this.previewGeneration;
    const summary = String(this.summaryInput && this.summaryInput.value || "");
    this.previewPending = true;
    this.previewCurrent = false;
    this.renderDynamic();
    this.previewTimer = setTimeout(async () => {
      this.previewTimer = null;
      const result = await this.plugin.articleRunPlan("adopt", this.view.file.path, this.sent, { summary });
      if (generation !== this.previewGeneration) return;
      this.previewPending = false;
      if (!result.ok) {
        this.statusMessage = result.message || result.detail || "bob could not refresh the prose adoption preview.";
        this.plugin.articleReportRunFailure(result);
        this.renderDynamic();
        return;
      }
      const plan = result.plan;
      if (plan.status === "skipped" || plan.status === "error") {
        this.statusMessage = plan.notice || plan.reason && plan.reason.message || "bob could not preview this prose adoption.";
        this.previewCurrent = false;
        this.renderDynamic();
        return;
      }
      try {
        this.formatted = articleApplyEditsToText(this.sent, plan.edits);
        this.changes = articleBuildChanges(this.sent, plan.edits);
        if (articleApplyChangesToText(this.sent, this.changes) !== this.formatted) throw new Error("invalid adoption preview edits");
      } catch (_error) {
        this.previewCurrent = false;
        this.statusMessage = "bob returned edits that could not be applied.";
        this.renderDynamic();
        return;
      }
      this.plan = plan;
      this.statusMessage = "";
      this.previewCurrent = true;
      this.renderDynamic();
    }, 350);
  }

  async confirm() {
    if (this.confirming || this.convertButton.disabled) return;
    this.confirming = true;
    this.renderDynamic();
    const committed = await this.plugin.articleCommitAdoption(
      this.view,
      this.sent,
      this.formatted,
      this.changes,
      this.plan,
      this.requestGeneration,
    );
    if (committed) this.close();
    else {
      this.confirming = false;
      this.renderDynamic();
    }
  }

  onClose() {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewTimer = null;
    this.previewGeneration += 1;
    try {
      if (this.summaryProse && typeof this.summaryProse.detach === "function") this.summaryProse.detach();
    } catch (_error) {
      // Closing never depends on the optional navigation field cleanup.
    }
    this.summaryProse = null;
    this.contentEl.empty();
  }
}

class BobArticlesSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Bob Prose" });
    new Setting(containerEl)
      .setName("Format on save")
      .setDesc("Ask bob to format a prose note before saving it.")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.formatOnSave)
        .onChange(async (value) => {
          this.plugin.settings.formatOnSave = value;
          await this.plugin.saveData(this.plugin.settings);
        }));
    new Setting(containerEl)
      .setName("Format when leaving the note")
      .setDesc("Format the saved prose note after it stops being active.")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.formatOnLeave)
        .onChange(async (value) => {
          this.plugin.settings.formatOnLeave = value;
          await this.plugin.saveData(this.plugin.settings);
        }));
    new Setting(containerEl)
      .setName("Prose typeface")
      .setDesc("Serif body text with the theme's heading face, or keep the theme typeface.")
      .addDropdown((dropdown) => dropdown
        .addOption("serif", "Serif")
        .addOption("theme", "Theme")
        .setValue(this.plugin.settings.articleTypeface || "serif")
        .onChange(async (value) => {
          this.plugin.settings.articleTypeface = value === "theme" ? "theme" : "serif";
          await this.plugin.saveData(this.plugin.settings);
          this.plugin.articleRefreshViewClasses();
        }));
    new Setting(containerEl)
      .setName("Show stale-number hints")
      .setDesc("After you pause typing, underline section numbers that will change on save.")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.staleNumberHints !== false)
        .onChange(async (value) => {
          this.plugin.settings.staleNumberHints = value;
          await this.plugin.saveData(this.plugin.settings);
        }));
    new Setting(containerEl)
      .setName("bob path")
      .setDesc("Leave blank to find bob in its usual install locations or on PATH.")
      // bob-text: literal articles API key
      .addText((text) => text
        .setPlaceholder("Auto")
        .setValue(this.plugin.settings.bobPath)
        .onChange(async (value) => {
          this.plugin.settings.bobPath = value.trim();
          await this.plugin.saveData(this.plugin.settings);
        }));
  }
}
