// Reference for §10.10 on the ASCII delimiter, label, tag and code families used by the tests.
// Record pairs within each inline owner, treating LF as whitespace for flanking. Then build the
// tree from the pairs: an unmatched delimiter stays text at its original position.
const kinds = { '*': 'em', '**': 'strong', '~~': 'deletion', '==': 'mark', '++': 'insert', '--': 'obsolete',
  '[': 'link', '![': 'inlineImage', '<i>': 'em', '<b>': 'strong', '<m lang=en>': 'metadataSpan' };
const scopes = new Map([['[', '](u)'], ['![', '](u)'], ['<i>', '</i>'], ['<b>', '</b>'], ['<m lang=en>', '</m>']]);

export function multilineReading(source) {
  const tokens = source.match(/`[^`]*`|<m lang=en>|<\/?[ib]>|<\/m>|!?\[|\]\(u\)|\*\*|~~|==|\+\+|--|\n|./gu);
  const owners = [{ open: -1, delimiters: [] }];
  const pairs = new Map();
  for (const [i, token] of tokens.entries()) {
    const owner = owners.at(-1);
    if (scopes.has(token)) {
      owners.push({ open: i, delimiters: [] });
    } else if (token === scopes.get(tokens[owner.open])) {
      pairs.set(owner.open, i);
      owners.pop();
    } else if (Object.hasOwn(kinds, token)) {
      // The generated alphabet has ASCII words, punctuation, spaces and line ends (§10.3).
      const before = i === owner.open + 1 ? ' ' : tokens[i - 1].at(-1);
      const next = tokens[i + 1];
      const after = next === scopes.get(tokens[owner.open]) ? ' ' : next?.[0] ?? ' ';
      const open = owner.delimiters;
      const matching = open.findLastIndex(p => tokens[p] === token);
      if (matching >= 0 && !/\s/u.test(before) && !/\w/u.test(after)) {
        if (matching !== open.length - 1) return null; // crossing
        pairs.set(open.pop(), i);
      } else if (!/\w/u.test(before) && !/\s/u.test(after)) {
        if (kinds[tokens[open.at(-1) ?? owner.open]] === kinds[token]) return null;
        open.push(i);
      }
    }
  }

  function children(start, end, parent) {
    const nodes = [];
    for (let i = start; i < end; i++) {
      const token = tokens[i];
      if (pairs.has(i)) {
        const close = pairs.get(i);
        const type = kinds[token];
        if (type === parent) return null; // an unmatched opener exposed direct nesting
        const body = children(i + 1, close, type);
        if (!body) return null;
        if (type === 'link') nodes.push({ type, href: 'u', children: body });
        else if (type === 'inlineImage') nodes.push({ type, src: 'u', alt: body });
        else if (type === 'metadataSpan') nodes.push({ type, attrs: { lang: 'en' }, children: body });
        else nodes.push({ type, children: body });
        i = close;
      } else if (token.startsWith('`')) {
        nodes.push({ type: 'inlineCode', value: token.slice(1, -1).replaceAll('\n', ' ') });
      } else if (token === '\n') {
        nodes.push({ type: 'softBreak' });
      } else if (nodes.at(-1)?.type === 'text') {
        nodes.at(-1).value += token;
      } else {
        nodes.push({ type: 'text', value: token });
      }
    }
    return nodes;
  }
  return children(0, tokens.length);
}
