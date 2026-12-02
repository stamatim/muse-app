use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag, TagType};

use crate::IdentityError;

/// Where each field is read from, best first. It is written to the first.
const TITLE: &[ItemKey] = &[ItemKey::TrackTitle];
const ARTIST: &[ItemKey] = &[ItemKey::TrackArtist];
const ALBUM_ARTIST: &[ItemKey] = &[ItemKey::AlbumArtist];
const ALBUM: &[ItemKey] = &[ItemKey::AlbumTitle];
const DATE: &[ItemKey] = &[ItemKey::RecordingDate, ItemKey::Year, ItemKey::ReleaseDate];
const GENRES: &[ItemKey] = &[ItemKey::Genre];
const REMIXER: &[ItemKey] = &[ItemKey::Remixer];
const LABEL: &[ItemKey] = &[ItemKey::Label, ItemKey::Publisher];
const ISRC: &[ItemKey] = &[ItemKey::Isrc];
const CATALOG_NUMBER: &[ItemKey] = &[ItemKey::CatalogNumber];

/// Fields that are often several values in an ID3v2 tag.
const JOINED: &[ItemKey] = &[
    ItemKey::TrackArtist,
    ItemKey::AlbumArtist,
    ItemKey::Genre,
    ItemKey::Remixer,
    ItemKey::Label,
    ItemKey::Composer,
    ItemKey::Lyricist,
];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AudioTags {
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
    /// Read only, like `key` and `track_number`: outside the ADR-0008 set, so never written.
    pub bpm: Option<String>,
    pub key: Option<String>,
    /// Addresses a downloader left in the file, such as where the audio came from, then comments. Read only.
    pub links: Vec<String>,
    pub has_cover: bool,
}

#[derive(Debug, Clone)]
pub struct CoverArt {
    pub mime: String,
    pub bytes: Vec<u8>,
}

pub fn read_tags(path: &str) -> Result<AudioTags, IdentityError> {
    let tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .options(ParseOptions::new().read_cover_art(true))
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;

    let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) else {
        return Ok(AudioTags::default());
    };

    Ok(AudioTags {
        title: first_text(tag, TITLE),
        artist: first_text(tag, ARTIST),
        album_artist: first_text(tag, ALBUM_ARTIST),
        album: first_text(tag, ALBUM),
        date: first_text(tag, DATE),
        track_number: tag.track().map(|n| n.to_string()).or_else(|| text(tag, &ItemKey::TrackNumber)),
        genres: first_text(tag, GENRES),
        remixer: first_text(tag, REMIXER),
        label: first_text(tag, LABEL),
        isrc: first_text(tag, ISRC),
        catalog_number: first_text(tag, CATALOG_NUMBER),
        bpm: first_text(tag, &[ItemKey::Bpm, ItemKey::IntegerBpm]),
        key: first_text(tag, &[ItemKey::InitialKey]),
        links: links(tag),
        has_cover: tagged.tags().iter().any(|entry| !entry.pictures().is_empty()),
    })
}

/// Writes the whole ADR-0008 set: an absent field is removed from the file, and one that already reads
/// as it should is not touched. The cover and anything outside the set are left alone, except that
/// several values become one (`join_values`).
pub fn write_tags(path: &str, tags: &AudioTags) -> Result<(), IdentityError> {
    let mut tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;

    let tag = ensure_primary_tag(&mut tagged)?;
    set_text(tag, TITLE, tags.title.as_deref());
    set_text(tag, ARTIST, tags.artist.as_deref());
    set_text(tag, ALBUM_ARTIST, tags.album_artist.as_deref());
    set_text(tag, ALBUM, tags.album.as_deref());
    set_text(tag, DATE, tags.date.as_deref());
    set_text(tag, GENRES, tags.genres.as_deref());
    set_text(tag, REMIXER, tags.remixer.as_deref());
    set_text(tag, LABEL, tags.label.as_deref());
    set_text(tag, ISRC, tags.isrc.as_deref());
    set_text(tag, CATALOG_NUMBER, tags.catalog_number.as_deref());

    save(&mut tagged, path)
}

pub fn read_cover(path: &str) -> Result<Option<CoverArt>, IdentityError> {
    let tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .options(ParseOptions::new().read_cover_art(true))
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    Ok(first_cover(&tagged))
}

/// The front cover. Files that don't label one use whichever picture comes first.
fn first_cover(tagged: &lofty::file::TaggedFile) -> Option<CoverArt> {
    let pictures = || tagged.tags().iter().flat_map(|tag| tag.pictures());
    pictures()
        .find(|picture| picture.pic_type() == PictureType::CoverFront)
        .or_else(|| pictures().next())
        .map(|picture| CoverArt {
            mime: mime_to_string(picture.mime_type()),
            bytes: picture.data().to_vec(),
        })
}

pub fn write_cover(path: &str, mime: &str, bytes: &[u8]) -> Result<(), IdentityError> {
    let mut tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    let tag = ensure_primary_tag(&mut tagged)?;
    tag.remove_picture_type(PictureType::CoverFront);
    let picture = Picture::new_unchecked(
        PictureType::CoverFront,
        Some(parse_mime(mime)),
        None,
        bytes.to_vec(),
    );
    // First, because some players show the first picture whatever its type.
    let others: Vec<Picture> = std::iter::from_fn(|| (tag.picture_count() > 0).then(|| tag.remove_picture(0))).collect();
    tag.push_picture(picture);
    for other in others {
        tag.push_picture(other);
    }
    save(&mut tagged, path)
}

/// Removes the front cover. Pictures of any other kind are left alone.
pub fn remove_cover(path: &str) -> Result<(), IdentityError> {
    let mut tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    ensure_primary_tag(&mut tagged)?.remove_picture_type(PictureType::CoverFront);
    save(&mut tagged, path)
}

fn ensure_primary_tag(
    tagged: &mut lofty::file::TaggedFile,
) -> Result<&mut Tag, IdentityError> {
    if tagged.primary_tag().is_some() {
        return Ok(tagged.primary_tag_mut().expect("primary tag"));
    }
    let tag_type = tagged.primary_tag_type();
    tagged.insert_tag(Tag::new(tag_type));
    tagged
        .primary_tag_mut()
        .ok_or_else(|| IdentityError::Tags("could not create a tag".into()))
}

/// Every value of a field. Several artists or genres can each have their own.
fn text(tag: &Tag, key: &ItemKey) -> Option<String> {
    let values: Vec<&str> =
        tag.get_strings(key).map(str::trim).filter(|value| !value.is_empty()).collect();
    nonempty(Some(values.join(", ")))
}

/// ID3 keeps an address as a locator, and other tags as text.
fn links(tag: &Tag) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for key in [ItemKey::AudioSourceUrl, ItemKey::AudioFileUrl, ItemKey::Comment] {
        for value in tag.get_locators(&key).chain(tag.get_strings(&key)) {
            let value = value.trim();
            if !value.is_empty() && !found.iter().any(|seen| seen == value) {
                found.push(value.to_string());
            }
        }
    }
    found
}

fn first_text(tag: &Tag, keys: &[ItemKey]) -> Option<String> {
    keys.iter().find_map(|key| text(tag, key))
}

/// Saving an ID3v2 tag keeps only the last of several values, so they become one.
fn join_values(tag: &mut Tag) {
    if tag.tag_type() != TagType::Id3v2 {
        return;
    }
    let keys: Vec<ItemKey> = tag.items().map(|item| item.key().clone()).collect();
    for (at, key) in keys.iter().enumerate() {
        // Comments and the like can be told apart by more than their key.
        if !JOINED.contains(key) || !keys[..at].contains(key) {
            continue;
        }
        if let Some(joined) = text(tag, key) {
            tag.insert_text(key.clone(), joined);
        }
    }
}

fn save(tagged: &mut lofty::file::TaggedFile, path: &str) -> Result<(), IdentityError> {
    join_values(ensure_primary_tag(tagged)?);
    tagged
        .save_to_path(path, WriteOptions::default())
        .map_err(|err| IdentityError::Tags(err.to_string()))
}

fn nonempty(value: Option<String>) -> Option<String> {
    value.and_then(|s| {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn set_text(tag: &mut Tag, keys: &[ItemKey], value: Option<&str>) {
    let value = nonempty(value.map(str::to_string));
    if first_text(tag, keys) == value {
        return;
    }
    match value {
        Some(text) => {
            tag.insert_text(keys[0].clone(), text);
        }
        None => keys.iter().for_each(|key| tag.remove_key(key)),
    }
}

fn parse_mime(mime: &str) -> MimeType {
    match mime {
        "image/png" => MimeType::Png,
        "image/jpeg" | "image/jpg" => MimeType::Jpeg,
        "image/gif" => MimeType::Gif,
        "image/bmp" => MimeType::Bmp,
        "image/tiff" => MimeType::Tiff,
        other => MimeType::Unknown(other.to_string()),
    }
}

fn mime_to_string(mime: Option<&MimeType>) -> String {
    match mime {
        Some(MimeType::Png) => "image/png".into(),
        Some(MimeType::Jpeg) => "image/jpeg".into(),
        Some(MimeType::Gif) => "image/gif".into(),
        Some(MimeType::Bmp) => "image/bmp".into(),
        Some(MimeType::Tiff) => "image/tiff".into(),
        Some(MimeType::Unknown(other)) => other.clone(),
        Some(_) | None => "application/octet-stream".into(),
    }
}
