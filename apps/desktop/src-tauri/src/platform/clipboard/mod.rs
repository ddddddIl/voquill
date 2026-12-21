#![allow(dead_code)]

use std::fmt;
use std::sync::{Mutex, MutexGuard};

#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "linux")]
mod linux;

#[cfg(target_os = "windows")]
mod windows;

static GLOBAL_CLIPBOARD_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ClipboardWriteOptions {
    pub exclude_from_history: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SafePasteError {
    ClipboardOpenFailed(String),
    SnapshotFailed(String),
    WriteFailed(String),
    PasteKeystrokeFailed,
    RestoreFailed(String),
    ReadTimeoutRestored,
    ReadTimeoutClipboardModified,
    Unknown(String),
}

impl fmt::Display for SafePasteError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::ClipboardOpenFailed(message) => {
                write!(f, "failed to open clipboard: {message}")
            }
            Self::SnapshotFailed(message) => {
                write!(f, "failed to snapshot clipboard: {message}")
            }
            Self::WriteFailed(message) => write!(f, "failed to write clipboard: {message}"),
            Self::PasteKeystrokeFailed => write!(f, "failed to send paste keystroke"),
            Self::RestoreFailed(message) => {
                write!(f, "failed to restore original clipboard: {message}")
            }
            Self::ReadTimeoutRestored => {
                write!(
                    f,
                    "timed out waiting for clipboard read; original clipboard restored"
                )
            }
            Self::ReadTimeoutClipboardModified => {
                write!(
                    f,
                    "timed out waiting for clipboard read; clipboard was modified by another application and left untouched"
                )
            }
            Self::Unknown(message) => write!(f, "clipboard operation failed: {message}"),
        }
    }
}

impl std::error::Error for SafePasteError {}

pub fn global_clipboard_lock() -> MutexGuard<'static, ()> {
    GLOBAL_CLIPBOARD_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(target_os = "windows")]
pub fn copy_text_with_options(text: &str, options: ClipboardWriteOptions) -> Result<(), String> {
    windows::copy_text_with_options(text, options)
}

#[cfg(target_os = "macos")]
pub fn copy_text_with_options(text: &str, options: ClipboardWriteOptions) -> Result<(), String> {
    macos::copy_text(text, options.exclude_from_history)
}

#[cfg(target_os = "linux")]
pub fn copy_text_with_options(text: &str, options: ClipboardWriteOptions) -> Result<(), String> {
    linux::copy_text(text, options.exclude_from_history)
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn copy_text_with_options(_text: &str, _options: ClipboardWriteOptions) -> Result<(), String> {
    Err("clipboard writes are not implemented on this platform".to_string())
}

#[cfg(target_os = "windows")]
pub fn safe_paste_with_fn<F>(
    text: &str,
    options: ClipboardWriteOptions,
    send_paste_keys: F,
) -> Result<(), SafePasteError>
where
    F: FnOnce() -> Result<(), String>,
{
    windows::safe_paste_with_fn(text, options, send_paste_keys)
}

#[cfg(target_os = "macos")]
pub fn safe_paste_with_fn<F>(
    text: &str,
    options: ClipboardWriteOptions,
    send_paste_keys: F,
) -> Result<(), SafePasteError>
where
    F: FnOnce() -> Result<(), String>,
{
    macos::safe_paste_with_fn(
        text,
        options.exclude_from_history,
        macos::DEFAULT_PASTE_TIMEOUT_MS,
        send_paste_keys,
    )
    .map_err(SafePasteError::Unknown)
}

#[cfg(target_os = "linux")]
pub fn safe_paste_with_fn<F>(
    text: &str,
    options: ClipboardWriteOptions,
    send_paste_keys: F,
) -> Result<(), SafePasteError>
where
    F: FnOnce() -> Result<(), String>,
{
    linux::safe_paste_with_fn(
        text,
        options.exclude_from_history,
        linux::DEFAULT_PASTE_TIMEOUT_MS,
        send_paste_keys,
    )
    .map_err(SafePasteError::Unknown)
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub fn safe_paste_with_fn<F>(
    _text: &str,
    _options: ClipboardWriteOptions,
    _send_paste_keys: F,
) -> Result<(), SafePasteError>
where
    F: FnOnce() -> Result<(), String>,
{
    Err(SafePasteError::Unknown(
        "safe paste is not implemented on this platform".to_string(),
    ))
}
