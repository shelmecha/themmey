use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

impl Rgb {
    pub const fn new(r: u8, g: u8, b: u8) -> Self {
        Self { r, g, b }
    }

    pub fn parse_hex(s: &str) -> Option<Self> {
        let hex = s.trim().strip_prefix('#')?;
        if hex.len() != 6 || !hex.is_ascii() {
            return None;
        }
        let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
        let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
        let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
        Some(Self { r, g, b })
    }

    pub fn relative_luminance(self) -> f64 {
        fn lin(c: u8) -> f64 {
            let s = (c as f64) / 255.0;
            if s <= 0.03928 {
                s / 12.92
            } else {
                ((s + 0.055) / 1.055).powf(2.4)
            }
        }
        0.2126 * lin(self.r) + 0.7152 * lin(self.g) + 0.0722 * lin(self.b)
    }

    pub fn contrast_ratio(self, other: Self) -> f64 {
        let l1 = self.relative_luminance();
        let l2 = other.relative_luminance();
        let (hi, lo) = if l1 >= l2 { (l1, l2) } else { (l2, l1) };
        (hi + 0.05) / (lo + 0.05)
    }

    /// Shift HSL lightness by `delta` (-1..1) keeping hue and saturation intact.
    /// Mirrors `lightness(hex, delta)` in `hooks/theme.ts` so prompt bar fills match
    /// Claude Code's `userMessageBackground` byte-for-byte across all 200 Themmey themes.
    pub fn shift_lightness(self, delta: f64) -> Self {
        let r = (self.r as f64) / 255.0;
        let g = (self.g as f64) / 255.0;
        let b = (self.b as f64) / 255.0;
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        let mut h = 0.0;
        let mut s = 0.0;
        let mut l = (max + min) / 2.0;
        if (max - min) != 0.0 {
            let d = max - min;
            s = if l > 0.5 {
                d / (2.0 - max - min)
            } else {
                d / (max + min)
            };
            h = if max == r {
                (g - b) / d + if g < b { 6.0 } else { 0.0 }
            } else if max == g {
                (b - r) / d + 2.0
            } else {
                (r - g) / d + 4.0
            };
            h /= 6.0;
        }
        l = (l + delta).clamp(0.0, 1.0);
        let to_u8 = |v: f64| -> u8 { (v * 255.0).round().clamp(0.0, 255.0) as u8 };
        if s == 0.0 {
            let gray = to_u8(l);
            return Self::new(gray, gray, gray);
        }
        let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
        let p = 2.0 * l - q;
        let channel = |mut t: f64| -> f64 {
            if t < 0.0 {
                t += 1.0;
            }
            if t > 1.0 {
                t -= 1.0;
            }
            if t < 1.0 / 6.0 {
                return p + (q - p) * 6.0 * t;
            }
            if t < 0.5 {
                return q;
            }
            if t < 2.0 / 3.0 {
                return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
            }
            p
        };
        Self::new(
            to_u8(channel(h + 1.0 / 3.0)),
            to_u8(channel(h)),
            to_u8(channel(h - 1.0 / 3.0)),
        )
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ThemeSpec {
    pub user_fg: Rgb,
    pub prompt_bg: Rgb,
    pub bg: Rgb,
    pub border: Option<Rgb>,
    pub light: bool,
}

impl ThemeSpec {
    /// Derive the prompt bar background using the exact same HSL lightness step as
    /// Claude Code's Themmey `userMessageBackground` (`lightness(bg, dark ? +0.033 : -0.033)`),
    /// preserving the theme's exact hue and warmth across all 200 Themmey themes.
    /// Only steps back on custom/third-party themes if `user_fg` would drop below AA (4.5:1)
    /// while a visible softer step still clears AA.
    pub fn derive_prompt_bg(bg: Rgb, _fg: Rgb, user_fg: Rgb, light: bool) -> Rgb {
        let sign = if light { -1.0 } else { 1.0 };
        let primary = bg.shift_lightness(sign * 0.033);
        if primary.contrast_ratio(user_fg) >= 4.5 {
            return primary;
        }
        if bg.contrast_ratio(user_fg) >= 4.5 {
            for &mag in &[0.028, 0.024, 0.020] {
                let cand = bg.shift_lightness(sign * mag);
                if cand.contrast_ratio(user_fg) >= 4.5 {
                    return cand;
                }
            }
        }
        primary
    }

    pub fn from_themmey_json(json: &str, prompt_bg_override: Option<Rgb>) -> Option<Self> {
        let bg = extract_json_hex(json, "bg")?;
        let fg = extract_json_hex(json, "fg")?;
        let user_fg = extract_json_hex(json, "userFg")?;
        let border = extract_json_hex(json, "border");
        let light = extract_json_bool(json, "light")
            .unwrap_or_else(|| bg.relative_luminance() > 0.35);
        let prompt_bg =
            prompt_bg_override.unwrap_or_else(|| Self::derive_prompt_bg(bg, fg, user_fg, light));
        Some(Self {
            user_fg,
            prompt_bg,
            bg,
            border,
            light,
        })
    }

    /// Built-in agy schemes (RGB values verified against live `agy.exe` 1.6.1 captures).
    pub fn builtin_fallback(scheme: &str, prompt_bg_override: Option<Rgb>) -> Option<Self> {
        let (bg, fg, user_fg, border, light) = match scheme.trim().to_ascii_lowercase().as_str() {
            "tokyo night" => (
                Rgb::new(0x1a, 0x1b, 0x26),
                Rgb::new(0xc0, 0xca, 0xf5),
                Rgb::new(0x7a, 0xa2, 0xf7),
                Some(Rgb::new(0x41, 0x48, 0x68)),
                false,
            ),
            "dark" => (
                Rgb::new(0x1e, 0x1e, 0x1e),
                Rgb::new(0xe8, 0xea, 0xed),
                Rgb::new(0x8a, 0xb4, 0xf8),
                Some(Rgb::new(0x5f, 0x63, 0x68)),
                false,
            ),
            "light" => (
                Rgb::new(0xff, 0xff, 0xff),
                Rgb::new(0x20, 0x21, 0x24),
                Rgb::new(0x1a, 0x73, 0xe8),
                Some(Rgb::new(0xda, 0xdc, 0xe0)),
                true,
            ),
            "solarized light" => (
                Rgb::new(0xfd, 0xf6, 0xe3),
                Rgb::new(0x07, 0x36, 0x42),
                Rgb::new(0x26, 0x8b, 0xd2),
                Some(Rgb::new(0x93, 0xa1, 0xa1)),
                true,
            ),
            "solarized dark" => (
                Rgb::new(0x00, 0x2b, 0x36),
                Rgb::new(0x93, 0xa1, 0xa1),
                Rgb::new(0x26, 0x8b, 0xd2),
                Some(Rgb::new(0x58, 0x6e, 0x75)),
                false,
            ),
            _ => return None,
        };
        let prompt_bg =
            prompt_bg_override.unwrap_or_else(|| Self::derive_prompt_bg(bg, fg, user_fg, light));
        Some(Self {
            user_fg,
            prompt_bg,
            bg,
            border,
            light,
        })
    }
}

pub struct ThemeWatcher {
    explicit_theme: bool,
    themes_dir: PathBuf,
    theme_path: PathBuf,
    settings_path: PathBuf,
    prompt_bg_override: Option<Rgb>,
    last_check: Instant,
    last_theme_mtime: Option<SystemTime>,
    last_settings_mtime: Option<SystemTime>,
    current: Option<ThemeSpec>,
}

impl ThemeWatcher {
    pub fn new(theme_path: Option<PathBuf>, prompt_bg_override: Option<Rgb>) -> Self {
        let base_dir = default_agy_dir();
        Self::with_paths(base_dir, theme_path, prompt_bg_override)
    }

    pub fn with_paths(
        base_dir: PathBuf,
        theme_path: Option<PathBuf>,
        prompt_bg_override: Option<Rgb>,
    ) -> Self {
        let explicit_theme = theme_path.is_some();
        let themes_dir = base_dir.join("themes");
        let theme_path = theme_path.unwrap_or_else(|| themes_dir.join("themmey.json"));
        let settings_path = base_dir.join("settings.json");
        let mut w = Self {
            explicit_theme,
            themes_dir,
            theme_path,
            settings_path,
            prompt_bg_override,
            last_check: Instant::now() - Duration::from_secs(10),
            last_theme_mtime: None,
            last_settings_mtime: None,
            current: None,
        };
        w.reload_now();
        w
    }

    /// Re-checks mtime at most once every 250ms; never holds a file handle open on Windows.
    pub fn current(&mut self) -> Option<&ThemeSpec> {
        if self.last_check.elapsed() >= Duration::from_millis(250) {
            self.last_check = Instant::now();
            let tm = file_mtime(&self.theme_path);
            let sm = file_mtime(&self.settings_path);
            if tm != self.last_theme_mtime || sm != self.last_settings_mtime {
                self.reload_now();
            }
        }
        self.current.as_ref()
    }

    pub fn reload_now(&mut self) {
        self.current = None;
        self.last_settings_mtime = file_mtime(&self.settings_path);

        if self.explicit_theme {
            self.last_theme_mtime = file_mtime(&self.theme_path);
            if let Ok(raw) = fs::read_to_string(&self.theme_path) {
                self.current = ThemeSpec::from_themmey_json(&raw, self.prompt_bg_override);
            }
            return;
        }

        let active_scheme = fs::read_to_string(&self.settings_path)
            .ok()
            .and_then(|s| extract_json_string(&s, "colorScheme"));

        if let Some(scheme) = active_scheme {
            if is_safe_scheme_name(&scheme) {
                let candidate = self.themes_dir.join(format!("{scheme}.json"));
                if candidate.is_file() {
                    self.theme_path = candidate;
                    self.last_theme_mtime = file_mtime(&self.theme_path);
                    if let Ok(raw) = fs::read_to_string(&self.theme_path) {
                        self.current = ThemeSpec::from_themmey_json(&raw, self.prompt_bg_override);
                    }
                    return;
                }
            }
            self.theme_path = self.themes_dir.join("themmey.json");
            self.last_theme_mtime = file_mtime(&self.theme_path);
            self.current = ThemeSpec::builtin_fallback(&scheme, self.prompt_bg_override);
            return;
        }

        self.theme_path = self.themes_dir.join("themmey.json");
        self.last_theme_mtime = file_mtime(&self.theme_path);
        if let Ok(raw) = fs::read_to_string(&self.theme_path) {
            self.current = ThemeSpec::from_themmey_json(&raw, self.prompt_bg_override);
        }
    }
}

fn is_safe_scheme_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && !name.contains(':')
}

fn file_mtime(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).ok()?.modified().ok()
}

pub fn default_agy_dir() -> PathBuf {
    if let Some(home) = env::var_os("USERPROFILE").or_else(|| env::var_os("HOME")) {
        PathBuf::from(home).join(".gemini").join("antigravity-cli")
    } else {
        PathBuf::from(".gemini").join("antigravity-cli")
    }
}

fn extract_json_string(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\"");
    let mut rest = json;
    while let Some(pos) = rest.find(&needle) {
        let after = rest[pos + needle.len()..].trim_start();
        if let Some(after_colon) = after.strip_prefix(':') {
            let val = after_colon.trim_start();
            if let Some(after_quote) = val.strip_prefix('"') {
                if let Some(end) = after_quote.find('"') {
                    return Some(after_quote[..end].to_string());
                }
            }
        }
        rest = &rest[pos + needle.len()..];
    }
    None
}

fn extract_json_hex(json: &str, key: &str) -> Option<Rgb> {
    let val = extract_json_string(json, key)?;
    Rgb::parse_hex(&val)
}

fn extract_json_bool(json: &str, key: &str) -> Option<bool> {
    let needle = format!("\"{key}\"");
    let mut rest = json;
    while let Some(pos) = rest.find(&needle) {
        let after = rest[pos + needle.len()..].trim_start();
        if let Some(after_colon) = after.strip_prefix(':') {
            let val = after_colon.trim_start();
            if val.starts_with("true") {
                return Some(true);
            }
            if val.starts_with("false") {
                return Some(false);
            }
        }
        rest = &rest[pos + needle.len()..];
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everforest_light_prompt_bg_matches_claude_user_bg_and_passes_aa() {
        let json = r##"{
            "name": "themmey",
            "light": true,
            "colors": {
                "bg": "#fdf6e3",
                "fg": "#57656c",
                "userFg": "#236d51",
                "border": "#829181"
            }
        }"##;
        let spec = ThemeSpec::from_themmey_json(json, None).expect("parse themmey.json");
        assert_eq!(spec.user_fg, Rgb::new(35, 109, 81));
        assert_eq!(spec.border, Some(Rgb::new(130, 145, 129)));
        assert!(spec.light);
        // Exact match with Claude Code `toClaudeTheme(everforest-light).overrides.userMessageBackground`.
        assert_eq!(spec.prompt_bg, Rgb::new(0xfc, 0xf1, 0xd3));
        let ratio = spec.prompt_bg.contrast_ratio(spec.user_fg);
        assert!(ratio >= 4.5, "expected AA >= 4.5, got {ratio:.2}");
        assert_ne!(spec.prompt_bg, spec.bg);
    }

    #[test]
    fn shift_lightness_matches_claude_user_bg_across_representative_palettes() {
        let cases: &[(&str, bool, &str)] = &[
            ("#fdf6e3", true, "#fcf1d3"),  // Everforest Light / Solarized Light
            ("#ffe5f1", true, "#ffd4e8"),  // Dragonfruit Light
            ("#eff1f5", true, "#e5e8ef"),  // Catppuccin Latte
            ("#faf4ed", true, "#f6ece0"),  // Rose Pine Dawn
            ("#ffffff", true, "#f7f7f7"),  // GitHub Light
            ("#342c34", false, "#3d343d"), // Sakura Fog
            ("#282a36", false, "#2f3240"), // Dracula
            ("#24283b", false, "#2a2f45"), // Tokyo Night
            ("#2e3440", false, "#353c4a"), // Nord
            ("#005252", false, "#006363"), // Windows 95
            ("#051208", false, "#091f0e"), // Apple II
            ("#000000", false, "#080808"), // AMOLED
        ];
        for &(bg_hex, light, expected_hex) in cases {
            let bg = Rgb::parse_hex(bg_hex).unwrap();
            let expected = Rgb::parse_hex(expected_hex).unwrap();
            let got = bg.shift_lightness(if light { -0.033 } else { 0.033 });
            assert_eq!(got, expected, "mismatch for {bg_hex} (light={light})");
        }
    }

    #[test]
    fn dark_theme_prompt_bg_passes_aa() {
        let spec = ThemeSpec::builtin_fallback("tokyo night", None).expect("tokyo night");
        assert!(!spec.light);
        assert_eq!(spec.prompt_bg, Rgb::new(0x21, 0x22, 0x30));
        let ratio = spec.prompt_bg.contrast_ratio(spec.user_fg);
        assert!(ratio >= 4.5, "expected AA >= 4.5, got {ratio:.2}");
        assert!(spec.prompt_bg.relative_luminance() > spec.bg.relative_luminance());

        let light = ThemeSpec::builtin_fallback("light", None).expect("light");
        assert_eq!(light.prompt_bg, Rgb::new(0xf7, 0xf7, 0xf7));
        assert!(light.prompt_bg.contrast_ratio(light.user_fg) >= 4.2);
        assert_ne!(light.prompt_bg, light.bg);
    }

    #[test]
    fn parse_hex_rejects_multibyte_utf8_without_panicking() {
        assert_eq!(Rgb::parse_hex("#aébcd"), None);
        assert_eq!(Rgb::parse_hex("#ééé"), None);
        assert_eq!(Rgb::parse_hex("#123456"), Some(Rgb::new(0x12, 0x34, 0x56)));
    }

    #[test]
    fn reload_clears_stale_theme_and_honors_settings_scheme() {
        let tmp = env::temp_dir().join(format!("agy-vt-theme-test-{}", std::process::id()));
        let themes_dir = tmp.join("themes");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&themes_dir).unwrap();

        fs::write(
            themes_dir.join("themmey.json"),
            r##"{"light":true,"colors":{"bg":"#fdf6e3","fg":"#57656c","userFg":"#236d51"}}"##,
        )
        .unwrap();
        fs::write(tmp.join("settings.json"), r#"{"colorScheme":"themmey"}"#).unwrap();

        let mut w = ThemeWatcher::with_paths(tmp.clone(), None, None);
        assert_eq!(w.current().unwrap().user_fg, Rgb::new(35, 109, 81));

        fs::write(tmp.join("settings.json"), r#"{"colorScheme":"tokyo night"}"#).unwrap();
        w.reload_now();
        assert_eq!(w.current().unwrap().user_fg, Rgb::new(0x7a, 0xa2, 0xf7));

        fs::write(tmp.join("settings.json"), r#"{"colorScheme":"Unlisted"}"#).unwrap();
        w.reload_now();
        assert!(w.current().is_none());

        let _ = fs::remove_dir_all(&tmp);
    }
}
