use sqlx::{sqlite::SqliteRow, Row, SqlitePool};

use crate::domain::{Transcription, TranscriptionAudioSnapshot};

fn serialize_warnings(warnings: &Option<Vec<String>>) -> Option<String> {
    warnings
        .as_ref()
        .and_then(|list| serde_json::to_string(list).ok())
}

fn row_to_transcription(row: SqliteRow) -> Result<Transcription, sqlx::Error> {
    let audio_path: Option<String> = row.try_get("audio_path")?;
    let audio_duration: Option<i64> = row.try_get("audio_duration_ms")?;
    let warnings_json: Option<String> = row.try_get("warnings_json")?;

    let audio = audio_path.map(|file_path| TranscriptionAudioSnapshot {
        file_path,
        duration_ms: audio_duration.unwrap_or_default(),
    });
    let warnings = warnings_json.and_then(|json| serde_json::from_str::<Vec<String>>(&json).ok());
    let remote_status: Option<String> = row.try_get("remote_status")?;
    let remote_device_id: Option<String> = row.try_get("remote_device_id")?;

    Ok(Transcription {
        id: row.get::<String, _>("id"),
        transcript: row.get::<String, _>("transcript"),
        timestamp: row.get::<i64, _>("timestamp"),
        audio,
        model_size: row.try_get::<Option<String>, _>("model_size")?,
        inference_device: row.try_get::<Option<String>, _>("inference_device")?,
        raw_transcript: row.try_get::<Option<String>, _>("raw_transcript")?,
        sanitized_transcript: row.try_get::<Option<String>, _>("sanitized_transcript")?,
        transcription_prompt: row.try_get::<Option<String>, _>("transcription_prompt")?,
        post_process_prompt: row.try_get::<Option<String>, _>("post_process_prompt")?,
        transcription_api_key_id: row.try_get::<Option<String>, _>("transcription_api_key_id")?,
        post_process_api_key_id: row.try_get::<Option<String>, _>("post_process_api_key_id")?,
        transcription_mode: row.try_get::<Option<String>, _>("transcription_mode")?,
        post_process_mode: row.try_get::<Option<String>, _>("post_process_mode")?,
        post_process_device: row.try_get::<Option<String>, _>("post_process_device")?,
        transcription_duration_ms: row.try_get::<Option<i64>, _>("transcription_duration_ms")?,
        postprocess_duration_ms: row.try_get::<Option<i64>, _>("postprocess_duration_ms")?,
        warnings,
        remote_status,
        remote_device_id,
    })
}

pub async fn insert_transcription(
    pool: SqlitePool,
    transcription: &Transcription,
) -> Result<Transcription, sqlx::Error> {
    sqlx::query(
        "INSERT INTO transcriptions (
             id,
             transcript,
             timestamp,
             audio_path,
             audio_duration_ms,
             model_size,
             inference_device,
             raw_transcript,
             sanitized_transcript,
             transcription_prompt,
             post_process_prompt,
             transcription_api_key_id,
             post_process_api_key_id,
             transcription_mode,
             post_process_mode,
             post_process_device,
             transcription_duration_ms,
             postprocess_duration_ms,
             warnings_json,
             remote_status,
             remote_device_id
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)",
    )
    .bind(&transcription.id)
    .bind(&transcription.transcript)
    .bind(transcription.timestamp)
    .bind(
        transcription
            .audio
            .as_ref()
            .map(|audio| audio.file_path.as_str()),
    )
    .bind(transcription.audio.as_ref().map(|audio| audio.duration_ms))
    .bind(transcription.model_size.as_deref())
    .bind(transcription.inference_device.as_deref())
    .bind(transcription.raw_transcript.as_deref())
    .bind(transcription.sanitized_transcript.as_deref())
    .bind(transcription.transcription_prompt.as_deref())
    .bind(transcription.post_process_prompt.as_deref())
    .bind(transcription.transcription_api_key_id.as_deref())
    .bind(transcription.post_process_api_key_id.as_deref())
    .bind(transcription.transcription_mode.as_deref())
    .bind(transcription.post_process_mode.as_deref())
    .bind(transcription.post_process_device.as_deref())
    .bind(transcription.transcription_duration_ms)
    .bind(transcription.postprocess_duration_ms)
    .bind(serialize_warnings(&transcription.warnings))
    .bind(transcription.remote_status.as_deref())
    .bind(transcription.remote_device_id.as_deref())
    .execute(&pool)
    .await?;

    Ok(transcription.clone())
}

pub async fn fetch_transcriptions(
    pool: SqlitePool,
    limit: u32,
    offset: u32,
) -> Result<Vec<Transcription>, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT id,
                transcript,
                timestamp,
                audio_path,
                audio_duration_ms,
                model_size,
                inference_device,
                raw_transcript,
                sanitized_transcript,
                transcription_prompt,
                post_process_prompt,
                transcription_api_key_id,
                post_process_api_key_id,
                transcription_mode,
                post_process_mode,
                post_process_device,
                transcription_duration_ms,
                postprocess_duration_ms,
                warnings_json,
                remote_status,
                remote_device_id
         FROM transcriptions
         ORDER BY timestamp DESC, rowid DESC
         LIMIT ?1 OFFSET ?2",
    )
    .bind(limit as i64)
    .bind(offset as i64)
    .fetch_all(&pool)
    .await?;

    let mut transcriptions = Vec::with_capacity(rows.len());

    for row in rows {
        transcriptions.push(row_to_transcription(row)?);
    }

    Ok(transcriptions)
}

pub async fn update_transcription(
    pool: SqlitePool,
    transcription: &Transcription,
) -> Result<Transcription, sqlx::Error> {
    sqlx::query(
        "UPDATE transcriptions
         SET transcript = ?2,
             timestamp = ?3,
             audio_path = ?4,
             audio_duration_ms = ?5,
             model_size = ?6,
             inference_device = ?7,
             raw_transcript = ?8,
             sanitized_transcript = ?9,
             transcription_prompt = ?10,
             post_process_prompt = ?11,
             transcription_api_key_id = ?12,
             post_process_api_key_id = ?13,
             transcription_mode = ?14,
             post_process_mode = ?15,
             post_process_device = ?16,
             transcription_duration_ms = ?17,
             postprocess_duration_ms = ?18,
             warnings_json = ?19,
             remote_status = ?20,
             remote_device_id = ?21
         WHERE id = ?1",
    )
    .bind(&transcription.id)
    .bind(&transcription.transcript)
    .bind(transcription.timestamp)
    .bind(
        transcription
            .audio
            .as_ref()
            .map(|audio| audio.file_path.as_str()),
    )
    .bind(transcription.audio.as_ref().map(|audio| audio.duration_ms))
    .bind(transcription.model_size.as_deref())
    .bind(transcription.inference_device.as_deref())
    .bind(transcription.raw_transcript.as_deref())
    .bind(transcription.sanitized_transcript.as_deref())
    .bind(transcription.transcription_prompt.as_deref())
    .bind(transcription.post_process_prompt.as_deref())
    .bind(transcription.transcription_api_key_id.as_deref())
    .bind(transcription.post_process_api_key_id.as_deref())
    .bind(transcription.transcription_mode.as_deref())
    .bind(transcription.post_process_mode.as_deref())
    .bind(transcription.post_process_device.as_deref())
    .bind(transcription.transcription_duration_ms)
    .bind(transcription.postprocess_duration_ms)
    .bind(serialize_warnings(&transcription.warnings))
    .bind(transcription.remote_status.as_deref())
    .bind(transcription.remote_device_id.as_deref())
    .execute(&pool)
    .await?;

    let row = sqlx::query(
        "SELECT id,
                transcript,
                timestamp,
                audio_path,
                audio_duration_ms,
                model_size,
                inference_device,
                raw_transcript,
                sanitized_transcript,
                transcription_prompt,
                post_process_prompt,
                transcription_api_key_id,
                post_process_api_key_id,
                transcription_mode,
                post_process_mode,
                post_process_device,
                transcription_duration_ms,
                postprocess_duration_ms,
                warnings_json,
                remote_status,
                remote_device_id
         FROM transcriptions
         WHERE id = ?1",
    )
    .bind(&transcription.id)
    .fetch_optional(&pool)
    .await?
    .ok_or(sqlx::Error::RowNotFound)?;

    row_to_transcription(row)
}

pub async fn delete_transcription(
    pool: SqlitePool,
    id: &str,
) -> Result<Option<String>, sqlx::Error> {
    let mut transaction = pool.begin().await?;

    let audio_path: Option<String> = sqlx::query_scalar::<_, Option<String>>(
        "SELECT audio_path
         FROM transcriptions
         WHERE id = ?1",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await?
    .flatten();

    sqlx::query(
        "DELETE FROM transcriptions
         WHERE id = ?1",
    )
    .bind(id)
    .execute(&mut *transaction)
    .await?;

    transaction.commit().await?;

    Ok(audio_path)
}

pub fn clamp_prune_max_count(max_count: u32) -> u32 {
    max_count.max(1)
}

pub async fn fetch_prunable_transcriptions(
    pool: SqlitePool,
    max_count: u32,
) -> Result<Vec<(String, Option<String>)>, sqlx::Error> {
    let max_count = clamp_prune_max_count(max_count);
    let rows = sqlx::query(
        "SELECT id, audio_path
         FROM transcriptions
         ORDER BY timestamp DESC, rowid DESC
         LIMIT -1 OFFSET ?1",
    )
    .bind(max_count as i64)
    .fetch_all(&pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|row| {
            (
                row.get::<String, _>("id"),
                row.get::<Option<String>, _>("audio_path"),
            )
        })
        .collect())
}

pub async fn delete_transcriptions(pool: SqlitePool, ids: &[String]) -> Result<(), sqlx::Error> {
    if ids.is_empty() {
        return Ok(());
    }

    let mut transaction = pool.begin().await?;
    for id in ids {
        sqlx::query(
            "DELETE FROM transcriptions
             WHERE id = ?1",
        )
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    }
    transaction.commit().await?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::TranscriptionAudioSnapshot;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        for migration in crate::db::migrations() {
            sqlx::raw_sql(migration.sql).execute(&pool).await.unwrap();
        }
        pool
    }

    fn transcription(id: &str, timestamp: i64, failed: bool) -> Transcription {
        Transcription {
            id: id.to_string(),
            transcript: if failed {
                String::new()
            } else {
                format!("transcript {id}")
            },
            timestamp,
            audio: if failed {
                None
            } else {
                Some(TranscriptionAudioSnapshot {
                    file_path: format!("{id}.wav"),
                    duration_ms: 1000,
                })
            },
            model_size: None,
            inference_device: None,
            raw_transcript: None,
            sanitized_transcript: None,
            transcription_prompt: None,
            post_process_prompt: None,
            transcription_api_key_id: None,
            post_process_api_key_id: None,
            transcription_mode: None,
            post_process_mode: None,
            post_process_device: None,
            transcription_duration_ms: None,
            postprocess_duration_ms: None,
            warnings: None,
            remote_status: None,
            remote_device_id: None,
        }
    }

    #[test]
    fn prune_keeps_newest_by_timestamp_and_removes_failed_records() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            for item in [
                transcription("oldest", 100, false),
                transcription("failed-middle", 150, true),
                transcription("tie-older", 200, false),
                transcription("tie-newer", 200, false),
                transcription("newest", 300, false),
            ] {
                insert_transcription(pool.clone(), &item).await.unwrap();
            }

            let stale = fetch_prunable_transcriptions(pool.clone(), 2)
                .await
                .unwrap();
            let stale_ids: Vec<String> = stale.iter().map(|(id, _)| id.clone()).collect();
            assert_eq!(stale_ids, vec!["tie-older", "failed-middle", "oldest"]);
            assert_eq!(stale[1].1, None);

            delete_transcriptions(pool.clone(), &stale_ids)
                .await
                .unwrap();

            let remaining: Vec<String> = sqlx::query_scalar(
                "SELECT id FROM transcriptions ORDER BY timestamp DESC, rowid DESC",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(remaining, vec!["newest", "tie-newer"]);
        });
    }

    #[test]
    fn prune_with_zero_max_count_keeps_the_newest_record() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            for item in [
                transcription("older", 100, false),
                transcription("newest", 200, false),
            ] {
                insert_transcription(pool.clone(), &item).await.unwrap();
            }

            assert_eq!(clamp_prune_max_count(0), 1);

            let stale = fetch_prunable_transcriptions(pool.clone(), 0)
                .await
                .unwrap();
            let stale_ids: Vec<String> = stale.into_iter().map(|(id, _)| id).collect();
            assert_eq!(stale_ids, vec!["older"]);
        });
    }

    #[test]
    fn list_uses_the_same_newest_first_order_as_prune() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            for item in [
                transcription("tie-older", 200, false),
                transcription("tie-newer", 200, false),
                transcription("newest", 300, false),
            ] {
                insert_transcription(pool.clone(), &item).await.unwrap();
            }

            let listed = fetch_transcriptions(pool.clone(), 10, 0).await.unwrap();
            let listed_ids: Vec<String> = listed.into_iter().map(|item| item.id).collect();
            assert_eq!(listed_ids, vec!["newest", "tie-newer", "tie-older"]);

            let stale = fetch_prunable_transcriptions(pool.clone(), 1)
                .await
                .unwrap();
            let stale_ids: Vec<String> = stale.into_iter().map(|(id, _)| id).collect();
            assert_eq!(stale_ids, vec!["tie-newer", "tie-older"]);
        });
    }

    #[test]
    fn delete_handles_null_audio_path_and_returns_stored_path() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            insert_transcription(pool.clone(), &transcription("no-audio", 100, true))
                .await
                .unwrap();
            insert_transcription(pool.clone(), &transcription("with-audio", 200, false))
                .await
                .unwrap();

            assert_eq!(
                delete_transcription(pool.clone(), "no-audio").await.unwrap(),
                None
            );
            assert_eq!(
                delete_transcription(pool.clone(), "with-audio")
                    .await
                    .unwrap(),
                Some("with-audio.wav".to_string())
            );
            assert_eq!(
                delete_transcription(pool.clone(), "missing").await.unwrap(),
                None
            );

            let remaining: Vec<String> = sqlx::query_scalar("SELECT id FROM transcriptions")
                .fetch_all(&pool)
                .await
                .unwrap();
            assert!(remaining.is_empty());
        });
    }
}
