use serde::{Deserialize, Serialize};

fn deserialize_nullable<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

#[derive(Clone, Debug, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApiKey {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub created_at: i64,
    pub salt: String,
    pub key_hash: String,
    pub key_ciphertext: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_suffix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transcription_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub post_processing_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "openRouterConfig")]
    pub openrouter_config: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub azure_region: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub include_v1_path: Option<bool>,
}

#[derive(Clone, Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyCreateRequest {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub azure_region: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub include_v1_path: Option<bool>,
}

#[derive(Clone, Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyUpdateRequest {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    #[specta(type = Option<String>)]
    pub transcription_model: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    #[specta(type = Option<String>)]
    pub post_processing_model: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "deserialize_nullable",
        rename = "openRouterConfig"
    )]
    #[specta(type = Option<String>)]
    pub openrouter_config: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    #[specta(type = Option<String>)]
    pub base_url: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    #[specta(type = Option<String>)]
    pub azure_region: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    #[specta(type = Option<bool>)]
    pub include_v1_path: Option<Option<bool>>,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyView {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub created_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_suffix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_full: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transcription_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub post_processing_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "openRouterConfig")]
    pub openrouter_config: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub azure_region: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub include_v1_path: Option<bool>,
}

impl From<ApiKey> for ApiKeyView {
    fn from(api_key: ApiKey) -> Self {
        Self {
            id: api_key.id,
            name: api_key.name,
            provider: api_key.provider,
            created_at: api_key.created_at,
            key_suffix: api_key.key_suffix,
            key_full: None,
            transcription_model: api_key.transcription_model,
            post_processing_model: api_key.post_processing_model,
            openrouter_config: api_key.openrouter_config,
            base_url: api_key.base_url,
            azure_region: api_key.azure_region,
            include_v1_path: api_key.include_v1_path,
        }
    }
}

impl ApiKeyView {
    pub fn with_full_key(mut self, key: Option<String>) -> Self {
        self.key_full = key;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn update_request_distinguishes_missing_null_and_value() {
        let missing: ApiKeyUpdateRequest = serde_json::from_str(r#"{"id":"a"}"#).unwrap();
        assert_eq!(missing.transcription_model, None);
        assert_eq!(missing.post_processing_model, None);
        assert_eq!(missing.openrouter_config, None);
        assert_eq!(missing.base_url, None);
        assert_eq!(missing.azure_region, None);
        assert_eq!(missing.include_v1_path, None);

        let cleared: ApiKeyUpdateRequest = serde_json::from_str(
            r#"{"id":"a","transcriptionModel":null,"postProcessingModel":null,"openRouterConfig":null,"baseUrl":null,"azureRegion":null,"includeV1Path":null}"#,
        )
        .unwrap();
        assert_eq!(cleared.transcription_model, Some(None));
        assert_eq!(cleared.post_processing_model, Some(None));
        assert_eq!(cleared.openrouter_config, Some(None));
        assert_eq!(cleared.base_url, Some(None));
        assert_eq!(cleared.azure_region, Some(None));
        assert_eq!(cleared.include_v1_path, Some(None));

        let provided: ApiKeyUpdateRequest = serde_json::from_str(
            r#"{"id":"a","transcriptionModel":"t","postProcessingModel":"p","openRouterConfig":"{\"x\":1}","baseUrl":"https://x","azureRegion":"r","includeV1Path":false}"#,
        )
        .unwrap();
        assert_eq!(provided.transcription_model, Some(Some("t".to_string())));
        assert_eq!(provided.post_processing_model, Some(Some("p".to_string())));
        assert_eq!(
            provided.openrouter_config,
            Some(Some("{\"x\":1}".to_string()))
        );
        assert_eq!(provided.base_url, Some(Some("https://x".to_string())));
        assert_eq!(provided.azure_region, Some(Some("r".to_string())));
        assert_eq!(provided.include_v1_path, Some(Some(false)));
    }

    #[test]
    fn update_request_typescript_binding_stays_compatible() {
        let ts = specta_typescript::export::<ApiKeyUpdateRequest>(
            &specta_typescript::Typescript::default(),
        )
        .unwrap();
        for field in [
            "name?: string | null",
            "key?: string | null",
            "transcriptionModel?: string | null",
            "postProcessingModel?: string | null",
            "openRouterConfig?: string | null",
            "baseUrl?: string | null",
            "azureRegion?: string | null",
            "includeV1Path?: boolean | null",
        ] {
            assert!(ts.contains(field), "missing `{field}` in:\n{ts}");
        }
        assert!(
            !ts.contains("| null | null"),
            "duplicate nullable in:\n{ts}"
        );
    }
}
