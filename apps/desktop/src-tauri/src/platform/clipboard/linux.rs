#![cfg(target_os = "linux")]

use arboard::{Clipboard, ImageData, SetExtLinux};
use std::path::PathBuf;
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
    FileList(Vec<PathBuf>),
    Html(String),
    Unsupported,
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

trait SnapshotReader {
    fn read_text(&mut self) -> Result<String, arboard::Error>;
    fn read_image(&mut self) -> Result<ImageData<'static>, arboard::Error>;
    fn read_file_list(&mut self) -> Result<Vec<PathBuf>, arboard::Error>;
    fn read_html(&mut self) -> Result<String, arboard::Error>;
}

impl SnapshotReader for Clipboard {
    fn read_text(&mut self) -> Result<String, arboard::Error> {
        self.get().text()
    }

    fn read_image(&mut self) -> Result<ImageData<'static>, arboard::Error> {
        self.get().image()
    }

    fn read_file_list(&mut self) -> Result<Vec<PathBuf>, arboard::Error> {
        self.get().file_list()
    }

    fn read_html(&mut self) -> Result<String, arboard::Error> {
        self.get().html()
    }
}

fn capture_snapshot(clipboard: &mut Clipboard) -> Result<ClipboardSnapshot, String> {
    capture_snapshot_from(clipboard)
}

fn capture_snapshot_from(reader: &mut impl SnapshotReader) -> Result<ClipboardSnapshot, String> {
    match reader.read_file_list() {
        Ok(files) if !files.is_empty() => return Ok(ClipboardSnapshot::FileList(files)),
        Ok(_) | Err(arboard::Error::ContentNotAvailable) => {}
        Err(err) => return Err(format!("failed to read clipboard file list: {err}")),
    }
    match reader.read_text() {
        Ok(text) => return Ok(ClipboardSnapshot::Text(text)),
        Err(arboard::Error::ContentNotAvailable) => {}
        Err(err) => return Err(format!("failed to read clipboard text: {err}")),
    }
    match reader.read_image() {
        Ok(image) => return Ok(ClipboardSnapshot::Image(image)),
        Err(arboard::Error::ContentNotAvailable) => {}
        Err(err) => return Err(format!("failed to read clipboard image: {err}")),
    }
    match reader.read_html() {
        Ok(html) if !html.is_empty() => return Ok(ClipboardSnapshot::Html(html)),
        Ok(_) | Err(arboard::Error::ContentNotAvailable) => {}
        Err(err) => return Err(format!("failed to read clipboard html: {err}")),
    }
    Ok(ClipboardSnapshot::Unsupported)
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

trait SnapshotWriter {
    fn write_text(&mut self, text: &str, exclude_from_history: bool) -> Result<(), arboard::Error>;
    fn write_image(
        &mut self,
        image: ImageData<'static>,
        exclude_from_history: bool,
    ) -> Result<(), arboard::Error>;
    fn write_file_list(
        &mut self,
        files: &[PathBuf],
        exclude_from_history: bool,
    ) -> Result<(), arboard::Error>;
    fn write_html(&mut self, html: &str, exclude_from_history: bool) -> Result<(), arboard::Error>;
}

impl SnapshotWriter for Clipboard {
    fn write_text(&mut self, text: &str, exclude_from_history: bool) -> Result<(), arboard::Error> {
        let set = self.set();
        let set = if exclude_from_history {
            set.exclude_from_history()
        } else {
            set
        };
        set.text(text.to_string())
    }

    fn write_image(
        &mut self,
        image: ImageData<'static>,
        exclude_from_history: bool,
    ) -> Result<(), arboard::Error> {
        let set = self.set();
        let set = if exclude_from_history {
            set.exclude_from_history()
        } else {
            set
        };
        set.image(image)
    }

    fn write_file_list(
        &mut self,
        files: &[PathBuf],
        exclude_from_history: bool,
    ) -> Result<(), arboard::Error> {
        let set = self.set();
        let set = if exclude_from_history {
            set.exclude_from_history()
        } else {
            set
        };
        set.file_list(files)
    }

    fn write_html(&mut self, html: &str, exclude_from_history: bool) -> Result<(), arboard::Error> {
        let set = self.set();
        let set = if exclude_from_history {
            set.exclude_from_history()
        } else {
            set
        };
        set.html(html.to_string(), None)
    }
}

fn restore_into(
    writer: &mut impl SnapshotWriter,
    snapshot: ClipboardSnapshot,
    exclude_from_history: bool,
) -> Result<(), String> {
    match snapshot {
        ClipboardSnapshot::Text(text) => writer
            .write_text(&text, exclude_from_history)
            .map_err(|err| format!("failed to restore clipboard text: {err}")),
        ClipboardSnapshot::Image(image) => writer
            .write_image(image, exclude_from_history)
            .map_err(|err| format!("failed to restore clipboard image: {err}")),
        ClipboardSnapshot::FileList(files) => writer
            .write_file_list(&files, exclude_from_history)
            .map_err(|err| format!("failed to restore clipboard file list: {err}")),
        ClipboardSnapshot::Html(html) => writer
            .write_html(&html, exclude_from_history)
            .map_err(|err| format!("failed to restore clipboard html: {err}")),
        ClipboardSnapshot::Unsupported => Ok(()),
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
        restore_into(&mut *clipboard, snapshot, exclude_from_history)?;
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
        restore_into(&mut *clipboard, snapshot, exclude_from_history)?;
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

#[cfg(test)]
mod tests {
    use super::*;

    struct FakeReader {
        text: Option<String>,
        file_list: Option<Vec<PathBuf>>,
        html: Option<String>,
    }

    impl SnapshotReader for FakeReader {
        fn read_text(&mut self) -> Result<String, arboard::Error> {
            self.text
                .clone()
                .ok_or(arboard::Error::ContentNotAvailable)
        }

        fn read_image(&mut self) -> Result<ImageData<'static>, arboard::Error> {
            Err(arboard::Error::ContentNotAvailable)
        }

        fn read_file_list(&mut self) -> Result<Vec<PathBuf>, arboard::Error> {
            self.file_list
                .clone()
                .ok_or(arboard::Error::ContentNotAvailable)
        }

        fn read_html(&mut self) -> Result<String, arboard::Error> {
            self.html
                .clone()
                .ok_or(arboard::Error::ContentNotAvailable)
        }
    }

    #[derive(Default)]
    struct FakeWriter {
        writes: Vec<(String, bool)>,
    }

    impl SnapshotWriter for FakeWriter {
        fn write_text(
            &mut self,
            text: &str,
            exclude_from_history: bool,
        ) -> Result<(), arboard::Error> {
            self.writes.push((format!("text:{text}"), exclude_from_history));
            Ok(())
        }

        fn write_image(
            &mut self,
            _image: ImageData<'static>,
            exclude_from_history: bool,
        ) -> Result<(), arboard::Error> {
            self.writes.push(("image".to_string(), exclude_from_history));
            Ok(())
        }

        fn write_file_list(
            &mut self,
            files: &[PathBuf],
            exclude_from_history: bool,
        ) -> Result<(), arboard::Error> {
            self.writes
                .push((format!("files:{}", files.len()), exclude_from_history));
            Ok(())
        }

        fn write_html(
            &mut self,
            html: &str,
            exclude_from_history: bool,
        ) -> Result<(), arboard::Error> {
            self.writes.push((format!("html:{html}"), exclude_from_history));
            Ok(())
        }
    }

    #[test]
    fn captures_file_list_from_file_clipboard() {
        let mut reader = FakeReader {
            text: None,
            file_list: Some(vec![PathBuf::from("/tmp/a.txt")]),
            html: None,
        };

        match capture_snapshot_from(&mut reader).unwrap() {
            ClipboardSnapshot::FileList(files) => {
                assert_eq!(files, vec![PathBuf::from("/tmp/a.txt")]);
            }
            other => panic!("unexpected snapshot: {other:?}"),
        }
    }

    #[test]
    fn captures_html_when_no_text_or_image_is_available() {
        let mut reader = FakeReader {
            text: None,
            file_list: None,
            html: Some("<b>hello</b>".to_string()),
        };

        match capture_snapshot_from(&mut reader).unwrap() {
            ClipboardSnapshot::Html(html) => assert_eq!(html, "<b>hello</b>"),
            other => panic!("unexpected snapshot: {other:?}"),
        }
    }

    #[test]
    fn captures_text_before_html() {
        let mut reader = FakeReader {
            text: Some("hello".to_string()),
            file_list: None,
            html: Some("<b>hello</b>".to_string()),
        };

        match capture_snapshot_from(&mut reader).unwrap() {
            ClipboardSnapshot::Text(text) => assert_eq!(text, "hello"),
            other => panic!("unexpected snapshot: {other:?}"),
        }
    }

    #[test]
    fn marks_unrecognized_clipboard_content_as_unsupported() {
        let mut reader = FakeReader {
            text: None,
            file_list: None,
            html: None,
        };

        assert!(matches!(
            capture_snapshot_from(&mut reader).unwrap(),
            ClipboardSnapshot::Unsupported
        ));
    }

    #[test]
    fn restoring_unsupported_snapshot_leaves_clipboard_untouched() {
        let mut writer = FakeWriter::default();

        restore_into(&mut writer, ClipboardSnapshot::Unsupported, false).unwrap();

        assert!(writer.writes.is_empty());
    }

    #[test]
    fn restores_file_list_and_html_with_exclusion_state() {
        let mut writer = FakeWriter::default();

        restore_into(
            &mut writer,
            ClipboardSnapshot::FileList(vec![PathBuf::from("/tmp/a.txt")]),
            true,
        )
        .unwrap();
        restore_into(
            &mut writer,
            ClipboardSnapshot::Html("<b>hello</b>".to_string()),
            false,
        )
        .unwrap();

        assert_eq!(
            writer.writes,
            vec![
                ("files:1".to_string(), true),
                ("html:<b>hello</b>".to_string(), false),
            ]
        );
    }
}
