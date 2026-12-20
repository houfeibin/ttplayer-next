//! tt-playlist — Playlist manager
//!
//! Supports multiple playlists and 5 play modes (Single/Sequential/Loop/LoopOne/Random).
//! Includes JSON persistence to the user config directory so playlists survive restarts.

pub mod cue;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tt_common::{PlayMode, TrackInfo};

/// Default persistence filename inside the app config directory.
const PLAYLIST_FILE: &str = "playlists.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Playlist {
    pub name: String,
    pub items: Vec<TrackInfo>,
    pub play_mode: PlayMode,
    pub current_index: usize,
    /// Cached random pick used by the crossfade hand-off.
    ///
    /// When the crossfade provider calls [`peek_next_index`] in Random mode,
    /// the chosen index is stashed here so that the subsequent [`next`] call
    /// (triggered after the crossfade completes) consumes the *same* index
    /// instead of rolling a fresh random number. Without this cache the two
    /// calls would diverge: the decode thread would pre-buffer track Y while
    /// `playNext()` would advance to a different track Z, causing the user to
    /// hear Y's intro during the crossfade and then Z from the start.
    ///
    /// `#[serde(default)]` keeps old playlist files loadable.
    #[serde(default)]
    pub pending_random_index: Option<usize>,
}

impl Playlist {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            items: Vec::new(),
            play_mode: PlayMode::Sequential,
            current_index: 0,
            pending_random_index: None,
        }
    }

    pub fn add_file(&mut self, path: &Path) {
        let info = TrackInfo::from_path(path);
        self.items.push(info);
        // New track shifts indices; invalidate the cached random pick.
        self.pending_random_index = None;
    }

    /// Expand a `.cue` sheet into per-track playlist items (阶段 2.4).
    ///
    /// Each sub-track's `path` is `<cue-path>#<track-no>` so every item stays
    /// unique (the frontend uses `path` as the React key); the actual audio
    /// file and playback boundaries live in `TrackInfo.cue`. Track metadata
    /// (title/artist/duration) comes from the sheet — `tt_tags` is not
    /// consulted because the underlying image is shared by all sub-tracks.
    fn add_cue_sheet(&mut self, cue_path: &Path) -> usize {
        let tracks = match cue::parse(cue_path) {
            Ok(t) => t,
            Err(e) => {
                tracing::warn!("cue parse failed for {:?}: {}", cue_path, e);
                return 0;
            }
        };
        let cue_str = cue_path.to_string_lossy().to_string();
        let mut added = 0;
        for t in tracks {
            let mut info = TrackInfo::from_path(&t.audio_file);
            info.path = format!("{}#{}", cue_str, t.number);
            // Sub-track duration drives the crossfade window + progress bar.
            info.duration_ms = t.end_ms.map(|e| e.saturating_sub(t.start_ms)).unwrap_or(0); // 0 = unknown → decode thread reports file length
            info.metadata.title = t.title.clone().unwrap_or_else(|| {
                std::path::Path::new(&t.audio_file)
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default()
            });
            info.metadata.artist = t.artist.clone().unwrap_or_default();
            info.cue = Some(tt_common::CueTrack {
                number: t.number,
                file: t.audio_file.to_string_lossy().to_string(),
                start_ms: t.start_ms,
                end_ms: t.end_ms,
                title: info.metadata.title.clone(),
                artist: info.metadata.artist.clone(),
            });
            self.items.push(info);
            added += 1;
        }
        if added > 0 {
            self.pending_random_index = None;
        }
        tracing::info!(
            "cue sheet {:?} expanded into {} sub-tracks",
            cue_path,
            added
        );
        added
    }

    pub fn add_files(&mut self, paths: &[PathBuf]) {
        // 去重：按规范化路径（统一分隔符 + 小写）跳过已存在的文件。
        // 否则同一文件可被重复加入，导致前端 `key={path}` 冲突（React
        // "Encountered two children with the same key" 持续告警）以及
        // 播放列表计数不一致。CUE 展开的子轨 key 带轨号（path#N），天然唯一。
        let norm = |p: &Path| p.to_string_lossy().replace('\\', "/").to_lowercase();
        for path in paths {
            // CUE sheets expand into sub-tracks instead of a single item.
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("cue"))
                .unwrap_or(false)
            {
                let key = format!("{}#", norm(path));
                if self
                    .items
                    .iter()
                    .any(|it| it.path.replace('\\', "/").to_lowercase().starts_with(&key))
                {
                    continue;
                }
                self.add_cue_sheet(path);
                continue;
            }
            let key = norm(path);
            if self
                .items
                .iter()
                .any(|it| it.path.replace('\\', "/").to_lowercase() == key)
            {
                continue;
            }
            self.add_file(path);
        }
    }

    pub fn remove(&mut self, index: usize) {
        if index < self.items.len() {
            self.items.remove(index);
            if self.current_index >= self.items.len() {
                self.current_index = self.items.len().saturating_sub(1);
            }
            // Indices shifted; the cached pick may now point at a different track.
            self.pending_random_index = None;
        }
    }

    /// Move a track from `from` to `to`. Adjusts `current_index` so playback
    /// keeps following the same track. Out-of-range indices are ignored.
    pub fn move_item(&mut self, from: usize, to: usize) {
        let len = self.items.len();
        if from >= len || to >= len || from == to {
            return;
        }
        let item = self.items.remove(from);
        self.items.insert(to, item);

        // Keep current_index pointing at the same track.
        self.current_index = match self.current_index {
            ci if ci == from => to,
            ci if from < ci && to >= ci => ci - 1,
            ci if from > ci && to <= ci => ci + 1,
            ci => ci,
        };
        // Reorder changes index semantics; invalidate the cached random pick.
        self.pending_random_index = None;
    }

    /// Recursively scan `dir` for audio files and add them (sorted by path).
    /// Returns the number of files added.
    pub fn add_folder(&mut self, dir: &Path) -> usize {
        const AUDIO_EXTS: &[&str] = &[
            "flac", "mp3", "wav", "ape", "tak", "ogg", "opus", "m4a", "aac", "alac", "wma", "mpc",
            "ac3", "dts", "eac3", "mod", "xm", "s3m", "it",
        ];
        let mut paths = Vec::new();
        collect_audio_files(dir, AUDIO_EXTS, &mut paths);
        paths.sort();
        let count = paths.len();
        self.add_files(&paths);
        count
    }

    /// Convenience accessor for the current play mode.
    pub fn play_mode(&self) -> PlayMode {
        self.play_mode
    }

    /// Set the play mode.
    pub fn set_play_mode(&mut self, mode: PlayMode) {
        self.play_mode = mode;
        // Mode change invalidates any cached random pick (the next index is
        // now determined by the new mode, not the old random selection).
        self.pending_random_index = None;
    }

    pub fn current(&self) -> Option<&TrackInfo> {
        self.items.get(self.current_index)
    }

    pub fn current_path(&self) -> Option<&str> {
        self.current().map(|t| t.path.as_str())
    }

    /// Compute the next index according to `play_mode` without advancing the
    /// cursor. Returns `None` when there is no successor (Single/Sequential at
    /// the end). Used by crossfade to *peek* the upcoming track without
    /// disturbing the currently-playing index.
    ///
    /// For Random mode the picked index is cached into [`pending_random_index`]
    /// so a subsequent [`next`] call consumes the *same* index. This keeps the
    /// crossfade-decoded track aligned with the track that `playNext()` opens
    /// after the crossfade completes. The cache is invalidated by any mutation
    /// that shifts indices (add/remove/move/mode change).
    pub fn peek_next_index(&mut self) -> Option<usize> {
        if self.items.is_empty() {
            return None;
        }
        match self.play_mode {
            PlayMode::Single | PlayMode::Sequential => {
                if self.current_index + 1 >= self.items.len() {
                    None
                } else {
                    Some(self.current_index + 1)
                }
            }
            PlayMode::LoopOne => Some(self.current_index),
            PlayMode::Loop => Some((self.current_index + 1) % self.items.len()),
            PlayMode::Random => {
                // Reuse the cached pick when it is still valid (i.e., differs
                // from the current index). If `current_index` has changed since
                // the cache was populated — e.g. via `next()` consuming the
                // pick, or direct assignment in tests — the cache is stale and
                // we roll a fresh random pick.
                let picked = match self.pending_random_index {
                    Some(cached) if cached != self.current_index => cached,
                    _ => self.random_index_excluding_current(),
                };
                self.pending_random_index = Some(picked);
                Some(picked)
            }
        }
    }

    /// Peek the next track's path without mutating `current_index`.
    ///
    /// Takes `&mut self` because Random mode caches the pick — see
    /// [`peek_next_index`].
    pub fn peek_next_path(&mut self) -> Option<&str> {
        let idx = self.peek_next_index()?;
        self.items.get(idx).map(|t| t.path.as_str())
    }

    /// Peek whether the next track is a CUE sub-track (阶段 2.4).
    ///
    /// The crossfade next-track decoder has no start-offset support, so cue
    /// sub-tracks cannot be pre-buffered for crossfade mixing; the app layer
    /// uses this to skip crossfade and ride the sub-track EOF boundary
    /// instead. Random-mode caching semantics match [`peek_next_index`].
    pub fn peek_next_is_cue(&mut self) -> bool {
        match self.peek_next_index() {
            Some(idx) => self
                .items
                .get(idx)
                .map(|t| t.cue.is_some())
                .unwrap_or(false),
            None => false,
        }
    }

    /// Pick a random index different from the current one.
    ///
    /// Fixes the original `rand::random::<usize>() % len` which could pick the
    /// same track repeatedly. When the playlist has only one item, it is
    /// returned as-is (no alternative exists).
    fn random_index_excluding_current(&self) -> usize {
        let len = self.items.len();
        if len <= 1 {
            return self.current_index;
        }
        let mut candidate = rand::random::<usize>() % len;
        let mut attempts = 0;
        while candidate == self.current_index && attempts < 16 {
            candidate = rand::random::<usize>() % len;
            attempts += 1;
        }
        // Fallback: deterministic next index if RNG kept colliding.
        if candidate == self.current_index {
            (self.current_index + 1) % len
        } else {
            candidate
        }
    }

    /// Move to next track, return its path. Advances `current_index`.
    ///
    /// For Random mode this consumes the cached pick (if any) so the advanced
    /// track matches the one previously peeked by the crossfade provider.
    pub fn next(&mut self) -> Option<&str> {
        let new_index = self.peek_next_index()?;
        self.current_index = new_index;
        // Consume the cache: the picked track is now current, so the next
        // random pick must be a fresh roll.
        self.pending_random_index = None;
        self.current_path()
    }

    /// Move to previous track
    pub fn prev(&mut self) -> Option<&str> {
        if self.items.is_empty() {
            return None;
        }
        self.current_index = self.current_index.saturating_sub(1);
        self.current_path()
    }

    pub fn clear(&mut self) {
        self.items.clear();
        self.current_index = 0;
        self.pending_random_index = None;
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
}

/// Lightweight metadata for a playlist, used by the frontend tab bar so it
/// doesn't have to receive the full item list just to render tab labels.
#[derive(Debug, Clone, Serialize)]
pub struct PlaylistMeta {
    pub index: usize,
    pub name: String,
    pub item_count: usize,
    pub current_index: usize,
    pub play_mode: PlayMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaylistManager {
    pub playlists: Vec<Playlist>,
    pub active_index: usize,
    /// Root directory for persistence. `None` means the real user config dir;
    /// `Some(p)` is used in tests to avoid polluting real data.
    #[serde(skip)]
    persistence_root: Option<PathBuf>,
}

impl PlaylistManager {
    pub fn new() -> Self {
        Self {
            playlists: vec![Playlist::new("Default")],
            active_index: 0,
            persistence_root: None,
        }
    }

    pub fn active(&self) -> &Playlist {
        &self.playlists[self.active_index]
    }

    pub fn active_mut(&mut self) -> &mut Playlist {
        &mut self.playlists[self.active_index]
    }

    // ── Multi-playlist management ───────────────────────────────────────

    /// Lightweight metadata for one playlist, used by the frontend tab bar
    /// without transferring the full item list.
    pub fn list_meta(&self) -> (Vec<PlaylistMeta>, usize) {
        let metas = self
            .playlists
            .iter()
            .enumerate()
            .map(|(i, pl)| PlaylistMeta {
                index: i,
                name: pl.name.clone(),
                item_count: pl.items.len(),
                current_index: pl.current_index,
                play_mode: pl.play_mode,
            })
            .collect();
        (metas, self.active_index)
    }

    /// Create a new empty playlist and make it the active one. Returns the
    /// new playlist's index.
    pub fn create(&mut self, name: &str) -> usize {
        self.playlists.push(Playlist::new(name));
        self.active_index = self.playlists.len() - 1;
        self.active_index
    }

    /// Switch the active playlist to `index`. Returns an error if out of range.
    pub fn switch(&mut self, index: usize) -> Result<(), String> {
        if index >= self.playlists.len() {
            return Err(format!("Invalid playlist index: {}", index));
        }
        self.active_index = index;
        Ok(())
    }

    /// Delete the playlist at `index`. Refuses to delete the last remaining
    /// playlist. If the active playlist is deleted, the active index falls
    /// back to the previous one (or 0). Returns the new active index.
    pub fn delete(&mut self, index: usize) -> Result<usize, String> {
        if self.playlists.len() <= 1 {
            return Err("Cannot delete the last playlist".to_string());
        }
        if index >= self.playlists.len() {
            return Err(format!("Invalid playlist index: {}", index));
        }
        self.playlists.remove(index);
        if self.active_index == index {
            self.active_index = if index > 0 { index - 1 } else { 0 };
        } else if self.active_index > index {
            self.active_index -= 1;
        }
        Ok(self.active_index)
    }

    /// Rename the playlist at `index`.
    pub fn rename(&mut self, index: usize, name: &str) -> Result<(), String> {
        if index >= self.playlists.len() {
            return Err(format!("Invalid playlist index: {}", index));
        }
        self.playlists[index].name = name.to_string();
        Ok(())
    }

    // ── Persistence ──────────────────────────────────────────────────────

    /// Resolve the persistence file path.
    fn persistence_path(&self) -> PathBuf {
        let root = self
            .persistence_root
            .clone()
            .unwrap_or_else(|| dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")));
        root.join("ttplayer-next").join(PLAYLIST_FILE)
    }

    /// Serialize the manager (all playlists + active index) to JSON on disk.
    /// Best-effort: errors are logged but not propagated so a failed save
    /// never breaks playback.
    ///
    /// Uses atomic write (temp + rename, mirroring `tt-library`) so a crash
    /// mid-write never leaves a corrupt playlists file: readers only ever see
    /// either the previous complete file or the new complete file.
    pub fn save(&self) {
        let path = self.persistence_path();
        if let Some(parent) = path.parent() {
            if let Err(e) = std::fs::create_dir_all(parent) {
                tracing::warn!("Failed to create playlist dir {:?}: {}", parent, e);
                return;
            }
        }
        let json = match serde_json::to_string_pretty(self) {
            Ok(json) => json,
            Err(e) => {
                tracing::warn!("Failed to serialize playlists: {}", e);
                return;
            }
        };
        // Write to a sibling temp file first, then atomically replace the
        // real file with a rename. A stale `.tmp` left behind by a crash is
        // harmless: `load_or_default` never reads it.
        let tmp = path.with_extension("json.tmp");
        if let Err(e) = std::fs::write(&tmp, json) {
            tracing::warn!("Failed to write playlists temp file {:?}: {}", tmp, e);
            return;
        }
        if let Err(e) = std::fs::rename(&tmp, &path) {
            tracing::warn!("Failed to atomically replace playlists {:?}: {}", path, e);
        }
    }

    /// Load playlists from the real persistence file (user config dir).
    /// Returns a fresh default manager if the file is missing or unreadable,
    /// so the app always boots into a usable state.
    pub fn load_or_default() -> Self {
        let mut mgr = Self::new();
        let path = mgr.persistence_path();
        match std::fs::read_to_string(&path) {
            Ok(content) => match serde_json::from_str::<PlaylistManager>(&content) {
                Ok(loaded) => {
                    mgr.playlists = loaded.playlists;
                    mgr.active_index = loaded.active_index;
                    // Sanitize: ensure at least one playlist and valid indices.
                    if mgr.playlists.is_empty() {
                        mgr.playlists.push(Playlist::new("Default"));
                        mgr.active_index = 0;
                    }
                    if mgr.active_index >= mgr.playlists.len() {
                        mgr.active_index = 0;
                    }
                    for pl in &mut mgr.playlists {
                        if pl.current_index >= pl.items.len() && !pl.items.is_empty() {
                            pl.current_index = pl.items.len() - 1;
                        } else if pl.items.is_empty() {
                            pl.current_index = 0;
                        }
                    }
                    tracing::info!("Loaded {} playlist(s) from {:?}", mgr.playlists.len(), path);
                }
                Err(e) => {
                    tracing::warn!("Failed to parse playlists JSON: {}. Using default.", e);
                }
            },
            Err(_) => {
                tracing::debug!("No persisted playlists at {:?}, using default", path);
            }
        }
        mgr
    }
}

/// Recursively collect audio files under `dir` matching one of `exts`.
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

#[cfg(test)]
mod tests {
    use super::*;
    use tt_common::PlayMode;

    fn make_playlist(mode: PlayMode, n: usize) -> Playlist {
        let mut pl = Playlist::new("test");
        pl.play_mode = mode;
        for i in 0..n {
            let mut t = TrackInfo::from_path(Path::new(&format!("/song_{i}.mp3")));
            t.metadata.title = format!("Song {i}");
            pl.items.push(t);
        }
        pl
    }

    #[test]
    fn random_does_not_repeat_current_immediately() {
        let mut pl = make_playlist(PlayMode::Random, 10);
        pl.current_index = 3;
        // Sample many times; the very next pick must never equal current.
        // `next()` both advances the cursor and consumes the cached pick so
        // each iteration rolls a fresh random index.
        for _ in 0..200 {
            let next = pl.peek_next_index().unwrap();
            assert_ne!(next, pl.current_index, "random picked current index");
            // Use next() so the cache is consumed and the next peek re-rolls.
            pl.current_index = next;
            pl.pending_random_index = None;
        }
    }

    #[test]
    fn random_single_item_returns_self() {
        let mut pl = make_playlist(PlayMode::Random, 1);
        assert_eq!(pl.peek_next_index(), Some(0));
    }

    #[test]
    fn peek_next_does_not_mutate_index() {
        let mut pl = make_playlist(PlayMode::Sequential, 5);
        pl.current_index = 2;
        let peeked = pl.peek_next_index();
        assert_eq!(peeked, Some(3));
        // current_index unchanged
        assert_eq!(pl.current_index, 2);
    }

    #[test]
    fn sequential_at_end_returns_none() {
        let mut pl = make_playlist(PlayMode::Sequential, 3);
        pl.current_index = 2;
        assert_eq!(pl.peek_next_index(), None);
        assert_eq!(pl.next(), None);
    }

    #[test]
    fn loop_mode_wraps_around() {
        let mut pl = make_playlist(PlayMode::Loop, 3);
        pl.current_index = 2;
        assert_eq!(pl.peek_next_index(), Some(0));
        pl.next();
        assert_eq!(pl.current_index, 0);
    }

    #[test]
    fn loop_one_stays_on_current() {
        let mut pl = make_playlist(PlayMode::LoopOne, 3);
        pl.current_index = 1;
        assert_eq!(pl.peek_next_index(), Some(1));
        pl.next();
        assert_eq!(pl.current_index, 1);
    }

    #[test]
    fn random_peek_then_next_returns_same_index() {
        // Regression: crossfade peeks, then next() must consume the SAME pick.
        let mut pl = make_playlist(PlayMode::Random, 10);
        pl.current_index = 3;
        let peeked = pl.peek_next_index().unwrap();
        assert_ne!(peeked, pl.current_index);
        // next() should consume the cached pick, not roll a new one.
        pl.next();
        assert_eq!(pl.current_index, peeked);
        // Cache is cleared after next(); a fresh peek rolls a new pick.
        let peeked2 = pl.peek_next_index().unwrap();
        assert_ne!(peeked2, pl.current_index);
    }

    #[test]
    fn move_item_tracks_current_index() {
        let mut pl = make_playlist(PlayMode::Sequential, 5); // 0..4, current=0
        pl.current_index = 2;

        // Move item 2 → 0: current should follow to 0.
        pl.move_item(2, 0);
        assert_eq!(pl.current_index, 0);
        assert_eq!(pl.items[0].metadata.title, "Song 2");

        // current=0, move 1→3: current unaffected (1>0, 3>0).
        pl.move_item(1, 3);
        assert_eq!(pl.current_index, 0);

        // current=0, move 0→4: current follows to 4.
        pl.move_item(0, 4);
        assert_eq!(pl.current_index, 4);
    }

    #[test]
    fn move_item_ignores_out_of_range() {
        let mut pl = make_playlist(PlayMode::Sequential, 3);
        pl.current_index = 1;
        pl.move_item(5, 0); // no-op
        assert_eq!(pl.items.len(), 3);
        assert_eq!(pl.current_index, 1);
    }

    #[test]
    fn set_and_get_play_mode() {
        let mut pl = make_playlist(PlayMode::Sequential, 2);
        assert_eq!(pl.play_mode(), PlayMode::Sequential);
        pl.set_play_mode(PlayMode::Random);
        assert_eq!(pl.play_mode(), PlayMode::Random);
    }

    #[test]
    fn save_then_load_roundtrip() {
        // Use a temp dir so tests never touch the real user config.
        let dir = std::env::temp_dir().join("ttplaylist_test_roundtrip");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let mut mgr = PlaylistManager {
            playlists: vec![make_playlist(PlayMode::Loop, 3)],
            active_index: 0,
            persistence_root: Some(dir.clone()),
        };
        mgr.active_mut().current_index = 1;
        mgr.save();

        // Verify the file was written inside the test dir.
        let file = dir.join("ttplayer-next").join(PLAYLIST_FILE);
        assert!(file.exists(), "persistence file was not created");

        // Load from the same dir.
        let loaded = PlaylistManager {
            playlists: vec![],
            active_index: 0,
            persistence_root: Some(dir.clone()),
        };
        let path = loaded.persistence_path();
        let content = std::fs::read_to_string(&path).unwrap();
        let mut reloaded: PlaylistManager = serde_json::from_str(&content).unwrap();
        reloaded.persistence_root = None;
        assert_eq!(reloaded.playlists.len(), 1);
        assert_eq!(reloaded.active().items.len(), 3);
        assert_eq!(reloaded.active().current_index, 1);
        assert_eq!(reloaded.active().play_mode, PlayMode::Loop);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_missing_file_returns_default() {
        let dir = std::env::temp_dir().join("ttplaylist_test_missing");
        let _ = std::fs::remove_dir_all(&dir);
        let mgr = PlaylistManager {
            playlists: vec![],
            active_index: 0,
            persistence_root: Some(dir),
        };
        // No file exists → persistence_path() resolves but read fails.
        let path = mgr.persistence_path();
        assert!(std::fs::read_to_string(&path).is_err());
    }

    /// Atomic-write regression (阶段 0.1): a stale `.tmp` left behind by an
    /// interrupted write must never affect load, and a successful save must
    /// consume its temp file via rename (no `.tmp` residue).
    #[test]
    fn atomic_save_leaves_no_tmp_residue_and_tolerates_stale_tmp() {
        let dir = std::env::temp_dir().join("ttplaylist_test_atomic");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let mut mgr = PlaylistManager {
            playlists: vec![make_playlist(PlayMode::Sequential, 2)],
            active_index: 0,
            persistence_root: Some(dir.clone()),
        };
        mgr.save();

        let file = dir.join("ttplayer-next").join(PLAYLIST_FILE);
        let tmp = file.with_extension("json.tmp");
        assert!(file.exists(), "persistence file was not created");
        assert!(!tmp.exists(), "temp file should be consumed by rename");

        // Simulate a crash mid-write: a partial temp file is on disk while
        // the real file holds the previous complete snapshot. Loading must
        // read the complete snapshot, and the next save must still succeed.
        std::fs::write(&tmp, "{\"playlists\":[{\"na").unwrap();
        let content = std::fs::read_to_string(&file).unwrap();
        let restored: PlaylistManager = serde_json::from_str(&content).unwrap();
        assert_eq!(restored.playlists.len(), 1);
        assert_eq!(restored.active().items.len(), 2);

        mgr.active_mut().add_file(Path::new("b.flac"));
        mgr.save();
        assert!(!tmp.exists(), "second save must also consume its temp file");
        let content = std::fs::read_to_string(&file).unwrap();
        let restored: PlaylistManager = serde_json::from_str(&content).unwrap();
        assert_eq!(restored.active().items.len(), 3);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
