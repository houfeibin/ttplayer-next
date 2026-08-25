pub mod crypto;
pub mod lrc_convert;
pub mod netease;
pub mod parser;
pub mod provider;
pub mod qqmusic;
pub mod timing;

pub use parser::{LrcFile, LrcLine, LrcMetadata, lrcfile_to_string, write_lrc_file, lrc_path_for_audio};
pub use provider::{
    LyricsProviderRegistry, LyricSearchResult, NETEASE_SOURCE, QQMUSIC_SOURCE,
};
pub use timing::LyricsEngine;
