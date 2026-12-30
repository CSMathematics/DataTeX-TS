use crate::diagnostics;
use directories::ProjectDirs;
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use pdfium_render::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MIN_DEVICE_PIXEL_RATIO: f32 = 1.5;
const MAX_DEVICE_PIXEL_RATIO: f32 = 2.0;
const MAX_RENDER_PIXELS: f32 = 10_000_000.0;
const MAX_JPEG_SIDE: f32 = 65_500.0;
const MIN_SCALE: f32 = 0.1;
const MAX_SCALE: f32 = 4.0;
const RENDER_JPEG_QUALITY: u8 = 92;
const PDF_MIN_STABLE_AGE: Duration = Duration::from_millis(120);
const PDF_STABILITY_RETRY_DELAYS_MS: [u64; 5] = [0, 40, 80, 160, 240];
const PDF_HEADER_SCAN_BYTES: usize = 1_024;
const PDF_EOF_SCAN_BYTES: usize = 16 * 1_024;
const MAX_OUTLINE_ITEMS: usize = 5_000;
const MAX_OUTLINE_DEPTH: usize = 64;
const PDF_CACHE_MAX_BYTES: u64 = 512 * 1024 * 1024;
const PDF_CACHE_KEEP_BYTES: u64 = 64 * 1024 * 1024;
const PDF_CACHE_PRUNE_INTERVAL: Duration = Duration::from_secs(60);
const PDFIUM_RESOURCE_BUNDLE_DIR: &str = "pdfium";

static PDFIUM_RESOURCE_DIR: OnceLock<PathBuf> = OnceLock::new();

pub type PdfRendererState = Arc<PdfRenderer>;

pub fn configure_resource_dir(resource_dir: Option<PathBuf>) {
    if let Some(resource_dir) = resource_dir {
        let _ = PDFIUM_RESOURCE_DIR.set(resource_dir);
    }
}

#[derive(Default)]
pub struct PdfRenderer {
    documents: Mutex<HashMap<String, CachedPdfDocument>>,
    // Bound peak raster memory to one page, including requests outside the
    // viewer queue (e.g. export). Always acquire this before `documents`.
    render_gate: Mutex<()>,
    last_prune: Mutex<Option<Instant>>,
}

struct CachedPdfDocument {
    path: String,
    version_hash: String,
    cache_dir: PathBuf,
    page_sizes: Vec<PdfiumPageSize>,
    document: PdfDocument<'static>,
    /// Number of viewers that opened this document. Two panels can show the
    /// same PDF at once; closing one must not invalidate the other.
    refs: usize,
}

struct StablePdfSnapshot {
    bytes: Vec<u8>,
    version_key: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumRendererStatus {
    pub available: bool,
    pub message: String,
    pub library_name: String,
    pub cache_dir: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumOpenDocumentResponse {
    pub doc_id: String,
    pub path: String,
    pub version_key: String,
    pub num_pages: usize,
    pub page_sizes: Vec<PdfiumPageSize>,
    pub cache_dir: String,
    pub open_time_ms: u128,
    pub cache_hit: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumPageSize {
    pub width: f32,
    pub height: f32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumRenderPageRequest {
    pub doc_id: String,
    pub page_number: usize,
    pub scale: f32,
    pub rotation: i32,
    pub device_pixel_ratio: f32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumRenderPageResponse {
    pub doc_id: String,
    pub page_number: usize,
    pub image_path: String,
    pub width: u32,
    pub height: u32,
    pub css_width: f32,
    pub css_height: f32,
    pub render_time_ms: u128,
    pub page_load_time_ms: u128,
    pub raster_time_ms: u128,
    pub encode_time_ms: u128,
    pub cache_hit: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumPageTextResponse {
    pub doc_id: String,
    pub page_number: usize,
    pub text: String,
    /// Character boxes in PDF points, origin at the top-left of the page.
    pub chars: Vec<PdfiumPageTextChar>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumPageTextChar {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumOutlineResponse {
    pub doc_id: String,
    pub items: Vec<PdfiumOutlineItem>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfiumOutlineItem {
    pub id: String,
    pub title: String,
    pub page: Option<usize>,
    pub depth: usize,
}

impl PdfRenderer {
    fn lock_documents(&self) -> Result<MutexGuard<'_, HashMap<String, CachedPdfDocument>>, String> {
        self.documents
            .lock()
            .map_err(|_| "Pdfium renderer lock poisoned".to_string())
    }

    fn open_document(&self, path: String) -> Result<PdfiumOpenDocumentResponse, String> {
        let started_at = Instant::now();
        diagnostics::debug_log(
            "PDFIUM",
            "open:start",
            Some(&format!("requested_path={}", path)),
        );
        let path_buf = PathBuf::from(&path);
        let canonical_path = path_buf
            .canonicalize()
            .unwrap_or(path_buf)
            .to_string_lossy()
            .to_string();
        // Pdfium is a native in-process library: a malformed or half-written
        // file can terminate the entire application instead of returning a
        // recoverable Rust error. Always give it an owned, stable snapshot.
        let snapshot = match read_stable_pdf_snapshot(&canonical_path) {
            Ok(snapshot) => snapshot,
            Err(error) => {
                diagnostics::terminal_log(
                    "ERROR",
                    "PDFIUM",
                    "open:snapshot-failed",
                    Some(&format!("path={} error={}", canonical_path, error)),
                );
                return Err(error);
            }
        };
        let version_key = snapshot.version_key;
        let doc_id = document_id(&canonical_path, &version_key);
        diagnostics::debug_log(
            "PDFIUM",
            "open:snapshot-ready",
            Some(&format!(
                "path={} doc_id={} bytes={} version={}",
                canonical_path,
                doc_id,
                snapshot.bytes.len(),
                version_key
            )),
        );

        // Snapshot retries can sleep for hundreds of milliseconds. Only
        // serialize access to Pdfium after the stable bytes are available.
        let mut documents = self.lock_documents()?;
        if let Some(document) = documents.get_mut(&doc_id) {
            document.refs += 1;
            diagnostics::debug_log(
                "PDFIUM",
                "open:memory-cache-hit",
                Some(&format!(
                    "path={} doc_id={} pages={} refs={}",
                    canonical_path,
                    doc_id,
                    document.page_sizes.len(),
                    document.refs
                )),
            );
            return Ok(PdfiumOpenDocumentResponse {
                doc_id,
                path: canonical_path,
                version_key,
                num_pages: document.page_sizes.len(),
                page_sizes: document.page_sizes.clone(),
                cache_dir: document.cache_dir.to_string_lossy().to_string(),
                open_time_ms: started_at.elapsed().as_millis(),
                cache_hit: true,
            });
        }

        let pdfium = pdfium_instance()?;
        diagnostics::debug_log(
            "PDFIUM",
            "open:pdfium-load-start",
            Some(&format!("path={} doc_id={}", canonical_path, doc_id)),
        );
        let document = pdfium
            .load_pdf_from_byte_vec(snapshot.bytes, None)
            .map_err(|error| format!("Pdfium failed to open '{}': {}", canonical_path, error))?;
        diagnostics::debug_log(
            "PDFIUM",
            "open:pdfium-load-complete",
            Some(&format!("path={} doc_id={}", canonical_path, doc_id)),
        );
        let pages = document.pages();
        let num_pages = usize::try_from(pages.len()).unwrap_or(0);
        if num_pages == 0 {
            return Err(format!("PDF has no pages: {}", canonical_path));
        }

        diagnostics::debug_log(
            "PDFIUM",
            "open:page-sizes-start",
            Some(&format!(
                "path={} doc_id={} pages={}",
                canonical_path, doc_id, num_pages
            )),
        );
        let page_sizes = pages
            .page_sizes()
            .map_err(|error| format!("Pdfium failed to read page sizes: {}", error))?
            .into_iter()
            .map(|rect| PdfiumPageSize {
                width: rect.width().value,
                height: rect.height().value,
            })
            .collect::<Vec<_>>();
        diagnostics::debug_log(
            "PDFIUM",
            "open:page-sizes-complete",
            Some(&format!(
                "path={} doc_id={} pages={}",
                canonical_path,
                doc_id,
                page_sizes.len()
            )),
        );
        let cache_dir = pdf_cache_root()?.join(&doc_id);
        fs::create_dir_all(&cache_dir).map_err(|error| {
            format!(
                "Failed to create PDF render cache '{}': {}",
                cache_dir.display(),
                error
            )
        })?;

        let response = PdfiumOpenDocumentResponse {
            doc_id: doc_id.clone(),
            path: canonical_path.clone(),
            version_key: version_key.clone(),
            num_pages,
            page_sizes: page_sizes.clone(),
            cache_dir: cache_dir.to_string_lossy().to_string(),
            open_time_ms: started_at.elapsed().as_millis(),
            cache_hit: false,
        };

        documents.insert(
            doc_id,
            CachedPdfDocument {
                path: canonical_path,
                version_hash: short_hash(&version_key),
                cache_dir,
                page_sizes,
                document,
                refs: 1,
            },
        );

        diagnostics::debug_log(
            "PDFIUM",
            "open:complete",
            Some(&format!(
                "path={} doc_id={} pages={} elapsed_ms={}",
                response.path, response.doc_id, response.num_pages, response.open_time_ms
            )),
        );
        Ok(response)
    }

    fn render_page(
        &self,
        request: PdfiumRenderPageRequest,
    ) -> Result<PdfiumRenderPageResponse, String> {
        let _render = self
            .render_gate
            .lock()
            .map_err(|_| "PDF render gate poisoned")?;
        let started_at = Instant::now();
        diagnostics::debug_log(
            "PDFIUM",
            "render:request",
            Some(&format!(
                "doc_id={} page={} scale={:.3} rotation={} dpr={:.2}",
                request.doc_id,
                request.page_number,
                request.scale,
                request.rotation,
                request.device_pixel_ratio
            )),
        );
        let documents = self.lock_documents()?;
        let document = documents
            .get(&request.doc_id)
            .ok_or_else(|| format!("Pdfium document is not open: {}", request.doc_id))?;
        if request.page_number == 0 || request.page_number > document.page_sizes.len() {
            return Err(format!(
                "Page {} is outside document range 1..={}",
                request.page_number,
                document.page_sizes.len()
            ));
        }

        let page_size = &document.page_sizes[request.page_number - 1];
        let normalized_rotation = normalize_rotation(request.rotation);
        let is_quarter_turn = normalized_rotation % 180 != 0;
        let scale = request.scale.clamp(MIN_SCALE, MAX_SCALE);
        let device_pixel_ratio = request
            .device_pixel_ratio
            .clamp(MIN_DEVICE_PIXEL_RATIO, MAX_DEVICE_PIXEL_RATIO);
        let css_width = if is_quarter_turn {
            page_size.height
        } else {
            page_size.width
        } * scale;
        let css_height = if is_quarter_turn {
            page_size.width
        } else {
            page_size.height
        } * scale;
        let (width, height) = raster_dimensions(css_width, css_height, device_pixel_ratio);
        let file_name = format!(
            "p{}-w{}-h{}-r{}-q{}-v{}.jpg",
            request.page_number,
            width,
            height,
            normalized_rotation,
            RENDER_JPEG_QUALITY,
            document.version_hash,
        );
        let image_path = document.cache_dir.join(file_name);

        if is_complete_jpeg(&image_path) {
            diagnostics::debug_log(
                "PDFIUM",
                "render:disk-cache-hit",
                Some(&format!(
                    "path={} doc_id={} page={} image={}",
                    document.path,
                    request.doc_id,
                    request.page_number,
                    image_path.display()
                )),
            );
            return Ok(PdfiumRenderPageResponse {
                doc_id: request.doc_id,
                page_number: request.page_number,
                image_path: image_path.to_string_lossy().to_string(),
                width,
                height,
                css_width,
                css_height,
                render_time_ms: started_at.elapsed().as_millis(),
                page_load_time_ms: 0,
                raster_time_ms: 0,
                encode_time_ms: 0,
                cache_hit: true,
            });
        }

        let page_index = i32::try_from(request.page_number - 1)
            .map_err(|_| format!("Page index is too large: {}", request.page_number))?;
        let page_load_started_at = Instant::now();
        // This is the most important crash breadcrumb. If Pdfium terminates
        // the process in FPDF_LoadPage, this flushed line remains in terminal.
        diagnostics::debug_log(
            "PDFIUM",
            "render:fpdf-load-page-start",
            Some(&format!(
                "path={} doc_id={} page={} page_index={}",
                document.path, request.doc_id, request.page_number, page_index
            )),
        );
        let page = document
            .document
            .pages()
            .get(page_index)
            .map_err(|error| format!("Pdfium failed to load page: {}", error))?;
        let page_load_time_ms = page_load_started_at.elapsed().as_millis();
        diagnostics::debug_log(
            "PDFIUM",
            "render:fpdf-load-page-complete",
            Some(&format!(
                "path={} doc_id={} page={} elapsed_ms={}",
                document.path, request.doc_id, request.page_number, page_load_time_ms
            )),
        );
        let buffer_len = (width as usize)
            .checked_mul(height as usize)
            .and_then(|pixels| pixels.checked_mul(3))
            .ok_or_else(|| "Rendered PDF page buffer is too large".to_string())?;
        let mut bitmap_buffer = vec![0_u8; buffer_len];
        let mut bitmap = PdfBitmap::from_bytes(
            width as Pixels,
            height as Pixels,
            PdfBitmapFormat::BGR,
            &mut bitmap_buffer,
        )
        .map_err(|error| format!("Pdfium failed to allocate page bitmap: {}", error))?;
        let raster_started_at = Instant::now();
        diagnostics::debug_log(
            "PDFIUM",
            "render:raster-start",
            Some(&format!(
                "doc_id={} page={} raster={}x{}",
                request.doc_id, request.page_number, width, height
            )),
        );
        page.render_into_bitmap(
            &mut bitmap,
            width as Pixels,
            height as Pixels,
            rotation_to_pdfium(normalized_rotation),
        )
        .map_err(|error| format!("Pdfium failed to render page: {}", error))?;
        let raster_time_ms = raster_started_at.elapsed().as_millis();
        diagnostics::debug_log(
            "PDFIUM",
            "render:raster-complete",
            Some(&format!(
                "doc_id={} page={} elapsed_ms={}",
                request.doc_id, request.page_number, raster_time_ms
            )),
        );
        drop(bitmap);
        drop(page);
        drop(documents);
        let encode_started_at = Instant::now();
        write_page_jpeg(&image_path, &mut bitmap_buffer, width, height)?;
        let encode_time_ms = encode_started_at.elapsed().as_millis();
        diagnostics::debug_log(
            "PDFIUM",
            "render:complete",
            Some(&format!(
                "doc_id={} page={} total_ms={} page_load_ms={} raster_ms={} encode_ms={}",
                request.doc_id,
                request.page_number,
                started_at.elapsed().as_millis(),
                page_load_time_ms,
                raster_time_ms,
                encode_time_ms
            )),
        );

        Ok(PdfiumRenderPageResponse {
            doc_id: request.doc_id,
            page_number: request.page_number,
            image_path: image_path.to_string_lossy().to_string(),
            width,
            height,
            css_width,
            css_height,
            render_time_ms: started_at.elapsed().as_millis(),
            page_load_time_ms,
            raster_time_ms,
            encode_time_ms,
            cache_hit: false,
        })
    }

    // Search needs the text stream, not thousands of character boxes. Drop
    // the document guard between pages so a render or close can interleave.
    fn extract_text_batch(
        &self,
        doc_id: &str,
        page_numbers: &[usize],
    ) -> Result<Vec<Option<String>>, String> {
        if page_numbers.is_empty() || page_numbers.len() > 8 {
            return Err("Expected between 1 and 8 PDF text pages".into());
        }
        let mut texts = Vec::with_capacity(page_numbers.len());
        for &number in page_numbers {
            let documents = self.lock_documents()?;
            let document = documents
                .get(doc_id)
                .ok_or_else(|| format!("Pdfium document is not open: {doc_id}"))?;
            if number == 0 || number > document.page_sizes.len() {
                return Err(format!("Invalid PDF text page: {number}"));
            }
            // Preserve offsets if one page is unreadable. An empty text
            // stream, unlike a failed extraction, can be cached.
            let text = document
                .document
                .pages()
                .get((number - 1) as i32)
                .and_then(|page| page.text().map(|text| text.all()))
                .ok();
            texts.push(text);
        }
        Ok(texts)
    }

    fn extract_page_text(
        &self,
        doc_id: String,
        page_number: usize,
    ) -> Result<PdfiumPageTextResponse, String> {
        let documents = self.lock_documents()?;
        let document = documents
            .get(&doc_id)
            .ok_or_else(|| format!("Pdfium document is not open: {}", doc_id))?;
        if page_number == 0 || page_number > document.page_sizes.len() {
            return Err(format!(
                "Page {} is outside document range 1..={}",
                page_number,
                document.page_sizes.len()
            ));
        }

        let page_index =
            i32::try_from(page_number - 1).map_err(|_| "Page index is too large".to_string())?;
        diagnostics::debug_log(
            "PDFIUM",
            "text:fpdf-load-page-start",
            Some(&format!(
                "path={} doc_id={} page={}",
                document.path, doc_id, page_number
            )),
        );
        let page = document
            .document
            .pages()
            .get(page_index)
            .map_err(|error| format!("Pdfium failed to load page text: {}", error))?;
        let page_height = page.height().value;
        let text_page = page
            .text()
            .map_err(|error| format!("Pdfium failed to extract page text: {}", error))?;
        let text = text_page.all();
        let mut chars = Vec::new();
        for character in text_page.chars().iter() {
            let Some(value) = character.unicode_char() else {
                continue;
            };
            if value.is_control() {
                continue;
            }
            let Ok(bounds) = character.loose_bounds() else {
                continue;
            };
            let width = bounds.width().value;
            let height = bounds.height().value;
            if width <= 0.0 || height <= 0.0 {
                continue;
            }
            chars.push(PdfiumPageTextChar {
                text: value.to_string(),
                x: bounds.left().value,
                y: page_height - bounds.top().value,
                width,
                height,
            });
        }

        Ok(PdfiumPageTextResponse {
            doc_id,
            page_number,
            text,
            chars,
        })
    }

    fn extract_outline(&self, doc_id: String) -> Result<PdfiumOutlineResponse, String> {
        let documents = self.lock_documents()?;
        let document = documents
            .get(&doc_id)
            .ok_or_else(|| format!("Pdfium document is not open: {}", doc_id))?;

        diagnostics::debug_log(
            "PDFIUM",
            "outline:start",
            Some(&format!("path={} doc_id={}", document.path, doc_id)),
        );

        let mut items = Vec::new();
        if let Some(root) = document.document.bookmarks().root() {
            collect_outline_items(
                root,
                0,
                "outline".to_string(),
                &mut items,
                document.page_sizes.len(),
            );
        }

        diagnostics::debug_log(
            "PDFIUM",
            "outline:complete",
            Some(&format!(
                "path={} doc_id={} items={}",
                document.path,
                doc_id,
                items.len()
            )),
        );

        Ok(PdfiumOutlineResponse { doc_id, items })
    }

    fn close_document(&self, doc_id: &str) -> Result<(), String> {
        let mut documents = self.lock_documents()?;
        let Some(document) = documents.get_mut(doc_id) else {
            diagnostics::debug_log(
                "PDFIUM",
                "document:close-missing",
                Some(&format!("doc_id={}", doc_id)),
            );
            return Ok(());
        };
        if document.refs > 1 {
            document.refs -= 1;
            diagnostics::debug_log(
                "PDFIUM",
                "document:close-release",
                Some(&format!("doc_id={} refs={}", doc_id, document.refs)),
            );
            return Ok(());
        }
        let cache_dir = document.cache_dir.clone();
        diagnostics::debug_log(
            "PDFIUM",
            "document:close",
            Some(&format!("doc_id={}", doc_id)),
        );
        documents.remove(doc_id);
        drop(documents);
        // A read-only visit does not otherwise update directory mtime.
        let _ = File::create(cache_dir.join(".last-used"));
        self.prune_pdf_cache();
        Ok(())
    }
}

fn collect_outline_items(
    bookmark: PdfBookmark<'_>,
    depth: usize,
    prefix: String,
    items: &mut Vec<PdfiumOutlineItem>,
    page_count: usize,
) {
    let mut current = Some(bookmark);
    let mut sibling_index = 0usize;

    while let Some(node) = current {
        if items.len() >= MAX_OUTLINE_ITEMS {
            return;
        }

        let id = format!("{}-{}", prefix, sibling_index);
        let page = bookmark_page_number(&node, page_count);
        items.push(PdfiumOutlineItem {
            id: id.clone(),
            title: node.title().unwrap_or_else(|| "Untitled".to_string()),
            page,
            depth,
        });

        if depth < MAX_OUTLINE_DEPTH {
            if let Some(child) = node.first_child() {
                collect_outline_items(child, depth + 1, id, items, page_count);
            }
        }

        current = node.next_sibling();
        sibling_index += 1;
    }
}

fn bookmark_page_number(bookmark: &PdfBookmark<'_>, page_count: usize) -> Option<usize> {
    let page_index = bookmark
        .destination()
        .and_then(|destination| destination.page_index().ok())
        .or_else(|| {
            bookmark.action().and_then(|action| {
                action
                    .as_local_destination_action()
                    .and_then(|action| action.destination().ok())
                    .and_then(|destination| destination.page_index().ok())
            })
        })?;

    let zero_based_page = usize::try_from(page_index).ok()?;
    if zero_based_page < page_count {
        Some(zero_based_page + 1)
    } else {
        None
    }
}

#[tauri::command]
pub async fn pdfium_renderer_status_cmd() -> PdfiumRendererStatus {
    let cache_dir = pdf_cache_root()
        .ok()
        .map(|path| path.to_string_lossy().to_string());
    let library_name = Pdfium::pdfium_platform_library_name()
        .to_string_lossy()
        .to_string();

    match pdfium_instance() {
        Ok(_) => PdfiumRendererStatus {
            available: true,
            message: "Pdfium is available.".to_string(),
            library_name,
            cache_dir,
        },
        Err(error) => PdfiumRendererStatus {
            available: false,
            message: error,
            library_name,
            cache_dir,
        },
    }
}

#[tauri::command]
pub async fn pdfium_open_document_cmd(
    state: tauri::State<'_, PdfRendererState>,
    path: String,
) -> Result<PdfiumOpenDocumentResponse, String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || renderer.open_document(path))
        .await
        .map_err(|error| format!("Pdfium open task failed: {}", error))?
}

#[tauri::command]
pub async fn pdfium_render_page_cmd(
    state: tauri::State<'_, PdfRendererState>,
    request: PdfiumRenderPageRequest,
) -> Result<PdfiumRenderPageResponse, String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || renderer.render_page(request))
        .await
        .map_err(|error| format!("Pdfium render task failed: {}", error))?
}

#[tauri::command]
pub async fn pdfium_extract_text_batch_cmd(
    state: tauri::State<'_, PdfRendererState>,
    doc_id: String,
    page_numbers: Vec<usize>,
) -> Result<Vec<Option<String>>, String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        renderer.extract_text_batch(&doc_id, &page_numbers)
    })
    .await
    .map_err(|error| format!("Pdfium text batch failed: {error}"))?
}

#[tauri::command]
pub async fn pdfium_extract_page_text_cmd(
    state: tauri::State<'_, PdfRendererState>,
    doc_id: String,
    page_number: usize,
) -> Result<PdfiumPageTextResponse, String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || renderer.extract_page_text(doc_id, page_number))
        .await
        .map_err(|error| format!("Pdfium text extraction task failed: {}", error))?
}

#[tauri::command]
pub async fn pdfium_extract_outline_cmd(
    state: tauri::State<'_, PdfRendererState>,
    doc_id: String,
) -> Result<PdfiumOutlineResponse, String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || renderer.extract_outline(doc_id))
        .await
        .map_err(|error| format!("Pdfium outline extraction task failed: {}", error))?
}

#[tauri::command]
pub async fn pdfium_close_document_cmd(
    state: tauri::State<'_, PdfRendererState>,
    doc_id: String,
) -> Result<(), String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || renderer.close_document(&doc_id))
        .await
        .map_err(|error| format!("Pdfium close task failed: {}", error))?
}

#[tauri::command]
pub async fn pdfium_clear_documents_cmd(
    state: tauri::State<'_, PdfRendererState>,
) -> Result<(), String> {
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        renderer.lock_documents()?.clear();
        renderer.prune_pdf_cache();
        Ok(())
    })
    .await
    .map_err(|error| format!("Pdfium clear task failed: {}", error))?
}

fn pdfium_instance() -> Result<&'static Pdfium, String> {
    static PDFIUM: OnceLock<Result<Pdfium, String>> = OnceLock::new();

    match PDFIUM.get_or_init(initialize_pdfium) {
        Ok(pdfium) => Ok(pdfium),
        Err(error) => Err(error.clone()),
    }
}

fn initialize_pdfium() -> Result<Pdfium, String> {
    // Pdfium::new() initializes process-global native state and the crate's
    // own global bindings. It must run exactly once. The outer OnceLock's
    // get_or_init() serializes status/open requests that arrive together.
    diagnostics::debug_log("PDFIUM", "library:init-start", None);
    let bindings = if let Ok(path) = std::env::var("DATATEX_PDFIUM_LIBRARY_PATH")
        .or_else(|_| std::env::var("PDFIUM_LIBRARY_PATH"))
    {
        Pdfium::bind_to_library(path).map_err(|error| error.to_string())
    } else {
        let candidates = candidate_pdfium_paths();
        let searched_paths = candidates
            .iter()
            .map(|path| path.display().to_string())
            .collect::<Vec<_>>();

        candidates
            .into_iter()
            .find_map(|candidate| {
                if !candidate.exists() {
                    return None;
                }

                match Pdfium::bind_to_library(&candidate) {
                    Ok(bindings) => Some(Ok(bindings)),
                    Err(error) => {
                        eprintln!(
                            "Failed to bind Pdfium candidate '{}': {}",
                            candidate.display(),
                            error
                        );
                        None
                    }
                }
            })
            .unwrap_or_else(|| {
                Pdfium::bind_to_system_library().map_err(|system_error| {
                    format!(
                        "{} Searched bundled candidates: {}",
                        system_error,
                        if searched_paths.is_empty() {
                            "(none)".to_string()
                        } else {
                            searched_paths.join(", ")
                        }
                    )
                })
            })
    }
    .map_err(|error| {
        format!(
            "Pdfium library is not available. Install {} or set DATATEX_PDFIUM_LIBRARY_PATH. {}",
            Pdfium::pdfium_platform_library_name().to_string_lossy(),
            error
        )
    })?;

    let pdfium = Pdfium::new(bindings);
    diagnostics::debug_log("PDFIUM", "library:init-complete", None);
    Ok(pdfium)
}

fn candidate_pdfium_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    let library_name = PathBuf::from(Pdfium::pdfium_platform_library_name());
    let target_dir = pdfium_resource_target_dir();

    if let Some(resource_dir) = PDFIUM_RESOURCE_DIR.get() {
        push_pdfium_library_candidates(
            &mut paths,
            &resource_dir.join(PDFIUM_RESOURCE_BUNDLE_DIR),
            target_dir,
            &library_name,
        );
        push_pdfium_library_candidates(&mut paths, resource_dir, target_dir, &library_name);
    }

    if let Ok(executable) = std::env::current_exe() {
        if let Some(executable_dir) = executable.parent() {
            paths.push(executable_dir.join(&library_name));
            push_pdfium_library_candidates(
                &mut paths,
                &executable_dir.join(PDFIUM_RESOURCE_BUNDLE_DIR),
                target_dir,
                &library_name,
            );
        }
    }

    #[cfg(debug_assertions)]
    {
        push_pdfium_library_candidates(
            &mut paths,
            &PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join(PDFIUM_RESOURCE_BUNDLE_DIR),
            target_dir,
            &library_name,
        );
    }

    paths
}

fn push_pdfium_library_candidates(
    paths: &mut Vec<PathBuf>,
    base_dir: &Path,
    target_dir: &str,
    library_name: &Path,
) {
    paths.push(base_dir.join("lib").join(library_name));
    paths.push(base_dir.join(library_name));
    paths.push(base_dir.join(target_dir).join("lib").join(library_name));
    paths.push(base_dir.join(target_dir).join(library_name));
}

fn pdfium_resource_target_dir() -> &'static str {
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "linux-x86_64"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "linux-aarch64"
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "windows-x86_64"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "windows-aarch64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "macos-x86_64"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "macos-aarch64"
    }
    #[cfg(not(any(
        all(target_os = "linux", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "aarch64"),
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
    )))]
    {
        "unknown"
    }
}

fn pdf_cache_root() -> Result<PathBuf, String> {
    ProjectDirs::from("", "", "datatex")
        .map(|dirs| dirs.cache_dir().join("pdfium-render-cache"))
        .ok_or_else(|| "Could not determine DataTeX cache directory".to_string())
}

// Older versions wrote directly to the final name. Reject interrupted
// writes without decoding or reading the entire JPEG on every warm hit.
fn is_complete_jpeg(path: &Path) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut header = [0; 3];
    let mut end = [0; 2];
    file.read_exact(&mut header).is_ok()
        && header == [0xff, 0xd8, 0xff]
        && file.seek(SeekFrom::End(-2)).is_ok_and(|pos| pos >= 100)
        && file.read_exact(&mut end).is_ok()
        && end == [0xff, 0xd9]
}

fn write_page_jpeg(path: &Path, rgb: &mut [u8], width: u32, height: u32) -> Result<(), String> {
    let width = u16::try_from(width).map_err(|_| "PDF raster too wide for JPEG")?;
    let height = u16::try_from(height).map_err(|_| "PDF raster too tall for JPEG")?;
    let pixels = usize::from(width) * usize::from(height);
    if pixels.checked_mul(3) != Some(rgb.len()) || pixels == 0 {
        return Err("Invalid PDF raster buffer".into());
    }

    // Pdfium's default reverse-byte-order flag gives us packed RGB. Only
    // drop chroma if every pixel is neutral, including antialiased edges.
    let (triples, _) = rgb.as_chunks::<3>();
    let (data, color) = if triples.iter().all(|[r, g, b]| r == g && g == b) {
        for i in 0..pixels {
            rgb[i] = rgb[3 * i];
        }
        (&rgb[..pixels], ColorType::Luma)
    } else {
        (&rgb[..], ColorType::Rgb)
    };

    let parent = path.parent().ok_or("Missing PDF cache directory")?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)
        .or_else(|error| {
            if error.kind() != std::io::ErrorKind::NotFound {
                return Err(error);
            }
            // The OS may have reclaimed the cache since the document opened.
            fs::create_dir_all(parent)?;
            tempfile::NamedTempFile::new_in(parent)
        })
        .map_err(|error| format!("Failed to create temporary page JPEG: {error}"))?;
    {
        let mut output = BufWriter::new(temp.as_file_mut());
        let mut encoder = Encoder::new(&mut output, RENDER_JPEG_QUALITY);
        encoder.set_sampling_factor(SamplingFactor::R_4_4_4);
        encoder
            .encode(data, width, height, color)
            .map_err(|error| format!("Failed to encode rendered page JPEG: {error}"))?;
        output
            .flush()
            .map_err(|error| format!("Failed to flush rendered page JPEG: {error}"))?;
    }
    temp.persist(path)
        .map_err(|error| format!("Failed to publish rendered page JPEG: {error}"))?;
    Ok(())
}

impl PdfRenderer {
    fn prune_pdf_cache(&self) {
        // Run only on release, never on the open or render hot paths.
        let Ok(mut last) = self.last_prune.try_lock() else {
            return;
        };
        if last.is_some_and(|time| time.elapsed() < PDF_CACHE_PRUNE_INTERVAL) {
            return;
        }
        let Ok(root) = pdf_cache_root() else { return };
        let Ok(documents) = self.lock_documents() else {
            return;
        };
        let active = documents.keys().cloned().collect();
        drop(documents);
        prune_cache_root(
            &root,
            &active,
            PDF_CACHE_MAX_BYTES,
            PDF_CACHE_KEEP_BYTES,
            self,
        );
        *last = Some(Instant::now());
    }
}

/// Removes least recently used document cache folders that no viewer holds
/// open when the inactive cache grows over the limit.
fn prune_cache_root(
    root: &Path,
    active_doc_ids: &HashSet<String>,
    max_bytes: u64,
    keep_bytes: u64,
    renderer: &PdfRenderer,
) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    let mut inactive: Vec<(PathBuf, SystemTime, u64)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if !metadata.is_dir() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if active_doc_ids.contains(name) {
            continue;
        }
        let size = directory_size(&path);
        let modified = fs::metadata(path.join(".last-used"))
            .and_then(|marker| marker.modified())
            .or_else(|_| metadata.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        inactive.push((path, modified, size));
    }

    let mut total: u64 = inactive.iter().map(|(_, _, size)| *size).sum();
    if total <= max_bytes {
        return;
    }

    inactive.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    for (path, _, size) in inactive {
        if total <= keep_bytes {
            break;
        }
        // The scan runs without locks. Recheck under the same locks as
        // render/open and detach first, so a reopening viewer can immediately
        // create a fresh folder while recursive deletion runs unlocked.
        let Ok(trash) = tempfile::tempdir_in(root) else {
            break;
        };
        let Ok(render) = renderer.render_gate.lock() else {
            break;
        };
        let Ok(documents) = renderer.lock_documents() else {
            break;
        };
        if path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|id| documents.contains_key(id))
        {
            continue;
        }
        let detached = fs::rename(&path, trash.path().join("evicted")).is_ok();
        drop(documents);
        drop(render);
        if detached && trash.close().is_ok() {
            total = total.saturating_sub(size);
        }
    }
}

fn directory_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.metadata() {
            Ok(metadata) if metadata.is_dir() => directory_size(&entry.path()),
            Ok(metadata) => metadata.len(),
            Err(_) => 0,
        })
        .sum()
}

fn read_stable_pdf_snapshot(path: &str) -> Result<StablePdfSnapshot, String> {
    let mut last_error = String::new();

    for delay_ms in PDF_STABILITY_RETRY_DELAYS_MS {
        if delay_ms > 0 {
            thread::sleep(Duration::from_millis(delay_ms));
        }

        match read_pdf_snapshot_once(path) {
            Ok(snapshot) => return Ok(snapshot),
            Err(error) => {
                diagnostics::debug_log(
                    "PDFIUM",
                    "snapshot:retry",
                    Some(&format!(
                        "path={} delay_ms={} reason={}",
                        path, delay_ms, error
                    )),
                );
                last_error = error;
            }
        }
    }

    Err(format!(
        "PDF is incomplete or still being generated: {}. {}",
        path, last_error
    ))
}

fn read_pdf_snapshot_once(path: &str) -> Result<StablePdfSnapshot, String> {
    let before =
        fs::metadata(path).map_err(|error| format!("Failed to stat PDF '{}': {}", path, error))?;
    if !before.is_file() {
        return Err(format!("PDF path is not a regular file: {}", path));
    }
    if before.len() == 0 {
        return Err(format!("PDF file is empty: {}", path));
    }

    if let Ok(modified) = before.modified() {
        let age = SystemTime::now()
            .duration_since(modified)
            .unwrap_or_default();
        if age < PDF_MIN_STABLE_AGE {
            return Err(format!("PDF was modified {} ms ago", age.as_millis()));
        }
    }

    let bytes =
        fs::read(path).map_err(|error| format!("Failed to read PDF '{}': {}", path, error))?;
    let after = fs::metadata(path)
        .map_err(|error| format!("Failed to restat PDF '{}': {}", path, error))?;
    let before_modified = before.modified().ok();
    let after_modified = after.modified().ok();

    if before.len() != after.len()
        || before_modified != after_modified
        || after.len() != bytes.len() as u64
    {
        return Err(format!("PDF changed while it was being read: {}", path));
    }

    validate_pdf_bytes(&bytes)?;

    Ok(StablePdfSnapshot {
        bytes,
        version_key: pdf_version_key_from_metadata(&after),
    })
}

/// Validate exactly the bytes to be published, without adding a temporary
/// document to the viewer cache.
pub(crate) fn checked_export_pdf(path: &str) -> Result<(Vec<u8>, usize), String> {
    let bytes = read_stable_pdf_snapshot(path)?.bytes;
    let document = pdfium_instance()?
        .load_pdf_from_byte_slice(&bytes, None)
        .map_err(|error| error.to_string())?;
    let sizes = document
        .pages()
        .page_sizes()
        .map_err(|error| error.to_string())?;
    if sizes.is_empty()
        || sizes
            .iter()
            .any(|r| r.width().value <= 0.0 || r.height().value <= 0.0)
    {
        return Err("draft_incomplete".into());
    }
    drop(document);
    Ok((bytes, sizes.len()))
}

fn validate_pdf_bytes(bytes: &[u8]) -> Result<(), String> {
    let header_end = bytes.len().min(PDF_HEADER_SCAN_BYTES);
    if !bytes[..header_end]
        .windows(b"%PDF-".len())
        .any(|window| window == b"%PDF-")
    {
        return Err("PDF header is missing".to_string());
    }

    let eof_start = bytes.len().saturating_sub(PDF_EOF_SCAN_BYTES);
    if !bytes[eof_start..]
        .windows(b"%%EOF".len())
        .any(|window| window == b"%%EOF")
    {
        return Err("PDF end marker is missing".to_string());
    }

    Ok(())
}

fn pdf_version_key_from_metadata(metadata: &fs::Metadata) -> String {
    let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
    let duration = modified.duration_since(UNIX_EPOCH).unwrap_or_default();
    format!(
        "{}:{}:{}",
        metadata.len(),
        duration.as_secs(),
        duration.subsec_nanos()
    )
}

fn document_id(path: &str, version_key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(path.as_bytes());
    hasher.update(b":");
    hasher.update(version_key.as_bytes());
    hex_prefix(hasher.finalize().as_slice(), 20)
}

fn short_hash(value: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(value.as_bytes());
    hex_prefix(hasher.finalize().as_slice(), 8)
}

fn hex_prefix(bytes: &[u8], chars: usize) -> String {
    bytes
        .iter()
        .flat_map(|byte| {
            let high = byte >> 4;
            let low = byte & 0x0f;
            [hex_char(high), hex_char(low)]
        })
        .take(chars)
        .collect()
}

fn hex_char(value: u8) -> char {
    match value {
        0..=9 => (b'0' + value) as char,
        _ => (b'a' + (value - 10)) as char,
    }
}

fn normalize_rotation(rotation: i32) -> i32 {
    rotation.rem_euclid(360)
}

fn rotation_to_pdfium(rotation: i32) -> Option<PdfPageRenderRotation> {
    match normalize_rotation(rotation) {
        90 => Some(PdfPageRenderRotation::Degrees90),
        180 => Some(PdfPageRenderRotation::Degrees180),
        270 => Some(PdfPageRenderRotation::Degrees270),
        _ => None,
    }
}

fn raster_dimensions(css_width: f32, css_height: f32, device_pixel_ratio: f32) -> (u32, u32) {
    let mut width = (css_width * device_pixel_ratio).ceil().max(1.0);
    let mut height = (css_height * device_pixel_ratio).ceil().max(1.0);
    let pixels = width * height;
    if pixels > MAX_RENDER_PIXELS || width.max(height) > MAX_JPEG_SIDE {
        let factor = (MAX_RENDER_PIXELS / pixels)
            .sqrt()
            .min(MAX_JPEG_SIDE / width.max(height));
        width = (width * factor).ceil().max(1.0);
        height = (height * factor).ceil().max(1.0);
    }

    let width = width as u32;
    let aligned_width = width.saturating_add(3) & !3;

    // Rounding and the four-pixel BGR stride can push us back over budget.
    let width = aligned_width.clamp(4, MAX_JPEG_SIDE as u32);
    let max_height = (MAX_JPEG_SIDE as u32).min(MAX_RENDER_PIXELS as u32 / width);
    (width, (height as u32).clamp(1, max_height))
}

#[allow(dead_code)]
fn _is_pdf(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jpeg_keeps_gray_levels_and_colour_channels_in_rgb_order() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("page.jpg");
        let mut gray = [0, 64, 128, 255]
            .into_iter()
            .flat_map(|level| [level; 16 * 8 * 3])
            .collect::<Vec<_>>();
        write_page_jpeg(&path, &mut gray, 16, 32).unwrap();
        let image = image::open(&path).unwrap();
        assert_eq!(image.color(), image::ColorType::L8);
        for (row, level) in [0, 64, 128, 255].into_iter().enumerate() {
            assert!(
                image.as_luma8().unwrap().get_pixel(8, row as u32 * 8 + 4)[0].abs_diff(level) <= 2
            );
        }

        // A single coloured line at the very end must prevent grayscale
        // conversion and must not bleed into the adjacent white line.
        let mut rgb = vec![255; 16 * 16 * 3];
        for (index, pixel) in rgb[15 * 16 * 3..].chunks_exact_mut(3).enumerate() {
            pixel.copy_from_slice(if index < 8 {
                &[255, 0, 0]
            } else {
                &[0, 0, 255]
            });
        }
        write_page_jpeg(&path, &mut rgb, 16, 16).unwrap();
        let image = image::open(&path).unwrap().to_rgb8();
        assert!(image.get_pixel(4, 15)[0] > 240 && image.get_pixel(4, 15)[2] < 15);
        assert!(image.get_pixel(12, 15)[2] > 240 && image.get_pixel(12, 15)[0] < 15);
        assert!(image.get_pixel(4, 14).0.iter().all(|&value| value > 240));
    }

    #[test]
    fn truncated_jpeg_is_replaced_and_failed_publication_leaves_no_temporary_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("page.jpg");
        fs::write(&path, [0xff, 0xd8, 0xff, 0xe0, 0x00]).unwrap();
        assert!(!is_complete_jpeg(&path));
        write_page_jpeg(&path, &mut [255; 12], 4, 1).unwrap();
        assert!(is_complete_jpeg(&path));
        let blocked = dir.path().join("blocked.jpg");
        fs::create_dir(&blocked).unwrap();
        assert!(write_page_jpeg(&blocked, &mut [0; 12], 4, 1).is_err());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn raster_respects_pixel_and_jpeg_limits_after_stride_alignment() {
        for (w, h) in [(1785.83, 2525.67), (1e7, 1.), (1., 1e7), (0., 0.)] {
            let (width, height) = raster_dimensions(w, h, 1.5);
            assert!(width > 0 && height > 0);
            assert_eq!(width % 4, 0);
            assert!(width.max(height) <= MAX_JPEG_SIDE as u32);
            assert!(u64::from(width) * u64::from(height) <= MAX_RENDER_PIXELS as u64);
        }
    }

    #[test]
    fn pruning_preserves_a_recently_revisited_document() {
        let dir = tempfile::tempdir().unwrap();
        let stale = dir.path().join("b");
        let revisited = dir.path().join("a");
        for folder in [&stale, &revisited] {
            fs::create_dir(folder).unwrap();
            fs::write(folder.join("page.jpg"), [0; 32]).unwrap();
        }
        File::create(stale.join(".last-used"))
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_secs(10))
            .unwrap();
        File::create(revisited.join(".last-used")).unwrap();
        prune_cache_root(dir.path(), &HashSet::new(), 48, 32, &PdfRenderer::default());
        assert!(revisited.exists() && !stale.exists());
    }

    #[test]
    fn accepts_a_complete_pdf_snapshot() {
        let bytes = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\nstartxref\n9\n%%EOF\n";
        assert!(validate_pdf_bytes(bytes).is_ok());
    }

    #[test]
    fn rejects_a_pdf_without_an_end_marker() {
        let bytes = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n";
        assert_eq!(
            validate_pdf_bytes(bytes),
            Err("PDF end marker is missing".to_string())
        );
    }

    #[test]
    fn rejects_data_without_a_pdf_header() {
        let bytes = b"not a pdf\n%%EOF\n";
        assert_eq!(
            validate_pdf_bytes(bytes),
            Err("PDF header is missing".to_string())
        );
    }

    #[test]
    fn retries_until_a_fresh_pdf_snapshot_is_stable() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "datatex-pdf-snapshot-{}-{}.pdf",
            std::process::id(),
            unique
        ));
        let bytes = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\nstartxref\n9\n%%EOF\n";
        fs::write(&path, bytes).expect("test PDF should be written");

        let snapshot = read_stable_pdf_snapshot(path.to_string_lossy().as_ref())
            .expect("fresh PDF should become stable within the bounded retries");

        assert_eq!(snapshot.bytes, bytes);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn prune_cache_keeps_active_documents_and_bounds_inactive_bytes() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "datatex-pdf-cache-{}-{}",
            std::process::id(),
            unique
        ));
        let active = root.join("active-doc");
        let stale_a = root.join("stale-a");
        let stale_b = root.join("stale-b");
        for dir in [&active, &stale_a, &stale_b] {
            fs::create_dir_all(dir).expect("cache dir should be created");
            fs::write(dir.join("page.jpg"), vec![7_u8; 200]).expect("cache page should be written");
        }
        let active_ids: HashSet<String> = ["active-doc".to_string()].into_iter().collect();

        prune_cache_root(&root, &active_ids, 250, 100, &PdfRenderer::default());

        assert!(active.exists(), "active document cache must be kept");
        let remaining_inactive: u64 = [&stale_a, &stale_b]
            .iter()
            .filter(|dir| dir.exists())
            .map(|dir| directory_size(dir))
            .sum();
        assert!(remaining_inactive <= 100);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn concurrent_pdfium_requests_share_one_initialization() {
        const REQUEST_COUNT: usize = 8;
        let barrier = Arc::new(std::sync::Barrier::new(REQUEST_COUNT));
        let handles = (0..REQUEST_COUNT)
            .map(|_| {
                let barrier = barrier.clone();
                thread::spawn(move || {
                    barrier.wait();
                    pdfium_instance().map(|pdfium| pdfium as *const Pdfium as usize)
                })
            })
            .collect::<Vec<_>>();
        let results = handles
            .into_iter()
            .map(|handle| {
                handle
                    .join()
                    .expect("concurrent Pdfium initialization must never panic")
            })
            .collect::<Vec<_>>();

        let initialized = results[0].is_ok();
        assert!(
            results.iter().all(|result| result.is_ok() == initialized),
            "all callers must observe the same cached initialization result"
        );
        if let Ok(first_pointer) = results[0] {
            assert!(
                results
                    .iter()
                    .all(|result| result.as_ref() == Ok(&first_pointer)),
                "all callers must receive the same Pdfium instance"
            );
        }
    }

    #[test]
    fn shared_document_survives_eviction_and_concurrent_cache_misses_when_configured() {
        let Ok(path) = std::env::var("DATATEX_PDF_BENCH_PATH") else {
            return;
        };
        let renderer = PdfRenderer::default();
        let doc = renderer.open_document(path.clone()).unwrap();
        assert!(renderer.open_document(path).unwrap().cache_hit);
        renderer.close_document(&doc.doc_id).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let cache_dir = dir.path().join(&doc.doc_id);
        renderer
            .lock_documents()
            .unwrap()
            .get_mut(&doc.doc_id)
            .unwrap()
            .cache_dir = cache_dir;
        let request = PdfiumRenderPageRequest {
            doc_id: doc.doc_id,
            page_number: 1,
            scale: 0.5,
            rotation: 90,
            device_pixel_ratio: 1.5,
        };
        // The cache directory is missing. Both callers want the same path.
        let results = thread::scope(|scope| {
            let first = scope.spawn(|| renderer.render_page(request.clone()).unwrap());
            let second = renderer.render_page(request.clone()).unwrap();
            [first.join().unwrap(), second]
        });
        assert_ne!(results[0].cache_hit, results[1].cache_hit);
        assert_eq!(results[0].image_path, results[1].image_path);
        let image = &results[0].image_path;
        assert_eq!(
            image::image_dimensions(image).unwrap(),
            (results[0].width, results[0].height)
        );
        // Simulate a scan that started before the viewer opened this file.
        prune_cache_root(dir.path(), &HashSet::new(), 0, 0, &renderer);
        assert!(is_complete_jpeg(Path::new(image)));
        let mut bytes = fs::read(image).unwrap();
        bytes.truncate(bytes.len() / 2);
        fs::write(image, bytes).unwrap();
        assert!(!renderer.render_page(request.clone()).unwrap().cache_hit);
        assert!(renderer.render_page(request).unwrap().cache_hit);
    }

    #[test]
    fn plain_text_batches_match_selectable_text_when_configured() {
        let Ok(path) = std::env::var("DATATEX_PDF_BENCH_PATH") else {
            return;
        };
        let renderer = PdfRenderer::default();
        let doc = renderer.open_document(path).unwrap();
        let pages = [doc.num_pages, 1];
        let batch = renderer.extract_text_batch(&doc.doc_id, &pages).unwrap();
        for (page, text) in pages.into_iter().zip(batch) {
            let layout = renderer
                .extract_page_text(doc.doc_id.clone(), page)
                .unwrap();
            assert_eq!(text, Some(layout.text));
        }
        assert!(renderer.extract_text_batch(&doc.doc_id, &[0]).is_err());
        assert!(renderer.extract_text_batch(&doc.doc_id, &[1; 9]).is_err());
    }

    #[test]
    fn benchmark_pdfium_document_when_configured() {
        let path = match std::env::var("DATATEX_PDF_BENCH_PATH") {
            Ok(path) => path,
            Err(_) => return,
        };
        let page_number = std::env::var("DATATEX_PDF_BENCH_PAGE")
            .ok()
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(1);
        let scale = std::env::var("DATATEX_PDF_BENCH_SCALE")
            .ok()
            .and_then(|value| value.parse::<f32>().ok())
            .unwrap_or(1.25);
        let device_pixel_ratio = std::env::var("DATATEX_PDF_BENCH_DPR")
            .ok()
            .and_then(|value| value.parse::<f32>().ok())
            .unwrap_or(MIN_DEVICE_PIXEL_RATIO);
        let renderer = PdfRenderer::default();
        let document = renderer
            .open_document(path)
            .expect("benchmark PDF should open");
        let request = PdfiumRenderPageRequest {
            doc_id: document.doc_id.clone(),
            page_number,
            scale,
            rotation: 0,
            device_pixel_ratio,
        };

        let initial = renderer
            .render_page(request.clone())
            .expect("initial benchmark page should render");
        let cold = if initial.cache_hit {
            fs::remove_file(&initial.image_path)
                .expect("existing benchmark cache entry should be removable");
            renderer
                .render_page(request.clone())
                .expect("cold benchmark page should render")
        } else {
            initial
        };
        let warm = renderer
            .render_page(request)
            .expect("warm benchmark page should render");

        assert!(!cold.cache_hit);
        assert!(warm.cache_hit);
        eprintln!(
            "PDFIUM_BENCH pages={} open_ms={} page={} scale={} dpr={} raster={}x{} cold_ms={} page_load_ms={} pdfium_ms={} encode_ms={} warm_ms={}",
            document.num_pages,
            document.open_time_ms,
            page_number,
            scale,
            device_pixel_ratio,
            cold.width,
            cold.height,
            cold.render_time_ms,
            cold.page_load_time_ms,
            cold.raster_time_ms,
            cold.encode_time_ms,
            warm.render_time_ms,
        );
    }
}
