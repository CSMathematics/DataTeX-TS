use crate::tools::ToolDefinition;
use serde::{Deserialize, Serialize};
use std::error::Error;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<crate::agent::ToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderConfig {
    /// Stable provider id, e.g. "openai", "anthropic", "custom".
    pub provider: String,
    /// Wire protocol: "openai", "anthropic", "gemini", "ollama" or "mock".
    /// Optional for backwards compatibility with older frontends.
    #[serde(default)]
    pub protocol: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    /// Optional model id used for embeddings (defaults depend on the provider).
    #[serde(default)]
    pub embedding_model: Option<String>,
    /// Base URL for OpenAI-compatible, Anthropic, Ollama or custom endpoints.
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    /// Concrete wire-level effort value computed by the frontend (e.g. "none", "xhigh").
    #[serde(default)]
    pub reasoning_effort: Option<String>,
    /// Wire-level thinking level for models that use thinkingLevel (Gemini 3).
    #[serde(default)]
    pub thinking_level: Option<String>,
    #[serde(default)]
    pub thinking: Option<bool>,
    #[serde(default)]
    pub thinking_budget: Option<u32>,
    #[serde(default)]
    pub max_output_tokens: Option<u32>,
    #[serde(default)]
    pub context_window: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderTestResult {
    pub ok: bool,
    pub message: String,
    pub latency_ms: u64,
    pub model_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageInfo {
    pub prompt_tokens: Option<u32>,
    pub completion_tokens: Option<u32>,
    pub reasoning_tokens: Option<u32>,
    pub cached_tokens: Option<u32>,
    pub total_tokens: Option<u32>,
    pub latency_ms: u64,
    pub rate_limit_remaining_tokens: Option<u64>,
    pub rate_limit_remaining_requests: Option<u64>,
    pub rate_limit_reset: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SummaryResponse {
    pub summary: String,
    pub usage: Option<UsageInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProviderQuota {
    pub available: bool,
    pub kind: String,
    pub balance: Option<f64>,
    pub currency: Option<String>,
    pub total: Option<f64>,
    pub used: Option<f64>,
    pub message: Option<String>,
}

/// Structured provider error so the agent loop can decide whether to retry.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatError {
    pub message: String,
    pub status: Option<u16>,
    pub retryable: bool,
    pub retry_after_ms: Option<u64>,
}

impl ChatError {
    pub fn new(message: impl Into<String>) -> Self {
        let message = message.into();
        let mut error = Self {
            message,
            status: None,
            retryable: false,
            retry_after_ms: None,
        };
        if let Some(status) = parse_http_status(&error.message) {
            error.status = Some(status);
            error.retryable = is_retryable_status(status);
        } else if is_transient_message(&error.message) {
            error.retryable = true;
        }
        error
    }
}

impl std::fmt::Display for ChatError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl Error for ChatError {}

impl From<String> for ChatError {
    fn from(message: String) -> Self {
        ChatError::new(message)
    }
}

fn parse_http_status(message: &str) -> Option<u16> {
    if let Some(idx) = message.find("HTTP ") {
        let rest = &message[idx + 5..];
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            return digits.parse::<u16>().ok();
        }
    }
    None
}

fn is_retryable_status(status: u16) -> bool {
    status == 408 || status == 429 || (500..=599).contains(&status)
}

fn is_transient_message(message: &str) -> bool {
    let lower = message.to_lowercase();
    if lower.contains("api key is missing")
        || lower.contains("not supported")
        || lower.contains("context length")
        || lower.contains("maximum context")
        || lower.contains("invalid api key")
    {
        return false;
    }
    [
        "could not reach",
        "timed out",
        "timeout",
        "error sending request",
        "connection refused",
        "connection reset",
        "temporarily unavailable",
        "service unavailable",
        "unexpected eof",
        "invalid provider response",
        "invalid anthropic response",
        "invalid gemini response",
        "invalid ollama response",
        "unexpected response",
        "error decoding response body",
    ]
    .iter()
    .any(|pattern| lower.contains(pattern))
}

fn effort_level(config: &ProviderConfig) -> Option<String> {
    config
        .effort
        .as_deref()
        .map(str::trim)
        .filter(|effort| {
            !effort.is_empty()
                && !effort.eq_ignore_ascii_case("auto")
                && !effort.eq_ignore_ascii_case("off")
        })
        .map(|effort| effort.to_lowercase())
}

fn reasoning_effort_value(config: &ProviderConfig) -> Option<String> {
    config
        .reasoning_effort
        .as_deref()
        .map(str::trim)
        .filter(|effort| !effort.is_empty())
        .map(|effort| effort.to_lowercase())
}

fn thinking_level_value(config: &ProviderConfig) -> Option<String> {
    config
        .thinking_level
        .as_deref()
        .map(str::trim)
        .filter(|level| !level.is_empty())
        .map(|level| level.to_lowercase())
}

fn thinking_disabled(config: &ProviderConfig) -> bool {
    config.thinking == Some(false)
        || config
            .effort
            .as_deref()
            .map(|effort| effort.eq_ignore_ascii_case("off"))
            .unwrap_or(false)
        || reasoning_effort_value(config)
            .map(|effort| effort.eq_ignore_ascii_case("none") || effort.eq_ignore_ascii_case("off"))
            .unwrap_or(false)
}

fn thinking_requested(config: &ProviderConfig) -> bool {
    !thinking_disabled(config)
        && (config.thinking == Some(true)
            || effort_level(config).is_some()
            || reasoning_effort_value(config).is_some()
            || thinking_level_value(config).is_some())
}

fn default_thinking_budget(effort: Option<&str>) -> u32 {
    match effort {
        Some("minimal") => 1024,
        Some("low") => 1024,
        Some("high") => 8192,
        Some("xhigh") => 16384,
        Some("max") => 24576,
        _ => 4096,
    }
}

fn header_u64(headers: &reqwest::header::HeaderMap, names: &[&str]) -> Option<u64> {
    for name in names {
        if let Some(value) = headers.get(*name).and_then(|value| value.to_str().ok()) {
            if let Ok(parsed) = value.trim().parse::<u64>() {
                return Some(parsed);
            }
        }
    }
    None
}

fn header_string(headers: &reqwest::header::HeaderMap, names: &[&str]) -> Option<String> {
    for name in names {
        if let Some(value) = headers.get(*name).and_then(|value| value.to_str().ok()) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn rate_limits_from_headers(
    headers: &reqwest::header::HeaderMap,
) -> (Option<u64>, Option<u64>, Option<String>) {
    let remaining_tokens = header_u64(
        headers,
        &[
            "x-ratelimit-remaining-tokens",
            "anthropic-ratelimit-tokens-remaining",
        ],
    );
    let remaining_requests = header_u64(
        headers,
        &[
            "x-ratelimit-remaining-requests",
            "anthropic-ratelimit-requests-remaining",
        ],
    );
    let reset = header_string(
        headers,
        &[
            "x-ratelimit-reset-tokens",
            "x-ratelimit-reset-requests",
            "anthropic-ratelimit-tokens-reset",
            "anthropic-ratelimit-requests-reset",
        ],
    );
    (remaining_tokens, remaining_requests, reset)
}

fn base_usage(latency_ms: u64, rate: (Option<u64>, Option<u64>, Option<String>)) -> UsageInfo {
    UsageInfo {
        latency_ms,
        rate_limit_remaining_tokens: rate.0,
        rate_limit_remaining_requests: rate.1,
        rate_limit_reset: rate.2,
        ..UsageInfo::default()
    }
}

fn parse_openai_usage(data: &serde_json::Value, latency_ms: u64, rate: (Option<u64>, Option<u64>, Option<String>)) -> Option<UsageInfo> {
    let usage = &data["usage"];
    if !usage.is_object() {
        return None;
    }
    let prompt = usage["prompt_tokens"].as_u64().map(|v| v as u32);
    let completion = usage["completion_tokens"].as_u64().map(|v| v as u32);
    let total = usage["total_tokens"]
        .as_u64()
        .map(|v| v as u32)
        .or_else(|| match (prompt, completion) {
            (Some(p), Some(c)) => Some(p + c),
            _ => None,
        });
    let reasoning = usage["completion_tokens_details"]["reasoning_tokens"]
        .as_u64()
        .map(|v| v as u32);
    let cached = usage["prompt_tokens_details"]["cached_tokens"]
        .as_u64()
        .map(|v| v as u32);
    let mut info = base_usage(latency_ms, rate);
    info.prompt_tokens = prompt;
    info.completion_tokens = completion;
    info.reasoning_tokens = reasoning;
    info.cached_tokens = cached;
    info.total_tokens = total;
    Some(info)
}

fn parse_anthropic_usage(data: &serde_json::Value, latency_ms: u64, rate: (Option<u64>, Option<u64>, Option<String>)) -> Option<UsageInfo> {
    let usage = &data["usage"];
    if !usage.is_object() {
        return None;
    }
    let prompt = usage["input_tokens"].as_u64().map(|v| v as u32);
    let completion = usage["output_tokens"].as_u64().map(|v| v as u32);
    let cached = usage["cache_read_input_tokens"].as_u64().map(|v| v as u32);
    let total = match (prompt, completion) {
        (Some(p), Some(c)) => Some(p + c),
        (Some(p), None) => Some(p),
        (None, Some(c)) => Some(c),
        _ => None,
    };
    let mut info = base_usage(latency_ms, rate);
    info.prompt_tokens = prompt;
    info.completion_tokens = completion;
    info.cached_tokens = cached;
    info.total_tokens = total;
    Some(info)
}

fn parse_gemini_usage(data: &serde_json::Value, latency_ms: u64, rate: (Option<u64>, Option<u64>, Option<String>)) -> Option<UsageInfo> {
    let usage = &data["usageMetadata"];
    if !usage.is_object() {
        return None;
    }
    let prompt = usage["promptTokenCount"].as_u64().map(|v| v as u32);
    let completion = usage["candidatesTokenCount"].as_u64().map(|v| v as u32);
    let reasoning = usage["thoughtsTokenCount"].as_u64().map(|v| v as u32);
    let cached = usage["cachedContentTokenCount"].as_u64().map(|v| v as u32);
    let total = usage["totalTokenCount"]
        .as_u64()
        .map(|v| v as u32)
        .or_else(|| match (prompt, completion) {
            (Some(p), Some(c)) => Some(p + c),
            _ => None,
        });
    let mut info = base_usage(latency_ms, rate);
    info.prompt_tokens = prompt;
    info.completion_tokens = completion;
    info.reasoning_tokens = reasoning;
    info.cached_tokens = cached;
    info.total_tokens = total;
    Some(info)
}

fn parse_ollama_usage(data: &serde_json::Value, latency_ms: u64, rate: (Option<u64>, Option<u64>, Option<String>)) -> Option<UsageInfo> {
    let prompt = data["prompt_eval_count"].as_u64().map(|v| v as u32);
    let completion = data["eval_count"].as_u64().map(|v| v as u32);
    if prompt.is_none() && completion.is_none() {
        return None;
    }
    let total = match (prompt, completion) {
        (Some(p), Some(c)) => Some(p + c),
        (Some(p), None) => Some(p),
        (None, Some(c)) => Some(c),
        _ => None,
    };
    let mut info = base_usage(latency_ms, rate);
    info.prompt_tokens = prompt;
    info.completion_tokens = completion;
    info.total_tokens = total;
    Some(info)
}

fn protocol_for(config: &ProviderConfig) -> String {
    if let Some(protocol) = config
        .protocol
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
    {
        return protocol.to_lowercase();
    }

    match config.provider.as_str() {
        "gemini" => "gemini",
        "ollama" => "ollama",
        "anthropic" => "anthropic",
        "mock" => "mock",
        _ => "openai",
    }
    .to_string()
}

fn default_openai_base(provider: &str) -> &'static str {
    match provider {
        "openrouter" => "https://openrouter.ai/api/v1",
        "groq" => "https://api.groq.com/openai/v1",
        "cerebras" => "https://api.cerebras.ai/v1",
        "together" => "https://api.together.xyz/v1",
        "fireworks" => "https://api.fireworks.ai/inference/v1",
        "tokenrouter" => "https://api.tokenrouter.com/v1",
        "mistral" => "https://api.mistral.ai/v1",
        "deepseek" => "https://api.deepseek.com/v1",
        "xai" => "https://api.x.ai/v1",
        "perplexity" => "https://api.perplexity.ai",
        "moonshot" => "https://api.moonshot.ai/v1",
        "zai" => "https://api.z.ai/api/paas/v4",
        "lmstudio" => "http://localhost:1234/v1",
        "vllm" => "http://localhost:8000/v1",
        _ => "https://api.openai.com/v1",
    }
}

fn default_anthropic_base() -> &'static str {
    "https://api.anthropic.com/v1"
}

fn base_url(config: &ProviderConfig, fallback: &str) -> String {
    config
        .url
        .as_deref()
        .map(str::trim)
        .filter(|url| !url.is_empty())
        .unwrap_or(fallback)
        .trim_end_matches('/')
        .to_string()
}

fn resolved_protocol_base(config: &ProviderConfig) -> String {
    let protocol = protocol_for(config);
    match protocol.as_str() {
        "openai" => base_url(config, default_openai_base(&config.provider)),
        "anthropic" => base_url(config, default_anthropic_base()),
        "gemini" => base_url(config, "https://generativelanguage.googleapis.com"),
        "ollama" => base_url(config, "http://localhost:11434"),
        _ => String::new(),
    }
}

fn resolve_api_key(config: &ProviderConfig) -> Result<Option<String>, String> {
    if let Some(key) = config
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        return Ok(Some(key.to_string()));
    }
    crate::secrets::get_provider_key_value(&config.provider)
}

fn require_api_key(config: &ProviderConfig, label: &str) -> Result<String, String> {
    resolve_api_key(config)?
        .ok_or_else(|| format!("{label} API key is missing. Add it in AI Settings."))
}

fn allows_missing_key(config: &ProviderConfig) -> bool {
    matches!(config.provider.as_str(), "custom" | "lmstudio" | "vllm")
}

fn client() -> Result<&'static reqwest::Client, String> {
    // Share the connection pool only. Credentials and deadlines belong to each request.
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let client = reqwest::Client::builder()
        .build()
        .map_err(|e| format!("Could not create HTTP client: {e}"))?;
    Ok(CLIENT.get_or_init(|| client))
}

async fn error_body(response: reqwest::Response) -> String {
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let body: String = body.chars().take(500).collect();
    format!("HTTP {status}: {body}")
}

fn parse_retry_after_ms(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    if let Some(ms) = header_u64(headers, &["retry-after-ms"]) {
        return Some(ms);
    }
    let raw = header_string(headers, &["retry-after"])?;
    if let Ok(seconds) = raw.parse::<u64>() {
        return Some(seconds.saturating_mul(1000));
    }
    if let Ok(seconds) = raw.parse::<f64>() {
        if seconds.is_finite() && seconds >= 0.0 {
            return Some((seconds * 1000.0) as u64);
        }
    }
    None
}

async fn http_error(response: reqwest::Response) -> ChatError {
    let status = response.status();
    let retry_after_ms = parse_retry_after_ms(response.headers());
    let body = response.text().await.unwrap_or_default();
    let body: String = body.chars().take(500).collect();
    let code = status.as_u16();
    ChatError {
        message: format!("HTTP {status}: {body}"),
        status: Some(code),
        retryable: is_retryable_status(code),
        retry_after_ms,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProviderModelDetails {
    pub id: String,
    pub name: Option<String>,
    pub context_window: Option<u32>,
    pub max_output_tokens: Option<u32>,
    pub supports_reasoning: Option<bool>,
    pub supports_tools: Option<bool>,
    pub input_price_per_million: Option<f64>,
    pub output_price_per_million: Option<f64>,
}

fn value_u32(value: &serde_json::Value) -> Option<u32> {
    value.as_u64().map(|v| v.min(u32::MAX as u64) as u32)
}

fn parse_price_per_million(value: &serde_json::Value) -> Option<f64> {
    let raw = value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.trim().parse::<f64>().ok()))?;
    if !raw.is_finite() || raw < 0.0 {
        return None;
    }
    Some(raw * 1_000_000.0)
}

fn has_supported_param(item: &serde_json::Value, names: &[&str]) -> Option<bool> {
    item["supported_parameters"].as_array().map(|params| {
        params.iter().any(|param| {
            param
                .as_str()
                .map(|value| names.contains(&value))
                .unwrap_or(false)
        })
    })
}

fn parse_openai_models(
    data: &serde_json::Value,
    rich: bool,
) -> Vec<ProviderModelDetails> {
    let mut models: Vec<ProviderModelDetails> = data["data"]
        .as_array()
        .or_else(|| data["models"].as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let id = item["id"]
                        .as_str()
                        .or_else(|| item["name"].as_str())?
                        .to_string();
                    if !rich {
                        return Some(ProviderModelDetails {
                            id,
                            ..ProviderModelDetails::default()
                        });
                    }

                    let supports_tools = has_supported_param(item, &["tools"]);
                    let supports_reasoning = has_supported_param(
                        item,
                        &["reasoning", "reasoning_effort", "include_reasoning"],
                    );
                    Some(ProviderModelDetails {
                        id,
                        name: item["name"].as_str().map(str::to_string),
                        context_window: value_u32(&item["context_length"]),
                        max_output_tokens: value_u32(
                            &item["top_provider"]["max_completion_tokens"],
                        ),
                        supports_reasoning,
                        supports_tools,
                        input_price_per_million: parse_price_per_million(
                            &item["pricing"]["prompt"],
                        ),
                        output_price_per_million: parse_price_per_million(
                            &item["pricing"]["completion"],
                        ),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    models
}

async fn fetch_openai_models(
    config: &ProviderConfig,
) -> Result<Vec<ProviderModelDetails>, String> {
    let key = resolve_api_key(config)?;
    if key.is_none() && !allows_missing_key(config) {
        return Err("Provider API key is missing. Add it in AI Settings.".to_string());
    }
    let base = resolved_protocol_base(config);
    let url = format!("{base}/models");
    let mut request = client()?.get(&url).timeout(Duration::from_secs(20));
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Could not reach provider: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid models response: {e}"))?;
    Ok(parse_openai_models(&data, config.provider == "openrouter"))
}

async fn fetch_anthropic_models(
    config: &ProviderConfig,
) -> Result<Vec<ProviderModelDetails>, String> {
    let key = require_api_key(config, "Anthropic")?;
    let base = resolved_protocol_base(config);
    let url = format!("{base}/models?limit=1000");
    let response = client()?
        .get(&url)
        .timeout(Duration::from_secs(20))
        .header("x-api-key", key)
        .header("anthropic-version", "2023-06-01")
        .send()
        .await
        .map_err(|e| format!("Could not reach Anthropic: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Anthropic models response: {e}"))?;
    let mut models: Vec<ProviderModelDetails> = data["data"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    item["id"].as_str().map(|id| ProviderModelDetails {
                        id: id.to_string(),
                        name: item["display_name"].as_str().map(str::to_string),
                        ..ProviderModelDetails::default()
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

async fn fetch_gemini_models(
    config: &ProviderConfig,
) -> Result<Vec<ProviderModelDetails>, String> {
    let key = require_api_key(config, "Gemini")?;
    let base = resolved_protocol_base(config);
    let url = format!("{base}/v1beta/models?pageSize=1000");
    let response = client()?
        .get(&url)
        .timeout(Duration::from_secs(20))
        .header("x-goog-api-key", key)
        .send()
        .await
        .map_err(|e| format!("Could not reach Gemini: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Gemini models response: {e}"))?;
    let mut models: Vec<ProviderModelDetails> = data["models"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter(|item| {
                    item["supportedGenerationMethods"]
                        .as_array()
                        .map(|methods| {
                            methods
                                .iter()
                                .any(|m| m.as_str() == Some("generateContent"))
                        })
                        .unwrap_or(true)
                })
                .filter_map(|item| {
                    let id = item["name"].as_str().map(|name| {
                        name.strip_prefix("models/")
                            .unwrap_or(name)
                            .to_string()
                    })?;
                    Some(ProviderModelDetails {
                        id,
                        name: item["displayName"].as_str().map(str::to_string),
                        context_window: value_u32(&item["inputTokenLimit"]),
                        max_output_tokens: value_u32(&item["outputTokenLimit"]),
                        supports_tools: Some(true),
                        ..ProviderModelDetails::default()
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

async fn fetch_ollama_models(
    config: &ProviderConfig,
) -> Result<Vec<ProviderModelDetails>, String> {
    let base = resolved_protocol_base(config);
    let url = format!("{base}/api/tags");
    let response = client()?
        .get(&url)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| format!("Could not reach Ollama: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Ollama response: {e}"))?;
    let mut models: Vec<ProviderModelDetails> = data["models"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let id = item["name"]
                        .as_str()
                        .or_else(|| item["model"].as_str())?
                        .to_string();
                    Some(ProviderModelDetails {
                        id,
                        ..ProviderModelDetails::default()
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

async fn fetch_models_inner(
    config: &ProviderConfig,
) -> Result<Vec<ProviderModelDetails>, String> {
    if lacks_models_endpoint(config) {
        return Ok(Vec::new());
    }
    match protocol_for(config).as_str() {
        "openai" => fetch_openai_models(config).await,
        "anthropic" => fetch_anthropic_models(config).await,
        "gemini" => fetch_gemini_models(config).await,
        "ollama" => fetch_ollama_models(config).await,
        "mock" => Ok(vec![]),
        other => Err(format!("Protocol '{other}' is not supported.")),
    }
}

#[tauri::command]
pub async fn list_provider_models(config: ProviderConfig) -> Result<Vec<String>, String> {
    Ok(fetch_models_inner(&config)
        .await?
        .into_iter()
        .map(|model| model.id)
        .collect())
}

#[tauri::command]
pub async fn list_provider_model_details(
    config: ProviderConfig,
) -> Result<Vec<ProviderModelDetails>, String> {
    fetch_models_inner(&config).await
}

/// Providers that expose chat completions but no GET /models endpoint.
fn lacks_models_endpoint(config: &ProviderConfig) -> bool {
    protocol_for(config) == "openai" && config.provider == "perplexity"
}

/// Providers whose chat endpoints reject tool definitions.
fn provider_supports_tools(config: &ProviderConfig) -> bool {
    config.provider != "perplexity"
}

fn openai_chat_url(config: &ProviderConfig) -> String {
    let base = resolved_protocol_base(config);
    if base.ends_with("/chat/completions") {
        base
    } else {
        format!("{base}/chat/completions")
    }
}

async fn test_openai_chat_connection(config: &ProviderConfig) -> Result<(), String> {
    let key = resolve_api_key(config)?;
    if key.is_none() && !allows_missing_key(config) {
        return Err("Provider API key is missing. Add it in AI Settings.".to_string());
    }
    let url = openai_chat_url(config);
    let model = config
        .model
        .as_deref()
        .map(str::trim)
        .filter(|model| !model.is_empty())
        .unwrap_or("sonar");
    let payload = serde_json::json!({
        "model": model,
        "messages": [{ "role": "user", "content": "ping" }],
        "max_tokens": 1
    });
    let mut request = client()?
        .post(&url)
        .timeout(Duration::from_secs(30))
        .json(&payload);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Could not reach provider: {e}"))?;
    if !response.status().is_success() {
        return Err(error_body(response).await);
    }
    Ok(())
}

#[tauri::command]
pub async fn test_provider_connection(
    config: ProviderConfig,
) -> Result<ProviderTestResult, String> {
    let started = Instant::now();
    if lacks_models_endpoint(&config) {
        let result = test_openai_chat_connection(&config).await;
        let latency_ms = started.elapsed().as_millis() as u64;
        return Ok(match result {
            Ok(()) => ProviderTestResult {
                ok: true,
                message: "Connection successful.".to_string(),
                latency_ms,
                model_count: None,
            },
            Err(message) => ProviderTestResult {
                ok: false,
                message,
                latency_ms,
                model_count: None,
            },
        });
    }
    let result = fetch_models_inner(&config).await;
    let latency_ms = started.elapsed().as_millis() as u64;

    Ok(match result {
        Ok(models) => ProviderTestResult {
            ok: true,
            message: format!("Connection successful. {} model(s) available.", models.len()),
            latency_ms,
            model_count: Some(models.len()),
        },
        Err(message) => ProviderTestResult {
            ok: false,
            message,
            latency_ms,
            model_count: None,
        },
    })
}

fn format_openai_messages(messages: &[crate::agent::AgentMessage]) -> Vec<ChatMessage> {
    messages
        .iter()
        .map(|m| ChatMessage {
            role: m.role.clone(),
            content: m.content.clone(),
            tool_calls: m.tool_calls.clone(),
            tool_call_id: m.tool_call_id.clone(),
        })
        .collect()
}

fn tools_to_openai(tools: &[ToolDefinition]) -> Vec<serde_json::Value> {
    tools
        .iter()
        .map(|t| {
            serde_json::json!({
                "type": "function",
                "function": {
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters
                }
            })
        })
        .collect()
}

fn apply_openai_reasoning(
    payload: &mut serde_json::Value,
    config: &ProviderConfig,
) -> bool {
    let wire = reasoning_effort_value(config);
    let canonical = effort_level(config);
    if config.provider == "openrouter" {
        if let Some(effort) = wire.or(canonical) {
            if effort.eq_ignore_ascii_case("none") || effort.eq_ignore_ascii_case("off") {
                payload["reasoning"] = serde_json::json!({ "enabled": false });
            } else {
                payload["reasoning"] = serde_json::json!({ "effort": effort });
            }
            return true;
        }
        if thinking_disabled(config) {
            payload["reasoning"] = serde_json::json!({ "enabled": false });
            return true;
        }
        return false;
    }
    if let Some(effort) = wire.or(canonical) {
        payload["reasoning_effort"] = serde_json::json!(effort);
        return true;
    }
    false
}

fn gemini_thinking_config(config: &ProviderConfig) -> Option<serde_json::Value> {
    if thinking_disabled(config) {
        return Some(serde_json::json!({
            "thinkingBudget": 0,
            "includeThoughts": false
        }));
    }
    if let Some(level) = thinking_level_value(config) {
        return Some(serde_json::json!({
            "thinkingLevel": level,
            "includeThoughts": true
        }));
    }
    if thinking_requested(config) {
        let effort = effort_level(config);
        let budget = config
            .thinking_budget
            .unwrap_or_else(|| default_thinking_budget(effort.as_deref()));
        return Some(serde_json::json!({
            "thinkingBudget": budget,
            "includeThoughts": true
        }));
    }
    None
}

fn ollama_think_value(config: &ProviderConfig) -> Option<serde_json::Value> {
    if thinking_disabled(config) {
        return Some(serde_json::json!(false));
    }
    if let Some(effort) = reasoning_effort_value(config) {
        return Some(serde_json::json!(effort));
    }
    if thinking_requested(config) {
        return Some(serde_json::json!(true));
    }
    None
}

fn anthropic_thinking_plan(
    config: &ProviderConfig,
    configured_max: Option<u32>,
) -> (u32, Option<serde_json::Value>, Option<String>) {
    let mut max_tokens = configured_max.unwrap_or(4096);
    if !thinking_requested(config) {
        return (max_tokens, None, None);
    }
    if let Some(effort) = reasoning_effort_value(config) {
        return (
            max_tokens,
            Some(serde_json::json!({ "type": "adaptive" })),
            Some(effort),
        );
    }
    let effort = effort_level(config);
    let budget = config
        .thinking_budget
        .filter(|value| *value >= 1024)
        .unwrap_or_else(|| default_thinking_budget(effort.as_deref()));
    max_tokens = max_tokens.max(budget + 1024);
    (
        max_tokens,
        Some(serde_json::json!({
            "type": "enabled",
            "budget_tokens": budget
        })),
        None,
    )
}

async fn chat_openai_compatible(
    messages: &[crate::agent::AgentMessage],
    tools: &[ToolDefinition],
    config: &ProviderConfig,
) -> Result<crate::agent::AgentMessage, ChatError> {
    let started = Instant::now();
    let key = resolve_api_key(config)?;
    if key.is_none() && !allows_missing_key(config) {
        return Err("Provider API key is missing. Add it in AI Settings.".to_string().into());
    }
    let url = openai_chat_url(config);

    let formatted_messages = format_openai_messages(messages);
    let tools_json = if provider_supports_tools(config) {
        tools_to_openai(tools)
    } else {
        Vec::new()
    };

    let mut payload = serde_json::json!({
        "model": config.model.as_deref().unwrap_or("gpt-4o"),
        "messages": formatted_messages,
    });

    if !tools_json.is_empty() {
        payload["tools"] = serde_json::json!(tools_json);
    }

    let reasoning_applied = apply_openai_reasoning(&mut payload, config);
    if let Some(max_tokens) = config.max_output_tokens.filter(|value| *value > 0) {
        if config.provider == "openrouter" {
            payload["max_tokens"] = serde_json::json!(max_tokens);
        } else if reasoning_applied || config.thinking == Some(true) {
            payload["max_completion_tokens"] = serde_json::json!(max_tokens);
        } else {
            payload["max_tokens"] = serde_json::json!(max_tokens);
        }
    }

    let mut request = client()?
        .post(&url)
        .timeout(Duration::from_secs(120))
        .json(&payload);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Could not reach provider: {e}"))?;

    if !response.status().is_success() {
        return Err(http_error(response).await);
    }
    let rate_limits = rate_limits_from_headers(response.headers());

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid provider response: {e}"))?;
    let choice = &data["choices"][0]["message"];
    if choice.is_null() {
        return Err(format!("Provider returned an unexpected response: {data}").into());
    }

    let content = choice["content"].as_str().map(str::to_string);
    let reasoning = choice["reasoning"]
        .as_str()
        .or_else(|| choice["reasoning_content"].as_str())
        .map(str::to_string);
    let tool_calls = choice["tool_calls"].as_array().map(|arr| {
        arr.iter()
            .map(|tc| crate::agent::ToolCall {
                id: tc["id"].as_str().unwrap_or_default().to_string(),
                function: crate::agent::ToolCallFunction {
                    name: tc["function"]["name"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string(),
                    arguments: tc["function"]["arguments"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string(),
                },
            })
            .collect()
    });

    let usage = parse_openai_usage(
        &data,
        started.elapsed().as_millis() as u64,
        rate_limits,
    );

    Ok(crate::agent::AgentMessage {
        role: "assistant".to_string(),
        content,
        tool_calls,
        tool_call_id: None,
        raw_content: None,
        reasoning,
        usage,
    })
}

async fn chat_anthropic(
    messages: &[crate::agent::AgentMessage],
    tools: &[ToolDefinition],
    config: &ProviderConfig,
) -> Result<crate::agent::AgentMessage, ChatError> {
    let started = Instant::now();
    let key = require_api_key(config, "Anthropic")?;
    let base = resolved_protocol_base(config);
    let url = if base.ends_with("/messages") {
        base
    } else {
        format!("{base}/messages")
    };

    let mut system_parts: Vec<String> = Vec::new();
    let mut anthropic_messages: Vec<serde_json::Value> = Vec::new();

    for msg in messages {
        match msg.role.as_str() {
            "system" => {
                if let Some(content) = &msg.content {
                    if !content.trim().is_empty() {
                        system_parts.push(content.clone());
                    }
                }
            }
            "user" => {
                anthropic_messages.push(serde_json::json!({
                    "role": "user",
                    "content": msg.content.clone().unwrap_or_default()
                }));
            }
            "assistant" => {
                if let Some(raw) = &msg.raw_content {
                    if raw.is_array() {
                        anthropic_messages.push(serde_json::json!({
                            "role": "assistant",
                            "content": raw
                        }));
                        continue;
                    }
                }
                let mut blocks: Vec<serde_json::Value> = Vec::new();
                if let Some(content) = &msg.content {
                    if !content.is_empty() {
                        blocks.push(serde_json::json!({ "type": "text", "text": content }));
                    }
                }
                if let Some(tool_calls) = &msg.tool_calls {
                    for tc in tool_calls {
                        let input: serde_json::Value =
                            serde_json::from_str(&tc.function.arguments)
                                .unwrap_or_else(|_| serde_json::json!({}));
                        blocks.push(serde_json::json!({
                            "type": "tool_use",
                            "id": tc.id,
                            "name": tc.function.name,
                            "input": input
                        }));
                    }
                }
                if blocks.is_empty() {
                    blocks.push(serde_json::json!({ "type": "text", "text": "" }));
                }
                anthropic_messages.push(serde_json::json!({
                    "role": "assistant",
                    "content": blocks
                }));
            }
            "tool" => {
                anthropic_messages.push(serde_json::json!({
                    "role": "user",
                    "content": [{
                        "type": "tool_result",
                        "tool_use_id": msg.tool_call_id.clone().unwrap_or_default(),
                        "content": msg.content.clone().unwrap_or_default()
                    }]
                }));
            }
            _ => {}
        }
    }

    let anthropic_tools: Vec<serde_json::Value> = tools
        .iter()
        .map(|t| {
            serde_json::json!({
                "name": t.name,
                "description": t.description,
                "input_schema": t.parameters
            })
        })
        .collect();

    let configured_max = config.max_output_tokens.filter(|value| *value > 0);
    let (max_tokens, thinking_payload, output_effort) =
        anthropic_thinking_plan(config, configured_max);

    let mut payload = serde_json::json!({
        "model": config.model.as_deref().unwrap_or("claude-sonnet-4-20250514"),
        "max_tokens": max_tokens,
        "messages": anthropic_messages,
    });

    if let Some(thinking) = thinking_payload {
        payload["thinking"] = thinking;
    }
    if let Some(effort) = output_effort {
        payload["output_config"] = serde_json::json!({ "effort": effort });
    }

    if !system_parts.is_empty() {
        payload["system"] = serde_json::json!(system_parts.join("\n\n"));
    }
    if !anthropic_tools.is_empty() {
        payload["tools"] = serde_json::json!(anthropic_tools);
    }

    let response = client()?
        .post(&url)
        .timeout(Duration::from_secs(120))
        .header("x-api-key", key)
        .header("anthropic-version", "2023-06-01")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Could not reach Anthropic: {e}"))?;

    if !response.status().is_success() {
        return Err(http_error(response).await);
    }
    let rate_limits = rate_limits_from_headers(response.headers());

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Anthropic response: {e}"))?;

    let mut content_text = String::new();
    let mut reasoning_text = String::new();
    let mut tool_calls: Vec<crate::agent::ToolCall> = Vec::new();

    if let Some(blocks) = data["content"].as_array() {
        for block in blocks {
            match block["type"].as_str() {
                Some("text") => {
                    if let Some(text) = block["text"].as_str() {
                        content_text.push_str(text);
                    }
                }
                Some("thinking") => {
                    if let Some(text) = block["thinking"].as_str() {
                        reasoning_text.push_str(text);
                    }
                }
                Some("tool_use") => {
                    tool_calls.push(crate::agent::ToolCall {
                        id: block["id"]
                            .as_str()
                            .unwrap_or_else(|| "anthropic_call")
                            .to_string(),
                        function: crate::agent::ToolCallFunction {
                            name: block["name"].as_str().unwrap_or_default().to_string(),
                            arguments: block["input"].to_string(),
                        },
                    });
                }
                _ => {}
            }
        }
    }

    let content = if content_text.is_empty() {
        None
    } else {
        Some(content_text)
    };
    let tool_calls = if tool_calls.is_empty() {
        None
    } else {
        Some(tool_calls)
    };
    let reasoning = if reasoning_text.trim().is_empty() {
        None
    } else {
        Some(reasoning_text)
    };
    let raw_content = if data["content"].is_array() {
        Some(data["content"].clone())
    } else {
        None
    };
    let usage = parse_anthropic_usage(
        &data,
        started.elapsed().as_millis() as u64,
        rate_limits,
    );

    Ok(crate::agent::AgentMessage {
        role: "assistant".to_string(),
        content,
        tool_calls,
        tool_call_id: None,
        raw_content,
        reasoning,
        usage,
    })
}

async fn chat_gemini(
    messages: &[crate::agent::AgentMessage],
    tools: &[ToolDefinition],
    config: &ProviderConfig,
) -> Result<crate::agent::AgentMessage, ChatError> {
    let started = Instant::now();
    let key = require_api_key(config, "Gemini")?;
    let base = resolved_protocol_base(config);
    let model = config.model.as_deref().unwrap_or("gemini-1.5-flash");
    let url = format!("{base}/v1beta/models/{model}:generateContent");

    let gemini_tools: Vec<serde_json::Value> = if !tools.is_empty() {
        let funcs: Vec<serde_json::Value> = tools
            .iter()
            .map(|t| {
                serde_json::json!({
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters
                })
            })
            .collect();
        vec![serde_json::json!({ "function_declarations": funcs })]
    } else {
        vec![]
    };

    let mut gemini_contents: Vec<serde_json::Value> = Vec::new();
    let mut system_parts: Vec<String> = Vec::new();

    for msg in messages {
        match msg.role.as_str() {
            "system" => {
                if let Some(content) = msg.content.as_deref() {
                    if !content.trim().is_empty() {
                        system_parts.push(content.to_string());
                    }
                }
            }
            "user" => {
                gemini_contents.push(serde_json::json!({
                    "role": "user",
                    "parts": [{ "text": msg.content.as_deref().unwrap_or("") }]
                }));
            }
            "assistant" => {
                if let Some(raw) = &msg.raw_content {
                    if raw.get("parts").is_some() {
                        gemini_contents.push(raw.clone());
                        continue;
                    }
                }
                let mut parts = Vec::new();
                if let Some(content) = &msg.content {
                    if !content.is_empty() {
                        parts.push(serde_json::json!({ "text": content }));
                    }
                }
                if let Some(tool_calls) = &msg.tool_calls {
                    for tc in tool_calls {
                        parts.push(serde_json::json!({
                            "functionCall": {
                                "name": tc.function.name,
                                "args": serde_json::from_str::<serde_json::Value>(&tc.function.arguments)
                                    .unwrap_or_else(|_| serde_json::json!({}))
                            }
                        }));
                    }
                }
                if parts.is_empty() {
                    parts.push(serde_json::json!({ "text": "" }));
                }
                gemini_contents.push(serde_json::json!({ "role": "model", "parts": parts }));
            }
            "tool" => {
                gemini_contents.push(serde_json::json!({
                    "role": "user",
                    "parts": [{ "text": format!("Tool Output: {}", msg.content.as_deref().unwrap_or("")) }]
                }));
            }
            _ => {}
        }
    }

    let system_instruction = if system_parts.is_empty() {
        None
    } else {
        Some(serde_json::json!({
            "parts": [{ "text": system_parts.join("\n\n") }]
        }))
    };

    let mut payload = serde_json::json!({ "contents": gemini_contents });
    if !gemini_tools.is_empty() {
        payload["tools"] = serde_json::json!(gemini_tools);
    }
    if let Some(sys) = system_instruction {
        payload["system_instruction"] = sys;
    }

    let mut generation_config = serde_json::Map::new();
    if let Some(max_tokens) = config.max_output_tokens.filter(|value| *value > 0) {
        generation_config.insert("maxOutputTokens".to_string(), serde_json::json!(max_tokens));
    }
    if let Some(thinking) = gemini_thinking_config(config) {
        generation_config.insert("thinkingConfig".to_string(), thinking);
    }
    if !generation_config.is_empty() {
        payload["generationConfig"] = serde_json::Value::Object(generation_config);
    }

    let response = client()?
        .post(&url)
        .timeout(Duration::from_secs(120))
        .header("x-goog-api-key", key)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Could not reach Gemini: {e}"))?;

    if !response.status().is_success() {
        return Err(http_error(response).await);
    }
    let rate_limits = rate_limits_from_headers(response.headers());

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Gemini response: {e}"))?;
    let candidate = &data["candidates"][0];
    let content_parts = candidate["content"]["parts"].as_array();

    let mut content_text = String::new();
    let mut reasoning_text = String::new();
    let mut tool_calls = Vec::new();

    if let Some(parts) = content_parts {
        for part in parts {
            if let Some(text) = part["text"].as_str() {
                if part["thought"].as_bool() == Some(true) {
                    reasoning_text.push_str(text);
                } else {
                    content_text.push_str(text);
                }
            }
            if let Some(func_call) = part["functionCall"].as_object() {
                tool_calls.push(crate::agent::ToolCall {
                    id: "gemini_call".to_string(),
                    function: crate::agent::ToolCallFunction {
                        name: func_call["name"]
                            .as_str()
                            .unwrap_or_default()
                            .to_string(),
                        arguments: func_call["args"].to_string(),
                    },
                });
            }
        }
    }

    let content = if content_text.is_empty() {
        None
    } else {
        Some(content_text)
    };
    let tool_calls = if tool_calls.is_empty() {
        None
    } else {
        Some(tool_calls)
    };
    let reasoning = if reasoning_text.trim().is_empty() {
        None
    } else {
        Some(reasoning_text)
    };
    let raw_content = if candidate["content"].get("parts").is_some() {
        Some(candidate["content"].clone())
    } else {
        None
    };
    let usage = parse_gemini_usage(
        &data,
        started.elapsed().as_millis() as u64,
        rate_limits,
    );

    Ok(crate::agent::AgentMessage {
        role: "assistant".to_string(),
        content,
        tool_calls,
        tool_call_id: None,
        raw_content,
        reasoning,
        usage,
    })
}

async fn chat_ollama(
    messages: &[crate::agent::AgentMessage],
    tools: &[ToolDefinition],
    config: &ProviderConfig,
) -> Result<crate::agent::AgentMessage, ChatError> {
    let started = Instant::now();
    let base = resolved_protocol_base(config);
    let url = format!("{base}/api/chat");
    let model = config.model.as_deref().unwrap_or("llama3");
    let formatted_messages = format_openai_messages(messages);
    let tools_json = tools_to_openai(tools);

    let mut payload = serde_json::json!({
        "model": model,
        "messages": formatted_messages,
        "stream": false
    });
    if !tools_json.is_empty() {
        payload["tools"] = serde_json::json!(tools_json);
    }
    if let Some(think) = ollama_think_value(config) {
        payload["think"] = think;
    }
    let mut options = serde_json::Map::new();
    if let Some(max_tokens) = config.max_output_tokens.filter(|value| *value > 0) {
        options.insert("num_predict".to_string(), serde_json::json!(max_tokens));
    }
    if let Some(context_window) = config.context_window.filter(|value| *value > 0) {
        options.insert("num_ctx".to_string(), serde_json::json!(context_window));
    }
    if !options.is_empty() {
        payload["options"] = serde_json::Value::Object(options);
    }

    let response = client()?
        .post(&url)
        .timeout(Duration::from_secs(120))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Could not reach Ollama: {e}"))?;

    if !response.status().is_success() {
        return Err(http_error(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Ollama response: {e}"))?;
    let msg = &data["message"];
    let content = msg["content"].as_str().map(str::to_string);
    let reasoning = msg["thinking"].as_str().map(str::to_string);

    let tool_calls = if let Some(calls) = msg["tool_calls"].as_array() {
        let mapped: Vec<crate::agent::ToolCall> = calls
            .iter()
            .map(|tc| {
                let args = &tc["function"]["arguments"];
                let args_str = if args.is_string() {
                    args.as_str().unwrap_or("{}").to_string()
                } else {
                    args.to_string()
                };
                crate::agent::ToolCall {
                    id: format!("call_{}", uuid::Uuid::new_v4()),
                    function: crate::agent::ToolCallFunction {
                        name: tc["function"]["name"]
                            .as_str()
                            .unwrap_or_default()
                            .to_string(),
                        arguments: args_str,
                    },
                }
            })
            .collect();
        Some(mapped)
    } else {
        None
    };

    let usage = parse_ollama_usage(
        &data,
        started.elapsed().as_millis() as u64,
        (None, None, None),
    );

    Ok(crate::agent::AgentMessage {
        role: "assistant".to_string(),
        content,
        tool_calls,
        tool_call_id: None,
        raw_content: None,
        reasoning,
        usage,
    })
}

async fn chat_inner(
    messages: &[crate::agent::AgentMessage],
    tools: &[ToolDefinition],
    config: &ProviderConfig,
) -> Result<crate::agent::AgentMessage, ChatError> {
    match protocol_for(config).as_str() {
        "openai" => chat_openai_compatible(messages, tools, config).await,
        "anthropic" => chat_anthropic(messages, tools, config).await,
        "gemini" => chat_gemini(messages, tools, config).await,
        "ollama" => chat_ollama(messages, tools, config).await,
        "mock" => {
            let last_user = messages
                .iter()
                .rev()
                .find(|m| m.role == "user")
                .and_then(|m| m.content.clone())
                .unwrap_or_default();
            Ok(crate::agent::AgentMessage {
                role: "assistant".to_string(),
                content: Some(format!("Mock AI response: {last_user}")),
                tool_calls: None,
                tool_call_id: None,
                raw_content: None,
                reasoning: None,
                usage: None,
            })
        }
        other => Err(format!(
            "Provider '{}' (protocol '{}') is not supported yet",
            config.provider, other
        )
        .into()),
    }
}

pub async fn chat(
    messages: &[crate::agent::AgentMessage],
    tools: &[ToolDefinition],
    config: &ProviderConfig,
) -> Result<crate::agent::AgentMessage, ChatError> {
    chat_inner(messages, tools, config).await
}

#[tauri::command]
pub async fn summarize_conversation(
    messages: Vec<crate::agent::AgentMessage>,
    config: ProviderConfig,
    previous_summary: Option<String>,
) -> Result<SummaryResponse, String> {
    let transcript = messages
        .iter()
        .filter(|message| {
            (message.role == "user" || message.role == "assistant")
                && !message.tool_calls.as_ref().map(|calls| !calls.is_empty()).unwrap_or(false)
        })
        .map(|message| {
            let speaker = if message.role == "user" { "User" } else { "Assistant" };
            format!("{speaker}: {}", message.content.as_deref().unwrap_or("").trim())
        })
        .filter(|line| !line.ends_with(": "))
        .collect::<Vec<_>>()
        .join("\n\n");

    if transcript.trim().is_empty() {
        return Err("No conversation content to summarize.".to_string());
    }

    let system_prompt = "You summarize earlier parts of a conversation between a user and an AI assistant inside DataTeX, a LaTeX editor. Preserve the user's goals, decisions, important LaTeX or code details, file names, constraints, and unresolved questions. Be concise but complete. Write in the main language used by the user. Return only the summary, without a preamble or markdown heading.";

    let mut user_prompt = String::new();
    if let Some(previous) = previous_summary
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        user_prompt.push_str("Existing summary of even earlier messages:\n");
        user_prompt.push_str(previous);
        user_prompt.push_str("\n\nNew messages to merge into the summary:\n");
    } else {
        user_prompt.push_str("Conversation messages to summarize:\n");
    }
    user_prompt.push_str(&transcript);

    let summary_messages = vec![
        crate::agent::AgentMessage {
            role: "system".to_string(),
            content: Some(system_prompt.to_string()),
            tool_calls: None,
            tool_call_id: None,
            raw_content: None,
            reasoning: None,
            usage: None,
        },
        crate::agent::AgentMessage {
            role: "user".to_string(),
            content: Some(user_prompt),
            tool_calls: None,
            tool_call_id: None,
            raw_content: None,
            reasoning: None,
            usage: None,
        },
    ];

    let mut summary_config = config;
    summary_config.effort = None;
    summary_config.reasoning_effort = None;
    summary_config.thinking_level = None;
    summary_config.thinking = None;
    summary_config.thinking_budget = None;
    summary_config.max_output_tokens = Some(
        summary_config
            .max_output_tokens
            .filter(|value| *value > 0)
            .unwrap_or(2048),
    );

    let response = chat(&summary_messages, &[], &summary_config)
        .await
        .map_err(|error| error.to_string())?;
    let summary = response
        .content
        .unwrap_or_default()
        .trim()
        .to_string();
    if summary.is_empty() {
        return Err("Provider returned an empty summary.".to_string());
    }

    Ok(SummaryResponse {
        summary,
        usage: response.usage,
    })
}

fn json_f64(value: &serde_json::Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.trim().parse::<f64>().ok()))
}

#[tauri::command]
pub async fn get_provider_quota(config: ProviderConfig) -> Result<ProviderQuota, String> {
    if protocol_for(&config) != "openai" {
        return Ok(ProviderQuota {
            available: false,
            kind: "none".to_string(),
            ..ProviderQuota::default()
        });
    }

    match config.provider.as_str() {
        "openrouter" => {
            let key = require_api_key(&config, "OpenRouter")?;
            let response = client()?
                .get("https://openrouter.ai/api/v1/credits")
                .timeout(Duration::from_secs(20))
                .bearer_auth(key)
                .send()
                .await
                .map_err(|e| format!("Could not fetch OpenRouter credits: {e}"))?;

            if !response.status().is_success() {
                let detail = error_body(response).await;
                return Ok(ProviderQuota {
                    available: false,
                    kind: "none".to_string(),
                    message: Some(format!("Could not fetch OpenRouter credits: {detail}")),
                    ..ProviderQuota::default()
                });
            }

            let data: serde_json::Value = response
                .json()
                .await
                .map_err(|e| format!("Invalid OpenRouter credits response: {e}"))?;
            let total = json_f64(&data["data"]["total_credits"])
                .or_else(|| json_f64(&data["total_credits"]));
            let used = json_f64(&data["data"]["total_usage"])
                .or_else(|| json_f64(&data["total_usage"]));
            let balance = match (total, used) {
                (Some(total), Some(used)) => Some(total - used),
                _ => None,
            };
            Ok(ProviderQuota {
                available: balance.is_some(),
                kind: "credits".to_string(),
                balance,
                currency: Some("USD".to_string()),
                total,
                used,
                message: None,
            })
        }
        "deepseek" => {
            let key = require_api_key(&config, "DeepSeek")?;
            let base = resolved_protocol_base(&config);
            let root = base.strip_suffix("/v1").unwrap_or(&base);
            let url = format!("{root}/user/balance");
            let response = client()?
                .get(&url)
                .timeout(Duration::from_secs(20))
                .bearer_auth(key)
                .send()
                .await
                .map_err(|e| format!("Could not fetch DeepSeek balance: {e}"))?;

            if !response.status().is_success() {
                let detail = error_body(response).await;
                return Ok(ProviderQuota {
                    available: false,
                    kind: "none".to_string(),
                    message: Some(format!("Could not fetch DeepSeek balance: {detail}")),
                    ..ProviderQuota::default()
                });
            }

            let data: serde_json::Value = response
                .json()
                .await
                .map_err(|e| format!("Invalid DeepSeek balance response: {e}"))?;
            let first = &data["balance_infos"][0];
            let balance = json_f64(&first["total_balance"]);
            let currency = first["currency"].as_str().map(str::to_string);
            Ok(ProviderQuota {
                available: balance.is_some(),
                kind: "balance".to_string(),
                balance,
                currency,
                total: None,
                used: None,
                message: None,
            })
        }
        _ => Ok(ProviderQuota {
            available: false,
            kind: "none".to_string(),
            message: None,
            ..ProviderQuota::default()
        }),
    }
}

fn explicit_embedding_model(config: &ProviderConfig) -> Option<String> {
    config
        .embedding_model
        .as_deref()
        .map(str::trim)
        .filter(|model| !model.is_empty())
        .map(str::to_string)
}

fn openai_embedding_model(config: &ProviderConfig) -> String {
    if let Some(model) = explicit_embedding_model(config) {
        return model;
    }
    if config.provider == "openai" {
        return "text-embedding-3-small".to_string();
    }
    config
        .model
        .as_deref()
        .map(str::trim)
        .filter(|model| !model.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| "text-embedding-3-small".to_string())
}

async fn embedding_openai(
    text: &str,
    config: &ProviderConfig,
) -> Result<Vec<f32>, String> {
    let key = resolve_api_key(config)?;
    if key.is_none() && !allows_missing_key(config) {
        return Err("Provider API key is missing. Add it in AI Settings.".to_string());
    }
    let base = resolved_protocol_base(config);
    let url = format!("{base}/embeddings");
    let embedding_model = openai_embedding_model(config);
    let mut request =
        client()?
            .post(&url)
            .timeout(Duration::from_secs(60))
            .json(&serde_json::json!({
                "input": text,
                "model": embedding_model
            }));
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Could not reach provider embeddings endpoint: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid embeddings response: {e}"))?;
    data["data"][0]["embedding"]
        .as_array()
        .ok_or_else(|| "Failed to parse embedding".to_string())?
        .iter()
        .map(|v| {
            v.as_f64()
                .map(|n| n as f32)
                .ok_or_else(|| "Invalid embedding value".to_string())
        })
        .collect()
}

async fn embedding_gemini(text: &str, config: &ProviderConfig) -> Result<Vec<f32>, String> {
    let key = require_api_key(config, "Gemini")?;
    let base = resolved_protocol_base(config);
    let model = explicit_embedding_model(config).unwrap_or_else(|| "text-embedding-004".to_string());
    let url = format!("{base}/v1beta/models/{model}:embedContent");
    let response = client()?
        .post(&url)
        .timeout(Duration::from_secs(60))
        .header("x-goog-api-key", key)
        .json(&serde_json::json!({
            "content": { "parts": [{ "text": text }] }
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Gemini embeddings endpoint: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Gemini embeddings response: {e}"))?;
    data["embedding"]["values"]
        .as_array()
        .ok_or_else(|| "Failed to parse embedding".to_string())?
        .iter()
        .map(|v| {
            v.as_f64()
                .map(|n| n as f32)
                .ok_or_else(|| "Invalid embedding value".to_string())
        })
        .collect()
}

async fn embedding_ollama(text: &str, config: &ProviderConfig) -> Result<Vec<f32>, String> {
    let base = resolved_protocol_base(config);
    let url = format!("{base}/api/embeddings");
    let model = explicit_embedding_model(config)
        .or_else(|| {
            config
                .model
                .as_deref()
                .map(str::trim)
                .filter(|model| !model.is_empty())
                .map(str::to_string)
        })
        .unwrap_or_else(|| "nomic-embed-text".to_string());
    let response = client()?
        .post(&url)
        .timeout(Duration::from_secs(60))
        .json(&serde_json::json!({ "model": model, "prompt": text }))
        .send()
        .await
        .map_err(|e| format!("Could not reach Ollama embeddings endpoint: {e}"))?;

    if !response.status().is_success() {
        return Err(error_body(response).await);
    }

    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Invalid Ollama embeddings response: {e}"))?;
    data["embedding"]
        .as_array()
        .ok_or_else(|| "Failed to parse embedding".to_string())?
        .iter()
        .map(|v| {
            v.as_f64()
                .map(|n| n as f32)
                .ok_or_else(|| "Invalid embedding value".to_string())
        })
        .collect()
}

pub async fn get_embedding(
    text: &str,
    config: &ProviderConfig,
) -> Result<Vec<f32>, Box<dyn Error>> {
    let result = match protocol_for(config).as_str() {
        "openai" => embedding_openai(text, config).await,
        "gemini" => embedding_gemini(text, config).await,
        "ollama" => embedding_ollama(text, config).await,
        "anthropic" => Err(
            "Anthropic does not provide an embeddings endpoint. Select an OpenAI, Gemini or Ollama provider for knowledge indexing."
                .to_string(),
        ),
        "mock" => Ok(Vec::new()),
        other => Err(format!("Embeddings are not supported for protocol '{other}'.")),
    };
    result.map_err(|e| -> Box<dyn Error> { e.into() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn provider_requests_reuse_connections() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/models", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let mut connections = 0;
            loop {
                let (socket, _) = listener.accept().await.unwrap();
                connections += 1;
                let mut stream = BufReader::new(socket);
                let mut line = String::new();
                loop {
                    line.clear();
                    if stream.read_line(&mut line).await.unwrap() == 0 {
                        break;
                    }
                    if line == "\r\n" {
                        let body = connections.to_string();
                        let reply = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}",
                            body.len()
                        );
                        stream.write_all(reply.as_bytes()).await.unwrap();
                    }
                }
            }
        });
        let mut last = String::new();
        for _ in 0..8 {
            last = client()
                .unwrap()
                .get(&url)
                .timeout(Duration::from_secs(20))
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap();
        }
        server.abort();
        let _ = server.await;
        assert_eq!(last, "1");
    }

    fn test_config(provider: &str) -> ProviderConfig {
        ProviderConfig {
            provider: provider.to_string(),
            protocol: None,
            api_key: None,
            model: None,
            embedding_model: None,
            url: None,
            effort: None,
            reasoning_effort: None,
            thinking_level: None,
            thinking: None,
            thinking_budget: None,
            max_output_tokens: None,
            context_window: None,
        }
    }

    #[test]
    fn perplexity_rejects_tool_payloads() {
        assert!(!provider_supports_tools(&test_config("perplexity")));
        assert!(provider_supports_tools(&test_config("openai")));
        assert!(provider_supports_tools(&test_config("cerebras")));
    }

    #[test]
    fn embedding_model_resolution_prefers_explicit_then_provider_defaults() {
        let mut config = test_config("openai");
        assert_eq!(openai_embedding_model(&config), "text-embedding-3-small");
        config.embedding_model = Some("custom-embed".to_string());
        assert_eq!(openai_embedding_model(&config), "custom-embed");

        let mut local = test_config("lmstudio");
        local.model = Some("text-embedding-nomic-embed-text-v1.5".to_string());
        assert_eq!(openai_embedding_model(&local), "text-embedding-nomic-embed-text-v1.5");
        local.embedding_model = Some("nomic-embed".to_string());
        assert_eq!(openai_embedding_model(&local), "nomic-embed");
    }

    #[test]
    fn openai_reasoning_effort_levels() {
        let mut config = test_config("openai");
        config.effort = Some("xhigh".to_string());
        config.reasoning_effort = Some("xhigh".to_string());
        config.thinking = Some(true);
        let mut payload = serde_json::json!({});
        assert!(apply_openai_reasoning(&mut payload, &config));
        assert_eq!(payload["reasoning_effort"], "xhigh");

        // Explicit "none" disables reasoning on models that support it.
        let mut off = test_config("openai");
        off.reasoning_effort = Some("none".to_string());
        off.thinking = Some(false);
        let mut payload = serde_json::json!({});
        assert!(apply_openai_reasoning(&mut payload, &off));
        assert_eq!(payload["reasoning_effort"], "none");

        // Legacy config with only canonical effort still works.
        let mut legacy = test_config("openai");
        legacy.effort = Some("high".to_string());
        let mut payload = serde_json::json!({});
        assert!(apply_openai_reasoning(&mut payload, &legacy));
        assert_eq!(payload["reasoning_effort"], "high");
    }

    #[test]
    fn openrouter_reasoning_effort_and_disable() {
        let mut config = test_config("openrouter");
        config.effort = Some("minimal".to_string());
        config.reasoning_effort = Some("minimal".to_string());
        config.thinking = Some(true);
        let mut payload = serde_json::json!({});
        assert!(apply_openai_reasoning(&mut payload, &config));
        assert_eq!(payload["reasoning"]["effort"], "minimal");

        let mut off = test_config("openrouter");
        off.thinking = Some(false);
        let mut payload = serde_json::json!({});
        assert!(apply_openai_reasoning(&mut payload, &off));
        assert_eq!(payload["reasoning"]["enabled"], false);
    }

    #[test]
    fn gemini_thinking_levels_and_budgets() {
        let mut level = test_config("gemini");
        level.thinking = Some(true);
        level.thinking_level = Some("high".to_string());
        let config = gemini_thinking_config(&level).unwrap();
        assert_eq!(config["thinkingLevel"], "high");
        assert_eq!(config["includeThoughts"], true);

        let mut off = test_config("gemini");
        off.thinking = Some(false);
        let config = gemini_thinking_config(&off).unwrap();
        assert_eq!(config["thinkingBudget"], 0);
        assert_eq!(config["includeThoughts"], false);

        let mut budget = test_config("gemini");
        budget.effort = Some("medium".to_string());
        budget.thinking = Some(true);
        budget.thinking_budget = Some(2048);
        let config = gemini_thinking_config(&budget).unwrap();
        assert_eq!(config["thinkingBudget"], 2048);

        let mut mapped = test_config("gemini");
        mapped.effort = Some("high".to_string());
        mapped.thinking = Some(true);
        let config = gemini_thinking_config(&mapped).unwrap();
        assert_eq!(config["thinkingBudget"], 8192);
    }

    #[test]
    fn ollama_think_modes() {
        let mut effort = test_config("ollama");
        effort.reasoning_effort = Some("low".to_string());
        effort.thinking = Some(true);
        assert_eq!(ollama_think_value(&effort), Some(serde_json::json!("low")));

        let mut off = test_config("ollama");
        off.thinking = Some(false);
        assert_eq!(ollama_think_value(&off), Some(serde_json::json!(false)));

        let mut on = test_config("ollama");
        on.thinking = Some(true);
        assert_eq!(ollama_think_value(&on), Some(serde_json::json!(true)));

        let auto = test_config("ollama");
        assert_eq!(ollama_think_value(&auto), None);
    }

    #[test]
    fn anthropic_effort_adaptive_and_budget_modes() {
        let mut native = test_config("anthropic");
        native.effort = Some("high".to_string());
        native.reasoning_effort = Some("high".to_string());
        native.thinking = Some(true);
        let (max_tokens, thinking, output_effort) =
            anthropic_thinking_plan(&native, Some(4096));
        assert_eq!(max_tokens, 4096);
        assert_eq!(thinking.unwrap()["type"], "adaptive");
        assert_eq!(output_effort.as_deref(), Some("high"));

        let mut budget = test_config("anthropic");
        budget.effort = Some("high".to_string());
        budget.thinking = Some(true);
        let (max_tokens, thinking, output_effort) =
            anthropic_thinking_plan(&budget, Some(4096));
        assert_eq!(max_tokens, 9216);
        assert_eq!(thinking.unwrap()["budget_tokens"], 8192);
        assert!(output_effort.is_none());

        let mut off = test_config("anthropic");
        off.effort = Some("off".to_string());
        off.thinking = Some(false);
        let (max_tokens, thinking, output_effort) =
            anthropic_thinking_plan(&off, Some(4096));
        assert_eq!(max_tokens, 4096);
        assert!(thinking.is_none());
        assert!(output_effort.is_none());
    }

    #[test]
    fn chat_error_classifies_retryable_failures() {
        let rate_limited = ChatError::new("HTTP 429 Too Many Requests: slow down");
        assert_eq!(rate_limited.status, Some(429));
        assert!(rate_limited.retryable);

        let timeout = ChatError::new("HTTP 408 Request Timeout");
        assert!(timeout.retryable);

        for status in [500u16, 502, 503, 504, 529] {
            let error = ChatError::new(format!("HTTP {status}: upstream error"));
            assert_eq!(error.status, Some(status));
            assert!(error.retryable, "status {status}");
        }

        let network = ChatError::new("Could not reach provider: connection reset by peer");
        assert!(network.retryable);

        let malformed = ChatError::new("Invalid provider response: error decoding response body");
        assert!(malformed.retryable);
    }

    #[test]
    fn chat_error_does_not_retry_permanent_failures() {
        for message in [
            "HTTP 400 Bad Request: invalid request",
            "HTTP 401 Unauthorized",
            "HTTP 403 Forbidden",
            "HTTP 404 Not Found",
            "Provider API key is missing. Add it in AI Settings.",
            "Provider 'x' (protocol 'x') is not supported yet",
            "context length exceeded",
        ] {
            let error = ChatError::new(message);
            assert!(!error.retryable, "{message}");
        }
    }

    #[test]
    fn retry_after_header_parsing() {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert("retry-after", "3".parse().unwrap());
        assert_eq!(parse_retry_after_ms(&headers), Some(3000));

        headers.insert("retry-after", "1.5".parse().unwrap());
        assert_eq!(parse_retry_after_ms(&headers), Some(1500));

        headers.insert("retry-after-ms", "250".parse().unwrap());
        assert_eq!(parse_retry_after_ms(&headers), Some(250));
    }
}
