# Image Search Engine

## Application Overview

A single-page image search front end over the Unsplash API. A query returns a
grid of photographs with attribution back to the photographer and to Unsplash,
and further pages are loaded on demand. There is no backend, no build step and
no third-party code.

An Unsplash access key is required; see **Installation & Execution**.

## Key Features

- **Keyword search** against the Unsplash photo library, twelve results per
  page.
- **Load more** paging with a running count of how many of the total matches are
  currently shown.
- **Suggestion chips** for common queries, with the active one highlighted.
- **Clear button** that appears only when there is something to clear, and
  abandons any in-flight request.
- **Skeleton placeholders** while a page loads, so the grid does not collapse
  and reflow.
- **Request cancellation** — starting a new search aborts the previous one, so a
  superseded response can never render over newer results.
- **Specific error messages** for a rejected key, an exhausted rate limit and
  other failures, with failed pages retryable rather than ending paging for
  good.
- **Light and dark themes**, persisted in `localStorage` and defaulting to the
  operating-system preference.
- **Accessible** — a skip link to the results, a labelled search form, an
  `aria-busy` grid and a live status line.
- **Unsplash attribution** carrying the UTM parameters the API guidelines
  require.

## Technology Stack

| Layer | Technology |
|---|---|
| Markup | HTML5, inline SVG favicon |
| Styling | CSS3 — custom properties, attribute-driven theming, grid, keyframe shimmer |
| Logic | Vanilla JavaScript (ES2020+), strict mode |
| Browser APIs | `fetch`, `AbortController`, `URL`/`URLSearchParams`, `localStorage`, `matchMedia`, `Intl.NumberFormat` |
| External service | [Unsplash API](https://unsplash.com/documentation) — `api.unsplash.com` |
| Dependencies | None |
| Build tooling | None |

## Technical Implementation

**Credentials are not in committed source.** The access key is supplied by
`assets/js/config.js`, which is git-ignored and loaded before the main script;
`assets/js/config.example.js` is the committed template. A static page has
nowhere to genuinely *hide* a key — whatever `config.js` holds is readable by
anyone who opens the site — so this keeps the credential out of version control
rather than out of the client. For anything beyond a rate-limited demo key, put
it behind a server-side proxy. If the key is missing the app says so explicitly
instead of letting every request fail as an opaque 401.

**Query encoding.** The request URL is assembled with `URL` and
`URLSearchParams.set()` rather than string interpolation, which encodes the
query for free. Interpolating raw text truncated any search containing an
ampersand — "cats & dogs" lost everything from the `&` onwards.

**Request supersession.** A single `activeController` holds the
`AbortController` for the request in flight; starting a new search aborts it
first. In the `finally` block, only the newest controller is allowed to release
the loading flag and re-enable the button, so a late-aborting older request
cannot unlock the interface on the newer one's behalf. An `AbortError` is
treated as this code superseding itself and returns without touching the UI,
since the newer request now owns it.

**Error recovery.** Response status is checked before the body is read, because
Unsplash's error payloads carry no `results` array — the original code went
straight to `data.results.forEach`, throwing a `TypeError` and leaving the page
silently dead. A failure on page one clears the grid; a failure on a later page
steps the page counter back so the same page can be retried, rather than ending
paging permanently. `results` is also array-checked before use.

**Paging bounds.** The total page count is read from the response and "Show
more" is revealed only when a further page genuinely exists, so paging cannot
run past the end or appear when nothing was found.

## Installation & Execution

No dependencies and no build, but an Unsplash access key is required. Create one
free at <https://unsplash.com/oauth/applications>.

```bash
# Supply your key (config.js is git-ignored)
cp assets/js/config.example.js assets/js/config.js
# then edit assets/js/config.js and set unsplashAccessKey
```

```bash
npx serve .                      # or: python3 -m http.server 8000
```

Opening `index.html` directly also works.

To deploy, publish the directory as a static site — remembering that `config.js`
is git-ignored and must be provided on the host.
