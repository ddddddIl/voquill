#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TypingNewlineMode {
    Enter,
    ShiftEnter,
    CtrlEnter,
    AltEnter,
    Space,
}

impl TypingNewlineMode {
    pub(crate) fn parse(value: &str) -> Result<Self, String> {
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

pub(crate) fn normalize_newlines(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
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
    TypingNewlineMode::parse(newline_mode)?;
    if text.trim().is_empty() {
        return Ok(());
    }

    if super::detect::is_wayland() {
        super::wl::input::type_text_into_focused_field_with_newline(
            text,
            delay_ms,
            cancel_flag,
            newline_mode,
        )
    } else {
        super::x11::input::type_text_into_focused_field_with_newline(
            text,
            delay_ms,
            cancel_flag,
            newline_mode,
        )
    }
}

pub(crate) fn paste_text_into_focused_field(
    text: &str,
    keybind: Option<&str>,
    skip_clipboard_restore: bool,
) -> Result<(), String> {
    if text.trim().is_empty() {
        return Ok(());
    }

    let override_text = std::env::var("VOQUILL_DEBUG_PASTE_TEXT").ok();
    let target = override_text.as_deref().unwrap_or(text);
    log::info!(
        "attempting to inject text ({} chars)",
        target.chars().count()
    );

    if super::detect::is_wayland() {
        log::info!("Wayland session detected");
        super::wl::input::paste_text(target, keybind, skip_clipboard_restore)
    } else {
        super::x11::input::paste_text(target, keybind, skip_clipboard_restore)
    }
}
