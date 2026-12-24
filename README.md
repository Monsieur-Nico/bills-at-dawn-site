<p align="center">
  <img src="images/readme-banner.png" width="900" alt="Bills at Dawn, in pixel letters over a street at dawn: the hostel, an apartment block, a shop, the town hall, a workshop and two office towers, with a gold coin rising behind them like the sun.">
</p>

<p align="center">
  <img src="images/icon.png" width="88" height="88" alt="The Bills at Dawn logo: a gold coin rising behind the hostel and an apartment block.">
</p>

<h1 align="center">Bills at Dawn: the website</h1>

<p align="center">
  The public pages of <strong>Bills at Dawn</strong>, the town-building life game played through a Discord bot.<br>
  <a href="https://monsieur-nico.github.io/bills-at-dawn-site/"><strong>Visit the site</strong></a>
  &nbsp;·&nbsp;
  <a href="https://monsieur-nico.github.io/bills-at-dawn-site/whats-new.html">What's new</a>
  &nbsp;·&nbsp;
  <a href="https://monsieur-nico.github.io/bills-at-dawn-site/help.html">Help</a>
  &nbsp;·&nbsp;
  <a href="https://monsieur-nico.github.io/bills-at-dawn-site/terms.html">Terms</a>
  &nbsp;·&nbsp;
  <a href="https://monsieur-nico.github.io/bills-at-dawn-site/privacy.html">Privacy</a>
  &nbsp;·&nbsp;
  <a href="https://discord.gg/q2V7V5RxxD">Discord server</a>
</p>

## Pages

| Page | What it is |
| --- | --- |
| [`index.html`](index.html) | The landing page: what the game is, how it plays, and the link to join the game's own server |
| [`whats-new.html`](whats-new.html) | What changed for players, newest first. The game's deploys write it: [never edit it by hand](#the-whats-new-page) |
| [`help.html`](help.html) | Getting started, every command, admin tools, reports, your data, common questions and where to get help |
| [`terms.html`](terms.html) | The Terms of Service, which the Discord app's profile links |
| [`privacy.html`](privacy.html) | The Privacy Policy: what the bot stores, for how long, and how to export or delete it |
| [`style.css`](style.css) | The one stylesheet every page shares |
| [`images/`](images) | The icon, the cover, the link preview picture, this README's banner and, in `screens/`, the game cards the landing page shows |

## How it's built

Plain HTML and one stylesheet, with no build step, no cookies and nothing loaded from other sites. GitHub Pages serves `main` as it is at <https://monsieur-nico.github.io/bills-at-dawn-site/> (`.nojekyll` turns off Jekyll), so merging a change publishes it.

To look at a change before merging, open `index.html` in a browser, or serve the folder so the links between pages behave as they do on GitHub Pages:

```sh
python -m http.server 8000
```

then open <http://localhost:8000/>.

## Checking the pages

With [Node.js](https://nodejs.org/) installed, from the repository's folder (there is nothing else to install):

```sh
node --test check/pages.test.mjs
```

It checks that every page's link preview tags are all there and agree with the page, that the preview picture exists at the size stated, and that no page has a script, frame or form or loads a file from another host. It checks that the site header has the same links on every page, and that every link between pages leads to a file the site has. It also checks that each game card on the landing page is a link to its own picture, with a name for screen readers and a focus outline. The same check runs on every pull request. Some of its tests run it on made-up broken pages, to show that it catches them.

### In Firefox and WebKit

A second check opens the five pages in Firefox and WebKit with [Playwright](https://playwright.dev/), and reaches and opens each game card by keyboard and by tap. It is run by hand, not on pull requests, and the site does not ship Playwright: install it for the run (into `node_modules/`, which git ignores).

```sh
npm install --prefix . --no-save --no-package-lock playwright@1.66.1
npx --prefix . playwright install firefox webkit
node check/browsers.mjs
```

On Windows, the WebKit part fails: that build does not move keyboard focus to plain links. Run it on Linux there instead, for example with Docker and Playwright's own image:

```sh
docker run --rm --ipc=host -v "${PWD}:/site" -w /site mcr.microsoft.com/playwright:v1.66.1-noble sh -c "npm install --prefix . --no-save --no-package-lock playwright@1.66.1 && node check/browsers.mjs"
```

## Reopening the bot

The bot can't be added to new servers until the open playtest starts, so the pages send server owners to the game's own server to sign up. When the playtest opens and the bot can be added again:

1. In `index.html`, replace the `<p class="cta">` line with the one it had before:

   ```html
   <p class="cta"><a class="button" href="https://discord.com/oauth2/authorize?client_id=1583968682533453938&amp;integration_type=0&amp;scope=bot+applications.commands&amp;permissions=35840">Add to server</a> <a class="button quiet" href="https://discord.gg/q2V7V5RxxD">Join our server</a> <span>Free to play. Adding it needs the Manage Server permission. Our own server has a town to try, help and news.</span></p>
   ```

   The button's address, without the HTML escapes, is `https://discord.com/oauth2/authorize?client_id=1583968682533453938&integration_type=0&scope=bot+applications.commands&permissions=35840`.
2. In `help.html`, under "Start playing", replace the "Add the bot" step with the one it had before:

   ```html
   <li><strong>Add the bot.</strong> Someone with the Manage Server permission adds it from the <a href="./">home page</a>. It introduces itself and asks an admin to pick a channel for town news.</li>
   ```

   Then remove the sentence "Until the open playtest starts, a removed bot can't be added back, so keep it in your server for now." from "Removing the bot". The answer about the bot not posting town news stays as it is: its advice to give the permission in the channel's settings, or to ask in our server, is true either way.
3. In `check/pages.test.mjs`, remove the tests under "while the bot is closed to new servers", which fail once the button is back.
4. In this file, put the link to add the bot back in the `index.html` row under "Pages", and remove this section.

## The What's new page

`whats-new.html` is written by the game, not here. Each deploy of the game builds the page from its list of updates (`whatsNewHtml` in `apps/mayor/src/changelog.ts` in the game's repository) and, when it changed, commits it to `main` here as "Update what's new" (`publish_site` in `scripts/live-server/deploy.sh` there).

- Never edit `whats-new.html` by hand: the next deploy replaces the whole file. To change its words or its layout, change the game's repository.
- The game writes the whole page, its `<head>` and site header included. When the site header's links, the site's address or the preview picture change here, make the same change in `whatsNewHtml`, or the page check fails on the next pull request.
- Those commits go straight to `main`, so the page check does not run on them. It runs on the page with the next pull request.

## Editing the pages

- When the Terms of Service or the Privacy Policy change, update the "Last updated" date at the top of the page.
- The pictures in `images/` are drawn in code by the game's own repository (`apps/bot/src/ui/brand-art.ts`, written by `pnpm bot:draw-brand`): `icon.png` and `cover.png` are the Discord app's icon and cover, `readme-banner.png` is the README banner, and `social-preview.png` is the picture a shared link to the site shows. Never edit them here: copy them again from `apps/bot/assets/brand/` when they change.
- Every page's `<head>` has link preview tags (`og:` and `twitter:card`) and a canonical link, so a link pasted into Discord, Reddit or a chat shows the picture, the title and the description. Their `og:title` and `og:description` repeat the page's `<title>` and description: change both together. Their addresses are full URLs on the GitHub Pages address, because a preview can't follow a relative one: if the site moves, change them on the four pages written here and in the game's repository for `whats-new.html`. If `social-preview.png` changes size, update `og:image:width` and `og:image:height` too.
- Discord and other apps keep a link's old preview for a while, so a changed picture or title may take time to show.
- The three cards under "See it in play" on the landing page are the game's own pictures of its cards, from `docs/images/screens/` in the game's repository (drawn there by `pnpm docs:screens`): `town-card-dark.png`, `work-dark.png` and `receipt-dark.png`. The copies in `images/screens/` are lossless WebP at the same size, which holds the same pixels in well under half the bytes; resized copies came out no smaller, because smoothing a picture adds colours. When a card changes in the game, convert its picture again from the folder that holds both repositories, then update the `width`, `height` and `alt` of its `<img>` in `index.html` if the card's size or content changed:

  ```sh
  ffmpeg -y -i bills-at-dawn/docs/images/screens/town-card-dark.png -c:v libwebp -lossless 1 -compression_level 6 bills-at-dawn-site/images/screens/town-card-dark.webp
  ```

- Every picture keeps its alt text, and every page keeps the skip link, the site header and the footer. The site header and the footer link to the same pages everywhere: a page added to one is added to all of them, and to `PAGES` in both files under `check/`.
