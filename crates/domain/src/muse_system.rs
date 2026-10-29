use std::path::PathBuf;

use crate::error::DomainError;
use crate::fs;
use crate::types::{MuseSchema, ResolvedSettings, SchemaField, WorkRecord};

fn work_path(settings: &ResolvedSettings, identity: &str) -> PathBuf {
    settings.works_dir.join(format!("{identity}.yaml"))
}

pub fn ensure_muse_system(settings: &ResolvedSettings) -> Result<(), DomainError> {
    fs::mkdirp(&settings.muse_dir)?;
    fs::mkdirp(&settings.works_dir)?;
    if !fs::exists(&settings.schema_path) {
        write_schema(settings, &MuseSchema::default())?;
    }
    Ok(())
}

pub fn read_schema(settings: &ResolvedSettings) -> Result<MuseSchema, DomainError> {
    if !fs::exists(&settings.schema_path) {
        return Ok(MuseSchema::default());
    }
    let raw = fs::read_text(&settings.schema_path)?;
    let parsed: MuseSchema = serde_yaml::from_str(&raw).unwrap_or_default();
    Ok(parsed)
}

pub fn write_schema(settings: &ResolvedSettings, schema: &MuseSchema) -> Result<(), DomainError> {
    fs::mkdirp(&settings.muse_dir)?;
    fs::write_text(&settings.schema_path, serde_yaml::to_string(schema)?)
}

pub fn add_schema_field(
    settings: &ResolvedSettings,
    field: SchemaField,
) -> Result<MuseSchema, DomainError> {
    let key = field.key.trim();
    if key.is_empty() {
        return read_schema(settings);
    }
    let mut schema = read_schema(settings)?;
    schema.fields.retain(|item| item.key != key);
    schema.fields.push(SchemaField {
        key: key.to_string(),
        ..field
    });
    write_schema(settings, &schema)?;
    Ok(schema)
}

pub fn remove_schema_field(
    settings: &ResolvedSettings,
    key: &str,
) -> Result<MuseSchema, DomainError> {
    let mut schema = read_schema(settings)?;
    schema.fields.retain(|item| item.key != key);
    write_schema(settings, &schema)?;
    Ok(schema)
}

pub fn read_work(settings: &ResolvedSettings, identity: &str) -> Result<WorkRecord, DomainError> {
    let path = work_path(settings, identity);
    if !fs::exists(&path) {
        return Ok(WorkRecord::empty(identity));
    }
    let raw = fs::read_text(&path)?;
    let mut parsed: WorkRecord =
        serde_yaml::from_str(&raw).unwrap_or_else(|_| WorkRecord::empty(identity));
    parsed.identity = identity.to_string();
    Ok(parsed)
}

pub fn write_work(settings: &ResolvedSettings, work: &WorkRecord) -> Result<(), DomainError> {
    fs::mkdirp(&settings.works_dir)?;
    let body = WorkRecord {
        identity: work.identity.clone(),
        fingerprint: work.fingerprint.clone(),
        pcm_sha256: work.pcm_sha256.clone(),
        processed: work.processed,
        acquired: work.acquired.clone(),
        fields: work.fields.clone(),
    };
    fs::write_text(
        work_path(settings, &work.identity),
        serde_yaml::to_string(&body)?,
    )
}

pub fn list_works(settings: &ResolvedSettings) -> Result<Vec<WorkRecord>, DomainError> {
    if !fs::exists(&settings.works_dir) {
        return Ok(Vec::new());
    }
    let mut works = Vec::new();
    for name in fs::read_dir_names(&settings.works_dir)? {
        if let Some(identity) = name.strip_suffix(".yaml") {
            works.push(read_work(settings, identity)?);
        }
    }
    Ok(works)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rooms::resolve_settings;
    use crate::types::{AppSettings, SchemaFieldKind};
    use tempfile::tempdir;

    #[test]
    fn schema_starts_empty_and_stores_work_yaml() {
        let dir = tempdir().unwrap();
        let settings = resolve_settings(&AppSettings {
            vault_path: Some(dir.path().to_string_lossy().into()),
            ..AppSettings::default()
        })
        .unwrap();
        ensure_muse_system(&settings).unwrap();
        assert!(read_schema(&settings).unwrap().fields.is_empty());

        add_schema_field(
            &settings,
            SchemaField {
                key: "energy".into(),
                label: "Energy".into(),
                kind: SchemaFieldKind::String,
            },
        )
        .unwrap();
        assert_eq!(read_schema(&settings).unwrap().fields[0].key, "energy");

        write_work(
            &settings,
            &WorkRecord {
                identity: "abc123".into(),
                fingerprint: vec![1, 2, 3],
                processed: true,
                fields: [("energy".into(), "8".into())].into_iter().collect(),
                ..WorkRecord::empty("abc123")
            },
        )
        .unwrap();
        let work = read_work(&settings, "abc123").unwrap();
        assert!(work.processed);
        assert_eq!(work.fields.get("energy").map(String::as_str), Some("8"));
    }
}
