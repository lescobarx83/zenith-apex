import {
  Brain,
  Check,
  Clipboard,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Minus,
  Palette,
  Plus,
  Power,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ApexBot } from "./components/ApexBot";
import { useThemeSync } from "./hooks/useThemeSync";
import {
  clearConversationHistory,
  closeSettingsWindow,
  deleteMemoryFact,
  getConversationHistory,
  getMemoryFacts,
  getRuntimeStatus,
  minimizeSettingsWindow,
  normalizeIpcError,
  previewClipboard,
  quitApp,
  saveMemoryFact,
  updateSettings,
} from "./services/ipc";
import type {
  AccentColor,
  FontFamily,
  FontSize,
  IslandStyle,
  MascotStyle,
  MemoryFact,
  ThemeMode,
} from "./types/ipc";

type SettingsTab = "appearance" | "behavior" | "model" | "environment" | "memory";

const FALLBACK_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];

const MODEL_DESCRIPTIONS: Record<string, string> = {
  "gemini-4-hydrogen": "Razonamiento equilibrado y uso diario",
  "gemini-3.8-flash": "Baja latencia para logs y código",
  "gemini-3.5-flash-lite": "Máxima velocidad en consultas breves",
};

const ACCENT_SWATCHES: { id: AccentColor; label: string; color: string }[] = [
  { id: "violet", label: "Violet", color: "#a78bfa" },
  { id: "cyan", label: "Cyan", color: "#38bdf8" },
  { id: "emerald", label: "Emerald", color: "#34d399" },
  { id: "rose", label: "Rose", color: "#fb7185" },
  { id: "amber", label: "Amber", color: "#fbbf24" },
  { id: "mono", label: "Mono", color: "#e5e7eb" },
];

const MASCOT_OPTIONS: { id: MascotStyle; name: string; desc: string }[] = [
  { id: "bot", name: "Apex Bot", desc: "Robot LED" },
  { id: "cat", name: "Cyber Neko", desc: "Gato neón" },
  { id: "ghost", name: "Lucent", desc: "Espíritu flotante" },
  { id: "orb", name: "Core Orb", desc: "Núcleo orbital" },
];

const FONT_FAMILIES: { id: FontFamily; label: string }[] = [
  { id: "sans", label: "Geométrica" },
  { id: "rounded", label: "Redondeada" },
  { id: "mono", label: "Monoespaciada" },
  { id: "system", label: "Sistema" },
];

const FONT_SIZES: { id: FontSize; label: string }[] = [
  { id: "sm", label: "Compacta (12px)" },
  { id: "md", label: "Normal (13px)" },
  { id: "lg", label: "Amplia (14px)" },
];

const CLIPBOARD_PRESETS = ["wl-paste", "xclip", "xsel"] as const;

export function SettingsApp() {
  const [activeTab, setActiveTab] = useState<SettingsTab>("appearance");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [defaultModel, setDefaultModel] = useState(FALLBACK_MODELS[0]);
  const [availableModels, setAvailableModels] =
    useState<string[]>(FALLBACK_MODELS);
  const [timeoutSecs, setTimeoutSecs] = useState(30);
  const [clipboardBin, setClipboardBin] = useState("wl-paste");

  const [runInBackground, setRunInBackground] = useState(true);
  const [collapseOnBlur, setCollapseOnBlur] = useState(true);
  const [defaultWebSearch, setDefaultWebSearch] = useState(false);
  const [customSystemPrompt, setCustomSystemPrompt] = useState("");

  const [islandStyle, setIslandStyle] = useState<IslandStyle>("island");
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [accentColor, setAccentColor] = useState<AccentColor>("violet");
  const [fontFamily, setFontFamily] = useState<FontFamily>("sans");
  const [fontSize, setFontSize] = useState<FontSize>("md");
  const [mascotStyle, setMascotStyle] = useState<MascotStyle>("bot");
  const [glassOpacity, setGlassOpacity] = useState(90);
  const [showAura, setShowAura] = useState(true);

  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [newFact, setNewFact] = useState("");
  const [rollingSummary, setRollingSummary] = useState<string | null>(null);
  const [messageCount, setMessageCount] = useState(0);
  const [clipboardTestResult, setClipboardTestResult] = useState<string | null>(
    null,
  );

  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useThemeSync({
    themeMode,
    accentColor,
    fontFamily,
    fontSize,
    glassOpacity,
    showAura,
  });

  useEffect(() => {
    let active = true;
    Promise.all([
      getRuntimeStatus(),
      getMemoryFacts(),
      getConversationHistory(),
    ])
      .then(([status, memFacts, history]) => {
        if (!active) return;
        setHasApiKey(status.hasApiKey);
        setDefaultModel(status.defaultModel);
        setTimeoutSecs(status.timeoutSecs);
        setClipboardBin(status.clipboardBin);
        setRunInBackground(status.runInBackground);
        setIslandStyle(status.islandStyle);
        setThemeMode(status.themeMode);
        setAccentColor(status.accentColor);
        setFontFamily(status.fontFamily);
        setFontSize(status.fontSize);
        setMascotStyle(status.mascotStyle);
        setGlassOpacity(status.glassOpacity);
        setShowAura(status.showAura);
        setCollapseOnBlur(status.collapseOnBlur);
        setDefaultWebSearch(status.defaultWebSearch);
        setCustomSystemPrompt(status.customSystemPrompt);
        if (status.availableModels.length > 0) {
          const models = status.availableModels.includes(status.defaultModel)
            ? status.availableModels
            : [status.defaultModel, ...status.availableModels];
          setAvailableModels(models);
        }
        setFacts(memFacts);
        setRollingSummary(history.rollingSummary);
        setMessageCount(history.messages.length);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(normalizeIpcError(err).message);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const updated = await updateSettings({
        runInBackground,
        defaultModel,
        timeoutSecs: Number(timeoutSecs) || 30,
        clipboardBin,
        islandStyle,
        themeMode,
        accentColor,
        fontFamily,
        fontSize,
        mascotStyle,
        glassOpacity,
        showAura,
        collapseOnBlur,
        defaultWebSearch,
        customSystemPrompt,
        apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : null,
      });

      setHasApiKey(updated.hasApiKey);
      setDefaultModel(updated.defaultModel);
      setTimeoutSecs(updated.timeoutSecs);
      setClipboardBin(updated.clipboardBin);
      setRunInBackground(updated.runInBackground);
      setIslandStyle(updated.islandStyle);
      setThemeMode(updated.themeMode);
      setAccentColor(updated.accentColor);
      setFontFamily(updated.fontFamily);
      setFontSize(updated.fontSize);
      setMascotStyle(updated.mascotStyle);
      setGlassOpacity(updated.glassOpacity);
      setShowAura(updated.showAura);
      setCollapseOnBlur(updated.collapseOnBlur);
      setDefaultWebSearch(updated.defaultWebSearch);
      setCustomSystemPrompt(updated.customSystemPrompt);
      setApiKeyInput("");
      setStatusMessage("Cambios guardados y aplicados al instante.");
    } catch (err) {
      setErrorMessage(normalizeIpcError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetAppearance = () => {
    setIslandStyle("island");
    setThemeMode("system");
    setAccentColor("violet");
    setFontFamily("sans");
    setFontSize("md");
    setMascotStyle("bot");
    setGlassOpacity(90);
    setShowAura(true);
    setStatusMessage(
      "Apariencia restablecida en vista previa. Pulsa Guardar cambios para aplicarla.",
    );
  };

  const handleClearKey = async () => {
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const updated = await updateSettings({
        runInBackground,
        defaultModel,
        timeoutSecs: Number(timeoutSecs) || 30,
        clipboardBin,
        islandStyle,
        themeMode,
        accentColor,
        fontFamily,
        fontSize,
        mascotStyle,
        glassOpacity,
        showAura,
        collapseOnBlur,
        defaultWebSearch,
        customSystemPrompt,
        clearApiKey: true,
      });
      setHasApiKey(updated.hasApiKey);
      setApiKeyInput("");
      setStatusMessage("Clave guardada eliminada.");
    } catch (err) {
      setErrorMessage(normalizeIpcError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddFact = async () => {
    const trimmed = newFact.trim();
    if (!trimmed) return;
    setErrorMessage(null);
    try {
      const saved = await saveMemoryFact(trimmed);
      setFacts((prev) =>
        prev.some((item) => item.id === saved.id) ? prev : [...prev, saved],
      );
      setNewFact("");
      setStatusMessage("Hecho añadido a la memoria SQLite.");
    } catch (err) {
      setErrorMessage(normalizeIpcError(err).message);
    }
  };

  const handleDeleteFact = async (id: number) => {
    setErrorMessage(null);
    try {
      await deleteMemoryFact(id);
      setFacts((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setErrorMessage(normalizeIpcError(err).message);
    }
  };

  const handleClearHistory = async () => {
    setErrorMessage(null);
    try {
      await clearConversationHistory();
      setRollingSummary(null);
      setMessageCount(0);
      setStatusMessage("Historial SQLite limpiado.");
    } catch (err) {
      setErrorMessage(normalizeIpcError(err).message);
    }
  };

  const handleTestClipboard = async () => {
    setClipboardTestResult(null);
    setErrorMessage(null);
    try {
      const text = await previewClipboard();
      setClipboardTestResult(
        text
          ? `Lectura OK (${text.length} chars): "${text.slice(0, 70)}${text.length > 70 ? "…" : ""}"`
          : "Portapapeles vacío o sin texto.",
      );
    } catch (err) {
      setClipboardTestResult(`Error: ${normalizeIpcError(err).message}`);
    }
  };

  return (
    <div className="settings-frame">
      <header className="settings-titlebar" data-tauri-drag-region>
        <div className="settings-titlebar__brand" data-tauri-drag-region>
          <ApexBot
            inferenceState={errorMessage ? "error" : "idle"}
            mascotStyle={mascotStyle}
            size={24}
          />
          <span className="settings-titlebar__title">Zenith Apex</span>
          <span className="settings-titlebar__tag">Control Center</span>
        </div>

        <div className="settings-titlebar__right">
          <span className="telemetry-pill">
            <span
              className={`status-dot ${hasApiKey ? "status-dot--idle" : "status-dot--error"}`}
            />
            <span>{hasApiKey ? "API Key Activa" : "Sin API Key"}</span>
          </span>

          <div
            className="settings-win-controls"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="icon-btn"
              onClick={() => void minimizeSettingsWindow()}
              title="Minimizar"
              aria-label="Minimizar ventana"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => void closeSettingsWindow()}
              title={
                runInBackground
                  ? "Ocultar en segundo plano"
                  : "Cerrar Zenith Apex"
              }
              aria-label="Cerrar ventana"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </header>

      <div className="settings-shell">
        <aside className="settings-sidebar">
          <nav className="settings-nav" aria-label="Secciones de configuración">
            <button
              type="button"
              className={`settings-nav__item ${activeTab === "appearance" ? "settings-nav__item--active" : ""}`}
              onClick={() => setActiveTab("appearance")}
            >
              <Palette size={14} />
              <span>Apariencia</span>
            </button>

            <button
              type="button"
              className={`settings-nav__item ${activeTab === "behavior" ? "settings-nav__item--active" : ""}`}
              onClick={() => setActiveTab("behavior")}
            >
              <Sliders size={14} />
              <span>Comportamiento</span>
            </button>

            <button
              type="button"
              className={`settings-nav__item ${activeTab === "model" ? "settings-nav__item--active" : ""}`}
              onClick={() => setActiveTab("model")}
            >
              <Cpu size={14} />
              <span>Modelo &amp; API</span>
            </button>

            <button
              type="button"
              className={`settings-nav__item ${activeTab === "environment" ? "settings-nav__item--active" : ""}`}
              onClick={() => setActiveTab("environment")}
            >
              <Terminal size={14} />
              <span>Entorno</span>
            </button>

            <button
              type="button"
              className={`settings-nav__item ${activeTab === "memory" ? "settings-nav__item--active" : ""}`}
              onClick={() => setActiveTab("memory")}
            >
              <Brain size={14} />
              <span>Memoria</span>
              <span className="settings-nav__badge">{facts.length}</span>
            </button>
          </nav>

          <div className="settings-sidebar__foot">
            <button
              type="button"
              className="gloss-btn-ghost gloss-btn-danger"
              style={{ width: "100%", justifyContent: "center" }}
              onClick={() => void quitApp()}
            >
              <Power size={13} />
              <span>Salir por completo</span>
            </button>
          </div>
        </aside>

        <form className="settings-content" onSubmit={handleSave}>
          <div className="settings-scroll">
            {activeTab === "appearance" && (
              <>
                <div className="settings-section-head">
                  <h2>Estética Zenith Gloss &amp; Mascota</h2>
                  <p>
                    Personaliza colores, tipografía, transparencia y el bichito
                    animado de la barra superior.
                  </p>
                </div>

                {/* Live Preview */}
                <div
                  className={`appearance-preview ${islandStyle === "notch" ? "appearance-preview--notch" : ""}`}
                >
                  <div className="appearance-preview__pill">
                    <div className="island-brand">
                      <ApexBot
                        inferenceState="idle"
                        mascotStyle={mascotStyle}
                        size={21}
                      />
                      <span className="island-title island-title--pill">
                        Apex
                      </span>
                    </div>
                    <span className="waveform waveform--idle">
                      <span className="waveform__bar" />
                      <span className="waveform__bar" />
                      <span className="waveform__bar" />
                    </span>
                  </div>
                  <span className="appearance-preview__caption">
                    Vista previa en vivo ({islandStyle === "notch" ? "Notch" : "Dynamic Island"})
                  </span>
                </div>

                {/* Geometry & Theme */}
                <section className="settings-card">
                  <div className="settings-field">
                    <span className="settings-field__label">
                      Estilo de superficie superior
                    </span>
                    <div className="style-card-grid">
                      <button
                        type="button"
                        className={`model-card ${islandStyle === "island" ? "model-card--active" : ""}`}
                        onClick={() => setIslandStyle("island")}
                      >
                        <div className="style-preview style-preview--island">
                          <span className="style-preview__pill" />
                        </div>
                        <span className="model-card__name">Dynamic Island</span>
                        <span className="model-card__desc">
                          Cápsula flotante separada del borde
                        </span>
                      </button>

                      <button
                        type="button"
                        className={`model-card ${islandStyle === "notch" ? "model-card--active" : ""}`}
                        onClick={() => setIslandStyle("notch")}
                      >
                        <div className="style-preview style-preview--notch">
                          <span className="style-preview__notch" />
                        </div>
                        <span className="model-card__name">Notch</span>
                        <span className="model-card__desc">
                          Anclado al ras del borde superior
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="settings-field">
                    <span className="settings-field__label">Tema base</span>
                    <div className="pill-group">
                      {(
                        [
                          { id: "system", label: "Automático (Sistema)" },
                          { id: "dark", label: "Oscuro (Obsidian)" },
                          { id: "light", label: "Claro (Pearl)" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`choice-pill ${themeMode === opt.id ? "choice-pill--active" : ""}`}
                          onClick={() => setThemeMode(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Accent Colors */}
                <section className="settings-card">
                  <div className="settings-field">
                    <span className="settings-field__label">
                      Color de acento y brillo
                    </span>
                    <div className="swatch-grid">
                      {ACCENT_SWATCHES.map((swatch) => (
                        <button
                          key={swatch.id}
                          type="button"
                          className={`swatch-btn ${accentColor === swatch.id ? "swatch-btn--active" : ""}`}
                          onClick={() => setAccentColor(swatch.id)}
                        >
                          <span
                            className="swatch-dot"
                            style={{ backgroundColor: swatch.color }}
                          />
                          <span>{swatch.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Mascot Selector */}
                <section className="settings-card">
                  <div className="settings-field">
                    <span className="settings-field__label">
                      Compañero / logo animado
                    </span>
                    <div className="mascot-grid">
                      {MASCOT_OPTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={`mascot-card ${mascotStyle === item.id ? "mascot-card--active" : ""}`}
                          onClick={() => setMascotStyle(item.id)}
                        >
                          <ApexBot
                            inferenceState="idle"
                            mascotStyle={item.id}
                            size={30}
                          />
                          <span className="mascot-card__name">{item.name}</span>
                          <span className="mascot-card__desc">{item.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Typography & Glass */}
                <section className="settings-card">
                  <div className="settings-field">
                    <span className="settings-field__label">Tipografía</span>
                    <div className="pill-group">
                      {FONT_FAMILIES.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className={`choice-pill ${fontFamily === f.id ? "choice-pill--active" : ""}`}
                          onClick={() => setFontFamily(f.id)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-field">
                    <span className="settings-field__label">
                      Tamaño de texto
                    </span>
                    <div className="pill-group">
                      {FONT_SIZES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`choice-pill ${fontSize === s.id ? "choice-pill--active" : ""}`}
                          onClick={() => setFontSize(s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-field">
                    <span className="settings-field__label">
                      Opacidad del cristal
                    </span>
                    <div className="gloss-range-row">
                      <input
                        type="range"
                        min={70}
                        max={100}
                        step={2}
                        className="gloss-range"
                        value={glassOpacity}
                        onChange={(event) =>
                          setGlassOpacity(Number(event.target.value))
                        }
                        aria-label="Opacidad del cristal"
                      />
                      <span className="gloss-range-badge">{glassOpacity}%</span>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-field">
                      <span className="settings-field__label">
                        Aura iridiscente en bordes
                      </span>
                      <span className="settings-field__hint">
                        Destello animado alrededor de la isla al enfocar o
                        pensar.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showAura}
                      className={`gloss-toggle ${showAura ? "gloss-toggle--on" : ""}`}
                      onClick={() => setShowAura((prev) => !prev)}
                      aria-label="Aura iridiscente en bordes"
                    >
                      <span className="gloss-toggle__thumb" />
                    </button>
                  </div>

                  <div>
                    <button
                      type="button"
                      className="gloss-btn-ghost"
                      onClick={handleResetAppearance}
                    >
                      <RotateCcw size={13} />
                      <span>Restablecer apariencia</span>
                    </button>
                  </div>
                </section>
              </>
            )}

            {activeTab === "behavior" && (
              <>
                <div className="settings-section-head">
                  <h2>Comportamiento del Asistente</h2>
                  <p>
                    Controla el colapso automático, segundo plano, búsqueda web
                    y personalidad de Gemini.
                  </p>
                </div>

                <section className="settings-card">
                  <div className="settings-row">
                    <div className="settings-field">
                      <span className="settings-field__label">
                        Hacer pequeño el notch/isla al hacer clic fuera
                      </span>
                      <span className="settings-field__hint">
                        Si pierdes el foco de la ventana expandida, se contrae
                        suavemente a la píldora superior.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={collapseOnBlur}
                      className={`gloss-toggle ${collapseOnBlur ? "gloss-toggle--on" : ""}`}
                      onClick={() => setCollapseOnBlur((prev) => !prev)}
                      aria-label="Colapsar al hacer clic fuera"
                    >
                      <span className="gloss-toggle__thumb" />
                    </button>
                  </div>

                  <div className="settings-row">
                    <div className="settings-field">
                      <span className="settings-field__label">
                        Mantener en segundo plano al cerrar esta ventana
                      </span>
                      <span className="settings-field__hint">
                        Al cerrar Configuración, la isla y el icono de bandeja
                        siguen ejecutándose.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={runInBackground}
                      className={`gloss-toggle ${runInBackground ? "gloss-toggle--on" : ""}`}
                      onClick={() => setRunInBackground((prev) => !prev)}
                      aria-label="Mantener en segundo plano"
                    >
                      <span className="gloss-toggle__thumb" />
                    </button>
                  </div>

                  <div className="settings-row">
                    <div className="settings-field">
                      <span className="settings-field__label">
                        Activar búsqueda web por defecto
                      </span>
                      <span className="settings-field__hint">
                        Inicia las sesiones con el modo Google Search Grounding
                        activado en la barra.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={defaultWebSearch}
                      className={`gloss-toggle ${defaultWebSearch ? "gloss-toggle--on" : ""}`}
                      onClick={() => setDefaultWebSearch((prev) => !prev)}
                      aria-label="Búsqueda web por defecto"
                    >
                      <span className="gloss-toggle__thumb" />
                    </button>
                  </div>
                </section>

                <section className="settings-card">
                  <div className="settings-field">
                    <label
                      className="settings-field__label"
                      htmlFor="apex-custom-prompt"
                    >
                      Instrucción personalizada (System Prompt)
                    </label>
                    <textarea
                      id="apex-custom-prompt"
                      className="gloss-textarea"
                      value={customSystemPrompt}
                      onChange={(event) =>
                        setCustomSystemPrompt(event.target.value)
                      }
                      placeholder="Ej: Responde siempre en español, sé directo y prioriza comandos compatibles con CachyOS / KDE Plasma 6."
                    />
                    <span className="settings-field__hint">
                      Se inyecta en cada petición junto a tu memoria persistente.
                    </span>
                  </div>
                </section>
              </>
            )}

            {activeTab === "model" && (
              <>
                <div className="settings-section-head">
                  <h2>Motor Gemini &amp; Credenciales</h2>
                  <p>
                    Selecciona el modelo Free Tier activo, el timeout HTTP y tu
                    clave privada aislada en Rust.
                  </p>
                </div>

                <section className="settings-card">
                  <h3 className="settings-card__title">Modelo por defecto</h3>
                  <div className="model-card-grid">
                    {availableModels.map((model) => (
                      <button
                        key={model}
                        type="button"
                        className={`model-card ${defaultModel === model ? "model-card--active" : ""}`}
                        onClick={() => setDefaultModel(model)}
                      >
                        <span className="model-card__name">{model}</span>
                        <span className="model-card__desc">
                          {MODEL_DESCRIPTIONS[model] ?? "Modelo Gemini activo"}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="settings-card">
                  <div className="settings-field">
                    <label className="settings-field__label" htmlFor="apex-api-key">
                      GEMINI_API_KEY
                    </label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        id="apex-api-key"
                        type={showApiKey ? "text" : "password"}
                        className="gloss-input gloss-input--mono"
                        style={{ flex: 1 }}
                        value={apiKeyInput}
                        onChange={(event) => setApiKeyInput(event.target.value)}
                        placeholder={
                          hasApiKey
                            ? "•••••••••••••••• (deja vacío para conservar la actual)"
                            : "AIzaSy... / AQ..."
                        }
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="gloss-btn-ghost"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        title={showApiKey ? "Ocultar" : "Mostrar"}
                        aria-label={showApiKey ? "Ocultar clave" : "Mostrar clave"}
                      >
                        {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      {hasApiKey && (
                        <button
                          type="button"
                          className="gloss-btn-ghost gloss-btn-danger"
                          onClick={() => void handleClearKey()}
                          disabled={saving}
                          title="Eliminar clave guardada"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <span className="settings-field__hint">
                      <KeyRound
                        size={11}
                        style={{
                          display: "inline",
                          verticalAlign: "-1px",
                          marginRight: 4,
                        }}
                      />
                      Guardada localmente en{" "}
                      <code>~/.config/zenith-apex/settings.json</code> con
                      permisos <code>0600</code>.
                    </span>
                  </div>

                  <div className="settings-field">
                    <label className="settings-field__label" htmlFor="apex-timeout">
                      Timeout de red (TLS via rustls)
                    </label>
                    <div className="gloss-range-row">
                      <input
                        id="apex-timeout"
                        type="range"
                        min={5}
                        max={120}
                        step={5}
                        className="gloss-range"
                        value={timeoutSecs}
                        onChange={(event) =>
                          setTimeoutSecs(Number(event.target.value))
                        }
                      />
                      <span className="gloss-range-badge">{timeoutSecs}s</span>
                    </div>
                  </div>
                </section>
              </>
            )}

            {activeTab === "environment" && (
              <>
                <div className="settings-section-head">
                  <h2>Integración Wayland &amp; Sistema</h2>
                  <p>
                    Configura la captura de portapapeles y prueba la lectura en
                    vivo desde tu entorno.
                  </p>
                </div>

                <section className="settings-card">
                  <div className="settings-field">
                    <span className="settings-field__label">
                      Utilidad de portapapeles (Linux)
                    </span>
                    <div className="pill-group">
                      {CLIPBOARD_PRESETS.map((bin) => (
                        <button
                          key={bin}
                          type="button"
                          className={`choice-pill ${clipboardBin === bin ? "choice-pill--active" : ""}`}
                          onClick={() => setClipboardBin(bin)}
                        >
                          {bin}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        id="apex-clipboard"
                        type="text"
                        className="gloss-input gloss-input--mono"
                        style={{ flex: 1 }}
                        value={clipboardBin}
                        onChange={(event) => setClipboardBin(event.target.value)}
                        placeholder="wl-paste"
                        aria-label="Binario personalizado de portapapeles"
                      />
                      <button
                        type="button"
                        className="gloss-btn-ghost"
                        onClick={() => void handleTestClipboard()}
                      >
                        <Clipboard size={13} />
                        <span>Probar portapapeles</span>
                      </button>
                    </div>
                    {clipboardTestResult && (
                      <span className="settings-field__hint">
                        {clipboardTestResult}
                      </span>
                    )}
                  </div>
                </section>

                <section className="settings-card">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      color: "var(--zenith-accent-emerald)",
                      fontWeight: 600,
                      fontSize: 12.5,
                    }}
                  >
                    <ShieldCheck size={15} />
                    <span>Capacidades Agénticas Activas</span>
                  </div>
                  <span className="settings-field__hint">
                    • Captura de región multimodal: <code>spectacle</code> (KDE
                    Wayland) con fallback <code>grim + slurp</code>.
                  </span>
                  <span className="settings-field__hint">
                    • Búsqueda web en tiempo real: <code>google_search</code>{" "}
                    grounding activable desde el icono del globo.
                  </span>
                  <span className="settings-field__hint">
                    • Diagnósticos de solo lectura y lectura de archivos hasta 32
                    KB bloqueando claves SSH/GPG y archivos <code>.env</code>.
                  </span>
                </section>
              </>
            )}

            {activeTab === "memory" && (
              <>
                <div className="settings-section-head">
                  <h2>Memoria Persistente (SQLite)</h2>
                  <p>
                    Hechos permanentes sobre tu flujo y resumen deslizante del
                    historial (<code>~/.local/share/zenith-apex/zenith.db</code>).
                  </p>
                </div>

                <section className="settings-card">
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      className="gloss-input"
                      style={{ flex: 1 }}
                      value={newFact}
                      onChange={(event) => setNewFact(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void handleAddFact();
                        }
                      }}
                      placeholder="Ej: Usa CachyOS KDE Plasma 6 Wayland, pnpm y Rust..."
                    />
                    <button
                      type="button"
                      className="gloss-btn-ghost"
                      onClick={() => void handleAddFact()}
                      disabled={newFact.trim().length === 0}
                    >
                      <Plus size={14} />
                      <span>Añadir</span>
                    </button>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      maxHeight: 190,
                      overflowY: "auto",
                    }}
                  >
                    {facts.length === 0 ? (
                      <span className="settings-field__hint">
                        No hay hechos guardados todavía.
                      </span>
                    ) : (
                      facts.map((item) => (
                        <div key={item.id} className="memory-fact">
                          <span className="memory-fact__text">{item.fact}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => void handleDeleteFact(item.id)}
                            title="Eliminar hecho"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="settings-card">
                  <div className="settings-row">
                    <div className="settings-field">
                      <span className="settings-field__label">
                        Historial almacenado ({messageCount} mensajes)
                      </span>
                      <span className="settings-field__hint">
                        {rollingSummary
                          ? "Resumen deslizante activo para mensajes antiguos."
                          : "Los últimos 10 mensajes se envían íntegros a Gemini."}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="gloss-btn-ghost gloss-btn-danger"
                      onClick={() => void handleClearHistory()}
                      disabled={messageCount === 0}
                    >
                      <Trash2 size={13} />
                      <span>Limpiar chat</span>
                    </button>
                  </div>
                </section>
              </>
            )}
          </div>

          <footer className="settings-footer">
            <div>
              {statusMessage && (
                <span className="settings-status">{statusMessage}</span>
              )}
              {errorMessage && (
                <span className="settings-status settings-status--error">
                  {errorMessage}
                </span>
              )}
            </div>

            <div className="settings-footer__actions">
              <button
                type="submit"
                className="gloss-btn-primary"
                disabled={saving}
              >
                {statusMessage ? <Check size={14} /> : <Save size={14} />}
                <span>{saving ? "Guardando..." : "Guardar cambios"}</span>
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
