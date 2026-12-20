#![cfg(target_os = "linux")]

use arboard::{Clipboard, ImageData, SetExtLinux};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

pub const DEFAULT_PASTE_TIMEOUT_MS: u64 = 800;

static CLIPBOARD_HOLD: Mutex<Option<(u64, Clipboard)>> = Mutex::new(None);
static PASTE_COUNT: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub enum ClipboardSnapshot {
    Text(String),
    Image(ImageData<'static>),
    Empty,
}

fn lock_clipboard() -> MutexGuard<'static, Option<(u64, Clipboard)>> {
    CLIPBOARD_HOLD
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn next_paste_id() -> u64 {
    PASTE_COUNT.fetch_add(1, Ordering::SeqCst) + 1
}

fn effective_timeout_ms(timeout_ms: u64) -> u64 {
    if timeout_ms == 0 {
        DEFAULT_PASTE_TIMEOUT_MS
    } else {
        timeout_ms
    }
}

fn hold_entry(hold: &mut Option<(u64, Clipboard)>) -> Result<&mut (u64, Clipboard), String> {
    if hold.is_none() {
        let clipboard = Clipboard::new().map_err(|err| format!("clipboard unavailable: {err}"))?;
        *hold = Some((0, clipboard));
    }
    hold.as_mut()
        .ok_or_else(|| "clipboard unavailable".to_string())
}

fn ensure_clipboard(hold: &mut Option<(u64, Clipboard)>) -> Result<&mut Clipboard, String> {
    Ok(&mut hold_entry(hold)?.1)
}

fn capture_snapshot(clipboard: &mut Clipboard) -> Result<ClipboardSnapshot, String> {
    match clipboard.get().text() {
        Ok(text) => return Ok(ClipboardSnapshot::Text(text)),
        Err(arboard::Error::ContentNotAvailable) => {}
        Err(err) => return Err(format!("failed to read clipboard text: {err}")),
    }
    match clipboard.get().image() {
        Ok(image) => Ok(ClipboardSnapshot::Image(image)),
        Err(arboard::Error::ContentNotAvailable) => Ok(ClipboardSnapshot::Empty),
        Err(err) => Err(format!("failed to read clipboard image: {err}")),
    }
}

fn should_restore(
    hold: &mut Option<(u64, Clipboard)>,
    paste_id: u64,
    text: &str,
) -> Result<bool, String> {
    let (tag, clipboard) = hold_entry(hold)?;
    if *tag != paste_id || PASTE_COUNT.load(Ordering::SeqCst) != paste_id {
        return Ok(false);
    }
    match clipboard.get().text() {
        Ok(current) => Ok(current == text),
        Err(arboard::Error::ContentNotAvailable) => Ok(false),
        Err(err) => Err(format!("failed to read clipboard before restore: {err}")),
    }
}

fn set_text(
    clipboard: &mut Clipboard,
    text: &str,
    exclude_from_history: bool,
) -> Result<(), String> {
    let result = if exclude_from_history {
        clipboard.set().exclude_from_history().text(text)
    } else {
        clipboard.set().text(text)
    };
    result.map_err(|err| format!("failed to store clipboard text: {err}"))
}

fn restore_into(
    clipboard: &mut Clipboard,
    snapshot: ClipboardSnapshot,
    exclude_from_history: bool,
) -> Result<(), String> {
    match snapshot {
        ClipboardSnapshot::Text(text) => {
            let result = if exclude_from_history {
                clipboard.set().exclude_from_history().text(text)
            } else {
                clipboard.set().text(text)
            };
            result.map_err(|err| format!("failed to restore clipboard text: {err}"))
        }
        ClipboardSnapshot::Image(image) => {
            let result = if exclude_from_history {
                clipboard.set().exclude_from_history().image(image)
            } else {
                clipboard.set().image(image)
            };
            result.map_err(|err| format!("failed to restore clipboard image: {err}"))
        }
        ClipboardSnapshot::Empty => clipboard
            .clear()
            .map_err(|err| format!("failed to clear clipboard: {err}")),
    }
}

pub fn take_snapshot() -> Result<ClipboardSnapshot, String> {
    let mut hold = lock_clipboard();
    let clipboard = ensure_clipboard(&mut hold)?;
    capture_snapshot(clipboard)
}

pub fn restore_snapshot(
    snapshot: ClipboardSnapshot,
    exclude_from_history: bool,
) -> Result<(), String> {
    let mut hold = lock_clipboard();
    let restore_id = next_paste_id();
    {
        let clipboard = ensure_clipboard(&mut hold)?;
        restore_into(clipboard, snapshot, exclude_from_history)?;
    }
    if let Some((tag, _)) = hold.as_mut() {
        *tag = restore_id;
    }
    Ok(())
}

pub fn copy_text(text: &str, exclude_from_history: bool) -> Result<(), String> {
    let mut hold = lock_clipboard();
    let paste_id = next_paste_id();
    {
        let clipboard = ensure_clipboard(&mut hold)?;
        set_text(clipboard, text, exclude_from_history)?;
    }
    if let Some((tag, _)) = hold.as_mut() {
        *tag = paste_id;
    }
    Ok(())
}

pub fn safe_paste_with_fn<F>(
    text: &str,
    exclude_from_history: bool,
    timeout_ms: u64,
    send_paste_keys: F,
) -> Result<(), String>
where
    F: FnOnce() -> Result<(), String>,
{
    let (paste_id, snapshot) = {
        let mut hold = lock_clipboard();
        let paste_id = next_paste_id();
        let snapshot = {
            let clipboard = ensure_clipboard(&mut hold)?;
            let snapshot = capture_snapshot(clipboard)?;
            set_text(clipboard, text, exclude_from_history)?;
            snapshot
        };
        let (tag, _) = hold_entry(&mut hold)?;
        *tag = paste_id;
        (paste_id, snapshot)
    };

    let send_error = match send_paste_keys() {
        Ok(()) => {
            thread::sleep(Duration::from_millis(effective_timeout_ms(timeout_ms)));
            None
        }
        Err(err) => Some(err),
    };

    let restore_result = (|| -> Result<(), String> {
        let mut hold = lock_clipboard();
        if !should_restore(&mut hold, paste_id, text)? {
            return Ok(());
        }
        let (tag, clipboard) = hold_entry(&mut hold)?;
        restore_into(clipboard, snapshot, false)?;
        *tag = next_paste_id();
        Ok(())
    })();

    match (send_error, restore_result) {
        (None, Ok(())) => Ok(()),
        (Some(err), Ok(())) => Err(format!("failed to send paste keys: {err}")),
        (None, Err(err)) => Err(format!("failed to restore clipboard: {err}")),
        (Some(err), Err(restore_err)) => Err(format!(
            "failed to send paste keys: {err}; failed to restore clipboard: {restore_err}"
        )),
    }
}
