//! Open a vault through `muse-domain` the same way the gpuix app does.

use std::path::Path;

use muse_domain::{
    open_resolved, sync_index, AppSettings, DomainError, IndexCache, Library, SyncIndexOptions,
    TrackRecord,
};

use crate::tracks::Track;

pub type CacheError = DomainError;

pub fn open_library_from_settings(settings: &AppSettings) -> Result<Library, CacheError> {
    let library = open_resolved(settings)?;
    if library.cache.all()?.is_empty() {
        sync_index(
            &library.settings,
            &library.cache,
            SyncIndexOptions::default(),
        )?;
    }
    Ok(library)
}

pub fn open_vault_tracks(vault: &Path) -> Result<Vec<Track>, CacheError> {
    let library = muse_domain::open_vault(vault)?;
    tracks_from_cache(&library.cache)
}

pub fn load_tracks(path: &Path) -> Result<Vec<Track>, CacheError> {
    open_vault_tracks(path)
}

pub fn load_records(vault: &Path) -> Result<Vec<TrackRecord>, CacheError> {
    Ok(muse_domain::open_vault(vault)?.cache.all_list()?)
}

fn tracks_from_cache(cache: &IndexCache) -> Result<Vec<Track>, CacheError> {
    Ok(cache
        .all_list()?
        .into_iter()
        .map(Track::from_record)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;
    use std::path::Path;
    use tempfile::tempdir;

    fn sine_wav(path: &Path, freq: f64) {
        let sample_rate = 44100u32;
        let seconds = 1.5;
        let n = (sample_rate as f64 * seconds) as usize;
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let sample = (2.0 * std::f64::consts::PI * freq * i as f64 / sample_rate as f64).sin();
            let amp = (sample * 0.4 * 32767.0).round() as i16;
            data.extend_from_slice(&amp.to_le_bytes());
        }
        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        header[4..8].copy_from_slice(&(36 + data.len() as u32).to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes());
        header[22..24].copy_from_slice(&1u16.to_le_bytes());
        header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
        header[28..32].copy_from_slice(&(sample_rate * 2).to_le_bytes());
        header[32..34].copy_from_slice(&2u16.to_le_bytes());
        header[34..36].copy_from_slice(&16u16.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&(data.len() as u32).to_le_bytes());
        let mut file = File::create(path).unwrap();
        file.write_all(&header).unwrap();
        file.write_all(&data).unwrap();
    }

    #[test]
    fn lists_tracks_from_a_fresh_vault_without_muse() {
        let dir = tempdir().unwrap();
        let inbox = dir.path().join("inbox");
        std::fs::create_dir(&inbox).unwrap();
        sine_wav(&inbox.join("kit.wav"), 220.0);
        assert!(!dir.path().join(".muse").exists());

        let tracks = open_vault_tracks(dir.path()).unwrap();
        assert_eq!(tracks.len(), 1);
        assert!(
            tracks[0].path().ends_with("kit.wav"),
            "{}",
            tracks[0].path()
        );
        assert!(dir.path().join(".muse").join("cache.sqlite").is_file());
    }
}
