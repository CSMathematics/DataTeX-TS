use directories::ProjectDirs;
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tempfile::NamedTempFile;

fn preferences_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

fn preferences_path() -> Result<PathBuf, String> {
    ProjectDirs::from("", "", "datatex")
        .map(|dirs| dirs.config_dir().join("preferences.json"))
        .ok_or_else(|| "Could not determine configuration directory".to_string())
}

fn read_preferences_file(path: &Path) -> Result<Option<BTreeMap<String, String>>, String> {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<BTreeMap<String, String>>(&raw)
            .map(Some)
            .map_err(|error| {
                format!(
                    "Failed to parse shared preferences at {:?}: {}",
                    path, error
                )
            }),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!(
            "Failed to read shared preferences at {:?}: {}",
            path, error
        )),
    }
}

fn write_preferences_file(path: &Path, entries: &BTreeMap<String, String>) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Preferences path {:?} has no parent directory", path))?;
    fs::create_dir_all(parent).map_err(|error| {
        format!(
            "Failed to create preferences directory {:?}: {}",
            parent, error
        )
    })?;

    let payload = serde_json::to_vec(entries)
        .map_err(|error| format!("Failed to serialize shared preferences: {}", error))?;
    let mut temp = NamedTempFile::new_in(parent).map_err(|error| {
        format!(
            "Failed to create temporary preferences file in {:?}: {}",
            parent, error
        )
    })?;
    temp.write_all(&payload)
        .map_err(|error| format!("Failed to write temporary preferences file: {}", error))?;
    temp.as_file()
        .sync_all()
        .map_err(|error| format!("Failed to sync temporary preferences file: {}", error))?;
    temp.persist(path).map_err(|error| {
        format!(
            "Failed to replace shared preferences at {:?}: {}",
            path, error.error
        )
    })?;
    Ok(())
}

fn patch_preferences_file(
    path: &Path,
    set: BTreeMap<String, String>,
    remove: Vec<String>,
    clear: bool,
) -> Result<(), String> {
    let _guard = preferences_lock()
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let mut entries = if clear {
        BTreeMap::new()
    } else {
        read_preferences_file(path)?.unwrap_or_default()
    };
    for key in remove {
        entries.remove(&key);
    }
    for (key, value) in set {
        entries.insert(key, value);
    }
    write_preferences_file(path, &entries)
}

#[tauri::command]
pub async fn load_shared_preferences_cmd() -> Result<Option<BTreeMap<String, String>>, String> {
    tokio::task::spawn_blocking(|| {
        let _guard = preferences_lock()
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let path = preferences_path()?;
        read_preferences_file(&path)
    })
    .await
    .map_err(|error| format!("Failed to load shared preferences: {}", error))?
}

#[tauri::command]
pub async fn patch_shared_preferences_cmd(
    set: BTreeMap<String, String>,
    remove: Vec<String>,
    clear: bool,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let path = preferences_path()?;
        patch_preferences_file(&path, set, remove, clear)
    })
    .await
    .map_err(|error| format!("Failed to save shared preferences: {}", error))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_returns_none_and_patch_creates_updates_removes_and_clears() {
        let dir = std::env::temp_dir().join(format!("datatex-prefs-test-{}", uuid::Uuid::new_v4()));
        let path = dir.join("preferences.json");

        assert_eq!(read_preferences_file(&path).unwrap(), None);

        let mut initial = BTreeMap::new();
        initial.insert("recentProjects".into(), "[\"/a\"]".into());
        initial.insert("app-settings-store".into(), "{\"k\":1}".into());
        patch_preferences_file(&path, initial, vec![], false).unwrap();

        let mut update = BTreeMap::new();
        update.insert("recentProjects".into(), "[\"/a\",\"/b\"]".into());
        patch_preferences_file(&path, update, vec!["app-settings-store".into()], false).unwrap();

        let loaded = read_preferences_file(&path).unwrap().unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded.get("recentProjects").map(String::as_str), Some("[\"/a\",\"/b\"]"));

        patch_preferences_file(&path, BTreeMap::new(), vec![], true).unwrap();
        assert_eq!(read_preferences_file(&path).unwrap(), Some(BTreeMap::new()));

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn corrupt_file_returns_error_instead_of_overwriting() {
        let dir = std::env::temp_dir().join(format!("datatex-prefs-corrupt-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("preferences.json");
        fs::write(&path, "{not valid json").unwrap();

        assert!(read_preferences_file(&path).is_err());
        let mut update = BTreeMap::new();
        update.insert("k".into(), "v".into());
        assert!(patch_preferences_file(&path, update, vec![], false).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "{not valid json");

        fs::remove_dir_all(&dir).ok();
    }
}
