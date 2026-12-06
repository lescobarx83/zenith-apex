import { Brain, ChevronUp, Settings, Trash2 } from "lucide-react";
import type { InferenceState, MascotStyle } from "../types/ipc";
import { ApexBot } from "./ApexBot";

interface IslandHeaderProps {
  expanded: boolean;
  hovered: boolean;
  inferenceState: InferenceState;
  mascotStyle: MascotStyle;
  selectedModel: string;
  availableModels: string[];
  hasMessages: boolean;
  memoryOpen: boolean;
  memoryCount: number;
  onExpand: () => void;
  onCollapse: () => void;
  onClear: () => void;
  onSelectModel: (model: string) => void;
  onToggleMemory: () => void;
  onOpenSettings: () => void;
}

export function IslandHeader({
  expanded,
  hovered,
  inferenceState,
  mascotStyle,
  selectedModel,
  availableModels,
  hasMessages,
  memoryOpen,
  memoryCount,
  onExpand,
  onCollapse,
  onClear,
  onSelectModel,
  onToggleMemory,
  onOpenSettings,
}: IslandHeaderProps) {
  const isThinking = inferenceState === "thinking";
  const statusLabel =
    inferenceState === "thinking"
      ? "Thinking"
      : inferenceState === "error"
        ? "Error"
        : "Ready";

  if (!expanded) {
    return (
      <header
        className="island-header island-header--collapsed"
        onClick={onExpand}
        role="button"
        tabIndex={0}
        aria-label={`Expand Zenith Apex (${statusLabel})`}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onExpand();
          }
        }}
      >
        <div className="island-brand">
          <ApexBot
            inferenceState={inferenceState}
            mascotStyle={mascotStyle}
            hovered={hovered}
            size={21}
          />
          <span className="island-title island-title--pill">Apex</span>
        </div>

        <span
          className={`waveform waveform--${inferenceState}`}
          aria-hidden="true"
        >
          <span className="waveform__bar" />
          <span className="waveform__bar" />
          <span className="waveform__bar" />
        </span>
      </header>
    );
  }

  return (
    <header className="island-header" data-tauri-drag-region>
      <div className="island-brand" data-tauri-drag-region>
        <ApexBot
          inferenceState={inferenceState}
          mascotStyle={mascotStyle}
          size={22}
        />
        <span className="island-title">Zenith Apex</span>
      </div>

      <div
        className="island-controls"
        onClick={(event) => event.stopPropagation()}
      >
        <select
          className="model-select"
          value={selectedModel}
          disabled={isThinking}
          aria-label="Select Gemini Free Tier model"
          onChange={(event) => onSelectModel(event.target.value)}
        >
          {availableModels.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`icon-btn ${memoryOpen ? "icon-btn--active" : ""}`}
          onClick={onToggleMemory}
          title={`Memoria Persistente (${memoryCount})`}
          aria-label="Memoria Persistente"
          aria-pressed={memoryOpen}
        >
          <Brain size={13} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          title="Configuración"
          aria-label="Abrir configuración"
        >
          <Settings size={13} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onClear}
          disabled={!hasMessages || isThinking}
          title="Limpiar conversación"
          aria-label="Limpiar conversación"
        >
          <Trash2 size={13} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onCollapse}
          title="Colapsar (Esc)"
          aria-label="Colapsar Zenith Apex"
        >
          <ChevronUp size={15} />
        </button>
      </div>
    </header>
  );
}
