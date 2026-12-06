import {
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Globe,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { ScreenAttachment } from "../types/ipc";

interface PromptBarProps {
  expanded: boolean;
  isThinking: boolean;
  includeClipboard: boolean;
  clipboardPreview: string | null;
  clipboardBin: string;
  useWebSearch: boolean;
  screenAttachment: ScreenAttachment | null;
  isCapturingScreen: boolean;
  onToggleClipboard: () => void;
  onToggleWebSearch: () => void;
  onCaptureScreen: () => void;
  onClearScreenAttachment: () => void;
  onSubmit: (prompt: string) => Promise<void>;
  onCollapse: () => void;
}

export function PromptBar({
  expanded,
  isThinking,
  includeClipboard,
  clipboardPreview,
  clipboardBin,
  useWebSearch,
  screenAttachment,
  isCapturingScreen,
  onToggleClipboard,
  onToggleWebSearch,
  onCaptureScreen,
  onClearScreenAttachment,
  onSubmit,
  onCollapse,
}: PromptBarProps) {
  const [draft, setDraft] = useState("");
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (expanded) {
      const id = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [expanded]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isThinking) {
      return;
    }
    setDraft("");
    await onSubmit(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCollapse();
    }
  };

  const hasAttachments =
    Boolean(screenAttachment) || (includeClipboard && Boolean(clipboardPreview));

  return (
    <div className="prompt-dock">
      {hasAttachments && (
        <div className="attachment-strip">
          <div className="attachment-strip__bar">
            <button
              type="button"
              className="attachment-strip__toggle"
              onClick={() => setPreviewExpanded((prev) => !prev)}
            >
              {previewExpanded ? (
                <ChevronDown size={11} />
              ) : (
                <ChevronUp size={11} />
              )}
              <span>
                Contexto adjunto
                {screenAttachment ? " • Captura PNG" : ""}
                {includeClipboard && clipboardPreview ? ` • ${clipboardBin}` : ""}
              </span>
            </button>
          </div>

          {previewExpanded && (
            <div className="attachment-strip__body">
              {screenAttachment && (
                <div className="attachment-thumb">
                  <img
                    src={screenAttachment.previewDataUrl}
                    alt="Captura de región"
                    className="attachment-thumb__img"
                  />
                  <button
                    type="button"
                    className="attachment-thumb__remove"
                    onClick={onClearScreenAttachment}
                    title="Quitar captura"
                    aria-label="Quitar captura"
                  >
                    <X size={10} />
                  </button>
                </div>
              )}

              {includeClipboard && clipboardPreview && (
                <div className="attachment-clip-preview">
                  <code>{clipboardPreview.slice(0, 140)}</code>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <form className="prompt-bar" onSubmit={handleSubmit}>
        <button
          type="button"
          className={`dock-action-btn ${includeClipboard ? "dock-action-btn--active" : ""}`}
          onClick={onToggleClipboard}
          disabled={isThinking}
          aria-pressed={includeClipboard}
          title={
            includeClipboard
              ? `Portapapeles activo (${clipboardBin})`
              : `Adjuntar portapapeles (${clipboardBin})`
          }
          aria-label={`Portapapeles (${clipboardBin})`}
        >
          <Clipboard size={13} />
        </button>

        <button
          type="button"
          className={`dock-action-btn ${screenAttachment ? "dock-action-btn--active" : ""}`}
          onClick={onCaptureScreen}
          disabled={isThinking || isCapturingScreen}
          title="Capturar región de pantalla (Wayland)"
          aria-label="Capturar región de pantalla"
        >
          <Camera size={13} />
        </button>

        <button
          type="button"
          className={`dock-action-btn ${useWebSearch ? "dock-action-btn--web" : ""}`}
          onClick={onToggleWebSearch}
          disabled={isThinking}
          aria-pressed={useWebSearch}
          title={
            useWebSearch
              ? "Búsqueda web en tiempo real activa"
              : "Activar búsqueda web (Google Search)"
          }
          aria-label="Búsqueda web en tiempo real"
        >
          <Globe size={13} />
        </button>

        <input
          ref={inputRef}
          type="text"
          className="prompt-input"
          value={draft}
          disabled={isThinking}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            useWebSearch
              ? "Buscar en la web con Gemini…"
              : screenAttachment
                ? "Pregunta sobre esta captura…"
                : includeClipboard
                  ? `Pregunta con ${clipboardBin}…`
                  : "Pregunta a Zenith Apex…"
          }
          aria-label="Prompt input"
        />

        <button
          type="submit"
          className="send-btn"
          disabled={isThinking || draft.trim().length === 0}
          title="Enviar (Enter)"
          aria-label="Enviar prompt"
        >
          <ArrowUp size={15} />
        </button>
      </form>
    </div>
  );
}
