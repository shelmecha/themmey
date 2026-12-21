use crate::theme::{Rgb, ThemeSpec};

#[derive(Clone, Debug)]
struct ScreenState {
    cur_row: usize,
    cur_col: usize,
    pending_wrap: bool,
    scroll_top: usize,
    scroll_bottom: usize,
    saved_cursor: (usize, usize),
    row_is_prompt: Vec<bool>,
    /// Exclusive end column of the last painted prompt text on each row (used to preserve
    /// mid-line partial ECH edits while still upgrading tail-covering ECH to EL 0).
    row_prompt_end_col: Vec<usize>,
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
            row_prompt_end_col: vec![0; rows],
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
        self.row_prompt_end_col.clear();
        self.row_prompt_end_col.resize(rows, 0);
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
        self.row_prompt_end_col.resize(rows, 0);
        self.row_is_hidden_sep.resize(rows, false);
    }

    fn clear_row(&mut self, row: usize) {
        if row < self.row_is_prompt.len() {
            self.row_is_prompt[row] = false;
            self.row_prompt_end_col[row] = 0;
            self.row_is_hidden_sep[row] = false;
        }
    }

    fn clear_all_rows(&mut self) {
        self.row_is_prompt.fill(false);
        self.row_prompt_end_col.fill(0);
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
pub struct VtFilter {
    cols: usize,
    rows: usize,
    screen: ScreenState,
    saved_primary_screen: Option<ScreenState>,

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
        self.just_filled_eol = None;
    }

    pub fn process(&mut self, input: &[u8], theme: Option<&ThemeSpec>, out: &mut Vec<u8>) {
        for &b in input {
            self.feed_byte(b, theme, out);
        }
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
                        let w = char_display_width(ch);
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

    fn record_prompt_col_extent(&mut self) {
        let r = self.screen.cur_row;
        if r < self.screen.row_prompt_end_col.len() {
            let end = if self.screen.pending_wrap {
                self.cols
            } else {
                self.screen.cur_col
            };
            if end > self.screen.row_prompt_end_col[r] {
                self.screen.row_prompt_end_col[r] = end;
            }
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
                            self.advance_col(char_display_width(c));
                        }
                        self.record_prompt_col_extent();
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
            self.record_prompt_col_extent();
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
            self.record_prompt_col_extent();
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
                    self.advance_col(char_display_width(c));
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
        if !self.screen.pending_wrap && self.screen.cur_col < self.cols {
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
            self.screen.row_prompt_end_col[r] = self.screen.row_prompt_end_col[r + n];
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
            self.screen.row_prompt_end_col[r] = self.screen.row_prompt_end_col[r - n];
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
                let mut kept: Vec<&[u8]> = Vec::new();
                let mut stripped_any = false;
                for tok in priv_body.split(|&c| c == b';') {
                    if tok == b"1049" || tok == b"1047" || tok == b"47" {
                        if final_byte == b'h' {
                            if self.saved_primary_screen.is_none() {
                                self.saved_primary_screen = Some(self.screen.clone());
                            }
                            self.screen.reset_all(self.rows);
                        } else if let Some(mut primary) = self.saved_primary_screen.take() {
                            primary.resize(self.cols, self.rows);
                            self.screen = primary;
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
                            self.screen.row_prompt_end_col[r] = self.screen.cur_col;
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
                    && self.screen.cur_col.saturating_add(count)
                        >= self.screen.row_prompt_end_col[r]
                {
                    out.extend_from_slice(b"\x1b[K");
                    if self.screen.cur_col == 0 {
                        self.screen.clear_row(r);
                    } else {
                        self.screen.row_prompt_end_col[r] = self.screen.cur_col;
                    }
                } else {
                    out.extend_from_slice(seq);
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

fn char_display_width(c: char) -> usize {
    let cp = c as u32;
    if cp == 0 || cp < 0x20 || (0x7F..0xA0).contains(&cp) {
        return 0;
    }
    if cp < 0x0300 {
        return 1;
    }
    if (0x0300..=0x036F).contains(&cp)
        || (0x1AB0..=0x1AFF).contains(&cp)
        || (0x1DC0..=0x1DFF).contains(&cp)
        || (0x200B..=0x200F).contains(&cp)
        || (0x20D0..=0x20FF).contains(&cp)
        || (0xFE00..=0xFE0F).contains(&cp)
        || (0xFE20..=0xFE2F).contains(&cp)
        || cp == 0xFEFF
    {
        return 0;
    }
    if (0x1100..=0x115F).contains(&cp)
        || (0x2329..=0x232A).contains(&cp)
        || (0x2600..=0x27BF).contains(&cp)
        || (0x2E80..=0xA4CF).contains(&cp)
        || (0xAC00..=0xD7A3).contains(&cp)
        || (0xF900..=0xFAFF).contains(&cp)
        || (0xFE10..=0xFE19).contains(&cp)
        || (0xFE30..=0xFE6F).contains(&cp)
        || (0xFF00..=0xFF60).contains(&cp)
        || (0xFFE0..=0xFFE6).contains(&cp)
        || (0x1F300..=0x1FAFF).contains(&cp)
        || (0x20000..=0x3FFFD).contains(&cp)
    {
        return 2;
    }
    1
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
        assert!(out.contains("\x1b[1;4H\x1b[38;2;35;109;81;1;48;2;232;230;211mUMMARY:\x1b[K\x1b[m\r\n"));
        assert!(!out.contains("\x1b[m\x1b[K"));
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
}
