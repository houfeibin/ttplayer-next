//! tt-library — Media library manager
//!
//! Scans a folder tree for audio files, reads tags via `tt_tags`, and
//! aggregates them into albums / artists / genres collections. The library is
//! persisted as `library.json` in the app config dir so the UI can browse
//! without re-scanning on every launch. Cover art is NOT stored (would bloat
//! the file to hundreds of MB) — the frontend lazy-loads covers via a separate
//! IPC that reads `tt_tags::read(path).cover_art` on demand.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tt_common::SongMetadata;

/// Default persistence filename inside the app config directory.
const LIBRARY_FILE: &str = "library.json";
/// Subdirectory under the OS config dir (kept in sync with `playlists.json`).
const CONFIG_SUBDIR: &str = "ttplayer-next";
/// Unknown-genre bucket label for tracks whose genre tag is empty.
const UNKNOWN_GENRE: &str = "未知流派";
/// Schema version — bump when the on-disk format changes to allow migrations.
const SCHEMA_VERSION: u32 = 1;
/// Audio extensions supported by the scanner (kept aligned with `tt-playlist`).
const AUDIO_EXTS: &[&str] = &[
    "flac", "mp3", "wav", "ape", "tak", "ogg", "opus", "m4a", "aac", "alac", "wma", "mpc", "ac3",
    "dts", "eac3", "mod", "xm", "s3m", "it",
];

/// Lightweight per-track view stored in the library. Excludes cover art and
/// audio-technical fields the library UI does not need (the file-properties
/// dialog already reads those on demand via `tt_tags`).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTrack {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub year: Option<u32>,
    pub track: Option<u32>,
    pub genre: String,
    pub duration_ms: Option<u64>,
}

impl LibraryTrack {
    /// Build a `LibraryTrack` from a scanned path + its parsed metadata.
    fn from_meta(path: &Path, m: &SongMetadata) -> Self {
        Self {
            path: path.to_string_lossy().to_string(),
            title: m.title.clone(),
            artist: m.artist.clone(),
            album: m.album.clone(),
            album_artist: m.album_artist.clone(),
            year: m.year,
            track: m.track,
            genre: m.genre.clone(),
            duration_ms: m.duration_ms,
        }
    }
}

/// Aggregated album entry. The `id` is a stable composite key so the frontend
/// can reference albums across re-scans even if ordering changes.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibraryAlbum {
    pub id: String,
    pub title: String,
    pub album_artist: String,
    pub year: Option<u32>,
    pub track_count: usize,
    /// All track paths belonging to this album, ordered by `track` number
    /// (ties broken by path) so playback starts at track 1.
    pub paths: Vec<String>,
    /// First track path after sorting — used by the frontend to lazy-load the
    /// cover via `library_get_cover`. Storing just one path keeps the JSON
    /// small while still giving the UI a cover source.
    pub cover_path: String,
}

/// Aggregated artist entry. `name` doubles as the unique id.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibraryArtist {
    pub name: String,
    pub album_count: usize,
    pub track_count: usize,
    pub album_ids: Vec<String>,
    /// Path of the first track of the artist's first album — used as the
    /// artist avatar source (lazy-loaded on the frontend).
    pub cover_path: String,
}

/// Aggregated genre entry. `name` doubles as the unique id.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibraryGenre {
    pub name: String,
    pub album_count: usize,
    pub artist_count: usize,
    /// Up to N representative album ids (capped to keep the JSON compact).
    pub album_ids: Vec<String>,
    pub artist_names: Vec<String>,
}

/// Top-level library container persisted to `library.json`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub version: u32,
    pub scanned_at: u64,
    pub scanned_root: String,
    pub tracks: Vec<LibraryTrack>,
    pub albums: Vec<LibraryAlbum>,
    pub artists: Vec<LibraryArtist>,
    pub genres: Vec<LibraryGenre>,
}

/// Summary returned to the caller after a scan (avoids re-shipping the whole
/// library back through the scan response).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySummary {
    pub track_count: usize,
    pub album_count: usize,
    pub artist_count: usize,
    pub genre_count: usize,
    pub duration_ms: u64,
}

impl Library {
    pub fn new() -> Self {
        Self {
            version: SCHEMA_VERSION,
            ..Default::default()
        }
    }

    /// Recursively scan `root` for audio files, read tags via `tt_tags`, and
    /// aggregate into albums / artists / genres. Errors on individual files
    /// are logged and skipped (the file simply won't appear in the library),
    /// so a single corrupt file never aborts the whole scan.
    pub fn scan_folder(root: &Path) -> anyhow::Result<Self> {
        let mut paths = Vec::new();
        collect_audio_files(root, AUDIO_EXTS, &mut paths);
        paths.sort();

        let path_strs: Vec<String> = paths
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        let results = tt_tags::read_batch(&path_strs);

        let mut tracks: Vec<LibraryTrack> = Vec::with_capacity(paths.len());
        for (path, result) in paths.iter().zip(results.iter()) {
            if result.err.is_some() {
                tracing::warn!(
                    "library: skip unreadable file {:?}: {}",
                    path,
                    result.err.as_deref().unwrap_or("?")
                );
                continue;
            }
            // Reconstruct SongMetadata from the batch view (read_batch returns
            // a BatchTagView which omits cover/duration; we only need the
            // text fields here, so a manual conversion is fine).
            let view = &result.ok;
            let meta = SongMetadata {
                title: view.title.clone(),
                artist: view.artist.clone(),
                album: view.album.clone(),
                album_artist: view.album_artist.clone(),
                year: view.year,
                track: view.track,
                genre: view.genre.clone(),
                ..Default::default()
            };
            tracks.push(LibraryTrack::from_meta(path, &meta));
        }

        let scanned_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let mut lib = Self {
            version: SCHEMA_VERSION,
            scanned_at,
            scanned_root: root.to_string_lossy().to_string(),
            tracks,
            albums: Vec::new(),
            artists: Vec::new(),
            genres: Vec::new(),
        };
        lib.aggregate();
        Ok(lib)
    }

    /// Incremental rescan of `roots` (阶段 4.3).
    ///
    /// Fast path: when the on-disk audio file set is unchanged (same path
    /// multiset), returns `Ok(false)` without re-reading a single tag — the
    /// directory walk is the only cost, so the watcher can call this freely.
    /// When files were added or removed, performs a full re-scan (re-reading
    /// tags), replaces the library content in place, and returns `Ok(true)`.
    ///
    /// Note: metadata-only edits (tags changed on an existing file) are NOT
    /// detected by design — the path set is the delta criterion, matching the
    /// W1 acceptance (放入/删除文件后自动增减).
    pub fn scan_paths_delta(&mut self, roots: &[PathBuf]) -> anyhow::Result<bool> {
        let mut paths: Vec<PathBuf> = Vec::new();
        for root in roots {
            collect_audio_files(root, AUDIO_EXTS, &mut paths);
        }
        paths.sort();
        let unchanged = paths.len() == self.tracks.len()
            && paths.iter().all(|p| {
                let s = p.to_string_lossy().to_string();
                self.tracks.iter().any(|t| t.path == s)
            });
        if unchanged {
            return Ok(false);
        }

        // Changed — full rescan and replace in place. Merge multiple roots
        // (the app currently scans a single root, but stay multi-root safe).
        let mut merged = Library::new();
        for root in roots {
            let scanned = Library::scan_folder(root)?;
            if merged.scanned_root.is_empty() {
                merged.scanned_root = scanned.scanned_root;
            }
            merged.tracks.extend(scanned.tracks);
        }
        merged.aggregate();
        merged.scanned_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        *self = merged;
        Ok(true)
    }

    /// Build `albums` / `artists` / `genres` from `tracks`. Idempotent —
    /// safe to call after manually editing `tracks`.
    fn aggregate(&mut self) {
        self.aggregate_albums();
        self.aggregate_artists();
        self.aggregate_genres();
    }

    /// Group tracks by `(album, album_artist)`; when `album_artist` is empty,
    /// fall back to the track's `artist` so multi-artist compilations don't
    /// collapse into one bucket.
    fn aggregate_albums(&mut self) {
        // BTreeMap gives deterministic output order (by album title, then artist).
        type AlbumKey = (String, String);
        let mut groups: BTreeMap<AlbumKey, Vec<&LibraryTrack>> = BTreeMap::new();
        for t in &self.tracks {
            let album_key = if t.album.is_empty() {
                // No album tag → bucket under "<unknown>" so the track is still visible.
                "<未知专辑>".to_string()
            } else {
                t.album.clone()
            };
            let artist_key = if t.album_artist.is_empty() {
                if t.artist.is_empty() {
                    "<未知艺术家>".to_string()
                } else {
                    t.artist.clone()
                }
            } else {
                t.album_artist.clone()
            };
            groups.entry((album_key, artist_key)).or_default().push(t);
        }

        self.albums = groups
            .into_iter()
            .map(|((album, artist), mut tracks)| {
                // Sort by track number (None last); ties broken by path for stability.
                tracks.sort_by(|a, b| a.track.cmp(&b.track).then_with(|| a.path.cmp(&b.path)));
                let cover_path = tracks.first().map(|t| t.path.clone()).unwrap_or_default();
                let year = tracks.first().and_then(|t| t.year);
                LibraryAlbum {
                    id: format!("{}||{}", album, artist),
                    title: album,
                    album_artist: artist,
                    year,
                    track_count: tracks.len(),
                    paths: tracks.iter().map(|t| t.path.clone()).collect(),
                    cover_path,
                }
            })
            .collect();
    }

    /// Group tracks by `artist` (splitting multi-artist tags on `/` and `;`).
    /// Each artist entry references the albums that contain their tracks.
    fn aggregate_artists(&mut self) {
        // Map artist name → (set of album ids, list of (track, album_cover_path))
        let mut by_artist: BTreeMap<String, ArtistAccum> = BTreeMap::new();
        for t in &self.tracks {
            for name in split_artist_names(&t.artist) {
                let acc = by_artist.entry(name).or_default();
                acc.track_count += 1;
                // Track which album this track belongs to.
                let album_key = if t.album.is_empty() {
                    "<未知专辑>".to_string()
                } else {
                    t.album.clone()
                };
                let album_artist = if t.album_artist.is_empty() {
                    if t.artist.is_empty() {
                        "<未知艺术家>".to_string()
                    } else {
                        t.artist.clone()
                    }
                } else {
                    t.album_artist.clone()
                };
                let album_id = format!("{}||{}", album_key, album_artist);
                acc.album_ids.insert(album_id);
                if acc.cover_path.is_empty() {
                    acc.cover_path = t.path.clone();
                }
            }
        }

        self.artists = by_artist
            .into_iter()
            .map(|(name, acc)| LibraryArtist {
                name: name.clone(),
                album_count: acc.album_ids.len(),
                track_count: acc.track_count,
                album_ids: acc.album_ids.into_iter().collect(),
                cover_path: acc.cover_path,
            })
            .collect();
    }

    /// Group tracks by `genre` (empty → UNKNOWN_GENRE bucket).
    fn aggregate_genres(&mut self) {
        let mut by_genre: BTreeMap<String, GenreAccum> = BTreeMap::new();
        for t in &self.tracks {
            let genre = if t.genre.is_empty() {
                UNKNOWN_GENRE.to_string()
            } else {
                t.genre.clone()
            };
            let acc = by_genre.entry(genre).or_default();
            let album_key = if t.album.is_empty() {
                "<未知专辑>".to_string()
            } else {
                t.album.clone()
            };
            let album_artist = if t.album_artist.is_empty() {
                if t.artist.is_empty() {
                    "<未知艺术家>".to_string()
                } else {
                    t.artist.clone()
                }
            } else {
                t.album_artist.clone()
            };
            let album_id = format!("{}||{}", album_key, album_artist);
            acc.album_ids.insert(album_id);
            for name in split_artist_names(&t.artist) {
                acc.artist_names.insert(name);
            }
        }

        const MAX_REPS: usize = 24;
        self.genres = by_genre
            .into_iter()
            .map(|(name, acc)| LibraryGenre {
                name,
                album_count: acc.album_ids.len(),
                artist_count: acc.artist_names.len(),
                album_ids: acc.album_ids.into_iter().take(MAX_REPS).collect(),
                artist_names: acc.artist_names.into_iter().take(MAX_REPS).collect(),
            })
            .collect();
    }

    /// Compute a summary used by scan responses and status polling.
    pub fn summary(&self) -> LibrarySummary {
        let duration_ms: u64 = self.tracks.iter().filter_map(|t| t.duration_ms).sum();
        LibrarySummary {
            track_count: self.tracks.len(),
            album_count: self.albums.len(),
            artist_count: self.artists.len(),
            genre_count: self.genres.len(),
            duration_ms,
        }
    }

    /// Persist the library to `<config_dir>/ttplayer-next/library.json`.
    /// Uses atomic write (temp + rename) so a crash mid-write never leaves a
    /// corrupt library file.
    pub fn save(&self) -> anyhow::Result<()> {
        let path = library_path()?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(self)?;
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, json)?;
        std::fs::rename(&tmp, &path)?;
        Ok(())
    }

    /// Load the library from disk, or return an empty library on any error
    /// (missing file, parse error, schema mismatch). Errors are logged but
    /// not propagated: a corrupt library should never block app startup.
    pub fn load_or_default() -> Self {
        match Self::load() {
            Ok(lib) => lib,
            Err(e) => {
                tracing::warn!("library load failed (using empty): {}", e);
                Self::new()
            }
        }
    }

    fn load() -> anyhow::Result<Self> {
        let path = library_path()?;
        let bytes = std::fs::read(&path)?;
        let lib: Library = serde_json::from_slice(&bytes)?;
        // If the on-disk schema is older than current, we could migrate here.
        // For now just log the version mismatch; future bumps can add a match arm.
        if lib.version != SCHEMA_VERSION {
            tracing::warn!(
                "library schema mismatch: file={} current={}",
                lib.version,
                SCHEMA_VERSION
            );
        }
        Ok(lib)
    }
}

/// Internal accumulator used while building artist entries.
struct ArtistAccum {
    track_count: usize,
    album_ids: std::collections::BTreeSet<String>,
    cover_path: String,
}
impl Default for ArtistAccum {
    fn default() -> Self {
        Self {
            track_count: 0,
            album_ids: Default::default(),
            cover_path: String::new(),
        }
    }
}

/// Internal accumulator used while building genre entries.
struct GenreAccum {
    album_ids: std::collections::BTreeSet<String>,
    artist_names: std::collections::BTreeSet<String>,
}
impl Default for GenreAccum {
    fn default() -> Self {
        Self {
            album_ids: Default::default(),
            artist_names: Default::default(),
        }
    }
}

/// Split a multi-artist tag string into individual names. Common separators:
/// `/`, `;`, `&`, `feat.`, `ft.`, `with`. Returns the trimmed input as a
/// single element if no separator is found (preserves the original artist
/// name for tags that legitimately contain one of these substrings).
fn split_artist_names(artist: &str) -> Vec<String> {
    let trimmed = artist.trim();
    if trimmed.is_empty() {
        return vec!["<未知艺术家>".to_string()];
    }
    // Split on `/` and `;` — these are the most common multi-artist separators
    // in ID3/Vorbis tags. `&` and `feat./ft./with` are intentionally NOT split
    // here because they often appear inside legitimate artist names.
    let mut names: Vec<String> = Vec::new();
    for part in trimmed.split(|c| c == '/' || c == ';') {
        let n = part.trim();
        if !n.is_empty() {
            names.push(n.to_string());
        }
    }
    if names.is_empty() {
        names.push(trimmed.to_string());
    }
    names
}

/// Recursively collect audio files under `dir` matching one of `exts`.
/// Mirrors the private `collect_audio_files` in `tt-playlist` so the library
/// scanner stays independent of playlist internals.
fn collect_audio_files(dir: &Path, exts: &[&str], out: &mut Vec<PathBuf>) {
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_audio_files(&path, exts, out);
        } else if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            let ext_lower = ext.to_lowercase();
            if exts.contains(&ext_lower.as_str()) {
                out.push(path);
            }
        }
    }
}

/// Resolve the on-disk library path: `<os_config_dir>/ttplayer-next/library.json`.
fn library_path() -> anyhow::Result<PathBuf> {
    let cfg = dirs::config_dir().ok_or_else(|| anyhow::anyhow!("no OS config dir available"))?;
    Ok(cfg.join(CONFIG_SUBDIR).join(LIBRARY_FILE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_handles_multi_artist() {
        assert_eq!(split_artist_names("A / B; C"), vec!["A", "B", "C"]);
        assert_eq!(split_artist_names("Solo Artist"), vec!["Solo Artist"]);
        assert_eq!(split_artist_names(""), vec!["<未知艺术家>"]);
        // Whitespace trimmed
        assert_eq!(split_artist_names("  A  /  B  "), vec!["A", "B"]);
    }

    #[test]
    fn empty_library_has_zero_summary() {
        let lib = Library::new();
        let s = lib.summary();
        assert_eq!(s.track_count, 0);
        assert_eq!(s.album_count, 0);
        assert_eq!(s.artist_count, 0);
        assert_eq!(s.genre_count, 0);
    }
}
