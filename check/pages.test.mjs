// Checks the pages as they are served: node --test check/pages.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// The address GitHub Pages serves the site at. Change it here if the site moves.
const SITE = 'https://monsieur-nico.github.io/bills-at-dawn-site/';
const PAGES = ['index.html', 'help.html', 'privacy.html', 'terms.html'];
const PREVIEW_TAGS = [
  'og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image',
  'og:image:width', 'og:image:height', 'og:image:alt', 'twitter:card',
];

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const htmlFiles = readdirSync(fileURLToPath(root)).filter((file) => file.endsWith('.html'));

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name) => {
  if (name[0] !== '#') return ENTITIES[name] ?? entity;
  return String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
});

// Splits a page into tags and the text between them. Comments are dropped.
function parse(html) {
  const tokens = [];
  const pattern = /<!--[\s\S]*?-->|<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<)/gi;
  for (const [, slash, tag, rest, text] of html.matchAll(pattern)) {
    if (text !== undefined) tokens.push({ text: decode(text) });
    else if (tag !== undefined) {
      const attributes = {};
      for (const [, key, double, single, bare] of rest.matchAll(
        /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
      )) {
        attributes[key.toLowerCase()] = decode(double ?? single ?? bare ?? '');
      }
      tokens.push({ tag: tag.toLowerCase(), closing: slash === '/', attributes });
    }
  }
  return tokens;
}

const openTags = (tokens) => tokens.filter((token) => token.tag && !token.closing);

function headOf(tokens) {
  const start = tokens.findIndex((token) => token.tag === 'head' && !token.closing);
  const end = tokens.findIndex((token) => token.tag === 'head' && token.closing);
  assert.ok(start >= 0 && end > start, 'the page has a <head>');
  return tokens.slice(start + 1, end);
}

// The one value a tag has. It must be written once in the page, inside <head>.
function only(tokens, matches, what) {
  const inPage = openTags(tokens).filter(matches);
  assert.equal(inPage.length, 1, `${what} appears once (found ${inPage.length})`);
  assert.ok(headOf(tokens).includes(inPage[0]), `${what} is in <head>`);
  return inPage[0];
}

function metaContent(tokens, name) {
  const tag = only(
    tokens,
    (token) => token.tag === 'meta' && (token.attributes.property === name || token.attributes.name === name),
    name,
  );
  assert.ok(tag.attributes.content, `${name} has content`);
  return tag.attributes.content;
}

const canonicalOf = (tokens) => only(
  tokens,
  (token) => token.tag === 'link' && token.attributes.rel === 'canonical',
  'the canonical link',
).attributes.href;

function titleOf(tokens) {
  const tag = only(tokens, (token) => token.tag === 'title', '<title>');
  return tokens[tokens.indexOf(tag) + 1].text;
}

function pngSize(file) {
  const bytes = readFileSync(new URL(file, root));
  assert.equal(bytes.toString('latin1', 0, 8), '\x89PNG\r\n\x1a\n', `${file} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// Addresses a browser fetches by itself, as opposed to links a visitor follows.
function loadedBy({ tag, attributes }) {
  const loaded = ['src', 'poster', 'background'].map((key) => attributes[key]);
  if (attributes.srcset) loaded.push(...attributes.srcset.split(',').map((part) => part.trim().split(/\s+/)[0]));
  if (tag === 'link' && attributes.rel !== 'canonical') loaded.push(attributes.href);
  if (tag === 'object') loaded.push(attributes.data);
  if (tag === 'image' || tag === 'use') loaded.push(attributes.href, attributes['xlink:href']);
  return loaded.filter(Boolean);
}

const loadedByStyle = (css) => [...css.matchAll(/url\(\s*["']?([^"')]+)|@import\s+["']([^"']+)/gi)]
  .map(([, url, imported]) => url ?? imported);

const anotherHost = (address) => /^\s*(?:[a-z][a-z\d+.-]*:)?\/\//i.test(address);

it('finds the four pages', () => {
  for (const page of PAGES) assert.ok(htmlFiles.includes(page), `${page} exists`);
});

for (const page of htmlFiles) {
  describe(page, () => {
    const tokens = parse(read(page));

    it('has every link preview tag once, in <head>', () => {
      for (const name of PREVIEW_TAGS) metaContent(tokens, name);
      canonicalOf(tokens);
    });

    it('gives the same address as og:url and as the canonical link', () => {
      assert.equal(metaContent(tokens, 'og:url'), canonicalOf(tokens));
    });

    it("previews the page's own title and description", () => {
      assert.equal(metaContent(tokens, 'og:title'), titleOf(tokens));
      assert.equal(metaContent(tokens, 'og:description'), metaContent(tokens, 'description'));
    });

    it('has a preview picture of the size it states', () => {
      const address = metaContent(tokens, 'og:image');
      assert.ok(address.startsWith(SITE), `og:image starts with ${SITE}`);
      const file = address.slice(SITE.length);
      assert.ok(existsSync(new URL(file, root)), `${file} exists`);
      assert.deepEqual(
        { width: Number(metaContent(tokens, 'og:image:width')), height: Number(metaContent(tokens, 'og:image:height')) },
        pngSize(file),
      );
    });

    it('has no script, frame or form', () => {
      for (const { tag, attributes } of openTags(tokens)) {
        assert.ok(!['script', 'iframe', 'form'].includes(tag), `no <${tag}>`);
        for (const [key, value] of Object.entries(attributes)) {
          assert.ok(!key.startsWith('on'), `no ${key} handler on <${tag}>`);
          assert.ok(!/^\s*javascript:/i.test(value), `no javascript: address on <${tag}>`);
        }
      }
    });

    it('loads nothing from another host', () => {
      const inTags = openTags(tokens).flatMap((token) => [
        ...loadedBy(token),
        ...loadedByStyle(token.attributes.style ?? ''),
      ]);
      const inStyleElements = tokens.flatMap((token, index) =>
        token.tag === 'style' && !token.closing ? loadedByStyle(tokens[index + 1].text ?? '') : []);
      assert.deepEqual([...inTags, ...inStyleElements].filter(anotherHost), []);
    });
  });
}

it('loads nothing from another host in style.css', () => {
  assert.deepEqual(loadedByStyle(read('style.css')).filter(anotherHost), []);
});

// The game cards under "See it in play", each with the link around it and the
// name that link has for a screen reader.
function cardsOf(tokens) {
  const start = tokens.findIndex((token) => token.tag === 'div' && token.attributes.class === 'screens');
  assert.ok(start >= 0, 'index.html has the .screens block');
  const cards = [];
  let depth = 0;
  let link;
  for (const token of tokens.slice(start)) {
    if (token.tag === 'div') depth += token.closing ? -1 : 1;
    if (depth === 0) break;
    if (token.tag === 'a') {
      if (token.closing) link = undefined;
      else link = { attributes: token.attributes, words: [] };
    } else if (token.tag === 'img') {
      cards.push({ src: token.attributes.src, alt: token.attributes.alt, link });
      link?.words.push(token.attributes.alt ?? '');
    } else if (token.text) link?.words.push(token.text);
  }
  for (const card of cards) {
    if (!card.link) continue;
    const name = card.link.attributes['aria-label'] ?? card.link.words.join(' ');
    card.name = name.replace(/\s+/g, ' ').trim();
  }
  return cards;
}

describe("the landing page's game cards", () => {
  const cards = cardsOf(parse(read('index.html')));

  it('are three pictures, each a link to that same picture', () => {
    assert.equal(cards.length, 3);
    for (const { src, link } of cards) {
      assert.equal(link?.attributes.href, src, `${src} is inside a link to itself`);
      assert.ok(existsSync(new URL(src, root)), `${src} exists`);
    }
  });

  it('have links named as opening the picture at full size, keeping its description', () => {
    for (const { src, alt, name = '' } of cards) {
      assert.match(name, /\bopen\b.*\bfull[ -]size\b/i, `the link around ${src} says it opens it at full size`);
      assert.ok(alt && name.includes(alt), `the link around ${src} still reads its description`);
    }
    assert.equal(new Set(cards.map(({ name }) => name)).size, cards.length, 'each link has its own name');
  });

  it('have a visible outline when a link has keyboard focus', () => {
    const rules = [...read('style.css').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const outlines = rules
      .filter(([, selectors]) => selectors.split(',').some((selector) => /^(\.screens )?a:focus-visible$/.test(selector.trim())))
      .flatMap(([, , body]) => [...body.matchAll(/(?:^|;)\s*outline\s*:\s*([^;]+)/g)].map(([, value]) => value.trim()));
    assert.ok(outlines.length > 0, 'style.css gives the links an outline on :focus-visible');
    assert.doesNotMatch(outlines.at(-1), /^(none|0)\b|transparent/);
  });

  it('are blocks, so the outline goes around the whole picture', () => {
    assert.match(read('style.css'), /\.screens a\s*\{[^}]*display:\s*block/);
  });
});
