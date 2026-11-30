# Formatter

The inline planner marks the characters owned by Text in each rendered line.
The first paragraph pass asks `lineStart` about that line on its own baseline.
An escape can change only Text-owned punctuation.

The second pass works backwards so the following line has its final spelling.
It asks `lineStart`, `tableHeader` and `resourceLine` about the pair. An image
before a hard break can require an escape on the next line's opening asterisk.
A pipe-led line above a separator keeps its canonical leading escape.

At a tight nested list boundary the block writer supplies the following item's
prefix to the same pass. The guard can protect the header pipes or a Text
character of the separator. Four rounds bound the pass. A surviving claim
after the last edit raises an internal error.
