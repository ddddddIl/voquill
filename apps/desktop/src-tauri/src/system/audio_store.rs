use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

use tauri::Manager;

use hound::{SampleFormat, WavReader, WavSpec, WavWriter};

use crate::domain::TranscriptionAudioSnapshot;

const AUDIO_DIR_NAME: &str = "transcription-audio";

fn map_hound_error(err: hound::Error) -> io::Error {
    io::Error::other(err.to_string())
}

fn sanitize_id(id: &str) -> String {
    let mut sanitized = id
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_')
        .collect::<String>();

    if sanitized.is_empty() {
        sanitized = "transcription".to_string();
    }

    sanitized
}

pub fn audio_dir(app: &tauri::AppHandle) -> io::Result<PathBuf> {
    let mut path = app
        .path()
        .app_data_dir()
        .map_err(|err| io::Error::other(err.to_string()))?;
    path.push(AUDIO_DIR_NAME);
    fs::create_dir_all(&path)?;
    Ok(path)
}

/// Removes every stored dictation recording (local data is being cleared).
pub fn delete_all_transcription_audio(app: &tauri::AppHandle) -> io::Result<()> {
    let dir = audio_dir(app)?;
    fs::remove_dir_all(&dir)
}

pub fn audio_path_for(app: &tauri::AppHandle, transcription_id: &str) -> io::Result<PathBuf> {
    let mut path = audio_dir(app)?;
    path.push(format!("{}.wav", sanitize_id(transcription_id)));
    Ok(path)
}

pub fn save_transcription_audio(
    app: &tauri::AppHandle,
    transcription_id: &str,
    samples: &[f32],
    sample_rate: u32,
) -> io::Result<TranscriptionAudioSnapshot> {
    if samples.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Cannot persist empty audio buffer",
        ));
    }

    if sample_rate == 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Audio sample rate must be greater than zero",
        ));
    }

    let path = audio_path_for(app, transcription_id)?;

    let spec = WavSpec {
        channels: 1,
        sample_rate,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };

    let mut writer = WavWriter::create(&path, spec).map_err(map_hound_error)?;
    for sample in samples {
        let normalized = sample.clamp(-1.0, 1.0);
        let quantized = (normalized * i16::MAX as f32).round() as i16;
        writer.write_sample(quantized).map_err(map_hound_error)?;
    }
    writer.finalize().map_err(map_hound_error)?;

    let duration_ms = ((samples.len() as f64 / sample_rate as f64) * 1_000.0).round() as i64;

    Ok(TranscriptionAudioSnapshot {
        file_path: path.to_string_lossy().to_string(),
        duration_ms,
    })
}

fn normalize_lexical(path: &Path) -> Option<PathBuf> {
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => return None,
            Component::CurDir => {}
            component => normalized.push(component.as_os_str()),
        }
    }
    Some(normalized)
}

fn audio_path_denied() -> io::Error {
    io::Error::new(
        io::ErrorKind::PermissionDenied,
        "Refusing to access audio outside of managed directory",
    )
}

pub fn resolve_managed_audio_path(audio_dir: &Path, file_path: &Path) -> io::Result<PathBuf> {
    let normalized_file = normalize_lexical(file_path).ok_or_else(audio_path_denied)?;

    if normalized_file.exists() {
        let canonical_dir = fs::canonicalize(audio_dir)?;
        let canonical_file = fs::canonicalize(&normalized_file)?;
        if !canonical_file.starts_with(&canonical_dir) || canonical_file == canonical_dir {
            return Err(audio_path_denied());
        }
        return Ok(canonical_file);
    }

    let normalized_dir = normalize_lexical(audio_dir).ok_or_else(audio_path_denied)?;
    if !normalized_file.starts_with(&normalized_dir) || normalized_file == normalized_dir {
        return Err(audio_path_denied());
    }
    Ok(normalized_file)
}

pub fn delete_audio_file_in_dir(audio_dir: &Path, file_path: &Path) -> io::Result<()> {
    let resolved = resolve_managed_audio_path(audio_dir, file_path)?;

    match fs::remove_file(&resolved) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err),
    }
}

pub fn delete_audio_file(app: &tauri::AppHandle, file_path: &Path) -> io::Result<()> {
    let audio_dir = audio_dir(app)?;
    delete_audio_file_in_dir(&audio_dir, file_path)
}

pub fn load_audio_samples(path: &Path) -> io::Result<(Vec<f32>, u32)> {
    let mut reader = WavReader::open(path).map_err(map_hound_error)?;
    let spec = reader.spec();

    if spec.sample_rate == 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Audio file missing sample rate",
        ));
    }

    if spec.channels == 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Audio file missing channel information",
        ));
    }

    let channels = spec.channels as usize;
    let capacity = reader.duration() as usize / channels.max(1);
    let mut samples = Vec::with_capacity(capacity);

    match spec.sample_format {
        SampleFormat::Float => {
            if channels == 1 {
                for sample in reader.samples::<f32>() {
                    let value = sample.map_err(|err| {
                        io::Error::new(io::ErrorKind::InvalidData, err.to_string())
                    })?;
                    if value.is_finite() {
                        samples.push(value);
                    }
                }
            } else {
                let mut frame = Vec::with_capacity(channels);
                let mut iter = reader.samples::<f32>();

                loop {
                    frame.clear();
                    for _ in 0..channels {
                        match iter.next() {
                            Some(Ok(value)) => frame.push(value),
                            Some(Err(err)) => {
                                return Err(io::Error::new(
                                    io::ErrorKind::InvalidData,
                                    err.to_string(),
                                ));
                            }
                            None => {
                                if frame.is_empty() {
                                    break;
                                } else {
                                    return Err(io::Error::new(
                                        io::ErrorKind::UnexpectedEof,
                                        "Audio frame truncated",
                                    ));
                                }
                            }
                        }
                    }

                    if frame.is_empty() {
                        break;
                    }

                    let mut sum = 0.0f32;
                    let mut count = 0usize;
                    for value in &frame {
                        if value.is_finite() {
                            sum += *value;
                            count += 1;
                        }
                    }

                    if count > 0 {
                        samples.push(sum / count as f32);
                    }
                }
            }
        }
        SampleFormat::Int => {
            if spec.bits_per_sample != 16 {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("Unsupported PCM bit depth: {}", spec.bits_per_sample),
                ));
            }

            let scale = i16::MAX as f32;

            if channels == 1 {
                for sample in reader.samples::<i16>() {
                    let value = sample.map_err(|err| {
                        io::Error::new(io::ErrorKind::InvalidData, err.to_string())
                    })? as f32
                        / scale;
                    samples.push(value.clamp(-1.0, 1.0));
                }
            } else {
                let mut frame = Vec::with_capacity(channels);
                let mut iter = reader.samples::<i16>();

                loop {
                    frame.clear();
                    for _ in 0..channels {
                        match iter.next() {
                            Some(Ok(value)) => frame.push(value),
                            Some(Err(err)) => {
                                return Err(io::Error::new(
                                    io::ErrorKind::InvalidData,
                                    err.to_string(),
                                ));
                            }
                            None => {
                                if frame.is_empty() {
                                    break;
                                } else {
                                    return Err(io::Error::new(
                                        io::ErrorKind::UnexpectedEof,
                                        "Audio frame truncated",
                                    ));
                                }
                            }
                        }
                    }

                    if frame.is_empty() {
                        break;
                    }

                    let mut sum = 0.0f32;
                    let mut count = 0usize;

                    for value in &frame {
                        sum += (*value as f32) / scale;
                        count += 1;
                    }

                    if count > 0 {
                        samples.push((sum / count as f32).clamp(-1.0, 1.0));
                    }
                }
            }
        }
    }

    if samples.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Audio file did not contain usable samples",
        ));
    }

    Ok((samples, spec.sample_rate))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_root(name: &str) -> PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!(
            "voquill-audio-store-{}-{}-{name}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn delete_refuses_parent_dir_traversal_outside_managed_directory() {
        let root = temp_root("traversal");
        let audio_dir = root.join("transcription-audio");
        let outside_dir = root.join("outside");
        fs::create_dir_all(&audio_dir).unwrap();
        fs::create_dir_all(&outside_dir).unwrap();
        let victim = outside_dir.join("victim.wav");
        fs::write(&victim, b"keep me").unwrap();

        let traversal = audio_dir.join("..").join("outside").join("victim.wav");
        let err = delete_audio_file_in_dir(&audio_dir, &traversal).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::PermissionDenied);
        assert!(victim.exists());

        let direct = resolve_managed_audio_path(&audio_dir, &victim).unwrap_err();
        assert_eq!(direct.kind(), io::ErrorKind::PermissionDenied);

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn delete_removes_managed_audio_and_ignores_missing_files() {
        let root = temp_root("managed");
        let audio_dir = root.join("transcription-audio");
        fs::create_dir_all(&audio_dir).unwrap();
        let managed = audio_dir.join("clip.wav");
        fs::write(&managed, b"audio").unwrap();

        delete_audio_file_in_dir(&audio_dir, &managed).unwrap();
        assert!(!managed.exists());

        delete_audio_file_in_dir(&audio_dir, &managed).unwrap();

        let nested = audio_dir.join("..").join("clip.wav");
        assert_eq!(
            delete_audio_file_in_dir(&audio_dir, &nested)
                .unwrap_err()
                .kind(),
            io::ErrorKind::PermissionDenied
        );

        fs::remove_dir_all(&root).unwrap();
    }
}
