use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};
use tokio::sync::{oneshot, watch, Mutex};

use crate::ai::{self, ChatError, ProviderConfig};
use crate::database::DatabaseManager;
use crate::tools::{ToolDefinition, ToolRegistry};
use crate::vectors::VectorStoreState;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentMessage {
    pub role: String, // "user" | "assistant" | "system" | "tool"
    pub content: Option<String>,
    pub tool_calls: Option<Vec<ToolCall>>,
    pub tool_call_id: Option<String>, // For role="tool"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_content: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<ai::UsageInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub function: ToolCallFunction,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCallFunction {
    pub name: String,
    pub arguments: String, // JSON string
}

#[derive(Debug, Clone)]
pub struct ToolResultPayload {
    pub content: String,
    pub is_error: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentCheckpoint {
    pub conversation_id: String,
    pub run_id: String,
    pub messages: Vec<AgentMessage>,
    pub updated_at_ms: u64,
}

pub struct AgentState {
    pub messages: Vec<AgentMessage>,
    pub tools: Arc<ToolRegistry>,
    pub tool_definitions: Vec<ToolDefinition>,
    pub frontend_tools: bool,
    pub config: ProviderConfig,
    pub is_running: bool,
    pub run_id: String,
    pub pending_tool_results: HashMap<String, oneshot::Sender<ToolResultPayload>>,
    pub cancel_tx: watch::Sender<bool>,
}

impl AgentState {
    pub fn new(
        config: ProviderConfig,
        db_manager: Arc<Mutex<Option<DatabaseManager>>>,
        vector_store: Arc<VectorStoreState>,
        app_handle: tauri::AppHandle,
    ) -> Self {
        AgentState {
            messages: Vec::new(),
            tools: Arc::new(ToolRegistry::new(
                app_handle,
                db_manager,
                vector_store,
                config.clone(),
            )),
            tool_definitions: Vec::new(),
            frontend_tools: false,
            config,
            is_running: false,
            run_id: String::new(),
            pending_tool_results: HashMap::new(),
            cancel_tx: watch::channel(false).0,
        }
    }

    pub fn add_message(&mut self, msg: AgentMessage) {
        self.messages.push(msg);
    }
}

// Global Agent Wrapper
pub struct GlobalAgent(pub Arc<Mutex<Option<AgentState>>>);

const DEFAULT_AGENT_PROMPT: &str = "You are a helpful AI assistant integrated into DataTeX, a LaTeX editor and database.
You have access to native tools for working with the user's database, files, metadata, bibliography, package plans, editor and application commands.
CRITICAL RULES:
1. Use tools to discover and inspect files instead of guessing their content.
2. Every write, deletion, metadata change, import, compile, git mutation or other state-changing tool is shown to the user for approval. Wait for the tool result.
3. Never claim that a file, database row, command or git action was changed unless the tool result explicitly confirms success.
4. When a tool returns rejected/cancelled/error, report that honestly and do not retry destructively without the user's request.
5. Keep responses concise and reply in the user's language.";

pub const MAX_CHAT_RETRIES: u32 = 5;
const RETRY_BASE_DELAY_MS: u64 = 1_000;
const RETRY_MAX_DELAY_MS: u64 = 16_000;
const RETRY_MAX_RETRY_AFTER_MS: u64 = 60_000;

pub const INTERRUPTED_TOOL_RESULT: &str = "Error: Tool call was interrupted before a result was returned. The outcome is unknown; do not assume it succeeded.";

fn cancelled_payload() -> ToolResultPayload {
    ToolResultPayload {
        content: "Error: Cancelled by user".to_string(),
        is_error: true,
    }
}

fn system_message(content: String) -> AgentMessage {
    AgentMessage {
        role: "system".to_string(),
        content: Some(content),
        tool_calls: None,
        tool_call_id: None,
        raw_content: None,
        reasoning: None,
        usage: None,
    }
}

/// Exponential backoff (1s, 2s, 4s, 8s, 16s) with deterministic jitter.
/// A provider Retry-After value takes precedence, capped at 60s.
pub fn retry_delay_ms(retry_index: u32, seed: u64, retry_after_ms: Option<u64>) -> u64 {
    if let Some(ms) = retry_after_ms {
        return ms.min(RETRY_MAX_RETRY_AFTER_MS);
    }
    let multiplier = 1u64.checked_shl(retry_index.min(20)).unwrap_or(u64::MAX);
    let base = RETRY_BASE_DELAY_MS
        .saturating_mul(multiplier)
        .min(RETRY_MAX_DELAY_MS);
    let jitter_span = (base / 5).max(1);
    let mixed = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add((retry_index as u64 + 1).wrapping_mul(1442695040888963407));
    let offset = mixed % (jitter_span * 2 + 1);
    base.saturating_sub(jitter_span)
        .saturating_add(offset)
        .clamp(1, RETRY_MAX_DELAY_MS)
}

fn retry_seed() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos() as u64)
        .unwrap_or(0)
}

enum RetryOutcome {
    Response(AgentMessage),
    Cancelled(&'static str),
    Failed(ChatError),
}

async fn call_with_retries<F, Fut, D, R>(
    mut attempt: F,
    cancel_rx: &mut watch::Receiver<bool>,
    delay_for: D,
    max_retries: u32,
    mut on_retry: R,
) -> RetryOutcome
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<AgentMessage, ChatError>>,
    D: Fn(u32, Option<u64>) -> u64,
    R: FnMut(u32, u64, &ChatError),
{
    let mut retries = 0u32;
    loop {
        if *cancel_rx.borrow() {
            return RetryOutcome::Cancelled("Stopped");
        }
        let result = tokio::select! {
            biased;
            changed = cancel_rx.changed() => {
                if changed.is_err() {
                    return RetryOutcome::Cancelled("Superseded");
                }
                let reason = if *cancel_rx.borrow() { "Stopped" } else { "Superseded" };
                return RetryOutcome::Cancelled(reason);
            }
            result = attempt() => result,
        };
        match result {
            Ok(message) => return RetryOutcome::Response(message),
            Err(error) => {
                if !error.retryable || retries >= max_retries {
                    return RetryOutcome::Failed(error);
                }
                retries += 1;
                let delay = delay_for(retries - 1, error.retry_after_ms);
                on_retry(retries, delay, &error);
                let sleep = tokio::time::sleep(Duration::from_millis(delay));
                tokio::pin!(sleep);
                tokio::select! {
                    biased;
                    changed = cancel_rx.changed() => {
                        if changed.is_err() {
                            return RetryOutcome::Cancelled("Superseded");
                        }
                        let reason = if *cancel_rx.borrow() { "Stopped" } else { "Superseded" };
                        return RetryOutcome::Cancelled(reason);
                    }
                    _ = &mut sleep => {}
                }
            }
        }
    }
}

fn sanitize_conversation_id(id: &str) -> String {
    let safe: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if safe.is_empty() {
        "conversation".to_string()
    } else {
        safe
    }
}

fn checkpoint_dir(app_handle: &tauri::AppHandle) -> Option<PathBuf> {
    app_handle
        .path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("agent-checkpoints"))
}

fn checkpoint_path_in(dir: &Path, conversation_id: &str) -> PathBuf {
    dir.join(format!("{}.json", sanitize_conversation_id(conversation_id)))
}

fn save_checkpoint_in(
    dir: &Path,
    conversation_id: &str,
    run_id: &str,
    messages: &[AgentMessage],
) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let checkpoint = AgentCheckpoint {
        conversation_id: conversation_id.to_string(),
        run_id: run_id.to_string(),
        messages: messages.to_vec(),
        updated_at_ms: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0),
    };
    let json = serde_json::to_string_pretty(&checkpoint).map_err(|e| e.to_string())?;
    let path = checkpoint_path_in(dir, conversation_id);
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn load_checkpoint_in(dir: &Path, conversation_id: &str) -> Option<AgentCheckpoint> {
    let raw = std::fs::read_to_string(checkpoint_path_in(dir, conversation_id)).ok()?;
    serde_json::from_str(&raw).ok()
}

fn clear_checkpoint_in(dir: &Path, conversation_id: &str) {
    let _ = std::fs::remove_file(checkpoint_path_in(dir, conversation_id));
}

fn save_checkpoint(
    app_handle: &tauri::AppHandle,
    conversation_id: Option<&str>,
    run_id: &str,
    messages: &[AgentMessage],
) {
    let Some(conversation_id) = conversation_id else {
        return;
    };
    let Some(dir) = checkpoint_dir(app_handle) else {
        return;
    };
    if let Err(error) = save_checkpoint_in(&dir, conversation_id, run_id, messages) {
        println!(
            "[AGENT] Could not save checkpoint for {}: {}",
            conversation_id, error
        );
    }
}

fn load_checkpoint(app_handle: &tauri::AppHandle, conversation_id: &str) -> Option<AgentCheckpoint> {
    let dir = checkpoint_dir(app_handle)?;
    load_checkpoint_in(&dir, conversation_id)
}

fn clear_checkpoint(app_handle: &tauri::AppHandle, conversation_id: Option<&str>) {
    let Some(conversation_id) = conversation_id else {
        return;
    };
    let Some(dir) = checkpoint_dir(app_handle) else {
        return;
    };
    clear_checkpoint_in(&dir, conversation_id);
}

/// Add "interrupted/unknown" tool results for assistant tool calls that never
/// received a result, so a resumed run does not execute them blindly again.
pub fn repair_dangling_tool_calls(messages: &mut Vec<AgentMessage>) {
    let mut i = 0;
    while i < messages.len() {
        if messages[i].role == "assistant" {
            if let Some(calls) = messages[i].tool_calls.clone() {
                if !calls.is_empty() {
                    let mut missing: Vec<String> =
                        calls.iter().map(|call| call.id.clone()).collect();
                    let mut j = i + 1;
                    while j < messages.len() && messages[j].role == "tool" {
                        if let Some(id) = messages[j].tool_call_id.clone() {
                            missing.retain(|item| item != &id);
                        }
                        j += 1;
                    }
                    let inserts: Vec<AgentMessage> = missing
                        .into_iter()
                        .map(|call_id| AgentMessage {
                            role: "tool".to_string(),
                            content: Some(INTERRUPTED_TOOL_RESULT.to_string()),
                            tool_calls: None,
                            tool_call_id: Some(call_id),
                            raw_content: None,
                            reasoning: None,
                            usage: None,
                        })
                        .collect();
                    if !inserts.is_empty() {
                        let count = inserts.len();
                        for (offset, msg) in inserts.into_iter().enumerate() {
                            messages.insert(j + offset, msg);
                        }
                        i = j + count;
                        continue;
                    }
                    i = j;
                    continue;
                }
            }
        }
        i += 1;
    }
}

async fn take_pending_requests(
    state_arc: &Arc<Mutex<Option<AgentState>>>,
    run_id: &str,
) -> Vec<oneshot::Sender<ToolResultPayload>> {
    let mut guard = state_arc.lock().await;
    if let Some(agent) = guard.as_mut() {
        if agent.run_id == run_id {
            return agent.pending_tool_results.drain().map(|(_, tx)| tx).collect();
        }
    }
    Vec::new()
}

// --- Commands ---

#[tauri::command]
pub async fn start_agent_cmd(
    chat_history: Vec<AgentMessage>,
    config: ProviderConfig,
    run_id: Option<String>,
    system_prompt: Option<String>,
    tools: Option<Vec<ToolDefinition>>,
    conversation_id: Option<String>,
    resume: Option<bool>,
    state: tauri::State<'_, GlobalAgent>,
    app_handle: tauri::AppHandle,
    app_state: tauri::State<'_, crate::AppState>,
    vector_state: tauri::State<'_, VectorStoreState>,
) -> Result<(), String> {
    let run_id = run_id.unwrap_or_else(|| {
        format!(
            "run-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        )
    });
    let resume = resume.unwrap_or(false);
    println!(
        "[AGENT] Starting run {} provider={} model={} history={} resume={}",
        run_id,
        config.provider,
        config.model.as_deref().unwrap_or("default"),
        chat_history.len(),
        resume
    );

    let db_manager = app_state.db_manager.clone();
    let vector_store_state_inner = vector_state.0.clone();
    let vector_store_arc = Arc::new(VectorStoreState(vector_store_state_inner));

    let mut agent = AgentState::new(config, db_manager, vector_store_arc, app_handle.clone());
    agent.run_id = run_id.clone();
    agent.is_running = true;

    // An explicit frontend tool list (even empty) must not fall back to native tools.
    let frontend_tools = tools.is_some();
    agent.frontend_tools = frontend_tools;
    agent.tool_definitions = tools.unwrap_or_default();

    let prompt = system_prompt
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_AGENT_PROMPT.to_string());

    let stored_checkpoint = if resume {
        conversation_id
            .as_deref()
            .and_then(|id| load_checkpoint(&app_handle, id))
    } else {
        None
    };

    if let Some(checkpoint) = stored_checkpoint {
        let mut stored = checkpoint.messages;
        if !stored.iter().any(|message| message.role == "system") {
            stored.insert(0, system_message(prompt));
        }
        repair_dangling_tool_calls(&mut stored);
        println!(
            "[AGENT] Resuming run {} from checkpoint with {} messages",
            run_id,
            stored.len()
        );
        agent.messages = stored;
    } else {
        agent.add_message(system_message(prompt));
        for mut msg in chat_history {
            // Tool calls are reconstructed by the backend loop; frontend history is text-only.
            msg.tool_calls = None;
            msg.tool_call_id = None;
            agent.add_message(msg);
        }
    }

    let initial_messages = agent.messages.clone();
    let state_clone = state.0.clone();
    {
        let mut agent_guard = state.0.lock().await;
        let previous = agent_guard.replace(agent);
        drop(previous);
    }
    save_checkpoint(
        &app_handle,
        conversation_id.as_deref(),
        &run_id,
        &initial_messages,
    );

    let app_handle_clone = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        let state_arc = state_clone;
        let app_handle = app_handle_clone;
        let max_steps = 20usize;
        let mut current_step = 0usize;

        loop {
            // 1. Check whether this run is still active.
            let (messages, tools_registry, config, tool_defs, mut cancel_rx) = {
                let guard = state_arc.lock().await;
                let Some(agent) = guard.as_ref() else {
                    break;
                };
                if !agent.is_running || agent.run_id != run_id || current_step >= max_steps {
                    let reason = if current_step >= max_steps {
                        "Step limit reached"
                    } else if !agent.is_running {
                        "Stopped"
                    } else {
                        "Superseded"
                    };
                    let _ = app_handle.emit(
                        "agent-finished",
                        serde_json::json!({ "runId": run_id, "reason": reason }),
                    );
                    break;
                }
                let definitions = if agent.frontend_tools {
                    agent.tool_definitions.clone()
                } else {
                    agent.tools.get_definitions()
                };
                (
                    agent.messages.clone(),
                    agent.tools.clone(),
                    agent.config.clone(),
                    definitions,
                    agent.cancel_tx.subscribe(),
                )
            };
            current_step += 1;

            let _ = app_handle.emit(
                "agent-thought",
                serde_json::json!({ "runId": run_id, "text": "Thinking..." }),
            );

            let seed = retry_seed();
            let outcome = call_with_retries(
                || ai::chat(&messages, &tool_defs, &config),
                &mut cancel_rx,
                |retry_index, retry_after| retry_delay_ms(retry_index, seed, retry_after),
                MAX_CHAT_RETRIES,
                |attempt, delay_ms, error| {
                    let _ = app_handle.emit(
                        "agent-retry",
                        serde_json::json!({
                            "runId": run_id,
                            "attempt": attempt,
                            "maxRetries": MAX_CHAT_RETRIES,
                            "delayMs": delay_ms,
                            "error": error.message,
                            "retryable": error.retryable,
                            "status": error.status,
                        }),
                    );
                },
            )
            .await;

            let response_msg = match outcome {
                RetryOutcome::Response(response) => response,
                RetryOutcome::Cancelled(reason) => {
                    let _ = app_handle.emit(
                        "agent-finished",
                        serde_json::json!({ "runId": run_id, "reason": reason }),
                    );
                    break;
                }
                RetryOutcome::Failed(error) => {
                    println!("[AGENT] Error in run {}: {}", run_id, error.message);
                    let _ = app_handle.emit(
                        "agent-error",
                        serde_json::json!({
                            "runId": run_id,
                            "error": error.message,
                            "retryable": error.retryable,
                            "status": error.status,
                            "attempts": MAX_CHAT_RETRIES + 1,
                            "maxRetries": MAX_CHAT_RETRIES,
                        }),
                    );
                    break;
                }
            };

            if let Some(reasoning) = &response_msg.reasoning {
                if !reasoning.trim().is_empty() {
                    let _ = app_handle.emit(
                        "agent-reasoning",
                        serde_json::json!({ "runId": run_id, "text": reasoning }),
                    );
                }
            }
            if let Some(usage) = &response_msg.usage {
                let _ = app_handle.emit(
                    "agent-usage",
                    serde_json::json!({ "runId": run_id, "usage": usage }),
                );
            }

            let checkpoint_snapshot = {
                let mut guard = state_arc.lock().await;
                if let Some(agent) = guard.as_mut() {
                    if agent.run_id == run_id {
                        agent.add_message(response_msg.clone());
                        Some(agent.messages.clone())
                    } else {
                        None
                    }
                } else {
                    None
                }
            };
            if let Some(snapshot) = checkpoint_snapshot {
                save_checkpoint(
                    &app_handle,
                    conversation_id.as_deref(),
                    &run_id,
                    &snapshot,
                );
            }

            // Bail out if stop requested while awaiting provider.
            {
                let guard = state_arc.lock().await;
                match guard.as_ref() {
                    Some(agent) if agent.run_id == run_id && agent.is_running => {}
                    _ => {
                        let _ = app_handle.emit(
                            "agent-finished",
                            serde_json::json!({ "runId": run_id, "reason": "Stopped" }),
                        );
                        break;
                    }
                }
            }

            let calls = response_msg
                .tool_calls
                .clone()
                .unwrap_or_default();

            if calls.is_empty() {
                if let Some(content) = response_msg.content {
                    let _ = app_handle.emit(
                        "agent-response",
                        serde_json::json!({ "runId": run_id, "text": content }),
                    );
                }
                clear_checkpoint(&app_handle, conversation_id.as_deref());
                let _ = app_handle.emit(
                    "agent-finished",
                    serde_json::json!({ "runId": run_id, "reason": "Done" }),
                );
                break;
            }

            let _ = app_handle.emit(
                "agent-thought",
                serde_json::json!({
                    "runId": run_id,
                    "text": format!(
                        "Calling tools: {}",
                        calls
                            .iter()
                            .map(|tc| format!("{}({})", tc.function.name, tc.function.arguments))
                            .collect::<Vec<_>>()
                            .join(", ")
                    )
                }),
            );

            let mut stop_run = false;
            for tool_call in calls {
                let tool_name = &tool_call.function.name;
                let args_str = &tool_call.function.arguments;
                let call_id = &tool_call.id;

                let (output, is_error) = if frontend_tools {
                    let (tx, rx) = oneshot::channel::<ToolResultPayload>();
                    {
                        let mut guard = state_arc.lock().await;
                        let Some(agent) = guard.as_mut() else {
                            stop_run = true;
                            break;
                        };
                        if agent.run_id != run_id || !agent.is_running {
                            stop_run = true;
                            break;
                        }
                        agent.pending_tool_results.insert(call_id.clone(), tx);
                    }

                    let _ = app_handle.emit(
                        "agent-tool-call",
                        serde_json::json!({
                            "runId": run_id,
                            "callId": call_id,
                            "name": tool_name,
                            "arguments": args_str
                        }),
                    );

                    match tokio::time::timeout(
                        std::time::Duration::from_secs(900),
                        rx,
                    )
                    .await
                    {
                        Ok(Ok(payload)) => (payload.content, payload.is_error),
                        Ok(Err(_)) => (
                            "Error: Tool call cancelled before a result was returned."
                                .to_string(),
                            true,
                        ),
                        Err(_) => {
                            let mut guard = state_arc.lock().await;
                            if let Some(agent) = guard.as_mut() {
                                if agent.run_id == run_id {
                                    agent.pending_tool_results.remove(call_id);
                                }
                            }
                            (
                                "Error: Tool call timed out waiting for the frontend."
                                    .to_string(),
                                true,
                            )
                        }
                    }
                } else {
                    let parsed: Result<Value, _> = serde_json::from_str(args_str);
                    let result = match parsed {
                        Ok(args) => match tools_registry.get(tool_name) {
                            Some(tool) => match tool.execute(args).await {
                                Ok(out) => (out, false),
                                Err(error) => (format!("Error: {}", error), true),
                            },
                            None => (format!("Error: Tool '{}' not found", tool_name), true),
                        },
                        Err(error) => (
                            format!("Error parsing arguments for '{}': {}", tool_name, error),
                            true,
                        ),
                    };
                    result
                };

                let _ = app_handle.emit(
                    "agent-tool-result",
                    serde_json::json!({
                        "runId": run_id,
                        "callId": call_id,
                        "name": tool_name,
                        "content": output,
                        "isError": is_error
                    }),
                );

                let tool_checkpoint = {
                    let mut guard = state_arc.lock().await;
                    if let Some(agent) = guard.as_mut() {
                        if agent.run_id == run_id {
                            agent.add_message(AgentMessage {
                                role: "tool".to_string(),
                                content: Some(output),
                                tool_calls: None,
                                tool_call_id: Some(call_id.clone()),
                                raw_content: None,
                                reasoning: None,
                                usage: None,
                            });
                            Some(agent.messages.clone())
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                };
                if let Some(snapshot) = tool_checkpoint {
                    save_checkpoint(
                        &app_handle,
                        conversation_id.as_deref(),
                        &run_id,
                        &snapshot,
                    );
                }

                let stop_requested = {
                    let guard = state_arc.lock().await;
                    match guard.as_ref() {
                        Some(agent) if agent.run_id == run_id && agent.is_running => false,
                        _ => true,
                    }
                };
                if stop_requested {
                    stop_run = true;
                    break;
                }
            }

            if stop_run {
                let _ = app_handle.emit(
                    "agent-finished",
                    serde_json::json!({ "runId": run_id, "reason": "Stopped" }),
                );
                let pending = take_pending_requests(&state_arc, &run_id).await;
                for tx in pending {
                    let _ = tx.send(cancelled_payload());
                }
                break;
            }
        }

        // Release pending senders on exit and let frontend know the loop ended.
        let pending = take_pending_requests(&state_arc, &run_id).await;
        for tx in pending {
            let _ = tx.send(cancelled_payload());
        }
    });

    Ok(())
}

#[tauri::command]
pub async fn submit_agent_tool_result_cmd(
    run_id: String,
    call_id: String,
    content: String,
    is_error: Option<bool>,
    state: tauri::State<'_, GlobalAgent>,
) -> Result<(), String> {
    let sender = {
        let mut guard = state.0.lock().await;
        let agent = guard
            .as_mut()
            .ok_or_else(|| "No active agent run.".to_string())?;
        if agent.run_id != run_id {
            return Err("Tool result does not match the active agent run.".to_string());
        }
        agent
            .pending_tool_results
            .remove(&call_id)
            .ok_or_else(|| format!("No pending tool call '{}'.", call_id))?
    };
    sender
        .send(ToolResultPayload {
            content,
            is_error: is_error.unwrap_or(false),
        })
        .map_err(|_| "Agent run is no longer waiting for this tool result.".to_string())
}

#[tauri::command]
pub async fn stop_agent_cmd(
    run_id: Option<String>,
    state: tauri::State<'_, GlobalAgent>,
) -> Result<(), String> {
    let pending: Vec<oneshot::Sender<ToolResultPayload>> = {
        let mut guard = state.0.lock().await;
        if let Some(agent) = guard.as_mut() {
            if run_id
                .as_deref()
                .map(|requested| requested == agent.run_id)
                .unwrap_or(true)
            {
                agent.is_running = false;
                let _ = agent.cancel_tx.send(true);
                agent
                    .pending_tool_results
                    .drain()
                    .map(|(_, tx)| tx)
                    .collect()
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        }
    };
    for tx in pending {
        let _ = tx.send(cancelled_payload());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user_message(content: &str) -> AgentMessage {
        AgentMessage {
            role: "user".to_string(),
            content: Some(content.to_string()),
            tool_calls: None,
            tool_call_id: None,
            raw_content: None,
            reasoning: None,
            usage: None,
        }
    }

    fn assistant_with_call(id: &str) -> AgentMessage {
        AgentMessage {
            role: "assistant".to_string(),
            content: None,
            tool_calls: Some(vec![ToolCall {
                id: id.to_string(),
                function: ToolCallFunction {
                    name: "read_file".to_string(),
                    arguments: "{}".to_string(),
                },
            }]),
            tool_call_id: None,
            raw_content: None,
            reasoning: None,
            usage: None,
        }
    }

    fn tool_message(id: &str, content: &str) -> AgentMessage {
        AgentMessage {
            role: "tool".to_string(),
            content: Some(content.to_string()),
            tool_calls: None,
            tool_call_id: Some(id.to_string()),
            raw_content: None,
            reasoning: None,
            usage: None,
        }
    }

    #[test]
    fn retry_delay_grows_exponentially_with_bounded_jitter() {
        for index in 0..5u32 {
            let base = 1000u64 << index;
            let delay = retry_delay_ms(index, 42, None);
            assert!(delay >= base - base / 5, "index {index}: {delay}");
            assert!(delay <= base + base / 5, "index {index}: {delay}");
        }
        assert!(retry_delay_ms(9, 7, None) <= RETRY_MAX_DELAY_MS);
    }

    #[test]
    fn retry_delay_honors_retry_after_and_cap() {
        assert_eq!(retry_delay_ms(0, 1, Some(2500)), 2500);
        assert_eq!(retry_delay_ms(0, 1, Some(999_999)), RETRY_MAX_RETRY_AFTER_MS);
    }

    #[test]
    fn repair_adds_interrupted_result_for_dangling_call() {
        let mut messages = vec![
            user_message("go"),
            assistant_with_call("call-1"),
            user_message("again"),
        ];
        repair_dangling_tool_calls(&mut messages);
        assert_eq!(messages.len(), 4);
        assert_eq!(messages[2].role, "tool");
        assert_eq!(messages[2].tool_call_id.as_deref(), Some("call-1"));
        assert_eq!(messages[2].content.as_deref(), Some(INTERRUPTED_TOOL_RESULT));
    }

    #[test]
    fn repair_keeps_existing_tool_results() {
        let mut messages = vec![
            user_message("go"),
            assistant_with_call("call-1"),
            tool_message("call-1", "{\"ok\":true}"),
        ];
        repair_dangling_tool_calls(&mut messages);
        assert_eq!(messages.len(), 3);
        assert_eq!(messages[2].content.as_deref(), Some("{\"ok\":true}"));
    }

    #[test]
    fn checkpoint_roundtrip_and_clear() {
        let dir = std::env::temp_dir().join(format!(
            "datatex-agent-checkpoint-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let messages = vec![user_message("hello"), assistant_with_call("call-1")];
        save_checkpoint_in(&dir, "conv/1", "run-1", &messages).unwrap();
        let loaded = load_checkpoint_in(&dir, "conv/1").expect("checkpoint");
        assert_eq!(loaded.run_id, "run-1");
        assert_eq!(loaded.messages.len(), 2);
        assert_eq!(loaded.messages[1].tool_calls.as_ref().unwrap()[0].id, "call-1");
        clear_checkpoint_in(&dir, "conv/1");
        assert!(load_checkpoint_in(&dir, "conv/1").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn retryable_error() -> ChatError {
        ChatError {
            message: "HTTP 503 Service Unavailable".to_string(),
            status: Some(503),
            retryable: true,
            retry_after_ms: None,
        }
    }

    fn ok_response() -> AgentMessage {
        AgentMessage {
            role: "assistant".to_string(),
            content: Some("done".to_string()),
            tool_calls: None,
            tool_call_id: None,
            raw_content: None,
            reasoning: None,
            usage: None,
        }
    }

    #[tokio::test]
    async fn retries_then_succeeds() {
        let attempts = Arc::new(std::sync::atomic::AtomicU32::new(0));
        let counter = attempts.clone();
        let (_tx, mut rx) = watch::channel(false);
        let mut retries_seen = Vec::new();
        let outcome = call_with_retries(
            move || {
                let counter = counter.clone();
                async move {
                    let attempt = counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    if attempt < 2 {
                        Err(retryable_error())
                    } else {
                        Ok(ok_response())
                    }
                }
            },
            &mut rx,
            |_, _| 0,
            MAX_CHAT_RETRIES,
            |attempt, _, _| retries_seen.push(attempt),
        )
        .await;
        assert!(matches!(outcome, RetryOutcome::Response(_)));
        assert_eq!(attempts.load(std::sync::atomic::Ordering::SeqCst), 3);
        assert_eq!(retries_seen, vec![1, 2]);
    }

    #[tokio::test]
    async fn stops_after_retry_budget() {
        let attempts = Arc::new(std::sync::atomic::AtomicU32::new(0));
        let counter = attempts.clone();
        let (_tx, mut rx) = watch::channel(false);
        let outcome = call_with_retries(
            move || {
                let counter = counter.clone();
                async move {
                    counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    Err(retryable_error())
                }
            },
            &mut rx,
            |_, _| 0,
            MAX_CHAT_RETRIES,
            |_, _, _| {},
        )
        .await;
        assert!(matches!(outcome, RetryOutcome::Failed(_)));
        assert_eq!(
            attempts.load(std::sync::atomic::Ordering::SeqCst),
            MAX_CHAT_RETRIES + 1
        );
    }

    #[tokio::test]
    async fn does_not_retry_permanent_errors() {
        let attempts = Arc::new(std::sync::atomic::AtomicU32::new(0));
        let counter = attempts.clone();
        let (_tx, mut rx) = watch::channel(false);
        let outcome = call_with_retries(
            move || {
                let counter = counter.clone();
                async move {
                    counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    Err(ChatError::new("HTTP 401: invalid api key"))
                }
            },
            &mut rx,
            |_, _| 0,
            MAX_CHAT_RETRIES,
            |_, _, _| {},
        )
        .await;
        assert!(matches!(outcome, RetryOutcome::Failed(_)));
        assert_eq!(attempts.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn cancellation_interrupts_retry_wait() {
        let (tx, mut rx) = watch::channel(false);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(20)).await;
            let _ = tx.send(true);
        });
        let outcome = call_with_retries(
            || async { Err::<AgentMessage, ChatError>(retryable_error()) },
            &mut rx,
            |_, _| 10_000,
            MAX_CHAT_RETRIES,
            |_, _, _| {},
        )
        .await;
        assert!(matches!(outcome, RetryOutcome::Cancelled("Stopped")));
    }
}
