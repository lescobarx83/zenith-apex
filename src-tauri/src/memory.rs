use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::config::AppState;
use crate::error::AppError;
use crate::tools::ProposedCommand;

pub const CONTEXT_WINDOW_SIZE: usize = 10;
const MAX_SUMMARY_CHARS: usize = 2400;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChatRole {
    User,
    Model,
}

impl ChatRole {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Model => "model",
        }
    }

    fn from_db(value: &str) -> Self {
        match value {
            "model" => Self::Model,
            _ => Self::User,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: ChatRole,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroundingSource {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryFact {
    pub id: i64,
    pub fact: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredMessage {
    pub id: i64,
    pub role: ChatRole,
    pub text: String,
    pub model: Option<String>,
    pub clipboard_attached: bool,
    pub sources: Vec<GroundingSource>,
    pub proposed_command: Option<ProposedCommand>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationHistory {
    pub messages: Vec<StoredMessage>,
    pub rolling_summary: Option<String>,
}

pub struct MemoryStore {
    conn: Mutex<Connection>,
}

fn database_path() -> Result<PathBuf, AppError> {
    #[cfg(target_os = "windows")]
    let base_dir = env::var_os("LOCALAPPDATA")
        .or_else(|| env::var_os("APPDATA"))
        .map(PathBuf::from);

    #[cfg(not(target_os = "windows"))]
    let base_dir = env::var_os("XDG_DATA_HOME")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("HOME").map(|home| PathBuf::from(home).join(".local").join("share"))
        });

    let dir = base_dir
        .map(|base| base.join("zenith-apex"))
        .ok_or_else(|| AppError::MemoryError("Could not resolve local data directory.".into()))?;

    fs::create_dir_all(&dir).map_err(|err| {
        AppError::MemoryError(format!("Failed to create data directory: {err}"))
    })?;

    Ok(dir.join("zenith.db"))
}

fn map_sqlite_err(err: rusqlite::Error) -> AppError {
    AppError::MemoryError(err.to_string())
}

fn compact_snippet(text: &str, max_chars: usize) -> String {
    let normalized: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.chars().count() <= max_chars {
        return normalized;
    }
    let truncated: String = normalized.chars().take(max_chars).collect();
    format!("{truncated}…")
}

impl MemoryStore {
    pub fn open_default() -> Result<Self, AppError> {
        let path = database_path()?;
        let conn = Connection::open(path).map_err(map_sqlite_err)?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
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
            INSERT OR IGNORE INTO conversation_meta (id, rolling_summary, summarized_up_to_id)
            VALUES (1, '', 0);
            ",
        )
        .map_err(map_sqlite_err)?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn list_facts(&self) -> Result<Vec<MemoryFact>, AppError> {
        let conn = self.conn.lock().expect("memory lock poisoned");
        let mut stmt = conn
            .prepare("SELECT id, fact, created_at FROM user_facts ORDER BY id ASC")
            .map_err(map_sqlite_err)?;

        let rows = stmt
            .query_map([], |row| {
                Ok(MemoryFact {
                    id: row.get(0)?,
                    fact: row.get(1)?,
                    created_at: row.get(2)?,
                })
            })
            .map_err(map_sqlite_err)?;

        rows.collect::<Result<Vec<_>, _>>().map_err(map_sqlite_err)
    }

    pub fn save_fact(&self, raw_fact: &str) -> Result<MemoryFact, AppError> {
        let fact = raw_fact.trim();
        if fact.is_empty() {
            return Err(AppError::InvalidInput(
                "Memory fact cannot be empty.".to_string(),
            ));
        }

        let conn = self.conn.lock().expect("memory lock poisoned");
        conn.execute(
            "INSERT OR IGNORE INTO user_facts (fact) VALUES (?1)",
            params![fact],
        )
        .map_err(map_sqlite_err)?;

        conn.query_row(
            "SELECT id, fact, created_at FROM user_facts WHERE fact = ?1",
            params![fact],
            |row| {
                Ok(MemoryFact {
                    id: row.get(0)?,
                    fact: row.get(1)?,
                    created_at: row.get(2)?,
                })
            },
        )
        .map_err(map_sqlite_err)
    }

    pub fn delete_fact(&self, id: i64) -> Result<(), AppError> {
        let conn = self.conn.lock().expect("memory lock poisoned");
        conn.execute("DELETE FROM user_facts WHERE id = ?1", params![id])
            .map_err(map_sqlite_err)?;
        Ok(())
    }

    pub fn load_history(&self) -> Result<ConversationHistory, AppError> {
        let conn = self.conn.lock().expect("memory lock poisoned");
        let mut stmt = conn
            .prepare(
                "SELECT id, role, text, model, clipboard_attached, sources_json, proposed_command_json, created_at
                 FROM messages ORDER BY id ASC",
            )
            .map_err(map_sqlite_err)?;

        let rows = stmt
            .query_map([], |row| {
                let role_str: String = row.get(1)?;
                let clip_int: i64 = row.get(4)?;
                let sources_json: Option<String> = row.get(5)?;
                let proposed_json: Option<String> = row.get(6)?;

                let sources = sources_json
                    .as_deref()
                    .and_then(|raw| serde_json::from_str::<Vec<GroundingSource>>(raw).ok())
                    .unwrap_or_default();

                let proposed_command = proposed_json
                    .as_deref()
                    .and_then(|raw| serde_json::from_str::<ProposedCommand>(raw).ok());

                Ok(StoredMessage {
                    id: row.get(0)?,
                    role: ChatRole::from_db(&role_str),
                    text: row.get(2)?,
                    model: row.get(3)?,
                    clipboard_attached: clip_int != 0,
                    sources,
                    proposed_command,
                    created_at: row.get(7)?,
                })
            })
            .map_err(map_sqlite_err)?;

        let messages = rows.collect::<Result<Vec<_>, _>>().map_err(map_sqlite_err)?;

        let rolling_summary: Option<String> = conn
            .query_row(
                "SELECT rolling_summary FROM conversation_meta WHERE id = 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(map_sqlite_err)?
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());

        Ok(ConversationHistory {
            messages,
            rolling_summary,
        })
    }

    pub fn context_window(&self) -> Result<(Vec<ChatMessage>, Option<String>), AppError> {
        let conn = self.conn.lock().expect("memory lock poisoned");

        let mut stmt = conn
            .prepare(
                "SELECT role, text FROM (
                    SELECT id, role, text FROM messages ORDER BY id DESC LIMIT ?1
                 ) ORDER BY id ASC",
            )
            .map_err(map_sqlite_err)?;

        let rows = stmt
            .query_map(params![CONTEXT_WINDOW_SIZE as i64], |row| {
                let role_str: String = row.get(0)?;
                Ok(ChatMessage {
                    role: ChatRole::from_db(&role_str),
                    text: row.get(1)?,
                })
            })
            .map_err(map_sqlite_err)?;

        let messages = rows.collect::<Result<Vec<_>, _>>().map_err(map_sqlite_err)?;

        let rolling_summary: Option<String> = conn
            .query_row(
                "SELECT rolling_summary FROM conversation_meta WHERE id = 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(map_sqlite_err)?
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());

        Ok((messages, rolling_summary))
    }

    pub fn append_message(
        &self,
        role: ChatRole,
        text: &str,
        model: Option<&str>,
        clipboard_attached: bool,
        sources: &[GroundingSource],
        proposed_command: Option<&ProposedCommand>,
    ) -> Result<i64, AppError> {
        let mut conn = self.conn.lock().expect("memory lock poisoned");
        let tx = conn.transaction().map_err(map_sqlite_err)?;

        let sources_json = if sources.is_empty() {
            None
        } else {
            serde_json::to_string(sources).ok()
        };
        let proposed_json = proposed_command.and_then(|cmd| serde_json::to_string(cmd).ok());

        tx.execute(
            "INSERT INTO messages (role, text, model, clipboard_attached, sources_json, proposed_command_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                role.as_str(),
                text,
                model,
                i64::from(clipboard_attached),
                sources_json,
                proposed_json
            ],
        )
        .map_err(map_sqlite_err)?;

        let inserted_id = tx.last_insert_rowid();

        let total_count: i64 = tx
            .query_row("SELECT COUNT(*) FROM messages", [], |row| row.get(0))
            .map_err(map_sqlite_err)?;

        if total_count > CONTEXT_WINDOW_SIZE as i64 {
            let overflow_count = total_count - CONTEXT_WINDOW_SIZE as i64;
            let (mut summary, summarized_up_to_id): (String, i64) = tx
                .query_row(
                    "SELECT rolling_summary, summarized_up_to_id FROM conversation_meta WHERE id = 1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(map_sqlite_err)?;

            let mut newest_summarized_id = summarized_up_to_id;

            {
                let mut overflow_stmt = tx
                    .prepare(
                        "SELECT id, role, text FROM (
                            SELECT id, role, text FROM messages ORDER BY id ASC LIMIT ?1
                         ) WHERE id > ?2 ORDER BY id ASC",
                    )
                    .map_err(map_sqlite_err)?;

                let overflow_rows = overflow_stmt
                    .query_map(params![overflow_count, summarized_up_to_id], |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                        ))
                    })
                    .map_err(map_sqlite_err)?;

                for row in overflow_rows {
                    let (id, msg_role, msg_text) = row.map_err(map_sqlite_err)?;
                    let bullet = format!("- [{msg_role}] {}", compact_snippet(&msg_text, 180));
                    if !summary.is_empty() {
                        summary.push('\n');
                    }
                    summary.push_str(&bullet);
                    newest_summarized_id = id;
                }
            }

            if summary.chars().count() > MAX_SUMMARY_CHARS {
                let tail: String = summary
                    .chars()
                    .rev()
                    .take(MAX_SUMMARY_CHARS)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                summary = format!("…{tail}");
            }

            if newest_summarized_id > summarized_up_to_id {
                tx.execute(
                    "UPDATE conversation_meta
                     SET rolling_summary = ?1, summarized_up_to_id = ?2
                     WHERE id = 1",
                    params![summary, newest_summarized_id],
                )
                .map_err(map_sqlite_err)?;
            }
        }

        tx.commit().map_err(map_sqlite_err)?;
        Ok(inserted_id)
    }

    pub fn clear_history(&self) -> Result<(), AppError> {
        let mut conn = self.conn.lock().expect("memory lock poisoned");
        let tx = conn.transaction().map_err(map_sqlite_err)?;
        tx.execute("DELETE FROM messages", [])
            .map_err(map_sqlite_err)?;
        tx.execute(
            "UPDATE conversation_meta SET rolling_summary = '', summarized_up_to_id = 0 WHERE id = 1",
            [],
        )
        .map_err(map_sqlite_err)?;
        tx.commit().map_err(map_sqlite_err)?;
        Ok(())
    }
}

#[tauri::command]
pub async fn get_memory_facts(state: State<'_, AppState>) -> Result<Vec<MemoryFact>, AppError> {
    state.memory.list_facts()
}

#[tauri::command]
pub async fn save_memory_fact(
    state: State<'_, AppState>,
    fact: String,
) -> Result<MemoryFact, AppError> {
    state.memory.save_fact(&fact)
}

#[tauri::command]
pub async fn delete_memory_fact(state: State<'_, AppState>, id: i64) -> Result<(), AppError> {
    state.memory.delete_fact(id)
}

#[tauri::command]
pub async fn get_conversation_history(
    state: State<'_, AppState>,
) -> Result<ConversationHistory, AppError> {
    state.memory.load_history()
}

#[tauri::command]
pub async fn clear_conversation_history(state: State<'_, AppState>) -> Result<(), AppError> {
    state.memory.clear_history()
}
