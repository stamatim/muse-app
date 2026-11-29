use std::io::{self, Read, Seek, SeekFrom};

/// The frame count an AIFF states in its COMM chunk, or `None` for any other file.
///
/// symphonia 0.5 counts the 8-byte SSND header as audio, so when a chunk such as ID3
/// follows the audio it decodes the start of that chunk as samples. Without this limit,
/// tagging an AIFF would change its identity.
pub fn stated_frames(reader: &mut (impl Read + Seek)) -> io::Result<Option<u64>> {
    let mut form = [0u8; 12];
    if !fill(reader, &mut form)? || &form[..4] != b"FORM" || !matches!(&form[8..], b"AIFF" | b"AIFC") {
        return Ok(None);
    }
    let mut head = [0u8; 8];
    while fill(reader, &mut head)? {
        let size = u32::from_be_bytes([head[4], head[5], head[6], head[7]]) as i64;
        if &head[..4] == b"COMM" {
            let mut body = [0u8; 6];
            if size < 6 || !fill(reader, &mut body)? {
                return Ok(None);
            }
            return Ok(Some(u32::from_be_bytes([body[2], body[3], body[4], body[5]]) as u64));
        }
        reader.seek(SeekFrom::Current(size + size % 2))?;
    }
    Ok(None)
}

fn fill(reader: &mut impl Read, buf: &mut [u8]) -> io::Result<bool> {
    match reader.read_exact(buf) {
        Ok(()) => Ok(true),
        Err(err) if err.kind() == io::ErrorKind::UnexpectedEof => Ok(false),
        Err(err) => Err(err),
    }
}
