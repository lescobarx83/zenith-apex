export type ChatRole = "user" | "model";

export interface ChatMessage {
  role: ChatRole;
  text: string;
}

export interface ScreenAttachment {
  mimeType: string;
  base64Data: string;
  previewDataUrl: string;
}

export interface AttachedTextFile {
  fileName: string;
  path: string;
  content: string;
  truncated: boolean;
}

export type DroppedFileAttachment =
  | {
      kind: "image";
      fileName: string;
      mimeType: string;
      base64Data: string;
      previewDataUrl: string;
    }
  | {
      kind: "text";
      fileName: string;
      path: string;
      content: string;
      truncated: boolean;
    };

export interface GroundingSource {
  title: string;
  url: string;
}

export interface ProposedCommand {
  command: string;
  explanation: string;
  riskLevel: "moderate" | "high" | string;
}

export interface CommandOutput {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type ToolApprovalStatus =
  | "pending"
  | "running"
  | "executed"
  | "dismissed";

export interface UiMessage extends ChatMessage {
  id: string;
  model?: string;
  clipboardAttached?: boolean;
  screenPreviewUrl?: string;
  sources?: GroundingSource[];
  proposedCommand?: ProposedCommand;
  toolStatus?: ToolApprovalStatus;
  commandOutput?: CommandOutput;
}

export interface StoredMessage {
  id: number;
  role: ChatRole;
  text: string;
  model: string | null;
  clipboardAttached: boolean;
  sources: GroundingSource[];
  proposedCommand: ProposedCommand | null;
  createdAt: string;
}

export interface ConversationHistory {
  messages: StoredMessage[];
  rollingSummary: string | null;
}

export interface MemoryFact {
  id: number;
  fact: string;
  createdAt: string;
}

export interface AskGeminiRequest {
  prompt: string;
  history: ChatMessage[];
  model?: string | null;
  includeClipboard: boolean;
  useWebSearch: boolean;
  screenAttachment?: ScreenAttachment | null;
  attachedFiles?: AttachedTextFile[];
}

export interface AskGeminiResponse {
  text: string;
  model: string;
  clipboardAttached: boolean;
  sources: GroundingSource[];
  proposedCommand: ProposedCommand | null;
}

export type IslandStyle = "island" | "notch";

export type ThemeMode = "system" | "dark" | "light";

export type AccentColor =
  | "violet"
  | "cyan"
  | "emerald"
  | "rose"
  | "amber"
  | "mono";

export type FontFamily = "sans" | "mono" | "rounded" | "system";

export type FontSize = "sm" | "md" | "lg";

export type MascotStyle = "bot" | "cat" | "ghost" | "orb";

export interface RuntimeStatus {
  hasApiKey: boolean;
  defaultModel: string;
  clipboardBin: string;
  timeoutSecs: number;
  runInBackground: boolean;
  islandStyle: IslandStyle;
  themeMode: ThemeMode;
  accentColor: AccentColor;
  fontFamily: FontFamily;
  fontSize: FontSize;
  mascotStyle: MascotStyle;
  glassOpacity: number;
  showAura: boolean;
  collapseOnBlur: boolean;
  defaultWebSearch: boolean;
  customSystemPrompt: string;
  availableModels: string[];
}

export interface UpdateSettingsRequest {
  runInBackground: boolean;
  defaultModel: string;
  timeoutSecs: number;
  clipboardBin: string;
  islandStyle?: IslandStyle;
  themeMode?: ThemeMode;
  accentColor?: AccentColor;
  fontFamily?: FontFamily;
  fontSize?: FontSize;
  mascotStyle?: MascotStyle;
  glassOpacity?: number;
  showAura?: boolean;
  collapseOnBlur?: boolean;
  defaultWebSearch?: boolean;
  customSystemPrompt?: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
}

export type AppErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "CLIPBOARD_UNAVAILABLE"
  | "NETWORK_ERROR"
  | "API_ERROR"
  | "INVALID_INPUT"
  | "WINDOW_ERROR"
  | "VISION_ERROR"
  | "MEMORY_ERROR"
  | "TOOL_ERROR"
  | "UNKNOWN_ERROR";

export interface AppError {
  code: AppErrorCode;
  message: string;
  model?: string;
}

export type InferenceState = "idle" | "thinking" | "error";

export type TelemetryState =
  | "idle"
  | "clipboard_ready"
  | "context_attached"
  | "thinking"
  | "error";

export type IslandMode = "collapsed" | "expanded";

export function isAppError(value: unknown): value is AppError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    typeof candidate.message === "string"
  );
}
