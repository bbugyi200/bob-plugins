class BobProseConversionModal extends Modal {
  constructor(app, plugin, view, context) {
    super(app);
    this.plugin = plugin;
    this.view = view;
    this.context = context;
    this.plan = context.plan;
    this.confirming = false;
    this.previewTimer = null;
    this.previewGeneration = 0;
    this.statusMessage = "";
    this.summaryProse = null;
    this.built = false;
  }

  onOpen() {
    this.render();
    if (this.scope && typeof this.scope.register === "function") {
      this.scope.register([], "Escape", () => { this.close(); return false; });
      this.scope.register([], "q", (event) => {
        if (event && (event.target === this.stemInput || event.target === this.summaryInput)) return false;
        this.close();
        return false;
      });
      this.scope.register(["Ctrl"], "[", () => { this.close(); return false; });
      this.scope.register([], "Enter", () => { void this.confirm(); return false; });
    }
    if (this.summaryInput) {
      this.summaryProse = articleAttachProseField(
        this.app,
        this.summaryInput,
        this.context.notePath,
        "bob-prose-conversion-links",
      );
      if (!String(this.summaryInput.value || "").trim() && typeof this.summaryInput.focus === "function") {
        this.summaryInput.focus();
      }
    }
  }

  render() {
    if (!this.built) this.build();
    this.renderDynamic();
  }

  build() {
    const content = this.contentEl;
    content.empty();
    const extracting = this.context.command === "extract";
    content.createEl("h2", { text: extracting ? "Extract prose section?" : "Inline prose note?" });
    this.statusEl = content.createDiv({ cls: "bob-prose-conversion-summary" });

    this.summarySupported = this.context.summarySupported !== false &&
      Object.prototype.hasOwnProperty.call(this.plan || {}, "summary");
    if (extracting && this.summarySupported) {
      const planSummary = this.plan.summary;
      const fromSection = planSummary && planSummary.source === "section";
      if (typeof this.context.summary !== "string") {
        this.context.summary = fromSection && typeof planSummary.text === "string" ? planSummary.text : "";
      }
      this.summaryCaption = this.context.summaryCaption || (fromSection ? "From the section's summary" : "");
      const field = content.createEl("label", { cls: "bob-prose-conversion-summary-field" });
      field.createEl("span", { text: "Summary" });
      // bob-text: prose S17 — the extract summary is authored prose written to the new note.
      this.summaryInput = field.createEl("input", {
        type: "text",
        value: this.context.summary,
        placeholder: "One line on what this piece says",
      });
      this.summaryInput.addEventListener("input", () => {
        this.context.summary = this.summaryInput.value;
        this.queueSummaryPreview();
      });
      if (this.summaryCaption) field.createEl("small", { cls: "bob-prose-conversion-caption", text: this.summaryCaption });
    } else {
      this.summaryInput = null;
      this.summaryCaption = "";
    }

    if (extracting) {
      const stem = content.createEl("label", { cls: "bob-prose-conversion-stem" });
      stem.createEl("span", { text: "New prose note name" });
      // bob-text: literal conversion note stem
      this.stemInput = stem.createEl("input", { type: "text", value: this.context.stem || "" });
      this.stemInput.addEventListener("input", () => {
        this.context.stem = this.stemInput.value;
        this.queueStemPreview();
      });
    } else {
      this.stemInput = null;
    }

    this.findingsEl = content.createDiv({ cls: "bob-prose-conversion-findings-host" });
    this.changesEl = content.createDiv({ cls: "bob-prose-conversion-changes-host" });
    const buttons = content.createEl("div", { cls: "modal-button-container" });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    this.confirmButton = buttons.createEl("button", {
      text: extracting ? "Extract" : "Inline",
      cls: "mod-cta",
    });
    this.confirmButton.addEventListener("click", () => { void this.confirm(); });
    this.built = true;
  }

  renderDynamic() {
    if (!this.built) return;
    const extracting = this.context.command === "extract";
    this.statusEl.empty();
    if (this.statusMessage) this.statusEl.createEl("p", { cls: "bob-prose-conversion-status", text: this.statusMessage });
    if (this.plan.notice) this.statusEl.createEl("p", { cls: "bob-prose-conversion-notice", text: this.plan.notice });
    if (this.plan.status === "refused") {
      const refusal = articleProseConversionRefusalText(this.plan);
      if (refusal) this.statusEl.createEl("p", { cls: "bob-prose-conversion-refusal", text: refusal });
    }
    const summary = articleProseConversionSummary(this.plan);
    if (summary) this.statusEl.createEl("p", { cls: "bob-prose-conversion-counts", text: summary });

    this.findingsEl.empty();
    const findings = Array.isArray(this.plan.findings) ? this.plan.findings : [];
    if (findings.length) {
      const list = this.findingsEl.createEl("ul", { cls: "bob-prose-conversion-findings" });
      for (const finding of findings) {
        const parts = [finding.line ? `Line ${finding.line}` : "", finding.code || "", finding.message || ""]
          .filter(Boolean);
        list.createEl("li", { text: parts.join(" · ") });
      }
    }

    this.changesEl.empty();
    const host = extracting ? this.context.notePath : this.plan.focus && this.plan.focus.path;
    for (const change of Array.isArray(this.plan.changes) ? this.plan.changes : []) {
      const details = this.changesEl.createEl("details", { cls: "bob-prose-conversion-change" });
      details.open = articleProseConversionSamePath(change.path, host);
      details.createEl("summary", { text: `${change.action || "update"}: ${change.path || "affected note"}` });
      details.createEl("pre", { text: change.diff || "No diff was returned." });
    }

    const summaryReady = !extracting || !this.summarySupported ||
      Boolean(String(this.context.summary || "").trim());
    this.confirmButton.disabled = this.confirming || this.plan.status !== "preview" || !summaryReady;
  }

  queueStemPreview() {
    this.queuePreview();
  }

  queueSummaryPreview() {
    this.queuePreview();
  }

  queuePreview() {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    const generation = ++this.previewGeneration;
    const stem = String(this.context.stem || "").trim();
    const summary = this.summarySupported ? String(this.context.summary || "") : undefined;
    this.previewTimer = setTimeout(async () => {
      this.previewTimer = null;
      const result = await this.plugin.articleRunProseConversion("extract", this.context.notePath, {
        line: this.context.line,
        name: stem,
        summary,
      });
      if (generation !== this.previewGeneration) return;
      if (!result.ok) {
        this.plugin.articleReportProseConversionFailure(result);
        return;
      }
      this.context.plan = result.plan;
      this.plan = result.plan;
      this.statusMessage = result.plan.status === "preview" ? "" : articleProseConversionRefusalText(result.plan);
      this.renderDynamic();
    }, 350);
  }

  updatePlan(plan, message = "") {
    this.plan = plan;
    this.context.plan = plan;
    this.statusMessage = message;
    this.renderDynamic();
  }

  async confirm() {
    if (this.confirming || this.plan.status !== "preview") return;
    if (this.context.command === "extract" && this.summarySupported &&
        !String(this.context.summary || "").trim()) {
      this.statusMessage = "Add a one-line summary to extract";
      this.renderDynamic();
      if (this.summaryInput && typeof this.summaryInput.focus === "function") this.summaryInput.focus();
      return;
    }
    this.confirming = true;
    this.renderDynamic();
    const closed = await this.plugin.articleConfirmProseConversion(this.context, this);
    if (closed) this.close();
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

function articleProseConversionSamePath(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const normalize = (path) => path.replace(/\\/g, "/").replace(/\.md$/i, "").toLowerCase();
  return normalize(left) === normalize(right);
}
