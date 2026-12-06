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

function findButtonByText(container, text) {
  return container
    .querySelectorAll("button")
    .find((btn) => btn.textContent.includes(text));
}

function normalizeCssValue(val) {
  return String(val ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

// ============================================================================
// Tier 4 — 6 Real-World Multi-Step E2E Application Scenarios
// ============================================================================

test("T4-SCN-01: Control Center full customization -> Dirty -> Restaurar -> Save -> Notch live sync", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    islandStyle: "island",
    themeMode: "dark",
    accentColor: "violet",
    mascotStyle: "bot",
    glassOpacity: 90,
    customSystemPrompt: "",
  });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const { App } = await import("../src/App.tsx");

  const notch = await dom.mountComponent(App);
  const settings = await dom.mountComponent(SettingsApp);

  try {
    // 1. Verify clean initial state
    const footer = settings.container.querySelector(".settings-footer");
    assert.match(footer.textContent, /✓\s*Configuración al día/);
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);
    const restoreBtn = findButtonByText(footer, "Restaurar");
    assert.ok(restoreBtn, "Missing Restaurar button");
    assert.equal(restoreBtn.disabled, true);

    // 2. Customize across tabs -> dirty
    await settings.runAct(async () => {
      findButtonByText(settings.container, "Notch").click();
      findButtonByText(settings.container, "Claro (Pearl)").click();
      findButtonByText(settings.container, "Cyan").click();
      findButtonByText(settings.container, "Cyber Neko").click();
      dom.setElementValue(
        settings.container.querySelector('input[aria-label="Opacidad del cristal"]'),
        "80",
      );
      findButtonByText(settings.container, "Comportamiento").click();
    });
    await settings.runAct(async () => {
      dom.setElementValue(
        settings.container.querySelector("#apex-custom-prompt"),
        "  Responde en español  ",
      );
    });
    assert.match(footer.textContent, /●\s*Cambios sin guardar/);
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, false);
    assert.equal(restoreBtn.disabled, false);

    // 3. Click Restaurar -> reverts everything without saving
    await settings.runAct(async () => {
      restoreBtn.click();
    });
    assert.match(footer.textContent, /✓\s*Configuración al día/);
    assert.equal(dom.document.documentElement.dataset.theme, "dark");
    assert.equal(dom.document.documentElement.dataset.accent, "violet");

    // 4. Re-apply and Save
    await settings.runAct(async () => {
      findButtonByText(settings.container, "Apariencia").click();
    });
    await settings.runAct(async () => {
      findButtonByText(settings.container, "Notch").click();
      findButtonByText(settings.container, "Claro (Pearl)").click();
      findButtonByText(settings.container, "Cyan").click();
      findButtonByText(settings.container, "Cyber Neko").click();
      dom.setElementValue(
        settings.container.querySelector('input[aria-label="Opacidad del cristal"]'),
        "80",
      );
    });
    await settings.runAct(async () => {
      dom.submitForm(settings.container.querySelector("form.settings-content"));
      await dom.flush(30);
    });

    // 5. Verify clean + live sync on Notch
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);
    assert.equal(dom.document.documentElement.dataset.theme, "light");
    assert.equal(dom.document.documentElement.dataset.accent, "cyan");
    assert.ok(notch.container.querySelector(".island-shell--notch"));
    assert.ok(notch.container.querySelector(".apex-neko"));

    const { rules } = loadStylesheetRules();
    const shell = getResolvedRuleProps(rules, ".island-shell", {
      theme: "light",
      accent: "cyan",
      glassOpacity: 80,
    });
    assert.equal(
      normalizeCssValue(shell["backdrop-filter"]),
      "blur(24px) saturate(170%)",
    );
    const bg = parseColor(shell["background-color"]);
    assert.ok(bg.a < 0.84 && bg.a > 0.6, `Expected 80% modulated Light alpha, got ${bg.a}`);
  } finally {
    await settings.unmount();
    await notch.unmount();
  }
});

test("T4-SCN-02: Collapsed Notch magnetic Drag & Drop -> context_attached -> Shift+Enter -> Enter -> 1-click Copy", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  let resolveAsk;
  tauri.setHandler("read_dropped_file", async ({ path: p }) => ({
    kind: "text",
    fileName: "app.ts",
    path: p,
    content: "export const greeting = 'hola';",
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
    assert.ok(mounted.container.querySelector(".island-shell--collapsed"));
    assert.ok(mounted.container.querySelector(".waveform--idle"));
    assert.ok(tauri.getDragDropListenerCount() > 0, "Expected onDragDropEvent listener");

    // Drag enter -> expands with halo
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "enter",
        paths: ["/tmp/app.ts"],
        position: { x: 25, y: 15 },
      });
      await dom.flush(30);
    });
    assert.ok(mounted.container.querySelector(".island-shell--drag-over"));
    assert.ok(mounted.container.querySelector(".island-shell--expanded"));

    // Drop -> clears halo, attaches file, sets context_attached, keeps 4 chips
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "drop",
        paths: ["/tmp/app.ts"],
        position: { x: 25, y: 15 },
      });
      await dom.flush(20);
    });
    assert.equal(mounted.container.querySelector(".island-shell--drag-over"), null);
    assert.match(mounted.container.textContent, /app\.ts/);
    assert.ok(
      mounted.container.querySelector(".waveform--context_attached") ||
        mounted.container.querySelector(".waveform--context-attached"),
    );
    assert.equal(mounted.container.querySelectorAll(".prompt-dock .quick-chip").length, 4);

    // Type + Shift+Enter + Enter
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea, "Expected textarea.prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "Explica este archivo");
    });
    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, { key: "Enter", shiftKey: true });
    });
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "Explica este archivo\nen 3 puntos");
    });
    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, { key: "Enter" });
    });
    assert.ok(mounted.container.querySelector(".waveform--thinking"));

    // Resolve Gemini response with code block
    await mounted.runAct(async () => {
      resolveAsk({
        text: "Aquí tienes:\n```ts\nconsole.log('hola');\n```",
        model: "gemini-4-hydrogen",
        clipboardAttached: false,
        sources: [],
        proposedCommand: null,
      });
      await dom.flush(20);
    });

    const copyBtn = mounted.container.querySelector(".code-block__copy");
    assert.ok(copyBtn);
    await mounted.runAct(async () => {
      copyBtn.click();
      await dom.flush(10);
    });
    assert.deepEqual(dom.clipboardLog, ["console.log('hola');"]);
    assert.match(copyBtn.textContent, /Copied/);
  } finally {
    await mounted.unmount();
  }
});

test("T4-SCN-03: Quick chips -> missing wl-paste graceful recovery -> ⚡ Comando Linux prefill & submit", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  let callNum = 0;
  tauri.setHandler("ask_gemini", async () => {
    callNum++;
    if (callNum === 1) {
      throw { code: "CLIPBOARD_UNAVAILABLE", message: "wl-paste not found" };
    }
    return {
      text: "Usa `journalctl -p 3 -xb`.",
      model: "gemini-4-hydrogen",
      clipboardAttached: false,
      sources: [],
      proposedCommand: null,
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

    const dock = mounted.container.querySelector(".prompt-dock");
    const clipChip = findButtonByText(dock, "Explicar portapapeles");
    assert.ok(clipChip, "Missing 📋 Explicar portapapeles chip");
    await mounted.runAct(async () => {
      clipChip.click();
      await dom.flush(20);
    });
    assert.ok(mounted.container.querySelector(".error-card"));
    assert.ok(mounted.container.querySelector(".waveform--error"));

    // Dismiss error -> returns to idle -> click ⚡ Comando Linux
    await mounted.runAct(async () => {
      mounted.container.querySelector('button[aria-label="Dismiss error"]').click();
    });
    assert.ok(mounted.container.querySelector(".waveform--idle"));

    const linuxChip = findButtonByText(dock, "Comando Linux");
    assert.ok(linuxChip, "Missing ⚡ Comando Linux chip");
    await mounted.runAct(async () => {
      linuxChip.click();
    });
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea && textarea.value.trim().length > 0);
    assert.equal(dom.document.activeElement, textarea);

    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, { key: "Enter" });
      await dom.flush(20);
    });
    assert.match(mounted.container.textContent, /journalctl/);
  } finally {
    await mounted.unmount();
  }
});

test("T4-SCN-04: Production dist/ CSS bundle preserves Bento animations, glow, scroll mask-image, and Liquid Glass", () => {
  execFileSync("pnpm", ["build"], {
    cwd: WORKSPACE_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const { distRules, distCssText } = loadStylesheetRules({ includeDist: true });
  assert.ok(distRules && distCssText, "Missing built dist/assets/*.css");

  const scroll = getResolvedRuleProps(distRules, ".settings-scroll", {});
  assert.match(
    normalizeCssValue(scroll["mask-image"] ?? ""),
    /linear-gradient\(to bottom,\s*black calc\(100% - 18px\),\s*transparent 100%\)/,
  );

  const hoverAnim = getRulesMatching(
    distRules,
    (sel) => sel.includes(".mascot-card:hover") && sel.includes(".apex-"),
  );
  assert.ok(hoverAnim.length > 0, "dist CSS must include .mascot-card:hover micro-animations");

  const swatchGlow = getResolvedRuleProps(distRules, ".swatch-btn--active", {
    theme: "dark",
    accent: "cyan",
  });
  assert.ok(
    swatchGlow["box-shadow"] && swatchGlow["box-shadow"] !== "none",
    "dist CSS .swatch-btn--active must resolve colored box-shadow",
  );
});

test("T4-SCN-05: Sensitive file guard (.ssh/.env/settings.json) + Light mode .tool-card--high readability", async () => {
  const rustOut = execFileSync(
    "cargo",
    [
      "test",
      "--manifest-path",
      path.join(WORKSPACE_ROOT, "src-tauri/Cargo.toml"),
      "read_dropped_file_blocks_sensitive_paths_and_symlinks",
    ],
    { cwd: WORKSPACE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  assert.match(rustOut, /test result: ok\. 1 passed; 0 failed;/);

  // Render high-risk ToolApprovalCard in Light mode + verify WCAG AA contrast
  const dom = createDomEnvironment();
  dom.installGlobals();
  dom.document.documentElement.dataset.theme = "light";
  const { ToolApprovalCard } = await import("../src/components/ToolApprovalCard.tsx");
  const mounted = await dom.mountComponent(ToolApprovalCard, {
    proposed: {
      command: "sudo pacman -Syu",
      explanation: "Actualiza todos los paquetes del sistema.",
      riskLevel: "high",
    },
    status: "pending",
    onApprove: () => {},
    onReject: () => {},
  });

  try {
    assert.ok(mounted.container.querySelector(".tool-card--high"));
    const { rules } = loadStylesheetRules();
    const { resolved } = computeRootTokens(rules, { theme: "light", glassOpacity: 90 });
    const glassBg = compositeLayers(["#eef2f7", resolved["--zenith-bg-glass"]]);
    const cardHigh = getResolvedRuleProps(rules, ".tool-card--high", { theme: "light" });
    const cardBg = compositeLayers([glassBg, cardHigh["background-color"]]);
    assertContrast("T4-SCN-05/light/tool-high/explanation", resolved["--zenith-text-secondary"], cardBg, 4.5);
    assertContrast(
      "T4-SCN-05/light/tool-high/badge",
      getResolvedRuleProps(rules, ".tool-card--high .tool-card__badge", { theme: "light" }).color ??
        resolved["--zenith-accent-error"],
      cardBg,
      4.5,
    );
  } finally {
    await mounted.unmount();
  }
});

test("T4-SCN-06: Cold restart config persistence (Rust) + MemoryDrawer Escape precedence + blur ergonomics", async () => {
  const rustOut = execFileSync(
    "cargo",
    [
      "test",
      "--manifest-path",
      path.join(WORKSPACE_ROOT, "src-tauri/Cargo.toml"),
      "config::tests::",
    ],
    { cwd: WORKSPACE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  assert.match(rustOut, /test result: ok\. \d+ passed; 0 failed;/);

  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    themeMode: "dark",
    accentColor: "emerald",
    glassOpacity: 76,
    collapseOnBlur: true,
    customSystemPrompt: "Directo",
  });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.equal(dom.document.documentElement.dataset.accent, "emerald");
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

    await mounted.runAct(async () => {
      dom.window.dispatchEvent(dom.createEvent("keydown", { key: "Escape" }));
      await dom.flush(230);
    });
    assert.ok(mounted.container.querySelector(".island-shell--collapsed"));

    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
      await dom.flush(230);
    });
    assert.ok(mounted.container.querySelector(".island-shell--collapsed"));
  } finally {
    await mounted.unmount();
  }
});

// ============================================================================
// Tier 4 — Exhaustive Mathematical WCAG 2.1 AA Matrix (6 Accents x 2 Themes)
// ============================================================================

test("T4-WCAG-01: Exhaustive 6 accents x 2 themes surface & typography WCAG AA matrix (70%, 90%, 100% opacity)", () => {
  const { rules } = loadStylesheetRules({ includeDist: true });
  const activeRules = rules;
  const backdrops = {
    dark: ["#0a0b0f", "#161924"],
    light: ["#eef2f7", "#ffffff"],
  };

  for (const theme of THEMES) {
    for (const opacity of [70, 90, 100]) {
      for (const accent of ACCENTS) {
        const { resolved } = computeRootTokens(activeRules, {
          theme,
          accent,
          glassOpacity: opacity,
        });

        for (const backdrop of backdrops[theme]) {
          const glassBg = compositeLayers([backdrop, resolved["--zenith-bg-glass"]]);
          const ctrlBg = compositeLayers([backdrop, resolved["--zenith-bg-control"]]);
          const cardBg = compositeLayers([backdrop, resolved["--zenith-bg-settings-card"]]);
          const codeBg = compositeLayers([glassBg, resolved["--zenith-bg-code"]]);

          assertContrast(`${theme}/${accent}@${opacity}%(${backdrop})/primary-glass`, resolved["--zenith-text-primary"], glassBg, 4.5);
          assertContrast(`${theme}/${accent}@${opacity}%(${backdrop})/secondary-glass`, resolved["--zenith-text-secondary"], glassBg, 4.5);
          assertContrast(`${theme}/${accent}@${opacity}%(${backdrop})/muted-glass`, resolved["--zenith-text-muted"], glassBg, 4.5);
          assertContrast(`${theme}/${accent}@${opacity}%(${backdrop})/muted-ctrl`, resolved["--zenith-text-muted"], ctrlBg, 4.5);
          assertContrast(`${theme}/${accent}@${opacity}%(${backdrop})/muted-code`, resolved["--zenith-text-muted"], codeBg, 4.5);
          assertContrast(`${theme}/${accent}@${opacity}%(${backdrop})/emerald-card`, resolved["--zenith-accent-emerald"], cardBg, 4.5);
        }
      }
    }
  }
});

test("T4-WCAG-02: Exhaustive 6 accents x 2 themes buttons, badges & UI border indicators WCAG AA matrix", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };

  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(rules, {
        theme,
        accent,
        glassOpacity: 90,
      });

      assert.ok(resolved["--accent-contrast"], `Missing --accent-contrast for ${theme}/${accent}`);
      assert.ok(resolved["--accent-primary"], `Missing --accent-primary for ${theme}/${accent}`);
      assert.ok(resolved["--accent-deep"], `Missing --accent-deep for ${theme}/${accent}`);
      assert.ok(resolved["--accent-soft"], `Missing --accent-soft for ${theme}/${accent}`);
      assertContrast(`${theme}/${accent}/btn-primary`, resolved["--accent-contrast"], resolved["--accent-primary"], 4.5);
      assertContrast(`${theme}/${accent}/btn-deep`, resolved["--accent-contrast"], resolved["--accent-deep"], 4.5);

      const softOverCtrl = compositeLayers([
        backdrops[theme],
        resolved["--zenith-bg-control"],
        resolved["--accent-soft"],
      ]);
      const softOverGlass = compositeLayers([
        backdrops[theme],
        resolved["--zenith-bg-glass"],
        resolved["--accent-soft"],
      ]);
      assertContrast(`${theme}/${accent}/badge-ctrl`, resolved["--accent-primary"], softOverCtrl, 4.5);
      assertContrast(`${theme}/${accent}/badge-glass`, resolved["--accent-primary"], softOverGlass, 4.5);

      // UI Component >= 3.00:1 check for active border vs glass background
      const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
      const borderComp = compositeLayers([glassBg, resolved["--zenith-border-active"]]);
      assertContrast(`${theme}/${accent}/ui-border-active`, borderComp, glassBg, 3.0);
    }
  }
});

test("T4-WCAG-03: Semantic warning, error & .tool-card--high contrast matrix across Light & Dark", () => {
  const { rules } = loadStylesheetRules();
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };

  for (const theme of THEMES) {
    const { resolved } = computeRootTokens(rules, { theme, glassOpacity: 90 });
    const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
    const warnBg = compositeLayers([glassBg, resolved["--zenith-warning-bg"]]);
    const errBg = compositeLayers([glassBg, resolved["--zenith-error-bg"]]);

    assertContrast(`${theme}/warning-text`, resolved["--zenith-warning-text"], warnBg, 4.5);
    assertContrast(`${theme}/error-text`, resolved["--zenith-accent-error"], errBg, 4.5);

    const cardHigh = getResolvedRuleProps(rules, ".tool-card--high", { theme });
    const cardHighBg = compositeLayers([glassBg, cardHigh["background-color"]]);
    assertContrast(`${theme}/tool-high/explanation`, resolved["--zenith-text-secondary"], cardHighBg, 4.5);
    assertContrast(
      `${theme}/tool-high/badge`,
      getResolvedRuleProps(rules, ".tool-card--high .tool-card__badge", { theme }).color ??
        resolved["--zenith-accent-error"],
      cardHighBg,
      4.5,
    );
  }
});

test("T4-WCAG-04: Built dist/assets/*.css matches source WCAG AA tokens identically", () => {
  const { distRules } = loadStylesheetRules({ includeDist: true });
  assert.ok(distRules, "Run pnpm build before T4-WCAG-04");
  const backdrops = { dark: "#0a0b0f", light: "#eef2f7" };

  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const { resolved } = computeRootTokens(distRules, {
        theme,
        accent,
        glassOpacity: 90,
      });
      assert.ok(resolved["--accent-primary"], `dist CSS missing --accent-primary for ${theme}/${accent}`);
      assert.ok(resolved["--accent-contrast"], `dist CSS missing --accent-contrast for ${theme}/${accent}`);
      assertContrast(`dist/${theme}/${accent}/btn`, resolved["--accent-contrast"], resolved["--accent-primary"], 4.5);
      const glassBg = compositeLayers([backdrops[theme], resolved["--zenith-bg-glass"]]);
      assertContrast(`dist/${theme}/${accent}/muted`, resolved["--zenith-text-muted"], glassBg, 4.5);
    }
  }
});
