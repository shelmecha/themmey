//! A small terminal screen model.
//!
//! The filter keeps two of these: one fed with agy's own bytes (what agy believes is on screen)
//! and one fed with the filter's output (what the terminal really shows). Comparing them at the
//! end of a frame is how rows that agy only partly redraws still get the right bar and text.

use crate::theme::{Rgb, ThemeSpec};
use crate::width::char_width;
use std::sync::Arc;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Color {
    #[default]
    Default,
    Idx(u8),
    Rgb(Rgb),
}

pub const BOLD: u16 = 1 << 0;
pub const DIM: u16 = 1 << 1;
pub const ITALIC: u16 = 1 << 2;
pub const BLINK: u16 = 1 << 3;
pub const REVERSE: u16 = 1 << 4;
pub const HIDDEN: u16 = 1 << 5;
pub const STRIKE: u16 = 1 << 6;
pub const OVERLINE: u16 = 1 << 7;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Pen {
    pub fg: Color,
    pub bg: Color,
    pub ul: Color,
    pub flags: u16,
    /// 0 none, 1 single, 2 double, 3 curly, 4 dotted, 5 dashed.
    pub ul_style: u8,
}

impl Pen {
    /// True when the background is not the plain terminal background.
    pub fn highlighted(&self) -> bool {
        self.bg != Color::Default || self.flags & REVERSE != 0
    }

    /// The parts of the pen that can be seen on an empty cell.
    fn on_blank(&self) -> (Color, Option<Color>, u16, u8) {
        let lines = self.flags & (REVERSE | STRIKE | OVERLINE);
        let inked = lines != 0 || self.ul_style != 0;
        (self.bg, inked.then_some(self.fg), lines, self.ul_style)
    }

    /// Writes one SGR that sets exactly this pen, whatever was set before.
    pub fn write_sgr(&self, out: &mut Vec<u8>) {
        let mut s = String::from("\x1b[0");
        for (flag, code) in [
            (BOLD, ";1"),
            (DIM, ";2"),
            (ITALIC, ";3"),
            (BLINK, ";5"),
            (REVERSE, ";7"),
            (HIDDEN, ";8"),
            (STRIKE, ";9"),
            (OVERLINE, ";53"),
        ] {
            if self.flags & flag != 0 {
                s.push_str(code);
            }
        }
        match self.ul_style {
            0 => {}
            1 => s.push_str(";4"),
            n => s.push_str(&format!(";4:{n}")),
        }
        for (color, lead) in [(self.fg, 38), (self.bg, 48), (self.ul, 58)] {
            match color {
                Color::Default => {}
                Color::Idx(n) => s.push_str(&format!(";{lead};5;{n}")),
                Color::Rgb(c) => s.push_str(&format!(";{lead};2;{};{};{}", c.r, c.g, c.b)),
            }
        }
        s.push('m');
        out.extend_from_slice(s.as_bytes());
    }
}

/// What a cell was when it was printed, judged by the theme in use at that moment. Kept on the
/// cell so a later theme change does not make agy's older rows unrecognizable.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Tag {
    #[default]
    None,
    /// Bold text in the sent-message color, with the bar color that belongs to it.
    Prompt(Rgb),
    /// Plain text in the border color.
    Border,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cell {
    pub ch: char,
    /// Combining marks and joined characters that share this cell.
    pub extra: Option<Box<str>>,
    /// 1 or 2 for a character, 0 for the right half of a wide one.
    pub width: u8,
    pub pen: Pen,
    pub link: Option<Arc<str>>,
    pub tag: Tag,
}

impl Cell {
    pub fn blank(bg: Color) -> Self {
        Cell {
            ch: ' ',
            extra: None,
            width: 1,
            pen: Pen { bg, ..Pen::default() },
            link: None,
            tag: Tag::None,
        }
    }

    pub fn is_blank(&self) -> bool {
        self.ch == ' ' && self.extra.is_none() && self.width == 1
    }

    /// True when both cells look the same on screen.
    pub fn looks_like(&self, other: &Cell) -> bool {
        if self.is_blank() && other.is_blank() {
            return self.pen.on_blank() == other.pen.on_blank();
        }
        self.ch == other.ch
            && self.width == other.width
            && self.extra == other.extra
            && self.pen == other.pen
            && self.link == other.link
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Cursor {
    pub row: usize,
    pub col: usize,
    /// The last column was just filled: the next character wraps first.
    pub pending_wrap: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct TagTheme {
    user_fg: Rgb,
    bar: Rgb,
    border: Option<Rgb>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum State {
    Ground,
    Esc,
    EscIntermediate,
    Csi,
    /// Inside OSC, DCS, APC, PM or SOS text. `true` for OSC, which BEL can also end.
    Text(bool),
    TextEsc(bool),
}

#[derive(Clone, Debug)]
pub struct Screen {
    cols: usize,
    rows: usize,
    cells: Vec<Vec<Cell>>,
    pub cursor: Cursor,
    pub pen: Pen,
    pub link: Option<Arc<str>>,
    pub autowrap: bool,
    saved: (Cursor, Pen),
    top: usize,
    bottom: usize,
    /// The main screen and its saved cursor, while the alternate screen is showing.
    main: Option<(Vec<Vec<Cell>>, (Cursor, Pen))>,
    /// Mode 2027: joined emoji take one cell pair instead of being counted one by one.
    clusters: bool,
    pub last_char: Option<char>,

    /// Ignore the gray pill Glamour puts behind inline code.
    pub strip_inline_code_bg: bool,
    tag_theme: Option<TagTheme>,
    pen_tag: Tag,

    state: State,
    seq: Vec<u8>,
    utf8: Vec<u8>,
    utf8_len: usize,
}

const MAX_SEQ: usize = 8192;

impl Screen {
    pub fn new(cols: usize, rows: usize) -> Self {
        let (cols, rows) = (cols.max(1), rows.max(1));
        Screen {
            cols,
            rows,
            cells: blank_rows(cols, rows),
            cursor: Cursor::default(),
            pen: Pen::default(),
            link: None,
            autowrap: true,
            saved: Default::default(),
            top: 0,
            bottom: rows - 1,
            main: None,
            clusters: false,
            last_char: None,
            strip_inline_code_bg: false,
            tag_theme: None,
            pen_tag: Tag::None,
            state: State::Ground,
            seq: Vec::new(),
            utf8: Vec::new(),
            utf8_len: 0,
        }
    }

    pub fn rows(&self) -> usize {
        self.rows
    }

    pub fn row(&self, r: usize) -> &[Cell] {
        &self.cells[r]
    }

    pub fn resize(&mut self, cols: usize, rows: usize) {
        let (cols, rows) = (cols.max(1), rows.max(1));
        fit(&mut self.cells, cols, rows);
        if let Some((cells, saved)) = self.main.as_mut() {
            fit(cells, cols, rows);
            clamp(&mut saved.0, cols, rows);
        }
        self.cols = cols;
        self.rows = rows;
        self.top = 0;
        self.bottom = rows - 1;
        clamp(&mut self.cursor, cols, rows);
        clamp(&mut self.saved.0, cols, rows);
    }

    /// Sets the colors used to tag cells printed from now on.
    pub fn set_theme(&mut self, theme: Option<&ThemeSpec>) {
        let next = theme.map(|t| TagTheme {
            user_fg: t.user_fg,
            bar: t.prompt_bg,
            border: t.border,
        });
        if next != self.tag_theme {
            self.tag_theme = next;
            self.retag_pen();
        }
    }

    fn retag_pen(&mut self) {
        self.pen_tag = match (self.tag_theme, self.pen.fg) {
            (Some(t), Color::Rgb(fg)) if fg == t.user_fg && self.pen.flags & BOLD != 0 => {
                Tag::Prompt(t.bar)
            }
            (Some(t), Color::Rgb(fg))
                if Some(fg) == t.border && self.pen.flags == 0 && self.pen.bg == Color::Default =>
            {
                Tag::Border
            }
            _ => Tag::None,
        };
    }

    pub fn feed(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.feed_byte(b);
        }
    }

    pub fn feed_byte(&mut self, b: u8) {
        match self.state {
            State::Ground => self.ground(b),
            State::Esc => match b {
                0x1B => self.seq.clear(),
                0x18 | 0x1A => self.state = State::Ground,
                b'[' => self.enter(State::Csi),
                b']' => self.enter(State::Text(true)),
                b'P' | b'_' | b'^' | b'X' => self.enter(State::Text(false)),
                0x20..=0x2F => self.enter(State::EscIntermediate),
                _ => {
                    self.state = State::Ground;
                    self.esc(b);
                }
            },
            State::EscIntermediate => match b {
                0x1B => self.enter(State::Esc),
                0x20..=0x2F => {}
                _ => self.state = State::Ground,
            },
            State::Csi => match b {
                0x1B => self.enter(State::Esc),
                0x18 | 0x1A => self.state = State::Ground,
                0x40..=0x7E => {
                    self.state = State::Ground;
                    let body = std::mem::take(&mut self.seq);
                    self.csi(&body, b);
                    self.seq = body;
                }
                _ if self.seq.len() >= 256 => self.state = State::Ground,
                _ => self.seq.push(b),
            },
            State::Text(osc) => match b {
                0x1B => self.state = State::TextEsc(osc),
                0x07 if osc => self.end_text(osc),
                0x18 | 0x1A => self.state = State::Ground,
                _ if self.seq.len() < MAX_SEQ => self.seq.push(b),
                _ => {}
            },
            State::TextEsc(osc) => {
                if b == b'\\' {
                    self.end_text(osc);
                } else {
                    self.enter(State::Esc);
                    self.feed_byte(b);
                }
            }
        }
    }

    fn enter(&mut self, state: State) {
        self.seq.clear();
        self.state = state;
    }

    fn end_text(&mut self, osc: bool) {
        self.state = State::Ground;
        // OSC 8 ; params ; uri : an empty uri closes the link.
        if osc && self.seq.len() < MAX_SEQ && self.seq.starts_with(b"8;") {
            let body = String::from_utf8_lossy(&self.seq[2..]);
            self.link = match body.split_once(';') {
                Some((_, "")) | None => None,
                Some(_) => Some(Arc::from(body.as_ref())),
            };
        }
    }

    fn ground(&mut self, b: u8) {
        if self.utf8_len != 0 {
            if b & 0xC0 == 0x80 {
                self.utf8.push(b);
                if self.utf8.len() == self.utf8_len {
                    let ch = std::str::from_utf8(&self.utf8)
                        .ok()
                        .and_then(|s| s.chars().next())
                        .unwrap_or('\u{FFFD}');
                    self.utf8.clear();
                    self.utf8_len = 0;
                    self.print(ch);
                }
                return;
            }
            self.utf8.clear();
            self.utf8_len = 0;
            self.print('\u{FFFD}');
        }
        match b {
            0x1B => self.enter(State::Esc),
            b'\r' => self.go(self.cursor.row, 0),
            b'\n' | 0x0B | 0x0C => {
                self.cursor.pending_wrap = false;
                self.line_feed();
            }
            0x08 => self.go(self.cursor.row, self.cursor.col.saturating_sub(1)),
            b'\t' => self.go(self.cursor.row, (self.cursor.col / 8 + 1) * 8),
            0..=0x1F | 0x7F => {}
            0x20..=0x7E => self.print(b as char),
            0xC0..=0xDF => self.start_utf8(b, 2),
            0xE0..=0xEF => self.start_utf8(b, 3),
            0xF0..=0xF7 => self.start_utf8(b, 4),
            _ => self.print('\u{FFFD}'),
        }
    }

    fn start_utf8(&mut self, b: u8, len: usize) {
        self.utf8.push(b);
        self.utf8_len = len;
    }

    /// Moves the cursor, kept inside the screen.
    fn go(&mut self, row: usize, col: usize) {
        self.cursor = Cursor {
            row: row.min(self.rows - 1),
            col: col.min(self.cols - 1),
            pending_wrap: false,
        };
    }

    fn line_feed(&mut self) {
        if self.cursor.row == self.bottom {
            self.scroll_up(self.top, self.bottom, 1);
        } else if self.cursor.row + 1 < self.rows {
            self.cursor.row += 1;
        }
    }

    fn scroll_up(&mut self, top: usize, bottom: usize, n: usize) {
        if top > bottom {
            return;
        }
        let n = n.min(bottom - top + 1);
        self.cells[top..=bottom].rotate_left(n);
        for r in bottom + 1 - n..=bottom {
            self.erase(r, 0, self.cols);
        }
    }

    fn scroll_down(&mut self, top: usize, bottom: usize, n: usize) {
        if top > bottom {
            return;
        }
        let n = n.min(bottom - top + 1);
        self.cells[top..=bottom].rotate_right(n);
        for r in top..top + n {
            self.erase(r, 0, self.cols);
        }
    }

    /// Clears `from..to` on a row to the current background.
    fn erase(&mut self, row: usize, from: usize, to: usize) {
        let to = to.min(self.cols);
        let blank = Cell::blank(self.pen.bg);
        for c in from..to {
            self.cells[row][c] = blank.clone();
        }
        mend(&mut self.cells[row]);
    }

    /// The cell holding the character just before the cursor.
    fn previous(&self) -> Option<usize> {
        let mut c = if self.cursor.pending_wrap {
            self.cursor.col
        } else {
            self.cursor.col.checked_sub(1)?
        };
        if self.cells[self.cursor.row][c].width == 0 {
            c = c.checked_sub(1)?;
        }
        Some(c)
    }

    /// With mode 2027 on, true if `ch` belongs to the character already at `prev`.
    fn joins(&self, ch: char, prev: &Cell) -> bool {
        let regional = |c: char| ('\u{1F1E6}'..='\u{1F1FF}').contains(&c);
        let ends_with_zwj = prev.extra.as_ref().is_some_and(|x| x.ends_with('\u{200D}'));
        ends_with_zwj
            || (('\u{1F3FB}'..='\u{1F3FF}').contains(&ch) && prev.width == 2)
            || (regional(ch) && regional(prev.ch) && prev.extra.is_none())
    }

    fn print(&mut self, ch: char) {
        let mut width = char_width(ch);
        if let Some(p) = self.previous() {
            let row = self.cursor.row;
            if width == 0 || (self.clusters && self.joins(ch, &self.cells[row][p])) {
                let widen = self.clusters
                    && self.cells[row][p].width == 1
                    && (ch == '\u{FE0F}' || width > 0)
                    && !self.cells[row][p].is_blank()
                    && p + 1 < self.cols;
                let cell = &mut self.cells[row][p];
                let mut text = cell.extra.take().map_or_else(String::new, String::from);
                if text.len() < 128 {
                    text.push(ch);
                }
                cell.extra = Some(text.into_boxed_str());
                if widen {
                    cell.width = 2;
                    let mut half = cell.clone();
                    (half.ch, half.extra, half.width) = (' ', None, 0);
                    self.cells[row][p + 1] = half;
                    mend(&mut self.cells[row]);
                    self.advance_to(p + 2);
                }
                return;
            }
        }
        if width == 0 {
            return;
        }
        if self.cols == 1 {
            width = 1;
        }
        let wraps = self.cursor.pending_wrap || self.cursor.col + width > self.cols;
        if wraps {
            if !self.autowrap {
                if width == 2 {
                    return;
                }
            } else {
                self.cursor.col = 0;
                self.line_feed();
            }
            self.cursor.pending_wrap = false;
        }
        let (row, col) = (self.cursor.row, self.cursor.col);
        // agy draws a mouse selection by printing the same text again in the selection colors,
        // which hides that it is sent text.
        let old = &self.cells[row][col];
        let selected = self.pen.highlighted() && old.ch == ch && matches!(old.tag, Tag::Prompt(_));
        let cell = Cell {
            ch,
            extra: None,
            width: width as u8,
            pen: self.pen,
            link: self.link.clone(),
            tag: if selected { old.tag } else { self.pen_tag },
        };
        // Overwriting one half of a wide character blanks the other half.
        let mut torn = self.cells[row][col].width != 1;
        if width == 2 {
            torn |= self.cells[row][col + 1].width != 1;
            let mut half = cell.clone();
            (half.ch, half.width) = (' ', 0);
            self.cells[row][col + 1] = half;
        }
        self.cells[row][col] = cell;
        if torn {
            mend(&mut self.cells[row]);
        }
        self.last_char = Some(ch);
        self.advance_to(col + width);
    }

    fn advance_to(&mut self, col: usize) {
        if col >= self.cols {
            self.cursor.col = self.cols - 1;
            // Set even with wrapping off, so an accent still joins the character in this column.
            self.cursor.pending_wrap = true;
        } else {
            self.cursor.col = col;
        }
    }

    fn esc(&mut self, b: u8) {
        match b {
            b'D' => {
                self.cursor.pending_wrap = false;
                self.line_feed();
            }
            b'E' => {
                self.go(self.cursor.row, 0);
                self.line_feed();
            }
            b'M' => {
                self.cursor.pending_wrap = false;
                if self.cursor.row == self.top {
                    self.scroll_down(self.top, self.bottom, 1);
                } else {
                    self.cursor.row = self.cursor.row.saturating_sub(1);
                }
            }
            b'7' => self.saved = (self.cursor, self.pen),
            b'8' => self.restore_cursor(),
            b'c' => {
                let mut fresh = Screen::new(self.cols, self.rows);
                fresh.strip_inline_code_bg = self.strip_inline_code_bg;
                fresh.tag_theme = self.tag_theme;
                *self = fresh;
            }
            _ => {}
        }
    }

    fn restore_cursor(&mut self) {
        (self.cursor, self.pen) = self.saved;
        self.retag_pen();
    }

    fn csi(&mut self, body: &[u8], last: u8) {
        let Ok(body) = std::str::from_utf8(body) else {
            return;
        };
        if let Some(modes) = body.strip_prefix('?') {
            if last == b'h' || last == b'l' {
                for mode in modes.split(';') {
                    self.private_mode(mode, last == b'h');
                }
            }
            return;
        }
        if body == "!" && last == b'p' {
            self.pen = Pen::default();
            self.retag_pen();
            self.autowrap = true;
            (self.top, self.bottom) = (0, self.rows - 1);
            return;
        }
        // Anything else with a prefix or an intermediate byte does not touch the cells.
        if body.bytes().any(|b| !matches!(b, b'0'..=b'9' | b';' | b':')) {
            return;
        }
        if last == b'm' {
            self.sgr(body);
            return;
        }
        let arg = |i: usize| -> Option<usize> { body.split(';').nth(i)?.parse().ok() };
        let n = arg(0).unwrap_or(1).max(1);
        let Cursor { row, col, .. } = self.cursor;
        let in_region = (self.top..=self.bottom).contains(&row);
        match last {
            b'H' | b'f' => self.go(n - 1, arg(1).unwrap_or(1).max(1) - 1),
            b'G' | b'`' => self.go(row, n - 1),
            b'd' => self.go(n - 1, col),
            b'A' | b'F' => {
                let stop = if row >= self.top { self.top } else { 0 };
                let to = row.saturating_sub(n).max(stop);
                self.go(to, if last == b'F' { 0 } else { col });
            }
            b'B' | b'E' | b'e' => {
                let stop = if row <= self.bottom { self.bottom } else { self.rows - 1 };
                let to = row.saturating_add(n).min(stop);
                self.go(to, if last == b'E' { 0 } else { col });
            }
            b'C' | b'a' => self.go(row, col.saturating_add(n)),
            b'D' => self.go(row, col.saturating_sub(n)),
            b'I' => self.go(row, (col / 8).saturating_add(n).saturating_mul(8)),
            b'Z' => self.go(row, (col.div_ceil(8)).saturating_sub(n) * 8),
            b'J' => {
                let (from, to) = match arg(0).unwrap_or(0) {
                    0 => {
                        self.erase(row, col, self.cols);
                        (row + 1, self.rows)
                    }
                    1 => {
                        self.erase(row, 0, col + 1);
                        (0, row)
                    }
                    2 => (0, self.rows),
                    _ => return,
                };
                for r in from..to {
                    self.erase(r, 0, self.cols);
                }
            }
            b'K' => match arg(0).unwrap_or(0) {
                0 => self.erase(row, col, self.cols),
                1 => self.erase(row, 0, col + 1),
                2 => self.erase(row, 0, self.cols),
                _ => {}
            },
            b'X' => self.erase(row, col, col.saturating_add(n)),
            b'P' => {
                let n = n.min(self.cols - col);
                self.cells[row][col..].rotate_left(n);
                self.erase(row, self.cols - n, self.cols);
            }
            b'@' => {
                let n = n.min(self.cols - col);
                self.cells[row][col..].rotate_right(n);
                self.erase(row, col, col + n);
            }
            b'S' => self.scroll_up(self.top, self.bottom, n),
            b'T' => self.scroll_down(self.top, self.bottom, n),
            b'L' if in_region => {
                self.scroll_down(row, self.bottom, n);
                self.go(row, 0);
            }
            b'M' if in_region => {
                self.scroll_up(row, self.bottom, n);
                self.go(row, 0);
            }
            b'r' => {
                let (t, b) = (n - 1, arg(1).unwrap_or(self.rows).clamp(1, self.rows) - 1);
                (self.top, self.bottom) = if t < b { (t, b) } else { (0, self.rows - 1) };
                self.go(0, 0);
            }
            b's' => self.saved = (self.cursor, self.pen),
            b'u' => self.restore_cursor(),
            b'b' => {
                if let Some(ch) = self.last_char {
                    for _ in 0..n.min(self.cols * self.rows) {
                        self.print(ch);
                    }
                }
            }
            _ => {}
        }
    }

    fn private_mode(&mut self, mode: &str, on: bool) {
        match mode {
            "7" => self.autowrap = on,
            "2027" => self.clusters = on,
            "1048" if on => self.saved = (self.cursor, self.pen),
            "1048" => self.restore_cursor(),
            "47" | "1047" | "1049" => {
                if on && self.main.is_none() {
                    if mode == "1049" {
                        self.saved = (self.cursor, self.pen);
                    }
                    let alternate = blank_rows(self.cols, self.rows);
                    let main = std::mem::replace(&mut self.cells, alternate);
                    self.main = Some((main, self.saved));
                } else if !on {
                    if let Some((cells, saved)) = self.main.take() {
                        self.cells = cells;
                        self.saved = saved;
                        if mode == "1049" {
                            self.restore_cursor();
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn sgr(&mut self, body: &str) {
        let tokens: Vec<&str> = body.split(';').collect();
        let has_rgb_fg = tokens.windows(5).any(|w| w[0] == "38" && w[1] == "2")
            || tokens.iter().any(|t| t.starts_with("38:2:"));
        let strips = |n: u8| self.strip_inline_code_bg && has_rgb_fg && matches!(n, 254 | 236);
        let mut pen = self.pen;
        let mut i = 0;
        while i < tokens.len() {
            let t = tokens[i];
            i += 1;
            if let Some((lead, rest)) = t.split_once(':') {
                if lead == "4" {
                    pen.ul_style = rest.parse().unwrap_or(1).min(5);
                    continue;
                }
                let parts: Vec<&str> = rest.split(':').collect();
                let num = |s: &&str| s.parse::<u8>().ok();
                let color = match parts[..] {
                    ["5", ref n] => num(n).map(Color::Idx),
                    ["2", ref r, ref g, ref b] | ["2", _, ref r, ref g, ref b, ..] => {
                        rgb(num(r), num(g), num(b))
                    }
                    _ => None,
                };
                match (lead, color) {
                    ("48", Some(Color::Idx(n))) if strips(n) => {}
                    ("38", Some(c)) => pen.fg = c,
                    ("48", Some(c)) => pen.bg = c,
                    ("58", Some(c)) => pen.ul = c,
                    _ => {}
                }
                continue;
            }
            if matches!(t, "38" | "48" | "58") {
                let num = |k: usize| tokens.get(k).and_then(|s| s.parse::<u8>().ok());
                let color = match tokens.get(i) {
                    Some(&"5") => {
                        i += 2;
                        num(i - 1).map(Color::Idx)
                    }
                    Some(&"2") => {
                        i += 4;
                        rgb(num(i - 3), num(i - 2), num(i - 1))
                    }
                    _ => None,
                };
                match (t, color) {
                    ("48", Some(Color::Idx(n))) if strips(n) => {}
                    ("38", Some(c)) => pen.fg = c,
                    ("48", Some(c)) => pen.bg = c,
                    ("58", Some(c)) => pen.ul = c,
                    _ => {}
                }
                continue;
            }
            let code: u8 = if t.is_empty() { 0 } else { t.parse().unwrap_or(255) };
            match code {
                0 => pen = Pen::default(),
                1 => pen.flags |= BOLD,
                2 => pen.flags |= DIM,
                3 => pen.flags |= ITALIC,
                4 => pen.ul_style = 1,
                5 | 6 => pen.flags |= BLINK,
                7 => pen.flags |= REVERSE,
                8 => pen.flags |= HIDDEN,
                9 => pen.flags |= STRIKE,
                21 => pen.ul_style = 2,
                22 => pen.flags &= !(BOLD | DIM),
                23 => pen.flags &= !ITALIC,
                24 => pen.ul_style = 0,
                25 => pen.flags &= !BLINK,
                27 => pen.flags &= !REVERSE,
                28 => pen.flags &= !HIDDEN,
                29 => pen.flags &= !STRIKE,
                30..=37 => pen.fg = Color::Idx(code - 30),
                39 => pen.fg = Color::Default,
                40..=47 => pen.bg = Color::Idx(code - 40),
                49 => pen.bg = Color::Default,
                53 => pen.flags |= OVERLINE,
                55 => pen.flags &= !OVERLINE,
                59 => pen.ul = Color::Default,
                90..=97 => pen.fg = Color::Idx(code - 90 + 8),
                100..=107 => pen.bg = Color::Idx(code - 100 + 8),
                _ => {}
            }
        }
        self.pen = pen;
        self.retag_pen();
    }
}

fn rgb(r: Option<u8>, g: Option<u8>, b: Option<u8>) -> Option<Color> {
    Some(Color::Rgb(Rgb::new(r?, g?, b?)))
}

fn blank_rows(cols: usize, rows: usize) -> Vec<Vec<Cell>> {
    vec![vec![Cell::blank(Color::Default); cols]; rows]
}

fn fit(cells: &mut Vec<Vec<Cell>>, cols: usize, rows: usize) {
    cells.resize(rows, Vec::new());
    for row in cells {
        row.resize(cols, Cell::blank(Color::Default));
        mend(row);
    }
}

fn clamp(cursor: &mut Cursor, cols: usize, rows: usize) {
    cursor.row = cursor.row.min(rows - 1);
    cursor.col = cursor.col.min(cols - 1);
    cursor.pending_wrap = false;
}

/// Turns any half of a wide character that lost its partner into a blank.
fn mend(row: &mut [Cell]) {
    for c in 0..row.len() {
        let broken = match row[c].width {
            0 => c == 0 || row[c - 1].width != 2,
            2 => row.get(c + 1).is_none_or(|next| next.width != 0),
            _ => false,
        };
        if broken {
            let cell = &mut row[c];
            (cell.ch, cell.extra, cell.width) = (' ', None, 1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(s: &Screen, r: usize) -> String {
        let mut out = String::new();
        for cell in s.row(r).iter().filter(|c| c.width > 0) {
            out.push(cell.ch);
            out.push_str(cell.extra.as_deref().unwrap_or(""));
        }
        out.trim_end().to_string()
    }

    fn fed(cols: usize, rows: usize, input: &str) -> Screen {
        let mut s = Screen::new(cols, rows);
        s.feed(input.as_bytes());
        s
    }

    #[test]
    fn wraps_scrolls_and_keeps_the_pending_wrap() {
        let s = fed(4, 2, "abcd");
        assert_eq!(s.cursor, Cursor { row: 0, col: 3, pending_wrap: true });
        let s = fed(4, 2, "abcdefghij");
        assert_eq!((text(&s, 0), text(&s, 1)), ("efgh".into(), "ij".into()));
        let s = fed(4, 2, "\x1b[?7labcdef");
        assert_eq!((text(&s, 0), text(&s, 1)), ("abcf".into(), "".into()));
        let s = fed(4, 2, "\x1b[?7labcde\u{301}");
        assert_eq!(text(&s, 0), "abce\u{301}");
    }

    #[test]
    fn inserts_deletes_and_erases() {
        assert_eq!(text(&fed(8, 1, "abcdef\x1b[1;3H\x1b[2P"), 0), "abef");
        assert_eq!(text(&fed(8, 1, "abcdef\x1b[1;3H\x1b[2@"), 0), "ab  cdef");
        assert_eq!(text(&fed(8, 1, "abcdef\x1b[1;3H\x1b[2X"), 0), "ab  ef");
        assert_eq!(text(&fed(8, 1, "abcdef\x1b[1;3H\x1b[1K"), 0), "   def");
        assert_eq!(text(&fed(3, 1, "x\x1b[2b"), 0), "xxx");
        let s = fed(5, 1, "\x1b[41mab\x1b[K");
        assert!(s.row(0).iter().all(|c| c.pen.bg == Color::Idx(1)));
    }

    #[test]
    fn scroll_region_and_line_edits() {
        let s = fed(3, 4, "a\r\nb\r\nc\r\nd\x1b[2;3r\x1b[2;1H\x1b[M\x1b[r");
        assert_eq!([0, 1, 2, 3].map(|r| text(&s, r)), ["a", "c", "", "d"]);
        let s = fed(3, 4, "a\r\nb\r\nc\r\nd\x1b[H\x1bM");
        assert_eq!([0, 1, 2, 3].map(|r| text(&s, r)), ["", "a", "b", "c"]);
        let s = fed(3, 3, "a\r\nb\r\nc\x1b[2;1H\x1b[99L\x1b[99M\x1b[99S\x1b[99T");
        assert_eq!(text(&s, 0), "");
    }

    #[test]
    fn wide_characters_never_leave_half_behind() {
        let s = fed(6, 1, "中文\x1b[1;2Hx");
        assert_eq!(text(&s, 0), " x文");
        let s = fed(6, 1, "中文\x1b[1;3Hy");
        assert_eq!(text(&s, 0), "中y");
        // No room in the last column: it wraps whole.
        let s = fed(3, 2, "ab中");
        assert_eq!((text(&s, 0), text(&s, 1)), ("ab".into(), "中".into()));
    }

    #[test]
    fn joined_emoji_follow_mode_2027() {
        let family = "👩\u{200D}👩\u{200D}👧";
        let warn = "⚠\u{FE0F}";
        let flag = "🇵🇭";
        for (mode, family_w, warn_w) in [("", 6, 1), ("\x1b[?2027h", 2, 2)] {
            assert_eq!(fed(20, 1, &format!("{mode}{family}")).cursor.col, family_w);
            assert_eq!(fed(20, 1, &format!("{mode}{warn}")).cursor.col, warn_w);
            assert_eq!(fed(20, 1, &format!("{mode}{flag}")).cursor.col, 2);
            let s = fed(20, 1, &format!("{mode}{family}|{warn}|{flag}|"));
            assert_eq!(text(&s, 0), format!("{family}|{warn}|{flag}|"));
        }
    }

    #[test]
    fn pen_round_trips_through_its_own_sgr() {
        let codes = "\x1b[1;2;3;4:3;5;7;8;9;53;38;2;1;2;3;48;5;63;58:2::4:5:6m";
        let s = fed(10, 1, codes);
        assert_eq!(s.pen.bg, Color::Idx(63));
        assert_eq!(s.pen.ul, Color::Rgb(Rgb::new(4, 5, 6)));
        let mut sgr = Vec::new();
        s.pen.write_sgr(&mut sgr);
        assert_eq!(fed(10, 1, std::str::from_utf8(&sgr).unwrap()).pen, s.pen);
        assert_eq!(fed(10, 1, &format!("{codes}\x1b[m")).pen, Pen::default());
    }

    #[test]
    fn alternate_screen_and_links() {
        let s = fed(10, 2, "main\x1b[?1049h\x1b[Halt\x1b[?1049l!");
        assert_eq!(text(&s, 0), "main!");
        let s = fed(10, 1, "\x1b]8;id=1;file:///a\x1b\\ab\x1b]8;;\x07c");
        assert_eq!(s.row(0)[1].link.as_deref(), Some("id=1;file:///a"));
        assert_eq!(s.row(0)[2].link, None);
        assert_eq!(text(&s, 0), "abc");
    }
}
