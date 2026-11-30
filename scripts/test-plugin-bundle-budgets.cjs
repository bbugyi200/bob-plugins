// Plugin bundle ceilings (phase budgets): file byte sizes must stay under the
// checked-in ceilings in scripts/plugin-bundle-budgets.json. Normal test/build
// runs never regenerate or raise ceilings; update the JSON only by deliberate
// review with a new SHA and bytes baseline.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const REPO_ROOT = path.resolve(__dirname, "..");
const BUDGET_PATH = path.join(REPO_ROOT, "scripts", "plugin-bundle-budgets.json");

function loadBudgets(budgetPath = BUDGET_PATH) {
  const raw = JSON.parse(fs.readFileSync(budgetPath, "utf8"));
  assert.equal(raw.version, 1, "bundle budget schema version must be 1");
  assert.ok(raw.bundles && typeof raw.bundles === "object", "budgets must map plugin ids");
  return raw;
}

function manifestBundleIds(repoRoot = REPO_ROOT) {
  const pluginsDir = path.join(repoRoot, "plugins");
  return fs
    .readdirSync(pluginsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => {
      try {
        return (
          fs.existsSync(path.join(pluginsDir, name, "main.js")) &&
          fs.existsSync(path.join(pluginsDir, name, "manifest.json"))
        );
      } catch {
        return false;
      }
    })
    .sort();
}

function bundleBytes(repoRoot, pluginId) {
  return fs.statSync(path.join(repoRoot, "plugins", pluginId, "main.js")).size;
}

function checkBundles({ repoRoot = REPO_ROOT, budgets } = {}) {
  const failures = [];
  const seen = new Set();
  for (const [pluginId, entry] of Object.entries(budgets.bundles)) {
    seen.add(pluginId);
    const ceiling = entry && entry.ceiling;
    if (
      typeof ceiling !== "number" ||
      !Number.isFinite(ceiling) ||
      !Number.isInteger(ceiling) ||
      ceiling <= 0
    ) {
      failures.push(
        `[${pluginId}] invalid ceiling ${JSON.stringify(ceiling)}: must be a positive integer byte count`,
      );
      continue;
    }
    let actual;
    try {
      actual = bundleBytes(repoRoot, pluginId);
    } catch {
      failures.push(`[${pluginId}] missing bundle plugins/${pluginId}/main.js (ceiling ${ceiling} bytes)`);
      continue;
    }
    if (actual > ceiling) {
      failures.push(
        `[${pluginId}] ${actual} bytes exceeds ceiling ${ceiling} bytes by ${actual - ceiling} bytes`,
      );
    }
  }
  for (const pluginId of manifestBundleIds(repoRoot)) {
    if (!seen.has(pluginId)) {
      failures.push(
        `[${pluginId}] newly added plugin without a ceiling: add ceil(bytes * 1.05) to plugin-bundle-budgets.json by review`,
      );
    }
  }
  for (const pluginId of seen) {
    if (!manifestBundleIds(repoRoot).includes(pluginId)) {
      failures.push(`[${pluginId}] stale budget entry: no manifest-backed plugins/${pluginId}/main.js exists`);
    }
  }
  return failures;
}

test("plugin bundles fit their checked-in ceilings", () => {
  const budgets = loadBudgets();
  const failures = checkBundles({ budgets });
  assert.deepEqual(failures, [], `bundle ceiling violations:\n${failures.join("\n")}`);
});

test("gate rejects invalid ceilings, oversized, new, and removed plugins", () => {
  const os = require("node:os");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bob-bundle-budget-test-"));
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pluginsDir = path.join(root, "plugins");
  fs.mkdirSync(path.join(pluginsDir, "alpha"), { recursive: true });
  fs.mkdirSync(path.join(pluginsDir, "beta"), { recursive: true });
  fs.writeFileSync(path.join(pluginsDir, "alpha", "main.js"), Buffer.alloc(100, "a"));
  fs.writeFileSync(path.join(pluginsDir, "alpha", "manifest.json"), "{}");
  fs.writeFileSync(path.join(pluginsDir, "beta", "main.js"), Buffer.alloc(50, "b"));
  fs.writeFileSync(path.join(pluginsDir, "beta", "manifest.json"), "{}");

  // Boundary passes: actual == ceiling.
  let failures = checkBundles({
    repoRoot: root,
    budgets: { bundles: { alpha: { ceiling: 100 }, beta: { ceiling: 50 } } },
  });
  assert.deepEqual(failures, []);

  // Oversized by one byte fails with plugin, actual, ceiling, and excess.
  failures = checkBundles({
    repoRoot: root,
    budgets: { bundles: { alpha: { ceiling: 100 }, beta: { ceiling: 49 } } },
  });
  assert.equal(failures.length, 1);
  assert.match(failures[0], /\[beta\].*50 bytes.*ceiling 49 bytes.*by 1 byte/);

  // Missing/nonfinite/nonpositive ceilings fail.
  for (const bad of [undefined, NaN, Infinity, 0, -5, 12.5, "100"]) {
    failures = checkBundles({
      repoRoot: root,
      budgets: { bundles: { alpha: { ceiling: bad }, beta: { ceiling: 50 } } },
    });
    assert.ok(
      failures.some((line) => line.includes("[alpha]") && line.includes("invalid ceiling")),
      `bad ceiling ${String(bad)} must fail`,
    );
  }

  // New plugin without a ceiling fails.
  fs.mkdirSync(path.join(pluginsDir, "gamma"), { recursive: true });
  fs.writeFileSync(path.join(pluginsDir, "gamma", "main.js"), Buffer.alloc(10, "c"));
  fs.writeFileSync(path.join(pluginsDir, "gamma", "manifest.json"), "{}");
  failures = checkBundles({
    repoRoot: root,
    budgets: { bundles: { alpha: { ceiling: 100 }, beta: { ceiling: 50 } } },
  });
  assert.ok(failures.some((line) => line.includes("[gamma]") && line.includes("without a ceiling")));

  // Removed plugin (stale entry) fails.
  failures = checkBundles({
    repoRoot: root,
    budgets: {
      bundles: {
        alpha: { ceiling: 100 },
        beta: { ceiling: 50 },
        gamma: { ceiling: 11 },
        retired: { ceiling: 10 },
      },
    },
  });
  assert.ok(failures.some((line) => line.includes("[retired]") && line.includes("stale")));

  // Missing bundle file fails.
  fs.rmSync(path.join(pluginsDir, "beta", "main.js"));
  failures = checkBundles({
    repoRoot: root,
    budgets: {
      bundles: {
        alpha: { ceiling: 100 },
        beta: { ceiling: 50 },
        gamma: { ceiling: 11 },
      },
    },
  });
  assert.ok(failures.some((line) => line.includes("[beta]") && line.includes("missing bundle")));
});

module.exports = { checkBundles, loadBudgets, manifestBundleIds };
