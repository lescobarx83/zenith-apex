import { invoke } from "@tauri-apps/api/core";
import {
  isAppError,
  type AppError,
  type AskGeminiRequest,
  type AskGeminiResponse,
  type CommandOutput,
  type ConversationHistory,
  type DroppedFileAttachment,
  type MemoryFact,
  type RuntimeStatus,
  type ScreenAttachment,
  type UpdateSettingsRequest,
} from "../types/ipc";

export function normalizeIpcError(err: unknown): AppError {
  if (isAppError(err)) {
    return err;
  }

  if (typeof err === "string") {
    try {
      const parsed: unknown = JSON.parse(err);
      if (isAppError(parsed)) {
        return parsed;
      }
    } catch {
      return {
        code: "UNKNOWN_ERROR",
        message: err,
      };
    }
    return {
      code: "UNKNOWN_ERROR",
      message: err,
    };
  }

  if (err instanceof Error) {
    return {
      code: "UNKNOWN_ERROR",
      message: err.message,
    };
  }

  return {
    code: "UNKNOWN_ERROR",
    message: "An unexpected IPC error occurred.",
  };
}

export async function getRuntimeStatus(): Promise<RuntimeStatus> {
  try {
    return await invoke<RuntimeStatus>("get_runtime_status");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function setIslandMode(expanded: boolean): Promise<void> {
  try {
    await invoke<void>("set_island_mode", { expanded });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function askGemini(
  request: AskGeminiRequest,
): Promise<AskGeminiResponse> {
  try {
    return await invoke<AskGeminiResponse>("ask_gemini", { request });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function captureScreenRegion(): Promise<ScreenAttachment> {
  try {
    return await invoke<ScreenAttachment>("capture_screen_region");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function readDroppedFile(
  path: string,
): Promise<DroppedFileAttachment> {
  try {
    return await invoke<DroppedFileAttachment>("read_dropped_file", { path });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function previewClipboard(): Promise<string | null> {
  try {
    return await invoke<string | null>("preview_clipboard");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function getMemoryFacts(): Promise<MemoryFact[]> {
  try {
    return await invoke<MemoryFact[]>("get_memory_facts");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function saveMemoryFact(fact: string): Promise<MemoryFact> {
  try {
    return await invoke<MemoryFact>("save_memory_fact", { fact });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function deleteMemoryFact(id: number): Promise<void> {
  try {
    await invoke<void>("delete_memory_fact", { id });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function getConversationHistory(): Promise<ConversationHistory> {
  try {
    return await invoke<ConversationHistory>("get_conversation_history");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function clearConversationHistory(): Promise<void> {
  try {
    await invoke<void>("clear_conversation_history");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function executeApprovedCommand(
  command: string,
): Promise<CommandOutput> {
  try {
    return await invoke<CommandOutput>("execute_approved_command", { command });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function openSettingsWindow(): Promise<void> {
  try {
    await invoke<void>("open_settings_window");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function minimizeSettingsWindow(): Promise<void> {
  try {
    await invoke<void>("minimize_settings_window");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function closeSettingsWindow(): Promise<void> {
  try {
    await invoke<void>("close_settings_window");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function updateSettings(
  payload: UpdateSettingsRequest,
): Promise<RuntimeStatus> {
  try {
    return await invoke<RuntimeStatus>("update_settings", { payload });
  } catch (err) {
    throw normalizeIpcError(err);
  }
}

export async function quitApp(): Promise<void> {
  try {
    await invoke<void>("quit_app");
  } catch (err) {
    throw normalizeIpcError(err);
  }
}
