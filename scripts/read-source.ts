import { readFileSync, writeSync } from 'node:fs';

import { formatDiagnostic } from '../src/cli.ts';
import { decodeSource } from '../src/source/decode.ts';

export function readSourceArgument(command: string): string {
  const file = process.argv[2];
  if (file === undefined) {
    writeSync(2, `usage: bun run ${command} <file>\n`);
    process.exit(1);
  }
  const source = decodeSource(readFileSync(file));
  if (typeof source === 'string') return source;
  writeSync(2, `${file}: ${formatDiagnostic(source)}\n`);
  process.exit(1);
}
