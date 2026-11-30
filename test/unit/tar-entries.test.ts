import assert from 'node:assert/strict';
import test from 'node:test';
import { tarEntries } from '../helpers/tar-entries.ts';

test('tar listings preserve member names with either LF or CRLF output', () => {
  const entries = ['package/package.json', 'package/dist/index.js', 'package/data/ example.json'];
  for (const ending of ['\n', '\r\n']) {
    assert.deepEqual(tarEntries(entries.join(ending) + ending), entries);
  }
});
