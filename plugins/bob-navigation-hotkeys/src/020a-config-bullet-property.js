// Bullet property config loader (split from 020 to stay under the fragment cap). Uses the shared snapshot.
function loadBulletPropertyConfig(options = {}) {
  const detailed = options.detailed === true;
  const fail = (error, notice) => {
    showBulletPropertyNotice(notice, options);
    return detailed ? Object.freeze({ config: null, error }) : null;
  };
  const fsModule =
    options.fsModule === undefined
      ? requireOptionalNodeModule("fs")
      : options.fsModule;
  if (!fsModule || typeof fsModule.readFileSync !== "function") {
    return fail("unreadable", BULLET_PROPERTY_CONFIG_MOBILE_NOTICE);
  }

  const configPath =
    options.configPath ||
    getBulletPropertyConfigPath({
      env: options.env,
      osModule: options.osModule,
    });
  const yamlParser =
    options.parseYaml === undefined ? parseYaml : options.parseYaml;
  if (typeof yamlParser !== "function") {
    return fail("unreadable", "Bullet property config parser is unavailable");
  }

  if (typeof sharedConfigSnapshot === "function") {
    let snapshot = null;
    try {
      snapshot = sharedConfigSnapshot({ configPath, env: options.env, osModule: options.osModule, fsModule, parseYaml: yamlParser });
    } catch (_error) {
      snapshot = null;
    }
    if (snapshot) {
      if (snapshot.status === "missing") {
        return fail(
          "missing",
          `Bullet property config not found: ${configPath}. Run chezmoi apply ~/.config/bob/config.yml.`,
        );
      }
      if (snapshot.status === "unreadable" || snapshot.status === "unstable" || snapshot.status === "unavailable") {
        return fail(
          "unreadable",
          `Could not read bullet property config: ${snapshot.errorCode || snapshot.status}`,
        );
      }
      if (snapshot.status === "invalid") {
        return fail(
          "invalid",
          `Could not parse bullet property config: ${snapshot.parseError && snapshot.parseError.message ? snapshot.parseError.message : String(snapshot.parseError || "invalid")}`,
        );
      }
      if (snapshot.status === "ok") {
        const config = validateBulletPropertyConfig(snapshot.parsed, { ...options, configPath });
        if (detailed) {
          return Object.freeze({ config: config || null, error: config ? null : "invalid" });
        }
        return config;
      }
    }
  }

  let rawConfig;
  try {
    rawConfig = fsModule.readFileSync(configPath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return fail(
        "missing",
        `Bullet property config not found: ${configPath}. Run chezmoi apply ~/.config/bob/config.yml.`,
      );
    }
    return fail(
      "unreadable",
      `Could not read bullet property config: ${
        error && error.message ? error.message : String(error)
      }`,
    );
  }

  let parsedConfig;
  try {
    parsedConfig = yamlParser(rawConfig);
  } catch (error) {
    return fail(
      "invalid",
      `Could not parse bullet property config: ${
        error && error.message ? error.message : String(error)
      }`,
    );
  }

  const config = validateBulletPropertyConfig(parsedConfig, {
    ...options,
    configPath,
  });
  if (detailed) {
    return Object.freeze({
      config: config || null,
      error: config ? null : "invalid",
    });
  }
  return config;
}

