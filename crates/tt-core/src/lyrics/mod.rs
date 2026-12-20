pub mod crypto;
pub mod lrc_convert;
pub mod netease;
pub mod parser;
pub mod provider;
pub mod qqmusic;
pub mod timing;

pub use parser::{
    LrcFile, LrcLine, LrcMetadata, lrc_path_for_audio, lrcfile_to_string, write_lrc_file,
};
pub use provider::{LyricSearchResult, LyricsProviderRegistry, NETEASE_SOURCE, QQMUSIC_SOURCE};
pub use timing::LyricsEngine;
