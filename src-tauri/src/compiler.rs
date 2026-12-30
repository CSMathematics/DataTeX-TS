#![allow(dead_code)]

use std::collections::{HashMap, VecDeque};
use std::env;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

pub(crate) const GRACEFUL_STOP_TIMEOUT: Duration = Duration::from_millis(750);
pub(crate) const FORCE_STOP_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ProcessToken {
    pid: u32,
    generation: u64,
}

#[derive(Default)]
struct ProcessLifecycle {
    pid: Option<u32>,
    generation: u64,
    finished: bool,
}

#[derive(Default)]
struct ProcessSignal {
    lifecycle: Mutex<ProcessLifecycle>,
    changed: Condvar,
}

struct ActiveCompilation {
    cancellation_requested: bool,
    signal: Arc<ProcessSignal>,
}

#[derive(Clone, Default)]
pub struct CompilationManager {
    active: Arc<Mutex<HashMap<String, ActiveCompilation>>>,
    pending_cancellations: Arc<Mutex<VecDeque<String>>>,
}

const MAX_PENDING_CANCELLATIONS: usize = 256;

/// RAII registration for a compilation request. Dropping it always removes the
/// request from the registry and wakes a concurrent stop command.
pub struct CompilationPermit {
    id: String,
    manager: CompilationManager,
    signal: Arc<ProcessSignal>,
}

impl CompilationManager {
    pub fn begin(&self, id: String) -> Result<CompilationPermit, String> {
        let signal = Arc::new(ProcessSignal::default());
        let mut active = lock_unpoisoned(&self.active);
        if active.contains_key(&id) {
            return Err(format!("Compilation request '{}' is already active", id));
        }
        // `stop_compile` and the compile command travel over independent async
        // IPC calls. Remember a narrowly bounded early stop so it cannot race
        // registration and let a superseded job spawn afterwards.
        let mut pending_cancellations = lock_unpoisoned(&self.pending_cancellations);
        if let Some(index) = pending_cancellations
            .iter()
            .position(|pending| pending == &id)
        {
            pending_cancellations.remove(index);
            return Err("Compilation stopped by user".to_string());
        }
        active.insert(
            id.clone(),
            ActiveCompilation {
                cancellation_requested: false,
                signal: Arc::clone(&signal),
            },
        );
        drop(active);

        Ok(CompilationPermit {
            id,
            manager: self.clone(),
            signal,
        })
    }

    /// Request termination of a compilation. This is idempotent: a request that
    /// has just completed is treated as already stopped.
    pub fn stop(&self, id: &str) -> Result<(), String> {
        let (process, signal) = {
            let mut active = lock_unpoisoned(&self.active);
            let Some(compilation) = active.get_mut(id) else {
                let mut pending_cancellations = lock_unpoisoned(&self.pending_cancellations);
                if !pending_cancellations.iter().any(|pending| pending == id) {
                    pending_cancellations.push_back(id.to_string());
                    while pending_cancellations.len() > MAX_PENDING_CANCELLATIONS {
                        pending_cancellations.pop_front();
                    }
                }
                return Ok(());
            };
            compilation.cancellation_requested = true;
            let signal = Arc::clone(&compilation.signal);
            let lifecycle = lock_unpoisoned(&signal.lifecycle);
            let process = if lifecycle.finished {
                None
            } else {
                lifecycle.pid.map(|pid| ProcessToken {
                    pid,
                    generation: lifecycle.generation,
                })
            };
            drop(lifecycle);
            (process, signal)
        };

        // The blocking compilation task may still be preparing its input. The
        // cancellation flag ensures that, if it spawns later, it is terminated
        // immediately during process registration.
        let Some(process) = process else {
            return Ok(());
        };
        let pid = process.pid;

        let graceful_error = signal_process_tree(pid, false).err();
        if wait_until_finished(&signal, GRACEFUL_STOP_TIMEOUT) {
            return Ok(());
        }

        let force_result = signal_process_tree(pid, true);
        if wait_until_finished(&signal, FORCE_STOP_TIMEOUT) {
            return Ok(());
        }

        let signal_error = force_result
            .err()
            .or(graceful_error)
            .map(|error| format!(" ({})", error))
            .unwrap_or_default();
        Err(format!(
            "Timed out while stopping compilation process {}{}",
            pid, signal_error
        ))
    }

    fn cancellation_requested(&self, id: &str) -> bool {
        lock_unpoisoned(&self.active)
            .get(id)
            .map(|compilation| compilation.cancellation_requested)
            .unwrap_or(true)
    }

    fn finish(&self, id: &str, signal: &ProcessSignal) {
        lock_unpoisoned(&self.active).remove(id);
        let mut lifecycle = lock_unpoisoned(&signal.lifecycle);
        lifecycle.pid = None;
        lifecycle.finished = true;
        signal.changed.notify_all();
    }

    #[cfg(test)]
    fn process_started(&self, id: &str) -> bool {
        lock_unpoisoned(&self.active)
            .get(id)
            .map(|compilation| lock_unpoisoned(&compilation.signal.lifecycle).pid.is_some())
            .unwrap_or(false)
    }
}

impl CompilationPermit {
    pub fn ensure_not_cancelled(&self) -> Result<(), String> {
        if self.manager.cancellation_requested(&self.id) {
            Err("Compilation stopped by user".to_string())
        } else {
            Ok(())
        }
    }

    pub(crate) fn attach_process(&self, pid: u32) -> (ProcessToken, bool) {
        let token = {
            let mut lifecycle = lock_unpoisoned(&self.signal.lifecycle);
            lifecycle.generation = lifecycle.generation.wrapping_add(1);
            lifecycle.pid = Some(pid);
            lifecycle.finished = false;
            self.signal.changed.notify_all();
            ProcessToken {
                pid,
                generation: lifecycle.generation,
            }
        };
        (token, self.manager.cancellation_requested(&self.id))
    }

    pub(crate) fn mark_process_exited(&self, token: ProcessToken) {
        let mut lifecycle = lock_unpoisoned(&self.signal.lifecycle);
        if lifecycle.pid != Some(token.pid) || lifecycle.generation != token.generation {
            return;
        }
        lifecycle.pid = None;
        lifecycle.finished = true;
        self.signal.changed.notify_all();
    }
}

impl Drop for CompilationPermit {
    fn drop(&mut self) {
        // Futures can be aborted during application shutdown before their
        // normal wait/reap path runs. The process-group signal is a final
        // safety net; completed stages clear their PID and pay no cost here.
        let live_pid = {
            let lifecycle = lock_unpoisoned(&self.signal.lifecycle);
            (!lifecycle.finished).then_some(lifecycle.pid).flatten()
        };
        if let Some(pid) = live_pid {
            let _ = signal_process_tree(pid, true);
        }
        self.manager.finish(&self.id, &self.signal);
    }
}

fn lock_unpoisoned<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

fn wait_until_finished(signal: &ProcessSignal, timeout: Duration) -> bool {
    let lifecycle = lock_unpoisoned(&signal.lifecycle);
    if lifecycle.finished {
        return true;
    }
    let (lifecycle, _) = signal
        .changed
        .wait_timeout_while(lifecycle, timeout, |state| !state.finished)
        .unwrap_or_else(|error| error.into_inner());
    lifecycle.finished
}

#[cfg(unix)]
pub(crate) fn configure_process_group(command: &mut Command) {
    use std::os::unix::process::CommandExt;
    command.process_group(0);
}

#[cfg(windows)]
pub(crate) fn configure_process_group(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    // CREATE_NEW_PROCESS_GROUP: lets taskkill terminate the whole compiler tree.
    command.creation_flags(0x0000_0200);
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn configure_process_group(_command: &mut Command) {}

#[cfg(unix)]
pub(crate) fn signal_process_tree(pid: u32, force: bool) -> Result<(), String> {
    use std::io;

    const SIGTERM: i32 = 15;
    const SIGKILL: i32 = 9;
    const ESRCH: i32 = 3;

    unsafe extern "C" {
        fn kill(pid: i32, signal: i32) -> i32;
    }

    let pid = i32::try_from(pid).map_err(|_| "Compiler process id is invalid".to_string())?;
    let signal = if force { SIGKILL } else { SIGTERM };
    // The compiler is started as its own process-group leader; a negative PID
    // signals it and any subprocesses (for example latexmk -> pdflatex).
    let result = unsafe { kill(-pid, signal) };
    if result == 0 {
        return Ok(());
    }

    let error = io::Error::last_os_error();
    if error.raw_os_error() == Some(ESRCH) {
        Ok(())
    } else {
        Err(format!(
            "Failed to signal compiler process group: {}",
            error
        ))
    }
}

#[cfg(windows)]
pub(crate) fn signal_process_tree(pid: u32, force: bool) -> Result<(), String> {
    let mut command = Command::new("taskkill");
    let pid = pid.to_string();
    command.args(["/PID", pid.as_str(), "/T"]);
    if force {
        command.arg("/F");
    }
    let output = command
        .output()
        .map_err(|error| format!("Failed to run taskkill: {}", error))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(format!(
            "taskkill failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ))
    }
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn signal_process_tree(_pid: u32, _force: bool) -> Result<(), String> {
    Err("Stopping compilation is not supported on this platform".to_string())
}

fn is_allowed_engine(engine: &str) -> bool {
    let allowed_engines = [
        "pdflatex", "xelatex", "lualatex", "latexmk", "bibtex", "biber", "synctex", "texcount",
    ];
    let path = Path::new(engine);
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();

    allowed_engines.contains(&name.as_str())
}

pub(crate) fn is_latex_engine(engine: &str) -> bool {
    let path = Path::new(engine);
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    matches!(
        name.as_str(),
        "pdflatex" | "xelatex" | "lualatex" | "latexmk"
    )
}

fn collect_texlive_bin_dirs(roots: &[PathBuf]) -> Vec<PathBuf> {
    let mut year_bins: Vec<(u32, PathBuf)> = Vec::new();
    for root in roots {
        let Ok(years) = fs::read_dir(root) else {
            continue;
        };
        for year_entry in years.flatten() {
            let Some(year) = year_entry
                .file_name()
                .to_str()
                .and_then(|name| name.parse::<u32>().ok())
            else {
                continue;
            };
            let bin_root = year_entry.path().join("bin");
            let Ok(arches) = fs::read_dir(&bin_root) else {
                continue;
            };
            for arch_entry in arches.flatten() {
                let candidate = arch_entry.path();
                if candidate.is_dir() {
                    year_bins.push((year, candidate));
                }
            }
        }
    }
    year_bins.sort_by(|(year_a, path_a), (year_b, path_b)| {
        year_b.cmp(year_a).then_with(|| path_a.cmp(path_b))
    });
    year_bins.into_iter().map(|(_, path)| path).collect()
}

fn discover_texlive_bin_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(target_os = "macos") {
        let texbin = PathBuf::from("/Library/TeX/texbin");
        if texbin.is_dir() {
            dirs.push(texbin);
        }
        dirs.extend(collect_texlive_bin_dirs(&[PathBuf::from(
            "/usr/local/texlive",
        )]));
    } else if cfg!(target_os = "linux") {
        let mut roots = vec![
            PathBuf::from("/usr/local/texlive"),
            PathBuf::from("/opt/texlive"),
        ];
        if let Some(home) = env::var_os("HOME").filter(|value| !value.is_empty()) {
            roots.push(PathBuf::from(home).join("texlive"));
        }
        dirs.extend(collect_texlive_bin_dirs(&roots));
    }
    dirs
}

fn augment_path(
    current_path: &OsStr,
    texlive_dirs: &[PathBuf],
    fallback_dirs: &[PathBuf],
) -> OsString {
    let mut paths: Vec<PathBuf> = env::split_paths(current_path)
        .filter(|entry| !entry.as_os_str().is_empty())
        .collect();

    // GUI-launched builds (such as AppImages) often miss the interactive shell
    // PATH and can otherwise fall back to a minimal /usr/bin TeX package even
    // when a full TeX Live tree is installed. Keep the existing order if a TeX
    // Live bin directory is already present, and keep user overrides before
    // /usr/bin intact.
    let has_texlive = paths.iter().any(|existing| texlive_dirs.contains(existing));
    if !has_texlive && !texlive_dirs.is_empty() {
        let mut unique_texlive = Vec::new();
        for dir in texlive_dirs {
            if !paths.contains(dir) && !unique_texlive.contains(dir) {
                unique_texlive.push(dir.clone());
            }
        }
        if let Some(usr_bin_index) = paths.iter().position(|entry| entry == Path::new("/usr/bin")) {
            paths.splice(usr_bin_index..usr_bin_index, unique_texlive);
        } else {
            paths.extend(unique_texlive);
        }
    }

    for dir in fallback_dirs {
        if !paths.contains(dir) {
            paths.push(dir.clone());
        }
    }

    env::join_paths(paths).unwrap_or_else(|_| current_path.to_os_string())
}

// Helper to add common LaTeX paths.
pub(crate) fn get_augmented_path() -> String {
    let current_path = env::var_os("PATH").unwrap_or_default();
    let texlive_dirs = discover_texlive_bin_dirs();
    let fallback_dirs: Vec<PathBuf> = if cfg!(target_os = "macos") {
        ["/Library/TeX/texbin", "/usr/local/bin", "/opt/homebrew/bin"]
            .into_iter()
            .map(PathBuf::from)
            .collect()
    } else if cfg!(target_os = "linux") {
        ["/usr/bin", "/usr/local/bin", "/usr/texbin"]
            .into_iter()
            .map(PathBuf::from)
            .collect()
    } else {
        vec![]
    };

    augment_path(&current_path, &texlive_dirs, &fallback_dirs)
        .to_string_lossy()
        .into_owned()
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };
    if !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

#[cfg(windows)]
fn executable_candidates(path: PathBuf) -> Vec<PathBuf> {
    if path.extension().is_some() {
        return vec![path];
    }
    let extensions = env::var_os("PATHEXT")
        .map(|value| {
            value
                .to_string_lossy()
                .split(';')
                .filter_map(|extension| {
                    let extension = extension.trim().trim_start_matches('.');
                    (!extension.is_empty()).then(|| extension.to_string())
                })
                .collect::<Vec<_>>()
        })
        .filter(|extensions| !extensions.is_empty())
        .unwrap_or_else(|| vec!["COM".into(), "EXE".into(), "BAT".into(), "CMD".into()]);

    std::iter::once(path.clone())
        .chain(
            extensions
                .into_iter()
                .map(|extension| path.with_extension(extension)),
        )
        .collect()
}

#[cfg(not(windows))]
fn executable_candidates(path: PathBuf) -> Vec<PathBuf> {
    vec![path]
}

fn resolve_executable(command: &str, path_env: &OsStr) -> PathBuf {
    let requested = PathBuf::from(command);
    let has_location = requested.is_absolute()
        || requested
            .parent()
            .is_some_and(|parent| !parent.as_os_str().is_empty());
    if has_location {
        // Keep the requested path as-is: TeX engines select their format from argv[0].
        return requested;
    }

    for dir in env::split_paths(path_env) {
        for candidate in executable_candidates(dir.join(command)) {
            if is_executable_file(&candidate) {
                return candidate;
            }
        }
    }
    requested
}

fn appimage_runtime_detected() -> bool {
    env::var_os("APPIMAGE").is_some() || env::var_os("APPDIR").is_some()
}

fn sanitize_external_process_env(command: &mut Command) {
    if !appimage_runtime_detected() {
        return;
    }

    match env::var_os("APPIMAGE_ORIGINAL_LD_LIBRARY_PATH") {
        Some(path) if !path.is_empty() => {
            command.env("LD_LIBRARY_PATH", path);
        }
        _ => {
            command.env_remove("LD_LIBRARY_PATH");
        }
    }

    command.env_remove("LD_PRELOAD");
}

pub(crate) fn command_with_latex_env(command: &str) -> (Command, String) {
    let new_path_env = get_augmented_path();
    let executable = resolve_executable(command, OsStr::new(&new_path_env));
    let mut cmd = Command::new(executable);
    cmd.env("PATH", &new_path_env);
    sanitize_external_process_env(&mut cmd);
    (cmd, new_path_env)
}

fn run_command_generic(
    command: &str,
    args: Vec<String>,
    cwd: Option<&Path>,
) -> Result<String, String> {
    if !is_allowed_engine(command) {
        return Err(format!("Command not allowed: {}", command));
    }

    let (mut cmd, _) = command_with_latex_env(command);

    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }

    for arg in args {
        cmd.arg(arg);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute '{}': {}", command, e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "Command failed: {}\nStderr: {}",
            String::from_utf8_lossy(&output.stdout),
            stderr
        ))
    }
}

pub fn compile(
    file_path: &str,
    engine: &str,
    args: Vec<String>,
    output_dir: &str,
    permit: CompilationPermit,
) -> Result<String, String> {
    compile_with_bibliography(file_path, engine, args, output_dir, None, permit)
}

pub fn compile_with_bibliography(
    file_path: &str,
    engine: &str,
    args: Vec<String>,
    _output_dir: &str,
    bibliography_engine: Option<&str>,
    permit: CompilationPermit,
) -> Result<String, String> {
    permit.ensure_not_cancelled()?;

    // 1. Validate engine
    if !is_latex_engine(engine) {
        return Err(format!(
            "Invalid engine: {}. Allowed engines are: pdflatex, xelatex, lualatex, latexmk",
            engine
        ));
    }
    if let Some(bibliography_engine) = bibliography_engine {
        if !is_allowed_engine(bibliography_engine) || !is_bibliography_engine(bibliography_engine) {
            return Err(format!(
                "Invalid bibliography engine: {}. Allowed bibliography engines are: bibtex, biber",
                bibliography_engine
            ));
        }
    }

    let path = Path::new(file_path);

    // 2. Check if file exists
    if !path.exists() {
        return Err(format!("The file was not found at path: {:?}", path));
    }

    let parent_dir = path.parent().unwrap_or(Path::new("."));
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "The LaTeX file path has no valid UTF-8 file name".to_string())?;
    let job_name = job_name_from_args(&args).unwrap_or_else(|| {
        path.file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or(file_name)
            .to_string()
    });

    run_compilation_process(engine, args.clone(), file_name, parent_dir, &permit, None)?;

    if let Some(bibliography_engine) = bibliography_engine {
        run_compilation_process(
            bibliography_engine,
            vec![job_name],
            "",
            parent_dir,
            &permit,
            None,
        )?;
        run_compilation_process(engine, args.clone(), file_name, parent_dir, &permit, None)?;
        run_compilation_process(engine, args, file_name, parent_dir, &permit, None)?;
    }

    Ok("Compilation successful".to_string())
}

fn is_bibliography_engine(engine: &str) -> bool {
    let path = Path::new(engine);
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    matches!(name.as_str(), "bibtex" | "biber")
}

fn job_name_from_args(args: &[String]) -> Option<String> {
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if let Some(value) = arg.strip_prefix("-jobname=") {
            return Some(value.trim_matches('"').to_string()).filter(|value| !value.is_empty());
        }
        if arg == "-jobname" {
            return args
                .get(index + 1)
                .map(|value| value.trim_matches('"').to_string())
                .filter(|value| !value.is_empty());
        }
        index += 1;
    }
    None
}

pub(crate) fn run_compilation_process<'a>(
    command: &str,
    args: Vec<String>,
    file_name: &str,
    cwd: &Path,
    permit: &CompilationPermit,
    input_dirs: impl IntoIterator<Item = &'a Path>,
) -> Result<String, String> {
    permit.ensure_not_cancelled()?;

    // 3. Setup Command
    let (mut cmd, new_path_env) = command_with_latex_env(command);
    cmd.current_dir(cwd);
    configure_process_group(&mut cmd);
    let mut dirs = input_dirs.into_iter().peekable();
    if dirs.peek().is_some() {
        // Read relative includes from the exercise while keeping all ordinary
        // compiler outputs (even .aux and .log) in the preview directory.
        let separator = if cfg!(windows) { ";" } else { ":" };
        let mut inputs = std::ffi::OsString::from(".");
        for dir in dirs {
            inputs.push(separator);
            inputs.push(dir);
        }
        inputs.push(separator);
        for key in ["TEXINPUTS", "BIBINPUTS", "BSTINPUTS"] {
            let mut paths = inputs.clone();
            paths.push(env::var_os(key).unwrap_or_default());
            cmd.env(key, paths);
        }
    }

    // Add arguments
    for arg in args {
        cmd.arg(arg);
    }

    // Always add the filename last
    if !file_name.is_empty() {
        cmd.arg(file_name);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // Spawn explicitly so the stop command can signal the live process tree.
    let mut child = cmd.spawn().map_err(|e| {
        format!(
            "Failed to execute command '{}'. \nSystem Error: {} \nDebug Path: {}",
            command, e, new_path_env
        )
    })?;

    let pid = child.id();
    let stdout = child.stdout.take().map(|mut pipe| {
        thread::spawn(move || {
            let mut output = Vec::new();
            pipe.read_to_end(&mut output).map(|_| output)
        })
    });
    let stderr = child.stderr.take().map(|mut pipe| {
        thread::spawn(move || {
            let mut output = Vec::new();
            pipe.read_to_end(&mut output).map(|_| output)
        })
    });

    let (process_token, cancellation_requested) = permit.attach_process(pid);
    if cancellation_requested {
        // A stop may race with process startup. In that case no stop command is
        // waiting to apply the force-kill fallback, so arm a short watchdog.
        let cancellation_signal = Arc::clone(&permit.signal);
        thread::spawn(move || {
            let _ = signal_process_tree(pid, false);
            if !wait_until_finished(&cancellation_signal, GRACEFUL_STOP_TIMEOUT) {
                let _ = signal_process_tree(pid, true);
            }
        });
    }

    let status = match child.wait() {
        Ok(status) => status,
        Err(error) => {
            let _ = signal_process_tree(pid, true);
            let _ = child.kill();
            let _ = child.wait();
            permit.mark_process_exited(process_token);
            return Err(format!("Failed to wait for compiler process: {}", error));
        }
    };
    // Mark the PID as finished before joining output readers, preventing a stop
    // watchdog from ever signalling a PID that the OS has already recycled.
    permit.mark_process_exited(process_token);
    let stdout = join_output_reader(stdout, "stdout")?;
    let stderr = join_output_reader(stderr, "stderr")?;

    if permit.ensure_not_cancelled().is_err() {
        return Err("Compilation stopped by user".to_string());
    }

    if status.success() {
        Ok(format!("Command '{}' completed successfully", command))
    } else {
        Err(format!(
            "Command '{}' failed with status code: {:?}\n\nSTDOUT:\n{}\n\nSTDERR:\n{}",
            command,
            status.code(),
            String::from_utf8_lossy(&stdout),
            String::from_utf8_lossy(&stderr)
        ))
    }
}

fn join_output_reader(
    reader: Option<thread::JoinHandle<std::io::Result<Vec<u8>>>>,
    stream_name: &str,
) -> Result<Vec<u8>, String> {
    match reader {
        Some(reader) => reader
            .join()
            .map_err(|_| format!("Compiler {} reader panicked", stream_name))?
            .map_err(|error| format!("Failed to read compiler {}: {}", stream_name, error)),
        None => Ok(Vec::new()),
    }
}

pub fn run_synctex(args: Vec<String>, cwd_path: &str) -> Result<String, String> {
    // Determine CWD
    let cwd = if cwd_path.is_empty() {
        None
    } else {
        Some(Path::new(cwd_path))
    };
    run_command_generic("synctex", args, cwd)
}

pub fn run_texcount(args: Vec<String>, cwd_path: &str) -> Result<String, String> {
    let cwd = if cwd_path.is_empty() {
        None
    } else {
        Some(Path::new(cwd_path))
    };
    run_command_generic("texcount", args, cwd)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_allowed_engine_simple() {
        assert!(is_allowed_engine("pdflatex"));
        assert!(is_allowed_engine("xelatex"));
        assert!(is_allowed_engine("lualatex"));
        assert!(is_allowed_engine("latexmk"));
        assert!(is_allowed_engine("bibtex"));
        assert!(is_allowed_engine("biber"));
        assert!(is_allowed_engine("synctex"));
        assert!(is_allowed_engine("texcount"));
        assert!(is_latex_engine("pdflatex"));
        assert!(!is_latex_engine("bibtex"));
        assert!(is_bibliography_engine("biber"));
    }

    #[test]
    fn test_is_allowed_engine_with_paths() {
        assert!(is_allowed_engine("/usr/local/bin/pdflatex"));
        if cfg!(windows) {
            assert!(is_allowed_engine("C:\\texlive\\bin\\pdflatex.exe"));
        }
    }

    #[test]
    fn cancellation_before_spawn_prevents_compilation_and_cleans_registry() {
        let manager = CompilationManager::default();
        let permit = manager
            .begin("before-spawn".to_string())
            .expect("register compilation");

        manager.stop("before-spawn").expect("request cancellation");
        assert_eq!(
            permit.ensure_not_cancelled(),
            Err("Compilation stopped by user".to_string())
        );
        drop(permit);

        manager
            .begin("before-spawn".to_string())
            .expect("completed registration should be removed");
    }

    #[test]
    fn cancellation_arriving_before_registration_is_consumed_once() {
        let manager = CompilationManager::default();

        manager
            .stop("ipc-race")
            .expect("an early stop should be remembered");
        assert!(matches!(
            manager.begin("ipc-race".to_string()),
            Err(error) if error == "Compilation stopped by user"
        ));

        manager
            .begin("ipc-race".to_string())
            .expect("the cancellation tombstone must be consumed exactly once");
    }

    #[cfg(unix)]
    #[test]
    fn dropping_a_permit_force_stops_an_attached_process_group() {
        use std::time::Instant;

        let manager = CompilationManager::default();
        let permit = manager
            .begin("drop-live-process".to_string())
            .expect("register compilation");
        let mut command = Command::new("sh");
        command
            .arg("-c")
            .arg("trap '' TERM; while :; do sleep 1; done");
        configure_process_group(&mut command);
        let mut child = command.spawn().expect("spawn stubborn process group");
        let _ = permit.attach_process(child.id());

        let started = Instant::now();
        drop(permit);
        let status = child.wait().expect("reap process after permit drop");

        assert!(!status.success());
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn exited_process_clears_its_pid_before_a_later_stop() {
        let manager = CompilationManager::default();
        let permit = manager
            .begin("finished-stage".to_string())
            .expect("register compilation");

        let (token, cancellation_requested) = permit.attach_process(42_424);
        assert!(!cancellation_requested);
        permit.mark_process_exited(token);

        {
            let lifecycle = lock_unpoisoned(&permit.signal.lifecycle);
            assert_eq!(lifecycle.pid, None);
            assert!(lifecycle.finished);
        }

        // This marks the request as cancelled, but must not attempt to signal
        // the PID belonging to the already-completed stage.
        manager
            .stop("finished-stage")
            .expect("stopping between stages should be harmless");
        assert_eq!(
            permit.ensure_not_cancelled(),
            Err("Compilation stopped by user".to_string())
        );
    }

    #[test]
    fn late_exit_notification_cannot_clear_a_new_process_generation() {
        let manager = CompilationManager::default();
        let permit = manager
            .begin("process-generations".to_string())
            .expect("register compilation");

        let (first, _) = permit.attach_process(51_515);
        permit.mark_process_exited(first);
        let (second, _) = permit.attach_process(51_515);
        assert_ne!(
            first, second,
            "a reused PID still needs a fresh stage token"
        );

        // A delayed/duplicate completion from the first stage must not make a
        // currently-running second stage appear finished.
        permit.mark_process_exited(first);
        {
            let lifecycle = lock_unpoisoned(&permit.signal.lifecycle);
            assert_eq!(lifecycle.pid, Some(second.pid));
            assert_eq!(lifecycle.generation, second.generation);
            assert!(!lifecycle.finished);
        }

        permit.mark_process_exited(second);
        let lifecycle = lock_unpoisoned(&permit.signal.lifecycle);
        assert_eq!(lifecycle.pid, None);
        assert!(lifecycle.finished);
    }

    #[cfg(unix)]
    #[test]
    fn stop_terminates_running_compiler_process_group() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::time::Instant;

        let test_dir = env::temp_dir().join(format!(
            "datatex-compiler-stop-test-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&test_dir).expect("create test directory");
        let engine_path = test_dir.join("pdflatex");
        let tex_path = test_dir.join("document.tex");
        // Ignore SIGTERM in the parent script so the manager must exercise its
        // timeout and SIGKILL fallback. The whole process group includes `sleep`.
        fs::write(
            &engine_path,
            "#!/bin/sh\ntrap '' TERM\nwhile :; do sleep 1; done\n",
        )
        .expect("write fake compiler");
        let mut permissions = fs::metadata(&engine_path)
            .expect("fake compiler metadata")
            .permissions();
        permissions.set_mode(0o755);
        fs::set_permissions(&engine_path, permissions).expect("make fake compiler executable");
        fs::write(&tex_path, "\\documentclass{article}").expect("write test TeX file");

        let manager = CompilationManager::default();
        let permit = manager
            .begin("running".to_string())
            .expect("register compilation");
        let compile_thread = thread::spawn(move || {
            compile(
                tex_path.to_str().expect("UTF-8 test path"),
                engine_path.to_str().expect("UTF-8 engine path"),
                Vec::new(),
                "",
                permit,
            )
        });

        let registration_deadline = Instant::now() + Duration::from_secs(2);
        while !manager.process_started("running") && Instant::now() < registration_deadline {
            thread::sleep(Duration::from_millis(10));
        }
        assert!(manager.process_started("running"));

        let stop_started = Instant::now();
        manager.stop("running").expect("stop compiler process");
        assert!(stop_started.elapsed() < Duration::from_secs(4));

        let result = compile_thread.join().expect("compiler thread should join");
        assert_eq!(result, Err("Compilation stopped by user".to_string()));
        fs::remove_dir_all(&test_dir).expect("remove test directory");
    }

    #[cfg(unix)]
    #[test]
    fn bibliography_pipeline_runs_latex_bibtex_latex_latex_with_jobname() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;

        let test_dir = env::temp_dir().join(format!(
            "datatex-compiler-bib-test-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&test_dir).expect("create test directory");
        let latex_path = test_dir.join("pdflatex");
        let bibtex_path = test_dir.join("bibtex");
        let tex_path = test_dir.join("document.tex");
        fs::write(
            &latex_path,
            "#!/bin/sh\necho \"pdflatex:$*\" >> compile.log\nexit 0\n",
        )
        .expect("write fake latex");
        fs::write(
            &bibtex_path,
            "#!/bin/sh\necho \"bibtex:$*\" >> compile.log\nexit 0\n",
        )
        .expect("write fake bibtex");
        for path in [&latex_path, &bibtex_path] {
            let mut permissions = fs::metadata(path).expect("metadata").permissions();
            permissions.set_mode(0o755);
            fs::set_permissions(path, permissions).expect("make executable");
        }
        fs::write(&tex_path, "\\documentclass{article}").expect("write test TeX file");

        let manager = CompilationManager::default();
        let permit = manager
            .begin("bib-pipeline".to_string())
            .expect("register compilation");
        let result = compile_with_bibliography(
            tex_path.to_str().expect("UTF-8 test path"),
            latex_path.to_str().expect("UTF-8 latex path"),
            vec![
                "-interaction=nonstopmode".to_string(),
                "-jobname=custom-output".to_string(),
            ],
            "",
            Some(bibtex_path.to_str().expect("UTF-8 bibtex path")),
            permit,
        );
        assert_eq!(result, Ok("Compilation successful".to_string()));

        let log = fs::read_to_string(test_dir.join("compile.log")).expect("read log");
        let lines: Vec<&str> = log.lines().collect();
        assert_eq!(
            lines,
            vec![
                "pdflatex:-interaction=nonstopmode -jobname=custom-output document.tex",
                "bibtex:custom-output",
                "pdflatex:-interaction=nonstopmode -jobname=custom-output document.tex",
                "pdflatex:-interaction=nonstopmode -jobname=custom-output document.tex",
            ]
        );

        fs::remove_dir_all(&test_dir).expect("remove test directory");
    }

    #[test]
    fn augment_path_inserts_texlive_before_usr_bin_when_missing() {
        let current = env::join_paths([
            PathBuf::from("/custom/bin"),
            PathBuf::from("/usr/local/bin"),
            PathBuf::from("/usr/bin"),
        ])
        .expect("join current PATH");
        let texlive = vec![PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux")];
        let fallback = vec![
            PathBuf::from("/usr/bin"),
            PathBuf::from("/usr/local/bin"),
            PathBuf::from("/usr/texbin"),
        ];

        let result: Vec<PathBuf> =
            env::split_paths(&augment_path(&current, &texlive, &fallback)).collect();
        assert_eq!(
            result,
            vec![
                PathBuf::from("/custom/bin"),
                PathBuf::from("/usr/local/bin"),
                PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux"),
                PathBuf::from("/usr/bin"),
                PathBuf::from("/usr/texbin"),
            ]
        );
    }

    #[test]
    fn augment_path_preserves_order_when_texlive_already_present() {
        let current = env::join_paths([
            PathBuf::from("/usr/bin"),
            PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux"),
        ])
        .expect("join current PATH");
        let texlive = vec![
            PathBuf::from("/usr/local/texlive/2025/bin/x86_64-linux"),
            PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux"),
        ];

        let result: Vec<PathBuf> =
            env::split_paths(&augment_path(&current, &texlive, &[])).collect();
        assert_eq!(
            result,
            vec![
                PathBuf::from("/usr/bin"),
                PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux"),
            ]
        );
    }

    #[test]
    fn augment_path_appends_texlive_when_usr_bin_absent() {
        let current = env::join_paths([PathBuf::from("/tmp/fake-bin")]).expect("join PATH");
        let texlive = vec![PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux")];

        let result: Vec<PathBuf> =
            env::split_paths(&augment_path(&current, &texlive, &[])).collect();
        assert_eq!(
            result,
            vec![
                PathBuf::from("/tmp/fake-bin"),
                PathBuf::from("/usr/local/texlive/2024/bin/x86_64-linux"),
            ]
        );
    }

    #[test]
    fn collect_texlive_bin_dirs_orders_newest_year_first() {
        let root = env::temp_dir().join(format!(
            "datatex-texlive-discovery-{}",
            uuid::Uuid::new_v4()
        ));
        let bin_2023 = root.join("2023/bin/x86_64-linux");
        let bin_2025 = root.join("2025/bin/aarch64-linux");
        let ignored = root.join("texmf-local/bin/x86_64-linux");
        fs::create_dir_all(&bin_2023).expect("create 2023 bin");
        fs::create_dir_all(&bin_2025).expect("create 2025 bin");
        fs::create_dir_all(&ignored).expect("create texmf-local bin");

        let found = collect_texlive_bin_dirs(&[root.clone()]);
        assert_eq!(found, vec![bin_2025, bin_2023]);
        fs::remove_dir_all(&root).ok();
    }

    #[cfg(unix)]
    #[test]
    fn resolve_executable_finds_symlink_without_canonicalizing() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let dir = env::temp_dir().join(format!("datatex-resolve-exe-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("create test dir");
        let target = dir.join("pdftex");
        fs::write(&target, "#!/bin/sh\nexit 0\n").expect("write target");
        let mut perms = fs::metadata(&target).expect("metadata").permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&target, perms).expect("chmod target");
        let link = dir.join("pdflatex");
        symlink(&target, &link).expect("create symlink");

        let path_env = env::join_paths([&dir]).expect("join PATH");
        assert_eq!(resolve_executable("pdflatex", &path_env), link);
        fs::remove_dir_all(&dir).ok();
    }
}
