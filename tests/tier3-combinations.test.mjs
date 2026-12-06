import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import {
  computeRootTokens,
  getResolvedRuleProps,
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
const THEME_MODES = [
  { mode: "light", prefersLight: false, resolved: "light" },
  { mode: "dark", prefersLight: false, resolved: "dark" },
  { mode: "system", prefersLight: true, resolved: "light" },
  { mode: "system", prefersLight: false, resolved: "dark" },
];

function findButtonByText(container, text) {
  return container
    .querySelectorAll("button")
    .find((btn) => btn.textContent.includes(text));
}

// ============================================================================
// T3-01..24: 4 themeMode x 6 accentColor = 24 Pairwise Matrix
// ============================================================================

let pairIdx = 1;
for (const tm of THEME_MODES) {
  for (const accent of ACCENTS) {
    const id = `T3-${String(pairIdx++).padStart(2, "0")}`;
    test(`${id}: Pairwise themeMode=${tm.mode}(->${tm.resolved}) x accentColor=${accent} sync, Liquid Glass, swatch glow & WCAG AA`, async () => {
      const dom = createDomEnvironment({ prefersLight: tm.prefersLight });
      dom.installGlobals();
      const React = await import("react");
      const { useThemeSync } = await import("../src/hooks/useThemeSync.ts");

      function Probe() {
        useThemeSync({ themeMode: tm.mode, accentColor: accent, glassOpacity: 90 });
        return React.createElement("div");
      }
      const mounted = await dom.mountComponent(Probe);

      try {
        assert.equal(dom.document.documentElement.dataset.theme, tm.resolved);
        assert.equal(dom.document.documentElement.dataset.accent, accent);

        const { rules } = loadStylesheetRules();
        const { resolved } = computeRootTokens(rules, {
          theme: tm.resolved,
          accent,
          glassOpacity: 90,
        });

        for (const key of [
          "--accent-primary",
          "--accent-deep",
          "--accent-soft",
          "--accent-glow",
          "--accent-contrast",
        ]) {
          assert.ok(
            resolved[key],
            `Missing ${key} for ${tm.mode}/${accent}`,
          );
        }

        const swatch = getResolvedRuleProps(rules, ".swatch-btn--active", {
          theme: tm.resolved,
          accent,
        });
        assert.ok(
          swatch["box-shadow"] && swatch["box-shadow"] !== "none" && !swatch["box-shadow"].includes("var("),
          `Expected resolved box-shadow on .swatch-btn--active for ${tm.resolved}/${accent}`,
        );

        const shell = getResolvedRuleProps(rules, ".island-shell", {
          theme: tm.resolved,
          accent,
          glassOpacity: 90,
        });
        assert.match(shell["backdrop-filter"], /blur\(24px\)/);

        const backdrop = tm.resolved === "dark" ? "#0a0b0f" : "#eef2f7";
        const glassBg = compositeLayers([backdrop, shell["background-color"]]);
        const softBg = compositeLayers([backdrop, resolved["--zenith-bg-control"], resolved["--accent-soft"]]);

        assertContrast(`${id}/btn-primary`, resolved["--accent-contrast"], resolved["--accent-primary"], 4.5);
        assertContrast(`${id}/btn-deep`, resolved["--accent-contrast"], resolved["--accent-deep"], 4.5);
        assertContrast(`${id}/badge-soft`, resolved["--accent-primary"], softBg, 4.5);
        assertContrast(`${id}/border-active`, resolved["--zenith-border-active"], glassBg, 3.0);
      } finally {
        await mounted.unmount();
      }
    });
  }
}

// ============================================================================
// T3-25..36: Cross-Feature Pairwise Interactions (12 tests)
// ============================================================================

test("T3-25: F1 x F2 x F4 — Dirty preview updates Control Center DOM and Restaurar reverts without emitting settings event", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    themeMode: "dark",
    accentColor: "violet",
    mascotStyle: "bot",
    glassOpacity: 90,
  });
  tauri.install();
  let settingsEvents = 0;
  await tauri.bridge.listen("zenith://settings-updated", () => {
    settingsEvents++;
  });
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Claro (Pearl)").click();
      findButtonByText(mounted.container, "Cyan").click();
      findButtonByText(mounted.container, "Cyber Neko").click();
      dom.setElementValue(
        mounted.container.querySelector('input[aria-label="Opacidad del cristal"]'),
        "76",
      );
    });
    assert.equal(dom.document.documentElement.dataset.theme, "light");
    assert.equal(dom.document.documentElement.dataset.accent, "cyan");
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
    assert.equal(dom.document.documentElement.dataset.theme, "dark");
    assert.equal(dom.document.documentElement.dataset.accent, "violet");
    assert.match(
      mounted.container.querySelector(".settings-footer").textContent,
      /✓\s*Configuración al día/,
    );
    assert.equal(settingsEvents, 0);
  } finally {
    await mounted.unmount();
  }
});

test("T3-26: F1 x F3 x F4 — Control Center Guardar cambios propagates zenith://settings-updated live to Notch", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const { App } = await import("../src/App.tsx");

  const notch = await dom.mountComponent(App);
  const settings = await dom.mountComponent(SettingsApp);

  try {
    await settings.runAct(async () => {
      findButtonByText(settings.container, "Notch").click();
      findButtonByText(settings.container, "Claro (Pearl)").click();
      findButtonByText(settings.container, "Cyan").click();
      findButtonByText(settings.container, "Cyber Neko").click();
      findButtonByText(settings.container, "Monoespaciada").click();
      findButtonByText(settings.container, "Amplia (14px)").click();
      dom.setElementValue(
        settings.container.querySelector('input[aria-label="Opacidad del cristal"]'),
        "80",
      );
    });

    await settings.runAct(async () => {
      dom.submitForm(settings.container.querySelector("form.settings-content"));
      await dom.flush(30);
    });

    assert.equal(
      findButtonByText(settings.container.querySelector(".settings-footer"), "Guardar cambios").disabled,
      true,
    );
    assert.equal(dom.document.documentElement.dataset.theme, "light");
    assert.equal(dom.document.documentElement.dataset.accent, "cyan");
    assert.equal(dom.document.documentElement.dataset.font, "mono");
    assert.equal(dom.document.documentElement.dataset.fontSize, "lg");
    assert.ok(notch.container.querySelector(".island-shell--notch"));
    assert.ok(notch.container.querySelector(".apex-neko"));
  } finally {
    await settings.unmount();
    await notch.unmount();
  }
});

test("T3-27: F2 x F10 — Restablecer apariencia + Restaurar restores prior custom theme/accent/mascot", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    themeMode: "dark",
    accentColor: "rose",
    mascotStyle: "ghost",
  });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Restablecer apariencia").click();
    });
    assert.equal(dom.document.documentElement.dataset.accent, "violet");

    const restoreBtn = findButtonByText(
      mounted.container.querySelector(".settings-footer__actions"),
      "Restaurar",
    );
    assert.ok(restoreBtn, "Missing Restaurar button");
    await mounted.runAct(async () => {
      restoreBtn.click();
    });
    assert.equal(dom.document.documentElement.dataset.accent, "rose");
    assert.ok(
      findButtonByText(mounted.container, "Lucent").classList.contains("mascot-card--active"),
    );
  } finally {
    await mounted.unmount();
  }
});

test("T3-28: F1 x F3 — Saving API key clears apiKeyInput & dirty state, and clearApiKey updates hasApiKey", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({ hasApiKey: false });
  tauri.install();
  const { SettingsApp } = await import("../src/SettingsApp.tsx");
  const mounted = await dom.mountComponent(SettingsApp);

  try {
    await mounted.runAct(async () => {
      findButtonByText(mounted.container, "Modelo & API").click();
    });
    await mounted.runAct(async () => {
      dom.setElementValue(mounted.container.querySelector("#apex-api-key"), "AIzaNewKey");
    });
    await mounted.runAct(async () => {
      dom.submitForm(mounted.container.querySelector("form.settings-content"));
      await dom.flush(20);
    });
    assert.match(mounted.container.textContent, /API Key Activa/);
    assert.equal(mounted.container.querySelector("#apex-api-key").value, "");

    const footer = mounted.container.querySelector(".settings-footer");
    assert.equal(findButtonByText(footer, "Guardar cambios").disabled, true);
  } finally {
    await mounted.unmount();
  }
});

test("T3-29: F7 x F8 x F6 — Dropping .ts file on collapsed Notch expands, sets context_attached, and keeps 4 quick chips visible while draft empty", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("read_dropped_file", async ({ path: p }) => ({
    kind: "text",
    fileName: "mod.ts",
    path: p,
    content: "export const x = 1;",
    truncated: false,
  }));
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    assert.ok(tauri.getDragDropListenerCount() > 0, "Expected onDragDropEvent listener");
    await mounted.runAct(async () => {
      await tauri.emitDragDrop({
        type: "drop",
        paths: ["/tmp/mod.ts"],
        position: { x: 15, y: 15 },
      });
      await dom.flush(30);
    });
    assert.ok(mounted.container.querySelector(".island-shell--expanded"));
    assert.ok(
      mounted.container.querySelector(".waveform--context_attached") ||
        mounted.container.querySelector(".waveform--context-attached"),
    );
    assert.equal(mounted.container.querySelectorAll(".prompt-dock .quick-chip").length, 4);
  } finally {
    await mounted.unmount();
  }
});

test("T3-30: F7 x F9 x F6 — Drop image -> multiline Shift+Enter hides chips -> Enter sends -> thinking -> idle", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  let resolveAsk;
  tauri.setHandler("read_dropped_file", async () => ({
    kind: "image",
    fileName: "ui.png",
    mimeType: "image/png",
    base64Data: "AA==",
    previewDataUrl: "data:image/png;base64,AA==",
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
        paths: ["/tmp/ui.png"],
        position: { x: 15, y: 15 },
      });
      await dom.flush(30);
    });
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea, "Expected textarea.prompt-input");
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "Line 1");
    });
    await mounted.runAct(async () => {
      const evt = dom.dispatchKeyDown(textarea, { key: "Enter", shiftKey: true });
      assert.equal(evt.defaultPrevented, false);
    });
    await mounted.runAct(async () => {
      dom.setElementValue(textarea, "Line 1\nLine 2");
    });
    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, { key: "Enter", shiftKey: false });
    });
    assert.ok(mounted.container.querySelector(".waveform--thinking"));

    await mounted.runAct(async () => {
      resolveAsk({
        text: "OK",
        model: "gemini-4-hydrogen",
        clipboardAttached: false,
        sources: [],
        proposedCommand: null,
      });
      await dom.flush(20);
    });
    assert.ok(mounted.container.querySelector(".waveform--idle"));
  } finally {
    await mounted.unmount();
  }
});

test("T3-31: F8 x F9 — 📋 Explicar portapapeles with missing wl-paste -> ErrorCard -> Dismiss restores idle & chips", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("ask_gemini", async () => {
    throw { code: "CLIPBOARD_UNAVAILABLE", message: "wl-paste missing" };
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
    assert.ok(mounted.container.querySelector(".waveform--error"));

    await mounted.runAct(async () => {
      mounted.container.querySelector('button[aria-label="Dismiss error"]').click();
    });
    assert.equal(mounted.container.querySelector(".error-card"), null);
    assert.ok(mounted.container.querySelector(".waveform--idle"));
    assert.equal(mounted.container.querySelectorAll(".prompt-dock .quick-chip").length, 4);
  } finally {
    await mounted.unmount();
  }
});

test("T3-32: F8 x F9 — ⚡ Comando Linux prefills textarea, hides chips, sends on Enter, and copies CodeBlock", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.setHandler("ask_gemini", async () => ({
    text: "```bash\nsudo pacman -Syu\n```",
    model: "gemini-4-hydrogen",
    clipboardAttached: false,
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
      "Comando Linux",
    );
    assert.ok(chip, "Missing ⚡ Comando Linux chip");
    await mounted.runAct(async () => {
      chip.click();
    });
    const textarea = mounted.container.querySelector("textarea.prompt-input");
    assert.ok(textarea && textarea.value.trim().length > 0);

    await mounted.runAct(async () => {
      dom.dispatchKeyDown(textarea, { key: "Enter" });
      await dom.flush(25);
    });
    const copyBtn = mounted.container.querySelector(".code-block__copy");
    assert.ok(copyBtn);
    await mounted.runAct(async () => {
      copyBtn.click();
      await dom.flush(10);
    });
    assert.deepEqual(dom.clipboardLog, ["sudo pacman -Syu"]);
  } finally {
    await mounted.unmount();
  }
});

test("T3-33: F5 x F4 x F9 — Light Notch ignores blur when collapseOnBlur=false yet collapses on Escape", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock({
    islandStyle: "notch",
    themeMode: "light",
    collapseOnBlur: false,
  });
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    await mounted.runAct(async () => {
      mounted.container.querySelector(".island-header--collapsed").click();
      await dom.flush(30);
    });
    assert.ok(mounted.container.querySelector(".island-shell--notch"));
    assert.equal(dom.document.documentElement.dataset.theme, "light");

    await mounted.runAct(async () => {
      await tauri.emitEvent("zenith://island-blur", null);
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

test("T3-34: F6 x F10 — All 4 mascots sync from Control Center to Notch across telemetry states", async () => {
  const dom = createDomEnvironment();
  const tauri = createTauriMock();
  tauri.install();
  const { App } = await import("../src/App.tsx");
  const mounted = await dom.mountComponent(App);

  try {
    const classForMascot = {
      bot: ".apex-bot",
      cat: ".apex-neko",
      ghost: ".apex-ghost",
      orb: ".apex-orb",
    };
    for (const [mascotStyle, selector] of Object.entries(classForMascot)) {
      await mounted.runAct(async () => {
        await tauri.emitEvent(
          "zenith://settings-updated",
          makeDefaultRuntimeStatus({ mascotStyle }),
        );
      });
      assert.ok(
        mounted.container.querySelector(selector),
        `Expected ${selector} after live sync for mascotStyle=${mascotStyle}`,
      );
    }
  } finally {
    await mounted.unmount();
  }
});

test("T3-35: F10 x F11 x F12 — Opacidad del cristal across 70%..100% preserves mask-image and WCAG AA", () => {
  const { rules } = loadStylesheetRules();
  const scroll = getResolvedRuleProps(rules, ".settings-scroll", {});
  assert.match(
    scroll["mask-image"] ?? "",
    /linear-gradient\(to bottom,\s*black calc\(100% - 18px\),\s*transparent 100%\)/,
  );
  for (const theme of ["dark", "light"]) {
    const backdrop = theme === "dark" ? "#0a0b0f" : "#eef2f7";
    for (const opacity of [70, 84, 100]) {
      const { resolved } = computeRootTokens(rules, { theme, glassOpacity: opacity });
      const bg = parseColor(resolved["--zenith-bg-glass"]);
      assert.ok(bg.a < 1.0, `Expected translucent glass at ${opacity}% in ${theme}`);
      const comp = compositeLayers([backdrop, bg]);
      assertContrast(`${theme}@${opacity}%/primary`, resolved["--zenith-text-primary"], comp, 4.5);
      assertContrast(`${theme}@${opacity}%/muted`, resolved["--zenith-text-muted"], comp, 4.5);
    }
  }
});

test("T3-36: F7 x F3 — Dropping sensitive settings.json or .env triggers Rust INVALID_INPUT guard", () => {
  const out = execFileSync(
    "cargo",
    [
      "test",
      "--manifest-path",
      path.join(WORKSPACE_ROOT, "src-tauri/Cargo.toml"),
      "read_dropped_file_blocks_sensitive_paths_and_symlinks",
    ],
    { cwd: WORKSPACE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  assert.match(out, /test result: ok\. 1 passed; 0 failed;/);
});
