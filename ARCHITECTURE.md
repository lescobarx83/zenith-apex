# Zenith Apex — Architecture Contract

This document defines the formal architectural, IPC, security, SQLite memory, and agentic tool-calling contract between the **Rust Core (`src-tauri`)** and the **React 19 + TypeScript Frontend (`src`)**.

---

## 1. Notch State Machine

Zenith Apex operates as a dual-geometry floating surface anchored at the top center of the primary display (`Y = 0`), combined with an orthogonal inference state machine and a two-phase collapse morph:

```mermaid
stateDiagram-v2
    [*] --> Collapsed_Idle

    state "Island Mode: collapsed (168x54 host / 148x38 pill)" as Collapsed {
        Collapsed_Idle: idle (#34d399)
    }

    state "Island Mode: expanded (448x448 host / 420x420 card)" as Expanded {
        Expanded_Idle: idle (#34d399)
        Expanded_Thinking: thinking (#a78bfa pulse)
        Expanded_Error: error (#f87171)

        Expanded_Idle --> Expanded_Thinking: ask_gemini()
        Expanded_Thinking --> Expanded_Idle: Ok(AskGeminiResponse)
        Expanded_Thinking --> Expanded_Error: Err(AppError)
        Expanded_Error --> Expanded_Thinking: retry / switch model
        Expanded_Error --> Expanded_Idle: clear_conversation_history()
    }

    Collapsed_Idle --> Expanded_Idle: click pill -> set_island_mode(true)
    Expanded_Idle --> Collapsed_Idle: Esc / collapse -> 260ms morph -> set_island_mode(false)
    Expanded_Error --> Collapsed_Idle: Esc / collapse -> 260ms morph -> set_island_mode(false)
    Expanded_Thinking --> Collapsed_Idle: Esc / collapse -> 260ms morph -> set_island_mode(false)
```

---

## 2. Typed IPC Contract (Rust ↔ TypeScript)

All communication crosses Tauri v2's `invoke` bridge with `camelCase` JSON serialization matching `src/types/ipc.ts` 1:1.

### Commands

| Command | Rust Signature | TS Request Payload | TS Return Value |
| :--- | :--- | :--- | :--- |
| `get_runtime_status` | `fn get_runtime_status(state: State<'_, AppState>) -> RuntimeStatus` | *(none)* | `RuntimeStatus` |
| `set_island_mode` | `fn set_island_mode(window: Window, expanded: bool) -> Result<(), AppError>` | `{ expanded: boolean }` | `void` |
| `open_settings_window` | `fn open_settings_window(app: AppHandle) -> Result<(), AppError>` | *(none)* | `void` |
| `update_settings` | `fn update_settings(app, state, payload: UpdateSettingsRequest) -> Result<RuntimeStatus, AppError>` | `{ payload: UpdateSettingsRequest }` | `RuntimeStatus` |
| `quit_app` | `fn quit_app(app: AppHandle)` | *(none)* | `void` |
| `ask_gemini` | `async fn ask_gemini(state: State<'_, AppState>, request: AskGeminiRequest) -> Result<AskGeminiResponse, AppError>` | `{ request: AskGeminiRequest }` | `AskGeminiResponse` |
| `capture_screen_region` | `async fn capture_screen_region() -> Result<ScreenAttachment, AppError>` | *(none)* | `ScreenAttachment` |
| `preview_clipboard` | `async fn preview_clipboard(state: State<'_, AppState>) -> Result<Option<String>, AppError>` | *(none)* | `string \| null` |
| `get_memory_facts` | `async fn get_memory_facts(state: State<'_, AppState>) -> Result<Vec<MemoryFact>, AppError>` | *(none)* | `MemoryFact[]` |
| `save_memory_fact` | `async fn save_memory_fact(state: State<'_, AppState>, fact: String) -> Result<MemoryFact, AppError>` | `{ fact: string }` | `MemoryFact` |
| `delete_memory_fact` | `async fn delete_memory_fact(state: State<'_, AppState>, id: i64) -> Result<(), AppError>` | `{ id: number }` | `void` |
| `get_conversation_history` | `async fn get_conversation_history(state: State<'_, AppState>) -> Result<ConversationHistory, AppError>` | *(none)* | `ConversationHistory` |
| `clear_conversation_history` | `async fn clear_conversation_history(state: State<'_, AppState>) -> Result<(), AppError>` | *(none)* | `void` |
| `execute_approved_command` | `async fn execute_approved_command(command: String) -> Result<CommandOutput, AppError>` | `{ command: string }` | `CommandOutput` |

### Extended Data Contracts

```ts
interface ScreenAttachment {
  mimeType: string;
  base64Data: string;
  previewDataUrl: string;
}

interface GroundingSource {
  title: string;
  url: string;
}

interface ProposedCommand {
  command: string;
  explanation: string;
  riskLevel: "moderate" | "high";
}

interface CommandOutput {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
}

interface MemoryFact {
  id: number;
  fact: string;
  createdAt: string;
}

interface ConversationHistory {
  messages: StoredMessage[];
  rollingSummary: string | null;
}
```

### Structured Error Format (`AppError`)

Every fallible command rejects with `{ code, message, model? }`:

| `code` | Trigger Condition |
| :--- | :--- |
| `MISSING_API_KEY` | `GEMINI_API_KEY` is missing in `.env` and `settings.json`. |
| `RATE_LIMITED` | Gemini API returned `HTTP 429`. |
| `CLIPBOARD_UNAVAILABLE` | Configured clipboard binary (`wl-paste`) is unavailable. |
| `NETWORK_ERROR` | Transport/TLS/timeout error in `reqwest`. |
| `API_ERROR` | Non-2xx Gemini API response or malformed JSON payload. |
| `INVALID_INPUT` | Empty prompt, invalid model ID, or invalid tool input. |
| `WINDOW_ERROR` | Failure resizing or focusing a native Tauri window. |
| `VISION_ERROR` | Region screenshot capture failed (`spectacle` / `grim`+`slurp`). |
| `MEMORY_ERROR` | SQLite initialization or query error in `zenith.db`. |
| `TOOL_ERROR` | Local file/directory/diagnostic or approved command failure. |

---

## 3. SQLite Persistent Memory (`~/.local/share/zenith-apex/zenith.db`)

Managed via `rusqlite` (`bundled`) inside `MemoryStore` (`Mutex<Connection>`):

```sql
CREATE TABLE IF NOT EXISTS user_facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fact TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK(role IN ('user', 'model')),
  text TEXT NOT NULL,
  model TEXT,
  clipboard_attached INTEGER NOT NULL DEFAULT 0,
  sources_json TEXT,
  proposed_command_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS conversation_meta (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  rolling_summary TEXT NOT NULL DEFAULT '',
  summarized_up_to_id INTEGER NOT NULL DEFAULT 0
);
```

* **Long-term Memory Injection:** All rows from `user_facts` are injected into `systemInstruction` on every `ask_gemini` call.
* **Sliding Window + Compaction:** The last **10 messages** are sent verbatim to Gemini; older messages beyond the 10-message threshold are compacted deterministically into `conversation_meta.rolling_summary` and injected into `systemInstruction`.

---

## 4. Gemini Tools & Human-in-the-Loop Gate

1. **Google Search Grounding (`use_web_search = true`):**
   - Payload includes `"tools": [{ "google_search": {} }]`.
   - Extracts `groundingMetadata.groundingChunks[*].web` into `AskGeminiResponse.sources`.
2. **Local Agentic Function Calling (`use_web_search = false`):**
   - Payload declares `functionDeclarations` and executes up to **3 iterations** asynchronously in Rust:
     - **Auto-executed Read-Only Tools:**
       - `read_local_file(path)`: expands `~`, blocks sensitive files (`.ssh`, `.gnupg`, `.aws`, `.kube`, `.env`, `/etc/shadow`, `/etc/sudoers`, `settings.json`), caps reads at `32 KB`.
       - `list_directory(path)`: expands `~`, blocks sensitive directories, lists up to `100` entries.
       - `run_diagnostic_cmd(command)`: strict read-only allowlist (`uname -a`, `systemctl --failed`, `journalctl -n 30 --no-pager`, `pacman -Qs`, `ip -br a`, `df -h`, `free -h`, `git status`, `git diff`) invoked directly without a shell.
     - **Human-in-the-Loop Mutation Gate:**
       - `propose_shell_command(command, explanation)` **never executes** in the backend. It marks commands containing `sudo`, `rm`, `dd`, `mkfs`, `chmod -R`, `chown -R`, etc. as `"high"` risk and returns `ProposedCommand` to the UI.
       - Only an explicit click on **`[Ejecutar en Terminal]`** invokes `execute_approved_command(command)`.

---

## 5. Security & Tokio Discipline

- All I/O/network Tauri commands are `async fn` running on Tauri's managed Tokio runtime (zero nested `Runtime::new()`).
- `GEMINI_API_KEY` stays strictly inside Rust (`x-goog-api-key` header) and `~/.config/zenith-apex/settings.json` (`0o600` on Unix).
- Pure-Rust TLS via `reqwest` + `rustls-tls`.
