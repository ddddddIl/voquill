use sqlx::{Row, SqlitePool};

use crate::domain::{ApiKey, ApiKeyUpdateRequest};

pub async fn insert_api_key(pool: SqlitePool, api_key: &ApiKey) -> Result<ApiKey, sqlx::Error> {
    sqlx::query(
        "INSERT INTO api_keys (id, name, provider, created_at, salt, key_hash, key_ciphertext, key_suffix, transcription_model, post_processing_model, openrouter_config, base_url, azure_region, include_v1_path)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
    )
    .bind(&api_key.id)
    .bind(&api_key.name)
    .bind(&api_key.provider)
    .bind(api_key.created_at)
    .bind(&api_key.salt)
    .bind(&api_key.key_hash)
    .bind(&api_key.key_ciphertext)
    .bind(&api_key.key_suffix)
    .bind(&api_key.transcription_model)
    .bind(&api_key.post_processing_model)
    .bind(&api_key.openrouter_config)
    .bind(&api_key.base_url)
    .bind(&api_key.azure_region)
    .bind(api_key.include_v1_path)
    .execute(&pool)
    .await?;

    Ok(api_key.clone())
}

pub async fn fetch_api_keys(pool: SqlitePool) -> Result<Vec<ApiKey>, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT id, name, provider, created_at, salt, key_hash, key_ciphertext, key_suffix, transcription_model, post_processing_model, openrouter_config, base_url, azure_region, include_v1_path
         FROM api_keys
         ORDER BY created_at DESC",
    )
    .fetch_all(&pool)
    .await?;

    let api_keys = rows
        .into_iter()
        .map(|row| ApiKey {
            id: row.get::<String, _>("id"),
            name: row.get::<String, _>("name"),
            provider: row.get::<String, _>("provider"),
            created_at: row.get::<i64, _>("created_at"),
            salt: row.get::<String, _>("salt"),
            key_hash: row.get::<String, _>("key_hash"),
            key_ciphertext: row.get::<String, _>("key_ciphertext"),
            key_suffix: row.get::<Option<String>, _>("key_suffix"),
            transcription_model: row.get::<Option<String>, _>("transcription_model"),
            post_processing_model: row.get::<Option<String>, _>("post_processing_model"),
            openrouter_config: row.get::<Option<String>, _>("openrouter_config"),
            base_url: row.get::<Option<String>, _>("base_url"),
            azure_region: row.get::<Option<String>, _>("azure_region"),
            include_v1_path: row.get::<Option<bool>, _>("include_v1_path"),
        })
        .collect();

    Ok(api_keys)
}

fn split_nullable<T>(field: &Option<Option<T>>) -> (bool, Option<&T>) {
    match field {
        None => (false, None),
        Some(value) => (true, value.as_ref()),
    }
}

pub async fn update_api_key(
    pool: SqlitePool,
    request: &ApiKeyUpdateRequest,
    salt: Option<&str>,
    key_hash: Option<&str>,
    key_ciphertext: Option<&str>,
    key_suffix: Option<&str>,
) -> Result<(), sqlx::Error> {
    let (transcription_model_set, transcription_model) =
        split_nullable(&request.transcription_model);
    let (post_processing_model_set, post_processing_model) =
        split_nullable(&request.post_processing_model);
    let (openrouter_config_set, openrouter_config) = split_nullable(&request.openrouter_config);
    let (base_url_set, base_url) = split_nullable(&request.base_url);
    let (azure_region_set, azure_region) = split_nullable(&request.azure_region);
    let (include_v1_path_set, include_v1_path) = split_nullable(&request.include_v1_path);

    let result = sqlx::query(
        "UPDATE api_keys SET
            name = CASE WHEN ?2 IS NOT NULL THEN ?2 ELSE name END,
            salt = CASE WHEN ?3 IS NOT NULL THEN ?3 ELSE salt END,
            key_hash = CASE WHEN ?4 IS NOT NULL THEN ?4 ELSE key_hash END,
            key_ciphertext = CASE WHEN ?5 IS NOT NULL THEN ?5 ELSE key_ciphertext END,
            key_suffix = CASE WHEN ?6 IS NOT NULL THEN ?6 ELSE key_suffix END,
            transcription_model = CASE WHEN ?7 THEN ?8 ELSE transcription_model END,
            post_processing_model = CASE WHEN ?9 THEN ?10 ELSE post_processing_model END,
            openrouter_config = CASE WHEN ?11 THEN ?12 ELSE openrouter_config END,
            base_url = CASE WHEN ?13 THEN ?14 ELSE base_url END,
            azure_region = CASE WHEN ?15 THEN ?16 ELSE azure_region END,
            include_v1_path = CASE WHEN ?17 THEN ?18 ELSE include_v1_path END
         WHERE id = ?1",
    )
    .bind(&request.id)
    .bind(&request.name)
    .bind(salt)
    .bind(key_hash)
    .bind(key_ciphertext)
    .bind(key_suffix)
    .bind(transcription_model_set)
    .bind(transcription_model)
    .bind(post_processing_model_set)
    .bind(post_processing_model)
    .bind(openrouter_config_set)
    .bind(openrouter_config)
    .bind(base_url_set)
    .bind(base_url)
    .bind(azure_region_set)
    .bind(azure_region)
    .bind(include_v1_path_set)
    .bind(include_v1_path)
    .execute(&pool)
    .await?;

    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }

    Ok(())
}

pub async fn delete_api_key(pool: SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "DELETE FROM api_keys
         WHERE id = ?1",
    )
    .bind(id)
    .execute(&pool)
    .await?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        for sql in [
            crate::db::API_KEYS_MIGRATION_SQL,
            crate::db::API_KEY_MODEL_MIGRATION_SQL,
            crate::db::API_KEY_OPENROUTER_CONFIG_MIGRATION_SQL,
            crate::db::API_KEY_BASE_URL_MIGRATION_SQL,
            crate::db::API_KEY_AZURE_REGION_MIGRATION_SQL,
            crate::db::API_KEY_INCLUDE_V1_PATH_MIGRATION_SQL,
        ] {
            sqlx::raw_sql(sql).execute(&pool).await.unwrap();
        }
        pool
    }

    fn sample_key(id: &str) -> ApiKey {
        ApiKey {
            id: id.to_string(),
            name: "Key".to_string(),
            provider: "openai".to_string(),
            created_at: 1,
            salt: "salt".to_string(),
            key_hash: "hash".to_string(),
            key_ciphertext: "ciphertext".to_string(),
            key_suffix: Some("1234".to_string()),
            transcription_model: Some("old-transcription".to_string()),
            post_processing_model: Some("old-post".to_string()),
            openrouter_config: Some("{\"old\":true}".to_string()),
            base_url: Some("https://old.example.com".to_string()),
            azure_region: Some("old-region".to_string()),
            include_v1_path: Some(true),
        }
    }

    fn parse_request(value: serde_json::Value) -> ApiKeyUpdateRequest {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn missing_fields_preserve_existing_values() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            let original = sample_key("key-1");
            insert_api_key(pool.clone(), &original).await.unwrap();

            let request = parse_request(json!({
                "id": "key-1",
                "name": "Renamed"
            }));
            update_api_key(pool.clone(), &request, None, None, None, None)
                .await
                .unwrap();

            let stored = fetch_api_keys(pool).await.unwrap().pop().unwrap();
            assert_eq!(stored.name, "Renamed");
            assert_eq!(stored.transcription_model, original.transcription_model);
            assert_eq!(stored.post_processing_model, original.post_processing_model);
            assert_eq!(stored.openrouter_config, original.openrouter_config);
            assert_eq!(stored.base_url, original.base_url);
            assert_eq!(stored.azure_region, original.azure_region);
            assert_eq!(stored.include_v1_path, original.include_v1_path);
        });
    }

    #[test]
    fn explicit_nulls_clear_nullable_columns() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            insert_api_key(pool.clone(), &sample_key("key-1"))
                .await
                .unwrap();

            let request = parse_request(json!({
                "id": "key-1",
                "transcriptionModel": null,
                "postProcessingModel": null,
                "openRouterConfig": null,
                "baseUrl": null,
                "azureRegion": null,
                "includeV1Path": null
            }));
            update_api_key(pool.clone(), &request, None, None, None, None)
                .await
                .unwrap();

            let stored = fetch_api_keys(pool).await.unwrap().pop().unwrap();
            assert_eq!(stored.name, "Key");
            assert_eq!(stored.transcription_model, None);
            assert_eq!(stored.post_processing_model, None);
            assert_eq!(stored.openrouter_config, None);
            assert_eq!(stored.base_url, None);
            assert_eq!(stored.azure_region, None);
            assert_eq!(stored.include_v1_path, None);
        });
    }

    #[test]
    fn provided_values_update_columns() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            insert_api_key(pool.clone(), &sample_key("key-1"))
                .await
                .unwrap();

            let request = parse_request(json!({
                "id": "key-1",
                "transcriptionModel": "new-transcription",
                "postProcessingModel": "new-post",
                "openRouterConfig": "{\"new\":true}",
                "baseUrl": "https://new.example.com",
                "azureRegion": "new-region",
                "includeV1Path": false
            }));
            update_api_key(pool.clone(), &request, None, None, None, None)
                .await
                .unwrap();

            let stored = fetch_api_keys(pool).await.unwrap().pop().unwrap();
            assert_eq!(
                stored.transcription_model.as_deref(),
                Some("new-transcription")
            );
            assert_eq!(stored.post_processing_model.as_deref(), Some("new-post"));
            assert_eq!(stored.openrouter_config.as_deref(), Some("{\"new\":true}"));
            assert_eq!(stored.base_url.as_deref(), Some("https://new.example.com"));
            assert_eq!(stored.azure_region.as_deref(), Some("new-region"));
            assert_eq!(stored.include_v1_path, Some(false));
        });
    }

    #[test]
    fn unchanged_existing_key_update_succeeds() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            insert_api_key(pool.clone(), &sample_key("key-1"))
                .await
                .unwrap();

            let request = parse_request(json!({ "id": "key-1" }));
            update_api_key(pool.clone(), &request, None, None, None, None)
                .await
                .unwrap();

            assert_eq!(fetch_api_keys(pool).await.unwrap().len(), 1);
        });
    }

    #[test]
    fn unknown_id_returns_error() {
        tauri::async_runtime::block_on(async {
            let pool = pool().await;
            let request = parse_request(json!({ "id": "missing" }));
            let err = update_api_key(pool, &request, None, None, None, None)
                .await
                .unwrap_err();
            assert!(matches!(err, sqlx::Error::RowNotFound));
        });
    }
}
