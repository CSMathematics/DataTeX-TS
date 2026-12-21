use keyring::{Entry, Error as KeyringError};
use std::collections::HashMap;

const KEYCHAIN_SERVICE: &str = "com.datatex.ai";

fn provider_entry(provider_id: &str) -> Result<Entry, String> {
    let id = provider_id.trim();
    if id.is_empty() {
        return Err("Provider id is required.".to_string());
    }
    Entry::new(KEYCHAIN_SERVICE, &format!("provider:{id}"))
        .map_err(|e| format!("OS keychain is unavailable: {e}"))
}

pub fn save_provider_key_value(provider_id: &str, api_key: &str) -> Result<(), String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("API key cannot be empty.".to_string());
    }
    provider_entry(provider_id)?
        .set_password(key)
        .map_err(|e| format!("Could not save API key in OS keychain: {e}"))
}

pub fn get_provider_key_value(provider_id: &str) -> Result<Option<String>, String> {
    match provider_entry(provider_id)?.get_password() {
        Ok(key) if !key.trim().is_empty() => Ok(Some(key)),
        Ok(_) => Ok(None),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read API key from OS keychain: {e}")),
    }
}

pub fn delete_provider_key_value(provider_id: &str) -> Result<(), String> {
    match provider_entry(provider_id)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove API key from OS keychain: {e}")),
    }
}

#[tauri::command]
pub fn save_provider_key(provider_id: String, api_key: String) -> Result<(), String> {
    save_provider_key_value(&provider_id, &api_key)
}

#[tauri::command]
pub fn has_provider_key(provider_id: String) -> Result<bool, String> {
    Ok(get_provider_key_value(&provider_id)?.is_some())
}

#[tauri::command]
pub async fn provider_key_statuses(
    provider_ids: Vec<String>,
) -> Result<HashMap<String, bool>, String> {
    // Keyring reads can block on the OS, so run them off the async runtime.
    // Stop on the first keyring error and return the partial map; the UI then
    // marks the keychain as unavailable.
    tokio::task::spawn_blocking(move || {
        let mut statuses = HashMap::new();
        for id in provider_ids {
            let Ok(key) = get_provider_key_value(&id) else {
                break;
            };
            statuses.insert(id, key.is_some());
        }
        statuses
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_provider_key(provider_id: String) -> Result<(), String> {
    delete_provider_key_value(&provider_id)
}
