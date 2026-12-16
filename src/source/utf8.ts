/**
 * The UTF-8 byte length of a string of UTF-16 code units, for `ResourceBudget.maxSourceBytes`, which counts bytes. A
 * surrogate pair is one 4-byte scalar; an unpaired surrogate counts the 3 bytes of the U+FFFD that replaces it (§2.1).
 */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const low = text.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) { bytes += 4; index += 1; } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}
