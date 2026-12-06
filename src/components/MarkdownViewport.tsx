import {
  AlertTriangle,
  Bug,
  Check,
  Clipboard,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Terminal,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type {
  AppError,
  InferenceState,
  MascotStyle,
  UiMessage,
} from "../types/ipc";
import { ApexBot } from "./ApexBot";
import { ToolApprovalCard } from "./ToolApprovalCard";

interface MarkdownViewportProps {
  messages: UiMessage[];
  inferenceState: InferenceState;
  mascotStyle: MascotStyle;
  error: AppError | null;
  hasApiKey: boolean | null;
  clipboardBin: string;
  onDismissError: () => void;
  onSwitchToFastModel: () => void;
  onQuickPrompt: (
    prompt: string,
    useClipboard?: boolean,
    useWebSearch?: boolean,
  ) => void;
  onApproveCommand: (messageId: string, command: string) => void;
  onRejectCommand: (messageId: string) => void;
}

const QUICK_ACTIONS = [
  {
    id: "clipboard",
    label: "Analyze clipboard",
    icon: Clipboard,
    prompt:
      "Analyze what is currently in my clipboard and explain key details or fixes.",
    useClipboard: true,
    useWebSearch: false,
  },
  {
    id: "linux",
    label: "System check",
    icon: Terminal,
    prompt:
      "Inspect failed systemd services and recent system logs using read-only diagnostics.",
    useClipboard: false,
    useWebSearch: false,
  },
  {
    id: "fix-error",
    label: "Fix an error",
    icon: Bug,
    prompt: "Diagnose and fix the error or stack trace in my clipboard.",
    useClipboard: true,
    useWebSearch: false,
  },
  {
    id: "web-news",
    label: "Web search",
    icon: Globe,
    prompt: "Summarize the latest Arch Linux / KDE Plasma 6 updates.",
    useClipboard: false,
    useWebSearch: true,
  },
  {
    id: "summarize",
    label: "Summarize text",
    icon: FileText,
    prompt:
      "Summarize the content in my clipboard into 3 concise bullet points.",
    useClipboard: true,
    useWebSearch: false,
  },
] as const;

function CodeBlock({
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<"code">) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const rawText = String(children).replace(/\n$/, "");
  const isBlock = Boolean(className) || rawText.includes("\n");

  if (!isBlock) {
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="code-block">
      <button
        type="button"
        className={`code-block__copy ${copied ? "code-block__copy--copied" : ""}`}
        onClick={handleCopy}
        aria-label={copied ? "Copied code" : "Copy code"}
      >
        {copied ? <Check size={11} /> : <Copy size={11} />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <pre className="code-block__pre">
        <code className={`code-block__code ${className ?? ""}`} {...rest}>
          {rawText}
        </code>
      </pre>
    </div>
  );
}

const markdownComponents: Components = {
  code: CodeBlock,
  pre: ({ children }) => <>{children}</>,
};

export function MarkdownViewport({
  messages,
  inferenceState,
  mascotStyle,
  error,
  hasApiKey,
  clipboardBin,
  onDismissError,
  onSwitchToFastModel,
  onQuickPrompt,
  onApproveCommand,
  onRejectCommand,
}: MarkdownViewportProps) {
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, inferenceState, error]);

  return (
    <main className="markdown-viewport" aria-live="polite">
      {hasApiKey === false && (
        <section className="setup-banner" role="alert">
          <div className="setup-banner__header">
            <KeyRound size={13} />
            <span>GEMINI_API_KEY no configurada</span>
          </div>
          <p>
            Añade tu clave en <strong>Configuración</strong> (icono de engranaje)
            o en <code>.env</code> para comenzar.
          </p>
        </section>
      )}

      {messages.length === 0 && inferenceState === "idle" && !error && (
        <div className="assistant-welcome">
          <ApexBot
            inferenceState={inferenceState}
            mascotStyle={mascotStyle}
            size={40}
          />
          <p className="assistant-welcome__title">¿En qué puedo ayudarte?</p>
          <p className="assistant-welcome__subtitle">
            Agente contextual con búsqueda web, captura Wayland, memoria SQLite y{" "}
            <code>{clipboardBin}</code>.
          </p>

          <div className="quick-actions">
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  className="quick-chip"
                  onClick={() =>
                    onQuickPrompt(
                      action.prompt,
                      action.useClipboard,
                      action.useWebSearch,
                    )
                  }
                >
                  <Icon size={12} />
                  <span>{action.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {messages.map((message) => (
        <article
          key={message.id}
          className={`message-row message-row--${message.role}`}
        >
          {message.role === "user" ? (
            <>
              {message.screenPreviewUrl && (
                <img
                  src={message.screenPreviewUrl}
                  alt="Captura adjunta"
                  className="message-screen-thumb"
                />
              )}
              <div className="user-bubble">{message.text}</div>
              {message.clipboardAttached && (
                <div className="message-meta">
                  <span className="clip-tag">
                    <Clipboard size={9} />
                    clipboard attached
                  </span>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="markdown-body">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={markdownComponents}
                >
                  {message.text}
                </ReactMarkdown>
              </div>

              {message.proposedCommand && (
                <ToolApprovalCard
                  proposed={message.proposedCommand}
                  status={message.toolStatus ?? "pending"}
                  output={message.commandOutput}
                  onApprove={() =>
                    onApproveCommand(
                      message.id,
                      message.proposedCommand!.command,
                    )
                  }
                  onReject={() => onRejectCommand(message.id)}
                />
              )}

              {message.sources && message.sources.length > 0 && (
                <div className="source-chips" aria-label="Fuentes verificadas">
                  {message.sources.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="source-chip"
                      title={src.url}
                    >
                      <Globe size={10} />
                      <span>{src.title}</span>
                      <ExternalLink size={9} />
                    </a>
                  ))}
                </div>
              )}

              {message.model && (
                <div className="message-meta">
                  <span>{message.model}</span>
                </div>
              )}
            </>
          )}
        </article>
      ))}

      {inferenceState === "thinking" && (
        <div className="thinking-indicator">
          <span
            className="status-dot status-dot--thinking"
            aria-hidden="true"
          />
          <span>Thinking…</span>
        </div>
      )}

      {error && (
        <section className="error-card" role="alert">
          <div className="error-card__header">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={13} />
              <span>{error.code}</span>
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={onDismissError}
              aria-label="Dismiss error"
            >
              <X size={12} />
            </button>
          </div>
          <p className="error-card__message">{error.message}</p>
          {error.code === "RATE_LIMITED" && (
            <button
              type="button"
              className="error-card__action"
              onClick={onSwitchToFastModel}
            >
              Switch to gemini-3.8-flash
            </button>
          )}
        </section>
      )}

      <div ref={bottomAnchorRef} />
    </main>
  );
}
