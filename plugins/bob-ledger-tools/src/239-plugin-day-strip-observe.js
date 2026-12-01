// Day strip visibility observer: extracted from the registry so the
// registry fragment stays within the 1000-line budget. Behavior unchanged.
class BobLedgerToolsDayStripObserveMixin {
  dayStripObserve(record) {
    try {
      if (!record) {
        return;
      }
      let Observer = null;
      try {
        Observer =
          typeof IntersectionObserver !== "undefined"
            ? IntersectionObserver
            : null;
      } catch (error) {
        Observer = null;
      }
      if (typeof Observer !== "function") {
        this.bankBadgeMarkFenceVisible
          ? this.bankBadgeMarkFenceVisible(record)
          : (record.visible = true);
        return;
      }
      try {
        if (
          record.observer &&
          typeof record.observer.disconnect === "function"
        ) {
          record.observer.disconnect();
        }
      } catch (error) {
        // Observer reset is best-effort.
      }
      const observer = new Observer((entries) => {
        try {
          const list = Array.isArray(entries) ? entries : [];
          for (const entry of list) {
            if (entry && typeof entry.isIntersecting === "boolean") {
              record.visible = entry.isIntersecting;
            }
          }
          // Processors can receive detached elements: re-check the
          // popover/embed/canvas exclusion on every callback so tests and
          // the real DOM agree.
          if (record && record.kind === "plan" && record.planView && record.planView.el) {
            try {
              const blockEl = record.planView.el;
              let excluded = false;
              try {
                excluded =
                  typeof dayStripPlanHostExcluded === "function" &&
                  dayStripPlanHostExcluded(blockEl);
              } catch (error) {
                excluded = false;
              }
              if (excluded && typeof this.dayStripReleasePlanHost === "function") {
                this.dayStripReleasePlanHost(record.planView);
                return;
              }
            } catch (error) {
              // Exclusion re-check is best-effort.
            }
          }
          if (record.visible !== false) {
            record.visible = true;
            this.dayStripCheck(record);
            try {
              if (typeof this.bankBadgeMarkFenceVisible === "function") this.bankBadgeMarkFenceVisible(record);
            } catch (error) {}
          }
        } catch (error) {
          // Observation is best-effort.
        }
      });
      record.observer = observer;
      if (record.el && typeof observer.observe === "function") {
        observer.observe(record.el);
      }
    } catch (error) {
      try {
        record.visible = true;
      } catch (inner) {
        // Visibility is best-effort.
      }
    }
  }
}
