//! Decides how each row must look and rewrites the rows that look different.
//!
//! agy only sends the cells that changed, often without the blank cells in front of them, so the
//! byte stream alone does not show which rows belong to a sent message. The finished screen does:
//! a message is a `> ` row, the indented rows in the same color below it, and the blank rows
//! between them.

use crate::screen::{Cell, Color, Pen, Screen, Tag, BOLD, OVERLINE, REVERSE, STRIKE};
use crate::theme::{Rgb, ThemeSpec};
use std::sync::Arc;

/// How a row must look compared with what agy sent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RowLook {
    /// Exactly as agy sent it.
    Plain,
    /// Part of a sent message: filled with this color up to the right edge.
    Bar(Rgb),
    /// The line above a sent message: shown empty.
    HiddenLine,
}

enum RowKind {
    /// First row of a message (`> text`).
    Head(Rgb),
    /// A later row of a message, if a message row or a cut comes before it.
    Continuation(Rgb),
    /// Looks like `> text`, but every word is highlighted, so the message color is gone.
    MarkedHead,
    /// Blank, or only highlighted text that is not known to be sent text: says nothing by itself.
    Open,
    Line,
    Other,
}

/// Shortest border-colored line that counts as a separator.
const MIN_LINE: usize = 20;
const BANNER: &str = "Antigravity CLI ";

pub fn plan_rows(raw: &Screen, theme: &ThemeSpec, hide_lines: bool) -> Vec<RowLook> {
    let mut looks = vec![RowLook::Plain; raw.rows()];
    // The top of the screen can cut a message in half.
    let mut in_message = true;
    let mut head_seen = false;
    let mut marked_head = false;
    let mut open_from = 0;
    for r in 0..raw.rows() {
        match row_kind(raw.row(r), theme) {
            RowKind::Open => continue,
            // A message row below it, with no line between them, shows that this is a message.
            RowKind::MarkedHead => {
                marked_head = true;
                head_seen = true;
                open_from = r;
                continue;
            }
            RowKind::Head(bar) => {
                looks[r] = RowLook::Bar(bar);
                in_message = true;
                head_seen = true;
            }
            // Leaves `in_message` alone: a cut message can also start with these words.
            RowKind::Continuation(_) if !head_seen && is_banner(raw.row(r)) => {}
            RowKind::Continuation(bar) if in_message || marked_head => {
                looks[open_from..=r].fill(RowLook::Bar(bar));
                in_message = true;
            }
            // Leaves `in_message` alone: agy draws a line below its sticky header.
            RowKind::Line => {
                if hide_lines {
                    looks[r] = RowLook::HiddenLine;
                }
            }
            RowKind::Continuation(_) | RowKind::Other => in_message = false,
        }
        marked_head = false;
        open_from = r + 1;
    }
    looks
}

/// agy's start banner: its name and version, alone on the row. Some themes give it the same color
/// as sent messages.
fn is_banner(cells: &[Cell]) -> bool {
    let text: String = cells.iter().map(|c| c.ch).collect();
    text.trim().strip_prefix(BANNER).is_some_and(|version| {
        version.starts_with(|c: char| c.is_ascii_digit()) && !version.contains(' ')
    })
}

/// The bar this cell asks for, if it has the look of sent text.
fn message_bar(cell: &Cell, theme: &ThemeSpec) -> Option<Rgb> {
    if cell.pen.fg == Color::Rgb(theme.user_fg) && cell.pen.flags & BOLD != 0 {
        return Some(theme.prompt_bg);
    }
    match cell.tag {
        Tag::Prompt(bar) => Some(bar),
        _ => None,
    }
}

fn row_kind(cells: &[Cell], theme: &ThemeSpec) -> RowKind {
    let is_line = |c: &&Cell| {
        c.ch == '─'
            && !c.pen.highlighted()
            && c.pen.flags & BOLD == 0
            && (c.tag == Tag::Border || theme.border.is_some_and(|b| c.pen.fg == Color::Rgb(b)))
    };
    let dashes = cells.iter().take_while(is_line).count();
    if dashes >= MIN_LINE && cells[dashes..].iter().all(plain_blank) {
        return RowKind::Line;
    }

    let mut text = cells.iter().filter(|c| !c.is_blank() && !c.pen.highlighted());
    let mut marked = cells.iter().filter(|c| !c.is_blank() && c.pen.highlighted());
    let selected = || marked.clone().next().filter(|c| message_bar(c, theme).is_some());
    let is_head = cells.len() > 2 && cells[0].ch == '>' && cells[1].is_blank();
    let Some(first) = text.next().or_else(selected) else {
        return if is_head { RowKind::MarkedHead } else { RowKind::Open };
    };
    let Some(bar) = message_bar(first, theme) else {
        return RowKind::Other;
    };
    // agy draws `⎿  result` with only the corner in the message color. In pasted text the words
    // after the corner have that color too. Highlighted words count only if there are no others.
    let is_result = first.ch == '⎿' && {
        let word = text.next().or_else(|| marked.find(|c| c.ch != '⎿'));
        word.is_some_and(|c| message_bar(c, theme).is_none())
    };
    if is_head {
        RowKind::Head(bar)
    } else if cells[..cells.len().min(2)].iter().all(Cell::is_blank) && !is_result {
        RowKind::Continuation(bar)
    } else {
        RowKind::Other
    }
}

fn look_cells(raw: &[Cell], look: RowLook) -> Vec<Cell> {
    let mut cells = raw.to_vec();
    match look {
        RowLook::Plain => {}
        RowLook::Bar(bar) => {
            for cell in cells.iter_mut().filter(|c| !c.pen.highlighted()) {
                cell.pen.bg = Color::Rgb(bar);
            }
        }
        RowLook::HiddenLine => cells.fill(Cell::blank(Color::Default)),
    }
    cells
}

/// Rewrites every row of `display` that does not look the way `looks` says, then puts the cursor,
/// link and wrap mode back and leaves `pen` as the active colors. Returns false when nothing had
/// to change.
pub fn repair(
    raw: &Screen,
    display: &Screen,
    looks: &[RowLook],
    pen: &Pen,
    out: &mut Vec<u8>,
) -> bool {
    let mut w = Writer {
        out,
        pen: display.pen,
        link: display.link.clone(),
    };
    let mut touched = false;
    for (r, &look) in looks.iter().enumerate() {
        let cells = look_cells(raw.row(r), look);
        if cells.iter().zip(display.row(r)).all(|(a, b)| a.looks_like(b)) {
            continue;
        }
        if !touched {
            // The terminal may count some emoji wider than agy does: never let that wrap.
            w.out.extend_from_slice(b"\x1b[?7l");
            touched = true;
        }
        w.row(r, &cells);
    }
    if !touched {
        w.style(pen, &display.link);
        return display.pen != *pen;
    }
    if display.autowrap {
        w.out.extend_from_slice(b"\x1b[?7h");
    }
    let (row, mut col) = (display.cursor.row, display.cursor.col);
    if display.cursor.pending_wrap {
        // Only printing in the last column brings the "wrap next" state back.
        let cells = look_cells(raw.row(row), looks[row]);
        if cells[col].width == 0 && col > 0 {
            col -= 1;
        }
        w.go(row, col);
        w.cell(&cells[col]);
    } else {
        w.go(row, col);
    }
    w.style(pen, &display.link);
    true
}

/// A blank cell that `CSI K` can draw.
fn plain_blank(c: &Cell) -> bool {
    c.is_blank() && c.pen.flags & (REVERSE | STRIKE | OVERLINE) == 0 && c.pen.ul_style == 0
}

struct Writer<'a> {
    out: &'a mut Vec<u8>,
    pen: Pen,
    link: Option<Arc<str>>,
}

impl Writer<'_> {
    fn go(&mut self, row: usize, col: usize) {
        self.out
            .extend_from_slice(format!("\x1b[{};{}H", row + 1, col + 1).as_bytes());
    }

    fn style(&mut self, pen: &Pen, link: &Option<Arc<str>>) {
        if self.pen != *pen {
            pen.write_sgr(self.out);
            self.pen = *pen;
        }
        if self.link != *link {
            self.out.extend_from_slice(b"\x1b]8;");
            self.out
                .extend_from_slice(link.as_deref().unwrap_or(";").as_bytes());
            self.out.extend_from_slice(b"\x1b\\");
            self.link.clone_from(link);
        }
    }

    fn cell(&mut self, cell: &Cell) {
        if cell.width == 0 {
            return;
        }
        self.style(&cell.pen, &cell.link);
        let mut buf = [0; 4];
        self.out
            .extend_from_slice(cell.ch.encode_utf8(&mut buf).as_bytes());
        if let Some(extra) = &cell.extra {
            self.out.extend_from_slice(extra.as_bytes());
        }
    }

    /// Prints the text in one go from column 0, so a width the terminal counts differently
    /// cannot leave a gap, then fills the rest of the row.
    fn row(&mut self, r: usize, cells: &[Cell]) {
        let fill = cells.last().filter(|c| plain_blank(c)).map(|c| c.pen.bg);
        let end = match fill {
            Some(bg) => cells
                .iter()
                .rposition(|c| !plain_blank(c) || c.pen.bg != bg)
                .map_or(0, |i| i + 1),
            None => cells.len(),
        };
        self.go(r, 0);
        for cell in &cells[..end] {
            self.cell(cell);
        }
        if let Some(bg) = fill {
            self.style(&Pen { bg, ..Pen::default() }, &None);
            self.out.extend_from_slice(b"\x1b[K");
        }
    }
}
