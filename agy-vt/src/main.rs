mod filter;
mod repair;
mod screen;
mod theme;
mod width;

#[cfg(not(windows))]
fn main() {
    eprintln!("agy-vt: Windows ConPTY wrapper only");
    std::process::exit(1);
}

#[cfg(windows)]
mod win {
    use std::env;
    use std::ffi::{c_void, OsStr, OsString};
    use std::fs::{File, OpenOptions};
    use std::io::{self, Read, Write};
    use std::os::windows::ffi::OsStrExt;
    use std::path::PathBuf;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::thread;
    use std::time::Duration;

    use crate::filter::VtFilter;
    use crate::theme::{Rgb, ThemeWatcher};

    type HANDLE = *mut c_void;
    type HPCON = *mut c_void;
    type HMODULE = *mut c_void;
    type BOOL = i32;
    type DWORD = u32;
    type WORD = u16;
    type SHORT = i16;
    type HRESULT = i32;

    const INVALID_HANDLE_VALUE: HANDLE = (-1isize) as HANDLE;
    const STD_INPUT_HANDLE: DWORD = (-10i32) as DWORD;
    const STD_OUTPUT_HANDLE: DWORD = (-11i32) as DWORD;
    const INFINITE: DWORD = 0xFFFF_FFFF;
    const CP_UTF8: DWORD = 65001;
    const MAX_INPUT_CHUNK: usize = 16 * 1024;
    const ESCAPE_WAIT_MS: DWORD = 5;

    const ENABLE_PROCESSED_INPUT: DWORD = 0x0001;
    const ENABLE_LINE_INPUT: DWORD = 0x0002;
    const ENABLE_ECHO_INPUT: DWORD = 0x0004;
    const ENABLE_WINDOW_INPUT: DWORD = 0x0008;
    const ENABLE_MOUSE_INPUT: DWORD = 0x0010;
    const ENABLE_QUICK_EDIT_MODE: DWORD = 0x0040;
    const ENABLE_EXTENDED_FLAGS: DWORD = 0x0080;
    const ENABLE_VIRTUAL_TERMINAL_INPUT: DWORD = 0x0200;

    const ENABLE_PROCESSED_OUTPUT: DWORD = 0x0001;
    const ENABLE_VIRTUAL_TERMINAL_PROCESSING: DWORD = 0x0004;
    const DISABLE_NEWLINE_AUTO_RETURN: DWORD = 0x0008;

    const PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE: usize = 0x0002_0016;
    const EXTENDED_STARTUPINFO_PRESENT: DWORD = 0x0008_0000;
    const STARTF_USESTDHANDLES: DWORD = 0x0000_0100;

    const KEY_EVENT: WORD = 0x0001;
    const MOUSE_EVENT: WORD = 0x0002;
    const WINDOW_BUFFER_SIZE_EVENT: WORD = 0x0004;
    const FOCUS_EVENT: WORD = 0x0010;

    const MOUSE_MOVED: DWORD = 0x0001;
    const DOUBLE_CLICK: DWORD = 0x0002;
    const MOUSE_WHEELED: DWORD = 0x0004;
    const MOUSE_HWHEELED: DWORD = 0x0008;

    const RIGHT_ALT_PRESSED: DWORD = 0x0001;
    const LEFT_ALT_PRESSED: DWORD = 0x0002;
    const RIGHT_CTRL_PRESSED: DWORD = 0x0004;
    const LEFT_CTRL_PRESSED: DWORD = 0x0008;
    const SHIFT_PRESSED: DWORD = 0x0010;

    #[repr(C)]
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    struct COORD {
        x: SHORT,
        y: SHORT,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct SMALL_RECT {
        left: SHORT,
        top: SHORT,
        right: SHORT,
        bottom: SHORT,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CONSOLE_SCREEN_BUFFER_INFO {
        dw_size: COORD,
        dw_cursor_position: COORD,
        w_attributes: WORD,
        sr_window: SMALL_RECT,
        dw_maximum_window_size: COORD,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct KEY_EVENT_RECORD {
        b_key_down: BOOL,
        w_repeat_count: WORD,
        w_virtual_key_code: WORD,
        w_virtual_scan_code: WORD,
        unicode_char: WORD,
        dw_control_key_state: DWORD,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct MOUSE_EVENT_RECORD {
        dw_mouse_position: COORD,
        dw_button_state: DWORD,
        dw_control_key_state: DWORD,
        dw_event_flags: DWORD,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct WINDOW_BUFFER_SIZE_RECORD {
        dw_size: COORD,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct FOCUS_EVENT_RECORD {
        b_set_focus: BOOL,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    union INPUT_EVENT_UNION {
        key_event: KEY_EVENT_RECORD,
        mouse_event: MOUSE_EVENT_RECORD,
        window_buffer_size_event: WINDOW_BUFFER_SIZE_RECORD,
        focus_event: FOCUS_EVENT_RECORD,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct INPUT_RECORD {
        event_type: WORD,
        _pad: WORD,
        event: INPUT_EVENT_UNION,
    }

    #[repr(C)]
    struct SECURITY_ATTRIBUTES {
        n_length: DWORD,
        lp_security_descriptor: *mut c_void,
        b_inherit_handle: BOOL,
    }

    #[repr(C)]
    struct STARTUPINFOW {
        cb: DWORD,
        lp_reserved: *mut u16,
        lp_desktop: *mut u16,
        lp_title: *mut u16,
        dw_x: DWORD,
        dw_y: DWORD,
        dw_x_size: DWORD,
        dw_y_size: DWORD,
        dw_x_count_chars: DWORD,
        dw_y_count_chars: DWORD,
        dw_fill_attribute: DWORD,
        dw_flags: DWORD,
        w_show_window: WORD,
        cb_reserved2: WORD,
        lp_reserved2: *mut u8,
        h_std_input: HANDLE,
        h_std_output: HANDLE,
        h_std_error: HANDLE,
    }

    #[repr(C)]
    struct STARTUPINFOEXW {
        startup_info: STARTUPINFOW,
        lp_attribute_list: *mut c_void,
    }

    #[repr(C)]
    struct PROCESS_INFORMATION {
        h_process: HANDLE,
        h_thread: HANDLE,
        dw_process_id: DWORD,
        dw_thread_id: DWORD,
    }

    type CreatePseudoConsoleFn =
        unsafe extern "system" fn(COORD, HANDLE, HANDLE, DWORD, *mut HPCON) -> HRESULT;
    type ResizePseudoConsoleFn = unsafe extern "system" fn(HPCON, COORD) -> HRESULT;
    type ClosePseudoConsoleFn = unsafe extern "system" fn(HPCON);

    #[link(name = "kernel32")]
    extern "system" {
        fn GetStdHandle(nStdHandle: DWORD) -> HANDLE;
        fn GetConsoleMode(hConsoleHandle: HANDLE, lpMode: *mut DWORD) -> BOOL;
        fn SetConsoleMode(hConsoleHandle: HANDLE, dwMode: DWORD) -> BOOL;
        fn GetConsoleCP() -> DWORD;
        fn SetConsoleCP(wCodePageID: DWORD) -> BOOL;
        fn GetConsoleOutputCP() -> DWORD;
        fn SetConsoleOutputCP(wCodePageID: DWORD) -> BOOL;
        fn GetConsoleScreenBufferInfo(
            hConsoleOutput: HANDLE,
            lpConsoleScreenBufferInfo: *mut CONSOLE_SCREEN_BUFFER_INFO,
        ) -> BOOL;
        fn ReadConsoleInputW(
            hConsoleInput: HANDLE,
            lpBuffer: *mut INPUT_RECORD,
            nLength: DWORD,
            lpNumberOfEventsRead: *mut DWORD,
        ) -> BOOL;
        fn GetNumberOfConsoleInputEvents(hConsoleInput: HANDLE, lpcNumberOfEvents: *mut DWORD) -> BOOL;
        fn CreatePipe(
            hReadPipe: *mut HANDLE,
            hWritePipe: *mut HANDLE,
            lpPipeAttributes: *const SECURITY_ATTRIBUTES,
            nSize: DWORD,
        ) -> BOOL;
        fn ReadFile(
            hFile: HANDLE,
            lpBuffer: *mut u8,
            nNumberOfBytesToRead: DWORD,
            lpNumberOfBytesRead: *mut DWORD,
            lpOverlapped: *mut c_void,
        ) -> BOOL;
        fn WriteFile(
            hFile: HANDLE,
            lpBuffer: *const u8,
            nNumberOfBytesToWrite: DWORD,
            lpNumberOfBytesWritten: *mut DWORD,
            lpOverlapped: *mut c_void,
        ) -> BOOL;
        fn PeekNamedPipe(
            hNamedPipe: HANDLE,
            lpBuffer: *mut c_void,
            nBufferSize: DWORD,
            lpBytesRead: *mut DWORD,
            lpTotalBytesAvail: *mut DWORD,
            lpBytesLeftThisMessage: *mut DWORD,
        ) -> BOOL;
        fn CloseHandle(hObject: HANDLE) -> BOOL;
        fn CancelIoEx(hFile: HANDLE, lpOverlapped: *mut c_void) -> BOOL;
        fn InitializeProcThreadAttributeList(
            lpAttributeList: *mut c_void,
            dwAttributeCount: DWORD,
            dwFlags: DWORD,
            lpSize: *mut usize,
        ) -> BOOL;
        fn UpdateProcThreadAttribute(
            lpAttributeList: *mut c_void,
            dwFlags: DWORD,
            attribute: usize,
            lpValue: *mut c_void,
            cbSize: usize,
            lpPreviousValue: *mut c_void,
            lpReturnSize: *mut usize,
        ) -> BOOL;
        fn DeleteProcThreadAttributeList(lpAttributeList: *mut c_void);
        fn CreateProcessW(
            lpApplicationName: *const u16,
            lpCommandLine: *mut u16,
            lpProcessAttributes: *const SECURITY_ATTRIBUTES,
            lpThreadAttributes: *const SECURITY_ATTRIBUTES,
            bInheritHandles: BOOL,
            dwCreationFlags: DWORD,
            lpEnvironment: *const c_void,
            lpCurrentDirectory: *const u16,
            lpStartupInfo: *const STARTUPINFOW,
            lpProcessInformation: *mut PROCESS_INFORMATION,
        ) -> BOOL;
        fn WaitForSingleObject(hHandle: HANDLE, dwMilliseconds: DWORD) -> DWORD;
        fn GetExitCodeProcess(hProcess: HANDLE, lpExitCode: *mut DWORD) -> BOOL;
        fn TerminateProcess(hProcess: HANDLE, uExitCode: u32) -> BOOL;
        fn GetLastError() -> DWORD;
        fn LoadLibraryW(lpLibFileName: *const u16) -> HMODULE;
        fn GetProcAddress(hModule: HMODULE, lpProcName: *const u8) -> *const c_void;
        fn CreatePseudoConsole(
            size: COORD,
            hInput: HANDLE,
            hOutput: HANDLE,
            dwFlags: DWORD,
            phPC: *mut HPCON,
        ) -> HRESULT;
        fn ResizePseudoConsole(hPC: HPCON, size: COORD) -> HRESULT;
        fn ClosePseudoConsole(hPC: HPCON);
    }

    struct ConPtyApi {
        create: CreatePseudoConsoleFn,
        resize: ResizePseudoConsoleFn,
        close: ClosePseudoConsoleFn,
        _module: Option<HMODULE>,
    }

    impl ConPtyApi {
        fn load(dll_path: Option<&OsStr>) -> Result<Self, String> {
            let auto_path;
            let resolved: Option<&OsStr> = if let Some(p) = dll_path {
                if p == OsStr::new("kernel32") {
                    None
                } else {
                    Some(p)
                }
            } else {
                auto_path = discover_conpty_dll();
                auto_path.as_deref().map(std::path::Path::as_os_str)
            };

            let Some(path) = resolved else {
                return Ok(Self {
                    create: CreatePseudoConsole,
                    resize: ResizePseudoConsole,
                    close: ClosePseudoConsole,
                    _module: None,
                });
            };
            let wide = to_wide_null(path);
            unsafe {
                let hmod = LoadLibraryW(wide.as_ptr());
                if hmod.is_null() {
                    return Err(format!(
                        "LoadLibraryW failed for {:?}: error {}",
                        path,
                        GetLastError()
                    ));
                }
                let p_create = GetProcAddress(hmod, b"CreatePseudoConsole\0".as_ptr());
                let p_resize = GetProcAddress(hmod, b"ResizePseudoConsole\0".as_ptr());
                let p_close = GetProcAddress(hmod, b"ClosePseudoConsole\0".as_ptr());
                if p_create.is_null() || p_resize.is_null() || p_close.is_null() {
                    return Err(format!("Missing ConPTY exports in {:?}", path));
                }
                Ok(Self {
                    create: std::mem::transmute::<*const c_void, CreatePseudoConsoleFn>(p_create),
                    resize: std::mem::transmute::<*const c_void, ResizePseudoConsoleFn>(p_resize),
                    close: std::mem::transmute::<*const c_void, ClosePseudoConsoleFn>(p_close),
                    _module: Some(hmod),
                })
            }
        }
    }

    fn discover_conpty_dll() -> Option<PathBuf> {
        let local = env::var_os("LOCALAPPDATA")?;
        let local_dir = PathBuf::from(local).join("Programs");
        for rel in [
            "herdr\\conpty\\conpty.dll",
            "herdr-core\\conpty\\conpty.dll",
        ] {
            let p = local_dir.join(rel);
            if p.is_file() {
                return Some(p);
            }
        }
        None
    }

    #[derive(Clone, Copy)]
    struct SendHandle(HANDLE);
    impl SendHandle {
        #[inline]
        fn raw(self) -> HANDLE {
            self.0
        }
    }
    unsafe impl Send for SendHandle {}
    unsafe impl Sync for SendHandle {}

    #[derive(Clone, Copy)]
    struct SendHpcon(HPCON);
    impl SendHpcon {
        #[inline]
        fn raw(self) -> HPCON {
            self.0
        }
    }
    unsafe impl Send for SendHpcon {}
    unsafe impl Sync for SendHpcon {}

    struct ConsoleModeGuard {
        h_in: HANDLE,
        orig_in: Option<DWORD>,
        h_out: HANDLE,
        orig_out: Option<DWORD>,
        orig_in_cp: Option<DWORD>,
        orig_out_cp: Option<DWORD>,
    }

    impl ConsoleModeGuard {
        fn enable_raw_console(h_in: HANDLE, h_out: HANDLE) -> Self {
            let mut orig_in = None;
            let mut orig_out = None;
            let mut orig_in_cp = None;
            let mut orig_out_cp = None;
            unsafe {
                let cur_in_cp = GetConsoleCP();
                if cur_in_cp != 0 && cur_in_cp != CP_UTF8 && SetConsoleCP(CP_UTF8) != 0 {
                    orig_in_cp = Some(cur_in_cp);
                }
                let cur_out_cp = GetConsoleOutputCP();
                if cur_out_cp != 0 && cur_out_cp != CP_UTF8 && SetConsoleOutputCP(CP_UTF8) != 0 {
                    orig_out_cp = Some(cur_out_cp);
                }
                let mut mode: DWORD = 0;
                if GetConsoleMode(h_in, &mut mode) != 0 {
                    orig_in = Some(mode);
                    let mut raw = mode;
                    raw &= !(ENABLE_PROCESSED_INPUT
                        | ENABLE_LINE_INPUT
                        | ENABLE_ECHO_INPUT
                        | ENABLE_MOUSE_INPUT
                        | ENABLE_QUICK_EDIT_MODE);
                    // Same mode as agy. Without VT input the console drops the paste markers
                    // (`ESC[200~`), and agy then handles a paste as single key presses.
                    raw |= ENABLE_WINDOW_INPUT
                        | ENABLE_EXTENDED_FLAGS
                        | ENABLE_VIRTUAL_TERMINAL_INPUT;
                    SetConsoleMode(h_in, raw);
                }
                let mut out_mode: DWORD = 0;
                if GetConsoleMode(h_out, &mut out_mode) != 0 {
                    orig_out = Some(out_mode);
                    let raw_out = out_mode
                        | ENABLE_PROCESSED_OUTPUT
                        | ENABLE_VIRTUAL_TERMINAL_PROCESSING
                        | DISABLE_NEWLINE_AUTO_RETURN;
                    SetConsoleMode(h_out, raw_out);
                }
            }
            Self {
                h_in,
                orig_in,
                h_out,
                orig_out,
                orig_in_cp,
                orig_out_cp,
            }
        }
    }

    impl Drop for ConsoleModeGuard {
        fn drop(&mut self) {
            unsafe {
                if let Some(m) = self.orig_in {
                    SetConsoleMode(self.h_in, m);
                }
                if let Some(m) = self.orig_out {
                    SetConsoleMode(self.h_out, m);
                }
                if let Some(cp) = self.orig_in_cp {
                    SetConsoleCP(cp);
                }
                if let Some(cp) = self.orig_out_cp {
                    SetConsoleOutputCP(cp);
                }
            }
        }
    }

    fn to_wide_null(s: &OsStr) -> Vec<u16> {
        let mut v: Vec<u16> = s.encode_wide().collect();
        v.push(0);
        v
    }

    fn is_console_handle(h: HANDLE) -> bool {
        if h.is_null() || h == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut mode: DWORD = 0;
        unsafe { GetConsoleMode(h, &mut mode) != 0 }
    }

    fn query_console_size(h_out: HANDLE) -> Option<COORD> {
        unsafe {
            let mut info: CONSOLE_SCREEN_BUFFER_INFO = std::mem::zeroed();
            if GetConsoleScreenBufferInfo(h_out, &mut info) != 0 {
                let cols = (info.sr_window.right - info.sr_window.left + 1).max(1);
                let rows = (info.sr_window.bottom - info.sr_window.top + 1).max(1);
                return Some(COORD { x: cols, y: rows });
            }
        }
        None
    }

    fn quote_win_arg(arg: &str) -> String {
        if arg.is_empty() {
            return "\"\"".to_string();
        }
        let needs_quotes = arg.chars().any(|c| c == ' ' || c == '\t' || c == '"');
        if !needs_quotes {
            return arg.to_string();
        }
        let mut out = String::from("\"");
        let mut backslashes = 0usize;
        for ch in arg.chars() {
            match ch {
                '\\' => backslashes += 1,
                '"' => {
                    for _ in 0..(backslashes * 2 + 1) {
                        out.push('\\');
                    }
                    out.push('"');
                    backslashes = 0;
                }
                _ => {
                    for _ in 0..backslashes {
                        out.push('\\');
                    }
                    backslashes = 0;
                    out.push(ch);
                }
            }
        }
        for _ in 0..(backslashes * 2) {
            out.push('\\');
        }
        out.push('"');
        out
    }

    fn write_all_handle(handle: HANDLE, mut data: &[u8]) -> io::Result<()> {
        while !data.is_empty() {
            let mut written: DWORD = 0;
            let ok = unsafe {
                WriteFile(
                    handle,
                    data.as_ptr(),
                    data.len().min(DWORD::MAX as usize) as DWORD,
                    &mut written,
                    null_mut(),
                )
            };
            if ok == 0 {
                let err = unsafe { GetLastError() };
                return Err(io::Error::from_raw_os_error(err as i32));
            }
            if written == 0 {
                break;
            }
            data = &data[written as usize..];
        }
        Ok(())
    }

    fn write_locked_pty_in(lock: &Mutex<Option<SendHandle>>, data: &[u8]) -> io::Result<()> {
        let guard = lock
            .lock()
            .map_err(|_| io::Error::new(io::ErrorKind::BrokenPipe, "pty_in poisoned"))?;
        match *guard {
            Some(h) => write_all_handle(h.raw(), data),
            None => Err(io::Error::new(io::ErrorKind::BrokenPipe, "pty_in closed")),
        }
    }

    fn encode_win32_key_event(
        k: &KEY_EVENT_RECORD,
        pending_high_surrogate: &mut Option<u16>,
        out: &mut Vec<u8>,
    ) {
        if k.w_virtual_key_code == 0 && k.w_virtual_scan_code == 0 && k.dw_control_key_state == 0 {
            if k.b_key_down == 0 || k.unicode_char == 0 {
                return;
            }
            let u = k.unicode_char;
            let rc = k.w_repeat_count.max(1);
            if (0xD800..=0xDBFF).contains(&u) {
                *pending_high_surrogate = Some(u);
                return;
            }
            if (0xDC00..=0xDFFF).contains(&u) {
                if let Some(hi) = pending_high_surrogate.take() {
                    let cp = 0x10000 + (((hi as u32 - 0xD800) << 10) | (u as u32 - 0xDC00));
                    if let Some(ch) = char::from_u32(cp) {
                        let mut utf8 = [0u8; 4];
                        let bytes = ch.encode_utf8(&mut utf8).as_bytes();
                        for _ in 0..rc {
                            out.extend_from_slice(bytes);
                        }
                    }
                }
                return;
            }
            *pending_high_surrogate = None;
            if let Some(ch) = char::from_u32(u as u32) {
                let mut utf8 = [0u8; 4];
                let bytes = ch.encode_utf8(&mut utf8).as_bytes();
                for _ in 0..rc {
                    out.extend_from_slice(bytes);
                }
            }
            return;
        }

        *pending_high_surrogate = None;
        let kd = if k.b_key_down != 0 { 1 } else { 0 };
        let rc = k.w_repeat_count.max(1);
        let _ = write!(
            out,
            "\x1b[{};{};{};{};{};{}_",
            k.w_virtual_key_code,
            k.w_virtual_scan_code,
            k.unicode_char,
            kd,
            k.dw_control_key_state,
            rc
        );
    }

    fn encode_sgr_mouse_event(
        m: &MOUSE_EVENT_RECORD,
        prev_buttons: &mut DWORD,
        out: &mut Vec<u8>,
    ) {
        let col = (m.dw_mouse_position.x + 1).max(1);
        let row = (m.dw_mouse_position.y + 1).max(1);
        let mut mods: u32 = 0;
        if (m.dw_control_key_state & SHIFT_PRESSED) != 0 {
            mods |= 4;
        }
        if (m.dw_control_key_state & (LEFT_ALT_PRESSED | RIGHT_ALT_PRESSED)) != 0 {
            mods |= 8;
        }
        if (m.dw_control_key_state & (LEFT_CTRL_PRESSED | RIGHT_CTRL_PRESSED)) != 0 {
            mods |= 16;
        }

        if (m.dw_event_flags & MOUSE_WHEELED) != 0 {
            let delta = ((m.dw_button_state >> 16) as u16) as i16;
            let btn = if delta >= 0 { 64 } else { 65 };
            let _ = write!(out, "\x1b[<{};{};{}M", btn | mods, col, row);
            return;
        }
        if (m.dw_event_flags & MOUSE_HWHEELED) != 0 {
            let delta = ((m.dw_button_state >> 16) as u16) as i16;
            let btn = if delta >= 0 { 67 } else { 66 };
            let _ = write!(out, "\x1b[<{};{};{}M", btn | mods, col, row);
            return;
        }

        let cur = m.dw_button_state & 0x07;
        if (m.dw_event_flags & MOUSE_MOVED) != 0 {
            let btn = if (cur & 0x01) != 0 {
                32
            } else if (cur & 0x04) != 0 {
                33
            } else if (cur & 0x02) != 0 {
                34
            } else {
                35
            };
            let _ = write!(out, "\x1b[<{};{};{}M", btn | mods, col, row);
            *prev_buttons = cur;
            return;
        }

        let prev = *prev_buttons;
        let buttons = [(0x01u32, 0u32), (0x04u32, 1u32), (0x02u32, 2u32)];
        if (m.dw_event_flags & DOUBLE_CLICK) != 0 {
            for (mask, code) in buttons {
                if (cur & mask) != 0 {
                    let _ = write!(out, "\x1b[<{};{};{}M", code | mods, col, row);
                }
            }
            *prev_buttons = cur;
            return;
        }

        let changed = cur ^ prev;
        for (mask, code) in buttons {
            if (changed & mask) != 0 {
                let suffix = if (cur & mask) != 0 { 'M' } else { 'm' };
                let _ = write!(out, "\x1b[<{};{};{}{}", code | mods, col, row, suffix);
            }
        }
        *prev_buttons = cur;
    }

    /// True when more input is waiting, or arrives within `wait_ms`.
    fn more_input(h_in: HANDLE, wait_ms: DWORD) -> bool {
        let waiting = || {
            let mut events: DWORD = 0;
            unsafe { GetNumberOfConsoleInputEvents(h_in, &mut events) != 0 && events > 0 }
        };
        waiting()
            || (wait_ms > 0 && unsafe { WaitForSingleObject(h_in, wait_ms) } == 0 && waiting())
    }

    /// Length of an escape sequence at the end of `data` that has no last byte yet, else 0.
    fn open_escape_len(data: &[u8]) -> usize {
        let Some(esc) = data.iter().rposition(|&b| b == 0x1b) else {
            return 0;
        };
        let tail = &data[esc..];
        let open = match tail.get(1) {
            None => true,
            Some(b'[') => !tail[2..].iter().any(|b| (0x40..=0x7e).contains(b)),
            Some(b'O') => tail.len() == 2,
            Some(_) => false,
        };
        if open { tail.len() } else { 0 }
    }

    /// True when agy has nothing more to read right now.
    fn pipe_is_empty(pipe: HANDLE) -> bool {
        let mut waiting: DWORD = 0;
        let ok = unsafe {
            PeekNamedPipe(pipe, null_mut(), 0, null_mut(), &mut waiting, null_mut())
        };
        ok != 0 && waiting == 0
    }

    fn apply_resize(
        hpc_lock: &Mutex<Option<SendHpcon>>,
        resize_fn: ResizePseudoConsoleFn,
        filter_lock: &Mutex<VtFilter>,
        size: COORD,
    ) -> bool {
        if size.x <= 0 || size.y <= 0 {
            return false;
        }
        if let Ok(hpc_guard) = hpc_lock.lock() {
            if let Some(h) = *hpc_guard {
                let hr = unsafe { (resize_fn)(h.raw(), size) };
                if hr == 0 {
                    if let Ok(mut f) = filter_lock.lock() {
                        f.resize(size.x as usize, size.y as usize);
                    }
                    return true;
                }
            }
        }
        false
    }

    fn default_agy_exe() -> Option<String> {
        if let Some(env_cli) = env::var_os("AGY_CLI") {
            let p = PathBuf::from(env_cli);
            if p.is_file() {
                return Some(p.to_string_lossy().into_owned());
            }
        }
        let standard = PathBuf::from(r"D:\Apps\agy\agy.exe");
        if standard.is_file() {
            return Some(standard.to_string_lossy().into_owned());
        }
        None
    }

    fn env_truthy(name: &str) -> bool {
        env::var(name)
            .ok()
            .map(|v| {
                let t = v.trim().to_ascii_lowercase();
                matches!(t.as_str(), "1" | "true" | "yes" | "on")
            })
            .unwrap_or(false)
    }

    struct CliOpts {
        show_help: bool,
        show_version: bool,
        dump_vt: Option<PathBuf>,
        dump_out: Option<PathBuf>,
        dump_in: Option<PathBuf>,
        conpty_dll: Option<OsString>,
        flags: DWORD,
        cols: Option<u16>,
        rows: Option<u16>,
        timeout_ms: Option<u64>,
        send_stdin_file: Option<PathBuf>,
        send_delay_ms: u64,
        suppress_stdout: bool,
        raw_passthrough: bool,
        no_inline_code_strip: bool,
        no_prompt_bar: bool,
        keep_prompt_line: bool,
        theme_path: Option<PathBuf>,
        prompt_bg_override: Option<Rgb>,
        replay_in: Option<PathBuf>,
        command: Vec<String>,
    }

    fn parse_args() -> Result<CliOpts, String> {
        let mut args = env::args().skip(1);
        let env_prompt_bg = env::var("AGY_VT_PROMPT_BG")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .and_then(|v| Rgb::parse_hex(&v));
        let mut opts = CliOpts {
            show_help: false,
            show_version: false,
            dump_vt: None,
            dump_out: None,
            dump_in: None,
            conpty_dll: None,
            flags: 0,
            cols: None,
            rows: None,
            timeout_ms: None,
            send_stdin_file: None,
            send_delay_ms: 0,
            suppress_stdout: false,
            raw_passthrough: env_truthy("AGY_NO_VT"),
            no_inline_code_strip: false,
            no_prompt_bar: false,
            keep_prompt_line: env_truthy("AGY_VT_KEEP_LINE"),
            theme_path: None,
            prompt_bg_override: env_prompt_bg,
            replay_in: None,
            command: Vec::new(),
        };

        while let Some(arg) = args.next() {
            if arg == "--" {
                opts.command.extend(args);
                break;
            }
            match arg.as_str() {
                "-h" | "--help" => {
                    opts.show_help = true;
                    return Ok(opts);
                }
                "-V" | "--version" => {
                    opts.show_version = true;
                    return Ok(opts);
                }
                "--dump-vt" => {
                    opts.dump_vt = Some(PathBuf::from(
                        args.next().ok_or("--dump-vt requires a path")?,
                    ));
                }
                "--dump-out" => {
                    opts.dump_out = Some(PathBuf::from(
                        args.next().ok_or("--dump-out requires a path")?,
                    ));
                }
                "--dump-in" => {
                    opts.dump_in = Some(PathBuf::from(
                        args.next().ok_or("--dump-in requires a path")?,
                    ));
                }
                "--conpty-dll" => {
                    opts.conpty_dll = Some(OsString::from(
                        args.next().ok_or("--conpty-dll requires a path")?,
                    ));
                }
                "--flags" => {
                    let v = args.next().ok_or("--flags requires a number")?;
                    opts.flags = if let Some(hex) = v.strip_prefix("0x") {
                        u32::from_str_radix(hex, 16).map_err(|e| e.to_string())?
                    } else {
                        v.parse().map_err(|e: std::num::ParseIntError| e.to_string())?
                    };
                }
                "--cols" => {
                    opts.cols = Some(
                        args.next()
                            .ok_or("--cols requires a number")?
                            .parse()
                            .map_err(|e: std::num::ParseIntError| e.to_string())?,
                    );
                }
                "--rows" => {
                    opts.rows = Some(
                        args.next()
                            .ok_or("--rows requires a number")?
                            .parse()
                            .map_err(|e: std::num::ParseIntError| e.to_string())?,
                    );
                }
                "--timeout-ms" => {
                    opts.timeout_ms = Some(
                        args.next()
                            .ok_or("--timeout-ms requires a number")?
                            .parse()
                            .map_err(|e: std::num::ParseIntError| e.to_string())?,
                    );
                }
                "--send-stdin-file" => {
                    opts.send_stdin_file = Some(PathBuf::from(
                        args.next().ok_or("--send-stdin-file requires a path")?,
                    ));
                }
                "--send-delay-ms" => {
                    opts.send_delay_ms = args
                        .next()
                        .ok_or("--send-delay-ms requires a number")?
                        .parse()
                        .map_err(|e: std::num::ParseIntError| e.to_string())?;
                }
                "--theme" => {
                    opts.theme_path = Some(PathBuf::from(
                        args.next().ok_or("--theme requires a path")?,
                    ));
                }
                "--prompt-bg" => {
                    let hex = args.next().ok_or("--prompt-bg requires #RRGGBB")?;
                    opts.prompt_bg_override = Some(
                        Rgb::parse_hex(&hex).ok_or_else(|| format!("invalid hex color: {hex}"))?,
                    );
                }
                "--replay" => {
                    opts.replay_in = Some(PathBuf::from(
                        args.next().ok_or("--replay requires a path")?,
                    ));
                }
                "--raw" => opts.raw_passthrough = true,
                "--no-inline-code-strip" => opts.no_inline_code_strip = true,
                "--no-prompt-bar" => opts.no_prompt_bar = true,
                "--keep-prompt-line" => opts.keep_prompt_line = true,
                "--no-stdout" => opts.suppress_stdout = true,
                _ => {
                    opts.command.push(arg);
                    opts.command.extend(args);
                    break;
                }
            }
        }

        if opts.command.is_empty() && opts.replay_in.is_none() {
            if let Some(agy) = default_agy_exe() {
                opts.command.push(agy);
            } else {
                return Err("Usage: agy-vt [options] [-- <cmd> [args...]]".to_string());
            }
        } else if opts
            .command
            .first()
            .map(|a| a.starts_with('-'))
            .unwrap_or(false)
        {
            if let Some(agy) = default_agy_exe() {
                opts.command.insert(0, agy);
            }
        }
        Ok(opts)
    }

    pub fn run() -> i32 {
        let opts = match parse_args() {
            Ok(o) => o,
            Err(e) => {
                eprintln!("agy-vt: {e}");
                return 2;
            }
        };

        if opts.show_version {
            println!("agy-vt {}", env!("CARGO_PKG_VERSION"));
            return 0;
        }
        if opts.show_help {
            println!(
                "agy-vt {} — ConPTY VT filter for Antigravity CLI\n\
                 Usage: agy-vt [options] [-- <cmd> [args...]]\n\
                 Options:\n\
                   --prompt-bg <#RRGGBB>   Override sent-prompt bar background (env: AGY_VT_PROMPT_BG)\n\
                   --keep-prompt-line      Keep the horizontal line above sent prompts (env: AGY_VT_KEEP_LINE=1)\n\
                   --no-prompt-bar         Disable sent-prompt full-width shading\n\
                   --no-inline-code-strip  Keep Glamour's gray pill behind inline code\n\
                   --raw                   Pass VT bytes through unmodified (env: AGY_NO_VT=1)\n\
                   --theme <path>          Read theme colors from a specific JSON file\n\
                   --conpty-dll <path>     Override ConPTY DLL path (use `kernel32` for inbox ConPTY)\n\
                   --replay <file>         Filter a captured VT file offline (pair with --dump-out)",
                env!("CARGO_PKG_VERSION")
            );
            return 0;
        }

        if let Some(replay_path) = opts.replay_in.as_ref() {
            let data = match std::fs::read(replay_path) {
                Ok(d) => d,
                Err(e) => {
                    eprintln!("agy-vt: failed to read {:?}: {e}", replay_path);
                    return 1;
                }
            };
            let cols = opts.cols.unwrap_or(110) as usize;
            let rows = opts.rows.unwrap_or(36) as usize;
            let mut watcher = ThemeWatcher::new(opts.theme_path.clone(), opts.prompt_bg_override);
            let th = watcher.current().cloned();
            let mut f = VtFilter::new(cols, rows);
            f.strip_inline_code_bg = !opts.no_inline_code_strip;
            f.paint_prompt_bar = !opts.no_prompt_bar;
            f.hide_prompt_separator = !opts.keep_prompt_line;
            let mut out = Vec::with_capacity(data.len() + 4096);
            f.process(&data, th.as_ref(), &mut out);
            f.settle(th.as_ref(), &mut out);
            f.finish(&mut out);
            if let Some(out_path) = opts.dump_out.as_ref() {
                if let Err(e) = std::fs::write(out_path, &out) {
                    eprintln!("agy-vt: failed to write {:?}: {e}", out_path);
                    return 1;
                }
            } else {
                let _ = io::stdout().write_all(&out);
            }
            return 0;
        }

        let api = match ConPtyApi::load(opts.conpty_dll.as_deref()) {
            Ok(a) => a,
            Err(e) => {
                eprintln!("agy-vt: {e}");
                return 1;
            }
        };

        let h_stdin = unsafe { GetStdHandle(STD_INPUT_HANDLE) };
        let h_stdout = unsafe { GetStdHandle(STD_OUTPUT_HANDLE) };
        let is_console_in = is_console_handle(h_stdin);
        let is_console_out = query_console_size(h_stdout).is_some();

        let detected = query_console_size(h_stdout).unwrap_or(COORD { x: 120, y: 36 });
        let initial_size = COORD {
            x: opts.cols.map(|c| c as i16).unwrap_or(detected.x).max(1),
            y: opts.rows.map(|r| r as i16).unwrap_or(detected.y).max(1),
        };

        let mut pty_in_read: HANDLE = null_mut();
        let mut pty_in_write: HANDLE = null_mut();
        let mut pty_out_read: HANDLE = null_mut();
        let mut pty_out_write: HANDLE = null_mut();

        unsafe {
            if CreatePipe(&mut pty_in_read, &mut pty_in_write, null(), 0) == 0
                || CreatePipe(&mut pty_out_read, &mut pty_out_write, null(), 0) == 0
            {
                eprintln!("agy-vt: CreatePipe failed ({})", GetLastError());
                if !pty_in_read.is_null() { CloseHandle(pty_in_read); }
                if !pty_in_write.is_null() { CloseHandle(pty_in_write); }
                if !pty_out_read.is_null() { CloseHandle(pty_out_read); }
                if !pty_out_write.is_null() { CloseHandle(pty_out_write); }
                return 1;
            }
        }

        let mut hpc: HPCON = null_mut();
        let hr = unsafe {
            (api.create)(initial_size, pty_in_read, pty_out_write, opts.flags, &mut hpc)
        };
        if hr != 0 {
            eprintln!(
                "agy-vt: CreatePseudoConsole failed: HRESULT 0x{:08x} (flags=0x{:x})",
                hr as u32, opts.flags
            );
            unsafe {
                CloseHandle(pty_in_read);
                CloseHandle(pty_in_write);
                CloseHandle(pty_out_read);
                CloseHandle(pty_out_write);
            }
            return 1;
        }

        unsafe {
            CloseHandle(pty_in_read);
            CloseHandle(pty_out_write);
        }

        let mut attr_size: usize = 0;
        unsafe {
            InitializeProcThreadAttributeList(null_mut(), 1, 0, &mut attr_size);
        }
        let mut attr_buf = vec![0u8; attr_size];
        let attr_list = attr_buf.as_mut_ptr() as *mut c_void;

        unsafe {
            if InitializeProcThreadAttributeList(attr_list, 1, 0, &mut attr_size) == 0
                || UpdateProcThreadAttribute(
                    attr_list,
                    0,
                    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
                    hpc,
                    std::mem::size_of::<HPCON>(),
                    null_mut(),
                    null_mut(),
                ) == 0
            {
                eprintln!("agy-vt: ProcThreadAttribute setup failed ({})", GetLastError());
                DeleteProcThreadAttributeList(attr_list);
                CloseHandle(pty_in_write);
                (api.close)(hpc);
                CloseHandle(pty_out_read);
                return 1;
            }
        }

        let mut si_ex: STARTUPINFOEXW = unsafe { std::mem::zeroed() };
        si_ex.startup_info.cb = std::mem::size_of::<STARTUPINFOEXW>() as DWORD;
        si_ex.startup_info.dw_flags = STARTF_USESTDHANDLES;
        si_ex.lp_attribute_list = attr_list;

        let cmd_str = opts
            .command
            .iter()
            .map(|a| quote_win_arg(a))
            .collect::<Vec<_>>()
            .join(" ");
        let mut cmd_wide = to_wide_null(OsStr::new(&cmd_str));

        let mut pi: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
        let created = unsafe {
            CreateProcessW(
                null(),
                cmd_wide.as_mut_ptr(),
                null(),
                null(),
                0,
                EXTENDED_STARTUPINFO_PRESENT,
                null(),
                null(),
                &si_ex.startup_info as *const STARTUPINFOW,
                &mut pi,
            )
        };
        unsafe {
            DeleteProcThreadAttributeList(attr_list);
        }
        if created == 0 {
            eprintln!(
                "agy-vt: CreateProcessW failed ({}) for command: {}",
                unsafe { GetLastError() },
                cmd_str
            );
            unsafe {
                CloseHandle(pty_in_write);
                (api.close)(hpc);
                CloseHandle(pty_out_read);
            }
            return 1;
        }
        unsafe {
            CloseHandle(pi.h_thread);
        }

        let _console_guard = if is_console_out && !opts.suppress_stdout {
            Some(ConsoleModeGuard::enable_raw_console(h_stdin, h_stdout))
        } else {
            None
        };

        let stop = Arc::new(AtomicBool::new(false));
        let mut vt_filter = VtFilter::new(initial_size.x as usize, initial_size.y as usize);
        vt_filter.strip_inline_code_bg = !opts.no_inline_code_strip;
        vt_filter.paint_prompt_bar = !opts.no_prompt_bar;
        vt_filter.hide_prompt_separator = !opts.keep_prompt_line;
        vt_filter.strip_conpty_host_seqs = !opts.raw_passthrough;
        let shared_filter = Arc::new(Mutex::new(vt_filter));
        let pty_in_lock = Arc::new(Mutex::new(Some(SendHandle(pty_in_write))));
        let hpc_lock = Arc::new(Mutex::new(Some(SendHpcon(hpc))));

        let dump_vt_file = opts.dump_vt.as_ref().map(|p| {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(p)
                .expect("failed to open --dump-vt file")
        });
        let dump_out_file = opts.dump_out.as_ref().map(|p| {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(p)
                .expect("failed to open --dump-out file")
        });
        let suppress_stdout = opts.suppress_stdout;
        let raw_passthrough = opts.raw_passthrough;
        let out_read_handle = SendHandle(pty_out_read);
        let pty_in_for_da1 = pty_in_lock.clone();
        let stdout_handle = SendHandle(h_stdout);
        let filter_out = shared_filter.clone();
        let theme_path = opts.theme_path.clone();
        let prompt_bg_override = opts.prompt_bg_override;

        let out_thread = thread::spawn(move || {
            let mut dump_vt = dump_vt_file;
            let mut dump_out = dump_out_file;
            let mut watcher = ThemeWatcher::new(theme_path, prompt_bg_override);
            let mut buf = vec![0u8; 16384];
            let mut filtered = Vec::with_capacity(32768);
            loop {
                let mut n: DWORD = 0;
                let ok = unsafe {
                    ReadFile(
                        out_read_handle.raw(),
                        buf.as_mut_ptr(),
                        buf.len() as DWORD,
                        &mut n,
                        null_mut(),
                    )
                };
                if ok == 0 || n == 0 {
                    break;
                }
                let chunk = &buf[..n as usize];
                if let Some(f) = dump_vt.as_mut() {
                    let _ = f.write_all(chunk);
                }

                let mut need_da1_reply = false;
                let to_emit: &[u8] = if raw_passthrough {
                    chunk
                } else {
                    filtered.clear();
                    let current_theme = watcher.current().cloned();
                    if let Ok(mut guard) = filter_out.lock() {
                        guard.process(chunk, current_theme.as_ref(), &mut filtered);
                        if pipe_is_empty(out_read_handle.raw()) {
                            guard.settle(current_theme.as_ref(), &mut filtered);
                        }
                        if guard.saw_da1_query {
                            guard.saw_da1_query = false;
                            need_da1_reply = true;
                        }
                    }
                    &filtered
                };
                if need_da1_reply {
                    let _ = write_locked_pty_in(&pty_in_for_da1, b"\x1b[?61;4c");
                }

                if !to_emit.is_empty() {
                    if let Some(f) = dump_out.as_mut() {
                        let _ = f.write_all(to_emit);
                    }
                    if !suppress_stdout {
                        let _ = write_all_handle(stdout_handle.raw(), to_emit);
                    }
                }
            }
            if !raw_passthrough {
                filtered.clear();
                if let Ok(mut guard) = filter_out.lock() {
                    guard.finish(&mut filtered);
                }
                if !filtered.is_empty() {
                    if let Some(f) = dump_out.as_mut() {
                        let _ = f.write_all(&filtered);
                    }
                    if !suppress_stdout {
                        let _ = write_all_handle(stdout_handle.raw(), &filtered);
                    }
                }
            }
            if let Some(f) = dump_vt.as_mut() {
                let _ = f.flush();
            }
            if let Some(f) = dump_out.as_mut() {
                let _ = f.flush();
            }
        });

        let in_write_lock = pty_in_lock.clone();
        let stdin_handle = SendHandle(h_stdin);
        let dump_in_path = opts.dump_in.clone();
        let stop_in = stop.clone();
        let hpc_in = hpc_lock.clone();
        let resize_fn_in = api.resize;
        let out_h_in = SendHandle(h_stdout);
        let filter_in = shared_filter.clone();

        if let Some(script_path) = opts.send_stdin_file.clone() {
            let delay = opts.send_delay_ms;
            thread::spawn(move || {
                if delay > 0 {
                    thread::sleep(Duration::from_millis(delay));
                }
                if let Ok(mut f) = File::open(script_path) {
                    let mut data = Vec::new();
                    if f.read_to_end(&mut data).is_ok() && !data.is_empty() {
                        let _ = write_locked_pty_in(&in_write_lock, &data);
                    }
                }
            });
        } else if !opts.suppress_stdout && is_console_in {
            thread::spawn(move || {
                let mut dump_in = dump_in_path.map(|p| {
                    OpenOptions::new()
                        .create(true)
                        .write(true)
                        .truncate(true)
                        .open(p)
                        .expect("failed to open --dump-in file")
                });
                let mut records: [INPUT_RECORD; 64] = unsafe { std::mem::zeroed() };
                let mut encoded = Vec::with_capacity(1024);
                let mut prev_buttons: DWORD = 0;
                let mut pending_hi_surrogate: Option<u16> = None;
                let mut last_size = initial_size;

                while !stop_in.load(Ordering::Relaxed) {
                    let mut count: DWORD = 0;
                    let ok = unsafe {
                        ReadConsoleInputW(
                            stdin_handle.raw(),
                            records.as_mut_ptr(),
                            records.len() as DWORD,
                            &mut count,
                        )
                    };
                    if ok == 0 || count == 0 {
                        break;
                    }
                    for rec in &records[..count as usize] {
                        unsafe {
                            match rec.event_type {
                                KEY_EVENT => {
                                    encode_win32_key_event(
                                        &rec.event.key_event,
                                        &mut pending_hi_surrogate,
                                        &mut encoded,
                                    );
                                }
                                MOUSE_EVENT => {
                                    encode_sgr_mouse_event(
                                        &rec.event.mouse_event,
                                        &mut prev_buttons,
                                        &mut encoded,
                                    );
                                }
                                WINDOW_BUFFER_SIZE_EVENT => {
                                    let cur = query_console_size(out_h_in.raw())
                                        .unwrap_or(rec.event.window_buffer_size_event.dw_size);
                                    if cur.x > 0 && cur.y > 0 && cur != last_size {
                                        if apply_resize(&hpc_in, resize_fn_in, &filter_in, cur) {
                                            last_size = cur;
                                        }
                                    }
                                }
                                FOCUS_EVENT => {
                                    if rec.event.focus_event.b_set_focus != 0 {
                                        encoded.extend_from_slice(b"\x1b[I");
                                    } else {
                                        encoded.extend_from_slice(b"\x1b[O");
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                    // A paste comes in many reads. Send it in large pieces and never cut an escape
                    // sequence: agy would take a lone ESC for the Esc key.
                    let open = open_escape_len(&encoded);
                    let wait_ms = if open > 0 { ESCAPE_WAIT_MS } else { 0 };
                    let more = more_input(stdin_handle.raw(), wait_ms);
                    if more && encoded.len() < MAX_INPUT_CHUNK {
                        continue;
                    }
                    let ready = encoded.len() - if more { open } else { 0 };
                    if ready > 0 {
                        if let Some(f) = dump_in.as_mut() {
                            let _ = f.write_all(&encoded[..ready]);
                            let _ = f.flush();
                        }
                        if write_locked_pty_in(&in_write_lock, &encoded[..ready]).is_err() {
                            break;
                        }
                        encoded.drain(..ready);
                    }
                }
            });
        } else if !opts.suppress_stdout {
            thread::spawn(move || {
                let mut dump_in = dump_in_path.map(|p| {
                    OpenOptions::new()
                        .create(true)
                        .write(true)
                        .truncate(true)
                        .open(p)
                        .expect("failed to open --dump-in file")
                });
                let mut buf = [0u8; 4096];
                while !stop_in.load(Ordering::Relaxed) {
                    let mut n: DWORD = 0;
                    let ok = unsafe {
                        ReadFile(
                            stdin_handle.raw(),
                            buf.as_mut_ptr(),
                            buf.len() as DWORD,
                            &mut n,
                            null_mut(),
                        )
                    };
                    if ok == 0 || n == 0 {
                        break;
                    }
                    let chunk = &buf[..n as usize];
                    if let Some(f) = dump_in.as_mut() {
                        let _ = f.write_all(chunk);
                        let _ = f.flush();
                    }
                    if write_locked_pty_in(&in_write_lock, chunk).is_err() {
                        break;
                    }
                }
            });
        }

        let resize_thread = if is_console_out && !opts.suppress_stdout {
            let stop_r = stop.clone();
            let hpc_r = hpc_lock.clone();
            let resize_fn = api.resize;
            let out_h = SendHandle(h_stdout);
            let filter_r = shared_filter.clone();
            Some(thread::spawn(move || {
                let mut last = initial_size;
                while !stop_r.load(Ordering::Relaxed) {
                    thread::sleep(Duration::from_millis(80));
                    if stop_r.load(Ordering::Relaxed) {
                        break;
                    }
                    if let Some(cur) = query_console_size(out_h.raw()) {
                        if cur != last {
                            if apply_resize(&hpc_r, resize_fn, &filter_r, cur) {
                                last = cur;
                            }
                        }
                    }
                }
            }))
        } else {
            None
        };

        let wait_ms = opts
            .timeout_ms
            .map(|ms| ms.min(DWORD::MAX as u64) as DWORD)
            .unwrap_or(INFINITE);
        let wait_res = unsafe { WaitForSingleObject(pi.h_process, wait_ms) };
        let mut exit_code: DWORD = 0;
        if wait_res == 0 {
            unsafe {
                GetExitCodeProcess(pi.h_process, &mut exit_code);
            }
        } else {
            unsafe {
                TerminateProcess(pi.h_process, 124);
                WaitForSingleObject(pi.h_process, 2000);
            }
            exit_code = 124;
        }

        stop.store(true, Ordering::Relaxed);
        unsafe {
            if h_stdin != INVALID_HANDLE_VALUE && !h_stdin.is_null() {
                CancelIoEx(h_stdin, null_mut());
            }
        }

        if let Ok(mut guard) = pty_in_lock.lock() {
            if let Some(h) = guard.take() {
                unsafe {
                    CloseHandle(h.raw());
                }
            }
        }

        if let Ok(mut guard) = hpc_lock.lock() {
            if let Some(h) = guard.take() {
                unsafe {
                    (api.close)(h.raw());
                }
            }
        }

        let _ = out_thread.join();
        if let Some(rt) = resize_thread {
            let _ = rt.join();
        }
        unsafe {
            CloseHandle(pty_out_read);
            CloseHandle(pi.h_process);
        }
        drop(_console_guard);

        exit_code as i32
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn encodes_non_ascii_and_surrogate_pair_on_vk0_path() {
            let mut pending = None;
            let mut out = Vec::new();
            let k_e = KEY_EVENT_RECORD {
                b_key_down: 1,
                w_repeat_count: 1,
                w_virtual_key_code: 0,
                w_virtual_scan_code: 0,
                unicode_char: 0x00E9,
                dw_control_key_state: 0,
            };
            encode_win32_key_event(&k_e, &mut pending, &mut out);
            let k_hi = KEY_EVENT_RECORD {
                unicode_char: 0xD83D,
                ..k_e
            };
            let k_lo = KEY_EVENT_RECORD {
                unicode_char: 0xDE80,
                ..k_e
            };
            encode_win32_key_event(&k_hi, &mut pending, &mut out);
            encode_win32_key_event(&k_lo, &mut pending, &mut out);
            assert_eq!(String::from_utf8(out).unwrap(), "é🚀");
        }

        #[test]
        fn finds_an_escape_sequence_that_is_still_open() {
            for (input, open) in [
                ("", 0),
                ("abc", 0),
                ("abc\x1b", 1),
                ("abc\x1b[", 2),
                ("abc\x1b[201", 5),
                ("abc\x1b[201~", 0),
                ("\x1b[200~text", 0),
                ("\x1bO", 2),
                ("\x1bOA", 0),
                ("\x1bb", 0),
                ("\x1b[A\x1b", 1),
            ] {
                assert_eq!(open_escape_len(input.as_bytes()), open, "{input:?}");
            }
        }
    }
}

#[cfg(windows)]
fn main() {
    std::process::exit(win::run());
}
