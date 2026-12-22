use crate::repair::{plan_rows, repair, RowLook};
use crate::screen::{Color, Screen};
use crate::theme::{Rgb, ThemeSpec};
use crate::width::char_width;

#[derive(Clone, Debug)]
struct ScreenState {
    cur_row: usize,
    cur_col: usize,
    pending_wrap: bool,
    scroll_top: usize,
    scroll_bottom: usize,
    saved_cursor: (usize, usize),
    row_is_prompt: Vec<bool>,
    /// True if a `colors.border` pure `─` prompt separator on this row was hidden.
    row_is_hidden_sep: Vec<bool>,
}

impl ScreenState {
    fn new(rows: usize) -> Self {
        let rows = rows.max(1);
        Self {
            cur_row: 0,
            cur_col: 0,
            pending_wrap: false,
            scroll_top: 0,
            scroll_bottom: rows - 1,
            saved_cursor: (0, 0),
            row_is_prompt: vec![false; rows],
            row_is_hidden_sep: vec![false; rows],
        }
    }

    fn reset_all(&mut self, rows: usize) {
        let rows = rows.max(1);
        self.cur_row = 0;
        self.cur_col = 0;
        self.pending_wrap = false;
        self.scroll_top = 0;
        self.scroll_bottom = rows - 1;
        self.saved_cursor = (0, 0);
        self.row_is_prompt.clear();
        self.row_is_prompt.resize(rows, false);
        self.row_is_hidden_sep.clear();
        self.row_is_hidden_sep.resize(rows, false);
    }

    fn resize(&mut self, cols: usize, rows: usize) {
        let cols = cols.max(1);
        let rows = rows.max(1);
        self.cur_col = self.cur_col.min(cols - 1);
        self.cur_row = self.cur_row.min(rows - 1);
        self.pending_wrap = false;
        self.scroll_top = 0;
        self.scroll_bottom = rows - 1;
        self.saved_cursor.0 = self.saved_cursor.0.min(rows - 1);
        self.saved_cursor.1 = self.saved_cursor.1.min(cols - 1);
        self.row_is_prompt.resize(rows, false);
        self.row_is_hidden_sep.resize(rows, false);
    }

    fn clear_row(&mut self, row: usize) {
        if row < self.row_is_prompt.len() {
            self.row_is_prompt[row] = false;
            self.row_is_hidden_sep[row] = false;
        }
    }

    fn clear_all_rows(&mut self) {
        self.row_is_prompt.fill(false);
        self.row_is_hidden_sep.fill(false);
    }
}

/// Streaming VT filter for Antigravity CLI (`agy`):
/// 1. Strips Glamour's hardcoded inline-code gray pill (`48;5;254` light / `48;5;236` dark when
///    paired with a 24-bit foreground), leaving clean colored inline code text with zero box.
/// 2. Paints a full-width, theme-matched soft background strip behind sent user prompt rows
///    (matching `userFg + bold` while structurally excluding tool calls `● Read(...)` and
///    token usage lines `824 in | 43 out`), with zero ghost stripes on scroll/redraw/alt-screen.
/// 3. Hides pure `border`-colored horizontal separator rows (`─×N`) above sent prompts and below
///    sticky prompt headers while preserving exact row/column coordinates.
///
/// The bytes are changed as they pass, which covers rows that agy draws whole. At the end of each
/// frame `repair` compares two screen models and rewrites any row that still looks wrong.
pub struct VtFilter {
    cols: usize,
    rows: usize,
    screen: ScreenState,
    saved_primary_screen: Option<ScreenState>,

    /// What agy believes is on screen.
    raw: Screen,
    /// What the terminal shows after filtering.
    display: Screen,
    /// Where the bytes start that `display` has not seen yet.
    out_mark: usize,
    /// False until agy places the cursor itself, at the start and after a resize.
    cursor_known: bool,
    /// The same for the main screen, while the alternate screen is showing.
    main_cursor_known: bool,
    /// Between `CSI ?2026h` and `CSI ?2026l`.
    in_sync_frame: bool,

    cur_fg_rgb: Option<Rgb>,
    cur_bold: bool,
    cur_reverse: bool,
    cur_explicit_bg: Option<Vec<u8>>,

    parse_state: ParseState,
    esc_buf: Vec<u8>,
    utf8_buf: Vec<u8>,
    utf8_expected: usize,

    prompt_state: PromptState,
    just_filled_eol: Option<(usize, usize)>,

    pub strip_inline_code_bg: bool,
    pub paint_prompt_bar: bool,
    pub hide_prompt_separator: bool,
    pub strip_conpty_host_seqs: bool,
    da1_handshake_absorbed: bool,
    pub saw_da1_query: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ParseState {
    Ground,
    Esc,
    EscIntermediate,
    Csi,
    Osc,
    OscEsc,
    OscDrain,
    OscDrainEsc,
    StringSeq,
    StringSeqEsc,
    StringDrain,
    StringDrainEsc,
}

#[derive(Debug, PartialEq, Eq)]
enum PromptState {
    Inactive,
    Candidate {
        raw_sgr: Vec<u8>,
        injected_sgr: Vec<u8>,
        lead_bytes: Vec<u8>,
        lead_chars: Vec<char>,
    },
    Active {
        prompt_bg: Rgb,
    },
    SeparatorCandidate {
        raw_sgr: Vec<u8>,
        dash_bytes: Vec<u8>,
        dash_count: usize,
        continuing_hidden: bool,
        trailing_sgr: Vec<u8>,
        saw_reset: bool,
    },
}

impl VtFilter {
    pub fn new(cols: usize, rows: usize) -> Self {
        let cols = cols.max(1);
        let rows = rows.max(1);
        Self {
            cols,
            rows,
            screen: ScreenState::new(rows),
            saved_primary_screen: None,
            raw: Screen::new(cols, rows),
            display: Screen::new(cols, rows),
            out_mark: 0,
            cursor_known: false,
            main_cursor_known: false,
            in_sync_frame: false,
            cur_fg_rgb: None,
            cur_bold: false,
            cur_reverse: false,
            cur_explicit_bg: None,
            parse_state: ParseState::Ground,
            esc_buf: Vec::with_capacity(64),
            utf8_buf: Vec::with_capacity(4),
            utf8_expected: 0,
            prompt_state: PromptState::Inactive,
            just_filled_eol: None,
            strip_inline_code_bg: true,
            paint_prompt_bar: true,
            hide_prompt_separator: true,
            strip_conpty_host_seqs: false,
            da1_handshake_absorbed: false,
            saw_da1_query: false,
        }
    }

    pub fn resize(&mut self, cols: usize, rows: usize) {
        self.cols = cols.max(1);
        self.rows = rows.max(1);
        self.screen.resize(self.cols, self.rows);
        if let Some(primary) = self.saved_primary_screen.as_mut() {
            primary.resize(self.cols, self.rows);
        }
        self.raw.resize(self.cols, self.rows);
        self.display.resize(self.cols, self.rows);
        self.cursor_known = false;
        self.main_cursor_known = false;
        self.just_filled_eol = None;
    }

    pub fn process(&mut self, input: &[u8], theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        self.out_mark = out.len();
        self.raw.strip_inline_code_bg = self.strip_inline_code_bg;
        self.raw.set_theme(theme);
        for &b in input {
            // `raw` goes second: while a byte is handled it still shows the row as it was.
            self.feed_byte(b, theme, out);
            self.raw.feed_byte(b);
        }
        self.catch_up_display(out);
    }

    /// Repairs the screen when agy stops sending and does not mark its frames. Call it when
    /// there is no more output waiting.
    pub fn settle(&mut self, theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        let busy = self.in_sync_frame
            || self.parse_state != ParseState::Ground
            || !self.utf8_buf.is_empty()
            || matches!(
                self.prompt_state,
                PromptState::Candidate { .. } | PromptState::SeparatorCandidate { .. }
            );
        if busy {
            return;
        }
        let start = out.len();
        self.out_mark = start;
        out.extend_from_slice(b"\x1b[?2026h");
        if self.repair_rows(theme, out) {
            out.extend_from_slice(b"\x1b[?2026l");
            self.catch_up_display(out);
        } else {
            out.truncate(start);
        }
    }

    fn catch_up_display(&mut self, out: &[u8]) {
        self.display.feed(&out[self.out_mark..]);
        self.out_mark = out.len();
    }

    /// Rewrites the rows that do not look right. Returns false when all of them did.
    fn repair_rows(&mut self, theme: Option<&ThemeSpec>, out: &mut Vec<u8>) -> bool {
        let Some(th) = theme.filter(|_| self.paint_prompt_bar && self.cursor_known) else {
            return false;
        };
        self.catch_up_display(out);
        let looks = plan_rows(&self.raw, th, self.hide_prompt_separator);
        // Text drawn on these rows later gets the bar at once, so they need no second repair.
        for (r, look) in looks.iter().enumerate() {
            self.screen.row_is_prompt[r] = matches!(look, RowLook::Bar(_));
            self.screen.row_is_hidden_sep[r] = *look == RowLook::HiddenLine;
        }
        // While a message row is being drawn, the bar color is meant to stay active.
        let mut pen = self.raw.pen;
        if let PromptState::Active { prompt_bg } = self.prompt_state {
            pen.bg = Color::Rgb(prompt_bg);
        }
        let changed = repair(&self.raw, &self.display, &looks, &pen, out);
        if changed {
            self.just_filled_eol = None;
        }
        changed
    }

    /// True when agy has nothing but plain blanks from `col` to the right edge.
    fn tail_is_blank(&self, col: usize) -> bool {
        self.raw
            .row(self.screen.cur_row)
            .iter()
            .skip(col)
            .all(|c| c.is_blank() && !c.pen.highlighted())
    }

    pub fn finish(&mut self, out: &mut Vec<u8>) {
        if matches!(
            self.prompt_state,
            PromptState::SeparatorCandidate {
                saw_reset: true,
                ..
            }
        ) {
            self.finish_separator_if_ready(out);
        } else {
            self.abort_candidate(out);
        }
        if !self.utf8_buf.is_empty() {
            out.extend_from_slice(&self.utf8_buf);
            self.utf8_buf.clear();
            self.utf8_expected = 0;
        }
        if !self.esc_buf.is_empty() {
            out.extend_from_slice(&self.esc_buf);
            self.esc_buf.clear();
            self.parse_state = ParseState::Ground;
        }
    }

    fn feed_byte(&mut self, b: u8, theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        match self.parse_state {
            ParseState::Ground => self.feed_ground(b, theme, out),
            ParseState::Esc => match b {
                0x1B => {
                    self.abort_candidate(out);
                    out.push(0x1B);
                    self.esc_buf.clear();
                    self.esc_buf.push(0x1B);
                }
                b'[' => {
                    self.esc_buf.push(b);
                    self.parse_state = ParseState::Csi;
                }
                b']' => {
                    self.esc_buf.push(b);
                    self.parse_state = ParseState::Osc;
                }
                b'P' | b'_' | b'^' | b'X' => {
                    self.esc_buf.push(b);
                    self.parse_state = ParseState::StringSeq;
                }
                0x20..=0x2F => {
                    self.esc_buf.push(b);
                    self.parse_state = ParseState::EscIntermediate;
                }
                0x18 | 0x1A => {
                    self.abort_candidate(out);
                    out.extend_from_slice(&self.esc_buf);
                    out.push(b);
                    self.esc_buf.clear();
                    self.parse_state = ParseState::Ground;
                }
                _ => {
                    self.esc_buf.push(b);
                    let seq = std::mem::take(&mut self.esc_buf);
                    self.parse_state = ParseState::Ground;
                    self.handle_esc_seq(&seq, out);
                }
            },
            ParseState::EscIntermediate => {
                if b == 0x1B {
                    self.abort_candidate(out);
                    out.extend_from_slice(&self.esc_buf);
                    self.esc_buf.clear();
                    self.esc_buf.push(0x1B);
                    self.parse_state = ParseState::Esc;
                } else if b == 0x18 || b == 0x1A {
                    self.abort_candidate(out);
                    out.extend_from_slice(&self.esc_buf);
                    out.push(b);
                    self.esc_buf.clear();
                    self.parse_state = ParseState::Ground;
                } else {
                    self.esc_buf.push(b);
                    if !(0x20..=0x2F).contains(&b) {
                        let seq = std::mem::take(&mut self.esc_buf);
                        self.parse_state = ParseState::Ground;
                        self.handle_esc_seq(&seq, out);
                    }
                }
            }
            ParseState::Csi => {
                if b == 0x1B {
                    self.abort_candidate(out);
                    out.extend_from_slice(&self.esc_buf);
                    self.esc_buf.clear();
                    self.esc_buf.push(0x1B);
                    self.parse_state = ParseState::Esc;
                } else if b == 0x18 || b == 0x1A {
                    self.abort_candidate(out);
                    out.extend_from_slice(&self.esc_buf);
                    out.push(b);
                    self.esc_buf.clear();
                    self.parse_state = ParseState::Ground;
                } else {
                    self.esc_buf.push(b);
                    if (0x40..=0x7E).contains(&b) {
                        let seq = std::mem::take(&mut self.esc_buf);
                        self.parse_state = ParseState::Ground;
                        self.handle_csi(&seq, theme, out);
                    } else if self.esc_buf.len() > 256 {
                        self.abort_candidate(out);
                        let seq = std::mem::take(&mut self.esc_buf);
                        self.parse_state = ParseState::Ground;
                        out.extend_from_slice(&seq);
                    }
                }
            }
            ParseState::Osc => {
                self.esc_buf.push(b);
                if b == 0x07 {
                    self.abort_candidate(out);
                    let seq = std::mem::take(&mut self.esc_buf);
                    self.parse_state = ParseState::Ground;
                    out.extend_from_slice(&seq);
                } else if b == 0x1B {
                    self.parse_state = ParseState::OscEsc;
                } else if self.esc_buf.len() > 8192 {
                    self.abort_candidate(out);
                    let seq = std::mem::take(&mut self.esc_buf);
                    out.extend_from_slice(&seq);
                    self.parse_state = ParseState::OscDrain;
                }
            }
            ParseState::OscEsc => {
                self.esc_buf.push(b);
                if b == b'\\' {
                    self.abort_candidate(out);
                    let seq = std::mem::take(&mut self.esc_buf);
                    self.parse_state = ParseState::Ground;
                    out.extend_from_slice(&seq);
                } else if b != 0x1B {
                    self.parse_state = ParseState::Osc;
                }
            }
            ParseState::OscDrain => {
                out.push(b);
                if b == 0x07 {
                    self.parse_state = ParseState::Ground;
                } else if b == 0x1B {
                    self.parse_state = ParseState::OscDrainEsc;
                }
            }
            ParseState::OscDrainEsc => {
                out.push(b);
                if b == b'\\' {
                    self.parse_state = ParseState::Ground;
                } else if b != 0x1B {
                    self.parse_state = ParseState::OscDrain;
                }
            }
            ParseState::StringSeq => {
                self.esc_buf.push(b);
                if b == 0x1B {
                    self.parse_state = ParseState::StringSeqEsc;
                } else if self.esc_buf.len() > 65536 {
                    self.abort_candidate(out);
                    let seq = std::mem::take(&mut self.esc_buf);
                    out.extend_from_slice(&seq);
                    self.parse_state = ParseState::StringDrain;
                }
            }
            ParseState::StringSeqEsc => {
                self.esc_buf.push(b);
                if b == b'\\' {
                    self.abort_candidate(out);
                    let seq = std::mem::take(&mut self.esc_buf);
                    self.parse_state = ParseState::Ground;
                    out.extend_from_slice(&seq);
                } else if b != 0x1B {
                    self.parse_state = ParseState::StringSeq;
                }
            }
            ParseState::StringDrain => {
                out.push(b);
                if b == 0x1B {
                    self.parse_state = ParseState::StringDrainEsc;
                }
            }
            ParseState::StringDrainEsc => {
                out.push(b);
                if b == b'\\' {
                    self.parse_state = ParseState::Ground;
                } else if b != 0x1B {
                    self.parse_state = ParseState::StringDrain;
                }
            }
        }
    }

    fn feed_ground(&mut self, b: u8, theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        if b < 0x80 && !self.utf8_buf.is_empty() {
            let broken = std::mem::take(&mut self.utf8_buf);
            self.utf8_expected = 0;
            self.emit_ground_bytes(&broken, 1, out);
        }

        if b == 0x1B {
            self.esc_buf.clear();
            self.esc_buf.push(0x1B);
            self.parse_state = ParseState::Esc;
            return;
        }

        if b < 0x20 || b == 0x7F {
            self.just_filled_eol = None;
            if b == b'\r' || b == b'\n' {
                self.finish_separator_if_ready(out);
            } else {
                self.abort_candidate(out);
            }
            match b {
                b'\r' => {
                    if matches!(self.prompt_state, PromptState::Active { .. }) {
                        self.fill_prompt_eol_if_needed(out);
                    }
                    self.screen.cur_col = 0;
                    self.screen.pending_wrap = false;
                    out.push(b);
                }
                b'\n' | 0x0B | 0x0C => {
                    if matches!(self.prompt_state, PromptState::Active { .. }) {
                        self.fill_prompt_eol_if_needed(out);
                    }
                    self.line_feed();
                    if matches!(self.prompt_state, PromptState::Active { .. }) {
                        self.mark_current_row_prompt();
                    }
                    out.push(b);
                }
                0x08 => {
                    self.screen.cur_col = self.screen.cur_col.saturating_sub(1);
                    self.screen.pending_wrap = false;
                    out.push(b);
                }
                b'\t' => {
                    let next_tab = ((self.screen.cur_col / 8) + 1) * 8;
                    self.screen.cur_col = next_tab.min(self.cols - 1);
                    self.screen.pending_wrap = false;
                    out.push(b);
                }
                _ => out.push(b),
            }
            return;
        }

        if b < 0x80 {
            self.just_filled_eol = None;
            let ch = b as char;
            self.handle_printable_char(ch, &[b], 1, theme, out);
            return;
        }

        if self.utf8_expected != 0 && (b & 0xC0) != 0x80 {
            let broken = std::mem::take(&mut self.utf8_buf);
            self.utf8_expected = 0;
            self.emit_ground_bytes(&broken, 1, out);
        }

        if self.utf8_expected == 0 {
            self.utf8_expected = if (b & 0xE0) == 0xC0 {
                2
            } else if (b & 0xF0) == 0xE0 {
                3
            } else if (b & 0xF8) == 0xF0 {
                4
            } else {
                self.just_filled_eol = None;
                self.emit_ground_bytes(&[b], 1, out);
                return;
            };
            self.utf8_buf.clear();
            self.utf8_buf.push(b);
        } else {
            self.utf8_buf.push(b);
            if self.utf8_buf.len() >= self.utf8_expected {
                let bytes = std::mem::take(&mut self.utf8_buf);
                self.utf8_expected = 0;
                self.just_filled_eol = None;
                if let Ok(s) = std::str::from_utf8(&bytes) {
                    if let Some(ch) = s.chars().next() {
                        let w = char_width(ch);
                        self.handle_printable_char(ch, &bytes, w, theme, out);
                        return;
                    }
                }
                self.emit_ground_bytes(&bytes, 1, out);
            }
        }
    }

    fn mark_current_row_prompt(&mut self) {
        let r = self.screen.cur_row;
        if r < self.screen.row_is_prompt.len() {
            self.screen.row_is_prompt[r] = true;
        }
    }

    fn clear_stale_prompt_row(&mut self, out: &mut Vec<u8>) {
        out.extend_from_slice(b"\x1b[49m\x1b[K");
        if let Some(bg_seq) = self.cur_explicit_bg.as_ref() {
            out.extend_from_slice(bg_seq);
        }
        self.screen.clear_row(self.screen.cur_row);
    }

    fn handle_printable_char(
        &mut self,
        ch: char,
        raw: &[u8],
        width: usize,
        theme: Option<&ThemeSpec>,
        out: &mut Vec<u8>,
    ) {
        if matches!(self.prompt_state, PromptState::SeparatorCandidate { .. }) {
            let keep_buffering = match &mut self.prompt_state {
                PromptState::SeparatorCandidate {
                    dash_bytes,
                    dash_count,
                    saw_reset,
                    ..
                } if !*saw_reset && ch == '─' => {
                    dash_bytes.extend_from_slice(raw);
                    *dash_count += 1;
                    *dash_count <= 512
                }
                _ => false,
            };
            if keep_buffering {
                return;
            }
            // Non-`─` char arrived (or text arrived on the same row after a reset, e.g.
            // `────────────────────\x1b[m file.rs`): abort and emit the whole row verbatim!
            self.abort_candidate(out);
        } else if matches!(self.prompt_state, PromptState::Inactive)
            && ch == '─'
            && self.hide_prompt_separator
            && !self.cur_bold
            && !self.cur_reverse
            && self.cur_explicit_bg.is_none()
        {
            // Border SGR carried across a preceding newline without being re-emitted at col 0:
            if let Some(th) = theme {
                if th.border.is_some() && self.cur_fg_rgb == th.border {
                    let continuing = self.screen.cur_row < self.screen.row_is_hidden_sep.len()
                        && self.screen.row_is_hidden_sep[self.screen.cur_row];
                    if self.screen.cur_col == 0 || continuing {
                        let mut dash_bytes = Vec::with_capacity(200);
                        dash_bytes.extend_from_slice(raw);
                        self.prompt_state = PromptState::SeparatorCandidate {
                            raw_sgr: Vec::new(),
                            dash_bytes,
                            dash_count: 1,
                            continuing_hidden: continuing,
                            trailing_sgr: Vec::new(),
                            saw_reset: false,
                        };
                        return;
                    }
                }
            }
        }

        if matches!(self.prompt_state, PromptState::Candidate { .. }) {
            let decision = if let PromptState::Candidate {
                lead_bytes,
                lead_chars,
                ..
            } = &mut self.prompt_state
            {
                lead_bytes.extend_from_slice(raw);
                lead_chars.push(ch);
                if lead_chars.len() == 1 {
                    if ch == '>' || ch == ' ' {
                        None
                    } else {
                        Some(false)
                    }
                } else {
                    let is_prompt_prefix = (lead_chars[0] == '>' && lead_chars[1] == ' ')
                        || (lead_chars[0] == ' ' && lead_chars[1] == ' ');
                    Some(is_prompt_prefix)
                }
            } else {
                None
            };

            match decision {
                None => return,
                Some(true) => {
                    if let PromptState::Candidate {
                        injected_sgr,
                        lead_bytes,
                        lead_chars,
                        ..
                    } = std::mem::replace(&mut self.prompt_state, PromptState::Inactive)
                    {
                        let prompt_bg = extract_injected_bg(&injected_sgr)
                            .unwrap_or(Rgb::new(233, 230, 213));
                        out.extend_from_slice(&injected_sgr);
                        out.extend_from_slice(&lead_bytes);
                        self.prompt_state = PromptState::Active { prompt_bg };
                        self.mark_current_row_prompt();
                        for c in lead_chars {
                            self.advance_col(char_width(c));
                        }
                    }
                    return;
                }
                Some(false) => {
                    self.abort_candidate(out);
                    return;
                }
            }
        }

        if matches!(self.prompt_state, PromptState::Inactive)
            && self.screen.cur_col == 0
            && self.screen.cur_row < self.screen.row_is_prompt.len()
        {
            if self.screen.row_is_prompt[self.screen.cur_row] {
                self.clear_stale_prompt_row(out);
            }
            self.screen.row_is_hidden_sep[self.screen.cur_row] = false;
        }

        out.extend_from_slice(raw);
        self.advance_col(width);
        if matches!(self.prompt_state, PromptState::Active { .. }) {
            self.mark_current_row_prompt();
        }
    }

    fn emit_ground_bytes(&mut self, bytes: &[u8], width: usize, out: &mut Vec<u8>) {
        self.abort_candidate(out);
        if matches!(self.prompt_state, PromptState::Inactive)
            && self.screen.cur_col == 0
            && self.screen.cur_row < self.screen.row_is_prompt.len()
            && self.screen.row_is_prompt[self.screen.cur_row]
        {
            self.clear_stale_prompt_row(out);
        }
        out.extend_from_slice(bytes);
        self.advance_col(width);
        if matches!(self.prompt_state, PromptState::Active { .. }) {
            self.mark_current_row_prompt();
        }
    }

    fn finish_separator_if_ready(&mut self, out: &mut Vec<u8>) {
        if !matches!(self.prompt_state, PromptState::SeparatorCandidate { .. }) {
            return;
        }
        let should_hide = match &self.prompt_state {
            PromptState::SeparatorCandidate {
                dash_count,
                continuing_hidden,
                ..
            } => *dash_count >= 20 || (*continuing_hidden && *dash_count >= 1),
            _ => false,
        };
        if !should_hide {
            self.abort_candidate(out);
            return;
        }
        if let PromptState::SeparatorCandidate {
            dash_count,
            trailing_sgr,
            ..
        } = std::mem::replace(&mut self.prompt_state, PromptState::Inactive)
        {
            let r = self.screen.cur_row;
            if r < self.screen.row_is_prompt.len() && self.screen.row_is_prompt[r] {
                self.clear_stale_prompt_row(out);
            } else {
                out.extend_from_slice(b"\x1b[K");
            }
            if r < self.screen.row_is_hidden_sep.len() {
                self.screen.row_is_hidden_sep[r] = true;
            }
            let max_step = self.cols.saturating_sub(1).saturating_sub(self.screen.cur_col);
            let step = dash_count.min(max_step);
            if step > 0 {
                out.extend_from_slice(format!("\x1b[{step}C").as_bytes());
                self.screen.cur_col += step;
            }
            // Exact match for `CSI C`: never leaves `pending_wrap` set on a full-width rule.
            self.screen.pending_wrap = false;
            out.extend_from_slice(&trailing_sgr);
        }
    }

    fn abort_candidate(&mut self, out: &mut Vec<u8>) {
        match &self.prompt_state {
            PromptState::Candidate { .. } | PromptState::SeparatorCandidate { .. } => {}
            _ => return,
        }
        match std::mem::replace(&mut self.prompt_state, PromptState::Inactive) {
            PromptState::Candidate {
                raw_sgr,
                lead_bytes,
                lead_chars,
                ..
            } => {
                if self.screen.cur_col == 0
                    && self.screen.cur_row < self.screen.row_is_prompt.len()
                    && self.screen.row_is_prompt[self.screen.cur_row]
                {
                    self.clear_stale_prompt_row(out);
                }
                out.extend_from_slice(&raw_sgr);
                out.extend_from_slice(&lead_bytes);
                for c in lead_chars {
                    self.advance_col(char_width(c));
                }
            }
            PromptState::SeparatorCandidate {
                raw_sgr,
                dash_bytes,
                dash_count,
                trailing_sgr,
                ..
            } => {
                if self.screen.cur_col == 0
                    && self.screen.cur_row < self.screen.row_is_prompt.len()
                    && self.screen.row_is_prompt[self.screen.cur_row]
                {
                    self.clear_stale_prompt_row(out);
                }
                out.extend_from_slice(&raw_sgr);
                out.extend_from_slice(&dash_bytes);
                for _ in 0..dash_count {
                    self.advance_col(1);
                }
                out.extend_from_slice(&trailing_sgr);
            }
            _ => {}
        }
    }

    fn fill_prompt_eol_if_needed(&mut self, out: &mut Vec<u8>) {
        if !self.screen.pending_wrap && self.tail_is_blank(self.screen.cur_col) {
            out.extend_from_slice(b"\x1b[K");
            self.just_filled_eol = Some((self.screen.cur_row, self.screen.cur_col));
        }
    }

    fn advance_col(&mut self, width: usize) {
        if width == 0 {
            return;
        }
        if self.screen.pending_wrap {
            self.screen.pending_wrap = false;
            self.screen.cur_col = 0;
            self.line_feed();
            if matches!(self.prompt_state, PromptState::Active { .. }) {
                self.mark_current_row_prompt();
            }
        } else if width > 1 && self.screen.cur_col + width > self.cols && self.cols > 1 {
            self.screen.cur_col = 0;
            self.line_feed();
            if matches!(self.prompt_state, PromptState::Active { .. }) {
                self.mark_current_row_prompt();
            }
        }

        if self.screen.cur_col + width >= self.cols {
            self.screen.cur_col = self.cols - 1;
            self.screen.pending_wrap = true;
        } else {
            self.screen.cur_col += width;
        }
    }

    fn line_feed(&mut self) {
        if self.screen.cur_row == self.screen.scroll_bottom {
            self.scroll_up_region(1);
        } else if self.screen.cur_row + 1 < self.rows {
            self.screen.cur_row += 1;
        }
    }

    fn scroll_up_region(&mut self, n: usize) {
        if n == 0 || self.rows == 0 {
            return;
        }
        let top = self.screen.scroll_top.min(self.rows - 1);
        let bot = self.screen.scroll_bottom.min(self.rows - 1);
        if top > bot {
            return;
        }
        let len = bot - top + 1;
        if n >= len {
            for r in top..=bot {
                self.screen.clear_row(r);
            }
            return;
        }
        let last_keep = bot - n;
        for r in top..=last_keep {
            self.screen.row_is_prompt[r] = self.screen.row_is_prompt[r + n];
            self.screen.row_is_hidden_sep[r] = self.screen.row_is_hidden_sep[r + n];
        }
        for r in (last_keep + 1)..=bot {
            self.screen.clear_row(r);
        }
    }

    fn scroll_down_region(&mut self, n: usize) {
        if n == 0 || self.rows == 0 {
            return;
        }
        let top = self.screen.scroll_top.min(self.rows - 1);
        let bot = self.screen.scroll_bottom.min(self.rows - 1);
        if top > bot {
            return;
        }
        let len = bot - top + 1;
        if n >= len {
            for r in top..=bot {
                self.screen.clear_row(r);
            }
            return;
        }
        for r in (top + n..=bot).rev() {
            self.screen.row_is_prompt[r] = self.screen.row_is_prompt[r - n];
            self.screen.row_is_hidden_sep[r] = self.screen.row_is_hidden_sep[r - n];
        }
        for r in top..(top + n) {
            self.screen.clear_row(r);
        }
    }

    fn handle_esc_seq(&mut self, seq: &[u8], out: &mut Vec<u8>) {
        self.just_filled_eol = None;
        self.abort_candidate(out);
        if seq.len() == 2 {
            match seq[1] {
                b'D' => {
                    self.line_feed();
                    self.screen.pending_wrap = false;
                }
                b'E' => {
                    self.screen.cur_col = 0;
                    self.line_feed();
                    self.screen.pending_wrap = false;
                }
                b'M' => {
                    if self.screen.cur_row == self.screen.scroll_top {
                        self.scroll_down_region(1);
                    } else {
                        self.screen.cur_row = self.screen.cur_row.saturating_sub(1);
                    }
                    self.screen.pending_wrap = false;
                }
                b'7' => self.screen.saved_cursor = (self.screen.cur_row, self.screen.cur_col),
                b'8' => {
                    // The colors come back too, so the bar color is no longer the active one.
                    self.prompt_state = PromptState::Inactive;
                    self.screen.cur_row = self.screen.saved_cursor.0.min(self.rows - 1);
                    self.screen.cur_col = self.screen.saved_cursor.1.min(self.cols - 1);
                    self.screen.pending_wrap = false;
                }
                b'c' => {
                    self.screen.reset_all(self.rows);
                    self.saved_primary_screen = None;
                    self.prompt_state = PromptState::Inactive;
                    self.cur_fg_rgb = None;
                    self.cur_bold = false;
                    self.cur_reverse = false;
                    self.cur_explicit_bg = None;
                }
                _ => {}
            }
        }
        out.extend_from_slice(seq);
    }

    fn handle_csi(&mut self, seq: &[u8], theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        if seq.len() < 3 {
            out.extend_from_slice(seq);
            return;
        }
        let final_byte = seq[seq.len() - 1];
        let body = &seq[2..seq.len() - 1];

        if final_byte == b'm' && !body.starts_with(b"?") && !body.starts_with(b">") {
            self.handle_sgr(seq, body, theme, out);
            return;
        }

        if let Some((fr, fc)) = self.just_filled_eol.take() {
            if fr == self.screen.cur_row && fc == self.screen.cur_col {
                if final_byte == b'K' && parse_csi_u32(body, 0, 0) == 0 {
                    return;
                }
                if final_byte == b'X' {
                    return;
                }
            }
        }

        // End-of-row CSI (EL 0 or vertical cursor jump) commits a pending pure-dash separator!
        if matches!(self.prompt_state, PromptState::SeparatorCandidate { .. })
            && (matches!(final_byte, b'H' | b'f' | b'd' | b'A' | b'B' | b'E' | b'F')
                || (final_byte == b'K' && parse_csi_u32(body, 0, 0) == 0))
        {
            self.finish_separator_if_ready(out);
        } else {
            self.abort_candidate(out);
        }

        if let Some(priv_body) = body.strip_prefix(b"?") {
            if final_byte == b'h' || final_byte == b'l' {
                if priv_body.split(|&c| c == b';').any(|tok| tok == b"2026") {
                    if final_byte == b'l' {
                        self.repair_rows(theme, out);
                    }
                    self.in_sync_frame = final_byte == b'h';
                }
                let mut kept: Vec<&[u8]> = Vec::new();
                let mut stripped_any = false;
                for tok in priv_body.split(|&c| c == b';') {
                    if tok == b"1049" || tok == b"1047" || tok == b"47" {
                        if final_byte == b'h' {
                            if self.saved_primary_screen.is_none() {
                                self.saved_primary_screen = Some(self.screen.clone());
                                self.main_cursor_known = self.cursor_known;
                            }
                            self.screen.reset_all(self.rows);
                        } else if let Some(mut primary) = self.saved_primary_screen.take() {
                            primary.resize(self.cols, self.rows);
                            self.screen = primary;
                            self.cursor_known = self.main_cursor_known;
                        } else {
                            self.screen.reset_all(self.rows);
                        }
                        self.prompt_state = PromptState::Inactive;
                    }
                    if self.strip_conpty_host_seqs && tok == b"9001" {
                        stripped_any = true;
                        continue;
                    }
                    kept.push(tok);
                }
                if stripped_any {
                    if !kept.is_empty() {
                        out.extend_from_slice(b"\x1b[?");
                        for (idx, tok) in kept.iter().enumerate() {
                            if idx > 0 {
                                out.push(b';');
                            }
                            out.extend_from_slice(tok);
                        }
                        out.push(final_byte);
                    }
                    return;
                }
            }
            out.extend_from_slice(seq);
            return;
        }

        if self.strip_conpty_host_seqs {
            if final_byte == b'c' && (body.is_empty() || body == b"0") && !self.da1_handshake_absorbed {
                self.da1_handshake_absorbed = true;
                self.saw_da1_query = true;
                return;
            }
            if final_byte == b't' && body == b"1" && !self.da1_handshake_absorbed {
                return;
            }
        }

        match final_byte {
            b'H' | b'f' => {
                let r = parse_csi_u32(body, 0, 1).max(1) as usize - 1;
                let c = parse_csi_u32(body, 1, 1).max(1) as usize - 1;
                self.screen.cur_row = r.min(self.rows - 1);
                self.screen.cur_col = c.min(self.cols - 1);
                self.screen.pending_wrap = false;
                self.cursor_known = true;
                out.extend_from_slice(seq);
            }
            b'G' | b'`' => {
                let c = parse_csi_u32(body, 0, 1).max(1) as usize - 1;
                self.screen.cur_col = c.min(self.cols - 1);
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'd' => {
                let r = parse_csi_u32(body, 0, 1).max(1) as usize - 1;
                self.screen.cur_row = r.min(self.rows - 1);
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'A' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.screen.cur_row = self.screen.cur_row.saturating_sub(n);
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'B' | b'e' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.screen.cur_row = (self.screen.cur_row + n).min(self.rows - 1);
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'C' | b'a' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.screen.cur_col = (self.screen.cur_col + n).min(self.cols - 1);
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'D' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.screen.cur_col = self.screen.cur_col.saturating_sub(n);
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'E' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.screen.cur_row = (self.screen.cur_row + n).min(self.rows - 1);
                self.screen.cur_col = 0;
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'F' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.screen.cur_row = self.screen.cur_row.saturating_sub(n);
                self.screen.cur_col = 0;
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b'J' => {
                let mode = parse_csi_u32(body, 0, 0);
                match mode {
                    0 => {
                        let start = if self.screen.cur_col == 0 {
                            self.screen.cur_row
                        } else {
                            self.screen.cur_row + 1
                        };
                        for r in start..self.rows {
                            self.screen.clear_row(r);
                        }
                    }
                    1 => {
                        for r in 0..self.screen.cur_row.min(self.rows) {
                            self.screen.clear_row(r);
                        }
                    }
                    2 | 3 => self.screen.clear_all_rows(),
                    _ => {}
                }
                out.extend_from_slice(seq);
            }
            b'K' => {
                let mode = parse_csi_u32(body, 0, 0);
                let r = self.screen.cur_row;
                if matches!(self.prompt_state, PromptState::Inactive) && r < self.rows {
                    if mode == 2 || (mode == 0 && self.screen.cur_col == 0) {
                        self.screen.clear_row(r);
                        out.extend_from_slice(seq);
                        return;
                    }
                    if mode == 0 && self.screen.cur_col >= 2 && self.screen.row_is_prompt[r] {
                        if let Some(th) = theme.filter(|_| self.paint_prompt_bar) {
                            let bg = th.prompt_bg;
                            out.extend_from_slice(
                                format!("\x1b[48;2;{};{};{}m\x1b[K\x1b[49m", bg.r, bg.g, bg.b)
                                    .as_bytes(),
                            );
                            if let Some(prev_bg) = self.cur_explicit_bg.as_ref() {
                                out.extend_from_slice(prev_bg);
                            }
                            return;
                        }
                    }
                }
                out.extend_from_slice(seq);
            }
            b'X' => {
                let r = self.screen.cur_row;
                let count = parse_csi_u32(body, 0, 1).max(1) as usize;
                if matches!(self.prompt_state, PromptState::Inactive)
                    && r < self.rows
                    && self.screen.row_is_prompt[r]
                    && self.tail_is_blank(self.screen.cur_col.saturating_add(count))
                {
                    out.extend_from_slice(b"\x1b[K");
                    if self.screen.cur_col == 0 {
                        self.screen.clear_row(r);
                    }
                } else {
                    out.extend_from_slice(seq);
                }
            }
            b'b' => {
                // Repeats the last character. A repair may have printed another one since, so
                // write it out instead of asking the terminal to remember.
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                if let Some(ch) = self.raw.last_char {
                    let mut buf = [0; 4];
                    let bytes = ch.encode_utf8(&mut buf).as_bytes();
                    for _ in 0..n.min(self.cols * self.rows) {
                        self.handle_printable_char(ch, bytes, char_width(ch), theme, out);
                    }
                }
            }
            b'S' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.scroll_up_region(n);
                out.extend_from_slice(seq);
            }
            b'T' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                self.scroll_down_region(n);
                out.extend_from_slice(seq);
            }
            b'L' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                if self.screen.cur_row >= self.screen.scroll_top
                    && self.screen.cur_row <= self.screen.scroll_bottom
                {
                    let old_top = self.screen.scroll_top;
                    self.screen.scroll_top = self.screen.cur_row;
                    self.scroll_down_region(n);
                    self.screen.scroll_top = old_top;
                }
                out.extend_from_slice(seq);
            }
            b'M' => {
                let n = parse_csi_u32(body, 0, 1).max(1) as usize;
                if self.screen.cur_row >= self.screen.scroll_top
                    && self.screen.cur_row <= self.screen.scroll_bottom
                {
                    let old_top = self.screen.scroll_top;
                    self.screen.scroll_top = self.screen.cur_row;
                    self.scroll_up_region(n);
                    self.screen.scroll_top = old_top;
                }
                out.extend_from_slice(seq);
            }
            b'r' => {
                let t = parse_csi_u32(body, 0, 1).max(1) as usize - 1;
                let b_val = parse_csi_u32(body, 1, self.rows as u32).max(1) as usize - 1;
                if t < b_val && b_val < self.rows {
                    self.screen.scroll_top = t;
                    self.screen.scroll_bottom = b_val;
                } else {
                    self.screen.scroll_top = 0;
                    self.screen.scroll_bottom = self.rows - 1;
                }
                self.screen.cur_row = 0;
                self.screen.cur_col = 0;
                self.screen.pending_wrap = false;
                out.extend_from_slice(seq);
            }
            b's' => {
                self.screen.saved_cursor = (self.screen.cur_row, self.screen.cur_col);
                out.extend_from_slice(seq);
            }
            b'u' => {
                if !body.starts_with(b"<") && !body.starts_with(b">") && !body.starts_with(b"?") {
                    self.prompt_state = PromptState::Inactive;
                    self.screen.cur_row = self.screen.saved_cursor.0.min(self.rows - 1);
                    self.screen.cur_col = self.screen.saved_cursor.1.min(self.cols - 1);
                    self.screen.pending_wrap = false;
                }
                out.extend_from_slice(seq);
            }
            _ => out.extend_from_slice(seq),
        }
    }

    fn handle_sgr(&mut self, raw_seq: &[u8], body: &[u8], theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        self.just_filled_eol = None;
        if let PromptState::SeparatorCandidate {
            trailing_sgr,
            saw_reset,
            ..
        } = &mut self.prompt_state
        {
            let is_reset = body.is_empty() || body == b"0";
            if is_reset && !*saw_reset {
                // Hold the reset until we confirm end-of-row (`\r`/`\n`/`CSI K`/cursor jump) so
                // a titled rule like `─×20\x1b[m file.rs` is never partially erased.
                *saw_reset = true;
                trailing_sgr.extend_from_slice(raw_seq);
                self.cur_fg_rgb = None;
                self.cur_bold = false;
                self.cur_reverse = false;
                self.cur_explicit_bg = None;
                return;
            }
            self.abort_candidate(out);
        } else {
            self.abort_candidate(out);
        }

        let tokens: Vec<&str> = if body.is_empty() {
            Vec::new()
        } else {
            match std::str::from_utf8(body) {
                Ok(s) => s.split(';').collect(),
                Err(_) => {
                    out.extend_from_slice(raw_seq);
                    return;
                }
            }
        };

        let mut cleaned: Vec<&str> = Vec::with_capacity(tokens.len());
        let mut stripped_inline_bg = false;
        let mut is_reset_all = tokens.is_empty();
        let mut resets_bg = tokens.is_empty();

        if tokens.is_empty() {
            self.cur_fg_rgb = None;
            self.cur_bold = false;
            self.cur_reverse = false;
            self.cur_explicit_bg = None;
        }

        let seq_has_24bit_fg = has_24bit_fg_token(&tokens);

        let mut i = 0;
        while i < tokens.len() {
            let t = tokens[i];

            if self.strip_inline_code_bg
                && seq_has_24bit_fg
                && (t == "48:5:254" || t == "48:5:236")
            {
                stripped_inline_bg = true;
                i += 1;
                continue;
            }

            if t == "48" && i + 2 < tokens.len() && tokens[i + 1] == "5" {
                let idx = tokens[i + 2];
                if self.strip_inline_code_bg && seq_has_24bit_fg && (idx == "254" || idx == "236") {
                    stripped_inline_bg = true;
                    i += 3;
                    continue;
                }
                self.cur_explicit_bg = Some(format!("\x1b[48;5;{idx}m").into_bytes());
                cleaned.extend_from_slice(&tokens[i..i + 3]);
                i += 3;
                continue;
            }

            if t == "48" && i + 4 < tokens.len() && tokens[i + 1] == "2" {
                self.cur_explicit_bg = Some(
                    format!("\x1b[48;2;{};{};{}m", tokens[i + 2], tokens[i + 3], tokens[i + 4])
                        .into_bytes(),
                );
                cleaned.extend_from_slice(&tokens[i..i + 5]);
                i += 5;
                continue;
            }

            if t == "38" && i + 4 < tokens.len() && tokens[i + 1] == "2" {
                if let (Ok(r), Ok(g), Ok(b)) = (
                    tokens[i + 2].parse::<u8>(),
                    tokens[i + 3].parse::<u8>(),
                    tokens[i + 4].parse::<u8>(),
                ) {
                    self.cur_fg_rgb = Some(Rgb::new(r, g, b));
                }
                cleaned.extend_from_slice(&tokens[i..i + 5]);
                i += 5;
                continue;
            }

            if t.starts_with("38:2:") {
                let parts: Vec<&str> = t.split(':').collect();
                let rgb_slice = if parts.len() == 6 {
                    Some((parts[3], parts[4], parts[5]))
                } else if parts.len() == 5 {
                    Some((parts[2], parts[3], parts[4]))
                } else {
                    None
                };
                if let Some((rs, gs, bs)) = rgb_slice {
                    if let (Ok(r), Ok(g), Ok(b)) = (rs.parse::<u8>(), gs.parse::<u8>(), bs.parse::<u8>()) {
                        self.cur_fg_rgb = Some(Rgb::new(r, g, b));
                    }
                }
                cleaned.push(t);
                i += 1;
                continue;
            }

            if t == "38" && i + 2 < tokens.len() && tokens[i + 1] == "5" {
                self.cur_fg_rgb = None;
                cleaned.extend_from_slice(&tokens[i..i + 3]);
                i += 3;
                continue;
            }

            match t {
                "" | "0" => {
                    is_reset_all = true;
                    resets_bg = true;
                    self.cur_fg_rgb = None;
                    self.cur_bold = false;
                    self.cur_reverse = false;
                    self.cur_explicit_bg = None;
                }
                "1" => self.cur_bold = true,
                "7" => self.cur_reverse = true,
                "22" => self.cur_bold = false,
                "27" => self.cur_reverse = false,
                "39" => self.cur_fg_rgb = None,
                "49" => {
                    resets_bg = true;
                    self.cur_explicit_bg = None;
                }
                _ => {
                    if let Ok(n) = t.parse::<u32>() {
                        if (30..=37).contains(&n) || (90..=97).contains(&n) {
                            self.cur_fg_rgb = None;
                        } else if (40..=47).contains(&n) || (100..=107).contains(&n) {
                            self.cur_explicit_bg = Some(format!("\x1b[{n}m").into_bytes());
                        }
                    } else if t.starts_with("48:") {
                        self.cur_explicit_bg = Some(format!("\x1b[{t}m").into_bytes());
                    }
                }
            }
            cleaned.push(t);
            i += 1;
        }

        let base_sgr: Vec<u8> = if stripped_inline_bg {
            if cleaned.is_empty() {
                return;
            }
            let mut s = Vec::with_capacity(raw_seq.len());
            s.extend_from_slice(b"\x1b[");
            for (idx, tok) in cleaned.iter().enumerate() {
                if idx > 0 {
                    s.push(b';');
                }
                s.extend_from_slice(tok.as_bytes());
            }
            s.push(b'm');
            s
        } else {
            raw_seq.to_vec()
        };

        let Some(th) = theme.filter(|_| self.paint_prompt_bar) else {
            out.extend_from_slice(&base_sgr);
            return;
        };

        let is_prompt_style = self.cur_fg_rgb == Some(th.user_fg)
            && self.cur_bold
            && self.cur_explicit_bg.is_none()
            && !self.cur_reverse;

        if matches!(self.prompt_state, PromptState::Active { .. }) {
            if !is_prompt_style {
                if is_reset_all || resets_bg || (self.cur_explicit_bg.is_none() && !self.cur_reverse) {
                    self.fill_prompt_eol_if_needed(out);
                }
                self.prompt_state = PromptState::Inactive;
                if !is_reset_all && !resets_bg && self.cur_explicit_bg.is_none() {
                    out.extend_from_slice(b"\x1b[49m");
                }
                out.extend_from_slice(&base_sgr);
                return;
            }
        }

        if is_prompt_style {
            let injected_sgr = inject_bg_into_sgr(&base_sgr, th.prompt_bg);
            if self.screen.cur_col == 0 {
                self.prompt_state = PromptState::Candidate {
                    raw_sgr: base_sgr,
                    injected_sgr,
                    lead_bytes: Vec::with_capacity(4),
                    lead_chars: Vec::with_capacity(2),
                };
                return;
            } else if self.screen.cur_row < self.rows
                && self.screen.row_is_prompt[self.screen.cur_row]
            {
                out.extend_from_slice(&injected_sgr);
                self.prompt_state = PromptState::Active {
                    prompt_bg: th.prompt_bg,
                };
                return;
            }
        }

        if self.hide_prompt_separator
            && !self.cur_bold
            && !self.cur_reverse
            && self.cur_explicit_bg.is_none()
            && th.border.is_some()
            && self.cur_fg_rgb == th.border
        {
            let continuing = self.screen.cur_row < self.screen.row_is_hidden_sep.len()
                && self.screen.row_is_hidden_sep[self.screen.cur_row];
            if self.screen.cur_col == 0 || continuing {
                self.prompt_state = PromptState::SeparatorCandidate {
                    raw_sgr: base_sgr,
                    dash_bytes: Vec::with_capacity(200),
                    dash_count: 0,
                    continuing_hidden: continuing,
                    trailing_sgr: Vec::new(),
                    saw_reset: false,
                };
                return;
            }
        }

        if self.screen.cur_col == 0 && self.screen.cur_row < self.rows && !is_reset_all {
            if self.screen.row_is_prompt[self.screen.cur_row] {
                self.clear_stale_prompt_row(out);
            }
            self.screen.row_is_hidden_sep[self.screen.cur_row] = false;
        }

        out.extend_from_slice(&base_sgr);
    }
}

fn has_24bit_fg_token(tokens: &[&str]) -> bool {
    let mut i = 0;
    while i < tokens.len() {
        let t = tokens[i];
        if t == "38" && i + 4 < tokens.len() && tokens[i + 1] == "2" {
            return true;
        }
        if t.starts_with("38:2:") {
            return true;
        }
        i += 1;
    }
    false
}

fn inject_bg_into_sgr(sgr: &[u8], bg: Rgb) -> Vec<u8> {
    let mut out = Vec::with_capacity(sgr.len() + 20);
    if sgr.len() >= 3 && sgr.ends_with(b"m") {
        out.extend_from_slice(&sgr[..sgr.len() - 1]);
        if sgr.len() > 3 {
            out.push(b';');
        }
        out.extend_from_slice(format!("48;2;{};{};{}m", bg.r, bg.g, bg.b).as_bytes());
    } else {
        out.extend_from_slice(sgr);
        out.extend_from_slice(format!("\x1b[48;2;{};{};{}m", bg.r, bg.g, bg.b).as_bytes());
    }
    out
}

fn extract_injected_bg(sgr: &[u8]) -> Option<Rgb> {
    let s = std::str::from_utf8(sgr).ok()?;
    let idx = s.rfind("48;2;")?;
    let tail = &s[idx + 5..];
    let end = tail.find('m')?;
    let parts: Vec<&str> = tail[..end].split(';').collect();
    if parts.len() >= 3 {
        Some(Rgb::new(
            parts[0].parse().ok()?,
            parts[1].parse().ok()?,
            parts[2].parse().ok()?,
        ))
    } else {
        None
    }
}

fn parse_csi_u32(body: &[u8], index: usize, default: u32) -> u32 {
    let Ok(s) = std::str::from_utf8(body) else {
        return default;
    };
    s.split(';')
        .nth(index)
        .and_then(|tok| {
            if tok.is_empty() {
                None
            } else {
                tok.parse::<u32>().ok()
            }
        })
        .unwrap_or(default)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn everforest_light() -> ThemeSpec {
        ThemeSpec {
            user_fg: Rgb::new(35, 109, 81),
            prompt_bg: Rgb::new(232, 230, 211),
            bg: Rgb::new(253, 246, 227),
            border: Some(Rgb::new(130, 145, 129)),
            light: true,
        }
    }

    fn run(input: &[u8], cols: usize, rows: usize) -> String {
        let th = everforest_light();
        let mut f = VtFilter::new(cols, rows);
        let mut out = Vec::new();
        f.process(input, Some(&th), &mut out);
        f.finish(&mut out);
        String::from_utf8(out).unwrap()
    }

    #[test]
    fn strips_light_and_dark_inline_code_gray_pill_only() {
        let input = concat!(
            "Make \x1b[38;2;178;38;134;48;5;254muserFg\x1b[38;2;87;101;108;49m and ",
            "\x1b[38;2;138;180;248;48;5;236mdarkCode\x1b[38;2;232;234;237;49m plus ",
            "\x1b[38;5;228;48;5;63;1m Findings \x1b[m and \x1b[48;5;236mstandalone\x1b[m"
        );
        let out = run(input.as_bytes(), 100, 30);
        assert!(out.contains("\x1b[38;2;178;38;134muserFg\x1b[38;2;87;101;108;49m"));
        assert!(out.contains("\x1b[38;2;138;180;248mdarkCode\x1b[38;2;232;234;237;49m"));
        assert!(out.contains("\x1b[38;5;228;48;5;63;1m Findings \x1b[m"));
        assert!(out.contains("\x1b[48;5;236mstandalone\x1b[m"));
        assert!(!out.contains("48;5;254"));
    }

    #[test]
    fn paints_full_width_prompt_bar_and_excludes_tools_and_tokens() {
        let input = concat!(
            "\x1b[H",
            "\x1b[38;2;35;109;81;1m> hello world\x1b[m\r\n",
            "\x1b[38;2;35;109;81;1m  second line\x1b[m\r\n",
            "\x1b[38;2;35;109;81;1m  \x1b[m\r\n",
            "\x1b[38;2;92;105;1m●\x1b[m \x1b[38;2;35;109;81;1mRead\x1b[38;2;91;102;89;22m(foo.rs)\x1b[m\r\n",
            "\x1b[38;2;35;109;81;1m824 in | 43 out | 0 thinking\x1b[m\r\n",
        );
        let out = run(input.as_bytes(), 80, 20);
        assert!(out.contains("\x1b[38;2;35;109;81;1;48;2;232;230;211m> hello world\x1b[K\x1b[m\r\n"));
        assert!(out.contains("\x1b[38;2;35;109;81;1;48;2;232;230;211m  second line\x1b[K\x1b[m\r\n"));
        assert!(out.contains("\x1b[38;2;35;109;81;1;48;2;232;230;211m  \x1b[K\x1b[m\r\n"));
        assert!(out.contains("\x1b[38;2;92;105;1m●\x1b[m \x1b[38;2;35;109;81;1mRead\x1b[38;2;91;102;89;22m(foo.rs)\x1b[m"));
        assert!(out.contains("\x1b[38;2;35;109;81;1m824 in | 43 out | 0 thinking\x1b[m"));
    }

    #[test]
    fn incremental_cell_diff_keeps_full_width_and_swallows_trailing_el() {
        let input = concat!(
            "\x1b[H\x1b[38;2;35;109;81;1m  STATUS: PASS | FAIL\x1b[m\r\n",
            "\x1b[1;4H\x1b[38;2;35;109;81;1mUMMARY:\x1b[m\x1b[K\r\n",
        );
        let out = run(input.as_bytes(), 80, 20);
        // The old text is still there after `UMMARY:`, so only agy's own `CSI K` may erase it.
        assert!(out.contains(concat!(
            "\x1b[1;4H\x1b[38;2;35;109;81;1;48;2;232;230;211mUMMARY:\x1b[m",
            "\x1b[48;2;232;230;211m\x1b[K\x1b[49m\r\n"
        )));
    }

    #[test]
    fn clears_stale_prompt_bar_on_non_prompt_overwrite_and_preserves_midline_ech() {
        let col0_edit = "\x1b[H\x1b[38;2;35;109;81;1m> abcdef\x1b[m\x1b[H\x1b[1X";
        let col0_out = run(col0_edit.as_bytes(), 80, 20);
        assert!(col0_out.ends_with("\x1b[H\x1b[1X"), "ACTUAL: {:?}", col0_out);

        let mid_edit = "\x1b[H\x1b[38;2;35;109;81;1m> abcdef\x1b[m\x1b[1;5H\x1b[1X";
        let mid_out = run(mid_edit.as_bytes(), 80, 20);
        assert!(mid_out.ends_with("\x1b[1;5H\x1b[1X"), "ACTUAL: {:?}", mid_out);

        let bold_off = "\x1b[H\x1b[38;2;35;109;81;1m> a\x1b[22mplain\x1b[m";
        let bo_out = run(bold_off.as_bytes(), 80, 20);
        assert!(
            bo_out.contains("> a\x1b[K\x1b[49m\x1b[22mplain"),
            "CSI 22m must reset injected bg: {:?}",
            bo_out
        );

        let overwrite = concat!(
            "\x1b[H\x1b[38;2;35;109;81;1m> long prompt text here\x1b[m\r\n",
            "\x1b[H  \x1b[38;2;87;101;108mShort reply.\x1b[20X\x1b[m\r\n",
        );
        let ov_out = run(overwrite.as_bytes(), 80, 20);
        assert!(ov_out.contains("\x1b[H\x1b[49m\x1b[K  \x1b[38;2;87;101;108mShort reply."));
    }

    #[test]
    fn no_panic_on_one_row_or_full_region_scroll_dl_il() {
        let _ = run(b"\x1b[Hhello\nworld\x1b[99S\x1b[99T\x1b[99M\x1b[99L", 40, 1);
        let _ = run(b"\x1b[H\x1b[99M\x1b[99S\x1b[99T\x1b[99L", 40, 10);
    }

    #[test]
    fn wrapped_prompt_continuation_row_is_flagged_and_cleaned() {
        let input = "\x1b[H\x1b[38;2;35;109;81;1m> aaaaaaaaaaaaaaaa\x1b[m\x1b[2;1H  x\x1b[5X";
        let out = run(input.as_bytes(), 10, 5);
        assert!(out.contains("\x1b[2;1H\x1b[49m\x1b[K  x"));
    }

    #[test]
    fn alt_screen_saves_and_restores_primary_cursor_and_prompt_flags() {
        let input = concat!(
            "\x1b[H\x1b[38;2;35;109;81;1m> prompt on primary\x1b[m",
            "\x1b[?1049h\x1b[Hmodal content\x1b[?1049l",
            "\x1b[Hplain text overwriting primary prompt",
        );
        let out = run(input.as_bytes(), 60, 10);
        assert!(out.contains("\x1b[?1049l\x1b[H\x1b[49m\x1b[Kplain text"));
    }

    #[test]
    fn candidate_flushes_before_osc8_hyperlink_opener() {
        let input = "\x1b[H\x1b[38;2;35;109;81;1m>\x1b]8;;file:///a\x1b\\ link\x1b]8;;\x1b\\\x1b[m";
        let out = run(input.as_bytes(), 80, 10);
        let gt_pos = out.find('>').unwrap();
        let osc_pos = out.find("\x1b]8;;file:///a").unwrap();
        assert!(gt_pos < osc_pos);
    }

    #[test]
    fn absorbs_only_first_conpty_da1_and_forwards_subsequent_app_da1() {
        let th = everforest_light();
        let mut f = VtFilter::new(100, 30);
        f.strip_conpty_host_seqs = true;
        let mut out = Vec::new();
        let input = b"\x1b[1t\x1b[c\x1b[?1004h\x1b[?9001h\x1b]11;?\x07\x1b[c\x1b[?9001l";
        f.process(input, Some(&th), &mut out);
        f.finish(&mut out);
        let s = String::from_utf8(out).unwrap();
        assert!(f.saw_da1_query);
        assert_eq!(s, "\x1b[?1004h\x1b]11;?\x07\x1b[c");
    }

    #[test]
    fn no_el_when_prompt_line_hits_exact_right_edge() {
        let input = "\x1b[H\x1b[38;2;35;109;81;1m> 12345678\x1b[m\r\n";
        let out = run(input.as_bytes(), 10, 5);
        assert_eq!(out, "\x1b[H\x1b[38;2;35;109;81;1;48;2;232;230;211m> 12345678\x1b[m\r\n");
    }

    #[test]
    fn blank_prompt_line_incremental_el_keeps_full_width_card() {
        let input = concat!(
            "\x1b[H\x1b[38;2;35;109;81;1m  Worker scope: long line\x1b[m\r\n",
            "\x1b[1;3H\x1b[K\r\n",
        );
        let out = run(input.as_bytes(), 80, 20);
        assert!(out.contains("\x1b[1;3H\x1b[48;2;232;230;211m\x1b[K\x1b[49m\r\n"));
    }

    #[test]
    fn preserves_osc8_links_and_handles_byte_by_byte_chunk_splits() {
        let input = concat!(
            "\x1b[H\x1b[38;2;35;109;81;1m> check café 🚀\x1b[m\r\n",
            "Run \x1b[38;2;178;38;134;48;5;254mcode\x1b[38;2;87;101;108;49m ",
            "\x1b]8;;file:///C:/copy/slug\x1b\\Copy block\x1b]8;;\x1b\\\r\n",
        );
        let th = everforest_light();
        let whole = run(input.as_bytes(), 80, 20);
        let mut f = VtFilter::new(80, 20);
        let mut chunked = Vec::new();
        for b in input.as_bytes() {
            f.process(&[*b], Some(&th), &mut chunked);
        }
        f.finish(&mut chunked);
        assert_eq!(whole, String::from_utf8(chunked).unwrap());
    }

    #[test]
    fn preserves_explicit_search_or_reverse_bg_on_user_fg() {
        let input = "\x1b[H\x1b[38;2;35;109;81;1;48;2;245;222;163m> match\x1b[m\r\n";
        let out = run(input.as_bytes(), 80, 20);
        assert_eq!(out, input);
    }

    #[test]
    fn hides_border_prompt_separator_without_touching_markdown_or_titled_rules() {
        let sep60 = "─".repeat(60);
        let sep20 = "─".repeat(20);
        let input = format!(
            "\x1b[H\x1b[38;2;130;145;129m{sep60}\x1b[m\r\n\
             \x1b[38;2;35;109;81;1m> hi\x1b[m\r\n\
             \x1b[38;2;130;145;129m{sep20}\x1b[m file.rs ───\r\n\
             \x1b[38;2;130;145;129m─── file.rs ───\x1b[m\r\n\
             \x20\x20\x1b[38;5;249m──────\x1b[m\r\n\
             \x1b[38;2;108;148;26m────────────────────\x1b[m\r\n"
        );
        let out = run(input.as_bytes(), 110, 20);
        assert!(!out.contains(&sep60));
        assert!(out.contains("\x1b[38;2;35;109;81;1;48;2;232;230;211m> hi\x1b[K\x1b[m"));
        // Titled rule where `CSI m` splits 20 leading dashes from ` file.rs` MUST stay intact!
        assert!(out.contains(&format!("\x1b[38;2;130;145;129m{sep20}\x1b[m file.rs ───")));
        assert!(out.contains("\x1b[38;2;130;145;129m─── file.rs ───\x1b[m"));
        assert!(out.contains("  \x1b[38;5;249m──────\x1b[m"));
        assert!(out.contains("\x1b[38;2;108;148;26m────────────────────\x1b[m"));

        // Border SGR carried across a preceding newline (without repeating SGR at col 0) is also hidden!
        let carried = format!("\x1b[H\x1b[38;2;130;145;129mhello\r\n{sep20}\r\n");
        let carried_out = run(carried.as_bytes(), 80, 10);
        assert!(!carried_out.contains(&sep20), "carried border rule must hide: {:?}", carried_out);

        // Full-width hidden rule does not leave shadow cursor in pending_wrap (matches `CSI C`).
        let full = format!("\x1b[H\x1b[38;2;130;145;129m{}\x1b[m\x1b[K\r\n", "─".repeat(20));
        let th = everforest_light();
        let mut f = VtFilter::new(20, 5);
        let mut full_out = Vec::new();
        f.process(full.as_bytes(), Some(&th), &mut full_out);
        assert!(!f.screen.pending_wrap);
    }

    #[test]
    fn preserves_active_explicit_bg_when_clearing_stale_prompt_row() {
        let input = concat!(
            "\x1b[H\x1b[38;2;35;109;81;1m> old prompt\x1b[m\r\n",
            "\x1b[48;2;245;222;163m\x1b[Hhighlighted text\x1b[m",
        );
        let out = run(input.as_bytes(), 80, 10);
        assert!(out.contains("\x1b[H\x1b[49m\x1b[K\x1b[48;2;245;222;163mhighlighted text"));
    }

    // The tests below look at the finished screen instead of the bytes.

    const USER: &str = "\x1b[38;2;35;109;81;1m";
    const LINE: &str = "\x1b[38;2;130;145;129m";

    /// One synchronized frame.
    fn frame(body: &str) -> String {
        format!("\x1b[?2026h\x1b[H{body}\x1b[?2026l")
    }

    /// Feeds each step to one filter, and all of its output to a separate terminal model.
    fn show(steps: &[&str], cols: usize, rows: usize) -> (VtFilter, Screen) {
        let th = everforest_light();
        let mut f = VtFilter::new(cols, rows);
        let mut terminal = Screen::new(cols, rows);
        for step in steps {
            let mut out = Vec::new();
            f.process(step.as_bytes(), Some(&th), &mut out);
            terminal.feed(&out);
        }
        (f, terminal)
    }

    /// One character per row: `#` full bar, `.` no bar, `?` anything in between.
    fn bars(screen: &Screen, bar: Rgb) -> String {
        let bar = Color::Rgb(bar);
        (0..screen.rows())
            .map(|r| {
                let row = screen.row(r);
                match row.iter().filter(|c| c.pen.bg == bar).count() {
                    0 => '.',
                    n if n == row.len() => '#',
                    _ => '?',
                }
            })
            .collect()
    }

    fn text(screen: &Screen, r: usize) -> String {
        let line: String = screen
            .row(r)
            .iter()
            .filter(|c| c.width > 0)
            .map(|c| c.ch)
            .collect();
        line.trim_end().to_string()
    }

    fn light_bars(steps: &[&str], cols: usize, rows: usize) -> String {
        bars(&show(steps, cols, rows).1, everforest_light().prompt_bg)
    }

    #[test]
    fn rows_redrawn_without_their_leading_blanks_get_the_bar() {
        // agy skips the blanks: row 2 starts at column 3 and row 3 at column 8.
        let body = format!(
            "{USER}> one\x1b[m\x1b[2;3H{USER}two\x1b[m\x1b[3;8H{USER}three\x1b[m\x1b[5;1HReply"
        );
        assert_eq!(light_bars(&[&frame(&body)], 30, 6), "###...");
        // The same without frame marks, once agy stops sending.
        let (mut f, mut terminal) = show(&[&format!("\x1b[H{body}")], 30, 6);
        let bar = everforest_light().prompt_bg;
        assert_eq!(bars(&terminal, bar), "#.....");
        let mut out = Vec::new();
        f.settle(Some(&everforest_light()), &mut out);
        terminal.feed(&out);
        assert_eq!(bars(&terminal, bar), "###...");
        // Nothing is left to do the second time.
        out.clear();
        f.settle(Some(&everforest_light()), &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn a_repaired_row_needs_no_second_repair() {
        let repairs = |out: &[u8]| out.windows(5).any(|w| w == b"\x1b[?7l");
        let (mut f, mut out) = (VtFilter::new(30, 4), Vec::new());
        let first = frame(&format!("{USER}> one\x1b[m\x1b[2;3H{USER}two\x1b[m"));
        f.process(first.as_bytes(), Some(&everforest_light()), &mut out);
        assert!(repairs(&out));
        out.clear();
        let second = frame(&format!("\x1b[2;3H{USER}new\x1b[m"));
        f.process(second.as_bytes(), Some(&everforest_light()), &mut out);
        assert!(!repairs(&out), "{:?}", String::from_utf8_lossy(&out));
    }

    #[test]
    fn settle_waits_for_an_open_frame_and_for_the_first_cursor_move() {
        let body = format!("\x1b[1;3H{USER}two\x1b[m");
        for unfinished in [
            format!("\x1b[?2026h{body}"),
            format!("{body}\x1b[2"),
        ]
        .iter()
        .map(String::as_bytes)
        .chain([[body.as_bytes(), &[0xE4, 0xB8]].concat().as_slice()])
        {
            let mut f = VtFilter::new(20, 3);
            let mut out = Vec::new();
            f.process(unfinished, Some(&everforest_light()), &mut out);
            out.clear();
            f.settle(Some(&everforest_light()), &mut out);
            assert!(out.is_empty(), "{unfinished:?}");
        }
    }

    #[test]
    fn nothing_is_repaired_while_the_cursor_position_is_unknown() {
        let th = everforest_light();
        // A frame without a cursor move: where these rows are on the screen is a guess.
        let blind = format!("\x1b[?2026h\r\n  {USER}two\x1b[m\x1b[?2026l");
        let send = |f: &mut VtFilter, input: &str| {
            let mut out = Vec::new();
            f.process(input.as_bytes(), Some(&th), &mut out);
            f.settle(Some(&th), &mut out);
            String::from_utf8(out).unwrap()
        };
        let mut f = VtFilter::new(20, 4);
        assert!(!send(&mut f, &blind).contains("\x1b[?7l"));
        assert!(send(&mut f, "\x1b[H").contains("\x1b[?7l"));
        f.resize(30, 5);
        assert!(!send(&mut f, &blind).contains("\x1b[?7l"));
        assert!(send(&mut f, "\x1b[H").contains("\x1b[?7l"));
    }

    #[test]
    fn leaving_the_alternate_screen_repairs_no_shell_text() {
        let th = everforest_light();
        let quit = |before: &str| {
            let mut f = VtFilter::new(30, 6);
            let input = format!("{before}\x1b[?1049h\x1b[H{USER}> hi\x1b[m\x1b[?1049l\r\n  {USER}bye\x1b[m");
            let mut out = Vec::new();
            f.process(input.as_bytes(), Some(&th), &mut out);
            f.settle(Some(&th), &mut out);
            String::from_utf8(out).unwrap().contains("\x1b[?7l")
        };
        // The shell left the cursor somewhere on the main screen: agy never said where.
        assert!(!quit(""));
        assert!(quit("\x1b[H"));
    }

    #[test]
    fn a_repair_restores_the_link_and_the_pending_wrap() {
        // The cursor waits at the right edge inside a link while row 1 gets its bar.
        let body = format!("{USER}> one\x1b[m\x1b[2;3H{USER}two\x1b[m\x1b[4;1H\x1b]8;;https://a.b\x1b\\0123456789");
        let (f, mut s) = show(&[&frame(&body)], 10, 5);
        assert_eq!(bars(&s, everforest_light().prompt_bg), "##...");
        assert_eq!(s.cursor, f.raw.cursor);
        assert!(s.cursor.pending_wrap);
        assert!(s.link.is_some());
        s.feed(b"x");
        assert_eq!((text(&s, 3).as_str(), text(&s, 4).as_str()), ("0123456789", "x"));
        assert_eq!(s.row(4)[0].link, s.row(3)[0].link);
    }

    #[test]
    fn a_partial_redraw_keeps_the_text_agy_did_not_resend() {
        let first = frame(&format!("{USER}> file-03.test.mjs\x1b[m"));
        let second = frame(&format!("\x1b[1;8H{USER}04\x1b[m"));
        let (_, s) = show(&[&first, &second], 40, 2);
        assert_eq!(text(&s, 0), "> file-04.test.mjs");
        assert_eq!(bars(&s, everforest_light().prompt_bg), "#.");
    }

    #[test]
    fn row_edits_keep_the_bar_full() {
        let first = frame(&format!("{USER}> abcdefgh\x1b[m\r\n{USER}  second\x1b[m"));
        for edit in ["\x1b[2P", "\x1b[2@", "\x1b[2X", "\x1b[1K", "\x1b[K", "\x1b[7m \x1b[m\x1b[1D\x1b[1X"] {
            let (f, s) = show(&[&first, &frame(&format!("\x1b[2;5H{edit}"))], 24, 3);
            assert_eq!(bars(&s, everforest_light().prompt_bg), "##.", "{edit:?}");
            assert_eq!(text(&s, 1), text(&f.raw, 1), "{edit:?}");
        }
    }

    #[test]
    fn only_blank_rows_inside_a_message_are_filled() {
        let body = format!(
            "\x1b[2;1H{USER}> one\x1b[m\x1b[4;3H{USER}two\x1b[m\x1b[7;1HReply\x1b[9;3H{USER}not a message\x1b[m"
        );
        assert_eq!(light_bars(&[&frame(&body)], 30, 10), ".###......");
        // Cut by the top of the screen or by the line under the sticky header.
        let cut = format!("\x1b[2;3H{USER}rest\x1b[m\x1b[4;1HReply");
        assert_eq!(light_bars(&[&frame(&cut)], 30, 5), "##...");
        let sticky = format!(
            "{USER}> one\x1b[m\r\n{LINE}{}\x1b[m\r\n\x1b[3;3H{USER}rest\x1b[m",
            "─".repeat(30)
        );
        assert_eq!(light_bars(&[&frame(&sticky)], 30, 4), "#.#.");
    }

    #[test]
    fn other_rows_in_the_message_color_stay_plain() {
        for other in [
            format!("  {USER}⎿  \x1b[mExited /model command"),
            format!("{USER}  ⎿  \x1b[mExited /model command"),
            format!("● {USER}Read\x1b[m(foo.rs)"),
            format!("  ● {USER}Read\x1b[m(foo.rs)"),
            format!("{USER}824 in | 43 out\x1b[m"),
            format!("  text with {USER}bold\x1b[m"),
            format!("{USER}>quoted\x1b[m"),
            "> \x1b[1mplain\x1b[m".to_string(),
            "\x1b[38;2;35;109;81m> not bold\x1b[m".to_string(),
        ] {
            let body = format!("{USER}> hi\x1b[m\r\n{other}");
            let (f, s) = show(&[&frame(&body)], 40, 3);
            assert_eq!(bars(&s, everforest_light().prompt_bg), "#..", "{other:?}");
            assert_eq!(text(&s, 1), text(&f.raw, 1));
        }
    }

    #[test]
    fn pasted_result_rows_stay_part_of_the_message() {
        let body = format!(
            "{USER}> see this log\x1b[m\r\n{USER}  ● Read(file)\x1b[m\r\n{USER}    ⎿  Read 20 lines\x1b[m\r\n\
             {USER}  ⎿ corner\x1b[m\r\n{USER}  ⎿\x1b[m\r\n{USER}  please fix\x1b[m\r\nReply"
        );
        assert_eq!(light_bars(&[&frame(&body)], 30, 8), "######..");
        // The same rows with the start of the message scrolled away.
        let cut = body.split_once("\r\n").unwrap().1;
        assert_eq!(light_bars(&[&frame(cut)], 30, 8), "#####...");
        // A real result row with its first row scrolled away.
        let result = format!("{USER}  ⎿  \x1b[mhi\r\n\r\nReply");
        assert_eq!(light_bars(&[&frame(&result)], 30, 4), "....");
    }

    #[test]
    fn the_start_banner_is_not_a_message() {
        let banner = format!("\x1b[2;1H{USER}  Antigravity CLI 1.6.1\x1b[m\r\n  D:/work");
        assert_eq!(light_bars(&[&frame(&banner)], 30, 5), ".....");
        let below_line = format!("{LINE}{}\x1b[m{banner}", "─".repeat(30));
        assert_eq!(light_bars(&[&frame(&below_line)], 30, 5), ".....");
        // The same words inside a message are part of it.
        let quoted = format!("{USER}> about\x1b[m\r\n{USER}  Antigravity CLI 1.6.1\x1b[m");
        assert_eq!(light_bars(&[&frame(&quoted)], 30, 3), "##.");
        // So are rows that only start with them, also with the first row scrolled away.
        for row in ["Antigravity CLI is what I use", "Antigravity CLI 1.6.1 fails"] {
            let cut = format!("{USER}  {row}\x1b[m\r\n{USER}  end\x1b[m");
            assert_eq!(light_bars(&[&frame(&cut)], 40, 3), "##.", "{row}");
        }
        // Exactly these words on the top row could be either; the rows below are still a message.
        let cut = format!("{USER}  Antigravity CLI 1.6.1\x1b[m\r\n{USER}  b\x1b[m\r\n\r\n{USER}  c\x1b[m\r\nReply");
        assert_eq!(light_bars(&[&frame(&cut)], 40, 5), ".###.");
    }

    #[test]
    fn a_line_neither_starts_nor_ends_a_message() {
        let line = format!("{LINE}{}\x1b[m", "─".repeat(30));
        let row = format!("{USER}  row\x1b[m");
        // agy's sticky header with the rest of its message below the line.
        let sticky = format!("{USER}> hi\x1b[m\r\n{line}\r\n{row}\r\nReply");
        assert_eq!(light_bars(&[&frame(&sticky)], 30, 5), "#.#..");
        // Text in the same style below a line that follows an answer, such as a menu.
        let menu = format!("{USER}> hi\x1b[m\r\nReply\r\n{line}\r\n{row}");
        assert_eq!(light_bars(&[&frame(&menu)], 30, 5), "#....");
    }

    #[test]
    fn a_highlighted_result_row_is_not_part_of_the_message() {
        for hit in ["\x1b[7mExited\x1b[m", "\x1b[7mExi\x1b[mted", "\x1b[48;2;245;222;163mExited\x1b[m"] {
            let body = format!("{USER}> /model\x1b[m\r\n  {USER}⎿  \x1b[m{hit}\r\nReply");
            assert_eq!(light_bars(&[&frame(&body)], 30, 4), "#...", "{hit:?}");
        }
        // In pasted text the highlighted words still have the message color.
        let body = format!("{USER}> a\x1b[m\r\n{USER}  ⎿  \x1b[7mlog\x1b[m\r\n{USER}  b\x1b[m");
        let (_, s) = show(&[&frame(&body)], 30, 4);
        let bar = Color::Rgb(everforest_light().prompt_bg);
        let painted = |r: usize| s.row(r).iter().filter(|c| c.pen.bg == bar).count();
        assert_eq!([painted(0), painted(1), painted(2), painted(3)], [30, 27, 30, 0]);
    }

    /// What agy sends while the mouse selects text: the same cells again, not bold, in the
    /// selection colors.
    const SELECT: &str = "\x1b[38;2;253;246;227;48;2;178;38;134m";

    #[test]
    fn a_mouse_selection_leaves_the_rest_of_the_message_painted() {
        let bar = Color::Rgb(everforest_light().prompt_bg);
        let painted = |s: &Screen| -> Vec<usize> {
            (0..s.rows()).map(|r| s.row(r).iter().filter(|c| c.pen.bg == bar).count()).collect()
        };
        let sent = frame(&format!(
            "{USER}> one\x1b[m\r\n{USER}  two\x1b[m\r\n\r\n{USER}  ⎿  log\x1b[m\r\n\r\n  Reply"
        ));
        for (select, want) in [
            // The whole first row, up to the right edge.
            ("\x1b[H{S}> one\x1b[25X\x1b[m", [0, 30, 30, 30, 0, 0]),
            // Only the words of a row, in the middle and at the end of the message.
            ("\x1b[2H{S}  two\x1b[m", [30, 25, 30, 30, 0, 0]),
            ("\x1b[4H{S}  ⎿  log\x1b[m", [30, 30, 30, 22, 0, 0]),
            // Everything, in two steps.
            ("\x1b[H{S}> one\x1b[m\x1b[2H{S}  two\x1b[m", [25, 25, 30, 30, 0, 0]),
            // A reply is not sent text.
            ("\x1b[6H{S}  Reply\x1b[m", [30, 30, 30, 30, 0, 0]),
            // Other text, already selected, takes the place of a message row.
            ("\x1b[4H{S}  Reply \x1b[m", [30, 30, 0, 0, 0, 0]),
        ] {
            let select = format!("\x1b[?2026h{}\x1b[?2026l", select.replace("{S}", SELECT));
            let (_, s) = show(&[&sent, &select], 30, 6);
            assert_eq!(painted(&s), want, "{select:?}");
        }
    }

    #[test]
    fn a_selected_first_row_that_moves_still_starts_its_message() {
        let bar = Color::Rgb(everforest_light().prompt_bg);
        let dashes = "─".repeat(30);
        let line = format!("{LINE}{dashes}\x1b[m");
        let head = format!("{SELECT}> one\x1b[m");
        let rest = format!("{USER}  two\x1b[m\r\n\r\n{USER}  three\x1b[m");
        for (body, want) in [
            // Below an answer, with the line above the message.
            (format!("  Reply\r\n{line}\r\n{head}\r\n{rest}"), [0, 0, 25, 30, 30, 30, 0]),
            // Blank rows and a selected line above it are not part of the message.
            (format!("\r\n{SELECT}{dashes}\x1b[m\r\n{head}\r\n{rest}"), [0, 0, 25, 30, 30, 30, 0]),
            // The input box: a line ends it, so the menu below is not a message.
            (format!("  Reply\r\n{line}\r\n{head}\r\n{line}\r\n{rest}"), [0; 7]),
            // agy's sticky header, with the rest of its message below the line.
            (format!("{head}\r\n{line}\r\n{rest}"), [0, 0, 30, 30, 30, 0, 0]),
            // The start banner's words are message text here.
            (format!("  Reply\r\n{head}\r\n{USER}  Antigravity CLI 1.2.3\x1b[m"), [0, 25, 30, 0, 0, 0, 0]),
            // An answer below it ends the message.
            (format!("  Reply\r\n{head}\r\n  Reply\r\n{rest}"), [0; 7]),
        ] {
            let (_, s) = show(&[&frame(&body)], 30, 7);
            let painted: Vec<usize> =
                (0..7).map(|r| s.row(r).iter().filter(|c| c.pen.bg == bar).count()).collect();
            assert_eq!(painted, want, "{body:?}");
        }
    }

    #[test]
    fn a_selected_line_stays_visible() {
        let dashes = "─".repeat(30);
        let sent = frame(&format!("{LINE}{dashes}\x1b[m\r\n{USER}> hi\x1b[m"));
        for style in [SELECT.to_string(), format!("{LINE}\x1b[7m")] {
            let select = format!("\x1b[?2026h\x1b[H{style}{dashes}\x1b[m\x1b[?2026l");
            let (_, s) = show(&[&sent, &select], 30, 3);
            assert_eq!(text(&s, 0), dashes, "{style:?}");
        }
    }

    #[test]
    fn a_selection_does_not_turn_other_rows_into_message_rows() {
        let sent = format!("{USER}> one\x1b[m\r\n");
        for (row, select) in [
            (format!("{USER}63 in | 1 out\x1b[m"), format!("{SELECT}63\x1b[m")),
            (format!("● {USER}Read\x1b[m(x)"), format!("{SELECT}● \x1b[m")),
            (format!("  {USER}⎿  \x1b[mdone"), format!("{SELECT}  ⎿  done\x1b[m")),
        ] {
            let select = format!("\x1b[?2026h\x1b[3H{select}\x1b[?2026l");
            let steps = [frame(&format!("{sent}\r\n{row}")), select];
            assert_eq!(light_bars(&[&steps[0], &steps[1]], 30, 4), "#...", "{row:?}");
        }
    }

    #[test]
    fn highlighted_text_keeps_its_own_background() {
        let hit = "\x1b[30;48;2;245;222;163m";
        for (row, free) in [
            (format!("  {hit}match\x1b[m {USER}rest\x1b[m"), 35),
            (format!("  {USER}rest {hit}match\x1b[m"), 35),
            (format!("{hit}  match\x1b[m {USER}rest\x1b[m"), 33),
        ] {
            let body = format!("{USER}> hi\x1b[m\r\n{row}\r\n  {USER}end\x1b[m");
            let (_, s) = show(&[&frame(&body)], 40, 4);
            let bar = Color::Rgb(everforest_light().prompt_bg);
            assert_eq!(s.row(1).iter().filter(|c| c.pen.bg == bar).count(), free, "{row:?}");
            assert_eq!(&bars(&s, everforest_light().prompt_bg)[2..], "#.");
        }
    }

    #[test]
    fn hides_only_long_plain_lines() {
        for (style, n, hidden) in [(LINE, 20, true), (LINE, 19, false), ("\x1b[38;2;130;145;129;1m", 20, false)] {
            let dashes = "─".repeat(n);
            let body = format!("{style}{dashes}\x1b[m\r\n{USER}> hi\x1b[m");
            let (_, s) = show(&[&frame(&body)], 30, 3);
            assert_eq!(text(&s, 0).is_empty(), hidden, "{style:?} {n}");
        }
    }

    #[test]
    fn hides_a_separator_that_was_drawn_in_pieces() {
        let dashes = |n: usize| "─".repeat(n);
        let pieces = format!(
            "\x1b[1;16H{LINE}{}\x1b[m\x1b[1;1H{LINE}{}\x1b[m\r\n{USER}> hi\x1b[m",
            dashes(15),
            dashes(15)
        );
        let (_, s) = show(&[&frame(&pieces)], 30, 3);
        assert_eq!((text(&s, 0), text(&s, 1)), (String::new(), "> hi".to_string()));
        let mut f = VtFilter::new(30, 3);
        f.hide_prompt_separator = false;
        let mut out = Vec::new();
        f.process(frame(&pieces).as_bytes(), Some(&everforest_light()), &mut out);
        assert_eq!(text(&f.display, 0), dashes(30));
    }

    #[test]
    fn rows_from_the_previous_theme_keep_their_own_colors() {
        let light = everforest_light();
        let dark = ThemeSpec {
            user_fg: Rgb::new(130, 200, 160),
            prompt_bg: Rgb::new(40, 50, 45),
            bg: Rgb::new(20, 24, 22),
            border: None,
            light: false,
        };
        let mut f = VtFilter::new(30, 5);
        let mut out = Vec::new();
        f.process(
            frame(&format!("{USER}> old\x1b[m\x1b[2;3H{USER}more\x1b[m")).as_bytes(),
            Some(&light),
            &mut out,
        );
        let new = "\x1b[4;1H\x1b[38;2;130;200;160;1m> new\x1b[m\x1b[5;3H\x1b[38;2;130;200;160;1mmore\x1b[m";
        f.process(frame(new).as_bytes(), Some(&dark), &mut out);
        assert_eq!(bars(&f.display, light.prompt_bg), "##...");
        assert_eq!(bars(&f.display, dark.prompt_bg), "...##");
    }

    /// Random edits must never leave a wrong row behind, and never move agy's cursor or colors.
    #[test]
    fn random_edits_always_end_with_the_right_screen() {
        let mut seed = 0x2545_F491_4F6C_DD1D_u64;
        let mut pick = |n: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed >> 33) as usize % n
        };
        let th = everforest_light();
        let pieces = [
            USER, USER, LINE, "\x1b[m", "\x1b[m", "\x1b[7m", "\x1b[22m", "\x1b[48;5;63m",
            "\x1b[38;2;1;2;3;48;5;254m", "\x1b[49m", "> ", "  ", "> word", "  word", "word", "中", "é",
            "⚠\u{FE0F}", "👩\u{200D}👧", "⎿", "\r", "\n", "\r\n", "\t", "\x08", "\x1bM", "\x1b7", "\x1b8",
            "\x1b[K", "\x1b[1K", "\x1b[2K", "\x1b[J", "\x1b[1J", "\x1b[2J", "\x1b[3X", "\x1b[2P", "\x1b[2@",
            "\x1b[S", "\x1b[T", "\x1b[L", "\x1b[M", "\x1b[3b", "\x1b[2;5r", "\x1b[r", "\x1b[2A", "\x1b[B",
            "\x1b[4C", "\x1b[2D", "\x1b]8;;file:///a\x1b\\", "\x1b]8;;\x1b\\", "\x1b[?7l", "\x1b[?7h",
            "\x1b[?1049h", "\x1b[?1049l", "\x1b[4:3m",
            "────────────────────────", "────────────────────────",
        ];
        for round in 0..3000 {
            let (cols, rows) = (22 + pick(12), 1 + pick(8));
            let mut f = VtFilter::new(cols, rows);
            let mut input = String::new();
            for _ in 0..6 {
                let mut step = String::from("\x1b[?2026h\x1b[H");
                for _ in 0..pick(30) {
                    match pick(4) {
                        0 => step += &format!("\x1b[{};{}H", 1 + pick(rows), 1 + pick(cols)),
                        _ => step += pieces[pick(pieces.len())],
                    }
                }
                step += "\x1b[?2026l";
                input += &step;
                let mut out = Vec::new();
                f.process(step.as_bytes(), Some(&th), &mut out);

                let looks = plan_rows(&f.raw, &th, true);
                let mut pen = f.raw.pen;
                if let PromptState::Active { prompt_bg } = f.prompt_state {
                    pen.bg = Color::Rgb(prompt_bg);
                }
                assert!(
                    !repair(&f.raw, &f.display, &looks, &pen, &mut out),
                    "round {round}: still wrong after {input:?}"
                );
                assert_eq!(f.raw.link, f.display.link, "round {round}: {input:?}");
                assert_eq!(f.raw.autowrap, f.display.autowrap, "round {round}: {input:?}");
                assert_eq!(
                    (f.raw.cursor.row, f.raw.cursor.col),
                    (f.display.cursor.row, f.display.cursor.col),
                    "round {round}: {input:?}"
                );
            }
        }
    }
}
