//! App-local DirectWrite proxy (`dwrite.dll`) for Herdr on Windows.
//!
//! Forwards `DWriteCreateFactory` to `System32\dwrite.dll` and hooks
//! `IDWriteFactory*::CreateGlyphRunAnalysis` to apply `render.json`
//! (`aliased` / `grayscale` / `cleartype`) for the configured font or scope.

use std::ffi::c_void;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RenderMode {
    Aliased,
    Grayscale,
    Crisp,
    ClearType,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RenderScope {
    All,
    Font,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RenderConfig {
    pub mode: RenderMode,
    pub fonts: Vec<String>,
    pub scope: RenderScope,
    pub zoom_mode: RenderMode,
}

impl Default for RenderConfig {
    fn default() -> Self {
        Self {
            mode: RenderMode::ClearType,
            fonts: Vec::new(),
            scope: RenderScope::All,
            zoom_mode: RenderMode::ClearType,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum BitmapGridKind {
    None,
    Terminus,
    Base(u8),
}

impl BitmapGridKind {
    fn from_family(family: &str) -> Self {
        let lower = family.trim().to_ascii_lowercase();
        if lower.starts_with("terminus") {
            Self::Terminus
        } else if let Some(base) = bitmap_grid_base_px_lower(&lower) {
            Self::Base(base as u8)
        } else {
            Self::None
        }
    }

    #[inline]
    fn is_native_size(self, effective_px: f32) -> Option<bool> {
        if !effective_px.is_finite() || effective_px <= 0.0 {
            return None;
        }
        match self {
            Self::None => None,
            Self::Terminus => {
                const STRIKES: [f32; 9] = [12.0, 14.0, 16.0, 18.0, 20.0, 22.0, 24.0, 28.0, 32.0];
                Some(STRIKES.iter().any(|&px| (effective_px - px).abs() <= 0.08))
            }
            Self::Base(base) => Some(is_native_bitmap_multiple(effective_px, base as f32)),
        }
    }
}

fn bitmap_grid_base_px_lower(lower: &str) -> Option<f32> {
    if lower.starts_with("bigblueterm") || lower.starts_with("profont") {
        Some(12.0)
    } else if lower == "fixed 6x13" || lower.starts_with("fixed6x13") {
        Some(13.0)
    } else if lower.starts_with("gohufont") {
        Some(14.0)
    } else if lower == "glass tty vt220" {
        Some(20.0)
    } else if lower == "print char 21" || lower == "pet me 64" || lower == "c64 pro mono" {
        Some(8.0)
    } else if lower == "topaz unicode ks13" || lower.contains("ibm mda") || lower == "atari st 8x16" {
        // IBM MDA recreations and Atari ST 8x16 draw 100-unit pixels on a 1600-unit em: native at 16 ppem.
        Some(16.0)
    } else if lower.contains("ibm vga")
        || lower.contains("perfect dos vga")
        || lower.starts_with("fixedsys excelsior")
        || lower == "vt323"
    {
        Some(16.0)
    } else {
        None
    }
}

#[cfg_attr(not(test), allow(dead_code))]
fn bitmap_grid_base_px(family: &str) -> Option<f32> {
    bitmap_grid_base_px_lower(&family.trim().to_ascii_lowercase())
}

#[cfg_attr(not(test), allow(dead_code))]
fn is_native_bitmap_size(family: &str, effective_px: f32) -> Option<bool> {
    BitmapGridKind::from_family(family).is_native_size(effective_px)
}

fn is_native_bitmap_multiple(effective_px: f32, base_px: f32) -> bool {
    if !effective_px.is_finite()
        || !base_px.is_finite()
        || effective_px <= 0.0
        || base_px <= 0.0
    {
        return false;
    }
    let nearest = (effective_px / base_px).round();
    nearest >= 1.0 && (effective_px - nearest * base_px).abs() <= 0.08
}

impl RenderConfig {
    pub fn matches_family(&self, family: &str) -> bool {
        if self.scope == RenderScope::All || self.fonts.is_empty() {
            return true;
        }
        let needle = family.trim().to_ascii_lowercase();
        self.fonts.iter().any(|f| f == &needle)
    }
}

const CONFIG_POLL_MS: u64 = 50;

struct CachedConfig {
    candidates: Vec<PathBuf>,
    active_path: Option<PathBuf>,
    last_checked: Option<Instant>,
    last_modified: Option<SystemTime>,
    generation: u64,
    config: Arc<RenderConfig>,
}

static CONFIG_CACHE: OnceLock<RwLock<CachedConfig>> = OnceLock::new();
static CONFIG_EPOCH: OnceLock<Instant> = OnceLock::new();
/// Stores `(millis_since_epoch + 1)` of the last poll, or `0` when unchecked/invalidated.
static LAST_CHECKED_MS: AtomicU64 = AtomicU64::new(0);

#[inline]
fn elapsed_epoch_ms(now: Instant) -> u64 {
    let epoch = *CONFIG_EPOCH.get_or_init(|| now);
    now.saturating_duration_since(epoch).as_millis() as u64
}

fn push_unique_candidate(out: &mut Vec<PathBuf>, candidate: PathBuf) {
    if !out.iter().any(|existing| existing == &candidate) {
        out.push(candidate);
    }
}

fn resolve_render_json_candidates_with(
    dll_dir: Option<&Path>,
    herdr_app_home: Option<&str>,
    xdg_config_home: Option<&str>,
    userprofile: Option<&str>,
    home: Option<&str>,
) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(dir) = dll_dir {
        if !dir.as_os_str().is_empty() {
            push_unique_candidate(&mut candidates, dir.join("render.json"));
        }
    }
    if let Some(val) = herdr_app_home.map(str::trim).filter(|s| !s.is_empty()) {
        push_unique_candidate(&mut candidates, PathBuf::from(val).join("render.json"));
    }
    if let Some(val) = xdg_config_home.map(str::trim).filter(|s| !s.is_empty()) {
        push_unique_candidate(
            &mut candidates,
            PathBuf::from(val).join("herdr-app").join("render.json"),
        );
    }
    if let Some(val) = userprofile.map(str::trim).filter(|s| !s.is_empty()) {
        push_unique_candidate(
            &mut candidates,
            PathBuf::from(val)
                .join(".config")
                .join("herdr-app")
                .join("render.json"),
        );
    }
    if let Some(val) = home.map(str::trim).filter(|s| !s.is_empty()) {
        push_unique_candidate(
            &mut candidates,
            PathBuf::from(val)
                .join(".config")
                .join("herdr-app")
                .join("render.json"),
        );
    }
    candidates
}

fn current_dll_directory() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        win::dll_directory()
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

fn resolve_render_json_candidates() -> Vec<PathBuf> {
    let dll_dir = current_dll_directory();
    let herdr_app_home = std::env::var("HERDR_APP_HOME").ok();
    let xdg_config_home = std::env::var("XDG_CONFIG_HOME").ok();
    let userprofile = std::env::var("USERPROFILE").ok();
    let home = std::env::var("HOME").ok();
    resolve_render_json_candidates_with(
        dll_dir.as_deref(),
        herdr_app_home.as_deref(),
        xdg_config_home.as_deref(),
        userprofile.as_deref(),
        home.as_deref(),
    )
}

#[allow(dead_code)]
fn resolve_render_json_path() -> Option<PathBuf> {
    let candidates = resolve_render_json_candidates();
    candidates
        .iter()
        .find(|p| p.exists())
        .cloned()
        .or_else(|| candidates.into_iter().next())
}

fn refresh_cached_config_with<M, R>(
    guard: &mut CachedConfig,
    read_mtime: M,
    read_text: R,
) -> Arc<RenderConfig>
where
    M: FnMut(&Path) -> Result<Option<SystemTime>, ErrorKind>,
    R: FnMut(&Path) -> Result<String, ErrorKind>,
{
    let mut read_mtime = read_mtime;
    let mut read_text = read_text;
    let candidates = guard.candidates.clone();

    for path in candidates {
        let mtime = match read_mtime(&path) {
            Ok(m) => m,
            Err(ErrorKind::NotFound) => continue,
            // Preserve the cached config on sandbox/IO errors so lower-priority candidates never override it.
            Err(_) => return Arc::clone(&guard.config),
        };
        if guard.active_path.as_ref() == Some(&path) && mtime.is_some() && mtime == guard.last_modified
        {
            return Arc::clone(&guard.config);
        }
        match read_text(&path) {
            Ok(text) => {
                let parsed = parse_render_json(&text);
                guard.active_path = Some(path);
                guard.last_modified = mtime;
                if *guard.config != parsed {
                    guard.config = Arc::new(parsed);
                    guard.generation = guard.generation.wrapping_add(1);
                }
                return Arc::clone(&guard.config);
            }
            Err(ErrorKind::NotFound) => continue,
            Err(_) => return Arc::clone(&guard.config),
        }
    }

    guard.active_path = None;
    guard.last_modified = None;
    let default_cfg = RenderConfig::default();
    if *guard.config != default_cfg {
        guard.config = Arc::new(default_cfg);
        guard.generation = guard.generation.wrapping_add(1);
    }
    Arc::clone(&guard.config)
}

fn config_lock() -> &'static RwLock<CachedConfig> {
    CONFIG_CACHE.get_or_init(|| {
        RwLock::new(CachedConfig {
            candidates: resolve_render_json_candidates(),
            active_path: None,
            last_checked: None,
            last_modified: None,
            generation: 1,
            config: Arc::new(RenderConfig::default()),
        })
    })
}

fn current_config() -> (Arc<RenderConfig>, u64) {
    let lock = config_lock();
    let now = Instant::now();
    let now_ms = elapsed_epoch_ms(now);
    let last_token = LAST_CHECKED_MS.load(Ordering::Relaxed);
    if last_token != 0 && now_ms.saturating_sub(last_token - 1) < CONFIG_POLL_MS {
        if let Ok(guard) = lock.read() {
            return (Arc::clone(&guard.config), guard.generation);
        }
    }

    let Ok(mut guard) = lock.write() else {
        return (Arc::new(RenderConfig::default()), 0);
    };
    if let Some(last) = guard.last_checked {
        if now.duration_since(last) < Duration::from_millis(CONFIG_POLL_MS) {
            return (Arc::clone(&guard.config), guard.generation);
        }
    }
    guard.last_checked = Some(now);
    LAST_CHECKED_MS.store(now_ms.saturating_add(1), Ordering::Relaxed);
    let cfg = refresh_cached_config_with(
        &mut guard,
        |path| match std::fs::metadata(path) {
            Ok(meta) => Ok(meta.modified().ok()),
            Err(err) => Err(err.kind()),
        },
        |path| std::fs::read_to_string(path).map_err(|err| err.kind()),
    );
    (cfg, guard.generation)
}

pub fn parse_render_json(input: &str) -> RenderConfig {
    let mut parser = JsonScanner::new(input);
    let mut mode = RenderMode::ClearType;
    let mut zoom_mode = RenderMode::ClearType;
    let mut font_raw = String::new();
    let mut scope_raw: Option<RenderScope> = None;

    parser.skip_ws();
    if !parser.eat(b'{') {
        return RenderConfig::default();
    }
    loop {
        parser.skip_ws();
        if parser.eat(b'}') || parser.is_eof() {
            break;
        }
        let Some(key) = parser.parse_string() else {
            break;
        };
        parser.skip_ws();
        if !parser.eat(b':') {
            break;
        }
        parser.skip_ws();
        match key.as_str() {
            "antialiasingMode" => {
                if let Some(val) = parser.parse_string() {
                    mode = match val.trim().to_ascii_lowercase().as_str() {
                        "aliased" => RenderMode::Aliased,
                        "grayscale" => RenderMode::Grayscale,
                        "crisp" => RenderMode::Crisp,
                        _ => RenderMode::ClearType,
                    };
                } else {
                    parser.skip_value();
                }
            }
            "zoomAntialiasingMode" => {
                if let Some(val) = parser.parse_string() {
                    zoom_mode = match val.trim().to_ascii_lowercase().as_str() {
                        "aliased" => RenderMode::Aliased,
                        "grayscale" => RenderMode::Grayscale,
                        "crisp" => RenderMode::Crisp,
                        _ => RenderMode::ClearType,
                    };
                } else {
                    parser.skip_value();
                }
            }
            "font" => {
                if let Some(val) = parser.parse_string() {
                    font_raw = val;
                } else {
                    parser.skip_value();
                }
            }
            "scope" => {
                if let Some(val) = parser.parse_string() {
                    scope_raw = match val.trim().to_ascii_lowercase().as_str() {
                        "all" => Some(RenderScope::All),
                        "font" => Some(RenderScope::Font),
                        _ => None,
                    };
                } else {
                    parser.skip_value();
                }
            }
            _ => parser.skip_value(),
        }
        parser.skip_ws();
        let _ = parser.eat(b',');
    }

    let fonts: Vec<String> = font_raw
        .split(',')
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let scope = scope_raw.unwrap_or_else(|| {
        if fonts.is_empty() {
            RenderScope::All
        } else {
            RenderScope::Font
        }
    });

    RenderConfig {
        mode,
        fonts,
        scope,
        zoom_mode,
    }
}

struct JsonScanner<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonScanner<'a> {
    fn new(s: &'a str) -> Self {
        Self {
            bytes: s.as_bytes(),
            pos: 0,
        }
    }

    fn is_eof(&self) -> bool {
        self.pos >= self.bytes.len()
    }

    fn skip_ws(&mut self) {
        while let Some(&b) = self.bytes.get(self.pos) {
            if matches!(b, b' ' | b'\t' | b'\r' | b'\n') {
                self.pos += 1;
            } else {
                break;
            }
        }
    }

    fn eat(&mut self, expected: u8) -> bool {
        if self.bytes.get(self.pos) == Some(&expected) {
            self.pos += 1;
            true
        } else {
            false
        }
    }

    fn parse_string(&mut self) -> Option<String> {
        if !self.eat(b'"') {
            return None;
        }
        let mut out = String::new();
        while let Some(&b) = self.bytes.get(self.pos) {
            self.pos += 1;
            match b {
                b'"' => return Some(out),
                b'\\' => {
                    let &esc = self.bytes.get(self.pos)?;
                    self.pos += 1;
                    match esc {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{0008}'),
                        b'f' => out.push('\u{000c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let code = self.parse_hex4()?;
                            if (0xD800..=0xDBFF).contains(&code)
                                && self.bytes.get(self.pos..self.pos + 2) == Some(b"\\u")
                            {
                                let save = self.pos;
                                self.pos += 2;
                                if let Some(low) = self.parse_hex4() {
                                    if (0xDC00..=0xDFFF).contains(&low) {
                                        let combined = 0x10000
                                            + (((code as u32 - 0xD800) << 10)
                                                | (low as u32 - 0xDC00));
                                        if let Some(ch) = char::from_u32(combined) {
                                            out.push(ch);
                                            continue;
                                        }
                                    }
                                }
                                self.pos = save;
                            }
                            if let Some(ch) = char::from_u32(code as u32) {
                                out.push(ch);
                            }
                        }
                        other => out.push(other as char),
                    }
                }
                _ => {
                    // Preserve UTF-8 multi-byte sequences cleanly.
                    let start = self.pos - 1;
                    if b < 0x80 {
                        out.push(b as char);
                    } else {
                        let width = if b & 0xE0 == 0xC0 {
                            2
                        } else if b & 0xF0 == 0xE0 {
                            3
                        } else {
                            4
                        };
                        let end = (start + width).min(self.bytes.len());
                        if let Ok(slice) = std::str::from_utf8(&self.bytes[start..end]) {
                            out.push_str(slice);
                        }
                        self.pos = end;
                    }
                }
            }
        }
        None
    }

    fn parse_hex4(&mut self) -> Option<u16> {
        let hex = self.bytes.get(self.pos..self.pos + 4)?;
        let s = std::str::from_utf8(hex).ok()?;
        let val = u16::from_str_radix(s, 16).ok()?;
        self.pos += 4;
        Some(val)
    }

    fn skip_value(&mut self) {
        self.skip_ws();
        match self.bytes.get(self.pos) {
            Some(b'"') => {
                let _ = self.parse_string();
            }
            Some(b'{') | Some(b'[') => {
                let mut depth = 0usize;
                while let Some(&b) = self.bytes.get(self.pos) {
                    match b {
                        b'"' => {
                            let _ = self.parse_string();
                        }
                        b'{' | b'[' => {
                            depth += 1;
                            self.pos += 1;
                        }
                        b'}' | b']' => {
                            self.pos += 1;
                            depth = depth.saturating_sub(1);
                            if depth == 0 {
                                break;
                            }
                        }
                        _ => self.pos += 1,
                    }
                }
            }
            _ => {
                while let Some(&b) = self.bytes.get(self.pos) {
                    if matches!(b, b',' | b'}' | b']') {
                        break;
                    }
                    self.pos += 1;
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use std::cell::RefCell;
    use std::ptr::null_mut;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Mutex;

    #[repr(C)]
    #[derive(Clone, Copy, PartialEq, Eq)]
    pub struct GUID {
        pub data1: u32,
        pub data2: u16,
        pub data3: u16,
        pub data4: [u8; 8],
    }

    pub(super) fn rect_dimensions(rc: RECT) -> Option<(usize, usize)> {
        let w = usize::try_from((rc.right as i64 - rc.left as i64).max(0)).ok()?;
        let h = usize::try_from((rc.bottom as i64 - rc.top as i64).max(0)).ok()?;
        Some((w, h))
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct RECT {
        pub left: i32,
        pub top: i32,
        pub right: i32,
        pub bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct DWriteMatrix {
        pub m11: f32,
        pub m12: f32,
        pub m21: f32,
        pub m22: f32,
        pub dx: f32,
        pub dy: f32,
    }

    #[repr(C)]
    pub struct DWriteGlyphRun {
        pub font_face: *mut c_void,
        pub font_em_size: f32,
        pub glyph_count: u32,
        pub glyph_indices: *const u16,
        pub glyph_advances: *const f32,
        pub glyph_offsets: *const c_void,
        pub is_sideways: i32,
        pub bidi_level: u32,
    }

    const S_OK: i32 = 0;
    const E_FAIL: i32 = -2147467259; // 0x80004005
    const E_NOINTERFACE: i32 = -2147467262; // 0x80004002
    const E_INVALIDARG: i32 = -2147024809; // 0x80070057
    const E_POINTER: i32 = -2147467261; // 0x80004003
    const PAGE_READWRITE: u32 = 0x04;

    const DWRITE_RENDERING_MODE1_ALIASED: i32 = 1;
    const DWRITE_RENDERING_MODE1_NATURAL: i32 = 4;
    const DWRITE_RENDERING_MODE1_NATURAL_SYMMETRIC: i32 = 5;
    const DWRITE_RENDERING_MODE1_OUTLINE: i32 = 6;
    const DWRITE_MEASURING_MODE_NATURAL: i32 = 0;
    const DWRITE_GRID_FIT_MODE_ENABLED: i32 = 2;
    const DWRITE_TEXT_ANTIALIAS_MODE_CLEARTYPE: i32 = 0;
    const DWRITE_TEXT_ANTIALIAS_MODE_GRAYSCALE: i32 = 1;
    const DWRITE_TEXTURE_ALIASED_1X1: i32 = 0;
    const DWRITE_TEXTURE_CLEARTYPE_3X1: i32 = 1;

    const IID_IUNKNOWN: GUID = GUID {
        data1: 0x00000000,
        data2: 0x0000,
        data3: 0x0000,
        data4: [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46],
    };
    const IID_IDWRITE_GLYPH_RUN_ANALYSIS: GUID = GUID {
        data1: 0x7D97DBF7,
        data2: 0xE085,
        data3: 0x42D4,
        data4: [0x81, 0xE3, 0x6A, 0x88, 0x3B, 0xDE, 0xD1, 0x18],
    };
    const IID_IDWRITE_FONT_FACE3: GUID = GUID {
        data1: 0xD37D7598,
        data2: 0x09BE,
        data3: 0x4222,
        data4: [0xA2, 0x36, 0x20, 0x81, 0x34, 0x1C, 0xC1, 0xF2],
    };

    const GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT: u32 = 0x0000_0002;
    const GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS: u32 = 0x0000_0004;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
        fn GetModuleHandleExW(
            flags: u32,
            module_name: *const u16,
            module: *mut *mut c_void,
        ) -> i32;
        fn GetModuleFileNameW(module: *mut c_void, filename: *mut u16, size: u32) -> u32;
        fn LoadLibraryW(file_name: *const u16) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, proc_name: *const u8) -> *mut c_void;
        fn VirtualProtect(
            address: *mut c_void,
            size: usize,
            new_protect: u32,
            old_protect: *mut u32,
        ) -> i32;
    }

    pub(super) fn dll_directory() -> Option<PathBuf> {
        unsafe {
            let mut module: *mut c_void = std::ptr::null_mut();
            let ok = GetModuleHandleExW(
                GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT
                    | GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS,
                dll_directory as *const c_void as *const u16,
                &mut module,
            );
            if ok == 0 || module.is_null() {
                return None;
            }
            let mut size = 260usize;
            loop {
                let mut buf = vec![0u16; size];
                let len = GetModuleFileNameW(module, buf.as_mut_ptr(), buf.len() as u32) as usize;
                if len == 0 {
                    return None;
                }
                if len < buf.len() {
                    let path = PathBuf::from(String::from_utf16_lossy(&buf[..len]));
                    return path.parent().map(|p| p.to_path_buf());
                }
                if size >= 32_768 {
                    return None;
                }
                size *= 2;
            }
        }
    }

    type DWriteCreateFactoryFn =
        unsafe extern "system" fn(u32, *const GUID, *mut *mut c_void) -> i32;
    type CreateGlyphRunAnalysis0Fn = unsafe extern "system" fn(
        *mut c_void,
        *const DWriteGlyphRun,
        f32,
        *const c_void,
        i32,
        i32,
        f32,
        f32,
        *mut *mut c_void,
    ) -> i32;
    type CreateGlyphRunAnalysis2Fn = unsafe extern "system" fn(
        *mut c_void,
        *const DWriteGlyphRun,
        *const c_void,
        i32,
        i32,
        i32,
        i32,
        f32,
        f32,
        *mut *mut c_void,
    ) -> i32;

    static REAL_CREATE_FACTORY: OnceLock<Option<DWriteCreateFactoryFn>> = OnceLock::new();
    static PATCHED_VTABLES: OnceLock<Mutex<Vec<usize>>> = OnceLock::new();
    static ORIG_SLOT_23: OnceLock<CreateGlyphRunAnalysis0Fn> = OnceLock::new();
    static ORIG_SLOT_30: OnceLock<CreateGlyphRunAnalysis2Fn> = OnceLock::new();
    static ORIG_SLOT_31: OnceLock<CreateGlyphRunAnalysis2Fn> = OnceLock::new();

    unsafe fn resolve_real_dwrite() -> Option<DWriteCreateFactoryFn> {
        *REAL_CREATE_FACTORY.get_or_init(|| {
            let mut buf = [0u16; 512];
            let len = GetSystemDirectoryW(buf.as_mut_ptr(), 480) as usize;
            if len == 0 || len >= 480 {
                return None;
            }
            let suffix: Vec<u16> = "\\dwrite.dll\0".encode_utf16().collect();
            buf[len..len + suffix.len()].copy_from_slice(&suffix);
            let module = LoadLibraryW(buf.as_ptr());
            if module.is_null() {
                return None;
            }
            let sym = GetProcAddress(module, b"DWriteCreateFactory\0".as_ptr());
            if sym.is_null() {
                return None;
            }
            Some(std::mem::transmute::<*mut c_void, DWriteCreateFactoryFn>(
                sym,
            ))
        })
    }

    unsafe fn vtable_of(obj: *mut c_void) -> *mut usize {
        *(obj as *const *mut usize)
    }

    unsafe fn com_release(obj: *mut c_void) {
        if obj.is_null() {
            return;
        }
        let release: unsafe extern "system" fn(*mut c_void) -> u32 =
            std::mem::transmute(*vtable_of(obj).add(2));
        release(obj);
    }

    unsafe fn effective_glyph_run_px(
        glyph_run: *const DWriteGlyphRun,
        pixels_per_dip: f32,
        transform: *const c_void,
    ) -> f32 {
        if glyph_run.is_null() {
            return 0.0;
        }
        let run = &*glyph_run;
        if !run.font_em_size.is_finite() || run.font_em_size <= 0.0 {
            return 0.0;
        }
        let dip = if pixels_per_dip.is_finite() && pixels_per_dip > 0.0 {
            pixels_per_dip
        } else {
            1.0
        };
        let mat_scale = if transform.is_null() {
            1.0
        } else {
            let m = &*(transform as *const DWriteMatrix);
            let sq = if run.is_sideways != 0 {
                m.m11 * m.m11 + m.m12 * m.m12
            } else {
                m.m21 * m.m21 + m.m22 * m.m22
            };
            let s = if sq.is_finite() && sq > 0.0 {
                sq.sqrt()
            } else {
                1.0
            };
            if s.is_finite() && s > 0.0 {
                s
            } else {
                1.0
            }
        };
        run.font_em_size * dip * mat_scale
    }

    const FACE_CACHE_LEN: usize = 16;

    #[derive(Clone, Copy)]
    struct FaceCacheEntry {
        ptr: usize,
        vtbl: usize,
        face_index: u32,
        glyph_count: u16,
        config_gen: u64,
        matched: bool,
        bitmap: BitmapGridKind,
    }

    impl FaceCacheEntry {
        const EMPTY: Self = Self {
            ptr: 0,
            vtbl: 0,
            face_index: 0,
            glyph_count: 0,
            config_gen: 0,
            matched: false,
            bitmap: BitmapGridKind::None,
        };
    }

    struct FaceCache {
        entries: [FaceCacheEntry; FACE_CACHE_LEN],
        next_evict: usize,
    }

    impl FaceCache {
        const fn new() -> Self {
            Self {
                entries: [FaceCacheEntry::EMPTY; FACE_CACHE_LEN],
                next_evict: 0,
            }
        }

        #[inline]
        fn lookup(
            &self,
            ptr: usize,
            vtbl: usize,
            face_index: u32,
            glyph_count: u16,
            config_gen: u64,
        ) -> Option<(bool, BitmapGridKind)> {
            for e in &self.entries {
                if e.ptr == ptr
                    && e.config_gen == config_gen
                    && e.vtbl == vtbl
                    && e.glyph_count == glyph_count
                    && e.face_index == face_index
                {
                    return Some((e.matched, e.bitmap));
                }
            }
            None
        }

        #[inline]
        fn insert(&mut self, entry: FaceCacheEntry) {
            for e in &mut self.entries {
                if e.ptr == entry.ptr && e.vtbl == entry.vtbl {
                    *e = entry;
                    return;
                }
            }
            self.entries[self.next_evict] = entry;
            self.next_evict = (self.next_evict + 1) % FACE_CACHE_LEN;
        }
    }

    thread_local! {
        static FACE_CACHE: RefCell<FaceCache> = const { RefCell::new(FaceCache::new()) };
        static TEX_SCRATCH: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    }

    const MAX_RETAINED_SCRATCH_BYTES: usize = 1024 * 1024;

    #[inline]
    fn with_scratch_buf<R>(len: usize, f: impl FnOnce(&mut [u8]) -> R) -> R {
        TEX_SCRATCH.with(|cell| {
            if let Ok(mut buf) = cell.try_borrow_mut() {
                if buf.len() < len {
                    buf.resize(len, 0);
                }
                let result = f(&mut buf[..len]);
                if buf.capacity() > MAX_RETAINED_SCRATCH_BYTES {
                    buf.clear();
                    buf.shrink_to(MAX_RETAINED_SCRATCH_BYTES);
                }
                result
            } else {
                let mut fallback = vec![0u8; len];
                f(&mut fallback)
            }
        })
    }

    #[inline]
    unsafe fn font_face_fingerprint(font_face: *mut c_void) -> (usize, u32, u16) {
        let vt = vtable_of(font_face);
        // IDWriteFontFace: slot 5 = GetIndex() -> UINT32, slot 9 = GetGlyphCount() -> UINT16.
        let get_index: unsafe extern "system" fn(*mut c_void) -> u32 =
            std::mem::transmute(*vt.add(5));
        let get_glyph_count: unsafe extern "system" fn(*mut c_void) -> u16 =
            std::mem::transmute(*vt.add(9));
        (vt as usize, get_index(font_face), get_glyph_count(font_face))
    }

    unsafe fn resolve_face_match(
        font_face: *mut c_void,
        config: &RenderConfig,
        config_gen: u64,
        all_fonts: bool,
    ) -> (bool, BitmapGridKind) {
        let ptr = font_face as usize;
        let (vtbl, face_index, glyph_count) = font_face_fingerprint(font_face);
        if config_gen != 0 {
            if let Some(hit) = FACE_CACHE.with(|c| {
                c.try_borrow()
                    .ok()
                    .and_then(|cache| cache.lookup(ptr, vtbl, face_index, glyph_count, config_gen))
            }) {
                return hit;
            }
        }

        let qi: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> i32 =
            std::mem::transmute(*vtable_of(font_face).add(0));
        let mut face3: *mut c_void = null_mut();
        if qi(font_face, &IID_IDWRITE_FONT_FACE3, &mut face3) < 0 || face3.is_null() {
            return (all_fonts, BitmapGridKind::None);
        }
        // IDWriteFontFace3::GetFamilyNames is vtable slot 40.
        let get_family_names: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32 =
            std::mem::transmute(*vtable_of(face3).add(40));
        let mut names: *mut c_void = null_mut();
        let hr = get_family_names(face3, &mut names);
        com_release(face3);
        if hr < 0 || names.is_null() {
            return (all_fonts, BitmapGridKind::None);
        }

        // IDWriteLocalizedStrings: slot 3 GetCount, slot 7 GetStringLength, slot 8 GetString.
        let names_vt = vtable_of(names);
        let get_count: unsafe extern "system" fn(*mut c_void) -> u32 =
            std::mem::transmute(*names_vt.add(3));
        let get_len: unsafe extern "system" fn(*mut c_void, u32, *mut u32) -> i32 =
            std::mem::transmute(*names_vt.add(7));
        let get_str: unsafe extern "system" fn(*mut c_void, u32, *mut u16, u32) -> i32 =
            std::mem::transmute(*names_vt.add(8));

        let count = get_count(names);
        let mut matched = all_fonts;
        let mut bitmap = BitmapGridKind::None;
        let mut stack_buf = [0u16; 128];
        for idx in 0..count {
            let mut str_len: u32 = 0;
            if get_len(names, idx, &mut str_len) < 0 || str_len == 0 || str_len > 512 {
                continue;
            }
            let needed = str_len as usize + 1;
            let family = if needed <= stack_buf.len() {
                if get_str(names, idx, stack_buf.as_mut_ptr(), needed as u32) >= 0 {
                    Some(String::from_utf16_lossy(&stack_buf[..str_len as usize]))
                } else {
                    None
                }
            } else {
                let mut heap_buf = vec![0u16; needed];
                if get_str(names, idx, heap_buf.as_mut_ptr(), needed as u32) >= 0 {
                    Some(String::from_utf16_lossy(&heap_buf[..str_len as usize]))
                } else {
                    None
                }
            };
            if let Some(family) = family {
                if !matched && config.matches_family(&family) {
                    matched = true;
                }
                if bitmap == BitmapGridKind::None {
                    let kind = BitmapGridKind::from_family(&family);
                    if kind != BitmapGridKind::None {
                        bitmap = kind;
                    }
                }
                if matched && bitmap != BitmapGridKind::None {
                    break;
                }
            }
        }
        com_release(names);

        if config_gen != 0 {
            FACE_CACHE.with(|c| {
                if let Ok(mut cache) = c.try_borrow_mut() {
                    cache.insert(FaceCacheEntry {
                        ptr,
                        vtbl,
                        face_index,
                        glyph_count,
                        config_gen,
                        matched,
                        bitmap,
                    });
                }
            });
        }

        (matched, bitmap)
    }

    unsafe fn resolve_effective_mode(
        glyph_run: *const DWriteGlyphRun,
        pixels_per_dip: f32,
        transform: *const c_void,
        config: &RenderConfig,
        config_gen: u64,
    ) -> Option<RenderMode> {
        if config.mode == RenderMode::ClearType {
            return None;
        }
        let all_fonts = config.scope == RenderScope::All || config.fonts.is_empty();
        if glyph_run.is_null() {
            return all_fonts.then_some(config.mode);
        }
        let font_face = (*glyph_run).font_face;
        if font_face.is_null() {
            return all_fonts.then_some(config.mode);
        }

        let (matched, bitmap) = resolve_face_match(font_face, config, config_gen, all_fonts);
        if !matched {
            return None;
        }
        if config.mode == RenderMode::Aliased && bitmap != BitmapGridKind::None {
            let eff_px = effective_glyph_run_px(glyph_run, pixels_per_dip, transform);
            if eff_px > 0.0 && bitmap.is_native_size(eff_px) == Some(false) {
                return Some(config.zoom_mode);
            }
        }
        Some(config.mode)
    }

    #[repr(C)]
    struct MonoAnalysisVtbl {
        query_interface:
            unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> i32,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        get_alpha_texture_bounds: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32,
        create_alpha_texture:
            unsafe extern "system" fn(*mut c_void, i32, *const RECT, *mut u8, u32) -> i32,
        get_alpha_blend_params: unsafe extern "system" fn(
            *mut c_void,
            *mut c_void,
            *mut f32,
            *mut f32,
            *mut f32,
        ) -> i32,
    }

    static MONO_ANALYSIS_VTBL: MonoAnalysisVtbl = MonoAnalysisVtbl {
        query_interface: mono_query_interface,
        add_ref: mono_add_ref,
        release: mono_release,
        get_alpha_texture_bounds: mono_get_alpha_texture_bounds,
        create_alpha_texture: mono_create_alpha_texture,
        get_alpha_blend_params: mono_get_alpha_blend_params,
    };

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum AnalysisAdapter {
        PromoteAliasedTo3x1,
        AverageClearTypeToGray,
        ClearTypeWith1x1Fallback,
    }

    #[repr(C)]
    struct MonoGlyphRunAnalysis {
        vtbl: *const MonoAnalysisVtbl,
        ref_count: AtomicU32,
        inner: *mut c_void,
        adapter: AnalysisAdapter,
    }

    impl MonoGlyphRunAnalysis {
        unsafe fn wrap(inner: *mut c_void, adapter: AnalysisAdapter) -> *mut c_void {
            Box::into_raw(Box::new(Self {
                vtbl: &MONO_ANALYSIS_VTBL,
                ref_count: AtomicU32::new(1),
                inner,
                adapter,
            })) as *mut c_void
        }
    }

    unsafe extern "system" fn mono_query_interface(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> i32 {
        if ppv.is_null() {
            return E_POINTER;
        }
        if riid.is_null() {
            *ppv = null_mut();
            return E_NOINTERFACE;
        }
        let id = *riid;
        if id == IID_IUNKNOWN || id == IID_IDWRITE_GLYPH_RUN_ANALYSIS {
            mono_add_ref(this);
            *ppv = this;
            return S_OK;
        }
        *ppv = null_mut();
        E_NOINTERFACE
    }

    unsafe extern "system" fn mono_add_ref(this: *mut c_void) -> u32 {
        let obj = &*(this as *const MonoGlyphRunAnalysis);
        obj.ref_count.fetch_add(1, Ordering::Relaxed) + 1
    }

    unsafe extern "system" fn mono_release(this: *mut c_void) -> u32 {
        let obj = &*(this as *const MonoGlyphRunAnalysis);
        let prev = obj.ref_count.fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            let boxed = Box::from_raw(this as *mut MonoGlyphRunAnalysis);
            com_release(boxed.inner);
            0
        } else {
            prev - 1
        }
    }

    unsafe extern "system" fn mono_get_alpha_texture_bounds(
        this: *mut c_void,
        texture_type: i32,
        texture_bounds: *mut RECT,
    ) -> i32 {
        let obj = &*(this as *const MonoGlyphRunAnalysis);
        let mapped = match obj.adapter {
            AnalysisAdapter::AverageClearTypeToGray => DWRITE_TEXTURE_CLEARTYPE_3X1,
            AnalysisAdapter::ClearTypeWith1x1Fallback => {
                if texture_type == DWRITE_TEXTURE_ALIASED_1X1 {
                    DWRITE_TEXTURE_CLEARTYPE_3X1
                } else {
                    texture_type
                }
            }
            AnalysisAdapter::PromoteAliasedTo3x1 => {
                if texture_type == DWRITE_TEXTURE_CLEARTYPE_3X1 {
                    DWRITE_TEXTURE_ALIASED_1X1
                } else {
                    texture_type
                }
            }
        };
        let get_bounds: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32 =
            std::mem::transmute(*vtable_of(obj.inner).add(3));
        get_bounds(obj.inner, mapped, texture_bounds)
    }

    unsafe extern "system" fn mono_create_alpha_texture(
        this: *mut c_void,
        texture_type: i32,
        texture_bounds: *const RECT,
        alpha_values: *mut u8,
        buffer_size: u32,
    ) -> i32 {
        let obj = &*(this as *const MonoGlyphRunAnalysis);
        let create_tex: unsafe extern "system" fn(
            *mut c_void,
            i32,
            *const RECT,
            *mut u8,
            u32,
        ) -> i32 = std::mem::transmute(*vtable_of(obj.inner).add(4));
        let average_cleartype_inner =
            obj.adapter == AnalysisAdapter::AverageClearTypeToGray
                || (obj.adapter == AnalysisAdapter::ClearTypeWith1x1Fallback
                    && texture_type == DWRITE_TEXTURE_ALIASED_1X1);
        if average_cleartype_inner {
            if texture_bounds.is_null() || alpha_values.is_null() {
                return E_INVALIDARG;
            }
            if texture_type != DWRITE_TEXTURE_ALIASED_1X1
                && texture_type != DWRITE_TEXTURE_CLEARTYPE_3X1
            {
                return create_tex(
                    obj.inner,
                    texture_type,
                    texture_bounds,
                    alpha_values,
                    buffer_size,
                );
            }
            let rc = *texture_bounds;
            let Some((w, h)) = rect_dimensions(rc) else {
                return E_INVALIDARG;
            };
            let Some(pixels) = w.checked_mul(h) else {
                return E_INVALIDARG;
            };
            if pixels == 0 {
                return S_OK;
            }
            let Some(ct_bytes) = pixels.checked_mul(3) else {
                return E_INVALIDARG;
            };
            let needed = if texture_type == DWRITE_TEXTURE_CLEARTYPE_3X1 {
                ct_bytes
            } else {
                pixels
            };
            if needed > buffer_size as usize {
                return E_INVALIDARG;
            }
            return with_scratch_buf(ct_bytes, |ct_buf| {
                let hr = create_tex(
                    obj.inner,
                    DWRITE_TEXTURE_CLEARTYPE_3X1,
                    texture_bounds,
                    ct_buf.as_mut_ptr(),
                    ct_bytes as u32,
                );
                if hr >= 0 {
                    let out = std::slice::from_raw_parts_mut(alpha_values, needed);
                    if texture_type == DWRITE_TEXTURE_CLEARTYPE_3X1 {
                        for (src, dst) in ct_buf.chunks_exact(3).zip(out.chunks_exact_mut(3)) {
                            let avg =
                                ((src[0] as u16 + src[1] as u16 + src[2] as u16 + 1) / 3) as u8;
                            dst[0] = avg;
                            dst[1] = avg;
                            dst[2] = avg;
                        }
                    } else {
                        for (src, dst) in ct_buf.chunks_exact(3).zip(out.iter_mut()) {
                            *dst =
                                ((src[0] as u16 + src[1] as u16 + src[2] as u16 + 1) / 3) as u8;
                        }
                    }
                }
                hr
            });
        }
        if obj.adapter == AnalysisAdapter::ClearTypeWith1x1Fallback
            || texture_type != DWRITE_TEXTURE_CLEARTYPE_3X1
        {
            return create_tex(
                obj.inner,
                texture_type,
                texture_bounds,
                alpha_values,
                buffer_size,
            );
        }
        if texture_bounds.is_null() || alpha_values.is_null() {
            return E_INVALIDARG;
        }
        let rc = *texture_bounds;
        let Some((w, h)) = rect_dimensions(rc) else {
            return E_INVALIDARG;
        };
        let Some(pixels) = w.checked_mul(h) else {
            return E_INVALIDARG;
        };
        if pixels == 0 {
            return S_OK;
        }
        let Some(needed) = pixels.checked_mul(3) else {
            return E_INVALIDARG;
        };
        if needed > buffer_size as usize {
            return E_INVALIDARG;
        }
        with_scratch_buf(pixels, |mono| {
            let hr = create_tex(
                obj.inner,
                DWRITE_TEXTURE_ALIASED_1X1,
                texture_bounds,
                mono.as_mut_ptr(),
                pixels as u32,
            );
            if hr >= 0 {
                let out = std::slice::from_raw_parts_mut(alpha_values, needed);
                for (&v, dst) in mono.iter().zip(out.chunks_exact_mut(3)) {
                    dst[0] = v;
                    dst[1] = v;
                    dst[2] = v;
                }
            }
            hr
        })
    }

    unsafe extern "system" fn mono_get_alpha_blend_params(
        this: *mut c_void,
        rendering_params: *mut c_void,
        blend_gamma: *mut f32,
        blend_enhanced_contrast: *mut f32,
        blend_clear_type_level: *mut f32,
    ) -> i32 {
        let obj = &*(this as *const MonoGlyphRunAnalysis);
        let get_params: unsafe extern "system" fn(
            *mut c_void,
            *mut c_void,
            *mut f32,
            *mut f32,
            *mut f32,
        ) -> i32 = std::mem::transmute(*vtable_of(obj.inner).add(5));
        get_params(
            obj.inner,
            rendering_params,
            blend_gamma,
            blend_enhanced_contrast,
            blend_clear_type_level,
        )
    }

    #[inline]
    fn smoothed_rendering_mode(rendering_mode: i32) -> i32 {
        if rendering_mode == DWRITE_RENDERING_MODE1_ALIASED
            || rendering_mode == DWRITE_RENDERING_MODE1_OUTLINE
        {
            DWRITE_RENDERING_MODE1_NATURAL_SYMMETRIC
        } else {
            rendering_mode
        }
    }

    unsafe extern "system" fn hook_slot_23(
        this: *mut c_void,
        glyph_run: *const DWriteGlyphRun,
        pixels_per_dip: f32,
        transform: *const c_void,
        rendering_mode: i32,
        measuring_mode: i32,
        origin_x: f32,
        origin_y: f32,
        out_analysis: *mut *mut c_void,
    ) -> i32 {
        let Some(&orig) = ORIG_SLOT_23.get() else {
            return E_FAIL;
        };
        let (cfg, cfg_gen) = current_config();
        if !out_analysis.is_null() {
            if let Some(effective) =
                resolve_effective_mode(glyph_run, pixels_per_dip, transform, &cfg, cfg_gen)
            {
                match effective {
                    RenderMode::Aliased => {
                        let dip = if pixels_per_dip > 0.0 {
                            pixels_per_dip
                        } else {
                            1.0
                        };
                        let sx = (origin_x * dip).round() / dip;
                        let sy = (origin_y * dip).round() / dip;
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            pixels_per_dip,
                            transform,
                            DWRITE_RENDERING_MODE1_ALIASED,
                            DWRITE_MEASURING_MODE_NATURAL,
                            sx,
                            sy,
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::PromoteAliasedTo3x1);
                            return hr;
                        }
                    }
                    RenderMode::Grayscale => {
                        // Slot 23 has no antialias_mode parameter; rasterize via ClearType and average RGB subpixels into grayscale.
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            pixels_per_dip,
                            transform,
                            smoothed_rendering_mode(rendering_mode),
                            measuring_mode,
                            origin_x,
                            origin_y,
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::AverageClearTypeToGray);
                            return hr;
                        }
                    }
                    RenderMode::Crisp => {
                        // Pixel-row-snapped natural grayscale (crisp horizontal/vertical stems, no RGB fringing).
                        let dip = if pixels_per_dip > 0.0 { pixels_per_dip } else { 1.0 };
                        let sy = (origin_y * dip).round() / dip;
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            pixels_per_dip,
                            transform,
                            DWRITE_RENDERING_MODE1_NATURAL,
                            DWRITE_MEASURING_MODE_NATURAL,
                            origin_x,
                            sy,
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::AverageClearTypeToGray);
                            return hr;
                        }
                    }
                    RenderMode::ClearType => {
                        let rm = smoothed_rendering_mode(rendering_mode);
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            pixels_per_dip,
                            transform,
                            rm,
                            measuring_mode,
                            origin_x,
                            origin_y,
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::ClearTypeWith1x1Fallback);
                            return hr;
                        }
                    }
                }
            }
        }
        orig(
            this,
            glyph_run,
            pixels_per_dip,
            transform,
            rendering_mode,
            measuring_mode,
            origin_x,
            origin_y,
            out_analysis,
        )
    }

    unsafe fn run_hook_v2_v3(
        orig: CreateGlyphRunAnalysis2Fn,
        this: *mut c_void,
        glyph_run: *const DWriteGlyphRun,
        transform: *const c_void,
        rendering_mode: i32,
        measuring_mode: i32,
        grid_fit_mode: i32,
        antialias_mode: i32,
        origin_x: f32,
        origin_y: f32,
        out_analysis: *mut *mut c_void,
    ) -> i32 {
        let (cfg, cfg_gen) = current_config();
        if !out_analysis.is_null() {
            if let Some(effective) = resolve_effective_mode(glyph_run, 1.0, transform, &cfg, cfg_gen) {
                match effective {
                    RenderMode::ClearType => {
                        let rm = smoothed_rendering_mode(rendering_mode);
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            transform,
                            rm,
                            measuring_mode,
                            DWRITE_GRID_FIT_MODE_ENABLED,
                            DWRITE_TEXT_ANTIALIAS_MODE_CLEARTYPE,
                            origin_x,
                            origin_y,
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::ClearTypeWith1x1Fallback);
                            return hr;
                        }
                    }
                    RenderMode::Aliased => {
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            transform,
                            DWRITE_RENDERING_MODE1_ALIASED,
                            DWRITE_MEASURING_MODE_NATURAL,
                            DWRITE_GRID_FIT_MODE_ENABLED,
                            DWRITE_TEXT_ANTIALIAS_MODE_GRAYSCALE,
                            origin_x.round(),
                            origin_y.round(),
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::PromoteAliasedTo3x1);
                            return hr;
                        }
                    }
                    RenderMode::Grayscale => {
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            transform,
                            smoothed_rendering_mode(rendering_mode),
                            measuring_mode,
                            grid_fit_mode,
                            DWRITE_TEXT_ANTIALIAS_MODE_GRAYSCALE,
                            origin_x,
                            origin_y,
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::PromoteAliasedTo3x1);
                            return hr;
                        }
                    }
                    RenderMode::Crisp => {
                        // Grid-fitted vertical-pixel-snapped grayscale: sharper stems than symmetric grayscale without RGB fringing.
                        let mut inner: *mut c_void = null_mut();
                        let hr = orig(
                            this,
                            glyph_run,
                            transform,
                            DWRITE_RENDERING_MODE1_NATURAL,
                            DWRITE_MEASURING_MODE_NATURAL,
                            DWRITE_GRID_FIT_MODE_ENABLED,
                            DWRITE_TEXT_ANTIALIAS_MODE_GRAYSCALE,
                            origin_x,
                            origin_y.round(),
                            &mut inner,
                        );
                        if hr >= 0 && !inner.is_null() {
                            *out_analysis = MonoGlyphRunAnalysis::wrap(inner, AnalysisAdapter::PromoteAliasedTo3x1);
                            return hr;
                        }
                    }
                }
            }
        }
        orig(
            this,
            glyph_run,
            transform,
            rendering_mode,
            measuring_mode,
            grid_fit_mode,
            antialias_mode,
            origin_x,
            origin_y,
            out_analysis,
        )
    }

    unsafe extern "system" fn hook_slot_30(
        this: *mut c_void,
        glyph_run: *const DWriteGlyphRun,
        transform: *const c_void,
        rendering_mode: i32,
        measuring_mode: i32,
        grid_fit_mode: i32,
        antialias_mode: i32,
        origin_x: f32,
        origin_y: f32,
        out_analysis: *mut *mut c_void,
    ) -> i32 {
        let Some(&orig) = ORIG_SLOT_30.get() else {
            return E_FAIL;
        };
        run_hook_v2_v3(
            orig,
            this,
            glyph_run,
            transform,
            rendering_mode,
            measuring_mode,
            grid_fit_mode,
            antialias_mode,
            origin_x,
            origin_y,
            out_analysis,
        )
    }

    unsafe extern "system" fn hook_slot_31(
        this: *mut c_void,
        glyph_run: *const DWriteGlyphRun,
        transform: *const c_void,
        rendering_mode: i32,
        measuring_mode: i32,
        grid_fit_mode: i32,
        antialias_mode: i32,
        origin_x: f32,
        origin_y: f32,
        out_analysis: *mut *mut c_void,
    ) -> i32 {
        let Some(&orig) = ORIG_SLOT_31.get() else {
            return E_FAIL;
        };
        run_hook_v2_v3(
            orig,
            this,
            glyph_run,
            transform,
            rendering_mode,
            measuring_mode,
            grid_fit_mode,
            antialias_mode,
            origin_x,
            origin_y,
            out_analysis,
        )
    }

    unsafe fn install_vtable_hooks(factory: *mut c_void) {
        let vtbl = vtable_of(factory);
        if vtbl.is_null() {
            return;
        }
        let patched = PATCHED_VTABLES.get_or_init(|| Mutex::new(Vec::new()));
        let Ok(mut list) = patched.lock() else {
            return;
        };
        let vt_addr = vtbl as usize;
        if list.contains(&vt_addr) {
            return;
        }
        let s23 = *vtbl.add(23);
        let s30 = *vtbl.add(30);
        let s31 = *vtbl.add(31);
        if s23 != hook_slot_23 as *const () as usize {
            let _ = ORIG_SLOT_23.set(std::mem::transmute(s23));
        }
        if s30 != hook_slot_30 as *const () as usize {
            let _ = ORIG_SLOT_30.set(std::mem::transmute(s30));
        }
        if s31 != hook_slot_31 as *const () as usize {
            let _ = ORIG_SLOT_31.set(std::mem::transmute(s31));
        }

        let patch_start = vtbl.add(23) as *mut c_void;
        let patch_bytes = 9 * std::mem::size_of::<usize>();
        let mut old_prot: u32 = 0;
        if VirtualProtect(patch_start, patch_bytes, PAGE_READWRITE, &mut old_prot) != 0 {
            *vtbl.add(23) = hook_slot_23 as *const () as usize;
            *vtbl.add(30) = hook_slot_30 as *const () as usize;
            *vtbl.add(31) = hook_slot_31 as *const () as usize;
            let mut ignored: u32 = 0;
            let _ = VirtualProtect(patch_start, patch_bytes, old_prot, &mut ignored);
            list.push(vt_addr);
        }
    }

    #[no_mangle]
    pub unsafe extern "system" fn DWriteCreateFactory(
        factory_type: u32,
        iid: *const GUID,
        factory: *mut *mut c_void,
    ) -> i32 {
        // Pre-warm render.json before Chromium/Electron renderer sandboxes drop filesystem access.
        let _ = super::current_config();
        let Some(real) = resolve_real_dwrite() else {
            return E_FAIL;
        };
        let hr = real(factory_type, iid, factory);
        if hr >= 0 && !factory.is_null() && !(*factory).is_null() {
            install_vtable_hooks(*factory);
        }
        hr
    }

    #[cfg(test)]
    pub fn reset_cache_for_test(path: PathBuf) {
        let lock = config_lock();
        if let Ok(mut guard) = lock.write() {
            guard.candidates = vec![path];
            guard.active_path = None;
            guard.last_checked = None;
            guard.last_modified = None;
            guard.config = Arc::new(RenderConfig::default());
            guard.generation = guard.generation.wrapping_add(1).max(1);
            LAST_CHECKED_MS.store(0, Ordering::Release);
        }
    }
}

#[cfg(target_os = "windows")]
pub use win::DWriteCreateFactory;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_render_json_modes_scopes_and_escapes() {
        assert_eq!(parse_render_json(""), RenderConfig::default());
        assert_eq!(parse_render_json("not json"), RenderConfig::default());

        assert_eq!(
            parse_render_json(r#"{"antialiasingMode": "aliased", "font": "Lucida Console"}"#),
            RenderConfig {
                mode: RenderMode::Aliased,
                fonts: vec!["lucida console".to_string()],
                scope: RenderScope::Font,
                zoom_mode: RenderMode::ClearType,
            }
        );

        assert_eq!(
            parse_render_json(
                r#"{"extra":{"nested":[1,2]},"antialiasingMode":"grayscale","font":"PxPlus \"VGA\"","scope":"all","zoomAntialiasingMode":"grayscale"}"#
            ),
            RenderConfig {
                mode: RenderMode::Grayscale,
                fonts: vec![r#"pxplus "vga""#.to_string()],
                scope: RenderScope::All,
                zoom_mode: RenderMode::Grayscale,
            }
        );

        let multi = parse_render_json(r#"{"antialiasingMode":"cleartype","font":"Lucida Console, Consolas"}"#);
        assert_eq!(multi.mode, RenderMode::ClearType);
        assert_eq!(multi.scope, RenderScope::Font);
        assert!(multi.matches_family("LUCIDA CONSOLE"));
        assert!(multi.matches_family("Consolas"));
        assert!(!multi.matches_family("JetBrains Mono"));

        let crisp = parse_render_json(r#"{"antialiasingMode":"crisp","zoomAntialiasingMode":"crisp"}"#);
        assert_eq!(crisp.mode, RenderMode::Crisp);
        assert_eq!(crisp.zoom_mode, RenderMode::Crisp);
        assert_eq!(crisp.scope, RenderScope::All);
    }

    #[test]
    fn bitmap_grid_zoom_detection_and_json_override() {
        assert_eq!(bitmap_grid_base_px("BigBlueTermPlus Nerd Font Mono"), Some(12.0));
        assert_eq!(bitmap_grid_base_px("ProFontWindows"), Some(12.0));
        assert_eq!(bitmap_grid_base_px("ProFont IIx NF"), Some(12.0));
        assert_eq!(bitmap_grid_base_px("PxPlus IBM MDA"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("Atari ST 8x16"), Some(16.0));
        assert_eq!(is_native_bitmap_size("PxPlus IBM MDA", 16.0), Some(true));
        assert_eq!(is_native_bitmap_size("PxPlus IBM MDA", 14.0), Some(false));
        assert_eq!(bitmap_grid_base_px("GohuFont"), Some(14.0));
        assert_eq!(bitmap_grid_base_px("GohuFont 14 NF"), Some(14.0));
        assert_eq!(bitmap_grid_base_px("Print Char 21"), Some(8.0));
        assert_eq!(bitmap_grid_base_px("Fixed 6x13"), Some(13.0));
        assert_eq!(bitmap_grid_base_px("Fixed6x13"), Some(13.0));
        assert_eq!(bitmap_grid_base_px("PxPlus IBM VGA 9x16"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("PxPlus IBM VGA8"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("Fixedsys Excelsior 3.01"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("Fixedsys Excelsior"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("VT323"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("Glass TTY VT220"), Some(20.0));
        assert_eq!(bitmap_grid_base_px("Pet Me 64"), Some(8.0));
        assert_eq!(bitmap_grid_base_px("C64 Pro Mono"), Some(8.0));
        assert_eq!(bitmap_grid_base_px("Topaz Unicode KS13"), Some(16.0));
        assert_eq!(bitmap_grid_base_px("IBM 3270"), None);
        assert_eq!(bitmap_grid_base_px("Hack"), None);
        assert_eq!(bitmap_grid_base_px("Lucida Console"), None);
        assert_eq!(bitmap_grid_base_px("Inconsolata"), None);
        assert_eq!(bitmap_grid_base_px("Anonymous Pro"), None);
        assert_eq!(bitmap_grid_base_px("Cascadia Mono"), None);

        assert_eq!(is_native_bitmap_size("Fixed 6x13", 13.0), Some(true));
        assert_eq!(is_native_bitmap_size("Fixed 6x13", 26.0), Some(true));
        assert_eq!(is_native_bitmap_size("Fixed 6x13", 16.0), Some(false));
        assert_eq!(is_native_bitmap_size("GohuFont", 14.0), Some(true));
        assert_eq!(is_native_bitmap_size("GohuFont", 28.0), Some(true));
        assert_eq!(is_native_bitmap_size("GohuFont", 16.0), Some(false));
        assert_eq!(is_native_bitmap_size("Print Char 21", 8.0), Some(true));
        assert_eq!(is_native_bitmap_size("Print Char 21", 16.0), Some(true));
        assert_eq!(is_native_bitmap_size("Print Char 21", 13.3333), Some(false));
        assert_eq!(is_native_bitmap_size("Pet Me 64", 16.0), Some(true));
        assert_eq!(is_native_bitmap_size("Topaz Unicode KS13", 16.0), Some(true));
        assert_eq!(is_native_bitmap_size("Topaz Unicode KS13", 24.0), Some(false));
        assert_eq!(is_native_bitmap_size("Glass TTY VT220", 20.0), Some(true));
        assert_eq!(is_native_bitmap_size("Glass TTY VT220", 16.0), Some(false));
        assert_eq!(is_native_bitmap_size("ProFontWindows", 12.0), Some(true));
        assert_eq!(is_native_bitmap_size("ProFontWindows", 14.4), Some(false));
        assert_eq!(is_native_bitmap_size("Terminus (TTF)", 16.0), Some(true));
        assert_eq!(is_native_bitmap_size("Terminus (TTF)", 14.0), Some(true));
        assert_eq!(is_native_bitmap_size("Terminus (TTF)", 13.3333), Some(false));
        assert_eq!(is_native_bitmap_size("Lucida Console", 14.4), None);

        assert!(is_native_bitmap_multiple(12.0, 12.0));
        assert!(is_native_bitmap_multiple(24.0, 12.0));
        assert!(is_native_bitmap_multiple(36.0, 12.0));
        assert!(is_native_bitmap_multiple(16.0, 16.0));
        assert!(is_native_bitmap_multiple(32.0, 16.0));
        assert!(!is_native_bitmap_multiple(19.2, 16.0));
        assert!(!is_native_bitmap_multiple(10.8, 12.0));
        assert!(!is_native_bitmap_multiple(13.2, 12.0));
        assert!(!is_native_bitmap_multiple(14.4, 12.0));
        assert!(!is_native_bitmap_multiple(16.0, 12.0));

        let custom_zoom = parse_render_json(
            r#"{"antialiasingMode":"aliased","zoomAntialiasingMode":"grayscale","font":"BigBlueTermPlus Nerd Font Mono"}"#,
        );
        assert_eq!(custom_zoom.mode, RenderMode::Aliased);
        assert_eq!(custom_zoom.zoom_mode, RenderMode::Grayscale);
    }

    #[test]
    fn resolves_dll_dir_render_json_before_herdr_home_and_profile() {
        let dll_dir = PathBuf::from("C:/Apps/herdr-app");
        let list = resolve_render_json_candidates_with(
            Some(&dll_dir),
            Some("  C:/custom-herdr  "),
            Some("  C:/xdg-config  "),
            Some("C:/Users/user"),
            Some("/home/user"),
        );
        assert_eq!(
            list,
            vec![
                PathBuf::from("C:/Apps/herdr-app").join("render.json"),
                PathBuf::from("C:/custom-herdr").join("render.json"),
                PathBuf::from("C:/xdg-config").join("herdr-app").join("render.json"),
                PathBuf::from("C:/Users/user")
                    .join(".config")
                    .join("herdr-app")
                    .join("render.json"),
                PathBuf::from("/home/user")
                    .join(".config")
                    .join("herdr-app")
                    .join("render.json"),
            ]
        );

        let fallback = resolve_render_json_candidates_with(None, Some("   "), None, None, Some("/home/u"));
        assert_eq!(
            fallback,
            vec![PathBuf::from("/home/u")
                .join(".config")
                .join("herdr-app")
                .join("render.json")]
        );
    }

    #[test]
    fn refresh_cached_config_preserves_on_permission_denied_and_resets_on_not_found() {
        let first = PathBuf::from("C:/Apps/herdr-app/render.json");
        let second = PathBuf::from("C:/Users/u/.config/herdr-app/render.json");
        let mut cache = CachedConfig {
            candidates: vec![first.clone(), second.clone()],
            active_path: None,
            last_checked: None,
            last_modified: None,
            generation: 1,
            config: Arc::new(RenderConfig::default()),
        };

        let loaded = refresh_cached_config_with(
            &mut cache,
            |p| {
                if p == first {
                    Ok(Some(SystemTime::UNIX_EPOCH))
                } else {
                    Err(ErrorKind::NotFound)
                }
            },
            |_| Ok(r#"{"antialiasingMode":"aliased","font":"BigBlueTermPlus Nerd Font Mono"}"#.to_string()),
        );
        assert_eq!(loaded.mode, RenderMode::Aliased);
        assert_eq!(cache.active_path.as_ref(), Some(&first));

        // Simulate renderer sandbox dropping access to the primary render.json while a lower-priority Herdr
        // config is readable: cached Aliased config must remain active instead of falling through.
        let sandboxed = refresh_cached_config_with(
            &mut cache,
            |p| {
                if p == first {
                    Err(ErrorKind::PermissionDenied)
                } else {
                    Ok(Some(SystemTime::UNIX_EPOCH))
                }
            },
            |p| {
                if p == second {
                    Ok(r#"{"antialiasingMode":"cleartype","font":"Consolas"}"#.to_string())
                } else {
                    unreachable!()
                }
            },
        );
        assert_eq!(sandboxed.mode, RenderMode::Aliased);
        assert_eq!(cache.active_path.as_ref(), Some(&first));

        // Real removal (all NotFound) resets back to default ClearType.
        let removed = refresh_cached_config_with(
            &mut cache,
            |_| Err(ErrorKind::NotFound),
            |_| unreachable!(),
        );
        assert_eq!(*removed, RenderConfig::default());
        assert_eq!(cache.active_path, None);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn rect_dimensions_handles_extreme_and_inverted_bounds_without_overflow() {
        let inverted = win::RECT {
            left: 20,
            top: 10,
            right: 5,
            bottom: 4,
        };
        assert_eq!(win::rect_dimensions(inverted), Some((0, 0)));

        let wide = win::RECT {
            left: i32::MIN,
            top: -5,
            right: i32::MAX,
            bottom: 7,
        };
        assert_eq!(
            win::rect_dimensions(wide),
            Some(((i32::MAX as i64 - i32::MIN as i64) as usize, 12))
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn dwrite_proxy_rasterizes_aliased_grayscale_and_cleartype() {
        use std::ffi::c_void;
        use std::ptr::null_mut;
        use win::{DWriteCreateFactory, DWriteGlyphRun, GUID, RECT};

        const IID_IDWRITE_FACTORY5: GUID = GUID {
            data1: 0x958DB99A,
            data2: 0xBE2A,
            data3: 0x4F09,
            data4: [0xAF, 0x7D, 0x65, 0x18, 0x98, 0x03, 0xD1, 0xD3],
        };

        let temp_dir = std::env::temp_dir().join(format!("herdr_render_test_{}", std::process::id()));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let render_json = temp_dir.join("render.json");

        unsafe {
            let mut factory: *mut c_void = null_mut();
            let hr = DWriteCreateFactory(0, &IID_IDWRITE_FACTORY5, &mut factory);
            assert!(hr >= 0 && !factory.is_null(), "DWriteCreateFactory failed: {hr:#x}");

            let vt = *(factory as *const *const usize);
            let create_font_file_ref: unsafe extern "system" fn(
                *mut c_void,
                *const u16,
                *const c_void,
                *mut *mut c_void,
            ) -> i32 = std::mem::transmute(*vt.add(7));
            let create_font_face: unsafe extern "system" fn(
                *mut c_void,
                i32,
                u32,
                *const *mut c_void,
                u32,
                i32,
                *mut *mut c_void,
            ) -> i32 = std::mem::transmute(*vt.add(9));
            let create_analysis: unsafe extern "system" fn(
                *mut c_void,
                *const DWriteGlyphRun,
                *const c_void,
                i32,
                i32,
                i32,
                i32,
                f32,
                f32,
                *mut *mut c_void,
            ) -> i32 = std::mem::transmute(*vt.add(31));

            let lucon: Vec<u16> = "C:\\Windows\\Fonts\\lucon.ttf\0".encode_utf16().collect();
            let mut font_file: *mut c_void = null_mut();
            assert!(create_font_file_ref(factory, lucon.as_ptr(), null_mut(), &mut font_file) >= 0);
            let mut face: *mut c_void = null_mut();
            assert!(create_font_face(factory, 1, 1, &font_file, 0, 0, &mut face) >= 0);

            let face_vt = *(face as *const *const usize);
            let get_glyph_indices: unsafe extern "system" fn(
                *mut c_void,
                *const u32,
                u32,
                *mut u16,
            ) -> i32 = std::mem::transmute(*face_vt.add(11));
            let cp = 'A' as u32;
            let mut gi = 0u16;
            assert!(get_glyph_indices(face, &cp, 1, &mut gi) >= 0);

            let adv = 8.0f32;
            let run = DWriteGlyphRun {
                font_face: face,
                font_em_size: 13.3333,
                glyph_count: 1,
                glyph_indices: &gi,
                glyph_advances: &adv,
                glyph_offsets: null_mut(),
                is_sideways: 0,
                bidi_level: 0,
            };

            let rasterize = |json: &str| -> Vec<u8> {
                std::fs::write(&render_json, json).unwrap();
                win::reset_cache_for_test(render_json.clone());
                let mut analysis: *mut c_void = null_mut();
                // Simulate gpui_windows passing NATURAL_SYMMETRIC (5), NATURAL (0), ENABLED (2), CLEARTYPE (0), subpixel 0.25
                let hr = create_analysis(factory, &run, null_mut(), 5, 0, 2, 0, 0.25, 0.0, &mut analysis);
                assert!(hr >= 0 && !analysis.is_null(), "CreateGlyphRunAnalysis failed: {hr:#x}");
                let avt = *(analysis as *const *const usize);
                let get_bounds: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32 =
                    std::mem::transmute(*avt.add(3));
                let create_tex: unsafe extern "system" fn(
                    *mut c_void,
                    i32,
                    *const RECT,
                    *mut u8,
                    u32,
                ) -> i32 = std::mem::transmute(*avt.add(4));
                let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                    std::mem::transmute(*avt.add(2));
                let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                assert!(get_bounds(analysis, 1, &mut rc) >= 0);
                let w = (rc.right - rc.left) as usize;
                let h = (rc.bottom - rc.top) as usize;
                assert!(w > 0 && h > 0, "empty glyph bounds");
                let mut buf = vec![0u8; w * h * 3];
                assert!(create_tex(analysis, 1, &rc, buf.as_mut_ptr(), buf.len() as u32) >= 0);
                release(analysis);
                buf
            };

            // 1. Aliased: every pixel is pure 0 or 255 and RGB triples are identical.
            let aliased = rasterize(r#"{"antialiasingMode":"aliased","font":"Lucida Console"}"#);
            assert!(aliased.iter().all(|&b| b == 0 || b == 255));
            assert!(aliased.chunks_exact(3).all(|c| c[0] == c[1] && c[1] == c[2]));
            assert!(aliased.iter().any(|&b| b == 255));

            // 1b. Second pass without resetting caches exercises FACE_CACHE + TEX_SCRATCH reuse.
            {
                let mut analysis2: *mut c_void = null_mut();
                assert!(create_analysis(factory, &run, null_mut(), 5, 0, 2, 0, 0.25, 0.0, &mut analysis2) >= 0);
                let avt = *(analysis2 as *const *const usize);
                let get_bounds: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32 =
                    std::mem::transmute(*avt.add(3));
                let create_tex: unsafe extern "system" fn(*mut c_void, i32, *const RECT, *mut u8, u32) -> i32 =
                    std::mem::transmute(*avt.add(4));
                let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                    std::mem::transmute(*avt.add(2));
                let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                assert!(get_bounds(analysis2, 1, &mut rc) >= 0);
                let mut buf2 = vec![0u8; ((rc.right - rc.left) * (rc.bottom - rc.top)) as usize * 3];
                assert!(create_tex(analysis2, 1, &rc, buf2.as_mut_ptr(), buf2.len() as u32) >= 0);
                release(analysis2);
                assert_eq!(buf2, aliased);
            }

            // 2. Grayscale: RGB triples are equal and include intermediate coverage values.
            let grayscale = rasterize(r#"{"antialiasingMode":"grayscale","font":"Lucida Console"}"#);
            assert!(grayscale.chunks_exact(3).all(|c| c[0] == c[1] && c[1] == c[2]));
            assert!(grayscale.iter().any(|&b| b != 0 && b != 255));

            // 2b. Crisp: pure grayscale (no RGB fringing) with grid-fitted natural stems.
            let crisp = rasterize(r#"{"antialiasingMode":"crisp","font":"Lucida Console"}"#);
            assert!(crisp.chunks_exact(3).all(|c| c[0] == c[1] && c[1] == c[2]));
            assert!(crisp.iter().any(|&b| b != 0 && b != 255));
            assert_ne!(crisp, aliased);

            // 3. ClearType: slanted 'A' produces subpixel RGB differences.
            let cleartype = rasterize(r#"{"antialiasingMode":"cleartype","font":"Lucida Console"}"#);
            assert!(cleartype.chunks_exact(3).any(|c| c[0] != c[2]));

            // 4. Non-matching font stays ClearType even while Aliased is active for another font.
            let non_match = rasterize(r#"{"antialiasingMode":"aliased","font":"Consolas"}"#);
            assert!(non_match.chunks_exact(3).any(|c| c[0] != c[2]));

            // 5. Slot 23 (IDWriteFactory v0 CreateGlyphRunAnalysis) handles both Aliased and Grayscale.
            let create_analysis_v0: unsafe extern "system" fn(
                *mut c_void,
                *const DWriteGlyphRun,
                f32,
                *const c_void,
                i32,
                i32,
                f32,
                f32,
                *mut *mut c_void,
            ) -> i32 = std::mem::transmute(*vt.add(23));
            let rasterize_v0 = |json: &str| -> Vec<u8> {
                std::fs::write(&render_json, json).unwrap();
                win::reset_cache_for_test(render_json.clone());
                let mut analysis: *mut c_void = null_mut();
                let hr = create_analysis_v0(factory, &run, 1.0, null_mut(), 5, 0, 0.25, 0.0, &mut analysis);
                assert!(hr >= 0 && !analysis.is_null(), "slot 23 failed: {hr:#x}");
                let avt = *(analysis as *const *const usize);
                let get_bounds: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32 =
                    std::mem::transmute(*avt.add(3));
                let create_tex: unsafe extern "system" fn(
                    *mut c_void,
                    i32,
                    *const RECT,
                    *mut u8,
                    u32,
                ) -> i32 = std::mem::transmute(*avt.add(4));
                let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                    std::mem::transmute(*avt.add(2));
                let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                assert!(get_bounds(analysis, 1, &mut rc) >= 0);
                let w = (rc.right - rc.left) as usize;
                let h = (rc.bottom - rc.top) as usize;
                assert!(w > 0 && h > 0, "empty slot 23 glyph bounds");
                let mut buf = vec![0u8; w * h * 3];
                assert!(create_tex(analysis, 1, &rc, buf.as_mut_ptr(), buf.len() as u32) >= 0);
                release(analysis);
                buf
            };
            let v0_aliased = rasterize_v0(r#"{"antialiasingMode":"aliased","font":"Lucida Console"}"#);
            assert!(v0_aliased.iter().all(|&b| b == 0 || b == 255));
            let v0_gray = rasterize_v0(r#"{"antialiasingMode":"grayscale","font":"Lucida Console"}"#);
            assert!(v0_gray.chunks_exact(3).all(|c| c[0] == c[1] && c[1] == c[2]));
            assert!(v0_gray.iter().any(|&b| b != 0 && b != 255));
            let v0_crisp = rasterize_v0(r#"{"antialiasingMode":"crisp","font":"Lucida Console"}"#);
            assert!(v0_crisp.chunks_exact(3).all(|c| c[0] == c[1] && c[1] == c[2]));
            assert!(v0_crisp.iter().any(|&b| b != 0 && b != 255));

            // 6. Hinted vector TrueType fonts (Lucida Console) stay 1-bit aliased even at fractional sizes like 14.4px.
            let lucon_zoomed = DWriteGlyphRun {
                font_face: face,
                font_em_size: 14.4,
                glyph_count: 1,
                glyph_indices: &gi,
                glyph_advances: &adv,
                glyph_offsets: null_mut(),
                is_sideways: 0,
                bidi_level: 0,
            };
            std::fs::write(&render_json, r#"{"antialiasingMode":"aliased","font":"Lucida Console"}"#).unwrap();
            win::reset_cache_for_test(render_json.clone());
            let mut lu_analysis: *mut c_void = null_mut();
            assert!(create_analysis(factory, &lucon_zoomed, null_mut(), 5, 0, 2, 0, 0.0, 0.0, &mut lu_analysis) >= 0);
            let lu_vt = *(lu_analysis as *const *const usize);
            let lu_bounds: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32 = std::mem::transmute(*lu_vt.add(3));
            let lu_tex: unsafe extern "system" fn(*mut c_void, i32, *const RECT, *mut u8, u32) -> i32 = std::mem::transmute(*lu_vt.add(4));
            let lu_rel: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*lu_vt.add(2));
            let mut lu_rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            assert!(lu_bounds(lu_analysis, 1, &mut lu_rc) >= 0);
            let mut lu_buf = vec![0u8; ((lu_rc.right - lu_rc.left) * (lu_rc.bottom - lu_rc.top)) as usize * 3];
            assert!(lu_tex(lu_analysis, 1, &lu_rc, lu_buf.as_mut_ptr(), lu_buf.len() as u32) >= 0);
            lu_rel(lu_analysis);
            assert!(lu_buf.iter().all(|&b| b == 0 || b == 255));

            // 7. Fixed-grid bitmap fonts (BigBlueTermPlus) stay 1-bit aliased at 12px/24px and auto-smooth on fractional zoom (14.4px / 1.2x matrix).
            let bbt_candidates = [
                std::env::var("LOCALAPPDATA")
                    .ok()
                    .map(|l| PathBuf::from(l).join("Microsoft\\Windows\\Fonts\\BigBlueTermPlusNerdFontMono-Regular.ttf")),
                Some(PathBuf::from("C:\\Windows\\Fonts\\BigBlueTermPlusNerdFontMono-Regular.ttf")),
            ];
            if let Some(bbt_path) = bbt_candidates.into_iter().flatten().find(|p| p.exists()) {
                let mut bbt_w: Vec<u16> = bbt_path.to_string_lossy().encode_utf16().collect();
                bbt_w.push(0);
                let mut bbt_file: *mut c_void = null_mut();
                let mut bbt_face: *mut c_void = null_mut();
                if create_font_file_ref(factory, bbt_w.as_ptr(), null_mut(), &mut bbt_file) >= 0
                    && create_font_face(factory, 1, 1, &bbt_file, 0, 0, &mut bbt_face) >= 0
                {
                    let bbt_face_vt = *(bbt_face as *const *const usize);
                    let bbt_gi_fn: unsafe extern "system" fn(*mut c_void, *const u32, u32, *mut u16) -> i32 =
                        std::mem::transmute(*bbt_face_vt.add(11));
                    let mut bbt_gi = 0u16;
                    assert!(bbt_gi_fn(bbt_face, &cp, 1, &mut bbt_gi) >= 0);

                    let rasterize_bbt =
                        |json: &str, em_size: f32, xform: *const c_void, rendering_mode: i32, use_slot_23: bool, texture_type: i32| -> Vec<u8> {
                            std::fs::write(&render_json, json).unwrap();
                            win::reset_cache_for_test(render_json.clone());
                            let bbt_run = DWriteGlyphRun {
                                font_face: bbt_face,
                                font_em_size: em_size,
                                glyph_count: 1,
                                glyph_indices: &bbt_gi,
                                glyph_advances: &adv,
                                glyph_offsets: null_mut(),
                                is_sideways: 0,
                                bidi_level: 0,
                            };
                            let mut an: *mut c_void = null_mut();
                            if use_slot_23 {
                                assert!(create_analysis_v0(factory, &bbt_run, 1.0, xform, rendering_mode, 0, 0.25, 0.0, &mut an) >= 0);
                            } else {
                                assert!(create_analysis(factory, &bbt_run, xform, rendering_mode, 0, 2, 0, 0.25, 0.0, &mut an) >= 0);
                            }
                            let avt = *(an as *const *const usize);
                            let gb: unsafe extern "system" fn(*mut c_void, i32, *mut RECT) -> i32 = std::mem::transmute(*avt.add(3));
                            let ct: unsafe extern "system" fn(*mut c_void, i32, *const RECT, *mut u8, u32) -> i32 = std::mem::transmute(*avt.add(4));
                            let rel: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*avt.add(2));
                            let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                            assert!(gb(an, texture_type, &mut rc) >= 0);
                            let stride = if texture_type == 1 { 3 } else { 1 };
                            let w = (rc.right - rc.left) as usize;
                            let h = (rc.bottom - rc.top) as usize;
                            assert!(w > 0 && h > 0, "empty fractional glyph bounds for tex={texture_type}, mode={rendering_mode}, slot23={use_slot_23}");
                            let mut buf = vec![0u8; w * h * stride];
                            assert!(ct(an, texture_type, &rc, buf.as_mut_ptr(), buf.len() as u32) >= 0);
                            rel(an);
                            buf
                        };

                    let bbt_json = r#"{"antialiasingMode":"aliased","font":"BigBlueTermPlus Nerd Font Mono"}"#;
                    let bbt_gray_json = r#"{"antialiasingMode":"aliased","zoomAntialiasingMode":"grayscale","font":"BigBlueTermPlus Nerd Font Mono"}"#;
                    let bbt_12 = rasterize_bbt(bbt_json, 12.0, null_mut(), 5, false, 1);
                    assert!(bbt_12.iter().all(|&b| b == 0 || b == 255));
                    let bbt_24 = rasterize_bbt(bbt_json, 24.0, null_mut(), 5, false, 1);
                    assert!(bbt_24.iter().all(|&b| b == 0 || b == 255));

                    for use_slot_23 in [false, true] {
                        for incoming_mode in [5, 1] {
                            let bbt_14_4 = rasterize_bbt(bbt_json, 14.4, null_mut(), incoming_mode, use_slot_23, 1);
                            assert!(
                                bbt_14_4.chunks_exact(3).any(|c| c[0] != c[2]) || bbt_14_4.iter().any(|&b| b != 0 && b != 255),
                                "expected smoothed ClearType 3x1 for mode={incoming_mode}, slot23={use_slot_23}"
                            );

                            // Skia/Chromium 1x1 requests must also get non-empty bounds and smooth grayscale coverage on ClearType/Grayscale fallback.
                            let bbt_14_4_1x1 = rasterize_bbt(bbt_json, 14.4, null_mut(), incoming_mode, use_slot_23, 0);
                            assert!(
                                bbt_14_4_1x1.iter().any(|&b| b != 0 && b != 255),
                                "expected smoothed 1x1 fallback coverage for ClearType mode={incoming_mode}, slot23={use_slot_23}"
                            );

                            let bbt_gray = rasterize_bbt(bbt_gray_json, 14.4, null_mut(), incoming_mode, use_slot_23, 1);
                            assert!(bbt_gray.chunks_exact(3).all(|c| c[0] == c[1] && c[1] == c[2]));
                            assert!(
                                bbt_gray.iter().any(|&b| b != 0 && b != 255),
                                "expected smoothed Grayscale 3x1 for mode={incoming_mode}, slot23={use_slot_23}"
                            );

                            let bbt_gray_1x1 = rasterize_bbt(bbt_gray_json, 14.4, null_mut(), incoming_mode, use_slot_23, 0);
                            assert!(
                                bbt_gray_1x1.iter().any(|&b| b != 0 && b != 255),
                                "expected smoothed Grayscale 1x1 for mode={incoming_mode}, slot23={use_slot_23}"
                            );
                        }
                    }

                    let xform = win::DWriteMatrix { m11: 1.2, m12: 0.0, m21: 0.0, m22: 1.2, dx: 0.0, dy: 0.0 };
                    let bbt_xform = rasterize_bbt(bbt_json, 12.0, &xform as *const _ as *const c_void, 5, false, 1);
                    assert!(bbt_xform.chunks_exact(3).any(|c| c[0] != c[2]) || bbt_xform.iter().any(|&b| b != 0 && b != 255));

                    let rel_bbt: unsafe extern "system" fn(*mut c_void) -> u32 =
                        std::mem::transmute(*(*(bbt_face as *const *const usize)).add(2));
                    rel_bbt(bbt_face);
                    let rel_file: unsafe extern "system" fn(*mut c_void) -> u32 =
                        std::mem::transmute(*(*(bbt_file as *const *const usize)).add(2));
                    rel_file(bbt_file);
                }
            }

            let release_obj = |obj: *mut c_void| {
                let r: unsafe extern "system" fn(*mut c_void) -> u32 =
                    std::mem::transmute(*(*(obj as *const *const usize)).add(2));
                r(obj);
            };
            release_obj(face);
            release_obj(font_file);
            release_obj(factory);
        }

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
