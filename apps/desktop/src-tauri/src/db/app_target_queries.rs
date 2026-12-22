use chrono::Utc;
use sqlx::sqlite::SqliteRow;
use sqlx::{Row, SqlitePool};

use crate::domain::AppTarget;

fn row_to_app_target(row: &SqliteRow) -> Result<AppTarget, sqlx::Error> {
    let insertion_method = crate::db::normalize_insertion_method(
        row.try_get("insertion_method")?,
        false,
    );
    let typing_newline_mode = crate::db::normalize_typing_newline_mode(
        insertion_method.as_deref(),
        row.try_get("typing_newline_mode")?,
    );
    Ok(AppTarget {
        id: row.get("id"),
        name: row.get("name"),
        created_at: row.get("created_at"),
        tone_id: row.try_get("tone_id")?,
        icon_path: row.try_get("icon_path")?,
        paste_keybind: row.try_get("paste_keybind")?,
        insertion_method,
        typing_speed_ms: row.try_get("typing_speed_ms")?,
        typing_newline_mode,
        clipboard_exclude_history: row.try_get("clipboard_exclude_history")?,
    })
}

#[allow(clippy::too_many_arguments)]
pub async fn upsert_app_target(
    pool: SqlitePool,
    id: &str,
    name: &str,
    tone_id: Option<String>,
    icon_path: Option<String>,
    paste_keybind: Option<String>,
    insertion_method: Option<String>,
    typing_speed_ms: Option<i64>,
    typing_newline_mode: Option<String>,
    clipboard_exclude_history: Option<bool>,
) -> Result<AppTarget, sqlx::Error> {
    let existing_created_at =
        sqlx::query_scalar::<_, Option<String>>("SELECT created_at FROM app_targets WHERE id = ?1")
            .bind(id)
            .fetch_optional(&pool)
            .await?;

    let created_at = existing_created_at
        .flatten()
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    sqlx::query(
        "INSERT INTO app_targets (id, name, created_at, tone_id, icon_path, paste_keybind, insertion_method, typing_speed_ms, typing_newline_mode, clipboard_exclude_history)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           tone_id = excluded.tone_id,
           icon_path = excluded.icon_path,
           paste_keybind = excluded.paste_keybind,
           insertion_method = excluded.insertion_method,
           typing_speed_ms = excluded.typing_speed_ms,
           typing_newline_mode = excluded.typing_newline_mode,
           clipboard_exclude_history = excluded.clipboard_exclude_history",
    )
    .bind(id)
    .bind(name)
    .bind(&created_at)
    .bind(tone_id)
    .bind(icon_path)
    .bind(paste_keybind)
    .bind(insertion_method)
    .bind(typing_speed_ms)
    .bind(typing_newline_mode)
    .bind(clipboard_exclude_history)
    .execute(&pool)
    .await?;

    let row = sqlx::query(
        "SELECT id, name, created_at, tone_id, icon_path, paste_keybind, insertion_method, typing_speed_ms, typing_newline_mode, clipboard_exclude_history FROM app_targets WHERE id = ?1",
    )
        .bind(id)
        .fetch_one(&pool)
        .await?;

    row_to_app_target(&row)
}

pub async fn fetch_app_targets(pool: SqlitePool) -> Result<Vec<AppTarget>, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT id, name, created_at, tone_id, icon_path, paste_keybind, insertion_method, typing_speed_ms, typing_newline_mode, clipboard_exclude_history FROM app_targets ORDER BY created_at DESC",
    )
    .fetch_all(&pool)
    .await?;

    let mut targets = Vec::with_capacity(rows.len());
    for row in rows {
        targets.push(row_to_app_target(&row)?);
    }

    Ok(targets)
}

#[cfg(test)]
mod tests {
    use super::*;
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

    async fn insert_legacy_target(
        pool: &SqlitePool,
        id: &str,
        insertion_method: Option<&str>,
        typing_newline_mode: Option<&str>,
        clipboard_exclude_history: Option<i64>,
    ) {
        sqlx::query(
            "INSERT INTO app_targets (id, name, created_at, insertion_method, typing_newline_mode, clipboard_exclude_history) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .bind(id)
        .bind(id)
        .bind("2026-01-01T00:00:00.000Z")
        .bind(insertion_method)
        .bind(typing_newline_mode)
        .bind(clipboard_exclude_history)
        .execute(pool)
        .await
        .unwrap();
    }

    #[test]
    fn legacy_output_target_values_are_mapped_without_rewriting_storage() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            insert_legacy_target(&pool, "legacy-paste", Some("paste"), None, None).await;
            insert_legacy_target(&pool, "legacy-type-null", Some("type"), None, None).await;
            insert_legacy_target(&pool, "legacy-type-empty", Some("type"), Some(""), None).await;
            insert_legacy_target(
                &pool,
                "legacy-type-shift",
                Some("type"),
                Some("shift_enter"),
                None,
            )
            .await;
            insert_legacy_target(&pool, "legacy-inherit", None, None, None).await;

            let targets = fetch_app_targets(pool.clone()).await.unwrap();
            let find = |id: &str| targets.iter().find(|target| target.id == id).unwrap();

            let paste = find("legacy-paste");
            assert_eq!(paste.insertion_method.as_deref(), Some("safe_paste"));
            assert_eq!(paste.typing_newline_mode, None);
            assert_eq!(paste.clipboard_exclude_history, None);

            let type_null = find("legacy-type-null");
            assert_eq!(type_null.insertion_method.as_deref(), Some("type"));
            assert_eq!(type_null.typing_newline_mode.as_deref(), Some("enter"));

            let type_empty = find("legacy-type-empty");
            assert_eq!(type_empty.typing_newline_mode.as_deref(), Some("enter"));

            let type_shift = find("legacy-type-shift");
            assert_eq!(
                type_shift.typing_newline_mode.as_deref(),
                Some("shift_enter")
            );

            let inherit = find("legacy-inherit");
            assert_eq!(inherit.insertion_method, None);
            assert_eq!(inherit.typing_newline_mode, None);

            let raw_paste: Option<String> =
                sqlx::query_scalar("SELECT insertion_method FROM app_targets WHERE id = 'legacy-paste'")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(raw_paste.as_deref(), Some("paste"));
        });
    }

    #[test]
    fn upsert_returns_mapped_output_values() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            let pasted = upsert_app_target(
                pool.clone(),
                "upserted-paste",
                "Legacy Paste",
                None,
                None,
                None,
                Some("paste".to_string()),
                None,
                None,
                None,
            )
            .await
            .unwrap();
            assert_eq!(pasted.insertion_method.as_deref(), Some("safe_paste"));

            let typed = upsert_app_target(
                pool.clone(),
                "upserted-type",
                "Legacy Type",
                None,
                None,
                None,
                Some("type".to_string()),
                None,
                None,
                None,
            )
            .await
            .unwrap();
            assert_eq!(typed.insertion_method.as_deref(), Some("type"));
            assert_eq!(typed.typing_newline_mode.as_deref(), Some("enter"));

            let raw_newline: Option<String> =
                sqlx::query_scalar("SELECT typing_newline_mode FROM app_targets WHERE id = 'upserted-type'")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(raw_newline, None);
        });
    }
}
