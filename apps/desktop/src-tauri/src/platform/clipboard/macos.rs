#![cfg(target_os = "macos")]

use cocoa::base::{id, nil, BOOL, NO};
use objc::{class, msg_send, sel, sel_impl};
use std::ffi::CString;
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

const MAX_SNAPSHOT_BYTES: usize = 32 * 1024 * 1024;
pub const DEFAULT_PASTE_TIMEOUT_MS: u64 = 800;

const TEXT_TYPE: &str = "public.utf8-plain-text";
const TRANSIENT_TYPE: &str = "org.nspasteboard.TransientType";
const CONCEALED_TYPE: &str = "org.nspasteboard.ConcealedType";

static MACOS_CLIPBOARD_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone)]
pub struct MacOsClipboardSnapshot {
    pub change_count: isize,
    items: Vec<MacOsClipboardItem>,
    exclude_from_history: bool,
}

#[derive(Debug, Clone)]
struct MacOsClipboardItem {
    types: Vec<(String, Vec<u8>)>,
}

struct WriteTextError {
    message: String,
    cleared_change_count: Option<isize>,
}

struct AutoreleasePool(id);

impl AutoreleasePool {
    fn new() -> Result<Self, String> {
        let pool: id = unsafe { msg_send![class!(NSAutoreleasePool), new] };
        if pool == nil {
            Err("failed to create autorelease pool".to_string())
        } else {
            Ok(Self(pool))
        }
    }
}

impl Drop for AutoreleasePool {
    fn drop(&mut self) {
        unsafe {
            let _: () = msg_send![self.0, drain];
        }
    }
}

fn lock_clipboard() -> MutexGuard<'static, ()> {
    MACOS_CLIPBOARD_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn effective_timeout_ms(timeout_ms: u64) -> u64 {
    if timeout_ms == 0 {
        DEFAULT_PASTE_TIMEOUT_MS
    } else {
        timeout_ms
    }
}

fn general_pasteboard() -> Result<id, String> {
    let pasteboard: id = unsafe { msg_send![class!(NSPasteboard), generalPasteboard] };
    if pasteboard == nil {
        Err("NSPasteboard generalPasteboard unavailable".to_string())
    } else {
        Ok(pasteboard)
    }
}

fn read_change_count(pasteboard: id) -> isize {
    unsafe { msg_send![pasteboard, changeCount] }
}

fn ns_string(value: &str) -> Result<id, String> {
    let c_string = CString::new(value).map_err(|_| "string contains NUL byte".to_string())?;
    let string: id =
        unsafe { msg_send![class!(NSString), stringWithUTF8String: c_string.as_ptr()] };
    if string == nil {
        Err(format!("failed to create NSString for {value:?}"))
    } else {
        Ok(string)
    }
}

fn ns_data(bytes: &[u8]) -> id {
    unsafe {
        if bytes.is_empty() {
            msg_send![class!(NSData), data]
        } else {
            msg_send![class!(NSData), dataWithBytes: bytes.as_ptr() length: bytes.len()]
        }
    }
}

fn nsstring_to_string(string: id) -> Result<String, String> {
    if string == nil {
        return Err("clipboard type name is nil".to_string());
    }
    unsafe {
        let utf8: *const std::os::raw::c_char = msg_send![string, UTF8String];
        if utf8.is_null() {
            return Err("clipboard type name is not valid UTF-8".to_string());
        }
        std::ffi::CStr::from_ptr(utf8)
            .to_str()
            .map(str::to_owned)
            .map_err(|_| "clipboard type name is not valid UTF-8".to_string())
    }
}

fn release_object(object: id) {
    if object != nil {
        unsafe {
            let _: () = msg_send![object, release];
        }
    }
}

fn release_objects(objects: &[id]) {
    for object in objects {
        release_object(*object);
    }
}

fn apply_marker(item: id, marker: &str) -> Result<(), String> {
    let empty = ns_string("")?;
    let marker_ns = ns_string(marker)?;
    let ok: BOOL = unsafe { msg_send![item, setString: empty forType: marker_ns] };
    if ok == NO {
        return Err(format!("failed to set clipboard marker {marker}"));
    }
    Ok(())
}

fn apply_exclusion_markers(item: id) -> Result<(), String> {
    for marker in [TRANSIENT_TYPE, CONCEALED_TYPE] {
        apply_marker(item, marker)?;
    }
    Ok(())
}

fn is_exclusion_marker_type(type_name: &str) -> bool {
    matches!(type_name, TRANSIENT_TYPE | CONCEALED_TYPE)
}

fn entries_have_exclusion_marker(entries: &[(String, Vec<u8>)]) -> bool {
    entries
        .iter()
        .any(|(type_name, _)| is_exclusion_marker_type(type_name))
}

fn create_text_item(text: &str, exclude_from_history: bool) -> Result<id, String> {
    let item: id = unsafe {
        let allocated: id = msg_send![class!(NSPasteboardItem), alloc];
        msg_send![allocated, init]
    };
    if item == nil {
        return Err("failed to create NSPasteboardItem".to_string());
    }
    let result = (|| -> Result<(), String> {
        let type_ns = ns_string(TEXT_TYPE)?;
        let value = ns_string(text)?;
        let ok: BOOL = unsafe { msg_send![item, setString: value forType: type_ns] };
        if ok == NO {
            return Err("failed to set clipboard text".to_string());
        }
        if exclude_from_history {
            apply_exclusion_markers(item)?;
        }
        Ok(())
    })();
    if let Err(err) = result {
        release_object(item);
        return Err(err);
    }
    Ok(item)
}

fn create_pasteboard_item(
    entries: &[(String, Vec<u8>)],
    add_exclusion_marker: bool,
) -> Result<id, String> {
    let item: id = unsafe {
        let allocated: id = msg_send![class!(NSPasteboardItem), alloc];
        msg_send![allocated, init]
    };
    if item == nil {
        return Err("failed to create NSPasteboardItem".to_string());
    }
    let has_exclusion_marker = entries_have_exclusion_marker(entries);
    let result = (|| -> Result<(), String> {
        for (type_name, bytes) in entries {
            let type_ns = ns_string(type_name)?;
            let data = ns_data(bytes);
            if data == nil {
                return Err(format!("failed to create NSData for type {type_name}"));
            }
            let ok: BOOL = unsafe { msg_send![item, setData: data forType: type_ns] };
            if ok == NO {
                return Err(format!("failed to set clipboard data for type {type_name}"));
            }
        }
        if add_exclusion_marker && !has_exclusion_marker {
            apply_exclusion_markers(item)?;
        }
        Ok(())
    })();
    if let Err(err) = result {
        release_object(item);
        return Err(err);
    }
    Ok(item)
}

fn write_objects(pasteboard: id, items: &[id]) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let array: id = unsafe {
        let allocated: id = msg_send![class!(NSArray), alloc];
        msg_send![allocated, initWithObjects: items.as_ptr() count: items.len()]
    };
    if array == nil {
        return Err("failed to create NSArray for clipboard items".to_string());
    }
    let ok: BOOL = unsafe { msg_send![pasteboard, writeObjects: array] };
    release_object(array);
    if ok == NO {
        Err("NSPasteboard writeObjects failed".to_string())
    } else {
        Ok(())
    }
}

fn read_items(pasteboard: id) -> Result<Vec<MacOsClipboardItem>, String> {
    let mut items = Vec::new();
    let mut total_bytes: usize = 0;
    unsafe {
        let array: id = msg_send![pasteboard, pasteboardItems];
        if array == nil {
            return Ok(items);
        }
        let count: usize = msg_send![array, count];
        for index in 0..count {
            let item: id = msg_send![array, objectAtIndex: index];
            if item == nil {
                return Err(format!("clipboard item at index {index} is unavailable"));
            }
            let types: id = msg_send![item, types];
            if types == nil {
                return Err(format!("clipboard item at index {index} has no types"));
            }
            let type_count: usize = msg_send![types, count];
            if type_count == 0 {
                return Err(format!("clipboard item at index {index} has no types"));
            }
            let mut entries = Vec::with_capacity(type_count);
            for type_index in 0..type_count {
                let type_ns: id = msg_send![types, objectAtIndex: type_index];
                let type_name = nsstring_to_string(type_ns)
                    .map_err(|err| format!("clipboard item {index} type {type_index}: {err}"))?;
                let data: id = msg_send![item, dataForType: type_ns];
                if data == nil {
                    return Err(format!("clipboard data unavailable for type {type_name}"));
                }
                let length: usize = msg_send![data, length];
                if length > MAX_SNAPSHOT_BYTES
                    || total_bytes.saturating_add(length) > MAX_SNAPSHOT_BYTES
                {
                    return Err(format!(
                        "clipboard snapshot exceeds {MAX_SNAPSHOT_BYTES} byte limit"
                    ));
                }
                if length == 0 {
                    entries.push((type_name, Vec::new()));
                    continue;
                }
                let bytes: *const u8 = msg_send![data, bytes];
                if bytes.is_null() {
                    return Err(format!("clipboard data unavailable for type {type_name}"));
                }
                let slice = std::slice::from_raw_parts(bytes, length);
                total_bytes += length;
                entries.push((type_name, slice.to_vec()));
            }
            items.push(MacOsClipboardItem { types: entries });
        }
    }
    Ok(items)
}

fn snapshot_unlocked(pasteboard: id) -> Result<MacOsClipboardSnapshot, String> {
    let before = read_change_count(pasteboard);
    let items = read_items(pasteboard)?;
    let after = read_change_count(pasteboard);
    if before != after {
        return Err("clipboard changed while taking snapshot".to_string());
    }
    let exclude_from_history = items
        .iter()
        .any(|item| entries_have_exclusion_marker(&item.types));
    Ok(MacOsClipboardSnapshot {
        change_count: before,
        items,
        exclude_from_history,
    })
}

fn write_text_unlocked(
    pasteboard: id,
    text: &str,
    exclude_from_history: bool,
    expected_change_count: isize,
) -> Result<isize, WriteTextError> {
    let item = create_text_item(text, exclude_from_history).map_err(|message| WriteTextError {
        message,
        cleared_change_count: None,
    })?;
    let result = (|| -> Result<isize, WriteTextError> {
        let current_change_count = read_change_count(pasteboard);
        if current_change_count != expected_change_count {
            return Err(WriteTextError {
                message: format!(
                    "clipboard changed before write (expected change count {expected_change_count}, found {current_change_count})"
                ),
                cleared_change_count: None,
            });
        }
        let cleared_change_count: isize = unsafe { msg_send![pasteboard, clearContents] };
        write_objects(pasteboard, &[item]).map_err(|message| WriteTextError {
            message,
            cleared_change_count: Some(cleared_change_count),
        })?;
        Ok(read_change_count(pasteboard))
    })();
    release_object(item);
    result
}

fn restore_snapshot_unlocked(
    pasteboard: id,
    snapshot: &MacOsClipboardSnapshot,
    expected_change_count: isize,
) -> Result<bool, String> {
    if read_change_count(pasteboard) != expected_change_count {
        return Ok(false);
    }
    let mut created = Vec::with_capacity(snapshot.items.len());
    for item in &snapshot.items {
        match create_pasteboard_item(&item.types, snapshot.exclude_from_history) {
            Ok(object) => created.push(object),
            Err(err) => {
                release_objects(&created);
                return Err(err);
            }
        }
    }
    if read_change_count(pasteboard) != expected_change_count {
        release_objects(&created);
        return Ok(false);
    }
    let _: isize = unsafe { msg_send![pasteboard, clearContents] };
    if !created.is_empty() {
        let write_result = write_objects(pasteboard, &created);
        release_objects(&created);
        write_result?;
    }
    Ok(true)
}

fn write_with_snapshot_guard_unlocked(
    pasteboard: id,
    text: &str,
    exclude_from_history: bool,
    snapshot: &MacOsClipboardSnapshot,
) -> Result<isize, String> {
    match write_text_unlocked(
        pasteboard,
        text,
        exclude_from_history,
        snapshot.change_count,
    ) {
        Ok(change_count) => Ok(change_count),
        Err(err) => {
            let restore_detail = match err.cleared_change_count {
                Some(cleared_change_count) => match restore_snapshot_unlocked(
                    pasteboard,
                    snapshot,
                    cleared_change_count,
                ) {
                    Ok(true) => "; previous clipboard restored".to_string(),
                    Ok(false) => {
                        "; previous clipboard changed again and was not restored".to_string()
                    }
                    Err(restore_err) => {
                        format!("; failed to restore previous clipboard: {restore_err}")
                    }
                },
                None => "; previous clipboard left unchanged".to_string(),
            };
            Err(format!(
                "failed to write clipboard text: {}{}",
                err.message, restore_detail
            ))
        }
    }
}

pub fn change_count() -> Result<isize, String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    Ok(read_change_count(pasteboard))
}

pub fn snapshot() -> Result<MacOsClipboardSnapshot, String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    snapshot_unlocked(pasteboard)
}

pub fn write_text(text: &str, exclude_from_history: bool) -> Result<isize, String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    let expected_change_count = read_change_count(pasteboard);
    write_text_unlocked(
        pasteboard,
        text,
        exclude_from_history,
        expected_change_count,
    )
    .map_err(|err| err.message)
}

pub fn restore_snapshot(
    snapshot: &MacOsClipboardSnapshot,
    expected_change_count: isize,
) -> Result<bool, String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    restore_snapshot_unlocked(pasteboard, snapshot, expected_change_count)
}

pub fn copy_text(text: &str, exclude_from_history: bool) -> Result<(), String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    let expected_change_count = read_change_count(pasteboard);
    write_text_unlocked(
        pasteboard,
        text,
        exclude_from_history,
        expected_change_count,
    )
    .map(|_| ())
    .map_err(|err| err.message)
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
    let _pool = AutoreleasePool::new()?;
    let (snapshot, written_change_count) = {
        let _guard = lock_clipboard();
        let pasteboard = general_pasteboard()?;
        let snapshot = snapshot_unlocked(pasteboard)?;
        let written_change_count =
            write_with_snapshot_guard_unlocked(pasteboard, text, exclude_from_history, &snapshot)?;
        (snapshot, written_change_count)
    };

    let send_error = match send_paste_keys() {
        Ok(()) => {
            thread::sleep(Duration::from_millis(effective_timeout_ms(timeout_ms)));
            None
        }
        Err(err) => Some(err),
    };

    let restore_result = (|| -> Result<(), String> {
        let _guard = lock_clipboard();
        let pasteboard = general_pasteboard()?;
        restore_snapshot_unlocked(pasteboard, &snapshot, written_change_count)?;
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

    #[test]
    fn detects_exclusion_markers_in_entries() {
        let transient = vec![(TRANSIENT_TYPE.to_string(), Vec::new())];
        let concealed = vec![(CONCEALED_TYPE.to_string(), Vec::new())];
        let plain = vec![(TEXT_TYPE.to_string(), b"hello".to_vec())];

        assert!(entries_have_exclusion_marker(&transient));
        assert!(entries_have_exclusion_marker(&concealed));
        assert!(!entries_have_exclusion_marker(&plain));
    }
}
