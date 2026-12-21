use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::Emitter;
use tokio::sync::{oneshot, watch, Mutex};

use crate::ai::{self, ProviderConfig};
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

fn cancelled_payload() -> ToolResultPayload {
    ToolResultPayload {
        content: "Error: Cancelled by user".to_string(),
        is_error: true,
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
    println!(
        "[AGENT] Starting run {} provider={} model={} history={}",
        run_id,
        config.provider,
        config.model.as_deref().unwrap_or("default"),
        chat_history.len()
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
    agent.add_message(AgentMessage {
        role: "system".to_string(),
        content: Some(prompt),
        tool_calls: None,
        tool_call_id: None,
        raw_content: None,
        reasoning: None,
        usage: None,
    });

    for mut msg in chat_history {
        // Tool calls are reconstructed by the backend loop; frontend history is text-only.
        msg.tool_calls = None;
        msg.tool_call_id = None;
        agent.add_message(msg);
    }

    let state_clone = state.0.clone();
    {
        let mut agent_guard = state.0.lock().await;
        let previous = agent_guard.replace(agent);
        drop(previous);
    }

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

            if *cancel_rx.borrow() {
                let _ = app_handle.emit(
                    "agent-finished",
                    serde_json::json!({ "runId": run_id, "reason": "Stopped" }),
                );
                break;
            }

            let response_result = tokio::select! {
                biased;
                _ = cancel_rx.changed() => {
                    let reason = if *cancel_rx.borrow() { "Stopped" } else { "Superseded" };
                    let _ = app_handle.emit(
                        "agent-finished",
                        serde_json::json!({ "runId": run_id, "reason": reason }),
                    );
                    break;
                }
                result = ai::chat(&messages, &tool_defs, &config) => {
                    result.map_err(|error| error.to_string())
                }
            };

            let response_msg = match response_result {
                Ok(response) => response,
                Err(message) => {
                    println!("[AGENT] Error in run {}: {}", run_id, message);
                    let _ = app_handle.emit(
                        "agent-error",
                        serde_json::json!({ "runId": run_id, "error": message }),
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

            {
                let mut guard = state_arc.lock().await;
                if let Some(agent) = guard.as_mut() {
                    if agent.run_id == run_id {
                        agent.add_message(response_msg.clone());
                    }
                }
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

                {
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
                        }
                    }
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
