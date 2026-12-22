use std::cell::RefCell;
use std::ffi::c_void;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Sender};
use std::thread;
use std::time::Duration;

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{
    GetLastError, GlobalFree, SetLastError, ERROR_SUCCESS, HANDLE, HGLOBAL, HINSTANCE, HWND,
    LPARAM, LRESULT, WPARAM,
};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData,
    GetClipboardSequenceNumber, OpenClipboard, RegisterClipboardFormatW,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Memory::{
    GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW, KillTimer,
    PostMessageW, PostQuitMessage, RegisterClassW, SetTimer, TranslateMessage, UnregisterClassW,
    MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP, WM_DESTROY, WM_DESTROYCLIPBOARD,
    WM_RENDERALLFORMATS, WM_RENDERFORMAT, WM_TIMER, WNDCLASSW, WNDCLASS_STYLES,
};

use super::{global_clipboard_lock, ClipboardWriteOptions, SafePasteError};

const CF_TEXT: u32 = 1;
const CF_BITMAP: u32 = 2;
const CF_METAFILEPICT: u32 = 3;
const CF_SYLK: u32 = 4;
const CF_DIF: u32 = 5;
const CF_OEMTEXT: u32 = 7;
const CF_DIB: u32 = 8;
const CF_PALETTE: u32 = 9;
const CF_PENDATA: u32 = 10;
const CF_RIFF: u32 = 11;
const CF_WAVE: u32 = 12;
const CF_UNICODETEXT: u32 = 13;
const CF_ENHMETAFILE: u32 = 14;
const CF_HDROP: u32 = 15;
const CF_LOCALE: u32 = 16;
const CF_DIBV5: u32 = 17;
const CF_DSP_MIN: u32 = 0x0080;
const CF_DSP_MAX: u32 = 0x008F;
const CF_PRIVATEFIRST: u32 = 0x0200;
const CF_PRIVATELAST: u32 = 0x02FF;
const CF_GDIOBJFIRST: u32 = 0x0300;
const CF_GDIOBJLAST: u32 = 0x03FF;

const MAX_SNAPSHOT_FORMAT_BYTES: usize = 32 * 1024 * 1024;
const OPEN_CLIPBOARD_ATTEMPTS: usize = 20;
const OPEN_CLIPBOARD_RETRY_DELAY: Duration = Duration::from_millis(5);
const RESTORE_RETRY_ATTEMPTS: usize = 2;
const RESTORE_RETRY_DELAY: Duration = Duration::from_millis(20);
const WORKER_EXIT_TIMEOUT: Duration = Duration::from_secs(5);

const TIMER_READ_TIMEOUT: usize = 1;
const TIMER_SETTLE: usize = 2;
const READ_TIMEOUT_MILLIS: u32 = 2000;
const SETTLE_MILLIS: u32 = 120;

const WM_APP_KEYS_SENT: u32 = WM_APP + 1;
const WM_APP_ABORT: u32 = WM_APP + 2;

static NEXT_CLASS_ID: AtomicU32 = AtomicU32::new(0);

#[link(name = "user32")]
extern "system" {
    #[link_name = "SetClipboardData"]
    fn raw_set_clipboard_data(uformat: u32, hmem: *mut c_void) -> *mut c_void;
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SavedClipboardFormat {
    format: u32,
    data: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowsClipboardSnapshot {
    sequence_number: u32,
    formats: Vec<SavedClipboardFormat>,
    exclusion_markers: [Option<Vec<u8>>; 3],
    unsupported_formats: Vec<u32>,
}

impl WindowsClipboardSnapshot {
    pub(crate) fn capture() -> Result<Self, SafePasteError> {
        let _guard = ClipboardOpenGuard::open_with_retry(None).map_err(|message| {
            SafePasteError::SnapshotFailed(format!("OpenClipboard failed: {message}"))
        })?;
        unsafe { capture_open_clipboard() }
    }

    pub(crate) fn sequence_number(&self) -> u32 {
        self.sequence_number
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.formats.is_empty() && self.unsupported_formats.is_empty()
    }

    fn has_only_unsupported_formats(&self) -> bool {
        self.formats.is_empty() && !self.unsupported_formats.is_empty()
    }

    fn ensure_restorable(&self) -> Result<(), SafePasteError> {
        if self.has_only_unsupported_formats() {
            return Err(SafePasteError::SnapshotFailed(format!(
                "clipboard contains only formats that cannot be snapshotted: {}",
                format_unsupported_ids(&self.unsupported_formats)
            )));
        }
        Ok(())
    }
}

fn format_unsupported_ids(formats: &[u32]) -> String {
    formats
        .iter()
        .map(|format| format!("{format:#x}"))
        .collect::<Vec<_>>()
        .join(", ")
}

unsafe fn capture_open_clipboard() -> Result<WindowsClipboardSnapshot, SafePasteError> {
    let marker_formats = exclusion_marker_format_ids();
    let mut formats = Vec::new();
    let mut exclusion_markers: [Option<Vec<u8>>; 3] = [None, None, None];
    let mut unsupported_formats = Vec::new();
    let mut format = EnumClipboardFormats(0);
    while format != 0 {
        if let Some(index) = marker_format_index(format, &marker_formats) {
            let data = read_format_bytes(format).map_err(|err| {
                SafePasteError::SnapshotFailed(format!(
                    "failed to read clipboard exclusion marker {format}: {err}"
                ))
            })?;
            exclusion_markers[index] = Some(data);
        } else if should_snapshot_format(format) {
            let data = read_format_bytes(format).map_err(SafePasteError::SnapshotFailed)?;
            formats.push(SavedClipboardFormat { format, data });
        } else {
            unsupported_formats.push(format);
        }
        format = EnumClipboardFormats(format);
    }
    let sequence_number = GetClipboardSequenceNumber();
    Ok(WindowsClipboardSnapshot {
        sequence_number,
        formats,
        exclusion_markers,
        unsupported_formats,
    })
}

fn marker_restore_entries<'a>(
    marker_formats: &[u32; 3],
    exclusion_markers: &'a [Option<Vec<u8>>; 3],
) -> Vec<(u32, &'a [u8])> {
    marker_formats
        .iter()
        .zip(exclusion_markers.iter())
        .filter_map(|(format, data)| data.as_deref().map(|data| (*format, data)))
        .collect()
}

unsafe fn read_format_bytes(format: u32) -> Result<Vec<u8>, String> {
    let handle = GetClipboardData(format)
        .map_err(|err| format!("GetClipboardData({format}) failed: {err}"))?;
    let hglobal = HGLOBAL(handle.0);
    let size = GlobalSize(hglobal);
    if !is_snapshot_size_within_limit(size) {
        let reason = if size == 0 {
            "reported zero-size data".to_string()
        } else {
            format!(
                "exceeds snapshot limit of {} bytes (actual {size} bytes)",
                MAX_SNAPSHOT_FORMAT_BYTES
            )
        };
        return Err(format!("clipboard format {format} {reason}"));
    }
    let ptr = GlobalLock(hglobal);
    if ptr.is_null() {
        return Err(format!("GlobalLock failed for clipboard format {format}"));
    }
    let data = std::slice::from_raw_parts(ptr as *const u8, size).to_vec();
    let _ = GlobalUnlock(hglobal);
    Ok(data)
}

fn should_snapshot_format(format: u32) -> bool {
    if format == 0 {
        return false;
    }
    if matches!(
        format,
        CF_BITMAP | CF_METAFILEPICT | CF_PALETTE | CF_PENDATA | CF_ENHMETAFILE
    ) {
        return false;
    }
    if (CF_DSP_MIN..=CF_DSP_MAX).contains(&format) {
        return false;
    }
    if (CF_PRIVATEFIRST..=CF_PRIVATELAST).contains(&format) {
        return false;
    }
    if (CF_GDIOBJFIRST..=CF_GDIOBJLAST).contains(&format) {
        return false;
    }
    true
}

fn is_snapshot_size_within_limit(size: usize) -> bool {
    size > 0 && size <= MAX_SNAPSHOT_FORMAT_BYTES
}

fn encode_utf16_null_terminated(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn utf16_bytes(wide: &[u16]) -> &[u8] {
    unsafe { std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2) }
}

unsafe fn set_clipboard_data(uformat: u32, hmem: Option<HANDLE>) -> Result<HANDLE, u32> {
    SetLastError(ERROR_SUCCESS);
    let raw_handle = hmem.map(|handle| handle.0).unwrap_or(std::ptr::null_mut());
    let result = raw_set_clipboard_data(uformat, raw_handle);
    let last_error = GetLastError().0;
    match hmem {
        Some(_) => {
            if result.is_null() {
                Err(last_error)
            } else {
                Ok(HANDLE(result))
            }
        }
        None => {
            if result.is_null() && last_error != 0 {
                Err(last_error)
            } else {
                Ok(HANDLE(result))
            }
        }
    }
}

fn allocate_global_bytes(data: &[u8]) -> Result<HGLOBAL, String> {
    let alloc_len = data.len().max(1);
    let hglobal = unsafe { GlobalAlloc(GMEM_MOVEABLE, alloc_len) }
        .map_err(|err| format!("GlobalAlloc failed: {err}"))?;
    if data.is_empty() {
        return Ok(hglobal);
    }
    unsafe {
        let ptr = GlobalLock(hglobal);
        if ptr.is_null() {
            let _ = GlobalFree(Some(hglobal));
            return Err("GlobalLock failed".to_string());
        }
        std::ptr::copy_nonoverlapping(data.as_ptr(), ptr as *mut u8, data.len());
        let _ = GlobalUnlock(hglobal);
    }
    Ok(hglobal)
}

fn write_clipboard_bytes(format: u32, data: &[u8]) -> Result<(), String> {
    let hglobal = allocate_global_bytes(data)?;
    match unsafe { set_clipboard_data(format, Some(HANDLE(hglobal.0))) } {
        Ok(_) => Ok(()),
        Err(code) => {
            unsafe {
                let _ = GlobalFree(Some(hglobal));
            }
            Err(format!(
                "SetClipboardData({format}) failed with Win32 error {code}"
            ))
        }
    }
}

fn write_registered_dword_format(name: PCWSTR, value: u32) -> Result<(), String> {
    let format = unsafe { RegisterClipboardFormatW(name) };
    if format == 0 {
        return Err("RegisterClipboardFormatW failed".to_string());
    }
    write_clipboard_bytes(format, &value.to_ne_bytes())
}

fn write_exclusion_markers() -> Result<(), String> {
    write_registered_dword_format(w!("CanIncludeInClipboardHistory"), 0)?;
    write_registered_dword_format(w!("CanUploadToCloudClipboard"), 0)?;
    write_registered_dword_format(w!("ExcludeClipboardContentFromMonitorProcessing"), 1)?;
    Ok(())
}

unsafe fn exclusion_marker_format_ids() -> [u32; 3] {
    [
        RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory")),
        RegisterClipboardFormatW(w!("CanUploadToCloudClipboard")),
        RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing")),
    ]
}

fn marker_format_index(format: u32, marker_formats: &[u32; 3]) -> Option<usize> {
    if format == 0 {
        return None;
    }
    marker_formats
        .iter()
        .position(|marker| *marker != 0 && *marker == format)
}

struct ClipboardOpenGuard;

impl ClipboardOpenGuard {
    fn open_with_retry(owner: Option<HWND>) -> Result<Self, String> {
        open_clipboard_with_retry(owner)?;
        Ok(Self)
    }

    fn open_direct(owner: Option<HWND>) -> Option<Self> {
        unsafe { OpenClipboard(owner).ok().map(|_| Self) }
    }
}

impl Drop for ClipboardOpenGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseClipboard();
        }
    }
}

fn open_clipboard_with_retry(owner: Option<HWND>) -> Result<(), String> {
    let mut last_error = None;
    for attempt in 0..OPEN_CLIPBOARD_ATTEMPTS {
        match unsafe { OpenClipboard(owner) } {
            Ok(()) => return Ok(()),
            Err(err) => {
                last_error = Some(err.to_string());
                if attempt + 1 < OPEN_CLIPBOARD_ATTEMPTS {
                    thread::sleep(OPEN_CLIPBOARD_RETRY_DELAY);
                }
            }
        }
    }
    Err(last_error.unwrap_or_else(|| "unknown error".to_string()))
}

enum ClearOutcome {
    Cleared,
    ClipboardModified,
    Failed(String),
}

fn clear_clipboard_if_sequence(expected_sequence: u32) -> ClearOutcome {
    let _guard = match ClipboardOpenGuard::open_with_retry(None) {
        Ok(guard) => guard,
        Err(err) => return ClearOutcome::Failed(format!("failed to open clipboard: {err}")),
    };
    unsafe {
        if GetClipboardSequenceNumber() != expected_sequence {
            return ClearOutcome::ClipboardModified;
        }
        match EmptyClipboard() {
            Ok(()) => ClearOutcome::Cleared,
            Err(err) => ClearOutcome::Failed(format!("EmptyClipboard failed: {err}")),
        }
    }
}

pub fn copy_text_with_options(text: &str, options: ClipboardWriteOptions) -> Result<(), String> {
    let _guard = global_clipboard_lock();
    let _clipboard = ClipboardOpenGuard::open_with_retry(None)
        .map_err(|err| format!("failed to open clipboard: {err}"))?;
    let text_wide = encode_utf16_null_terminated(text);
    unsafe {
        EmptyClipboard().map_err(|err| format!("failed to empty clipboard: {err}"))?;
    }
    write_clipboard_bytes(CF_UNICODETEXT, utf16_bytes(&text_wide))?;
    if options.exclude_from_history {
        if let Err(err) = write_exclusion_markers() {
            return match unsafe { EmptyClipboard() } {
                Ok(()) => Err(err),
                Err(clear_err) => Err(format!(
                    "{err}; rollback EmptyClipboard failed: {clear_err}"
                )),
            };
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PastePhase {
    Armed,
    WaitingRead,
    Settling,
    Finished,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PasteOutcome {
    Continue,
    StartTimeoutTimer,
    RestartSettleTimer,
    FinishOk,
    FinishTimeout,
    FinishClipboardLost,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PasteState {
    phase: PastePhase,
    rendered: bool,
    keys_sent: bool,
}

impl PasteState {
    pub(crate) fn new() -> Self {
        Self {
            phase: PastePhase::Armed,
            rendered: false,
            keys_sent: false,
        }
    }

    pub(crate) fn on_keys_sent(&mut self) -> PasteOutcome {
        if self.phase == PastePhase::Finished || self.keys_sent {
            return PasteOutcome::Continue;
        }
        self.keys_sent = true;
        if self.rendered {
            self.phase = PastePhase::Settling;
            PasteOutcome::RestartSettleTimer
        } else if self.phase == PastePhase::Armed {
            self.phase = PastePhase::WaitingRead;
            PasteOutcome::StartTimeoutTimer
        } else {
            PasteOutcome::Continue
        }
    }

    pub(crate) fn on_render(&mut self) -> PasteOutcome {
        if self.phase == PastePhase::Finished {
            return PasteOutcome::Continue;
        }
        self.rendered = true;
        if self.keys_sent {
            self.phase = PastePhase::Settling;
            PasteOutcome::RestartSettleTimer
        } else {
            PasteOutcome::Continue
        }
    }

    pub(crate) fn on_timeout_elapsed(&mut self) -> PasteOutcome {
        if self.phase == PastePhase::WaitingRead && !self.rendered {
            self.phase = PastePhase::Finished;
            PasteOutcome::FinishTimeout
        } else {
            PasteOutcome::Continue
        }
    }

    pub(crate) fn on_settle_elapsed(&mut self) -> PasteOutcome {
        if self.phase == PastePhase::Settling {
            self.phase = PastePhase::Finished;
            PasteOutcome::FinishOk
        } else {
            PasteOutcome::Continue
        }
    }

    pub(crate) fn on_clipboard_destroyed(&mut self) -> PasteOutcome {
        if self.phase == PastePhase::Finished {
            return PasteOutcome::Continue;
        }
        self.phase = PastePhase::Finished;
        if self.rendered && self.keys_sent {
            PasteOutcome::FinishOk
        } else {
            PasteOutcome::FinishClipboardLost
        }
    }

    pub(crate) fn force_finish(&mut self) {
        self.phase = PastePhase::Finished;
    }
}

fn should_restore_snapshot(current_sequence: u32, expected_sequence: u32) -> bool {
    current_sequence == expected_sequence
}

struct OwnerState {
    text_wide: Vec<u16>,
    snapshot: Option<WindowsClipboardSnapshot>,
    expected_seq: u32,
    paste: PasteState,
    finished: bool,
    restoring: bool,
    done_tx: Option<Sender<Result<(), SafePasteError>>>,
}

thread_local! {
    static OWNER_STATE: RefCell<Option<OwnerState>> = const { RefCell::new(None) };
}

fn with_state_mut<R>(f: impl FnOnce(&mut OwnerState) -> R) -> Option<R> {
    OWNER_STATE.with(|slot| slot.borrow_mut().as_mut().map(f))
}

struct ReadyInfo {
    hwnd: isize,
}

pub fn safe_paste_with_fn<F>(
    text: &str,
    options: ClipboardWriteOptions,
    send_paste_keys: F,
) -> Result<(), SafePasteError>
where
    F: FnOnce() -> Result<(), String>,
{
    let _guard = global_clipboard_lock();
    let snapshot = WindowsClipboardSnapshot::capture()?;
    snapshot.ensure_restorable()?;
    let text_wide = encode_utf16_null_terminated(text);
    let exclude_from_history = options.exclude_from_history;

    let (ready_tx, ready_rx) = mpsc::channel::<Result<ReadyInfo, SafePasteError>>();
    let (done_tx, done_rx) = mpsc::channel::<Result<(), SafePasteError>>();

    let worker = thread::Builder::new()
        .name("voquill-clipboard-owner".to_string())
        .spawn(move || {
            run_owner_thread(text_wide, snapshot, exclude_from_history, ready_tx, done_tx);
        })
        .map_err(|err| {
            SafePasteError::Unknown(format!("failed to spawn clipboard thread: {err}"))
        })?;

    let hwnd = match ready_rx.recv() {
        Ok(Ok(info)) => HWND(info.hwnd as *mut c_void),
        Ok(Err(err)) => {
            let _ = worker.join();
            return Err(err);
        }
        Err(_) => {
            let _ = worker.join();
            return Err(SafePasteError::Unknown(
                "clipboard owner thread exited before ready".to_string(),
            ));
        }
    };

    if send_paste_keys().is_err() {
        let _ = unsafe { PostMessageW(Some(hwnd), WM_APP_ABORT, WPARAM(0), LPARAM(0)) };
        let worker_result = await_worker_exit(&done_rx);
        if worker_result.is_some() {
            let _ = worker.join();
        }
        return Err(prefer_restore_failure(
            SafePasteError::PasteKeystrokeFailed,
            &worker_result,
        ));
    }

    if let Err(err) = unsafe { PostMessageW(Some(hwnd), WM_APP_KEYS_SENT, WPARAM(0), LPARAM(0)) } {
        let _ = unsafe { PostMessageW(Some(hwnd), WM_APP_ABORT, WPARAM(0), LPARAM(0)) };
        let worker_result = await_worker_exit(&done_rx);
        if worker_result.is_some() {
            let _ = worker.join();
        }
        return Err(prefer_restore_failure(
            SafePasteError::Unknown(format!("failed to signal clipboard owner thread: {err}")),
            &worker_result,
        ));
    }

    let result = match done_rx.recv() {
        Ok(result) => result,
        Err(_) => Err(SafePasteError::Unknown(
            "clipboard owner thread ended unexpectedly".to_string(),
        )),
    };
    let _ = worker.join();
    result
}

fn await_worker_exit(
    done_rx: &mpsc::Receiver<Result<(), SafePasteError>>,
) -> Option<Result<(), SafePasteError>> {
    match done_rx.recv_timeout(WORKER_EXIT_TIMEOUT) {
        Ok(result) => Some(result),
        Err(mpsc::RecvTimeoutError::Disconnected) => Some(Err(SafePasteError::Unknown(
            "clipboard owner thread ended unexpectedly".to_string(),
        ))),
        Err(mpsc::RecvTimeoutError::Timeout) => None,
    }
}

fn prefer_restore_failure(
    primary: SafePasteError,
    worker_result: &Option<Result<(), SafePasteError>>,
) -> SafePasteError {
    match worker_result {
        Some(Err(SafePasteError::RestoreFailed(detail))) => {
            SafePasteError::RestoreFailed(format!("{detail}; {primary}"))
        }
        Some(Err(err)) if *err != primary => {
            SafePasteError::Unknown(format!("{primary}; clipboard owner thread failed: {err}"))
        }
        _ => primary,
    }
}

fn run_owner_thread(
    text_wide: Vec<u16>,
    snapshot: WindowsClipboardSnapshot,
    exclude_from_history: bool,
    ready_tx: Sender<Result<ReadyInfo, SafePasteError>>,
    done_tx: Sender<Result<(), SafePasteError>>,
) {
    let class_name_wide = unique_class_name_wide();
    let hinstance = match unsafe { GetModuleHandleW(None) } {
        Ok(module) => HINSTANCE(module.0),
        Err(err) => {
            let _ = ready_tx.send(Err(SafePasteError::Unknown(format!(
                "GetModuleHandleW failed: {err}"
            ))));
            return;
        }
    };

    let wndclass = WNDCLASSW {
        style: WNDCLASS_STYLES(0),
        lpfnWndProc: Some(clipboard_owner_wndproc),
        hInstance: hinstance,
        lpszClassName: PCWSTR(class_name_wide.as_ptr()),
        ..Default::default()
    };
    if unsafe { RegisterClassW(&wndclass) } == 0 {
        let code = unsafe { GetLastError().0 };
        let _ = ready_tx.send(Err(SafePasteError::Unknown(format!(
            "RegisterClassW failed with Win32 error {code}"
        ))));
        return;
    }

    let hwnd = match unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE(0),
            PCWSTR(class_name_wide.as_ptr()),
            w!("VoquillClipboardOwner"),
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            Some(windows::Win32::UI::WindowsAndMessaging::HWND_MESSAGE),
            None,
            Some(hinstance),
            None,
        )
    } {
        Ok(hwnd) => hwnd,
        Err(err) => {
            unsafe {
                let _ = UnregisterClassW(PCWSTR(class_name_wide.as_ptr()), Some(hinstance));
            }
            let _ = ready_tx.send(Err(SafePasteError::Unknown(format!(
                "CreateWindowExW failed: {err}"
            ))));
            return;
        }
    };

    let written_seq = match initialize_delayed_clipboard(hwnd, exclude_from_history, &snapshot) {
        Ok(seq) => seq,
        Err(err) => {
            cleanup_owner_window(hwnd, hinstance, &class_name_wide);
            let _ = ready_tx.send(Err(err));
            return;
        }
    };

    OWNER_STATE.with(|slot| {
        *slot.borrow_mut() = Some(OwnerState {
            text_wide,
            snapshot: Some(snapshot),
            expected_seq: written_seq,
            paste: PasteState::new(),
            finished: false,
            restoring: false,
            done_tx: Some(done_tx),
        });
    });

    if ready_tx
        .send(Ok(ReadyInfo {
            hwnd: hwnd.0 as isize,
        }))
        .is_err()
    {
        unsafe {
            finish_err_with_restore(
                hwnd,
                FailureReason::Other(SafePasteError::Unknown(
                    "clipboard owner thread receiver dropped before ready".to_string(),
                )),
            );
        }
        let _ = OWNER_STATE.with(|slot| slot.borrow_mut().take());
        cleanup_owner_window(hwnd, hinstance, &class_name_wide);
        return;
    }

    let mut message = MSG::default();
    loop {
        let status = unsafe { GetMessageW(&mut message, None, 0, 0) };
        if status.0 == 0 {
            break;
        }
        if status.0 == -1 {
            break;
        }
        unsafe {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }

    let unfinished = OWNER_STATE.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|state| !state.finished)
            .unwrap_or(false)
    });
    if unfinished {
        unsafe {
            finish_err_with_restore(
                hwnd,
                FailureReason::Other(SafePasteError::Unknown(
                    "clipboard owner thread ended before completion".to_string(),
                )),
            );
        }
    }
    let state = OWNER_STATE.with(|slot| slot.borrow_mut().take());
    if let Some(state) = state {
        if !state.finished {
            if let Some(tx) = state.done_tx {
                let _ = tx.send(Err(SafePasteError::Unknown(
                    "clipboard owner thread ended before completion".to_string(),
                )));
            }
        }
    }
    cleanup_owner_window(hwnd, hinstance, &class_name_wide);
}

fn initialize_delayed_clipboard(
    hwnd: HWND,
    exclude_from_history: bool,
    snapshot: &WindowsClipboardSnapshot,
) -> Result<u32, SafePasteError> {
    let mut emptied = false;
    let mut owned_sequence = None;
    let result = (|| -> Result<u32, SafePasteError> {
        let _clipboard = ClipboardOpenGuard::open_with_retry(Some(hwnd))
            .map_err(SafePasteError::ClipboardOpenFailed)?;
        let current_sequence = unsafe { GetClipboardSequenceNumber() };
        if snapshot.sequence_number() != current_sequence {
            return Err(SafePasteError::SnapshotFailed(format!(
                "snapshot sequence {} does not match current clipboard sequence {}",
                snapshot.sequence_number(),
                current_sequence
            )));
        }
        unsafe {
            EmptyClipboard().map_err(|err| {
                SafePasteError::WriteFailed(format!("EmptyClipboard failed: {err}"))
            })?;
        }
        emptied = true;
        owned_sequence = Some(unsafe { GetClipboardSequenceNumber() });
        unsafe { set_clipboard_data(CF_UNICODETEXT, None) }.map_err(|code| {
            SafePasteError::WriteFailed(format!(
                "SetClipboardData(CF_UNICODETEXT) delayed render failed with Win32 error {code}"
            ))
        })?;
        owned_sequence = Some(unsafe { GetClipboardSequenceNumber() });
        if exclude_from_history {
            if let Err(err) = write_exclusion_markers() {
                owned_sequence = Some(unsafe { GetClipboardSequenceNumber() });
                return Err(SafePasteError::WriteFailed(err));
            }
            owned_sequence = Some(unsafe { GetClipboardSequenceNumber() });
        }
        Ok(owned_sequence.unwrap_or_else(|| unsafe { GetClipboardSequenceNumber() }))
    })();
    if result.is_err() && emptied {
        let mut expected_sequence =
            owned_sequence.unwrap_or_else(|| unsafe { GetClipboardSequenceNumber() });
        match unsafe {
            restore_snapshot_with_retry(
                snapshot,
                &mut expected_sequence,
                RESTORE_RETRY_ATTEMPTS,
            )
        } {
            RestoreOutcome::Restored | RestoreOutcome::ClipboardModified => {}
            RestoreOutcome::RestoreFailed(detail) => {
                return Err(SafePasteError::RestoreFailed(detail));
            }
        }
    }
    result
}

fn describe_restore_failure(restore_err: &SafePasteError, expected_sequence: u32) -> String {
    let restore_detail = restore_err.to_string();
    match clear_clipboard_if_sequence(expected_sequence) {
        ClearOutcome::Cleared => {
            format!("{restore_detail}; clipboard cleared to remove transcribed text")
        }
        ClearOutcome::ClipboardModified => format!(
            "{restore_detail}; clipboard was modified by another application and left untouched"
        ),
        ClearOutcome::Failed(clear_err) => format!(
            "{restore_detail}; clipboard may still contain transcribed text (fallback clear failed: {clear_err})"
        ),
    }
}

fn cleanup_owner_window(hwnd: HWND, hinstance: HINSTANCE, class_name: &[u16]) {
    unsafe {
        let _ = DestroyWindow(hwnd);
        let _ = UnregisterClassW(PCWSTR(class_name.as_ptr()), Some(hinstance));
    }
}

fn unique_class_name_wide() -> Vec<u16> {
    let id = NEXT_CLASS_ID.fetch_add(1, Ordering::Relaxed);
    encode_utf16_null_terminated(&format!(
        "VoquillClipboardOwner-{}-{}",
        std::process::id(),
        id
    ))
}

unsafe extern "system" fn clipboard_owner_wndproc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_DESTROY => {
            PostQuitMessage(0);
            LRESULT(0)
        }
        WM_RENDERFORMAT => {
            handle_render_format(hwnd, wparam.0 as u32);
            LRESULT(0)
        }
        WM_RENDERALLFORMATS => {
            handle_render_all_formats(hwnd);
            LRESULT(0)
        }
        WM_DESTROYCLIPBOARD => {
            handle_destroy_clipboard(hwnd);
            LRESULT(0)
        }
        WM_TIMER => {
            handle_timer(hwnd, wparam.0);
            LRESULT(0)
        }
        WM_APP_KEYS_SENT => {
            handle_keys_sent(hwnd);
            LRESULT(0)
        }
        WM_APP_ABORT => {
            handle_abort(hwnd);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

unsafe fn handle_render_format(hwnd: HWND, format: u32) {
    let active = with_state_mut(|state| !state.finished && !state.restoring)
        .unwrap_or(false);
    if !active {
        return;
    }
    if format != CF_UNICODETEXT {
        let _ = set_clipboard_data(format, None);
        return;
    }
    let text_wide = match with_state_mut(|state| {
        if state.finished || state.restoring {
            None
        } else {
            Some(state.text_wide.clone())
        }
    })
    .flatten()
    {
        Some(text) => text,
        None => return,
    };
    if render_text_format(&text_wide).is_err() {
        return;
    }
    let rendered_seq = GetClipboardSequenceNumber();
    let outcome = with_state_mut(|state| {
        if state.finished || state.restoring {
            return PasteOutcome::Continue;
        }
        state.expected_seq = rendered_seq;
        state.paste.on_render()
    })
    .unwrap_or(PasteOutcome::Continue);
    if outcome == PasteOutcome::RestartSettleTimer && !start_settle_timer(hwnd) {
        finish_err_with_restore(
            hwnd,
            FailureReason::Other(SafePasteError::Unknown(
                "failed to start clipboard settle timer".to_string(),
            )),
        );
    }
}

unsafe fn handle_render_all_formats(hwnd: HWND) {
    let text_wide = match with_state_mut(|state| {
        if state.finished || state.restoring {
            None
        } else {
            Some(state.text_wide.clone())
        }
    })
    .flatten()
    {
        Some(text) => text,
        None => return,
    };
    if let Some(_clipboard) = ClipboardOpenGuard::open_direct(Some(hwnd)) {
        let _ = render_text_format(&text_wide);
    }
}

unsafe fn handle_destroy_clipboard(hwnd: HWND) {
    let outcome = with_state_mut(|state| {
        if state.finished || state.restoring {
            return None;
        }
        Some(state.paste.on_clipboard_destroyed())
    })
    .flatten();
    match outcome {
        Some(PasteOutcome::FinishOk) => finish(hwnd, Ok(())),
        Some(PasteOutcome::FinishClipboardLost) => finish_err_with_restore(
            hwnd,
            FailureReason::Other(SafePasteError::Unknown(
                "clipboard content was replaced before it could be read".to_string(),
            )),
        ),
        _ => {}
    }
}

unsafe fn handle_timer(hwnd: HWND, timer_id: usize) {
    match timer_id {
        TIMER_READ_TIMEOUT => {
            let outcome = with_state_mut(|state| {
                if state.finished || state.restoring {
                    return None;
                }
                Some(state.paste.on_timeout_elapsed())
            })
            .flatten();
            if outcome != Some(PasteOutcome::FinishTimeout) {
                return;
            }
            finish_err_with_restore(hwnd, FailureReason::ReadTimeout);
        }
        TIMER_SETTLE => {
            let outcome = with_state_mut(|state| {
                if state.finished || state.restoring {
                    return None;
                }
                Some(state.paste.on_settle_elapsed())
            })
            .flatten();
            if outcome != Some(PasteOutcome::FinishOk) {
                return;
            }
            let result = match restore_if_owned(RESTORE_RETRY_ATTEMPTS) {
                RestoreOutcome::Restored | RestoreOutcome::ClipboardModified => Ok(()),
                RestoreOutcome::RestoreFailed(detail) => {
                    Err(SafePasteError::RestoreFailed(detail))
                }
            };
            finish(hwnd, result);
        }
        _ => {}
    }
}

unsafe fn handle_keys_sent(hwnd: HWND) {
    let outcome = with_state_mut(|state| {
        if state.finished || state.restoring {
            return None;
        }
        Some(state.paste.on_keys_sent())
    })
    .flatten();
    match outcome {
        Some(PasteOutcome::StartTimeoutTimer) => {
            if !start_timeout_timer(hwnd) {
                finish_err_with_restore(
                    hwnd,
                    FailureReason::Other(SafePasteError::Unknown(
                        "failed to start clipboard read timeout timer".to_string(),
                    )),
                );
            }
        }
        Some(PasteOutcome::RestartSettleTimer) => {
            if !start_settle_timer(hwnd) {
                finish_err_with_restore(
                    hwnd,
                    FailureReason::Other(SafePasteError::Unknown(
                        "failed to start clipboard settle timer".to_string(),
                    )),
                );
            }
        }
        _ => {}
    }
}

unsafe fn handle_abort(hwnd: HWND) {
    let should_abort = with_state_mut(|state| {
        if state.finished {
            return false;
        }
        state.paste.force_finish();
        true
    })
    .unwrap_or(false);
    if !should_abort {
        return;
    }
    finish_err_with_restore(
        hwnd,
        FailureReason::Other(SafePasteError::PasteKeystrokeFailed),
    );
}

#[derive(Debug)]
enum RestoreOutcome {
    Restored,
    ClipboardModified,
    RestoreFailed(String),
}

enum RestoreAttempt {
    Restored,
    ClipboardModified,
    Failed {
        error: SafePasteError,
        owned_sequence: Option<u32>,
    },
}

#[derive(Debug)]
enum FailureReason {
    ReadTimeout,
    Other(SafePasteError),
}

unsafe fn restore_if_owned(attempts: usize) -> RestoreOutcome {
    let taken = with_state_mut(|state| {
        state.restoring = true;
        let snapshot = state.snapshot.take()?;
        Some((snapshot, state.expected_seq))
    })
    .flatten();
    let Some((snapshot, mut expected_sequence)) = taken else {
        return RestoreOutcome::Restored;
    };
    let outcome = restore_snapshot_with_retry(&snapshot, &mut expected_sequence, attempts);
    with_state_mut(|state| state.expected_seq = expected_sequence);
    outcome
}

unsafe fn restore_snapshot_with_retry(
    snapshot: &WindowsClipboardSnapshot,
    expected_sequence: &mut u32,
    attempts: usize,
) -> RestoreOutcome {
    let total_attempts = attempts.max(1);
    let mut last_error = None;
    for attempt in 0..total_attempts {
        match restore_snapshot_once(snapshot, *expected_sequence) {
            RestoreAttempt::Restored => return RestoreOutcome::Restored,
            RestoreAttempt::ClipboardModified => return RestoreOutcome::ClipboardModified,
            RestoreAttempt::Failed {
                error,
                owned_sequence,
            } => {
                if let Some(sequence) = owned_sequence {
                    *expected_sequence = sequence;
                }
                last_error = Some(error);
                if attempt + 1 < total_attempts {
                    thread::sleep(RESTORE_RETRY_DELAY);
                }
            }
        }
    }
    let error = last_error.unwrap_or_else(|| {
        SafePasteError::RestoreFailed("unknown clipboard restore error".to_string())
    });
    RestoreOutcome::RestoreFailed(describe_restore_failure(&error, *expected_sequence))
}

unsafe fn restore_snapshot_once(
    snapshot: &WindowsClipboardSnapshot,
    expected_sequence: u32,
) -> RestoreAttempt {
    let _guard = match ClipboardOpenGuard::open_with_retry(None) {
        Ok(guard) => guard,
        Err(err) => {
            return RestoreAttempt::Failed {
                error: SafePasteError::ClipboardOpenFailed(err),
                owned_sequence: None,
            };
        }
    };
    if !should_restore_snapshot(GetClipboardSequenceNumber(), expected_sequence) {
        return RestoreAttempt::ClipboardModified;
    }
    if let Err(err) = EmptyClipboard() {
        return RestoreAttempt::Failed {
            error: SafePasteError::WriteFailed(format!("EmptyClipboard failed: {err}")),
            owned_sequence: None,
        };
    }
    for saved in &snapshot.formats {
        if let Err(err) = write_clipboard_bytes(saved.format, &saved.data) {
            return RestoreAttempt::Failed {
                error: SafePasteError::WriteFailed(err),
                owned_sequence: Some(GetClipboardSequenceNumber()),
            };
        }
    }
    let marker_formats = exclusion_marker_format_ids();
    for (format, data) in marker_restore_entries(&marker_formats, &snapshot.exclusion_markers) {
        if let Err(err) = write_clipboard_bytes(format, data) {
            return RestoreAttempt::Failed {
                error: SafePasteError::WriteFailed(err),
                owned_sequence: Some(GetClipboardSequenceNumber()),
            };
        }
    }
    RestoreAttempt::Restored
}

unsafe fn finish_err_with_restore(hwnd: HWND, reason: FailureReason) {
    let outcome = restore_if_owned(RESTORE_RETRY_ATTEMPTS);
    let error = match (reason, outcome) {
        (FailureReason::ReadTimeout, RestoreOutcome::Restored) => {
            SafePasteError::ReadTimeoutRestored
        }
        (FailureReason::ReadTimeout, RestoreOutcome::ClipboardModified) => {
            SafePasteError::ReadTimeoutClipboardModified
        }
        (_, RestoreOutcome::RestoreFailed(detail)) => SafePasteError::RestoreFailed(detail),
        (FailureReason::Other(error), _) => error,
    };
    finish(hwnd, Err(error));
}

unsafe fn finish(hwnd: HWND, result: Result<(), SafePasteError>) {
    let done_tx = with_state_mut(|state| {
        if state.finished {
            return None;
        }
        state.finished = true;
        state.done_tx.take()
    })
    .flatten();
    let Some(done_tx) = done_tx else {
        return;
    };
    let _ = KillTimer(Some(hwnd), TIMER_READ_TIMEOUT);
    let _ = KillTimer(Some(hwnd), TIMER_SETTLE);
    let _ = done_tx.send(result);
    PostQuitMessage(0);
}

fn render_text_format(text_wide: &[u16]) -> Result<(), String> {
    write_clipboard_bytes(CF_UNICODETEXT, utf16_bytes(text_wide))
}

unsafe fn start_timeout_timer(hwnd: HWND) -> bool {
    let _ = KillTimer(Some(hwnd), TIMER_SETTLE);
    SetTimer(Some(hwnd), TIMER_READ_TIMEOUT, READ_TIMEOUT_MILLIS, None) != 0
}

unsafe fn start_settle_timer(hwnd: HWND) -> bool {
    let _ = KillTimer(Some(hwnd), TIMER_READ_TIMEOUT);
    let _ = KillTimer(Some(hwnd), TIMER_SETTLE);
    SetTimer(Some(hwnd), TIMER_SETTLE, SETTLE_MILLIS, None) != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_ascii_with_trailing_nul() {
        assert_eq!(encode_utf16_null_terminated("abc"), vec![97, 98, 99, 0]);
    }

    #[test]
    fn encodes_empty_text_as_single_nul() {
        assert_eq!(encode_utf16_null_terminated(""), vec![0]);
    }

    #[test]
    fn encodes_unicode_and_surrogate_pairs() {
        let encoded = encode_utf16_null_terminated("a\u{1F600}");
        assert_eq!(encoded, vec![0x0061, 0xD83D, 0xDE00, 0]);
    }

    #[test]
    fn skips_non_memory_and_synthetic_formats() {
        for format in [
            CF_BITMAP,
            CF_METAFILEPICT,
            CF_PALETTE,
            CF_PENDATA,
            CF_ENHMETAFILE,
            0x0080,
            0x0081,
            0x008E,
            CF_PRIVATEFIRST,
            0x0250,
            CF_PRIVATELAST,
            CF_GDIOBJFIRST,
            0x0350,
            CF_GDIOBJLAST,
            0,
        ] {
            assert!(
                !should_snapshot_format(format),
                "format {format:#x} should be skipped"
            );
        }
    }

    #[test]
    fn keeps_serializable_memory_formats() {
        for format in [
            CF_TEXT,
            CF_SYLK,
            CF_DIF,
            CF_OEMTEXT,
            CF_DIB,
            CF_RIFF,
            CF_WAVE,
            CF_UNICODETEXT,
            CF_HDROP,
            CF_LOCALE,
            CF_DIBV5,
            0xC000,
            0xC123,
        ] {
            assert!(
                should_snapshot_format(format),
                "format {format:#x} should be snapshotted"
            );
        }
    }

    #[test]
    fn snapshot_size_limit_rejects_empty_and_oversized() {
        assert!(!is_snapshot_size_within_limit(0));
        assert!(is_snapshot_size_within_limit(1));
        assert!(is_snapshot_size_within_limit(MAX_SNAPSHOT_FORMAT_BYTES));
        assert!(!is_snapshot_size_within_limit(
            MAX_SNAPSHOT_FORMAT_BYTES + 1
        ));
    }

    #[test]
    fn state_machine_times_out_without_read() {
        let mut state = PasteState::new();
        assert_eq!(state.on_keys_sent(), PasteOutcome::StartTimeoutTimer);
        assert_eq!(state.on_timeout_elapsed(), PasteOutcome::FinishTimeout);
        assert_eq!(state.on_timeout_elapsed(), PasteOutcome::Continue);
        assert_eq!(state.on_render(), PasteOutcome::Continue);
    }

    #[test]
    fn state_machine_finishes_ok_after_render_and_settle() {
        let mut state = PasteState::new();
        assert_eq!(state.on_keys_sent(), PasteOutcome::StartTimeoutTimer);
        assert_eq!(state.on_render(), PasteOutcome::RestartSettleTimer);
        assert_eq!(state.on_timeout_elapsed(), PasteOutcome::Continue);
        assert_eq!(state.on_settle_elapsed(), PasteOutcome::FinishOk);
        assert_eq!(state.on_settle_elapsed(), PasteOutcome::Continue);
    }

    #[test]
    fn state_machine_handles_render_before_paste_keys() {
        let mut state = PasteState::new();
        assert_eq!(state.on_render(), PasteOutcome::Continue);
        assert_eq!(state.on_render(), PasteOutcome::Continue);
        assert_eq!(state.on_keys_sent(), PasteOutcome::RestartSettleTimer);
        assert_eq!(state.on_settle_elapsed(), PasteOutcome::FinishOk);
        assert_eq!(state.on_timeout_elapsed(), PasteOutcome::Continue);
    }

    #[test]
    fn state_machine_restarts_settle_on_repeated_renders() {
        let mut state = PasteState::new();
        state.on_keys_sent();
        assert_eq!(state.on_render(), PasteOutcome::RestartSettleTimer);
        assert_eq!(state.on_render(), PasteOutcome::RestartSettleTimer);
        assert_eq!(state.on_settle_elapsed(), PasteOutcome::FinishOk);
    }

    #[test]
    fn state_machine_reports_clipboard_lost_before_read() {
        let mut state = PasteState::new();
        state.on_keys_sent();
        assert_eq!(
            state.on_clipboard_destroyed(),
            PasteOutcome::FinishClipboardLost
        );
        assert_eq!(state.on_timeout_elapsed(), PasteOutcome::Continue);
    }

    #[test]
    fn state_machine_finishes_ok_when_clipboard_changes_after_read() {
        let mut state = PasteState::new();
        state.on_keys_sent();
        state.on_render();
        assert_eq!(state.on_clipboard_destroyed(), PasteOutcome::FinishOk);
    }

    #[test]
    fn state_machine_ignores_timeout_after_force_finish() {
        let mut state = PasteState::new();
        state.on_keys_sent();
        state.force_finish();
        assert_eq!(state.on_timeout_elapsed(), PasteOutcome::Continue);
        assert_eq!(state.on_settle_elapsed(), PasteOutcome::Continue);
    }

    #[test]
    fn restores_only_when_sequence_matches_expected() {
        assert!(should_restore_snapshot(42, 42));
        assert!(!should_restore_snapshot(43, 42));
    }

    #[test]
    fn identifies_all_exclusion_marker_formats() {
        let markers = [0xC001, 0xC002, 0xC003];
        assert_eq!(marker_format_index(0xC001, &markers), Some(0));
        assert_eq!(marker_format_index(0xC002, &markers), Some(1));
        assert_eq!(marker_format_index(0xC003, &markers), Some(2));
        assert_eq!(marker_format_index(0xC004, &markers), None);
        assert_eq!(marker_format_index(0, &[0, 0, 0]), None);
    }

    #[test]
    fn restores_each_saved_exclusion_marker_independently() {
        let markers = [0xC001, 0xC002, 0xC003];
        let excluded = 0u32.to_ne_bytes();
        let monitor = 1u32.to_ne_bytes();
        let saved = [
            Some(excluded.to_vec()),
            None,
            Some(monitor.to_vec()),
        ];

        assert_eq!(
            marker_restore_entries(&markers, &saved),
            vec![(markers[0], &excluded[..]), (markers[2], &monitor[..])]
        );
    }

    #[test]
    fn restores_all_three_exclusion_markers_with_original_values() {
        let markers = [0xC001, 0xC002, 0xC003];
        let history = 0u32.to_ne_bytes();
        let cloud = 1u32.to_ne_bytes();
        let monitor = 0x80u32.to_ne_bytes();
        let saved = [
            Some(history.to_vec()),
            Some(cloud.to_vec()),
            Some(monitor.to_vec()),
        ];

        assert_eq!(
            marker_restore_entries(&markers, &saved),
            vec![
                (markers[0], &history[..]),
                (markers[1], &cloud[..]),
                (markers[2], &monitor[..]),
            ]
        );
    }

    fn snapshot_with(
        formats: Vec<SavedClipboardFormat>,
        unsupported_formats: Vec<u32>,
    ) -> WindowsClipboardSnapshot {
        WindowsClipboardSnapshot {
            sequence_number: 1,
            formats,
            exclusion_markers: [None, None, None],
            unsupported_formats,
        }
    }

    #[test]
    fn truly_empty_snapshot_is_empty_and_restorable() {
        let snapshot = snapshot_with(Vec::new(), Vec::new());

        assert!(snapshot.is_empty());
        assert!(snapshot.ensure_restorable().is_ok());
    }

    #[test]
    fn snapshot_with_only_skipped_formats_is_rejected_before_overwrite() {
        let snapshot = snapshot_with(Vec::new(), vec![CF_BITMAP, CF_ENHMETAFILE]);

        assert!(!snapshot.is_empty());
        assert!(snapshot.has_only_unsupported_formats());
        match snapshot.ensure_restorable() {
            Err(SafePasteError::SnapshotFailed(message)) => {
                assert!(message.contains("0x2"));
                assert!(message.contains("0xe"));
            }
            other => panic!("unexpected result: {other:?}"),
        }
    }

    #[test]
    fn snapshot_with_captured_and_skipped_formats_is_restorable() {
        let snapshot = snapshot_with(
            vec![SavedClipboardFormat {
                format: CF_DIB,
                data: vec![1, 2, 3],
            }],
            vec![CF_BITMAP],
        );

        assert!(!snapshot.is_empty());
        assert!(!snapshot.has_only_unsupported_formats());
        assert!(snapshot.ensure_restorable().is_ok());
    }

    #[test]
    fn prefers_worker_restore_failure_over_primary() {
        let worker = Some(Err(SafePasteError::RestoreFailed("disk full".to_string())));
        assert_eq!(
            prefer_restore_failure(SafePasteError::PasteKeystrokeFailed, &worker),
            SafePasteError::RestoreFailed(format!(
                "disk full; {}",
                SafePasteError::PasteKeystrokeFailed
            ))
        );
    }

    #[test]
    fn keeps_primary_when_worker_succeeds_or_is_missing() {
        let primary = SafePasteError::PasteKeystrokeFailed;
        assert_eq!(
            prefer_restore_failure(primary.clone(), &Some(Ok(()))),
            primary
        );
        assert_eq!(prefer_restore_failure(primary.clone(), &None), primary);
    }

    #[test]
    fn keeps_primary_when_worker_reports_same_error() {
        let primary = SafePasteError::PasteKeystrokeFailed;
        let worker = Some(Err(SafePasteError::PasteKeystrokeFailed));
        assert_eq!(prefer_restore_failure(primary.clone(), &worker), primary);
    }

    #[test]
    fn appends_other_worker_errors_to_primary() {
        let primary = SafePasteError::Unknown("signal failed".to_string());
        let worker = Some(Err(SafePasteError::WriteFailed("write boom".to_string())));
        let result = prefer_restore_failure(primary, &worker);
        match result {
            SafePasteError::Unknown(message) => {
                assert!(message.contains("signal failed"));
                assert!(message.contains("write boom"));
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }
}
