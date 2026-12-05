import { importCommonMark } from '../src/commonmark/index.ts';
import { readSourceArgument } from './read-source.ts';

const result = importCommonMark(readSourceArgument('import'));
for (const diagnostic of result.diagnostics) {
  process.stderr.write(`${diagnostic.location.line}:${diagnostic.location.column}: ${diagnostic.category}: ${diagnostic.message}\n`);
}
process.stdout.write(result.markanto);
