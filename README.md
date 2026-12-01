# Image Search Engine

A single-page photo search built on the [Unsplash API](https://unsplash.com/documentation). Type a keyword, get a responsive grid of free, high-resolution photography with photographer attribution, and page through the results.

No framework, no build step, no dependencies — three static files served as-is.

---

## Contents

- [Features](#features)
- [Technology stack](#technology-stack)
- [Project structure](#project-structure)
- [Running the application](#running-the-application)
- [Configuration](#configuration)
- [How it works](#how-it-works)
- [Accessibility](#accessibility)
- [Attribution requirements](#attribution-requirements)
- [Security notes](#security-notes)
- [Known limitations](#known-limitations)
- [Browser support](#browser-support)

---

## Features

### Search

- **Keyword photo search** against `GET https://api.unsplash.com/search/photos`.
- **Correct query encoding.** The request is assembled with the `URL` API, so a search such as `cats & dogs` is transmitted whole rather than truncated at the `&`.
- **Suggestion chips** for five starter queries; the chip matching the active search is highlighted via `aria-pressed`.
- **Clear button** that abandons the in-flight request and resets the page to its initial state.
- **Empty-query guard** — a blank search never reaches the network.

### Paging

- **"Show more"** appends the next page and hides itself once `total_pages` is reached.
- **Live result count** — *"Showing 24 of 10,000 photos for 'ocean'."*
- **Retryable paging.** If a page beyond the first fails, the page counter steps back and the button stays available, so one dropped request does not end paging.
- **Exhausted paging is reported honestly** — running off the last page says *"That is every photo for 'ocean'"*, not *"no photos found"*.

### Request handling

- **Superseded requests are cancelled** with `AbortController`, so a slow response can never render over a newer search.
- **Classified errors** — a rejected key (`401`), an exhausted hourly limit (`403`), any other HTTP status, and an offline device each produce their own message.
- **Defensive parsing** — `data.results` is validated with `Array.isArray` before iteration, and entries without a usable image URL are skipped rather than thrown on.

### Interface

- **Light and dark themes.** Follows the operating system by default; the toggle in the top bar overrides it and the choice persists in `localStorage`.
- **Skeleton placeholders** shimmer in the grid while a page loads, in place of a bare "loading" line.
- **Dominant-colour backdrop.** Each tile is painted with the photo's own `color` value from the API, so it is never a grey hole while the image decodes.
- **Responsive grid** driven by `auto-fill`, so the column count follows the viewport rather than being pinned.
- **Illustrated empty state** with a suggestion to broaden the search term.
- `srcset`/`sizes`, `loading="lazy"` and `decoding="async"` on every thumbnail.

---

## Technology stack

| Layer | Technology |
|---|---|
| Markup | HTML5 — semantic landmarks, `figure`/`figcaption` cards, inline SVG icons |
| Styling | CSS3 — custom-property tokens, CSS Grid `auto-fill`, `aspect-ratio`, `object-fit`, `clamp()` fluid type, keyframe animation |
| Logic | Vanilla JavaScript (ES2020+), no framework or bundler |
| External API | [Unsplash API](https://unsplash.com/documentation) — `/search/photos` |
| Browser APIs | `fetch`, `AbortController`, `URL`/`URLSearchParams`, `DocumentFragment`, `localStorage`, `matchMedia`, `Intl.NumberFormat`, `navigator.onLine` |
| Tooling | None required. `.editorconfig` fixes whitespace conventions |

---

## Project structure

```
Image-Search-Engine/
├── index.html                  Markup: top bar, hero, search form, chips,
│                               status line, result grid, Show more button
├── assets/
│   ├── css/
│   │   └── style.css           Design tokens, both themes, layout,
│   │                           components, skeletons, motion preferences
│   └── js/
│       └── script.js           Request building, rendering, paging,
│                               cancellation, error handling, theming
├── .editorconfig               Shared whitespace conventions
├── .gitignore                  OS, editor, dependency and secret exclusions
└── README.md                   This document
```

`style.css` is organised into six commented sections — tokens, reset, layout, components, states, preferences — in that order.

---

## Running the application

The project is static, so any of these work:

```bash
# Open directly
start index.html           # Windows
open index.html            # macOS
xdg-open index.html        # Linux

# Or serve it (preferred — matches how it is deployed)
npx serve .
python -m http.server 8000
```

Opening the file directly does work, because the Unsplash API returns a permissive `Access-Control-Allow-Origin` header and accepts requests from a `null` origin. Serving over HTTP is still preferable, since it is what any real deployment looks like.

**Requirements:** an internet connection and a valid Unsplash access key (one is bundled — see [Configuration](#configuration)).

### If the page shows a different app

A service worker controls an entire **origin** — scheme, host *and* port — not just the folder it was served from. If any other project has ever registered one on the port you are using (VS Code Live Server defaults every project to `5500`), that worker can keep answering requests from its own cache and serve you the wrong app entirely, without the request ever reaching the server.

This project is pinned to its own port in [.vscode/settings.json](.vscode/settings.json) to avoid sharing an origin with its siblings. If you still see the wrong page:

1. Open DevTools → **Application** → **Service Workers**, and **Unregister** anything listed.
2. **Application** → **Storage** → **Clear site data**.
3. Reload.

A normal refresh is not enough on its own, because a cache-first worker answers the navigation before the network is consulted.

### Deploying

Push to a branch and point GitHub Pages at the repository root — `index.html` and `assets/` are all that is needed. The same applies to Netlify, Vercel or Cloudflare Pages with no build command.

---

## Configuration

All configuration is a block of constants at the top of [assets/js/script.js](assets/js/script.js):

| Constant | Default | Purpose |
|---|---|---|
| `ACCESS_KEY` | *(bundled demo key)* | Unsplash access key |
| `API_ENDPOINT` | `https://api.unsplash.com/search/photos` | Search endpoint |
| `PER_PAGE` | `12` | Results requested per page, and the number of skeleton tiles shown |
| `THEME_STORAGE_KEY` | `ise:theme` | `localStorage` key holding the theme choice |
| `UTM_PARAMS` | `utm_source=image_search_engine&utm_medium=referral` | Appended to attribution links, as Unsplash requires |

### Using your own key

1. Register an application at <https://unsplash.com/developers>.
2. Copy the **Access Key** (not the secret key).
3. Replace the value of `ACCESS_KEY`.

Unsplash's demo tier allows **50 requests per hour**. Exceeding it returns HTTP 403, which the app reports as *"the hourly request limit was reached"*.

---

## How it works

### Request building

Every parameter goes through `URLSearchParams`, which encodes it:

```js
const url = new URL(API_ENDPOINT);
url.searchParams.set("page", String(currentPage));
url.searchParams.set("query", keyword);          /* encoded for us */
url.searchParams.set("per_page", String(PER_PAGE));
url.searchParams.set("client_id", ACCESS_KEY);
```

### Cancellation

Each call to `searchImages()` aborts the previous one and stores its own controller:

```js
activeController?.abort();
const controller = new AbortController();
activeController = controller;
```

The `finally` block only releases the UI controls when `activeController === controller`, so a late-arriving abort cannot re-enable a button that the newer request is still using. An `AbortError` in the `catch` block returns early rather than being reported — it means this code superseded itself, not that anything failed.

### Response handling

`searchImages()` guards each stage in order:

1. A non-OK response is mapped to a human explanation and thrown.
2. `data.results` is checked with `Array.isArray` before iteration. A rate-limited or denied response contains no `results` array, which would otherwise throw a `TypeError` and leave the page silently dead.
3. Zero results renders the empty-state panel on page 1, or an "that is everything" notice on later pages.
4. `data.total_pages` decides whether "Show more" is offered.
5. Page 1 replaces the grid; later pages append to it.

### Rendering

Cards are built into a `DocumentFragment` and appended once, so the grid reflows a single time per page. Each card is a `figure` containing two **sibling** links — one wrapping the image, one crediting the photographer. They are siblings because an anchor nested inside another anchor is invalid HTML and breaks keyboard navigation.

Nothing is ever assigned to `innerHTML`; every node is created with `createElement` and filled via `textContent`, so API-supplied strings cannot be parsed as markup.

### Theming

An inline script in `<head>` applies the stored theme to `document.documentElement` **before first paint**, which avoids a flash of the wrong theme. The stylesheet defines the light palette on bare `:root`, then re-declares the dark tokens twice — once under `prefers-color-scheme: dark` (guarded with `:root:not([data-theme="light"])` so an explicit light choice still wins) and once under `:root[data-theme="dark"]` so the toggle overrides in both directions.

---

## Accessibility

- A **skip link** jumps straight to the results grid.
- The status line is a `role="status"` / `aria-live="polite"` region, so searches, counts and errors are announced.
- The grid carries `aria-busy`, toggled while a request is in flight.
- Every thumbnail uses Unsplash's own `alt_description`, falling back to `description`, then to a generated `Photo related to <keyword>`.
- Photographer credit reveals on hover **and** on `:focus-within`, so it is reachable by keyboard; under `@media (hover: none)` it is permanently visible, because a touch device would otherwise never show it.
- A single `:focus-visible` outline treatment applies to every focusable element.
- `prefers-reduced-motion: reduce` collapses all animation and transition durations and disables the card lift and image zoom.
- `prefers-contrast: more` promotes every border to the stronger token.
- Decorative artwork (the background wash, all icons) is `aria-hidden`.

---

## Attribution requirements

Unsplash's [API guidelines](https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines) require that applications credit the photographer and link back to Unsplash. This app complies by:

- linking each photo to its own Unsplash page (`photo.links.html`);
- linking the photographer's name and avatar to `https://unsplash.com/@<username>`;
- appending the required `utm_source` / `utm_medium` parameters to those links;
- crediting Unsplash in the page footer.

If you fork this project, change `utm_source` in `UTM_PARAMS` to your own application name.

---

## Security notes

| Item | Status |
|---|---|
| **API key in client source** | **Known and unavoidable here.** A static page has nowhere to hide a credential — anything in the bundle is readable by anyone who opens the page. Treat the bundled key as public, keep it on the rate-limited demo tier, and move it behind a small server-side proxy before using this in production. |
| XSS via API response | Mitigated. No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval` or `document.write` anywhere; all text is set with `textContent`. |
| Reverse tabnabbing | Mitigated. Every `target="_blank"` link carries `rel="noopener noreferrer"`. |
| URL injection into the request | Mitigated. Query parameters are encoded by `URLSearchParams`; the photographer username is passed through `encodeURIComponent`. |
| Third-party code | None. No CDN scripts, no external fonts, no dependencies to audit. |

---

## Known limitations

- **The access key is public** by nature of being a static page. See above.
- **No request caching.** Re-running an identical search spends another API call against the hourly quota.
- **No infinite scroll.** Paging is deliberately button-driven, which keeps quota use explicit and predictable.
- **No download button.** Offering one would also require calling Unsplash's `/photos/:id/download` endpoint to register the download, as the API guidelines mandate.
- **No automated tests.** There is no test harness; the app is verified by hand against the real API.

---

## Browser support

Any current version of Chrome, Edge, Firefox or Safari.

Required features: `fetch`, `AbortController`, the `URL` API, `Intl.NumberFormat`, CSS custom properties, CSS Grid, `aspect-ratio`, and `clamp()`. The CSS also uses the standalone `translate`, `scale` and `rotate` properties, `inset`, `text-wrap`, `100dvh` and `clip-path` — all baseline in current browsers. With JavaScript disabled, a `<noscript>` message explains that search requires it.
