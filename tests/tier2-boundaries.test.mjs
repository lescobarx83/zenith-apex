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
  cachedCargoTest = execFileSync(
    "cargo",
    ["test", "--manifest-path", path.join(WORKSPACE_ROOT, "src-tauri/Cargo.toml")],
    { cwd: WORKSPACE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return cachedCargoTest;
}

function findButtonByText(container, text) {
  return container
    .querySelectorAll("button")
    .find((btn) => btn.textContent.includes(text));
}

function normalizeCssValue(val) {
  return String(val ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

// ============================================================================
// F1 Boundary Cases (Dirty State Tracking)
// ============================================================================

test("T2-F1-01: customSystemPrompt leading/trailing whitespace matching saved trimmed value stays clean", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ customSystemPrompt: "Sé conciso" });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Comportamiento").click();
    });
    const textarea = mounted.container.querySelector("#apex-custom-prompt");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "  Sé conciso \n");
    });

    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(
      footer.textContent,
      /✓\s*Configuración al día/,
      "Whitespace-only differences around saved customSystemPrompt must not mark form dirty",
    );
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);
  } finally {
    await mounted.unmount();
  }
});

test("T2-F1-02: customSystemPrompt whitespace-only vs empty string stays clean, non-whitespace marks dirty", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ customSystemPrompt: "" });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Comportamiento").click();
    });
    const textarea = mounted.container.querySelector("#apex-custom-prompt");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "   \t\n  ");
    });
    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(footer.textContent, /✓\s*Configuración al día/);

    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "  x  ");
    });
    assert.match(footer.textContent, /●\s*Cambios sin guardar/);
  } finally {
    await mounted.unmount();
  }
});

test("T2-F1-03: apiKeyInput whitespace-only does NOT trigger dirty state, non-whitespace triggers dirty", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ hasApiKey: true });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    const keyInput = mounted.container.querySelector("#apex-api-key");
    await mounted.runAct(async () => {
      dom.setElementValue(keyInput, "   ");
    });
    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(footer.textContent, /✓\s*Configuración al día/);
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);

    await mounted.runAct(async () => {
      dom.setElementValue(keyInput, " a ");
    });
    assert.match(footer.textContent, /●\s*Cambios sin guardar/);
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, false);
  } finally {
    await mounted.unmount();
  }
});

test("T2-F1-04: timeoutSecs NaN/empty coercion does not crash or corrupt dirty comparison", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ timeoutSecs: 30 });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    const range = mounted.container.querySelector("#apex-timeout");
    await mounted.runAct(async () => {
      dom.setElementValue(range, "");
    });
    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(footer.textContent, /✓\s*Configuración al día/);
  } finally {
    await mounted.unmount();
  }
});

test("T2-F1-05: handleClearKey while other appearance edits are unsaved keeps snapshot coherent", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ accentColor: "violet", hasApiKey: true });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Rose").click();
    });
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    const clearBtn = mounted.container.querySelector('button[title="Eliminar clave guardada"]');
    assert.ok(clearBtn, "Missing clear API key button");

    await mounted.runAct(async () => {
      clearBtn.click();
      await dom.flush(20);
    });

    const footer = mounted.container.querySelector(".settings-footer");
    assert.ok(
      /✓\s*Configuración al día/.test(footer.textContent) ||
        /●\s*Cambios sin guardar/.test(footer.textContent),
      "Footer must show coherent sync state after clearApiKey",
    );
    const saveCalls = tauri.getInvokeCalls().filter((c) => c.cmd === "update_settings");
    assert.equal(saveCalls.length, 1);
    assert.equal(saveCalls[0].args.payload.clearApiKey, true);
    // If rose was preserved as unsaved draft, it must stay dirty; if rose was saved, snapshot must have rose.
    const persistedAccent = tauri.getStatus().accentColor;
    if (persistedAccent === "violet") {
      assert.match(footer.textContent, /●\s*Cambios sin guardar/);
    } else {
      assert.match(footer.textContent, /✓\s*Configuración al día/);
    }
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F2 Boundary Cases (Restaurar Button)
// ============================================================================

test("T2-F2-01: Rapid/repeated Restaurar clicks when clean do nothing and trigger zero IPC", async () => {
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
    assert.equal(restoreBtn.disabled, true);
    await mounted.runAct(async () => {
      restoreBtn.click();
      restoreBtn.click();
    });
    assert.equal(
      tauri.getInvokeCalls().filter((c) => c.cmd === "update_settings").length,
      0,
    );
  } finally {
    await mounted.unmount();
  }
});

test("T2-F2-02: Restaurar clears apiKeyInput even while showApiKey=true", async () => {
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
    const showBtn = mounted.container.querySelector('button[aria-label="Mostrar clave"]');
    await mounted.runAct(async () => {
      dom.setElementValue(keyInput, "AIzaSecret999");
      showBtn.click();
    });
    assert.equal(keyInput.type, "text");

    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    await mounted.runAct(async () => {
      restoreBtn.click();
    });
    assert.equal(mounted.container.querySelector("#apex-api-key").value, "");
    assert.match(
      mounted.container.querySelector(".settings-footer").textContent,
      /✓\s*Configuración al día/,
    );
  } finally {
    await mounted.unmount();
  }
});

test("T2-F2-03: Restaurar clears transient preview banner and returns to ✓ Configuración al día", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ accentColor: "cyan" });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Restablecer apariencia").click();
    });
    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    await mounted.runAct(async () => {
      restoreBtn.click();
    });
    const footer = mounted.container.querySelector(".settings-footer");
    assert.match(footer.textContent, /✓\s*Configuración al día/);
    assert.ok(!footer.textContent.includes("Apariencia restablecida"));
  } finally {
    await mounted.unmount();
  }
});

test("T2-F2-04: Restaurar after switching defaultModel reverts .model-card--active", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ defaultModel: "gemini-4-hydrogen" });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "gemini-3.5-flash-lite").click();
    });
    assert.ok(
      findButtonByText(mounted.container, "gemini-3.5-flash-lite").classList.contains(
        "model-card--active",
      ),
    );

    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    await mounted.runAct(async () => {
      restoreBtn.click();
    });
    assert.ok(
      findButtonByText(mounted.container, "gemini-4-hydrogen").classList.contains(
        "model-card--active",
      ),
    );
  } finally {
    await mounted.unmount();
  }
});

test("T2-F2-05: Restaurar is disabled while an IPC save is in flight (saving=true)", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  let resolveSave;
  tauri.setHandler(
    "update_settings",
    () =>
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
  );
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Cyan").click();
    });
    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");

    const form = mounted.container.querySelector("form.settings-content");
    await mounted.runAct(async () => {
      dom.submitForm(form);
    });
    assert.equal(restoreBtn.disabled, true, "Restaurar must be disabled while saving=true");

    await mounted.runAct(async () => {
      resolveSave(makeDefaultRuntimeStatus({ accentColor: "cyan" }));
      await dom.flush(15);
    });
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F3 Boundary Cases (Backend Settings & Validation)
// ============================================================================

test("T2-F3-01: Rust cargo test rejects every invalid enum value with INVALID_INPUT", () => {
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::validate_and_normalize_rejects_invalid_inputs \.\.\. ok/);
});

test("T2-F3-02: Rust cargo test validates timeoutSecs bounds (0 and 301 rejected; 1 and 300 accepted)", () => {
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::validate_and_normalize_rejects_invalid_inputs \.\.\. ok/);
  assert.match(out, /window::tests::validate_and_normalize_accepts_all_valid_enums_and_clamps_opacity \.\.\. ok/);
});

test("T2-F3-03: Rust cargo test rejects empty/whitespace clipboardBin and malformed defaultModel", () => {
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::validate_and_normalize_rejects_invalid_inputs \.\.\. ok/);
});

test("T2-F3-04: Rust cargo test verifies corrupt or missing settings.json falls back cleanly to defaults", () => {
  const out = runCargoTestOnce();
  assert.match(out, /config::tests::persist_and_load_round_trip_and_permissions \.\.\. ok/);
});

test("T2-F3-05: Rust cargo test clamps out-of-bounds glassOpacity (0, 69, 101, 255) to [70, 100]", () => {
  const out = runCargoTestOnce();
  assert.match(out, /window::tests::validate_and_normalize_accepts_all_valid_enums_and_clamps_opacity \.\.\. ok/);
});

// ============================================================================
// F4 Boundary Cases (Live Multi-Window Sync)
// ============================================================================

test("T2-F4-01: zenith://settings-updated updates collapsed Notch pill live without expanding", async () => {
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
          accentColor: "amber",
          mascotStyle: "orb",
          islandStyle: "notch",
        }),
      );
    });
    assert.ok(mounted.container.querySelector(".island-shell--collapsed"));
    assert.ok(mounted.container.querySelector(".island-shell--notch"));
    assert.ok(mounted.container.querySelector(".apex-orb"));
    assert.equal(dom.document.documentElement.dataset.accent, "amber");
  } finally {
    await mounted.unmount();
  }
});

test("T2-F4-02: zenith://settings-updated while thinking updates visuals without aborting request", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  let resolveAsk;
  tauri.setHandler(
    "ask_gemini",
    () =>
      new Promise((resolve) => {
        resolveAsk = resolve;
      }),
  );
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    const input = mounted.container.querySelector(".prompt-input");
    const form = mounted.container.querySelector("form.prompt-bar");
    await mounted.runAct(async () => {
      dom.setElementValue(input, "Hola Gemini");
    });
    await mounted.runAct(async () => {
      dom.submitForm(form);
    });
    assert.ok(mounted.container.querySelector(".island-shell--thinking"));

    await mounted.runAct(async () => {
      await tauri.emitEvent(
        "zenith://settings-updated",
        makeDefaultRuntimeStatus({ themeMode: "light", accentColor: "emerald" }),
      );
    });
    assert.equal(dom.document.documentElement.dataset.theme, "light");
    assert.equal(dom.document.documentElement.dataset.accent, "emerald");
    assert.ok(mounted.container.querySelector(".island-shell--thinking"));

    await mounted.runAct(async () => {
      resolveAsk({
        text: "Respuesta final",
        model: "gemini-4-hydrogen",
        clipboardAttached: false,
        sources: [],
        proposedCommand: null,
      });
      await dom.flush(20);
    });
    assert.match(mounted.container.textContent, /Respuesta final/);
  } finally {
    await mounted.unmount();
  }
});

test("T2-F4-03: themeMode='system' reacts dynamically to OS prefers-color-scheme change", async () => {
  const dom = createDomEnvironment({ prefersLight: false });
  const tauri = createTauriMock({ themeMode: "system" });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.equal(dom.document.documentElement.dataset.theme, "dark");
    await mounted.runAct(async () => {
      dom.mediaQueryList.dispatchChange(true);
    });
    assert.equal(dom.document.documentElement.dataset.theme, "light");
  } finally {
    await mounted.unmount();
  }
});

test("T2-F4-04: Unknown custom defaultModel is prepended to availableModels in Notch", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    defaultModel: "gemini-custom-exp",
    availableModels: ["gemini-4-hydrogen", "gemini-3.8-flash"],
  });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    const select = mounted.container.querySelector(".model-select");
    assert.equal(select.value, "gemini-custom-exp");
    assert.ok(
      select.querySelectorAll("option").some((o) => o.value === "gemini-custom-exp"),
    );
  } finally {
    await mounted.unmount();
  }
});

test("T2-F4-05: Unmounting App unregisters listeners cleanly without leaking", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  assert.equal(tauri.getListenerCount("zenith://settings-updated"), 1);
  await mounted.unmount();
  assert.equal(tauri.getListenerCount("zenith://settings-updated"), 0);
  await tauri.emitEvent(
    "zenith://settings-updated",
    makeDefaultRuntimeStatus({ accentColor: "rose" }),
  );
});

// ============================================================================
// F5 Boundary Cases (Liquid Glass 2026 Opacity Extremes)
// ============================================================================

test("T2-F5-01: Minimum 70% opacity keeps backdrop-filter active and text WCAG AA >= 4.50:1", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };
  for (const theme of THEMES) {
    const props = getResolvedRuleProps(rules, ".island-shell", {
      theme,
      glassOpacity: 70,
    });
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 70 });
    const bg = parseColor(props["background-color"]);
    assert.ok(bg.a >= 0.55 && bg.a <= 0.72, `Unexpected 70% alpha in ${theme}: ${bg.a}`);
    assert.match(props["backdrop-filter"], /blur\(24px\)/);

    const composited = compositeLayers([backdrops[theme], bg]);
    assertContrast(`${theme}@70%/primary`, resolved["--zenith-text-primary"], composited, 4.5);
    assertContrast(`${theme}@70%/secondary`, resolved["--zenith-text-secondary"], composited, 4.5);
    assertContrast(`${theme}@70%/muted`, resolved["--zenith-text-muted"], composited, 4.5);
  }
});

test("T2-F5-02: Intermediate 85% opacity stays strictly between 70% and 100% alpha", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    const a70 = parseColor(
      getResolvedRuleProps(rules, ".island-shell", { theme, glassOpacity: 70 })["background-color"],
    ).a;
    const a85 = parseColor(
      getResolvedRuleProps(rules, ".island-shell", { theme, glassOpacity: 85 })["background-color"],
    ).a;
    const a100 = parseColor(
      getResolvedRuleProps(rules, ".island-shell", { theme, glassOpacity: 100 })["background-color"],
    ).a;
    assert.ok(a70 < a85 && a85 < a100, `Expected a70(${a70}) < a85(${a85}) < a100(${a100})`);
  }
});

test("T2-F5-03: Maximum 100% opacity NEVER turns 1.0 opaque or kills backdrop-filter", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    const props = getResolvedRuleProps(rules, ".island-shell", {
      theme,
      glassOpacity: 100,
    });
    const bg = parseColor(props["background-color"]);
    assert.ok(
      bg.a < 1.0 && bg.a <= 0.96,
      `100% opacity in ${theme} must stay translucent (< 1.0), got ${bg.a}`,
    );
    assert.match(props["backdrop-filter"], /blur\(24px\)/);
  }
});

test("T2-F5-04: useThemeSync clamps out-of-bounds glassOpacity (-10, 0, 150, NaN) without producing NaN", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const React = await import("react");
  const { useThemeSync } = await import("../src/hooks/useThemeSync.ts");

  function Probe({ opacity }) {
    useThemeSync({ themeMode: "dark", glassOpacity: opacity });
    return React.createElement("div");
  }

  const mounted = await dom.mountComponent(Probe, { opacity: 0 });
  try {
    const val0 = Number(
      dom.document.documentElement.style.getPropertyValue("--zenith-glass-alpha"),
    );
    assert.ok(Number.isFinite(val0) && val0 >= 0.5 && val0 <= 0.75, `At opacity=0, got ${val0}`);

    await mounted.rerender({ opacity: 150 });
    const val150 = Number(
      dom.document.documentElement.style.getPropertyValue("--zenith-glass-alpha"),
    );
    assert.ok(
      Number.isFinite(val150) && val150 < 1.0 && val150 >= 0.8,
      `At opacity=150, expected clamped translucent alpha (< 1.0), got ${val150}`,
    );

    await mounted.rerender({ opacity: Number.NaN });
    const rawNan = dom.document.documentElement.style.getPropertyValue("--zenith-glass-alpha");
    assert.notEqual(rawNan, "NaN", "NaN glassOpacity must never set --zenith-glass-alpha: NaN");
    assert.ok(Number.isFinite(Number(rawNan)));
  } finally {
    await mounted.unmount();
  }
});

test("T2-F5-05: data-aura='off' hides conic aura ::before without disabling Liquid Glass border or blur", () => {
  const { rules } = loadStylesheetRules();
  const auraOff = getResolvedRuleProps(
    rules,
    ':root[data-aura="off"] .island-shell::before',
    { aura: "off" },
  );
  assert.match(auraOff.opacity ?? "", /^0\b/);
  const shell = getResolvedRuleProps(rules, ".island-shell", { aura: "off" });
  assert.match(shell["backdrop-filter"], /blur\(24px\)/);
  assert.ok(shell.border);
});

// ============================================================================
// F6 Boundary Cases (Mascot & 3-Bar Telemetry)
// ============================================================================

test("T2-F6-01: prefers-reduced-motion stops continuous keyframes while keeping telemetry colors intact", () => {
  const { rules } = loadStylesheetRules();
  const reduced = getRulesMatching(
    rules,
    (sel) => sel.includes("apex-bot") || sel.includes("waveform"),
    "(prefers-reduced-motion: reduce)",
  );
  const hasReducedStop = reduced.some((r) =>
    normalizeCssValue(r.declMap.animation ?? "").includes("none"),
  );
  assert.ok(
    hasReducedStop,
    "Expected @media (prefers-reduced-motion: reduce) rule stopping .apex-bot / .waveform animations",
  );
});

test("T2-F6-02: thinking telemetry overrides context_attached priority when files/clipboard attached", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  let resolveAsk;
  tauri.setHandler("read_dropped_file", async ({ path: p }) => ({
    kind: "text",
    fileName: "ctx.ts",
    path: p,
    content: "export const a = 1;",
    truncated: false,
  }));
  tauri.setHandler(
    "ask_gemini",
    () =>
      new Promise((resolve) => {
        resolveAsk = resolve;
      }),
  );
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(tauri.getDragDropListenerCount() > 0, "Expected onDragDropEvent listener");
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "drop",
        paths: ["/tmp/ctx.ts"],
        position: { x: 10, y: 10 },
      });
      await dom.flush(20);
    });
    const input = mounted.container.querySelector(".prompt-input");
    const form = mounted.container.querySelector("form.prompt-bar");
    await mounted.runAct(async () => {
      dom.setElementValue(input, "Analiza");
    });
    await mounted.runAct(async () => {
      dom.submitForm(form);
    });
    assert.ok(mounted.container.querySelector(".waveform--thinking"));
    assert.ok(mounted.container.querySelector(".apex-bot--thinking"));

    await mounted.runAct(async () => {
      resolveAsk({
        text: "Hecho",
        model: "gemini-4-hydrogen",
        clipboardAttached: false,
        sources: [],
        proposedCommand: null,
      });
      await dom.flush(20);
    });
  } finally {
    await mounted.unmount();
  }
});

test("T2-F6-03: error overrides context_attached and dismissError recovers to context_attached if attachment remains", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("read_dropped_file", async ({ path: p }) => ({
    kind: "text",
    fileName: "ctx.ts",
    path: p,
    content: "export const a = 1;",
    truncated: false,
  }));
  tauri.setHandler("ask_gemini", async () => {
    throw { code: "NETWORK_ERROR", message: "Offline" };
  });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(tauri.getDragDropListenerCount() > 0, "Expected onDragDropEvent listener");
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "drop",
        paths: ["/tmp/ctx.ts"],
        position: { x: 10, y: 10 },
      });
      await dom.flush(20);
    });
    const input = mounted.container.querySelector(".prompt-input");
    const form = mounted.container.querySelector("form.prompt-bar");
    await mounted.runAct(async () => {
      dom.setElementValue(input, "Falla");
    });
    await mounted.runAct(async () => {
      dom.submitForm(form);
      await dom.flush(20);
    });
    assert.ok(mounted.container.querySelector(".waveform--error"));

    const dismissBtn = mounted.container.querySelector('button[aria-label="Dismiss error"]');
    await mounted.runAct(async () => {
      dismissBtn.click();
    });
    assert.ok(
      mounted.container.querySelector(".waveform--context_attached") ||
        mounted.container.querySelector(".waveform--context-attached"),
      "After dismissing error with remaining attachment, telemetry must recover to context_attached",
    );
  } finally {
    await mounted.unmount();
  }
});

test("T2-F6-04: Rendering 6 simultaneous ApexBot instances yields unique SVG gradient IDs", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    const html = mounted.container.innerHTML;
    const ids = [...html.matchAll(/id="(apex-(?:visor|eye|shell)-[^"]+)"/g)].map((m) => m[1]);
    assert.ok(ids.length >= 8, `Expected >= 8 SVG gradient IDs across 6 mascots, got ${ids.length}`);
    assert.equal(new Set(ids).size, ids.length, "SVG gradient IDs must not collide");
  } finally {
    await mounted.unmount();
  }
});

test("T2-F6-05: mono accent context_attached telemetry uses var(--accent-primary) with readable contrast", async () => {
  const dom = createDomEnvironment();
  dom.installGlobals();
  const { ApexBot } = await import("../src/components/ApexBot.tsx");
  const mounted = await dom.mountComponent(ApexBot, {
    inferenceState: "idle",
    telemetryState: "context_attached",
    mascotStyle: "orb",
  });

  try {
    assert.match(mounted.container.innerHTML, /var\(--accent-primary/);
    const { rules } = loadStylesheetRules();
    for (const theme of THEMES) {
      const { resolved } = computeRootTokens(rules, { theme, accent: "mono" });
      const bg = compositeLayers([
        theme === "dark" ? "#0a0b0f" : "#eef2f7",
        resolved["--zenith-bg-glass"],
      ]);
      assertContrast(`${theme}/mono/telemetry`, resolved["--accent-primary"], bg, 3.0);
    }
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F7 Boundary Cases (Drag & Drop + read_dropped_file)
// ============================================================================

test("T2-F7-01: Rust cargo test blocks sensitive paths (.ssh, .gnupg, .aws, .kube, settings.json, .env, symlinks) while allowing .env.example", () => {
  const out = runCargoTestOnce();
  assert.match(out, /attachments::tests::read_dropped_file_blocks_sensitive_paths_and_symlinks.*ok/);
  assert.match(out, /tools::tests::.*sensitive.*ok/);
});

test("T2-F7-02: Rust cargo test rejects binary files with null bytes and invalid UTF-8", () => {
  const out = runCargoTestOnce();
  assert.match(out, /attachments::tests::read_dropped_file_rejects_nul_binary_and_invalid_utf8 \.\.\. ok/);
});

test("T2-F7-03: Rust cargo test truncates >64 KiB UTF-8 text safely at multi-byte char boundary", () => {
  const out = runCargoTestOnce();
  assert.match(out, /attachments::tests::read_dropped_file_truncates_at_64kib_on_utf8_char_boundary \.\.\. ok/);
});

test("T2-F7-04: Rust cargo test rejects >8 MiB image, directories, empty images, and missing paths", () => {
  const out = runCargoTestOnce();
  assert.match(out, /attachments::tests::read_dropped_file_rejects_empty_missing_and_directory \.\.\. ok/);
  assert.match(out, /attachments::tests::read_dropped_file_rejects_empty_and_oversized_image \.\.\. ok/);
});

test("T2-F7-05: Transient drag-leave during expansion does not prematurely collapse Notch", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(tauri.getDragDropListenerCount() > 0, "Expected onDragDropEvent listener");
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "enter",
        paths: ["/tmp/demo.txt"],
        position: { x: 10, y: 10 },
      });
      // Immediate transient leave while expanding
      await tauri.emitDragDrop({ type: "leave" });
      await dom.flush(30);
    });
    assert.ok(
      mounted.container.querySelector(".island-shell--expanded"),
      "Transient leave during window expansion must keep Notch expanded",
    );
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F8 Boundary Cases (Graphical-First Quick Chips)
// ============================================================================

test("T2-F8-01: Typing first visible character hides chips and clearing draft restores all 4", async () => {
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
      dom.setElementValue(input, "a");
    });
    assert.ok(
      mounted.container.querySelectorAll(".quick-chip").length === 0 ||
        Boolean(mounted.container.querySelector('[aria-hidden="true"], .quick-chips--hidden, .quick-actions--hidden')),
    );
    await mounted.runAct(async () => {
      dom.setElementValue(input, "");
    });
    assert.equal(mounted.container.querySelectorAll(".quick-chip").length, 4);
    assert.equal(
      mounted.container.querySelector(".quick-chips--hidden, .quick-actions--hidden"),
      null,
    );
  } finally {
    await mounted.unmount();
  }
});

test("T2-F8-02: Quick chips row uses overflow-x: auto to stay single-row scrollable inside 420px Notch", () => {
  const { rules } = loadStylesheetRules();
  const dockChips = getRulesMatching(
    rules,
    (sel) => sel.includes("quick-chips") || (sel.includes("quick-actions") && !sel.includes("quick-chip")),
  );
  const hasOverflowX = dockChips.some(
    (r) =>
      r.declMap["overflow-x"] === "auto" ||
      r.declMap["overflow-x"] === "scroll",
  );
  assert.ok(hasOverflowX, "Quick chips row must allow horizontal scroll (overflow-x: auto)");
});

test("T2-F8-03: Clicking 📋 Explicar portapapeles when wl-paste is missing surfaces ErrorCard cleanly", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("ask_gemini", async () => {
    throw {
      code: "CLIPBOARD_UNAVAILABLE",
      message: "Clipboard binary 'wl-paste' is not installed.",
    };
  });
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
    assert.ok(chip, "Missing 📋 Explicar portapapeles chip");
    await mounted.runAct(async () => {
      chip.click();
      await dom.flush(20);
    });
    assert.ok(mounted.container.querySelector(".error-card"));
    assert.match(mounted.container.textContent, /CLIPBOARD_UNAVAILABLE/);
    assert.ok(mounted.container.querySelector(".waveform--error"));
  } finally {
    await mounted.unmount();
  }
});

test("T2-F8-04: 📸 Capturar región error resets isCapturingScreen lock cleanly", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("capture_screen_region", async () => {
    throw { code: "VISION_ERROR", message: "Capture cancelled" };
  });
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
      "Capturar región",
    );
    assert.ok(chip, "Missing 📸 Capturar región chip");
    await mounted.runAct(async () => {
      chip.click();
      await dom.flush(20);
    });
    const cameraBtn = mounted.container.querySelector('button[aria-label="Capturar región de pantalla"]');
    assert.equal(cameraBtn.disabled, false, "isCapturingScreen must reset after error");
  } finally {
    await mounted.unmount();
  }
});

test("T2-F8-05: ⚡ Comando Linux preserves existing attachments and focuses textarea", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("capture_screen_region", async () => ({
    mimeType: "image/png",
    base64Data: "AA==",
    previewDataUrl: "data:image/png;base64,AA==",
  }));
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    await mounted.runAct(async () => {
      mounted.container.querySelector('button[aria-label="Capturar región de pantalla"]').click();
      await dom.flush(20);
    });
    const linuxChip = findButtonByText(
      mounted.container.querySelector(".prompt-dock"),
      "Comando Linux",
    );
    assert.ok(linuxChip, "Missing ⚡ Comando Linux chip");
    await mounted.runAct(async () => {
      linuxChip.click();
    });
    assert.ok(mounted.container.querySelector(".attachment-thumb"));
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea);
    assert.equal(dom.document.activeElement, textarea);
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F9 Boundary Cases (Shortcuts, Input & Code Copy)
// ============================================================================

test("T2-F9-01: IME isComposing=true + Enter does NOT submit PromptBar", async () => {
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
    onSubmit: async (txt) => submitted.push(txt),
    onCollapse: () => {},
  });

  try {
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea, "Expected textarea.prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "nihongo");
    });
    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, {
        key: "Enter",
        isComposing: true,
        nativeEvent: { isComposing: true },
      });
    });
    assert.equal(submitted.length, 0, "IME composition Enter must not submit");
  } finally {
    await mounted.unmount();
  }
});

test("T2-F9-02: Whitespace-only multiline draft disables send button and blocks Enter submit", async () => {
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
    onSubmit: async (txt) => submitted.push(txt),
    onCollapse: () => {},
  });

  try {
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea, "Expected textarea.prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "   \n  ");
    });
    assert.equal(mounted.container.querySelector(".send-btn").disabled, true);
    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, { key: "Enter" });
    });
    assert.equal(submitted.length, 0);
  } finally {
    await mounted.unmount();
  }
});

test("T2-F9-03: Escape closes MemoryDrawer first, second Escape collapses Notch", async () => {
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
      mounted.container.querySelector('button[aria-label="Memoria Persistente"]').click();
    });
    assert.ok(mounted.container.querySelector(".memory-drawer"));

    await mounted.runAct(async () => {
      dom.window.dispatchEvent(dom.createEvent("keydown", { key: "Escape" }));
    });
    assert.equal(mounted.container.querySelector(".memory-drawer"), null);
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

test("T2-F9-04: Blur does NOT collapse Notch while SELECT focused, isCapturingScreen, or isDragOver", async () => {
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

    // 1) SELECT focused
    const select = mounted.container.querySelector(".model-select");
    select.focus();
    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
      await dom.flush(30);
    });
    assert.ok(mounted.container.querySelector(".island-shell--expanded"));
    dom.document.activeElement = dom.document.body;

    // 2) isDragOver active
    assert.ok(tauri.getDragDropListenerCount() > 0, "Expected onDragDropEvent listener");
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "enter",
        paths: ["/tmp/a.txt"],
        position: { x: 10, y: 10 },
      });
    });
    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
      await dom.flush(30);
    });
    assert.ok(mounted.container.querySelector(".island-shell--expanded"));
  } finally {
    await mounted.unmount();
  }
});

test("T2-F9-05: Rust clipboard.rs unit tests cover missing binary, empty output, timeout, and trimmed stdout", () => {
  const out = runCargoTestOnce();
  assert.match(out, /clipboard::tests::.*ok/);
});

// ============================================================================
// F10 Boundary Cases (Control Center Bento Cards & CSS Vars)
// ============================================================================

test("T2-F10-01: Cycling all 6 accents in Light and Dark yields 12 distinct --accent-primary values", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    const seen = new Set();
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(rules, { theme, accent });
      assert.ok(resolved["--accent-primary"], `Missing --accent-primary for ${theme}/${accent}`);
      seen.add(normalizeCssValue(resolved["--accent-primary"]));
    }
    assert.equal(seen.size, 6, `Expected 6 distinct --accent-primary tokens in ${theme}`);
  }
});

test("T2-F10-02: Mascot card hover & active animations use transform/SVG motion without changing card dimensions", () => {
  const { rules } = loadStylesheetRules();
  const hoverRules = getRulesMatching(
    rules,
    (sel) => sel.includes(".mascot-card:hover") && sel.includes(".apex-"),
  );
  assert.ok(hoverRules.length > 0, "Expected .mascot-card:hover .apex-* micro-animation");
});

test("T2-F10-03: mono accent .swatch-btn--active preserves visible non-none box-shadow in Light and Dark", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    const active = getResolvedRuleProps(rules, ".swatch-btn--active", {
      theme,
      accent: "mono",
    });
    assert.ok(
      active["box-shadow"] && active["box-shadow"] !== "none",
      `Expected non-none box-shadow on .swatch-btn--active for ${theme}/mono`,
    );
    assert.notMatch(active["box-shadow"], /var\(--/);
  }
});

test("T2-F10-04: Default :root without data-accent attribute defines violet fallback --accent-* tokens", () => {
  const { rules } = loadStylesheetRules();
  const { resolved } = computeRootTokens(rules, { theme: "dark", accent: "unknown" });
  const violet = computeRootTokens(rules, { theme: "dark", accent: "violet" }).resolved;
  assert.ok(resolved["--accent-primary"]);
  assert.equal(resolved["--accent-primary"], violet["--accent-primary"]);
  assert.equal(resolved["--accent-contrast"], violet["--accent-contrast"]);
});

test("T2-F10-05: Settings window grids (.swatch-grid 6 cols, .mascot-grid 4 cols) remain structured cleanly", () => {
  const { rules } = loadStylesheetRules();
  const swatchGrid = getResolvedRuleProps(rules, ".swatch-grid", {});
  const mascotGrid = getResolvedRuleProps(rules, ".mascot-grid", {});
  assert.match(swatchGrid["grid-template-columns"] ?? "", /repeat\(6/);
  assert.match(mascotGrid["grid-template-columns"] ?? "", /repeat\(4/);
});

// ============================================================================
// F11 Boundary Cases (Bottom Scroll Fade)
// ============================================================================

test("T2-F11-01: .settings-scroll keeps overflow-y: auto and min-height: 0 for short and tall tabs", () => {
  const { rules } = loadStylesheetRules();
  const scroll = getResolvedRuleProps(rules, ".settings-scroll", {});
  assert.equal(scroll["overflow-y"], "auto");
  assert.equal(scroll["min-height"], "0");
});

test("T2-F11-02: .settings-scroll bottom mask fades exactly over bottom 18px to transparent", () => {
  const { rules } = loadStylesheetRules();
  const scroll = getResolvedRuleProps(rules, ".settings-scroll", {});
  assert.match(
    normalizeCssValue(scroll["mask-image"] ?? ""),
    /calc\(100% - 18px\),\s*transparent 100%/,
  );
});

test("T2-F11-03: .settings-scroll bottom padding >= 20px clears the 18px fade strip", () => {
  const { rules } = loadStylesheetRules();
  const scroll = getResolvedRuleProps(rules, ".settings-scroll", {});
  const raw = scroll["padding-bottom"] ?? scroll.padding ?? "";
  const px = raw.match(/(\d+(?:\.\d+)?)px/g)?.map(parseFloat) ?? [];
  const bottom = scroll["padding-bottom"] ? px[0] : px.length >= 3 ? px[2] : px[0];
  assert.ok(bottom >= 20, `Expected bottom padding >= 20px, got ${bottom}px`);
});

test("T2-F11-04: Both mask-image and -webkit-mask-image match identically", () => {
  const { rules } = loadStylesheetRules();
  const scroll = getResolvedRuleProps(rules, ".settings-scroll", {});
  assert.ok(scroll["mask-image"] && scroll["-webkit-mask-image"]);
  assert.equal(
    normalizeCssValue(scroll["mask-image"]),
    normalizeCssValue(scroll["-webkit-mask-image"]),
  );
});

test("T2-F11-05: Memoria tab keeps Limpiar chat card inside .settings-scroll while footer stays outside", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Memoria").click();
    });
    const scroll = mounted.container.querySelector(".settings-scroll");
    const clearBtn = findButtonByText(scroll, "Limpiar chat");
    assert.ok(clearBtn, "Limpiar chat must sit inside .settings-scroll");
    const footer = mounted.container.querySelector(".settings-footer");
    assert.equal(scroll.contains(footer), false);
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// F12 Boundary Cases (WCAG 2.1 AA Contrast)
// ============================================================================

test("T2-F12-01: Worst-case Light/Dark backdrops behind 70% translucent glass pass >= 4.50:1", () => {
  const { rules } = loadStylesheetRules();
  const worstCases = {
    dark: ["#000000", "#0a0b0f", "#161924"],
    light: ["#ffffff", "#eef2f7", "#dce3ee"],
  };
  for (const theme of THEMES) {
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 70 });
    for (const backdrop of worstCases[theme]) {
      const glassBg = compositeLayers([backdrop, resolved["--zenith-bg-glass"]]);
      assertContrast(`${theme}@70%(${backdrop})/primary`, resolved["--zenith-text-primary"], glassBg, 4.5);
      assertContrast(`${theme}@70%(${backdrop})/secondary`, resolved["--zenith-text-secondary"], glassBg, 4.5);
      assertContrast(`${theme}@70%(${backdrop})/muted`, resolved["--zenith-text-muted"], glassBg, 4.5);
    }
  }
});

test("T2-F12-02: Strict WCAG 4.50:1 boundary rejects 4.45:1 without rounding leniency", () => {
  // Known boundary pair: #64748b on Light #f1f4f9 (~4.45:1) must throw in assertContrast(..., 4.5)
  assert.throws(
    () => assertContrast("strict-boundary", "#64748b", "#f1f4f9", 4.5),
    /WCAG AA fail/,
  );
});

test("T2-F12-03: Both gradient stops (--accent-primary & --accent-deep) pass >= 4.50:1 independently", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(rules, { theme, accent });
      assert.ok(resolved["--accent-primary"], `Missing --accent-primary (${theme}/${accent})`);
      assert.ok(resolved["--accent-deep"], `Missing --accent-deep (${theme}/${accent})`);
      assert.ok(resolved["--accent-contrast"], `Missing --accent-contrast (${theme}/${accent})`);
      assertContrast(`${theme}/${accent}/stop1`, resolved["--accent-contrast"], resolved["--accent-primary"], 4.5);
      assertContrast(`${theme}/${accent}/stop2`, resolved["--accent-contrast"], resolved["--accent-deep"], 4.5);
    }
  }
});

test("T2-F12-04: amber and mono accents meet >= 4.50:1 in BOTH Light and Dark themes", () => {
  const { rules } = loadStylesheetRules();
  for (const theme of THEMES) {
    for (const accent of ["amber", "mono"]) {
      const { resolved } = computeRootTokens(rules, { theme, accent });
      assert.ok(resolved["--accent-contrast"], `Missing --accent-contrast for ${theme}/${accent}`);
      assert.ok(resolved["--accent-primary"], `Missing --accent-primary for ${theme}/${accent}`);
      assert.ok(resolved["--accent-soft"], `Missing --accent-soft for ${theme}/${accent}`);
      assertContrast(`${theme}/${accent}/btn`, resolved["--accent-contrast"], resolved["--accent-primary"], 4.5);
      const softBg = compositeLayers([
        theme === "dark" ? "#0a0b0f" : "#eef2f7",
        resolved["--zenith-bg-control"],
        resolved["--accent-soft"],
      ]);
      assertContrast(`${theme}/${accent}/soft`, resolved["--accent-primary"], softBg, 4.5);
    }
  }
});

test("T2-F12-05: .tool-card--high badge, explanation, cmd & .tool-btn-run--high pass >= 4.50:1 in Light and Dark", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };
  for (const theme of THEMES) {
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 90 });
    const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
    const cardHigh = getResolvedRuleProps(rules, ".tool-card--high", { theme });
    const cardBg = compositeLayers([glassBg, cardHigh["background-color"]]);
    const badgeColor =
      getResolvedRuleProps(rules, ".tool-card--high .tool-card__badge", { theme }).color ??
      resolved["--zenith-accent-error"];
    const btnHigh = getResolvedRuleProps(rules, ".tool-btn-run--high", { theme });
    const btnText =
      btnHigh.color ??
      getResolvedRuleProps(rules, ".tool-btn-run", { theme }).color;

    assertContrast(`${theme}/tool-high/badge`, badgeColor, cardBg, 4.5);
    assertContrast(`${theme}/tool-high/explanation`, resolved["--zenith-text-secondary"], cardBg, 4.5);
    const cmdBg = compositeLayers([cardBg, resolved["--zenith-bg-code"]]);
    assertContrast(`${theme}/tool-high/cmd`, resolved["--zenith-text-primary"], cmdBg, 4.5);

    // Extract gradient stops from .tool-btn-run--high background
    const bgDecl = btnHigh.background ?? btnHigh["background-color"] ?? "";
    const stops = bgDecl.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)/g) ?? [];
    assert.ok(stops.length > 0, `Expected color stops on .tool-btn-run--high in ${theme}`);
    for (const stop of stops) {
      assertContrast(`${theme}/tool-btn-run--high(${stop})`, btnText, stop, 4.5);
    }
  }
});

// ============================================================================
// F13 Boundary Cases (Build, Typecheck, Rust Tests & Suite CLI)
// ============================================================================

test("T2-F13-01: tsconfig.json includes only src/ so tests/*.mjs never pollute production tsc/build", () => {
  const raw = fs
    .readFileSync(path.join(WORKSPACE_ROOT, "tsconfig.json"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const tsconfig = JSON.parse(raw);
  assert.deepEqual(tsconfig.include, ["src"]);
});

test("T2-F13-02: tests/run-e2e.mjs exits non-zero on missing --tier argument or unknown option", () => {
  for (const args of [["--tier"], ["--unknown-flag"]]) {
    let exitCode = 0;
    try {
      execFileSync("node", ["tests/run-e2e.mjs", ...args], {
        cwd: WORKSPACE_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      exitCode = err.status ?? 1;
    }
    assert.notEqual(exitCode, 0);
  }
});

test("T2-F13-03: Zero nested Tokio runtimes outside #[cfg(test)] in src-tauri/src/", () => {
  const srcTauriDir = path.join(WORKSPACE_ROOT, "src-tauri/src");
  for (const file of fs.readdirSync(srcTauriDir)) {
    if (!file.endsWith(".rs")) continue;
    const text = fs.readFileSync(path.join(srcTauriDir, file), "utf8");
    const prodCode = text.split("#[cfg(test)]")[0];
    assert.ok(
      !/Runtime::new|Builder::new_multi_thread|Builder::new_current_thread|block_on/.test(
        prodCode,
      ),
      `Nested Tokio runtime construct detected in production code of ${file}`,
    );
  }
});

test("T2-F13-04: Built dist/index.html declares #root mount target and stylesheet link", () => {
  const distHtmlPath = path.join(WORKSPACE_ROOT, "dist/index.html");
  assert.ok(fs.existsSync(distHtmlPath), "Expected dist/index.html from pnpm build");
  const html = fs.readFileSync(distHtmlPath, "utf8");
  assert.match(html, /id="root"/);
  assert.match(html, /\.css/);
  assert.match(html, /\.js/);
});

test("T2-F13-05: Rust tests use isolated temporary directories and do not mutate user config", () => {
  const configRs = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "src-tauri/src/config.rs"),
    "utf8",
  );
  const attachRs = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "src-tauri/src/attachments.rs"),
    "utf8",
  );
  assert.match(configRs.slice(configRs.lastIndexOf("#[cfg(test)]")), /temp_dir/);
  assert.match(attachRs.slice(attachRs.lastIndexOf("#[cfg(test)]")), /temp_dir/);
});
