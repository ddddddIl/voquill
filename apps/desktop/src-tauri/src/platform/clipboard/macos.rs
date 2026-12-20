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
}

#[derive(Debug, Clone)]
struct MacOsClipboardItem {
    types: Vec<(String, Vec<u8>)>,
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

fn nsstring_to_string(string: id) -> Option<String> {
    if string == nil {
        return None;
    }
    unsafe {
        let utf8: *const std::os::raw::c_char = msg_send![string, UTF8String];
        if utf8.is_null() {
            return None;
        }
        Some(
            std::ffi::CStr::from_ptr(utf8)
                .to_string_lossy()
                .into_owned(),
        )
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

fn apply_exclusion_markers(item: id) -> Result<(), String> {
    let empty = ns_string("")?;
    for marker in [TRANSIENT_TYPE, CONCEALED_TYPE] {
        let marker_ns = ns_string(marker)?;
        let ok: BOOL = unsafe { msg_send![item, setString: empty forType: marker_ns] };
        if ok == NO {
            return Err(format!("failed to set clipboard marker {marker}"));
        }
    }
    Ok(())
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
    exclude_from_history: bool,
) -> Result<id, String> {
    let item: id = unsafe {
        let allocated: id = msg_send![class!(NSPasteboardItem), alloc];
        msg_send![allocated, init]
    };
    if item == nil {
        return Err("failed to create NSPasteboardItem".to_string());
    }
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
    unsafe {
        let array: id = msg_send![pasteboard, pasteboardItems];
        if array == nil {
            return Ok(items);
        }
        let count: usize = msg_send![array, count];
        for index in 0..count {
            let item: id = msg_send![array, objectAtIndex: index];
            if item == nil {
                continue;
            }
            let types: id = msg_send![item, types];
            if types == nil {
                continue;
            }
            let type_count: usize = msg_send![types, count];
            let mut entries = Vec::with_capacity(type_count);
            let mut total_bytes: usize = 0;
            let mut oversized = false;
            for type_index in 0..type_count {
                let type_ns: id = msg_send![types, objectAtIndex: type_index];
                let Some(type_name) = nsstring_to_string(type_ns) else {
                    continue;
                };
                let data: id = msg_send![item, dataForType: type_ns];
                if data == nil {
                    continue;
                }
                let length: usize = msg_send![data, length];
                if length > MAX_SNAPSHOT_BYTES
                    || total_bytes.saturating_add(length) > MAX_SNAPSHOT_BYTES
                {
                    oversized = true;
                    break;
                }
                if length == 0 {
                    entries.push((type_name, Vec::new()));
                    continue;
                }
                let bytes: *const u8 = msg_send![data, bytes];
                if bytes.is_null() {
                    continue;
                }
                let slice = std::slice::from_raw_parts(bytes, length);
                total_bytes += length;
                entries.push((type_name, slice.to_vec()));
            }
            if oversized || entries.is_empty() {
                continue;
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
    Ok(MacOsClipboardSnapshot {
        change_count: before,
        items,
    })
}

fn write_text_unlocked(
    pasteboard: id,
    text: &str,
    exclude_from_history: bool,
) -> Result<isize, String> {
    let _: isize = unsafe { msg_send![pasteboard, clearContents] };
    let item = create_text_item(text, exclude_from_history)?;
    let write_result = write_objects(pasteboard, &[item]);
    release_object(item);
    write_result?;
    Ok(read_change_count(pasteboard))
}

fn restore_snapshot_unlocked(
    pasteboard: id,
    snapshot: &MacOsClipboardSnapshot,
    expected_change_count: isize,
    exclude_from_history: bool,
) -> Result<bool, String> {
    if read_change_count(pasteboard) != expected_change_count {
        return Ok(false);
    }
    let mut created = Vec::with_capacity(snapshot.items.len());
    for item in &snapshot.items {
        match create_pasteboard_item(&item.types, exclude_from_history) {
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
    write_text_unlocked(pasteboard, text, exclude_from_history)
}

pub fn restore_snapshot(
    snapshot: &MacOsClipboardSnapshot,
    expected_change_count: isize,
    exclude_from_history: bool,
) -> Result<bool, String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    restore_snapshot_unlocked(
        pasteboard,
        snapshot,
        expected_change_count,
        exclude_from_history,
    )
}

pub fn copy_text(text: &str, exclude_from_history: bool) -> Result<(), String> {
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    write_text_unlocked(pasteboard, text, exclude_from_history).map(|_| ())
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
    let _guard = lock_clipboard();
    let _pool = AutoreleasePool::new()?;
    let pasteboard = general_pasteboard()?;
    let snapshot = snapshot_unlocked(pasteboard)?;
    let written_change_count = write_text_unlocked(pasteboard, text, exclude_from_history)?;

    if let Err(err) = send_paste_keys() {
        if read_change_count(pasteboard) == written_change_count {
            if let Err(restore_err) = restore_snapshot_unlocked(
                pasteboard,
                &snapshot,
                written_change_count,
                exclude_from_history,
            ) {
                return Err(format!(
                    "failed to send paste keys: {err}; failed to restore clipboard: {restore_err}"
                ));
            }
        }
        return Err(format!("failed to send paste keys: {err}"));
    }

    thread::sleep(Duration::from_millis(effective_timeout_ms(timeout_ms)));
    let _restored = restore_snapshot_unlocked(
        pasteboard,
        &snapshot,
        written_change_count,
        exclude_from_history,
    )?;
    Ok(())
}
