# Versioned language data

`html-named-character-references-v0.1.0.json` is the exact normative named
HTML character-reference mapping of Markanto (CommonMark §2.5), unchanged since 0.1.0. Keys exclude `&` and `;`;
source recognition uses `&NAME;`. The accompanying metadata records its hash
and provenance. Implementations may compile this data into a more efficient
representation, but accepted names and decoded Unicode strings must be
identical.

`unicode-18.0.0-tables.json` is the Unicode 18.0.0 character data the reader
uses (spec §2.4), as sorted, merged ranges of code points: `whitespace` and
`punctuation` are CommonMark's Unicode whitespace (general category Zs, and tab,
line feed, form feed, carriage return) and Unicode punctuation (general category
P or S); `cmarkGfmPunctuation` is the punctuation cmark-gfm's extended autolinks
test in a host (ASCII punctuation, and general category P); `control` is general
category Cc, which no TYPE character of a container header is (spec §3.2), and
`letter` general category L, which the header line of a lined container starts
with (spec §3.3); `cjk` is the CJK characters of spec §4.5 (East Asian Width W, F
or H without the characters of `Emoji_Presentation`, and Script Hangul);
`caseFolding` maps each character to its full case folding (CaseFolding.txt
statuses C and F). The pinned UCD inputs (`UnicodeData.txt`, `CaseFolding.txt`,
`EastAsianWidth.txt`, `Scripts.txt` and `emoji-data.txt`) and their SHA-256
metadata live in `unicode-18.0.0/`; regenerate the table with
`node scripts/gen-unicode-tables.mjs`, and `./check.sh` checks it with
`--check`. Implementations may compile the data into another
representation, but classification and folding must be identical.
