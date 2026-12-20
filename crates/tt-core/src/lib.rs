#![allow(clippy::arc_with_non_send_sync)]

pub mod buffer;
pub mod codecs;
pub mod dsp;
pub mod lyrics;
pub mod output;
pub mod player;
pub mod skin;

pub use buffer::AudioBuffer;
pub use codecs::{AudioDecoder, CodecRegistry, DecoderInstance};
pub use output::{AtomicVolume, AudioOutput};
pub use player::AudioPipeline;
pub use skin::{SkinDefinition, SkinInfo, SkinManager};
