# Conformance runners

Bun and Node use the same loader to assemble §1.5 examples and JSON family
records. The field ownership, schema and procedure for another implementation
are documented in [the corpus format](../../docs/CONFORMANCE.md).

Run the schema, join and snapshot checks under either runtime.

```sh
bun scripts/validate-corpus.mjs
node scripts/validate-corpus.mjs
```
