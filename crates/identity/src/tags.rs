use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, ItemValue, Tag};

use crate::IdentityError;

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
        title: nonempty(tag.title().map(|s| s.to_string())),
        artist: nonempty(tag.artist().map(|s| s.to_string())),
        album_artist: text(tag, ItemKey::AlbumArtist),
        album: nonempty(tag.album().map(|s| s.to_string())),
        date: text(tag, ItemKey::RecordingDate)
            .or_else(|| text(tag, ItemKey::Year))
            .or_else(|| text(tag, ItemKey::ReleaseDate)),
        track_number: tag.track().map(|n| n.to_string()).or_else(|| text(tag, ItemKey::TrackNumber)),
        genres: nonempty(tag.genre().map(|s| s.to_string())),
        remixer: text(tag, ItemKey::Remixer),
        label: text(tag, ItemKey::Label).or_else(|| text(tag, ItemKey::Publisher)),
        isrc: text(tag, ItemKey::Isrc),
        catalog_number: text(tag, ItemKey::CatalogNumber),
        bpm: first_text(tag, &[ItemKey::Bpm, ItemKey::IntegerBpm]),
        key: first_text(tag, &[ItemKey::InitialKey]),
        has_cover: tagged.tags().iter().any(|entry| !entry.pictures().is_empty()),
    })
}

/// Writes the whole ADR-0008 set: an absent field is removed from the file.
/// The cover and anything outside the set are left alone.
pub fn write_tags(path: &str, tags: &AudioTags) -> Result<(), IdentityError> {
    let mut tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;

    let tag = ensure_primary_tag(&mut tagged)?;
    set_text(tag, ItemKey::TrackTitle, tags.title.as_deref());
    set_text(tag, ItemKey::TrackArtist, tags.artist.as_deref());
    set_text(tag, ItemKey::AlbumArtist, tags.album_artist.as_deref());
    set_text(tag, ItemKey::AlbumTitle, tags.album.as_deref());
    set_text(tag, ItemKey::RecordingDate, tags.date.as_deref());
    set_text(tag, ItemKey::Genre, tags.genres.as_deref());
    set_text(tag, ItemKey::Remixer, tags.remixer.as_deref());
    set_text(tag, ItemKey::Label, tags.label.as_deref());
    set_text(tag, ItemKey::Isrc, tags.isrc.as_deref());
    set_text(tag, ItemKey::CatalogNumber, tags.catalog_number.as_deref());

    tagged
        .save_to_path(path, WriteOptions::default())
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    Ok(())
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
    tagged
        .save_to_path(path, WriteOptions::default())
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    Ok(())
}

/// Removes the front cover. Pictures of any other kind are left alone.
pub fn remove_cover(path: &str) -> Result<(), IdentityError> {
    let mut tagged = Probe::open(path)
        .map_err(|err| IdentityError::Tags(err.to_string()))?
        .read()
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    ensure_primary_tag(&mut tagged)?.remove_picture_type(PictureType::CoverFront);
    tagged
        .save_to_path(path, WriteOptions::default())
        .map_err(|err| IdentityError::Tags(err.to_string()))?;
    Ok(())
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

fn text(tag: &Tag, key: ItemKey) -> Option<String> {
    nonempty(tag.get_string(&key).map(|s| s.to_string())).or_else(|| item_text(tag, &key))
}

fn first_text(tag: &Tag, keys: &[ItemKey]) -> Option<String> {
    keys.iter().find_map(|key| text(tag, key.clone()))
}

fn item_text(tag: &Tag, key: &ItemKey) -> Option<String> {
    let item = tag.get(key)?;
    match item.value() {
        ItemValue::Text(value) => nonempty(Some(value.to_string())),
        _ => None,
    }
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

fn set_text(tag: &mut Tag, key: ItemKey, value: Option<&str>) {
    match value.map(str::trim).filter(|s| !s.is_empty()) {
        Some(text) => {
            tag.insert_text(key, text.to_string());
        }
        None => {
            tag.remove_key(&key);
        }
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
