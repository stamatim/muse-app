-- Unversioned tracks table as it shipped before schema versioning (PR 5B / #45).
CREATE TABLE tracks (
  path TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  format TEXT NOT NULL,
  room TEXT NOT NULL,
  processed INTEGER NOT NULL,
  keeper INTEGER NOT NULL,
  playable INTEGER NOT NULL,
  unplayable_reason TEXT,
  title TEXT,
  artist TEXT,
  album_artist TEXT,
  album TEXT,
  date TEXT,
  track_number TEXT,
  genres TEXT,
  remixer TEXT,
  label TEXT,
  has_cover INTEGER NOT NULL,
  receipt TEXT,
  source TEXT,
  duration_secs REAL NOT NULL,
  sample_rate INTEGER NOT NULL,
  channels INTEGER NOT NULL,
  bits_per_sample INTEGER NOT NULL,
  codec TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  pcm_sha256 TEXT,
  fields TEXT NOT NULL,
  mtime_ms REAL NOT NULL,
  size INTEGER NOT NULL
);

INSERT INTO tracks (
  path, identity, format, room, processed, keeper, playable, unplayable_reason,
  title, artist, album_artist, album, date, track_number, genres, remixer, label,
  has_cover, receipt, source, duration_secs, sample_rate, channels, bits_per_sample,
  codec, fingerprint, pcm_sha256, fields, mtime_ms, size
) VALUES (
  '/vault/inbox/night.wav', 'id-1', 'wav', 'inbox', 0, 1, 1, NULL,
  'Night Bus', 'Dusk', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
  0, NULL, NULL, 180, 44100, 2, 16,
  'pcm', '[]', NULL, '{}', 1, 100
);
