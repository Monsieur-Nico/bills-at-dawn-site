// Opens the pages in Firefox and WebKit: node check/browsers.mjs
// Needs Playwright, which the site does not ship: see the README.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { firefox, webkit } from 'playwright';

const PAGES = ['index.html', 'whats-new.html', 'help.html', 'privacy.html', 'terms.html'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' };
const root = new URL('../', import.meta.url);

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
  try {
    const body = await readFile(new URL(path, root));
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${server.address().port}/`;

// Fails on a script error, a missing file or a request to another host.
function watch(page, problems) {
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('request', (request) => request.url().startsWith(site) || problems.push(`request to ${request.url()}`));
  page.on('response', (response) => response.ok() || problems.push(`${response.status()} ${response.url()}`));
}

async function checkPages(page) {
  for (const file of PAGES) {
    await page.goto(site + file);
    assert.ok(await page.locator('h1').isVisible(), `${file} shows its heading`);
  }
}

// Each card is drawn, and its link is reached with the keyboard and opens the picture.
async function checkCards(page, tabKey) {
  await page.goto(site);
  const links = page.locator('.screens a');
  assert.equal(await links.count(), 3, 'there are three card links');
  for (let index = 0; index < 3; index += 1) {
    const link = links.nth(index);
    const image = link.locator('img');
    await image.scrollIntoViewIfNeeded();
    // The cards load lazily: wait until the picture has arrived.
    await page.waitForFunction((element) => element.complete && element.naturalWidth > 0, await image.elementHandle());
    assert.ok(await image.isVisible(), `card ${index + 1} is visible`);
  }

  await page.goto(site);
  const reached = [];
  for (let presses = 0; presses < 40 && reached.length < 3; presses += 1) {
    await page.keyboard.press(tabKey);
    const card = await page.evaluate(() => {
      const link = document.activeElement?.closest('.screens a');
      if (!link) return null;
      const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(link);
      const { width, height } = link.getBoundingClientRect();
      return { href: link.getAttribute('href'), outline: `${outlineStyle} ${outlineWidth} ${outlineColor}`, width, height };
    });
    if (card) reached.push(card);
  }
  assert.equal(reached.length, 3, `${tabKey} reaches all three card links`);
  for (const { href, outline, width, height } of reached) {
    assert.equal(outline, 'solid 3px rgb(240, 196, 90)', `${href} has the gold outline`);
    assert.ok(width > 100 && height > 100, `the outline goes around ${href}'s picture`);
  }
  for (const name of [/^Open the town card picture at full size\./, /^Open the Work card picture/, /^Open the receipt picture/]) {
    assert.equal(await page.getByRole('link', { name }).count(), 1, `a link is named ${name}`);
  }

  await page.keyboard.press('Enter');
  await page.waitForURL(`${site}${reached[2].href}`);
  return reached.length;
}

async function checkTap(browser, problems) {
  const context = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  const page = await context.newPage();
  watch(page, problems);
  for (let index = 0; index < 3; index += 1) {
    await page.goto(site);
    const link = page.locator('.screens a').nth(index);
    const href = await link.getAttribute('href');
    await link.tap({ position: { x: 100, y: 60 } });
    await page.waitForURL(site + href);
  }
  await context.close();
}

let failed = false;
// Safari leaves links out of Tab unless the reader turns that on; Option+Tab always reaches them.
for (const [engine, tabKey] of [[firefox, 'Tab'], [webkit, 'Alt+Tab']]) {
  let browser;
  try {
    browser = await engine.launch();
    const problems = [];
    const page = await browser.newPage();
    watch(page, problems);
    await checkPages(page);
    await checkCards(page, tabKey);
    await checkTap(browser, problems);
    assert.deepEqual(problems, []);
    console.log(`pass  ${engine.name()} ${browser.version()}: ${PAGES.length} pages, 3 cards reached with ${tabKey}, opened with Enter and by tap`);
  } catch (error) {
    failed = true;
    console.log(`FAIL  ${engine.name()}: ${error.message}`);
  }
  await browser?.close();
}
server.close();
process.exitCode = failed ? 1 : 0;
