import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  askGemini,
  captureScreenRegion,
  clearConversationHistory,
  deleteMemoryFact,
  executeApprovedCommand,
  getConversationHistory,
  getMemoryFacts,
  getRuntimeStatus,
  normalizeIpcError,
  previewClipboard,
  saveMemoryFact,
} from "../services/ipc";
import type {
  AccentColor,
  AppError,
  ChatMessage,
  FontFamily,
  FontSize,
  InferenceState,
  IslandStyle,
  MascotStyle,
  MemoryFact,
  RuntimeStatus,
  ScreenAttachment,
  ThemeMode,
  UiMessage,
} from "../types/ipc";

const FALLBACK_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface SendPromptOptions {
  modelOverride?: string;
  includeClipboardOverride?: boolean;
  useWebSearchOverride?: boolean;
}

export interface UseApexAssistantResult {
  messages: UiMessage[];
  rollingSummary: string | null;
  memoryFacts: MemoryFact[];
  inferenceState: InferenceState;
  error: AppError | null;
  selectedModel: string;
  availableModels: string[];
  hasApiKey: boolean | null;
  clipboardBin: string;
  islandStyle: IslandStyle;
  themeMode: ThemeMode;
  accentColor: AccentColor;
  fontFamily: FontFamily;
  fontSize: FontSize;
  mascotStyle: MascotStyle;
  glassOpacity: number;
  showAura: boolean;
  collapseOnBlur: boolean;
  includeClipboard: boolean;
  clipboardPreview: string | null;
  useWebSearch: boolean;
  screenAttachment: ScreenAttachment | null;
  isCapturingScreen: boolean;
  setSelectedModel: (model: string) => void;
  toggleClipboard: () => Promise<void>;
  toggleWebSearch: () => void;
  captureScreen: () => Promise<void>;
  clearScreenAttachment: () => void;
  sendPrompt: (prompt: string, options?: SendPromptOptions) => Promise<void>;
  clearConversation: () => Promise<void>;
  dismissError: () => void;
  addMemoryFact: (fact: string) => Promise<void>;
  removeMemoryFact: (id: number) => Promise<void>;
  approveProposedCommand: (messageId: string, command: string) => Promise<void>;
  rejectProposedCommand: (messageId: string) => void;
}

export function useApexAssistant(): UseApexAssistantResult {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [rollingSummary, setRollingSummary] = useState<string | null>(null);
  const [memoryFacts, setMemoryFacts] = useState<MemoryFact[]>([]);
  const [inferenceState, setInferenceState] = useState<InferenceState>("idle");
  const [error, setError] = useState<AppError | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(FALLBACK_MODELS[0]);
  const [availableModels, setAvailableModels] =
    useState<string[]>(FALLBACK_MODELS);
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [clipboardBin, setClipboardBin] = useState<string>("wl-paste");
  const [islandStyle, setIslandStyle] = useState<IslandStyle>("island");
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [accentColor, setAccentColor] = useState<AccentColor>("violet");
  const [fontFamily, setFontFamily] = useState<FontFamily>("sans");
  const [fontSize, setFontSize] = useState<FontSize>("md");
  const [mascotStyle, setMascotStyle] = useState<MascotStyle>("bot");
  const [glassOpacity, setGlassOpacity] = useState<number>(90);
  const [showAura, setShowAura] = useState<boolean>(true);
  const [collapseOnBlur, setCollapseOnBlur] = useState<boolean>(true);
  const [includeClipboard, setIncludeClipboard] = useState<boolean>(false);
  const [clipboardPreview, setClipboardPreview] = useState<string | null>(null);
  const [useWebSearch, setUseWebSearch] = useState<boolean>(false);
  const [screenAttachment, setScreenAttachment] =
    useState<ScreenAttachment | null>(null);
  const [isCapturingScreen, setIsCapturingScreen] = useState<boolean>(false);

  const messagesRef = useRef<UiMessage[]>(messages);
  messagesRef.current = messages;

  const isSendingRef = useRef<boolean>(false);

  const applyRuntimeStatus = useCallback((status: RuntimeStatus) => {
    setHasApiKey(status.hasApiKey);
    setClipboardBin(status.clipboardBin);
    setIslandStyle(status.islandStyle);
    setThemeMode(status.themeMode);
    setAccentColor(status.accentColor);
    setFontFamily(status.fontFamily);
    setFontSize(status.fontSize);
    setMascotStyle(status.mascotStyle);
    setGlassOpacity(status.glassOpacity);
    setShowAura(status.showAura);
    setCollapseOnBlur(status.collapseOnBlur);
    setUseWebSearch(status.defaultWebSearch);
    if (status.availableModels.length > 0) {
      const models = status.availableModels.includes(status.defaultModel)
        ? status.availableModels
        : [status.defaultModel, ...status.availableModels];
      setAvailableModels(models);
    }
    setSelectedModel(status.defaultModel);
  }, []);

  useEffect(() => {
    let active = true;

    Promise.all([
      getRuntimeStatus(),
      getMemoryFacts(),
      getConversationHistory(),
    ])
      .then(([status, facts, history]) => {
        if (!active) return;
        applyRuntimeStatus(status);
        setMemoryFacts(facts);
        setRollingSummary(history.rollingSummary);
        setMessages(
          history.messages.map((item) => ({
            id: `db-${item.id}`,
            role: item.role,
            text: item.text,
            model: item.model ?? undefined,
            clipboardAttached: item.clipboardAttached,
            sources: item.sources,
            proposedCommand: item.proposedCommand ?? undefined,
            toolStatus: item.proposedCommand ? "pending" : undefined,
          })),
        );
      })
      .catch((err) => {
        if (!active) return;
        setError(normalizeIpcError(err));
        setInferenceState("error");
      });

    const unlistenPromise = listen<RuntimeStatus>(
      "zenith://settings-updated",
      (event) => {
        if (!active) return;
        applyRuntimeStatus(event.payload);
      },
    );

    return () => {
      active = false;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [applyRuntimeStatus]);

  const toggleClipboard = useCallback(async () => {
    const next = !includeClipboard;
    setIncludeClipboard(next);
    if (next) {
      try {
        const text = await previewClipboard();
        setClipboardPreview(text);
      } catch (err) {
        setClipboardPreview(null);
        setError(normalizeIpcError(err));
        setInferenceState("error");
      }
    } else {
      setClipboardPreview(null);
    }
  }, [includeClipboard]);

  const toggleWebSearch = useCallback(() => {
    setUseWebSearch((prev) => !prev);
  }, []);

  const captureScreen = useCallback(async () => {
    if (isCapturingScreen) return;
    setIsCapturingScreen(true);
    setError(null);
    try {
      const captured = await captureScreenRegion();
      setScreenAttachment(captured);
    } catch (err) {
      setError(normalizeIpcError(err));
      setInferenceState("error");
    } finally {
      setIsCapturingScreen(false);
    }
  }, [isCapturingScreen]);

  const clearScreenAttachment = useCallback(() => {
    setScreenAttachment(null);
  }, []);

  const dismissError = useCallback(() => {
    setError(null);
    setInferenceState("idle");
  }, []);

  const clearConversation = useCallback(async () => {
    try {
      await clearConversationHistory();
      setMessages([]);
      setRollingSummary(null);
      setError(null);
      setInferenceState("idle");
    } catch (err) {
      setError(normalizeIpcError(err));
      setInferenceState("error");
    }
  }, []);

  const addMemoryFact = useCallback(async (rawFact: string) => {
    const trimmed = rawFact.trim();
    if (!trimmed) return;
    try {
      const saved = await saveMemoryFact(trimmed);
      setMemoryFacts((prev) =>
        prev.some((item) => item.id === saved.id) ? prev : [...prev, saved],
      );
    } catch (err) {
      setError(normalizeIpcError(err));
      setInferenceState("error");
    }
  }, []);

  const removeMemoryFact = useCallback(async (id: number) => {
    try {
      await deleteMemoryFact(id);
      setMemoryFacts((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(normalizeIpcError(err));
      setInferenceState("error");
    }
  }, []);

  const sendPrompt = useCallback(
    async (rawPrompt: string, options?: SendPromptOptions) => {
      const prompt = rawPrompt.trim();
      if (!prompt || isSendingRef.current) {
        return;
      }

      const activeModel = options?.modelOverride ?? selectedModel;
      const shouldAttachClipboard =
        options?.includeClipboardOverride ?? includeClipboard;
      const shouldUseWebSearch = options?.useWebSearchOverride ?? useWebSearch;
      const currentScreen = screenAttachment;

      const history: ChatMessage[] = messagesRef.current.map((msg) => ({
        role: msg.role,
        text: msg.text,
      }));

      const userMessage: UiMessage = {
        id: createMessageId(),
        role: "user",
        text: prompt,
        clipboardAttached: shouldAttachClipboard,
        screenPreviewUrl: currentScreen?.previewDataUrl,
      };

      isSendingRef.current = true;
      setMessages((prev) => [...prev, userMessage]);
      setInferenceState("thinking");
      setError(null);
      setScreenAttachment(null);
      setClipboardPreview(null);

      try {
        const response = await askGemini({
          prompt,
          history,
          model: activeModel,
          includeClipboard: shouldAttachClipboard,
          useWebSearch: shouldUseWebSearch,
          screenAttachment: currentScreen,
        });

        const assistantMessage: UiMessage = {
          id: createMessageId(),
          role: "model",
          text: response.text,
          model: response.model,
          clipboardAttached: response.clipboardAttached,
          sources: response.sources,
          proposedCommand: response.proposedCommand ?? undefined,
          toolStatus: response.proposedCommand ? "pending" : undefined,
        };

        setMessages((prev) => [...prev, assistantMessage]);
        setInferenceState("idle");
      } catch (err) {
        const normalized = normalizeIpcError(err);
        setError(normalized);
        setInferenceState("error");
        if (normalized.code === "MISSING_API_KEY") {
          setHasApiKey(false);
        }
      } finally {
        isSendingRef.current = false;
      }
    },
    [includeClipboard, screenAttachment, selectedModel, useWebSearch],
  );

  const approveProposedCommand = useCallback(
    async (messageId: string, command: string) => {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId ? { ...msg, toolStatus: "running" } : msg,
        ),
      );

      try {
        const output = await executeApprovedCommand(command);
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId
              ? { ...msg, toolStatus: "executed", commandOutput: output }
              : msg,
          ),
        );

        const summaryPrompt = [
          `Ejecuté el comando aprobado: \`${output.command}\``,
          `Exit code: ${output.exitCode}`,
          output.stdout.trim()
            ? `STDOUT:\n\`\`\`\n${output.stdout.slice(0, 4000)}\n\`\`\``
            : "",
          output.stderr.trim()
            ? `STDERR:\n\`\`\`\n${output.stderr.slice(0, 2000)}\n\`\`\``
            : "",
          "Analiza brevemente el resultado e indica el siguiente paso si es necesario.",
        ]
          .filter(Boolean)
          .join("\n\n");

        await sendPrompt(summaryPrompt, {
          includeClipboardOverride: false,
          useWebSearchOverride: false,
        });
      } catch (err) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId ? { ...msg, toolStatus: "pending" } : msg,
          ),
        );
        setError(normalizeIpcError(err));
        setInferenceState("error");
      }
    },
    [sendPrompt],
  );

  const rejectProposedCommand = useCallback((messageId: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId ? { ...msg, toolStatus: "dismissed" } : msg,
      ),
    );
  }, []);

  return {
    messages,
    rollingSummary,
    memoryFacts,
    inferenceState,
    error,
    selectedModel,
    availableModels,
    hasApiKey,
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
    includeClipboard,
    clipboardPreview,
    useWebSearch,
    screenAttachment,
    isCapturingScreen,
    setSelectedModel,
    toggleClipboard,
    toggleWebSearch,
    captureScreen,
    clearScreenAttachment,
    sendPrompt,
    clearConversation,
    dismissError,
    addMemoryFact,
    removeMemoryFact,
    approveProposedCommand,
    rejectProposedCommand,
  };
}
