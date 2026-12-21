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
    exclude_from_history: bool,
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
        super::wl::input::paste_text(
            target,
            keybind,
            skip_clipboard_restore,
            exclude_from_history,
        )
    } else {
        super::x11::input::paste_text(
            target,
            keybind,
            skip_clipboard_restore,
            exclude_from_history,
        )
    }
}

pub(crate) fn send_paste_keys(keybind: Option<&str>) -> Result<(), String> {
    let style = crate::platform::paste_keybind::parse_paste_keystroke(keybind);
    if super::detect::is_wayland() {
        super::wl::input::simulate_paste_keystroke(style)
    } else {
        super::x11::input::simulate_paste_keystroke(style)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_newlines() {
        assert_eq!(normalize_newlines("a\r\nb\rc\n"), "a\nb\nc\n");
        assert_eq!(normalize_newlines("plain"), "plain");
        assert_eq!(normalize_newlines("\r\n\r"), "\n\n");
    }

    #[test]
    fn parses_newline_modes() {
        assert_eq!(
            TypingNewlineMode::parse("enter").unwrap(),
            TypingNewlineMode::Enter
        );
        assert_eq!(
            TypingNewlineMode::parse("shift_enter").unwrap(),
            TypingNewlineMode::ShiftEnter
        );
        assert_eq!(
            TypingNewlineMode::parse("ctrl_enter").unwrap(),
            TypingNewlineMode::CtrlEnter
        );
        assert_eq!(
            TypingNewlineMode::parse("alt_enter").unwrap(),
            TypingNewlineMode::AltEnter
        );
        assert_eq!(
            TypingNewlineMode::parse("space").unwrap(),
            TypingNewlineMode::Space
        );
        assert!(TypingNewlineMode::parse("invalid").is_err());
    }

    #[test]
    fn rejects_unknown_newline_mode() {
        let cancel_flag = std::sync::atomic::AtomicBool::new(false);
        let result =
            type_text_into_focused_field_with_newline("hello", 0, &cancel_flag, "invalid");
        assert!(result.unwrap_err().contains("unsupported newline mode"));
    }
}
