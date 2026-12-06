import { Brain, Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { MemoryFact } from "../types/ipc";

interface MemoryDrawerProps {
  facts: MemoryFact[];
  rollingSummary: string | null;
  onAddFact: (fact: string) => Promise<void>;
  onDeleteFact: (id: number) => Promise<void>;
  onClose: () => void;
}

export function MemoryDrawer({
  facts,
  rollingSummary,
  onAddFact,
  onDeleteFact,
  onClose,
}: MemoryDrawerProps) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await onAddFact(trimmed);
      setDraft("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="memory-drawer" aria-label="Memoria persistente">
      <div className="memory-drawer__header">
        <div className="memory-drawer__title">
          <Brain size={14} />
          <span>Memoria Persistente ({facts.length})</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          title="Volver al chat"
          aria-label="Cerrar memoria"
        >
          <X size={14} />
        </button>
      </div>

      <p className="memory-drawer__hint">
        Hechos inyectados en cada consulta a Gemini (`~/.local/share/zenith-apex/zenith.db`).
      </p>

      <form className="memory-drawer__form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="gloss-input memory-drawer__input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Ej: Usa CachyOS KDE Wayland, pnpm, Rust..."
          aria-label="Nuevo hecho de memoria"
        />
        <button
          type="submit"
          className="gloss-btn-primary memory-drawer__add"
          disabled={saving || draft.trim().length === 0}
          aria-label="Guardar hecho"
        >
          <Plus size={14} />
        </button>
      </form>

      <div className="memory-drawer__list">
        {facts.length === 0 ? (
          <p className="memory-drawer__empty">
            No hay hechos guardados todavía.
          </p>
        ) : (
          facts.map((item) => (
            <div key={item.id} className="memory-fact">
              <span className="memory-fact__text">{item.fact}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => void onDeleteFact(item.id)}
                title="Eliminar hecho"
                aria-label={`Eliminar hecho: ${item.fact}`}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))
        )}

        {rollingSummary && (
          <div className="memory-summary">
            <span className="memory-summary__label">
              Resumen deslizante del hilo
            </span>
            <p className="memory-summary__text">{rollingSummary}</p>
          </div>
        )}
      </div>
    </section>
  );
}
