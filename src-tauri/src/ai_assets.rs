use directories::{BaseDirs, ProjectDirs};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 2000;
const MAX_FILE_BYTES: u64 = 512 * 1024;

/// Project folders scanned for skills and commands, in priority order.
const PROJECT_SKILL_BASES: &[&str] = &[
    ".agents",
    ".claude",
    ".codex",
    ".opencode",
    ".gemini",
];

/// Home-relative folders scanned for global skills and commands, in priority order.
const GLOBAL_SKILL_BASES: &[&str] = &[
    ".agents",
    ".claude",
    ".codex",
    ".opencode",
    ".config/opencode",
    ".gemini",
    ".gemini/antigravity",
    ".gemini/antigravity-ide",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssetFile {
    pub path: String,
    pub scope: String,
    pub source_root: String,
    pub kind: String,
    pub raw: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssetDuplicate {
    pub path: String,
    pub kept_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssetListing {
    pub files: Vec<AiAssetFile>,
    pub duplicates: Vec<AiAssetDuplicate>,
    pub global_root: String,
    pub project_roots: Vec<String>,
}

fn global_assets_root() -> Option<PathBuf> {
    ProjectDirs::from("", "", "datatex").map(|dirs| dirs.config_dir().to_path_buf())
}

fn home_dir() -> Option<PathBuf> {
    BaseDirs::new().map(|dirs| dirs.home_dir().to_path_buf())
}

fn join_relative(base: &Path, relative: &str) -> PathBuf {
    relative
        .split('/')
        .fold(base.to_path_buf(), |path, part| path.join(part))
}

/// Follows symlinks: a symlinked skill folder or SKILL.md is a real skill.
fn is_dir(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false)
}

fn is_file(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.is_file()).unwrap_or(false)
}

#[derive(Default)]
struct AssetScan {
    files: Vec<AiAssetFile>,
    duplicates: Vec<AiAssetDuplicate>,
    seen: HashMap<PathBuf, String>,
}

impl AssetScan {
    fn push_file(&mut self, path: &Path, kind: &str, scope: &str, source_root: &Path) -> bool {
        if self.files.len() >= MAX_FILES {
            return false;
        }
        let metadata = match fs::metadata(path) {
            Ok(metadata) => metadata,
            Err(_) => return true,
        };
        if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES {
            return true;
        }
        let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        if let Some(kept_path) = self.seen.get(&canonical) {
            self.duplicates.push(AiAssetDuplicate {
                path: path.to_string_lossy().to_string(),
                kept_path: kept_path.clone(),
            });
            return true;
        }
        let raw = match fs::read_to_string(path) {
            Ok(raw) => raw,
            Err(_) => return true,
        };
        let path_string = path.to_string_lossy().to_string();
        self.seen.insert(canonical, path_string.clone());
        self.files.push(AiAssetFile {
            path: path_string,
            scope: scope.to_string(),
            source_root: source_root.to_string_lossy().to_string(),
            kind: kind.to_string(),
            raw,
        });
        true
    }

    /// Scans `<skills_dir>/<name>/SKILL.md` and one nested level
    /// (for example `~/.codex/skills/.system/<name>/SKILL.md`).
    fn scan_skills_dir(&mut self, skills_dir: &Path, scope: &str, source_root: &Path) -> bool {
        let entries = match fs::read_dir(skills_dir) {
            Ok(entries) => entries,
            Err(_) => return true,
        };
        let mut dirs: Vec<PathBuf> = entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| is_dir(path))
            .collect();
        dirs.sort();
        let mut seen_dirs: HashSet<PathBuf> = HashSet::new();

        for dir in dirs {
            let canonical_dir = fs::canonicalize(&dir).unwrap_or_else(|_| dir.clone());
            if !seen_dirs.insert(canonical_dir) {
                continue;
            }
            let skill = dir.join("SKILL.md");
            if is_file(&skill) {
                if !self.push_file(&skill, "skill", scope, source_root) {
                    return false;
                }
                continue;
            }
            if let Ok(nested) = fs::read_dir(&dir) {
                let mut nested_dirs: Vec<PathBuf> = nested
                    .flatten()
                    .map(|entry| entry.path())
                    .filter(|path| is_dir(path))
                    .collect();
                nested_dirs.sort();
                for sub in nested_dirs {
                    let canonical_sub = fs::canonicalize(&sub).unwrap_or_else(|_| sub.clone());
                    if !seen_dirs.insert(canonical_sub) {
                        continue;
                    }
                    let nested_skill = sub.join("SKILL.md");
                    if is_file(&nested_skill)
                        && !self.push_file(&nested_skill, "skill", scope, source_root)
                    {
                        return false;
                    }
                }
            }
        }
        true
    }

    /// Scans `<base>/skills/<name>/SKILL.md` and `<base>/commands/<name>.md`.
    fn scan_asset_base(&mut self, base: &Path, scope: &str, source_root: &Path) -> bool {
        if !self.scan_skills_dir(&base.join("skills"), scope, source_root) {
            return false;
        }

        let commands_dir = base.join("commands");
        if let Ok(entries) = fs::read_dir(&commands_dir) {
            let mut files: Vec<PathBuf> = entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| {
                    path.extension()
                        .and_then(|ext| ext.to_str())
                        .map(|ext| ext.eq_ignore_ascii_case("md"))
                        .unwrap_or(false)
                })
                .collect();
            files.sort();
            for file in files {
                if !self.push_file(&file, "command", scope, source_root) {
                    return false;
                }
            }
        }
        true
    }
}

#[tauri::command]
pub fn list_ai_asset_files_cmd(project_roots: Vec<String>) -> Result<AiAssetListing, String> {
    let mut scan = AssetScan::default();
    let mut normalized_projects: Vec<PathBuf> = Vec::new();

    for raw_root in project_roots {
        let trimmed = raw_root.trim();
        if trimmed.is_empty() {
            continue;
        }
        let root = PathBuf::from(trimmed);
        if normalized_projects.iter().any(|existing| existing == &root) {
            continue;
        }
        normalized_projects.push(root.clone());
        let canonical = fs::canonicalize(&root).unwrap_or(root);
        if is_dir(&canonical) {
            for tool_dir in PROJECT_SKILL_BASES {
                let base = canonical.join(tool_dir);
                if is_dir(&base) && !scan.scan_asset_base(&base, "project", &canonical) {
                    break;
                }
            }
        }
    }

    let global_root = global_assets_root();
    let global_root_string = global_root
        .as_ref()
        .map(|path| path.to_string_lossy().to_string())
        .unwrap_or_default();
    if let Some(ref root) = global_root {
        if is_dir(root) && !scan.scan_asset_base(root, "global", root) {
            // File limit reached; stop scanning more roots.
        }
    }

    if let Some(home) = home_dir() {
        for relative in GLOBAL_SKILL_BASES {
            let base = join_relative(&home, relative);
            if is_dir(&base) && !scan.scan_asset_base(&base, "global", &base) {
                break;
            }
        }
    }

    Ok(AiAssetListing {
        files: scan.files,
        duplicates: scan.duplicates,
        global_root: global_root_string,
        project_roots: normalized_projects
            .iter()
            .map(|path| path.to_string_lossy().to_string())
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root() -> PathBuf {
        std::env::temp_dir().join(format!("datatex-ai-assets-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn scans_project_skills_and_commands() {
        let root = temp_root();
        let skill_dir = root.join(".agents/skills/table-builder");
        let commands_dir = root.join(".agents/commands");
        fs::create_dir_all(&skill_dir).expect("create skill dir");
        fs::create_dir_all(&commands_dir).expect("create commands dir");
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: table-builder\ndescription: Tables\n---\nBuild tables.",
        )
        .expect("write skill");
        fs::write(
            commands_dir.join("explain.md"),
            "---\ndescription: Explain\n---\nExplain $ARGUMENTS",
        )
        .expect("write command");

        let mut scan = AssetScan::default();
        assert!(scan.scan_asset_base(&root.join(".agents"), "project", &root));
        assert_eq!(scan.files.len(), 2);
        assert_eq!(scan.files[0].kind, "skill");
        assert!(scan.files[0].path.ends_with("skills/table-builder/SKILL.md"));
        assert_eq!(scan.files[1].kind, "command");
        assert!(scan.files[1].path.ends_with("commands/explain.md"));
        assert!(scan.duplicates.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn scans_nested_system_skills_and_reports_duplicates() {
        let root = temp_root();
        let skill_dir = root.join("skills/.system/review-agent");
        fs::create_dir_all(&skill_dir).expect("create skill dir");
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: review-agent\n---\nReview code.",
        )
        .expect("write skill");

        let mut scan = AssetScan::default();
        assert!(scan.scan_skills_dir(&root.join("skills"), "global", &root));
        assert_eq!(scan.files.len(), 1);
        assert!(scan.files[0]
            .path
            .ends_with("skills/.system/review-agent/SKILL.md"));
        assert!(scan.files[0].raw.contains("Review code."));
        assert!(scan.duplicates.is_empty());

        // The same file reached through another root is a duplicate.
        assert!(scan.scan_asset_base(&root, "global", &root));
        assert_eq!(scan.files.len(), 1);
        assert_eq!(scan.duplicates.len(), 1);
        assert!(scan.duplicates[0]
            .path
            .ends_with("skills/.system/review-agent/SKILL.md"));

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn follows_symlinked_skill_directories() {
        let root = temp_root();
        let real = root.join("real/claude-skill");
        fs::create_dir_all(&real).expect("create real skill");
        fs::write(
            real.join("SKILL.md"),
            "---\nname: claude-skill\n---\nLinked body.",
        )
        .expect("write skill");
        let skills = root.join("skills");
        fs::create_dir_all(&skills).expect("create skills dir");
        std::os::unix::fs::symlink(&real, skills.join("claude-skill")).expect("symlink");

        let mut scan = AssetScan::default();
        assert!(scan.scan_skills_dir(&skills, "global", &root));
        assert_eq!(scan.files.len(), 1);
        assert!(scan.files[0].path.ends_with("skills/claude-skill/SKILL.md"));
        assert!(scan.files[0].raw.contains("Linked body."));

        let _ = fs::remove_dir_all(&root);
    }

}
