// Checks the pages as they are served: node --test check/pages.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// The address GitHub Pages serves the site at. Change it here if the site moves.
const SITE = 'https://monsieur-nico.github.io/bills-at-dawn-site/';
const PAGES = ['index.html', 'whats-new.html', 'help.html', 'privacy.html', 'terms.html'];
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

it('finds the five pages', () => {
  for (const page of PAGES) assert.ok(htmlFiles.includes(page), `${page} exists`);
});

// What every page must pass, by name. Each takes the page's tags and text.
const PAGE_CHECKS = {
  'has every link preview tag once, in <head>': (tokens) => {
    for (const name of PREVIEW_TAGS) metaContent(tokens, name);
    canonicalOf(tokens);
  },

  'gives the same address as og:url and as the canonical link': (tokens) => {
    assert.equal(metaContent(tokens, 'og:url'), canonicalOf(tokens));
  },

  "previews the page's own title and description": (tokens) => {
    assert.equal(metaContent(tokens, 'og:title'), titleOf(tokens));
    assert.equal(metaContent(tokens, 'og:description'), metaContent(tokens, 'description'));
  },

  'has a preview picture of the size it states': (tokens) => {
    const address = metaContent(tokens, 'og:image');
    assert.ok(address.startsWith(SITE), `og:image starts with ${SITE}`);
    const file = address.slice(SITE.length);
    assert.ok(existsSync(new URL(file, root)), `${file} exists`);
    assert.deepEqual(
      { width: Number(metaContent(tokens, 'og:image:width')), height: Number(metaContent(tokens, 'og:image:height')) },
      pngSize(file),
    );
  },

  'has no script, frame or form': (tokens) => {
    for (const { tag, attributes } of openTags(tokens)) {
      assert.ok(!['script', 'iframe', 'form'].includes(tag), `no <${tag}>`);
      for (const [key, value] of Object.entries(attributes)) {
        assert.ok(!key.startsWith('on'), `no ${key} handler on <${tag}>`);
        assert.ok(!/^\s*javascript:/i.test(value), `no javascript: address on <${tag}>`);
      }
    }
  },

  'loads nothing from another host': (tokens) => {
    const inTags = openTags(tokens).flatMap((token) => [
      ...loadedBy(token),
      ...loadedByStyle(token.attributes.style ?? ''),
    ]);
    const inStyleElements = tokens.flatMap((token, index) =>
      token.tag === 'style' && !token.closing ? loadedByStyle(tokens[index + 1].text ?? '') : []);
    assert.deepEqual([...inTags, ...inStyleElements].filter(anotherHost), []);
  },
};

for (const page of htmlFiles) {
  describe(page, () => {
    const tokens = parse(read(page));
    for (const [name, check] of Object.entries(PAGE_CHECKS)) it(name, () => check(tokens));
  });
}

// The links in the site header, in order: where each goes, what it says and whether it marks the page being read.
function navOf(tokens) {
  const start = tokens.findIndex((token) => token.tag === 'nav' && !token.closing);
  const end = tokens.findIndex((token) => token.tag === 'nav' && token.closing);
  assert.ok(start >= 0 && end > start, 'the page has a <nav>');
  const links = [];
  for (const token of tokens.slice(start + 1, end)) {
    if (token.tag === 'a' && !token.closing) links.push({ href: token.attributes.href, words: '', current: token.attributes['aria-current'] });
    else if (token.text) links.at(-1).words += token.text;
  }
  return links;
}

describe('the site header', () => {
  const NAV = [
    { href: 'whats-new.html', words: 'What’s new' },
    { href: 'help.html', words: 'Help' },
    { href: 'terms.html', words: 'Terms' },
    { href: 'privacy.html', words: 'Privacy' },
  ];

  it('wraps onto a second line on a narrow screen, with no name or link broken in two', () => {
    const css = read('style.css');
    assert.match(css, /header\.site\s*\{[^}]*flex-wrap:\s*wrap/);
    assert.match(css, /header\.site a\.home\s*\{[^}]*white-space:\s*nowrap/);
    assert.match(css, /header\.site nav a\s*\{[^}]*white-space:\s*nowrap/);
  });

  it('links to every page but the landing page', () => {
    assert.deepEqual(NAV.map(({ href }) => href).sort(), PAGES.filter((page) => page !== 'index.html').sort());
  });

  for (const page of htmlFiles) {
    it(`has the same links on ${page}, marking the page itself`, () => {
      const links = navOf(parse(read(page)));
      assert.deepEqual(links.map(({ href, words }) => ({ href, words })), NAV);
      for (const { href, current } of links) assert.equal(current, href === page ? 'page' : undefined, `aria-current on ${href}`);
    });
  }
});

describe('the links between pages', () => {
  for (const page of htmlFiles) {
    it(`all lead to a file the site has, from ${page}`, () => {
      const local = openTags(parse(read(page)))
        .filter(({ tag, attributes }) => tag === 'a' && attributes.href !== undefined && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(attributes.href))
        .map(({ attributes }) => attributes.href.split('#')[0]);
      for (const href of local) {
        const file = href === './' ? 'index.html' : href;
        assert.ok(existsSync(new URL(file, root)), `${href} exists`);
      }
    });
  }

  it('reach every page from every footer', () => {
    for (const page of htmlFiles) {
      const tokens = parse(read(page));
      const start = tokens.findIndex((token) => token.tag === 'footer' && !token.closing);
      if (start < 0) continue;
      const hrefs = openTags(tokens.slice(start)).filter(({ tag }) => tag === 'a').map(({ attributes }) => attributes.href);
      for (const other of PAGES) {
        if (other === page) continue;
        assert.ok(hrefs.includes(other === 'index.html' ? './' : other), `${page}'s footer links to ${other}`);
      }
    }
  });
});

it('loads nothing from another host in style.css', () => {
  assert.deepEqual(loadedByStyle(read('style.css')).filter(anotherHost), []);
});

// Made-up pages, each broken in one way, to show that the checks catch it.
const PREVIEW = `${SITE}images/social-preview.png`;
const GOOD_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <title>A page</title>
  <meta name="description" content="What the page says.">
  <link rel="canonical" href="${SITE}a.html">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Bills at Dawn">
  <meta property="og:title" content="A page">
  <meta property="og:description" content="What the page says.">
  <meta property="og:url" content="${SITE}a.html">
  <meta property="og:image" content="${PREVIEW}">
  <meta property="og:image:width" content="1280">
  <meta property="og:image:height" content="640">
  <meta property="og:image:alt" content="A picture.">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <p>Words.</p>
</body>
</html>`;

// The names of the checks a page fails.
const failedBy = (html) => Object.entries(PAGE_CHECKS).filter(([, check]) => {
  try {
    check(parse(html));
    return false;
  } catch (error) {
    if (error instanceof assert.AssertionError) return true;
    throw error;
  }
}).map(([name]) => name);

// The page with one piece of it replaced, or removed.
function broken(from, to = '') {
  assert.ok(GOOD_PAGE.includes(from), `the fixture page has ${from}`);
  return GOOD_PAGE.replace(from, () => to);
}

const lineWith = (text) => GOOD_PAGE.split('\n').find((line) => line.includes(text));

describe('the page checks', () => {
  it('pass a page with nothing wrong', () => {
    assert.deepEqual(failedBy(GOOD_PAGE), []);
  });

  for (const name of [...PREVIEW_TAGS, 'canonical']) {
    const attribute = name === 'canonical' ? 'rel="canonical"' : `"${name}"`;
    it(`fail a page without ${name}, with it twice or with it outside <head>`, () => {
      const line = lineWith(attribute);
      for (const page of [broken(line), broken(line, `${line}\n${line}`), broken(line).replace('<body>', `<body>\n${line}`)]) {
        assert.ok(failedBy(page).includes('has every link preview tag once, in <head>'));
      }
    });
  }

  const cases = [
    ['an og:url unlike the canonical link', `content="${SITE}a.html"`, `content="${SITE}b.html"`, 'gives the same address as og:url and as the canonical link'],
    ["an og:title unlike the page's", 'content="A page"', 'content="Another"', "previews the page's own title and description"],
    ["an og:description unlike the page's", 'property="og:description" content="What the page says."', 'property="og:description" content="Else."', "previews the page's own title and description"],
    ['a preview picture that is missing', PREVIEW, `${SITE}images/none.png`, 'has a preview picture of the size it states'],
    ['a wrong picture size', 'content="640"', 'content="600"', 'has a preview picture of the size it states'],
    ['a script', '<p>Words.</p>', '<script src="a.js"></script>', 'has no script, frame or form'],
    ['a frame', '<p>Words.</p>', '<iframe src="a.html"></iframe>', 'has no script, frame or form'],
    ['a form', '<p>Words.</p>', '<form></form>', 'has no script, frame or form'],
    ['a picture from another host', '<p>Words.</p>', '<img src="https://example.com/a.png" alt="">', 'loads nothing from another host'],
    ['a stylesheet from another host', 'href="style.css"', 'href="//example.com/a.css"', 'loads nothing from another host'],
  ];
  for (const [what, from, to, check] of cases) {
    it(`fail a page with ${what}`, () => {
      assert.deepEqual(failedBy(broken(from, to)), [check]);
    });
  }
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

// The link the game itself gives for adding the bot to a server.
describe('adding the bot to a server', () => {
  const ADD_LINK = 'https://discord.com/oauth2/authorize?client_id=1583968682533453938&integration_type=0&scope=bot+applications.commands&permissions=35840';
  const linksOf = (page) => openTags(parse(read(page)))
    .filter(({ tag }) => tag === 'a')
    .map(({ attributes }) => attributes);

  it('every link to adding the bot is that one', () => {
    for (const page of htmlFiles) {
      const adding = linksOf(page).filter(({ href = '' }) => /oauth2\/authorize/i.test(href));
      for (const { href } of adding) assert.equal(href, ADD_LINK, `${page} adds the bot with the game's link`);
    }
  });

  it("the landing page's main button adds the bot, and a quiet one joins the game's server", () => {
    const buttons = linksOf('index.html').filter((link) => (link.class ?? '').split(/\s+/).includes('button'));
    assert.deepEqual(buttons, [
      { class: 'button', href: ADD_LINK },
      { class: 'button quiet', href: 'https://discord.gg/q2V7V5RxxD' },
    ]);
  });

  it('the help page links to adding the bot from the step about it', () => {
    const step = read('help.html').split('\n').find((line) => line.includes('<strong>Add the bot.</strong>'));
    assert.ok(step?.includes(`href="${ADD_LINK.replaceAll('&', '&amp;')}"`), 'the step links to adding the bot');
  });
});

describe('the private way to reach us', () => {
  for (const page of ['privacy.html', 'terms.html']) {
    it(`is in ${page}'s Contact section: the game's server and /feedback`, () => {
      const [, section = ''] = read(page).split('<h2 id="contact">');
      const [contact] = section.split(/<h2|<\/main>/);
      const tokens = parse(contact);
      const hrefs = openTags(tokens).filter(({ tag }) => tag === 'a').map(({ attributes }) => attributes.href);
      assert.ok(hrefs.includes('https://discord.gg/q2V7V5RxxD'), 'links to the server');
      assert.match(contact, /<code>\/feedback<\/code>/);
      assert.match(contact, /private thread that only you and the staff can see/);
    });
  }
});

// What's new is left out: the game writes it, and its older entries keep the words they were published with.
describe('what the pages say about your data', () => {
  const written = PAGES.filter((page) => page !== 'whats-new.html');

  it('never says that an export or a deletion covers everything, since both leave some records out', () => {
    for (const page of written) {
      assert.doesNotMatch(read(page), /everything (?:that )?(?:the bot|the game|Bills at Dawn|we) (?:stores?|keeps?)/i, page);
    }
  });

  it("never says that a town's deletion leaves nothing that names the server", () => {
    assert.doesNotMatch(read('privacy.html'), /everything that names the server/i);
  });

  it('says when a note nobody came back for is deleted', () => {
    const notes = read('privacy.html').split('\n').find((line) => line.includes('Short notes for your next visit'));
    assert.ok(notes?.includes("or after 90 days if you haven't come back to read it."), 'the row about notes has its limit');
  });
});
