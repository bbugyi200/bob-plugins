const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { NavigationHotkeysPlugin, notices } = require("./navigation-hotkeys-harness.cjs");

function makePlugin() {
  const plugin = new NavigationHotkeysPlugin();
  const root = { path: "root.md", extension: "md" };
  const lookups = [];
  const opened = [];
  plugin.app = {
    vault: {
      getAbstractFileByPath(notePath) {
        lookups.push(notePath);
        return notePath === "root.md" ? root : null;
      },
    },
  };
  plugin.isMarkdownFile = (file) => Boolean(file && file.extension === "md");
  plugin.captureActiveFilePosition = () => {};
  plugin.openMarkdownFileWithLeafReuse = async (file, failureNotice) => {
    opened.push({ file, failureNotice });
    return true;
  };
  return { plugin, root, lookups, opened };
}

test("Open vault root opens the exact root.md path", async () => {
  const { plugin, root, lookups, opened } = makePlugin();

  assert.equal(await plugin.openVaultRoot(), true);
  assert.deepEqual(lookups, ["root.md"]);
  assert.deepEqual(opened, [{ file: root, failureNotice: "Could not open vault root" }]);
});

test("Open vault root reports when root.md is missing", async () => {
  const { plugin } = makePlugin();
  plugin.app.vault.getAbstractFileByPath = () => null;
  notices.length = 0;

  assert.equal(await plugin.openVaultRoot(), false);
  assert.deepEqual(notices, ["No vault root yet — root.md is missing"]);
});

test("Ctrl+- on root.md reports that it is already at the vault root", async () => {
  const { plugin } = makePlugin();
  plugin.app.workspace = { getActiveFile: () => ({ path: "root.md" }) };
  plugin.openFrontmatterLink = async () => {
    assert.fail("root.md must not resolve a parent link");
  };
  notices.length = 0;

  await plugin.openParentNote();
  assert.deepEqual(notices, ["Already at the vault root"]);
});

test("Open vault root command is registered without an unverified default chord", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../plugins/bob-navigation-hotkeys/src/490-plugin-lifecycle.js"),
    "utf8",
  );
  const command = /id: "open-vault-root",\s*name: "Open vault root",\s*callback: \(\) => this\.openVaultRoot\(\),/;

  assert.match(source, command);
  const registered = source.slice(source.search(command), source.search(command) + 200);
  assert.doesNotMatch(registered, /hotkeys\s*:/);
});
