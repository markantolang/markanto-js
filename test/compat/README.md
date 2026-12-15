# Compatibility harness for the current reader

This harness reads the vendored CommonMark 0.31.2 examples and the additional
GFM cases in `data/`. It compares block structure with micromark and its GFM
extensions. The expected classifications in `catalogue.ts` describe the
current reader. Step 1 replaces this harness with the oracle comparison.

Run `bun test test/compat` to check the classifications. The generated totals
are in `reports/latest.md`.
