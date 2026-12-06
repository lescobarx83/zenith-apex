import {
  AlertOctagon,
  ChevronDown,
  ChevronRight,
  Play,
  ShieldAlert,
  Terminal,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import type {
  CommandOutput,
  ProposedCommand,
  ToolApprovalStatus,
} from "../types/ipc";

interface ToolApprovalCardProps {
  proposed: ProposedCommand;
  status: ToolApprovalStatus;
  output?: CommandOutput;
  onApprove: () => void;
  onReject: () => void;
}

export function ToolApprovalCard({
  proposed,
  status,
  output,
  onApprove,
  onReject,
}: ToolApprovalCardProps) {
  const [outputExpanded, setOutputExpanded] = useState(true);
  const isHighRisk = proposed.riskLevel === "high";

  return (
    <section
      className={`tool-card ${isHighRisk ? "tool-card--high" : ""}`}
      aria-label="Confirmación de comando"
    >
      <div className="tool-card__header">
        <div className="tool-card__badge">
          {isHighRisk ? <AlertOctagon size={13} /> : <ShieldAlert size={13} />}
          <span>
            {isHighRisk ? "Riesgo Alto — Confirmación" : "Ejecución Controlada"}
          </span>
        </div>

        <span className="tool-card__status">
          {status === "pending" && "Pendiente"}
          {status === "running" && "Ejecutando..."}
          {status === "executed" && `Exit ${output?.exitCode ?? 0}`}
          {status === "dismissed" && "Descartado"}
        </span>
      </div>

      <p className="tool-card__explanation">{proposed.explanation}</p>

      <pre className="tool-card__cmd">
        <code>$ {proposed.command}</code>
      </pre>

      {status === "pending" && (
        <div className="tool-card__actions">
          <button
            type="button"
            className={`tool-btn-run ${isHighRisk ? "tool-btn-run--high" : ""}`}
            onClick={onApprove}
          >
            <Play size={12} />
            <span>Ejecutar en Terminal</span>
          </button>
          <button
            type="button"
            className="tool-btn-discard"
            onClick={onReject}
          >
            <XCircle size={12} />
            <span>Descartar</span>
          </button>
        </div>
      )}

      {status === "executed" && output && (
        <div className="tool-output">
          <button
            type="button"
            className="tool-output__toggle"
            onClick={() => setOutputExpanded((prev) => !prev)}
          >
            {outputExpanded ? (
              <ChevronDown size={12} />
            ) : (
              <ChevronRight size={12} />
            )}
            <Terminal size={11} />
            <span>
              Salida del comando (código {output.exitCode})
            </span>
          </button>

          {outputExpanded && (
            <pre className="tool-output__pre">
              <code>
                {[output.stdout.trim(), output.stderr.trim()]
                  .filter(Boolean)
                  .join("\n--- stderr ---\n") || "(sin salida)"}
              </code>
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
