use core_graphics::event::{CGEvent, CGEventFlags, CGEventTapLocation, CGKeyCode};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use std::{thread, time::Duration};

use super::accessibility;

const KEY_A: CGKeyCode = 0;
const KEY_C: CGKeyCode = 8;
const KEY_V: CGKeyCode = 9;
const KEY_RETURN: CGKeyCode = 36;
const KEY_TAB: CGKeyCode = 48;
const KEY_SPACE: CGKeyCode = 49;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TypingNewlineMode {
    Enter,
    ShiftEnter,
    CtrlEnter,
    AltEnter,
    Space,
}

impl TypingNewlineMode {
    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "enter" => Ok(Self::Enter),
            "shift_enter" => Ok(Self::ShiftEnter),
            "ctrl_enter" => Ok(Self::CtrlEnter),
            "alt_enter" => Ok(Self::AltEnter),
            "space" => Ok(Self::Space),
            other => Err(format!("unsupported newline mode: {other}")),
        }
    }
}

fn normalize_newlines(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
}

fn event_source() -> Result<CGEventSource, String> {
    CGEventSource::new(CGEventSourceStateID::Private)
        .map_err(|_| "failed to create event source".to_string())
}

pub(crate) fn type_text_into_focused_field(
    text: &str,
    delay_ms: u64,
    cancel_flag: &std::sync::atomic::AtomicBool,
) -> Result<(), String> {
    type_text_into_focused_field_with_newline(text, delay_ms, cancel_flag, "enter")
}

pub(crate) fn type_text_into_focused_field_with_newline(
    text: &str,
    delay_ms: u64,
    cancel_flag: &std::sync::atomic::AtomicBool,
    newline_mode: &str,
) -> Result<(), String> {
    let newline_mode = TypingNewlineMode::parse(newline_mode)?;
    if text.trim().is_empty() {
        return Ok(());
    }

    let text = normalize_newlines(text);
    log::info!(
        "attempting to type text ({} chars) with {}ms delay",
        text.chars().count(),
        delay_ms
    );

    let source = event_source()?;

    for c in text.chars() {
        if cancel_flag.load(std::sync::atomic::Ordering::SeqCst) {
            log::info!("Typing cancelled by user");
            return Err("Typing cancelled".into());
        }

        match c {
            '\n' => post_newline(&source, newline_mode)?,
            '\t' => post_keypress(&source, KEY_TAB, CGEventFlags::empty())?,
            _ => post_char(&source, c)?,
        }

        if delay_ms > 0 {
            thread::sleep(Duration::from_millis(delay_ms));
        }
    }

    Ok(())
}

fn post_newline(source: &CGEventSource, mode: TypingNewlineMode) -> Result<(), String> {
    match mode {
        TypingNewlineMode::Enter => post_keypress(source, KEY_RETURN, CGEventFlags::empty()),
        TypingNewlineMode::ShiftEnter => {
            post_keypress(source, KEY_RETURN, CGEventFlags::CGEventFlagShift)
        }
        TypingNewlineMode::CtrlEnter => {
            post_keypress(source, KEY_RETURN, CGEventFlags::CGEventFlagControl)
        }
        TypingNewlineMode::AltEnter => {
            post_keypress(source, KEY_RETURN, CGEventFlags::CGEventFlagAlternate)
        }
        TypingNewlineMode::Space => post_keypress(source, KEY_SPACE, CGEventFlags::empty()),
    }
}

fn post_char(source: &CGEventSource, c: char) -> Result<(), String> {
    let event = CGEvent::new_keyboard_event(source.clone(), 0, true)
        .map_err(|_| "failed to create key event")?;
    event.set_flags(CGEventFlags::empty());
    event.set_string(&c.to_string());
    event.post(CGEventTapLocation::HID);
    thread::sleep(Duration::from_millis(10));
    let key_up = CGEvent::new_keyboard_event(source.clone(), 0, false)
        .map_err(|_| "failed to create key-up event")?;
    key_up.set_flags(CGEventFlags::empty());
    key_up.post(CGEventTapLocation::HID);
    Ok(())
}

pub(crate) fn paste_text_into_focused_field(
    text: &str,
    _keybind: Option<&str>,
    skip_clipboard_restore: bool,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }

    match accessibility::insert_text_at_cursor(text) {
        Ok(()) => Ok(()),
        Err(err) => {
            log::warn!("Accessibility insert failed ({err}), falling back to clipboard paste");
            paste_via_clipboard(text, skip_clipboard_restore)
        }
    }
}

fn paste_via_clipboard(text: &str, skip_clipboard_restore: bool) -> Result<(), String> {
    let trimmed_text = text.trim_end_matches(' ');
    let trailing_spaces = text.len() - trimmed_text.len();

    if !trimmed_text.is_empty() {
        let mut clipboard =
            arboard::Clipboard::new().map_err(|err| format!("clipboard unavailable: {err}"))?;
        let previous = crate::platform::SavedClipboard::save(&mut clipboard);
        clipboard
            .set_text(trimmed_text.to_string())
            .map_err(|err| format!("failed to store clipboard text: {err}"))?;

        thread::sleep(Duration::from_millis(50));
        simulate_cmd_v()?;

        if !skip_clipboard_restore {
            let pasted = trimmed_text.to_string();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(800));
                previous.restore_unless_replaced(&pasted);
            });
        }
    }

    for _ in 0..trailing_spaces {
        thread::sleep(Duration::from_millis(10));
        simulate_keypress(KEY_SPACE, CGEventFlags::empty())?;
    }

    Ok(())
}

pub(crate) fn simulate_cmd_c() -> Result<(), String> {
    simulate_keypress(KEY_C, CGEventFlags::CGEventFlagCommand)
}

pub(crate) fn simulate_cmd_v() -> Result<(), String> {
    simulate_keypress(KEY_V, CGEventFlags::CGEventFlagCommand)
}

pub(crate) fn simulate_cmd_a() -> Result<(), String> {
    simulate_keypress(KEY_A, CGEventFlags::CGEventFlagCommand)
}

fn simulate_keypress(key_code: CGKeyCode, flags: CGEventFlags) -> Result<(), String> {
    let source = event_source()?;
    post_keypress(&source, key_code, flags)
}

fn post_keypress(
    source: &CGEventSource,
    key_code: CGKeyCode,
    flags: CGEventFlags,
) -> Result<(), String> {
    let key_down = CGEvent::new_keyboard_event(source.clone(), key_code, true)
        .map_err(|_| "failed to create key-down event")?;
    key_down.set_flags(flags);
    key_down.post(CGEventTapLocation::HID);

    thread::sleep(Duration::from_millis(10));

    let key_up = CGEvent::new_keyboard_event(source.clone(), key_code, false)
        .map_err(|_| "failed to create key-up event")?;
    key_up.set_flags(flags);
    key_up.post(CGEventTapLocation::HID);

    Ok(())
}
