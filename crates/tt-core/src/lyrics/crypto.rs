/// Cryptographic primitives for online lyrics providers.
///
/// Two families live here:
/// - **NetEase weapi**: AES-128-CBC double encryption + textbook RSA, used to
///   authenticate requests to `music.163.com/weapi/*` endpoints.
/// - **QQ Music verbatim lyrics**: 3-stage 2-key Triple-DES + zlib inflate,
///   used to decrypt the hex-encoded payload returned by the
///   `lyric_download.fcg` endpoint. (Added in M4.)
///
/// The weapi algorithm mirrors the reference C# implementation in
/// jitwxs/163MusicLyrics (`NetEaseMusicNativeApi.cs`).
use aes::cipher::{BlockEncryptMut, KeyIvInit, block_padding::Pkcs7};
use base64::Engine;
use des::TdesEde2;
use des::cipher::generic_array::GenericArray;
use des::cipher::{BlockDecrypt, BlockEncrypt, KeyInit};
use num_bigint::BigUint;
use num_traits::Num;
use rand::Rng;
use std::io::Read;

type Aes128CbcEnc = cbc::Encryptor<aes::Aes128>;

/// Fixed first-pass AES key (the well-known NetEase "nonce").
const NONCE: &str = "0CoJUm6Qyw8W8jud";
/// AES-CBC IV shared by both passes.
const IV: &str = "0102030405060708";
/// RSA public exponent (hex).
const PUBKEY: &str = "010001";
/// RSA modulus (256 hex chars).
const MODULUS: &str = "00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7";
/// Character pool for the per-request random secret key.
const KEY_CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/// AES-128-CBC encrypt `plaintext` with the given key/iv (both 16 bytes),
/// returning Base64. PKCS#7 padded.
fn aes_cbc_encrypt(plaintext: &str, key: &str, iv: &str) -> String {
    let cipher = Aes128CbcEnc::new(key.as_bytes().into(), iv.as_bytes().into());
    let pt = plaintext.as_bytes();
    // PKCS#7 needs up to one extra block of padding space.
    let mut buf = vec![0u8; pt.len() + 16];
    buf[..pt.len()].copy_from_slice(pt);
    let ct = cipher
        .encrypt_padded_mut::<Pkcs7>(&mut buf, pt.len())
        .expect("PKCS7 padding always succeeds with adequate buffer");
    base64::engine::general_purpose::STANDARD.encode(ct)
}

/// Textbook RSA (no padding): reverse `text`, interpret its UTF-8 bytes as a
/// big-endian hex integer, raise it to `PUBKEY` mod `MODULUS`, and emit the
/// result as a 256-char lowercase hex string (left-zero-padded).
fn rsa_encrypt(text: &str) -> String {
    let reversed: String = text.chars().rev().collect();
    let text_hex: String = reversed.bytes().map(|b| format!("{:02x}", b)).collect();
    let base = BigUint::from_str_radix(&text_hex, 16).expect("weapi: reversed key is valid hex");
    let exp = BigUint::from_str_radix(PUBKEY, 16).expect("weapi: pubkey valid");
    let modulus = BigUint::from_str_radix(MODULUS, 16).expect("weapi: modulus valid");
    let result = base.modpow(&exp, &modulus);
    format!("{:0>256x}", result)
}

/// Generate a random 16-char secret key from `KEY_CHARS`.
fn generate_random_key(len: usize) -> String {
    let mut rng = rand::thread_rng();
    (0..len)
        .map(|_| {
            let idx = rng.gen_range(0..KEY_CHARS.len());
            KEY_CHARS[idx] as char
        })
        .collect()
}

/// Holds a per-request random secret key plus its RSA-encrypted form.
///
/// One `WeapiCrypto` encrypts any number of payloads with the same key pair;
/// callers typically build one per HTTP request.
pub struct WeapiCrypto {
    secret_key: String,
    enc_sec_key: String,
}

impl WeapiCrypto {
    /// Generate a fresh random key pair.
    pub fn new() -> Self {
        let secret_key = generate_random_key(16);
        let enc_sec_key = rsa_encrypt(&secret_key);
        Self {
            secret_key,
            enc_sec_key,
        }
    }

    /// Encrypt `raw` (typically a JSON string) into the `(params, encSecKey)`
    /// form fields expected by `music.163.com/weapi/*`.
    pub fn encrypt(&self, raw: &str) -> (String, String) {
        let params1 = aes_cbc_encrypt(raw, NONCE, IV);
        let params2 = aes_cbc_encrypt(&params1, &self.secret_key, IV);
        (params2, self.enc_sec_key.clone())
    }
}

impl Default for WeapiCrypto {
    fn default() -> Self {
        Self::new()
    }
}

// ── QQ Music verbatim lyrics decryption ───────────────────────────────────

/// 3-stage 2-key Triple-DES (DES-EDE2) keys used by QQ Music's
/// `lyric_download.fcg` endpoint. Each key is 16 bytes = K1 || K2 (K3 = K1).
const QQ_KEY1: &[u8; 16] = b"!@#)(NHLiuy*$%^&";
const QQ_KEY2: &[u8; 16] = b"123ZXC!@#)(*$%^&";
const QQ_KEY3: &[u8; 16] = b"!@#)(*$%^&abcDEF";

/// 2-key Triple-DES (EDE2) ECB decrypt, in-place over 8-byte blocks. Trailing
/// bytes short of a full block are left untouched (QQ Music's C# reference
/// operates on whole blocks only).
fn tdes_ede2_decrypt_ecb(data: &mut [u8], key: &[u8; 16]) {
    let cipher = TdesEde2::new(GenericArray::from_slice(key));
    for chunk in data.chunks_mut(8) {
        if chunk.len() == 8 {
            cipher.decrypt_block(GenericArray::from_mut_slice(chunk));
        }
    }
}

/// 2-key Triple-DES (EDE2) ECB encrypt, in-place over 8-byte blocks.
fn tdes_ede2_encrypt_ecb(data: &mut [u8], key: &[u8; 16]) {
    let cipher = TdesEde2::new(GenericArray::from_slice(key));
    for chunk in data.chunks_mut(8) {
        if chunk.len() == 8 {
            cipher.encrypt_block(GenericArray::from_mut_slice(chunk));
        }
    }
}

/// Apply QQ Music's 3-stage DES-EDE2 transform: decrypt → encrypt → decrypt.
fn qq_des3_stages(data: &mut [u8]) {
    tdes_ede2_decrypt_ecb(data, QQ_KEY1);
    tdes_ede2_encrypt_ecb(data, QQ_KEY2);
    tdes_ede2_decrypt_ecb(data, QQ_KEY3);
}

/// Inverse of [`qq_des3_stages`]: encrypt → decrypt → encrypt. Used only by
/// tests to round-trip known payloads.
#[cfg(test)]
fn qq_des3_stages_inverse(data: &mut [u8]) {
    tdes_ede2_encrypt_ecb(data, QQ_KEY3);
    tdes_ede2_decrypt_ecb(data, QQ_KEY2);
    tdes_ede2_encrypt_ecb(data, QQ_KEY1);
}

/// Decrypt a QQ Music verbatim-lyrics hex payload into raw bytes.
///
/// Pipeline: hex-decode → 3-stage DES-EDE2 → zlib inflate. The result is
/// typically a UTF-8 XML or QRC text.
pub fn qq_decrypt_verbatim(hex_data: &str) -> anyhow::Result<Vec<u8>> {
    let mut data = hex::decode(hex_data.trim())?;
    if data.is_empty() {
        anyhow::bail!("QQ lyrics payload is empty");
    }
    if data.len() % 8 != 0 {
        tracing::debug!(
            "QQ lyrics payload length {} is not a multiple of 8; trailing bytes pass through",
            data.len()
        );
    }
    qq_des3_stages(&mut data);
    // zlib (with 2-byte header) is the common case; fall back to raw deflate
    // if the zlib decoder rejects the stream.
    match decode_zlib(&data) {
        Ok(out) => Ok(out),
        Err(_) => decode_deflate(&data),
    }
}

fn decode_zlib(data: &[u8]) -> anyhow::Result<Vec<u8>> {
    let mut decoder = flate2::read::ZlibDecoder::new(data);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out)?;
    Ok(out)
}

fn decode_deflate(data: &[u8]) -> anyhow::Result<Vec<u8>> {
    let mut decoder = flate2::read::DeflateDecoder::new(data);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_cbc_is_deterministic_for_fixed_inputs() {
        let a = aes_cbc_encrypt("hello", NONCE, IV);
        let b = aes_cbc_encrypt("hello", NONCE, IV);
        assert_eq!(a, b);
        // Different input → different output
        assert_ne!(a, aes_cbc_encrypt("world", NONCE, IV));
    }

    #[test]
    fn aes_cbc_uses_pkcs7_and_base64() {
        // Output must be valid base64 decoding to a multiple of 16 bytes.
        let out = aes_cbc_encrypt("{\"id\":\"1\"}", NONCE, IV);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&out)
            .expect("base64");
        assert_eq!(bytes.len() % 16, 0, "ciphertext not block-aligned");
    }

    #[test]
    fn rsa_encrypt_returns_256_hex() {
        let enc = rsa_encrypt("abcdefghijklmnab");
        assert_eq!(enc.len(), 256, "encSecKey must be 256 hex chars");
        assert!(enc.chars().all(|c| c.is_ascii_hexdigit()), "non-hex char");
    }

    #[test]
    fn rsa_encrypt_is_deterministic() {
        // Textbook RSA is deterministic: same input → same output.
        let a = rsa_encrypt("abcdefghijklmnop");
        let b = rsa_encrypt("abcdefghijklmnop");
        assert_eq!(a, b);
    }

    #[test]
    fn random_key_has_expected_length_and_charset() {
        let k = generate_random_key(16);
        assert_eq!(k.len(), 16);
        assert!(k.chars().all(|c| KEY_CHARS.contains(&(c as u8))));
    }

    #[test]
    fn weapi_encrypt_emits_two_fields() {
        let crypto = WeapiCrypto::new();
        let (params, enc_sec_key) = crypto.encrypt(r#"{"id":"123"}"#);
        assert!(!params.is_empty());
        assert_eq!(enc_sec_key.len(), 256);
        // params is base64 of AES output → valid base64
        base64::engine::general_purpose::STANDARD
            .decode(&params)
            .expect("params must be base64");
    }

    #[test]
    fn weapi_encrypt_is_deterministic_for_same_key() {
        let crypto = WeapiCrypto::new();
        let (p1, k1) = crypto.encrypt("payload");
        let (p2, k2) = crypto.encrypt("payload");
        assert_eq!(p1, p2, "same crypto + payload → same params");
        assert_eq!(k1, k2, "encSecKey stable for one instance");
    }

    // – QQ Music DES-EDE2 –

    #[test]
    fn tdes_ede2_block_roundtrip() {
        // Single 8-byte block: encrypt then decrypt yields the original.
        let original = [0x01u8, 0x23, 0x45, 0x67, 0x89, 0xAB, 0xCD, 0xEF];
        let mut block = original;
        tdes_ede2_encrypt_ecb(&mut block, QQ_KEY1);
        assert_ne!(block, original, "encrypt changed nothing");
        tdes_ede2_decrypt_ecb(&mut block, QQ_KEY1);
        assert_eq!(block, original, "decrypt did not round-trip");
    }

    #[test]
    fn qq_des3_inverse_roundtrip() {
        // 3-stage transform + its inverse must reproduce the input.
        let original = [1u8, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
        let mut data = original;
        qq_des3_stages(&mut data);
        assert_ne!(data, original, "3-stage did nothing");
        qq_des3_stages_inverse(&mut data);
        assert_eq!(data, original, "inverse failed to restore input");
    }

    #[test]
    fn qq_decrypt_verbatim_roundtrip_with_zlib() {
        // Build a synthetic payload: zlib-compress known text, then apply the
        // inverse 3-stage transform, hex-encode → feed through qq_decrypt_verbatim.
        let known = b"<?xml version=\"1.0\"?><LyricContent>hello</LyricContent>";
        let compressed = {
            let mut e = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
            use std::io::Write;
            e.write_all(known).unwrap();
            e.finish().unwrap()
        };
        let mut payload = compressed.clone();
        qq_des3_stages_inverse(&mut payload);
        let hex_data = hex::encode(&payload);

        let decoded = qq_decrypt_verbatim(&hex_data).expect("decrypt succeeds");
        assert_eq!(decoded, known);
    }

    #[test]
    fn qq_decrypt_rejects_empty_payload() {
        // Empty hex string → empty payload → error.
        assert!(qq_decrypt_verbatim("").is_err());
    }
}
