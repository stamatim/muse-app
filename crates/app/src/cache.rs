//! Load `{vault}/.muse/cache.sqlite` through `muse-domain`.
//!
//! Opening an existing file migrates schema v1 → v2 in place, matching the
//! gpuix `IndexCache` constructor, so both apps share the same on-disk format.

use std::path::Path;

use muse_domain::{DomainError, IndexCache, TrackRecord};

use crate::tracks::Track;

pub type CacheError = DomainError;

pub fn load_tracks(path: &Path) -> Result<Vec<Track>, CacheError> {
    let cache = IndexCache::open_existing(path)?;
    Ok(cache
        .all_list()?
        .into_iter()
        .map(|record| Track::from_record(&record))
        .collect())
}

pub fn load_records(path: &Path) -> Result<Vec<TrackRecord>, CacheError> {
    Ok(IndexCache::open_existing(path)?.all_list()?)
}
