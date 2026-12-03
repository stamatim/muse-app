use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object)]
pub struct JsAudioTags {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    pub album: Option<String>,
    pub date: Option<String>,
    pub track_number: Option<String>,
    pub genres: Option<String>,
    pub remixer: Option<String>,
    pub label: Option<String>,
    pub isrc: Option<String>,
    pub catalog_number: Option<String>,
    pub bpm: Option<String>,
    pub key: Option<String>,
    /// Read only: never written.
    pub links: Option<Vec<String>>,
    pub has_cover: bool,
}

#[napi(object)]
pub struct JsProbeResult {
    pub playable: bool,
    pub unplayable_reason: Option<String>,
    pub pcm_sha256: Option<String>,
    pub fingerprint: Vec<u32>,
    pub identity_hint: String,
    pub format: String,
    pub codec: String,
    pub sample_rate: u32,
    pub channels: u32,
    pub bits_per_sample: u32,
    pub duration_secs: f64,
    pub tags: JsAudioTags,
}

#[napi(object)]
pub struct JsCoverArt {
    pub mime: String,
    pub bytes: Buffer,
}

#[napi]
pub fn probe(path: String) -> JsProbeResult {
    to_js_probe(muse_identity::probe(&path))
}

pub struct ProbeTask(String);

#[napi]
impl Task for ProbeTask {
    type Output = muse_identity::ProbeResult;
    type JsValue = JsProbeResult;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(muse_identity::probe(&self.0))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(to_js_probe(output))
    }
}

/// `probe` on a worker thread. Decoding a whole track would otherwise block every other message.
#[napi]
pub fn probe_async(path: String) -> AsyncTask<ProbeTask> {
    AsyncTask::new(ProbeTask(path))
}

fn to_js_probe(result: muse_identity::ProbeResult) -> JsProbeResult {
    JsProbeResult {
        playable: result.playable,
        unplayable_reason: result.unplayable_reason,
        pcm_sha256: result.pcm_sha256,
        fingerprint: result.fingerprint,
        identity_hint: result.identity_hint,
        format: result.format,
        codec: result.codec,
        sample_rate: result.sample_rate,
        channels: result.channels,
        bits_per_sample: result.bits_per_sample,
        duration_secs: result.duration_secs,
        tags: to_js_tags(result.tags),
    }
}

#[napi]
pub fn fingerprint_similarity(a: Vec<u32>, b: Vec<u32>) -> f64 {
    muse_identity::similarity(&a, &b)
}

/// Whether two fingerprints are of one recording, whatever it was encoded with.
#[napi]
pub fn same_recording(a: Uint32Array, b: Uint32Array) -> bool {
    muse_identity::same_recording(&a, &b)
}

#[napi]
pub fn same_work(a: JsProbeResult, b: JsProbeResult) -> bool {
    muse_identity::same_work(&from_js_probe(a), &from_js_probe(b))
}

#[napi]
pub fn read_tags(path: String) -> Result<JsAudioTags> {
    muse_identity::read_tags(&path)
        .map(to_js_tags)
        .map_err(|err| Error::from_reason(err.to_string()))
}

#[napi]
pub fn write_tags(path: String, tags: JsAudioTags) -> Result<()> {
    muse_identity::write_tags(&path, &from_js_tags(tags)).map_err(|err| Error::from_reason(err.to_string()))
}

#[napi]
pub fn read_cover(path: String) -> Result<Option<JsCoverArt>> {
    match muse_identity::read_cover(&path) {
        Ok(Some(cover)) => Ok(Some(JsCoverArt {
            mime: cover.mime,
            bytes: cover.bytes.into(),
        })),
        Ok(None) => Ok(None),
        Err(err) => Err(Error::from_reason(err.to_string())),
    }
}

#[napi]
pub fn write_cover(path: String, mime: String, bytes: Buffer) -> Result<()> {
    muse_identity::write_cover(&path, &mime, bytes.as_ref())
        .map_err(|err| Error::from_reason(err.to_string()))
}

#[napi]
pub fn remove_cover(path: String) -> Result<()> {
    muse_identity::remove_cover(&path).map_err(|err| Error::from_reason(err.to_string()))
}

/// Lossless. Throws for float, compressed, 8-bit, surround or truncated WAVs, and if `dest` exists.
#[napi]
pub fn convert_wav_to_aiff(source: String, dest: String) -> Result<()> {
    muse_identity::convert_wav_to_aiff(&source, &dest).map_err(|err| Error::from_reason(err.to_string()))
}

/// What rekordbox has. `paths` is null when nothing has changed since `stamp`, and `stamp` when
/// rekordbox was never set up.
#[napi(object)]
pub struct JsRekordboxReading {
    pub stamp: Option<String>,
    pub paths: Option<Vec<String>>,
}

pub struct RekordboxTask {
    home: String,
    since: Option<String>,
}

#[napi]
impl Task for RekordboxTask {
    type Output = JsRekordboxReading;
    type JsValue = JsRekordboxReading;

    fn compute(&mut self) -> Result<Self::Output> {
        use muse_rekordbox::Reading;
        let reading = muse_rekordbox::read(std::path::Path::new(&self.home), self.since.as_deref())
            .map_err(|err| Error::from_reason(err.to_string()))?;
        Ok(match reading {
            Reading::Absent => JsRekordboxReading { stamp: None, paths: Some(Vec::new()) },
            Reading::Unchanged => JsRekordboxReading { stamp: self.since.take(), paths: None },
            Reading::Read { stamp, paths } => JsRekordboxReading { stamp: Some(stamp), paths: Some(paths) },
        })
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

/// Never writes to, or locks, anything of rekordbox's. Rejects when its database can't be read.
#[napi]
pub fn read_rekordbox(home: String, since: Option<String>) -> AsyncTask<RekordboxTask> {
    AsyncTask::new(RekordboxTask { home, since })
}

fn to_js_tags(tags: muse_identity::AudioTags) -> JsAudioTags {
    JsAudioTags {
        title: tags.title,
        artist: tags.artist,
        album_artist: tags.album_artist,
        album: tags.album,
        date: tags.date,
        track_number: tags.track_number,
        genres: tags.genres,
        remixer: tags.remixer,
        label: tags.label,
        isrc: tags.isrc,
        catalog_number: tags.catalog_number,
        bpm: tags.bpm,
        key: tags.key,
        links: Some(tags.links),
        has_cover: tags.has_cover,
    }
}

fn from_js_tags(tags: JsAudioTags) -> muse_identity::AudioTags {
    muse_identity::AudioTags {
        title: tags.title,
        artist: tags.artist,
        album_artist: tags.album_artist,
        album: tags.album,
        date: tags.date,
        track_number: tags.track_number,
        genres: tags.genres,
        remixer: tags.remixer,
        label: tags.label,
        isrc: tags.isrc,
        catalog_number: tags.catalog_number,
        bpm: tags.bpm,
        key: tags.key,
        links: tags.links.unwrap_or_default(),
        has_cover: tags.has_cover,
    }
}

fn from_js_probe(result: JsProbeResult) -> muse_identity::ProbeResult {
    muse_identity::ProbeResult {
        playable: result.playable,
        unplayable_reason: result.unplayable_reason,
        pcm_sha256: result.pcm_sha256,
        fingerprint: result.fingerprint,
        identity_hint: result.identity_hint,
        format: result.format,
        codec: result.codec,
        sample_rate: result.sample_rate,
        channels: result.channels,
        bits_per_sample: result.bits_per_sample,
        duration_secs: result.duration_secs,
        tags: from_js_tags(result.tags),
    }
}
