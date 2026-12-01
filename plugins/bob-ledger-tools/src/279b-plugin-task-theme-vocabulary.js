// --- Vocabulary-name predicate for Pomodoro closure ------------------------
// Mirror of bob-cli `Catalog::mintable_name`: with a configured `types:`
// vocabulary, a user-authored write may only mint (or rename to) names whose
// every `+` component is a configured type. Inventory labels fail; composites
// of types pass. With no (or an invalid) vocabulary everything stays
// mintable, and an empty name has no components to fail. Never throws: any
// failure degrades to mintable so the pickers stay usable.
function apiThemesIsVocabularyName(host, name) {
  try {
    const rows = host && typeof host.pomodoroThemesConfiguredRows === "function"
      ? host.pomodoroThemesConfiguredRows()
      : null;
    if (!Array.isArray(rows) || rows.length === 0) {
      return true;
    }
    const sources = host && typeof host.taskTypeSources === "function"
      ? host.taskTypeSources()
      : { vocab: null, exempt: [], inventory: [] };
    const components = typeComponents(name, sources);
    if (components.length === 0) {
      return true;
    }
    return components.every((component) => component && component.isType === true);
  } catch (_error) {
    return true;
  }
}
