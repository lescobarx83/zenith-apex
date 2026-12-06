import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  computeRootTokens,
  getResolvedRuleProps,
  getRulesMatching,
  loadStylesheetRules,
} from "./helpers/css-tokens.mjs";
import {
  createDomEnvironment,
  createTauriMock,
  makeDefaultRuntimeStatus,
} from "./helpers/dom-shim.mjs";
import { registerTsLoader, WORKSPACE_ROOT } from "./helpers/ts-loader.mjs";
import {
  assertContrast,
  compositeLayers,
  parseColor,
} from "./helpers/wcag.mjs";

registerTsLoader();

const ACCENTS = ["violet", "cyan", "emerald", "rose", "amber", "mono"];
const THEMES = ["dark", "light"];

let cachedCargoTest = null;
function runCargoTestOnce() {
  if (cachedCargoTest) return cachedCargoTest;
  const output = execFileSync(
    "cargo",
    ["test", "--manifest-path", path.join(WORKSPACE_ROOT, "src-tauri/Cargo.toml")],
    { cwd: WORKSPACE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  cachedCargoTest = output;
  return output;
}

function normalizeCssValue(val) {
  return String(val ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function findButtonByText(container, text) {
  return container
    .querySelectorAll("button")
    .find((btn) => btn.textContent.includes(text));
}

// ============================================================================
// F1 — Dirty State Tracking (5 tests)
// ============================================================================

test("T1-F1-01: SettingsApp starts clean with ✓ Configuración al día and disabled Guardar cambios", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const footer = mounted.container.querySelector(".settings-footer");
    assert.ok(footer, "Missing .settings-footer");
    assert.match(
      footer.textContent,
      /✓\s*Configuración al día/,
      `Expected clean footer indicator '✓ Configuración al día', got: '${footer.textContent.trim()}'`,
    );
    const saveBtn = findButtonByText(footer, "Guardar cambios");
    assert.ok(saveBtn, "Missing Guardar cambios button");
    assert.equal(saveBtn.disabled, true, "Guardar cambios must be disabled when clean");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F1-02: Editing Appearance marks SettingsApp dirty (● Cambios sin guardar) and enables Guardar cambios", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const cyanBtn = findButtonByText(mounted.container, "Cyan");
    assert.ok(cyanBtn, "Missing Cyan swatch button");
    await mounted.runAct(async () => {
      cyanBtn.click();
    });

    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(
      footer.textContent,
      /●\s*Cambios sin guardar/,
      `Expected dirty footer indicator '● Cambios sin guardar', got: '${footer.textContent.trim()}'`,
    );
    const saveBtn = findButtonByText(footer, "Guardar cambios");
    assert.equal(saveBtn.disabled, false, "Guardar cambios must be enabled when dirty");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F1-03: Editing Behavior / Model / Environment persists dirty state across tab switches", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const behaviorTab = findButtonByText(mounted.container, "Comportamiento");
    await mounted.runAct(async () => {
      behaviorTab.click();
    });
    const blurToggle = mounted.container.querySelector('[aria-label="Colapsar al hacer clic fuera"]');
    assert.ok(blurToggle, "Missing collapseOnBlur toggle");
    await mounted.runAct(async () => {
      blurToggle.click();
    });

    const memoryTab = findButtonByText(mounted.container, "Memoria");
    await mounted.runAct(async () => {
      memoryTab.click();
    });

    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(
      footer.textContent,
      /●\s*Cambios sin guardar/,
      "Dirty indicator must persist across tab switches",
    );
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, false);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F1-04: Manually reverting edit back to saved value returns SettingsApp to clean state", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ accentColor: "violet" });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Cyan").click();
    });
    assert.match(
      mounted.container.querySelector(".settings-footer").textContent,
      /●\s*Cambios sin guardar/,
    );

    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Violet").click();
    });
    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(
      footer.textContent,
      /✓\s*Configuración al día/,
      "Reverting accent back to saved value must clear dirty indicator",
    );
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F1-05: Saving updates snapshot, clears apiKeyInput, and returns footer to clean state", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    const keyInput = mounted.container.querySelector("#apex-api-key");
    assert.ok(keyInput, "Missing #apex-api-key");
    await mounted.runAct(async () => {
      dom.setElementValue(keyInput, "AIzaTestKey12345");
    });

    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(footer.textContent, /●\s*Cambios sin guardar/);

    const form = mounted.container.querySelector("form.settings-content");
    await mounted.runAct(async () => {
      dom.submitForm(form);
      await dom.flush(20);
    });

    const saveCalls = tauri.getInvokeCalls().filter((c) => c.cmd === "update_settings");
    assert.equal(saveCalls.length, 1);
    assert.equal(saveCalls[0].args.payload.apiKey, "AIzaTestKey12345");
    assert.equal(mounted.container.querySelector("#apex-api-key").value, "");
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F2 — Secondary Restaurar Button (5 tests)
// ============================================================================

test("T1-F2-01: SettingsApp footer renders secondary Restaurar button alongside Guardar cambios", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const actions = mounted.container.querySelector(".settings-footer__actions");
    assert.ok(actions, "Missing .settings-footer__actions");
    const restoreBtn = findButtonByText(actions, "Restaurar");
    assert.ok(restoreBtn, "Missing secondary Restaurar button in .settings-footer__actions");
    assert.equal(restoreBtn.type, "button");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F2-02: Restaurar button is disabled when form has no unsaved changes", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    assert.equal(restoreBtn.disabled, true, "Restaurar must be disabled when clean");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F2-03: Restaurar reverts edits across multiple tabs without calling update_settings", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    themeMode: "dark",
    accentColor: "violet",
    timeoutSecs: 30,
    clipboardBin: "wl-paste",
  });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Claro (Pearl)").click();
      findButtonByText(mounted.container, "Rose").click();
    });
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Entorno").click();
    });
    const clipInput = mounted.container.querySelector("#apex-clipboard");
    await mounted.runAct(async () => {
      dom.setElementValue(clipInput, "xclip");
    });
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    await mounted.runAct(async () => {
      dom.setElementValue(mounted.container.querySelector("#apex-api-key"), "secret-xyz");
    });

    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    assert.equal(restoreBtn.disabled, false);

    await mounted.runAct(async () => {
      restoreBtn.click();
    });

    assert.equal(mounted.container.querySelector("#apex-api-key").value, "");
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Entorno").click();
    });
    assert.equal(mounted.container.querySelector("#apex-clipboard").value, "wl-paste");
    assert.equal(
      tauri.getInvokeCalls().filter((c) => c.cmd === "update_settings").length,
      0,
    );
  } finally {
    await mounted.unmount();
  }
});

test("T1-F2-04: Restaurar reverts live useThemeSync attributes and --zenith-glass-alpha on documentElement", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    themeMode: "dark",
    accentColor: "violet",
    glassOpacity: 90,
  });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const slider = mounted.container.querySelector('input[aria-label="Opacidad del cristal"]');
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Claro (Pearl)").click();
      findButtonByText(mounted.container, "Amber").click();
      dom.setElementValue(slider, "74");
    });

    assert.equal(dom.document.documentElement.dataset.theme, "light");
    assert.equal(dom.document.documentElement.dataset.accent, "amber");

    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    await mounted.runAct(async () => {
      restoreBtn.click();
    });

    assert.equal(dom.document.documentElement.dataset.theme, "dark");
    assert.equal(dom.document.documentElement.dataset.accent, "violet");
    assert.equal(
      dom.document.documentElement.style.getPropertyValue("--zenith-glass-alpha"),
      "0.9",
    );
  } finally {
    await mounted.unmount();
  }
});

test("T1-F2-05: Restablecer apariencia marks dirty and Restaurar restores saved snapshot", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ accentColor: "emerald", mascotStyle: "cat" });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Restablecer apariencia").click();
    });
    assert.equal(dom.document.documentElement.dataset.accent, "violet");
    assert.match(
      mounted.container.querySelector(".settings-footer").textContent,
      /●\s*Cambios sin guardar/,
    );

    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    await mounted.runAct(async () => {
      restoreBtn.click();
    });

    assert.equal(dom.document.documentElement.dataset.accent, "emerald");
    assert.match(
      mounted.container.querySelector(".settings-footer").textContent,
      /✓\s*Configuración al día/,
    );
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F3 — Backend Settings Persistence, Validation & Event (5 tests)
// ============================================================================

test("T1-F3-01: Rust cargo test verifies UserSettings round-trip and Unix 0o600 permissions", () => {
  const out = runCargoTestOnce();
  assert.match(out, /config::tests::persist_and_load_round_trip_and_permissions \.\.\. ok/);
  assert.match(out, /config::tests::persist_atomically_replaces_existing_file_with_0o600_and_leaves_no_tmp \.\.\. ok/);
  const configRs = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "src-tauri/src/config.rs"),
    "utf8",
  );
  assert.match(configRs, /0o600/);
});

test("T1-F3-02: Rust cargo test verifies valid enum validation and RuntimeStatus mapping", () => {
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::validate_and_normalize_accepts_all_valid_enums_and_clamps_opacity \.\.\. ok/);
});

test("T1-F3-03: Rust cargo test verifies glass_opacity clamping to [70, 100]", () => {
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::validate_and_normalize_accepts_all_valid_enums_and_clamps_opacity \.\.\. ok/);
});

test("T1-F3-04: window.rs emits zenith://settings-updated with RuntimeStatus after update_settings", () => {
  const windowRs = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "src-tauri/src/window.rs"),
    "utf8",
  );
  assert.match(windowRs, /app\.emit\("zenith:\/\/settings-updated",\s*&status\)/);
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::runtime_status_from_app_config_and_camel_case_json \.\.\. ok/);
});

test("T1-F3-05: Rust cargo test verifies api_key preservation and clear_api_key precedence", () => {
  const out = runCargoTestOnce();
  assert.match(out, /config::tests::update_config_at_path_updates_rwlock_and_handles_api_key_lifecycle \.\.\. ok/);
});

// ============================================================================
// F4 — Live Multi-Window Sync in Notch (5 tests)
// ============================================================================

test("T1-F4-01: App subscribes to zenith://settings-updated on mount and cleans up on unmount", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  assert.equal(tauri.getListenerCount("zenith://settings-updated"), 1);
  await mounted.unmount();
  assert.equal(tauri.getListenerCount("zenith://settings-updated"), 0);
  assert.ok(tauri.getUnlistenCalls().includes("zenith://settings-updated"));
});

test("T1-F4-02: zenith://settings-updated live-propagates theme, accent, fontFamily, and fontSize", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      await tauri.emitEvent(
        "zenith://settings-updated",
        makeDefaultRuntimeStatus({
          themeMode: "light",
          accentColor: "cyan",
          fontFamily: "mono",
          fontSize: "lg",
        }),
      );
    });

    const ds = dom.document.documentElement.dataset;
    assert.equal(ds.theme, "light");
    assert.equal(ds.accent, "cyan");
    assert.equal(ds.font, "mono");
    assert.equal(ds.fontSize, "lg");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F4-03: zenith://settings-updated live-propagates mascotStyle, islandStyle, and showAura", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      await tauri.emitEvent(
        "zenith://settings-updated",
        makeDefaultRuntimeStatus({
          mascotStyle: "cat",
          islandStyle: "notch",
          showAura: false,
        }),
      );
    });

    assert.ok(mounted.container.querySelector(".apex-neko"), "Expected .apex-neko SVG");
    assert.ok(
      dom.document.documentElement.classList.contains("island-style-notch"),
      "Expected .island-style-notch on html",
    );
    assert.ok(mounted.container.querySelector(".island-shell--notch"));
    assert.equal(dom.document.documentElement.dataset.aura, "off");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F4-04: zenith://settings-updated live-propagates glassOpacity without making glass opaque", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ glassOpacity: 90 });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      await tauri.emitEvent(
        "zenith://settings-updated",
        makeDefaultRuntimeStatus({ glassOpacity: 78 }),
      );
    });

    const alphaVar = Number(
      dom.document.documentElement.style.getPropertyValue("--zenith-glass-alpha"),
    );
    assert.ok(
      Number.isFinite(alphaVar) && alphaVar > 0 && alphaVar < 0.9,
      `Expected modulated translucent --zenith-glass-alpha < 0.90 at 78% opacity, got ${alphaVar}`,
    );

    const { rules } = loadStylesheetRules();
    const { resolved } = computeRootTokens(rules, {
      theme: "dark",
      glassOpacity: 78,
    });
    const bg = parseColor(resolved["--zenith-bg-glass"]);
    assert.ok(bg.a < 0.9 && bg.a > 0.5, `Expected modulated glass alpha < 0.9, got ${bg.a}`);
    assert.match(resolved["--zenith-blur"], /blur\(24px\)/);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F4-05: zenith://settings-updated live-propagates defaultModel, defaultWebSearch, collapseOnBlur, and clipboardBin", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });

    await mounted.runAct(async () => {
      await tauri.emitEvent(
        "zenith://settings-updated",
        makeDefaultRuntimeStatus({
          defaultModel: "gemini-3.8-flash",
          defaultWebSearch: true,
          collapseOnBlur: false,
          clipboardBin: "xclip",
        }),
      );
    });

    const select = mounted.container.querySelector(".model-select");
    assert.equal(select.value, "gemini-3.8-flash");
    assert.ok(mounted.container.querySelector(".dock-action-btn--web"));
    const clipBtn = mounted.container.querySelector('button[aria-label*="Portapapeles"]');
    assert.match(clipBtn.getAttribute("aria-label"), /xclip/);

    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
    });
    assert.ok(
      mounted.container.querySelector(".island-shell--expanded"),
      "Notch must stay expanded on blur when collapseOnBlur=false",
    );
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F5 — Liquid Glass 2026 Optical Material (5 tests)
// ============================================================================

test("T1-F5-01: Light mode Liquid Glass 2026 tokens match exact RGB, blur(24px) saturate(170%), border, and shadow", () => {
  const { rules } = loadStylesheetRules();
  const shellProps = getResolvedRuleProps(rules, ".island-shell", {
    theme: "light",
    glassOpacity: 100,
  });
  const bg = parseColor(shellProps["background-color"]);
  assert.equal(Math.round(bg.r), 248, `Expected R=248 in Light Liquid Glass, got ${bg.r}`);
  assert.equal(Math.round(bg.g), 249, `Expected G=249 in Light Liquid Glass, got ${bg.g}`);
  assert.equal(Math.round(bg.b), 252, `Expected B=252 in Light Liquid Glass, got ${bg.b}`);
  assert.ok(bg.a >= 0.78 && bg.a <= 0.94, `Expected translucent alpha around 0.84, got ${bg.a}`);

  assert.equal(
    normalizeCssValue(shellProps["backdrop-filter"]),
    "blur(24px) saturate(170%)",
  );
  assert.match(
    normalizeCssValue(shellProps["border"]),
    /1px solid rgba\(255,\s*255,\s*255,\s*0\.75\)/,
  );
  const shadow = normalizeCssValue(shellProps["box-shadow"]);
  assert.match(shadow, /inset 0 1px 0(?: 0)? rgba\(255,\s*255,\s*255,\s*0\.9\)/);
  assert.match(shadow, /0 10px 28px -6px rgba\(0,\s*0,\s*0,\s*0\.28\)/);
});

test("T1-F5-02: Dark mode Liquid Glass 2026 tokens match exact RGB, blur(24px) saturate(160%), border, and shadow", () => {
  const { rules } = loadStylesheetRules();
  const shellProps = getResolvedRuleProps(rules, ".island-shell", {
    theme: "dark",
    glassOpacity: 100,
  });
  const bg = parseColor(shellProps["background-color"]);
  assert.equal(Math.round(bg.r), 12, `Expected R=12 in Dark Liquid Glass, got ${bg.r}`);
  assert.equal(Math.round(bg.g), 13, `Expected G=13 in Dark Liquid Glass, got ${bg.g}`);
  assert.equal(Math.round(bg.b), 19, `Expected B=19 in Dark Liquid Glass, got ${bg.b}`);
  assert.ok(bg.a >= 0.80 && bg.a <= 0.94, `Expected translucent alpha around 0.86, got ${bg.a}`);

  assert.equal(
    normalizeCssValue(shellProps["backdrop-filter"]),
    "blur(24px) saturate(160%)",
  );
  assert.match(
    normalizeCssValue(shellProps["border"]),
    /1px solid rgba\(255,\s*255,\s*255,\s*0\.14\)/,
  );
  const shadow = normalizeCssValue(shellProps["box-shadow"]);
  assert.match(shadow, /inset 0 1px 0(?: 0)? rgba\(255,\s*255,\s*255,\s*0\.18\)/);
  assert.match(shadow, /0 14px 36px -8px rgba\(0,\s*0,\s*0,\s*0\.65\)/);
});

test("T1-F5-03: .island-shell preserves dual-layer specular sheen alongside backdrop-filter", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    const props = getResolvedRuleProps(rules, ".island-shell", { theme });
    assert.match(props["background-image"], /linear-gradient/);
    assert.match(props["backdrop-filter"], /blur\(24px\)/);
    assert.match(props["-webkit-backdrop-filter"], /blur\(24px\)/);
  }
});

test("T1-F5-04: Opacity modulation increases background alpha monotonically (70 < 85 < 90 < 100) while staying translucent (< 1.0)", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    const alphas = [70, 85, 90, 100].map((opacity) => {
      const props = getResolvedRuleProps(rules, ".island-shell", {
        theme,
        glassOpacity: opacity,
      });
      return parseColor(props["background-color"]).a;
    });
    assert.ok(
      alphas[0] < alphas[1] && alphas[1] < alphas[2] && alphas[2] < alphas[3],
      `Expected monotonic alpha in ${theme}, got ${alphas.join(", ")}`,
    );
    assert.ok(
      alphas[3] < 1.0 && alphas[3] <= 0.96,
      `100% opacity in ${theme} must stay translucent (< 1.0) so backdrop-filter works, got ${alphas[3]}`,
    );
  }
});

test("T1-F5-05: Both collapsed pill and expanded Notch inherit Liquid Glass optical layers", () => {
  const { rules } = loadStylesheetRules();
  const expanded = getResolvedRuleProps(rules, ".island-shell--expanded", {
    theme: "dark",
  });
  const shell = getResolvedRuleProps(rules, ".island-shell", { theme: "dark" });
  assert.match(shell["backdrop-filter"], /blur\(24px\)/);
  assert.match(expanded["box-shadow"] ?? shell["box-shadow"], /inset 0 1px 0/);
});

// ============================================================================
// F6 — Mascot & 3-Bar Lateral Telemetry (5 tests)
// ============================================================================

test("T1-F6-01: idle state renders .apex-bot--idle blink animation and 3 resting .waveform__bar children", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { IslandHeader } = await import("../src/components/IslandHeader.tsx");
  const { rules } = loadStylesheetRules();

  const mounted = await dom.mountComponent(IslandHeader, {
    expanded: false,
    hovered: false,
    inferenceState: "idle",
    telemetryState: "idle",
    mascotStyle: "bot",
    selectedModel: "gemini-4-hydrogen",
    availableModels: ["gemini-4-hydrogen"],
    hasMessages: false,
    memoryOpen: false,
    memoryCount: 0,
    onExpand: () => {},
    onCollapse: () => {},
    onClear: () => {},
    onSelectModel: () => {},
    onToggleMemory: () => {},
    onOpenSettings: () => {},
  });

  try {
    assert.ok(mounted.container.querySelector(".apex-bot--idle"));
    assert.equal(mounted.container.querySelectorAll(".waveform__bar").length, 3);
    const idleEye = getResolvedRuleProps(
      rules,
      ".apex-bot--idle .apex-bot__eye",
      {},
      "(prefers-reduced-motion: no-preference)",
    );
    assert.match(idleEye.animation ?? "", /apex-bot-blink/);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F6-02: clipboard_ready and context_attached illuminate mascot and 3 bars with active var(--accent-primary)", async () => {
  const ipcSrc = fs.readFileSync(path.join(WORKSPACE_ROOT, "src/types/ipc.ts"), "utf8");
  assert.match(ipcSrc, /TelemetryState/);
  assert.match(ipcSrc, /clipboard_ready/);
  assert.match(ipcSrc, /context_attached/);

  const dom = createDomEnvironment();
  dom.installGlobals();
  const { ApexBot } = await import("../src/components/ApexBot.tsx");
  const { IslandHeader } = await import("../src/components/IslandHeader.tsx");

  const mountedBot = await dom.mountComponent(ApexBot, {
    inferenceState: "idle",
    telemetryState: "context_attached",
    mascotStyle: "bot",
  });
  const mountedHeader = await dom.mountComponent(IslandHeader, {
    expanded: false,
    hovered: false,
    inferenceState: "idle",
    telemetryState: "clipboard_ready",
    mascotStyle: "cat",
    selectedModel: "gemini-4-hydrogen",
    availableModels: ["gemini-4-hydrogen"],
    hasMessages: false,
    memoryOpen: false,
    memoryCount: 0,
    onExpand: () => {},
    onCollapse: () => {},
    onClear: () => {},
    onSelectModel: () => {},
    onToggleMemory: () => {},
    onOpenSettings: () => {},
  });

  try {
    const botHtml = mountedBot.container.innerHTML;
    assert.match(
      botHtml,
      /var\(--accent-primary/,
      "Expected ApexBot in context_attached state to bind eyes/core to var(--accent-primary)",
    );
    assert.ok(
      mountedHeader.container.querySelector(".waveform--clipboard_ready") ||
        mountedHeader.container.querySelector(".waveform--context_attached") ||
        mountedHeader.container.querySelector(".waveform--clipboard-ready"),
      "Expected IslandHeader waveform class for clipboard_ready telemetry",
    );

    const { rules } = loadStylesheetRules();
    const { resolved } = computeRootTokens(rules, { theme: "dark", accent: "cyan" });
    const barRules = getRulesMatching(
      rules,
      (sel) =>
        sel.includes("waveform--clipboard") || sel.includes("waveform--context"),
    );
    assert.ok(
      barRules.length > 0,
      "Expected CSS rules for .waveform--clipboard_ready / .waveform--context_attached",
    );
    const usesAccent = barRules.some((r) =>
      JSON.stringify(r.declMap).includes("--accent-primary"),
    );
    assert.ok(
      usesAccent && Boolean(resolved["--accent-primary"]),
      "Expected waveform telemetry bars to use var(--accent-primary)",
    );
  } finally {
    await mountedBot.unmount();
    await mountedHeader.unmount();
  }
});

test("T1-F6-03: thinking state activates staggered 3-bar wave and mascot pulse", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { IslandHeader } = await import("../src/components/IslandHeader.tsx");
  const { rules } = loadStylesheetRules();

  const mounted = await dom.mountComponent(IslandHeader, {
    expanded: false,
    hovered: false,
    inferenceState: "thinking",
    telemetryState: "thinking",
    mascotStyle: "orb",
    selectedModel: "gemini-4-hydrogen",
    availableModels: ["gemini-4-hydrogen"],
    hasMessages: false,
    memoryOpen: false,
    memoryCount: 0,
    onExpand: () => {},
    onCollapse: () => {},
    onClear: () => {},
    onSelectModel: () => {},
    onToggleMemory: () => {},
    onOpenSettings: () => {},
  });

  try {
    assert.ok(mounted.container.querySelector(".apex-bot--thinking"));
    assert.ok(mounted.container.querySelector(".waveform--thinking"));
    const bar2 = getResolvedRuleProps(
      rules,
      ".waveform--thinking .waveform__bar:nth-child(2)",
      {},
      "(prefers-reduced-motion: no-preference)",
    );
    const bar3 = getResolvedRuleProps(
      rules,
      ".waveform--thinking .waveform__bar:nth-child(3)",
      {},
      "(prefers-reduced-motion: no-preference)",
    );
    assert.ok(bar2["animation-delay"] && bar3["animation-delay"]);
    assert.notEqual(bar2["animation-delay"], bar3["animation-delay"]);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F6-04: error state flashes coral #f87171 on mascot and lateral waveform", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { IslandHeader } = await import("../src/components/IslandHeader.tsx");
  const { rules } = loadStylesheetRules();

  const mounted = await dom.mountComponent(IslandHeader, {
    expanded: false,
    hovered: false,
    inferenceState: "error",
    telemetryState: "error",
    mascotStyle: "bot",
    selectedModel: "gemini-4-hydrogen",
    availableModels: ["gemini-4-hydrogen"],
    hasMessages: false,
    memoryOpen: false,
    memoryCount: 0,
    onExpand: () => {},
    onCollapse: () => {},
    onClear: () => {},
    onSelectModel: () => {},
    onToggleMemory: () => {},
    onOpenSettings: () => {},
  });

  try {
    assert.ok(mounted.container.querySelector(".apex-bot--error"));
    assert.ok(mounted.container.querySelector(".waveform--error"));
    assert.match(mounted.container.innerHTML.toLowerCase(), /#f87171/);

    const errBar = getResolvedRuleProps(rules, ".waveform--error .waveform__bar", {
      theme: "dark",
    });
    const bg = parseColor(errBar.background ?? errBar["background-color"]);
    assert.equal(Math.round(bg.r), 248);
    assert.equal(Math.round(bg.g), 113);
    assert.equal(Math.round(bg.b), 113);

    const errFlashRules = getRulesMatching(
      rules,
      (sel) => sel.includes("--error"),
      "(prefers-reduced-motion: no-preference)",
    );
    assert.ok(
      errFlashRules.some((r) => Boolean(r.declMap.animation)),
      "Expected brief coral flash keyframe animation on error telemetry state",
    );
  } finally {
    await mounted.unmount();
  }
});

test("T1-F6-05: All 4 mascots (bot, cat, ghost, orb) render distinct telemetry states including context_attached", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { ApexBot } = await import("../src/components/ApexBot.tsx");

  for (const mascotStyle of ["bot", "cat", "ghost", "orb"]) {
    for (const telemetryState of ["idle", "context_attached", "thinking", "error"]) {
      const inferenceState =
        telemetryState === "thinking" || telemetryState === "error"
          ? telemetryState
          : "idle";
      const mounted = await dom.mountComponent(ApexBot, {
        inferenceState,
        telemetryState,
        mascotStyle,
      });
      try {
        const svg = mounted.container.querySelector("svg.apex-bot");
        assert.ok(svg, `Missing svg for ${mascotStyle}/${telemetryState}`);
        if (telemetryState === "context_attached") {
          assert.match(
            mounted.container.innerHTML,
            /var\(--accent-primary/,
            `Expected ${mascotStyle} in context_attached to use var(--accent-primary)`,
          );
        }
      } finally {
        await mounted.unmount();
      }
    }
  }
});

// ============================================================================
// F7 — Magnetic Drag & Drop over Notch (5 tests)
// ============================================================================

test("T1-F7-01: Collapsed Notch expands smoothly and applies .island-shell--drag-over halo on drag-over", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(
      tauri.getDragDropListenerCount() > 0,
      "App must subscribe to getCurrentWebview().onDragDropEvent",
    );
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "enter",
        paths: ["/tmp/example.ts"],
        position: { x: 20, y: 20 },
      });
      await dom.flush(30);
    });

    assert.ok(
      mounted.container.querySelector(".island-shell--drag-over"),
      "Expected .island-shell--drag-over luminous halo class",
    );
    assert.ok(
      mounted.container.querySelector(".island-shell--expanded"),
      "Expected collapsed Notch to expand on drag-over",
    );
  } finally {
    await mounted.unmount();
  }
});

test("T1-F7-02: Rust read_dropped_file reads UTF-8 text/code files cleanly", () => {
  const out = runCargoTestOnce();
  assert.match(out, /attachments::tests::read_dropped_file_reads_utf8_text_and_camel_case_json \.\.\. ok/);
});

test("T1-F7-03: Rust read_dropped_file reads PNG/JPEG/WEBP/GIF images with data URL", () => {
  const out = runCargoTestOnce();
  assert.match(out, /attachments::tests::read_dropped_file_reads_images_case_insensitive_and_camel_case_json \.\.\. ok/);
});

test("T1-F7-04: Dropping code + image files clears halo, attaches both, and activates context_attached telemetry", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("read_dropped_file", async ({ path: filePath }) => {
    if (filePath.endsWith(".png")) {
      return {
        kind: "image",
        fileName: "shot.png",
        mimeType: "image/png",
        base64Data: "iVBORw0KGgo=",
        previewDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      };
    }
    return {
      kind: "text",
      fileName: "main.ts",
      path: filePath,
      content: "export const ok = true;\n",
      truncated: false,
    };
  });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(
      tauri.getDragDropListenerCount() > 0,
      "App must register onDragDropEvent listener",
    );
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "drop",
        paths: ["/tmp/main.ts", "/tmp/shot.png"],
        position: { x: 20, y: 20 },
      });
      await dom.flush(30);
    });

    assert.equal(mounted.container.querySelector(".island-shell--drag-over"), null);
    assert.ok(mounted.container.querySelector(".attachment-strip"));
    assert.match(mounted.container.textContent, /main\.ts/);
    assert.ok(mounted.container.querySelector('img[src^="data:image/png;base64,"]'));
  } finally {
    await mounted.unmount();
  }
});

test("T1-F7-05: ask_gemini injects attachedFiles in Rust while keeping UI user bubble clean", async () => {
  const out = runCargoTestOnce();
  assert.match(out, /gemini::tests::build_current_turn_text_formats_clipboard_attached_files_and_truncation \.\.\. ok/);

  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("read_dropped_file", async ({ path: filePath }) => ({
    kind: "text",
    fileName: "secret_logic.rs",
    path: filePath,
    content: "fn super_unique_internal_body() {}",
    truncated: false,
  }));
  tauri.setHandler("ask_gemini", async () => ({
    text: "Analizado.",
    model: "gemini-4-hydrogen",
    clipboardAttached: false,
    sources: [],
    proposedCommand: null,
  }));
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(
      tauri.getDragDropListenerCount() > 0,
      "App must register onDragDropEvent listener",
    );
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "drop",
        paths: ["/tmp/secret_logic.rs"],
        position: { x: 10, y: 10 },
      });
      await dom.flush(30);
    });

    const input = mounted.container.querySelector(".prompt-input");
    const form = mounted.container.querySelector("form.prompt-bar");
    await mounted.runAct(async () => {
      dom.setElementValue(input, "Resume este archivo");
    });
    await mounted.runAct(async () => {
      dom.submitForm(form);
      await dom.flush(30);
    });

    const askCalls = tauri.getInvokeCalls().filter((c) => c.cmd === "ask_gemini");
    assert.equal(askCalls.length, 1);
    assert.equal(askCalls[0].args.request.attachedFiles?.length, 1);
    assert.equal(askCalls[0].args.request.attachedFiles[0].fileName, "secret_logic.rs");

    const bubble = mounted.container.querySelector(".user-bubble");
    assert.ok(bubble);
    assert.ok(!bubble.textContent.includes("super_unique_internal_body"));
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F8 — Graphical-First Quick Intent Chips (5 tests)
// ============================================================================

const EXPECTED_CHIPS = [
  "Explicar portapapeles",
  "Capturar región",
  "Comando Linux",
  "Resumir texto",
];

test("T1-F8-01: PromptBar displays the exact 4 Spanish quick intent chips when empty and idle", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });

    const promptDock = mounted.container.querySelector(".prompt-dock");
    const chips = promptDock.querySelectorAll(".quick-chip");
    assert.equal(
      chips.length,
      4,
      `Expected 4 Spanish quick chips inside .prompt-dock, found ${chips.length}`,
    );
    const labels = chips.map((c) => c.textContent.trim());
    for (const expected of EXPECTED_CHIPS) {
      assert.ok(
        labels.some((l) => l.includes(expected)),
        `Missing quick chip '${expected}' in [${labels.join(", ")}]`,
      );
    }
  } finally {
    await mounted.unmount();
  }
});

test("T1-F8-02: Quick chips hide smoothly on typing with opacity + max-height and cubic-bezier(0.22, 1, 0.36, 1)", async () => {
  const { rules } = loadStylesheetRules();
  const chipWrapRules = getRulesMatching(
    rules,
    (sel) => sel.includes("quick-chips") || sel.includes("quick-actions"),
  );
  const allDecls = chipWrapRules.map((r) => JSON.stringify(r.declMap)).join("\n");
  assert.match(allDecls, /max-height/, "Quick chip wrapper must transition max-height");
  assert.match(allDecls, /opacity/, "Quick chip wrapper must transition opacity");
  const { resolved } = computeRootTokens(rules, {});
  assert.equal(
    normalizeCssValue(resolved["--zenith-spring"]),
    "cubic-bezier(0.22, 1, 0.36, 1)",
  );
  assert.ok(
    allDecls.includes("cubic-bezier(0.22, 1, 0.36, 1)") ||
      allDecls.includes("var(--zenith-spring)"),
    "Chip collapse transition must use cubic-bezier(0.22, 1, 0.36, 1)",
  );

  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);
  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    const input = mounted.container.querySelector(".prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(input, "hola");
    });
    const dock = mounted.container.querySelector(".prompt-dock");
    const hiddenWrap = dock.querySelector('[aria-hidden="true"], .quick-chips--hidden, .quick-actions--hidden');
    assert.ok(
      hiddenWrap || dock.querySelectorAll(".quick-chip").length === 0,
      "Expected quick chips in .prompt-dock to hide/collapse when user starts typing",
    );
  } finally {
    await mounted.unmount();
  }
});

test("T1-F8-03: Quick chips reappear when draft is cleared and hide while isThinking=true", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { PromptBar } = await import("../src/components/PromptBar.tsx");

  const mounted = await dom.mountComponent(PromptBar, {
    expanded: true,
    isThinking: false,
    includeClipboard: false,
    clipboardPreview: null,
    clipboardBin: "wl-paste",
    useWebSearch: false,
    screenAttachment: null,
    isCapturingScreen: false,
    onToggleClipboard: () => {},
    onToggleWebSearch: () => {},
    onCaptureScreen: () => {},
    onClearScreenAttachment: () => {},
    onSubmit: async () => {},
    onCollapse: () => {},
  });

  try {
    assert.equal(mounted.container.querySelectorAll(".quick-chip").length, 4);
    const input = mounted.container.querySelector(".prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(input, "abc");
    });
    await mounted.runAct(async () => {
      dom.setElementValue(input, "");
    });
    const chipsVisible = mounted.container.querySelectorAll(".quick-chip").length === 4 &&
      !mounted.container.querySelector(".quick-chips--hidden, .quick-actions--hidden");
    assert.ok(chipsVisible, "Clearing draft must restore the 4 quick chips");

    await mounted.rerender({
      expanded: true,
      isThinking: true,
      includeClipboard: false,
      clipboardPreview: null,
      clipboardBin: "wl-paste",
      useWebSearch: false,
      screenAttachment: null,
      isCapturingScreen: false,
      onToggleClipboard: () => {},
      onToggleWebSearch: () => {},
      onCaptureScreen: () => {},
      onClearScreenAttachment: () => {},
      onSubmit: async () => {},
      onCollapse: () => {},
    });
    const hiddenDuringThink =
      mounted.container.querySelectorAll(".quick-chip").length === 0 ||
      Boolean(mounted.container.querySelector('[aria-hidden="true"], .quick-chips--hidden, .quick-actions--hidden'));
    assert.ok(hiddenDuringThink, "Chips must hide while isThinking=true");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F8-04: Clicking 📋 Explicar portapapeles sends prompt with includeClipboard=true", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("ask_gemini", async () => ({
    text: "Explicación del portapapeles.",
    model: "gemini-4-hydrogen",
    clipboardAttached: true,
    sources: [],
    proposedCommand: null,
  }));
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    const chip = findButtonByText(
      mounted.container.querySelector(".prompt-dock"),
      "Explicar portapapeles",
    );
    assert.ok(chip, "Missing 📋 Explicar portapapeles chip in .prompt-dock");
    await mounted.runAct(async () => {
      chip.click();
      await dom.flush(20);
    });

    const askCalls = tauri.getInvokeCalls().filter((c) => c.cmd === "ask_gemini");
    assert.equal(askCalls.length, 1);
    assert.equal(askCalls[0].args.request.includeClipboard, true);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F8-05: 📸 Capturar región, ⚡ Comando Linux, and ✨ Resumir texto trigger expected actions", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("capture_screen_region", async () => ({
    mimeType: "image/png",
    base64Data: "AA==",
    previewDataUrl: "data:image/png;base64,AA==",
  }));
  tauri.setHandler("ask_gemini", async () => ({
    text: "Resumen breve.",
    model: "gemini-4-hydrogen",
    clipboardAttached: true,
    sources: [],
    proposedCommand: null,
  }));
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });

    const dock = mounted.container.querySelector(".prompt-dock");
    const captureChip = findButtonByText(dock, "Capturar región");
    assert.ok(captureChip, "Missing 📸 Capturar región chip");
    await mounted.runAct(async () => {
      captureChip.click();
      await dom.flush(20);
    });
    assert.equal(
      tauri.getInvokeCalls().filter((c) => c.cmd === "capture_screen_region").length,
      1,
    );

    const linuxChip = findButtonByText(dock, "Comando Linux");
    assert.ok(linuxChip, "Missing ⚡ Comando Linux chip");
    await mounted.runAct(async () => {
      linuxChip.click();
    });
    const input = mounted.container.querySelector(".prompt-input");
    assert.ok(input.value.trim().length > 0, "⚡ Comando Linux must prefill Linux context in input");
    assert.equal(dom.document.activeElement, input, "⚡ Comando Linux must focus input");

    await mounted.runAct(async () => {
      dom.setElementValue(input, "");
    });
    const summarizeChip = findButtonByText(dock, "Resumir texto");
    assert.ok(summarizeChip, "Missing ✨ Resumir texto chip");
    await mounted.runAct(async () => {
      summarizeChip.click();
      await dom.flush(20);
    });
    const askCalls = tauri.getInvokeCalls().filter((c) => c.cmd === "ask_gemini");
    assert.ok(askCalls.length >= 1 || input.value.trim().length > 0);
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F9 — Shortcuts, Multiline Input & Code Copy (5 tests)
// ============================================================================

test("T1-F9-01: PromptBar uses multiline <textarea class='prompt-input'> instead of <input type='text'>", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea, "Expected textarea.prompt-input in PromptBar");
    assert.equal(mounted.container.querySelector("input.prompt-input"), null);
  } finally {
    await mounted.unmount();
  }
});

test("T1-F9-02: Shift+Enter keeps multiline draft without submitting, Enter submits and clears", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { PromptBar } = await import("../src/components/PromptBar.tsx");
  const submitted = [];

  const mounted = await dom.mountComponent(PromptBar, {
    expanded: true,
    isThinking: false,
    includeClipboard: false,
    clipboardPreview: null,
    clipboardBin: "wl-paste",
    useWebSearch: false,
    screenAttachment: null,
    isCapturingScreen: false,
    onToggleClipboard: () => {},
    onToggleWebSearch: () => {},
    onCaptureScreen: () => {},
    onClearScreenAttachment: () => {},
    onSubmit: async (txt) => {
      submitted.push(txt);
    },
    onCollapse: () => {},
  });

  try {
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea, "Expected textarea.prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "line 1");
    });
    await mounted.runAct(async () => {
      const evt = dom.dispatchKeyDown(textarea, { key: "Enter", shiftKey: true });
      assert.equal(evt.defaultPrevented, false, "Shift+Enter must allow native newline");
    });
    assert.equal(submitted.length, 0);

    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "line 1\nline 2");
    });
    await mounted.runAct(async () => {
      const evt = dom.dispatchKeyDown(textarea, { key: "Enter", shiftKey: false });
      assert.equal(evt.defaultPrevented, true, "Enter must preventDefault and submit");
    });
    assert.deepEqual(submitted, ["line 1\nline 2"]);
    assert.equal(textarea.value, "");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F9-03: Escape key collapses expanded Notch", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    assert.ok(mounted.container.querySelector(".island-shell--expanded"));

    await mounted.runAct(async () => {
      dom.window.dispatchEvent(dom.createEvent("keydown", { key: "Escape" }));
      await dom.flush(230);
    });
    assert.ok(mounted.container.querySelector(".island-shell--collapsed"));
  } finally {
    await mounted.unmount();
  }
});

test("T1-F9-04: Blur auto-collapse respects collapseOnBlur=true vs false", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ collapseOnBlur: true });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
      await dom.flush(230);
    });
    assert.ok(mounted.container.querySelector(".island-shell--collapsed"));

    await mounted.runAct(async () => {
      await tauri.emitEvent(
        "zenith://settings-updated",
        makeDefaultRuntimeStatus({ collapseOnBlur: false }),
      );
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
      await dom.flush(50);
    });
    assert.ok(mounted.container.querySelector(".island-shell--expanded"));
  } finally {
    await mounted.unmount();
  }
});

test("T1-F9-05: CodeBlock 1-click Copy button copies code to clipboard and toggles Copied confirmation", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { MarkdownViewport } = await import("../src/components/MarkdownViewport.tsx");

  const mounted = await dom.mountComponent(MarkdownViewport, {
    messages: [
      {
        id: "m1",
        role: "model",
        text: "```bash\necho zenith\n```",
      },
    ],
    inferenceState: "idle",
    mascotStyle: "bot",
    error: null,
    hasApiKey: true,
    clipboardBin: "wl-paste",
    onDismissError: () => {},
    onSwitchToFastModel: () => {},
    onQuickPrompt: () => {},
    onApproveCommand: () => {},
    onRejectCommand: () => {},
  });

  try {
    const copyBtn = mounted.container.querySelector(".code-block__copy");
    assert.ok(copyBtn, "Missing .code-block__copy button");
    await mounted.runAct(async () => {
      copyBtn.click();
      await dom.flush(10);
    });
    assert.deepEqual(dom.clipboardLog, ["echo zenith"]);
    assert.ok(copyBtn.classList.contains("code-block__copy--copied"));
    assert.match(copyBtn.textContent, /Copied/);
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F10 — Control Center Bento Cards & CSS Vars (5 tests)
// ============================================================================

test("T1-F10-01: Control Center preserves all 5 tabs and switches panels cleanly", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const navItems = mounted.container.querySelectorAll(".settings-nav__item");
    assert.equal(navItems.length, 5);
    const expectedLabels = ["Apariencia", "Comportamiento", "Modelo & API", "Entorno", "Memoria"];
    for (let i = 0; i < expectedLabels.length; i++) {
      assert.ok(navItems[i].textContent.includes(expectedLabels[i]));
      await mounted.runAct(async () => {
        navItems[i].click();
      });
      assert.ok(navItems[i].classList.contains("settings-nav__item--active"));
    }
  } finally {
    await mounted.unmount();
  }
});

test("T1-F10-02: tokens.css defines --accent-primary, --accent-deep, --accent-soft, --accent-glow, --accent-contrast for all 6 accents x 2 themes", () => {
  const { rules } = loadStylesheetRules();
  const required = [
    "--accent-primary",
    "--accent-deep",
    "--accent-soft",
    "--accent-glow",
    "--accent-contrast",
  ];
  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(rules, { theme, accent });
      for (const prop of required) {
        assert.ok(
          resolved[prop] && resolved[prop].trim().length > 0,
          `Missing ${prop} for theme=${theme}, accent=${accent}`,
        );
      }
    }
  }
});

test("T1-F10-03: Selected .swatch-btn--active renders colored box-shadow halo referencing --accent-glow", () => {
  const { rules } = loadStylesheetRules();
  const swatchRules = getRulesMatching(rules, ".swatch-btn--active");
  assert.ok(swatchRules.length > 0, "Missing .swatch-btn--active rule");
  const hasGlowShadow = swatchRules.some(
    (r) => r.declMap["box-shadow"] && r.declMap["box-shadow"].includes("--accent-glow"),
  );
  assert.ok(
    hasGlowShadow,
    "Expected .swatch-btn--active to apply colored box-shadow using var(--accent-glow)",
  );
});

test("T1-F10-04: Mascot Bento cards animate child .apex-bot both when active AND on :hover", () => {
  const { rules } = loadStylesheetRules();
  const mascotAnimRules = getRulesMatching(
    rules,
    (sel) =>
      (sel.includes(".mascot-card--active") || sel.includes(".mascot-card:hover")) &&
      sel.includes(".apex-"),
  );
  const hasHover = mascotAnimRules.some((r) => r.selector.includes(".mascot-card:hover"));
  const hasActive = mascotAnimRules.some((r) => r.selector.includes(".mascot-card--active"));
  assert.ok(hasHover, "Expected .mascot-card:hover .apex-bot micro-animation CSS rules");
  assert.ok(hasActive, "Expected .mascot-card--active .apex-bot micro-animation CSS rules");
});

test("T1-F10-05: Active tabs, buttons, sliders, and toggles consume propagated --accent-* variables", () => {
  const { rules } = loadStylesheetRules();
  const primaryBtn = getRulesMatching(rules, ".gloss-btn-primary");
  const sendBtn = getRulesMatching(rules, ".send-btn");
  const sliderThumb = getRulesMatching(rules, (s) => s.includes("gloss-range::-webkit-slider-thumb"));
  const combined = [...primaryBtn, ...sendBtn, ...sliderThumb]
    .map((r) => JSON.stringify(r.declMap))
    .join("\n");
  assert.match(combined, /--accent-primary/, "Active controls must reference --accent-primary");
  assert.match(combined, /--accent-glow/, "Active controls must reference --accent-glow");
  assert.ok(
    !/rgba\(139,\s*92,\s*246|#c4b5fd/i.test(combined),
    "Active buttons/sliders must not hardcode purple hex/rgb colors",
  );
});

// ============================================================================
// F11 — Clean Bottom Scroll Fade (5 tests)
// ============================================================================

test("T1-F11-01: .settings-scroll defines exact bottom mask-image fade", () => {
  const { rules } = loadStylesheetRules();
  const scrollProps = getResolvedRuleProps(rules, ".settings-scroll", {});
  const mask = normalizeCssValue(scrollProps["mask-image"]);
  assert.equal(
    mask,
    "linear-gradient(to bottom, black calc(100% - 18px), transparent 100%)",
  );
});

test("T1-F11-02: .settings-scroll also defines -webkit-mask-image for WebKitGTK/Chromium", () => {
  const { rules } = loadStylesheetRules();
  const scrollProps = getResolvedRuleProps(rules, ".settings-scroll", {});
  const webkitMask = normalizeCssValue(scrollProps["-webkit-mask-image"]);
  assert.equal(
    webkitMask,
    "linear-gradient(to bottom, black calc(100% - 18px), transparent 100%)",
  );
});

test("T1-F11-03: .settings-scroll bottom padding clears the 18px fade zone for Opacidad del cristal", () => {
  const { rules } = loadStylesheetRules();
  const scrollProps = getResolvedRuleProps(rules, ".settings-scroll", {});
  const paddingBottom = scrollProps["padding-bottom"] ?? scrollProps["padding"];
  assert.ok(paddingBottom, "Missing padding on .settings-scroll");
  const nums = paddingBottom.match(/(\d+(?:\.\d+)?)px/g)?.map((x) => parseFloat(x)) ?? [];
  const bottomPx =
    scrollProps["padding-bottom"]
      ? nums[0]
      : nums.length === 1
        ? nums[0]
        : nums.length === 2
          ? nums[0]
          : nums[2] ?? nums[0];
  assert.ok(
    bottomPx >= 20,
    `Expected .settings-scroll bottom padding >= 20px so bottom controls clear 18px fade, got ${bottomPx}px`,
  );
});

test("T1-F11-04: .settings-footer sits outside .settings-scroll so mask-image never obscures footer actions", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const scroll = mounted.container.querySelector(".settings-scroll");
    const footer = mounted.container.querySelector(".settings-footer");
    assert.ok(scroll && footer);
    assert.equal(scroll.contains(footer), false, "Footer must remain outside .settings-scroll");
  } finally {
    await mounted.unmount();
  }
});

test("T1-F11-05: .settings-scroll wrapper persists across all 5 Control Center tabs", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const tabs = mounted.container.querySelectorAll(".settings-nav__item");
    for (const tab of tabs) {
      await mounted.runAct(async () => {
        tab.click();
      });
      assert.ok(mounted.container.querySelector(".settings-scroll"));
    }
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F12 — WCAG 2.1 AA Contrast Matrix (5 tests)
// ============================================================================

test("T1-F12-01: Primary & secondary text meet >= 4.50:1 on glass & control surfaces in Light and Dark", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };
  for (const theme of THEMES) {
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 90 });
    const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
    const ctrlBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-control"]]);
    assertContrast(`${theme}/primary/glass`, resolved["--zenith-text-primary"], glassBg, 4.5);
    assertContrast(`${theme}/secondary/glass`, resolved["--zenith-text-secondary"], glassBg, 4.5);
    assertContrast(`${theme}/secondary/control`, resolved["--zenith-text-secondary"], ctrlBg, 4.5);
  }
});

test("T1-F12-02: Muted text (--zenith-text-muted) meets >= 4.50:1 in BOTH Dark and Light", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };
  for (const theme of THEMES) {
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 90 });
    const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
    const ctrlBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-control"]]);
    assertContrast(`${theme}/muted/glass`, resolved["--zenith-text-muted"], glassBg, 4.5);
    assertContrast(`${theme}/muted/control`, resolved["--zenith-text-muted"], ctrlBg, 4.5);
  }
});

test("T1-F12-03: Primary buttons (--accent-contrast on --accent-primary & --accent-deep) meet >= 4.50:1 for all 6 accents x 2 themes", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(rules, { theme, accent });
      assert.ok(resolved["--accent-contrast"], `Missing --accent-contrast for ${theme}/${accent}`);
      assert.ok(resolved["--accent-primary"], `Missing --accent-primary for ${theme}/${accent}`);
      assert.ok(resolved["--accent-deep"], `Missing --accent-deep for ${theme}/${accent}`);
      assertContrast(
        `${theme}/${accent}/accent-primary`,
        resolved["--accent-contrast"],
        resolved["--accent-primary"],
        4.5,
      );
      assertContrast(
        `${theme}/${accent}/accent-deep`,
        resolved["--accent-contrast"],
        resolved["--accent-deep"],
        4.5,
      );
    }
  }
});

test("T1-F12-04: Badges & active tabs (--accent-primary on --accent-soft over control/glass) meet >= 4.50:1 for all 6 accents x 2 themes", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };
  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(rules, { theme, accent, glassOpacity: 90 });
      assert.ok(resolved["--accent-primary"], `Missing --accent-primary for ${theme}/${accent}`);
      assert.ok(resolved["--accent-soft"], `Missing --accent-soft for ${theme}/${accent}`);
      const badgeBg = compositeLayers([
        backdrops[theme],
        resolved["--zenith-bg-control"],
        resolved["--accent-soft"],
      ]);
      assertContrast(
        `${theme}/${accent}/badge-on-soft`,
        resolved["--accent-primary"],
        badgeBg,
        4.5,
      );
    }
  }
});

test("T1-F12-05: Semantic banners & .tool-card--high meet >= 4.50:1 in BOTH Dark and Light", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };
  for (const theme of THEMES) {
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 90 });
    const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
    const warnBg = compositeLayers([glassBg, resolved["--zenith-warning-bg"]]);
    const errBg = compositeLayers([glassBg, resolved["--zenith-error-bg"]]);
    const cardBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-settings-card"]]);

    assertContrast(`${theme}/warning`, resolved["--zenith-warning-text"], warnBg, 4.5);
    assertContrast(`${theme}/error`, resolved["--zenith-accent-error"], errBg, 4.5);
    assertContrast(`${theme}/emerald-status`, resolved["--zenith-accent-emerald"], cardBg, 4.5);

    const toolHighProps = getResolvedRuleProps(rules, ".tool-card--high", { theme });
    const toolHighBg = compositeLayers([glassBg, toolHighProps["background-color"]]);
    assertContrast(
      `${theme}/tool-card--high/explanation`,
      resolved["--zenith-text-secondary"],
      toolHighBg,
      4.5,
    );
  }
});

// ============================================================================
// F13 — Build, Typecheck, Rust Tests & E2E Runner CLI (5 tests)
// ============================================================================

test("T1-F13-01: cd src-tauri && cargo check exits 0 with zero warnings", () => {
  const out = execFileSync("cargo", ["check"], {
    cwd: path.join(WORKSPACE_ROOT, "src-tauri"),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.ok(!/^warning:/m.test(out), `Unexpected cargo check warnings:\n${out}`);
});

test("T1-F13-02: cargo test executes >= 10 Rust unit tests cleanly", () => {
  const out = runCargoTestOnce();
  const matches = [...out.matchAll(/test result: ok\. (\d+) passed; 0 failed;/g)];
  const totalPassed = matches.reduce((sum, m) => sum + Number(m[1]), 0);
  assert.ok(
    totalPassed >= 10,
    `Expected >= 10 Rust unit tests passing, got ${totalPassed}`,
  );
});

test("T1-F13-03: pnpm tsc --noEmit exits 0 with zero errors", () => {
  execFileSync("pnpm", ["tsc", "--noEmit"], {
    cwd: WORKSPACE_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
});

test("T1-F13-04: pnpm build exits 0 and produces dist/index.html + CSS/JS assets without bundling tests/", () => {
  execFileSync("pnpm", ["build"], {
    cwd: WORKSPACE_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.ok(fs.existsSync(path.join(WORKSPACE_ROOT, "dist/index.html")));
  const assets = fs.readdirSync(path.join(WORKSPACE_ROOT, "dist/assets"));
  assert.ok(assets.some((f) => f.endsWith(".css")));
  assert.ok(assets.some((f) => f.endsWith(".js")));
  assert.ok(!assets.some((f) => f.includes("tier")));
});

test("T1-F13-05: tests/run-e2e.mjs CLI rejects invalid --tier with non-zero exit code", () => {
  let exitCode = 0;
  try {
    execFileSync("node", ["tests/run-e2e.mjs", "--tier", "99"], {
      cwd: WORKSPACE_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    exitCode = err.status ?? 1;
  }
  assert.notEqual(exitCode, 0, "Invalid --tier 99 must exit non-zero");
});
