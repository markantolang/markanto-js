import { Buffer } from 'node:buffer';

import { diagnostic, type Diagnostic } from '../diagnostics.ts';
import { LineMap } from './position.ts';

export function decodeSource(bytes: Buffer): string | Diagnostic {
  try {
    // Leave a leading BOM for the parser's normal and strict transport rules.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    // The fatal decoder gives no offset. Locate the first replacement produced
    // by decoding, skipping any U+FFFD actually encoded in the file.
    const replacement = Buffer.from('\ufffd');
    let offset = 0;
    for (const char of bytes.toString('utf8')) {
      if (char === '\ufffd' && !bytes.subarray(offset, offset + replacement.length).equals(replacement)) {
        const prefix = bytes.toString('utf8', 0, offset).replace(/^\uFEFF/u, '');
        return diagnostic('syntax', 'error', {
          message: `invalid UTF-8 at byte offset ${offset}`,
          range: new LineMap(prefix).spanAt(prefix.length, prefix.length),
        });
      }
      offset += Buffer.byteLength(char);
    }
    throw error;
  }
}
