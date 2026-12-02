"use strict";

// ===========================================================
// Image Search Engine
//
// Searches the Unsplash API and renders the results into a grid
// with "load more" paging.
//
// On the API key: it is supplied by assets/js/config.js, which is
// git-ignored, so no credential lives in committed source. A static
// page still has nowhere to *hide* a key — whatever config.js holds is
// readable by anyone who opens the page — so keep it on the
// rate-limited demo tier and move it behind a small server-side proxy
// before using this for anything real.
// ===========================================================

// --- Configuration ----------------------------------------

const ACCESS_KEY = window.ISE_CONFIG?.unsplashAccessKey ?? "";
const API_ENDPOINT = "https://api.unsplash.com/search/photos";
const PER_PAGE = 12;
const THEME_STORAGE_KEY = "ise:theme";

// Unsplash's API guidelines require that attribution links back to
// unsplash.com carry these UTM parameters.
const UTM_PARAMS = "utm_source=image_search_engine&utm_medium=referral";

// --- Elements ---------------------------------------------

const form = document.getElementById("search-form");
const input = document.getElementById("search-box");
const clearButton = document.getElementById("clear-btn");
const chipGroup = document.getElementById("chips");
const results = document.getElementById("search-result");
const moreButton = document.getElementById("show-more-btn");
// Named statusLine rather than `status`, which would shadow the
// long-standing `window.status` property.
const statusLine = document.getElementById("status");
const themeToggle = document.getElementById("theme-toggle");

// --- State ------------------------------------------------

let keyword = "";
let currentPage = 1;
let totalPages = 0;
let loading = false;

// The controller for the request currently in flight. A new search
// aborts the previous one — without this, submitting a second search
// while the first is still loading left the page in an inconsistent
// state (see searchImages).
let activeController = null;

const numberFormat = new Intl.NumberFormat();

// --- Status line ------------------------------------------

// Writes the single-line status message above the grid.
// @param {string} message Text to show; an empty string hides the line.
// @param {"error"|""} [kind] Visual treatment.
function setStatus(message, kind = "") {
    statusLine.textContent = message;
    statusLine.hidden = !message;
    statusLine.className = "status" + (kind ? ` status--${kind}` : "");
}

// --- Rendering --------------------------------------------

// Appends `count` shimmering placeholder tiles to the grid.
function showSkeletons(count) {
    const fragment = document.createDocumentFragment();

    for (let index = 0; index < count; index += 1) {
        const placeholder = document.createElement("div");
        placeholder.className = "skeleton";
        fragment.append(placeholder);
    }

    results.append(fragment);
    results.setAttribute("aria-busy", "true");
}

// Removes any placeholder tiles, leaving real results in place.
function clearSkeletons() {
    for (const placeholder of results.querySelectorAll(".skeleton")) {
        placeholder.remove();
    }

    results.setAttribute("aria-busy", "false");
}

// Builds an SVG element from a list of path/circle definitions.
function createIcon(className, shapes) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className);

    for (const shape of shapes) {
        const node = document.createElementNS("http://www.w3.org/2000/svg", shape.tag);

        for (const [name, value] of Object.entries(shape.attrs)) {
            node.setAttribute(name, value);
        }

        svg.append(node);
    }

    return svg;
}

// Builds one result card: the photo links to its Unsplash page, and the
// photographer's name links to their profile — the attribution Unsplash
// asks API consumers to provide. The two links are siblings, because an
// anchor nested inside another anchor is invalid HTML.
//
// @param {object} photo A single entry from the API's `results` array.
// @returns {HTMLElement|null} The card, or null if the entry is unusable.
function createCard(photo) {
    const thumbnail = photo?.urls?.small;

    if (!thumbnail) return null;

    const card = document.createElement("figure");
    card.className = "card";

    // Unsplash reports each photo's dominant colour; using it as the
    // card background means the tile is never a grey hole while the
    // image decodes. Validated as a hex colour before it reaches a
    // style property, so a malformed value cannot smuggle in CSS.
    if (typeof photo.color === "string" && /^#[0-9a-f]{3,8}$/i.test(photo.color)) {
        card.style.backgroundColor = photo.color;
    }

    const link = document.createElement("a");
    link.className = "card__link";
    link.href = photo.links?.html || "https://unsplash.com/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const image = document.createElement("img");
    image.className = "card__image";

    // Unsplash supplies a description; fall back to something
    // meaningful rather than leaving alt empty.
    image.alt = photo.alt_description || photo.description || `Photo related to ${keyword}`;

    // The loading hints and the intrinsic size go on before `src`:
    // assigning a source is what starts the fetch, so anything meant
    // to influence that fetch has to already be in place. The width
    // and height also reserve the right box, preventing layout shift.
    image.setAttribute("loading", "lazy");
    image.setAttribute("decoding", "async");
    image.width = 400;
    image.height = 300;

    if (photo.urls.regular) {
        image.srcset = `${thumbnail} 400w, ${photo.urls.regular} 1080w`;
        image.sizes = "(max-width: 40rem) 100vw, 16rem";
    }

    image.src = thumbnail;

    link.append(image);

    const meta = document.createElement("figcaption");
    meta.className = "card__meta";

    const photographer = photo.user;
    const credit = document.createElement("a");
    credit.className = "card__author";
    credit.target = "_blank";
    credit.rel = "noopener noreferrer";
    credit.href = photographer?.username
        ? `https://unsplash.com/@${encodeURIComponent(photographer.username)}?${UTM_PARAMS}`
        : `https://unsplash.com/?${UTM_PARAMS}`;

    const avatarUrl = photographer?.profile_image?.small;

    if (avatarUrl) {
        const avatar = document.createElement("img");
        avatar.className = "card__avatar";
        avatar.src = avatarUrl;
        avatar.alt = "";
        avatar.loading = "lazy";
        avatar.width = 32;
        avatar.height = 32;
        credit.append(avatar);
    }

    // Without this the link announces only a bare name. Prefixing it
    // makes the credit read as "Photo by Jane Doe".
    const label = document.createElement("span");
    label.className = "sr-only";
    label.textContent = "Photo by ";

    const name = document.createElement("span");
    name.className = "card__name";
    name.textContent = photographer?.name || "Unsplash";

    credit.append(label, name);

    meta.append(credit);
    card.append(link, meta);

    return card;
}

// Renders a page of photos into the grid in a single reflow.
function renderImages(photos) {
    const fragment = document.createDocumentFragment();
    let rendered = 0;

    for (const photo of photos) {
        const card = createCard(photo);

        if (card) {
            fragment.append(card);
            rendered += 1;
        }
    }

    results.append(fragment);

    return rendered;
}

// Replaces the grid with a "nothing found" panel.
function renderEmptyState(term) {
    const panel = document.createElement("div");
    panel.className = "empty";

    panel.append(createIcon("empty__icon", [
        { tag: "circle", attrs: { cx: "10.5", cy: "10.5", r: "6.5" } },
        { tag: "path", attrs: { d: "M15.5 15.5 21 21" } },
        { tag: "path", attrs: { d: "M8 10.5h5" } },
    ]));

    const title = document.createElement("p");
    title.className = "empty__title";
    title.textContent = `No photos found for “${term}”`;

    const hint = document.createElement("p");
    hint.className = "empty__hint";
    hint.textContent = "Try a shorter or more general word — “forest” rather than “misty pine forest”.";

    panel.append(title, hint);
    results.replaceChildren(panel);
}

// --- Searching --------------------------------------------

// Fetches the current page for the current keyword and renders it.
// Page 1 replaces the grid; later pages append to it.
async function searchImages() {
    // Without a key every request comes back 401. Say so plainly rather
    // than letting it read as a service outage.
    if (!ACCESS_KEY) {
        setStatus(
            "No Unsplash access key configured. Copy assets/js/config.example.js to assets/js/config.js and add your key.",
            "error"
        );
        return;
    }

    // Abort whatever is in flight so a superseded response can never
    // render over a newer search.
    activeController?.abort();

    const controller = new AbortController();
    activeController = controller;

    const isFirstPage = currentPage === 1;

    loading = true;
    moreButton.disabled = true;

    const url = new URL(API_ENDPOINT);
    url.searchParams.set("page", String(currentPage));
    url.searchParams.set("query", keyword);          // encoded for us
    url.searchParams.set("per_page", String(PER_PAGE));
    url.searchParams.set("client_id", ACCESS_KEY);

    if (isFirstPage) {
        results.replaceChildren();
        moreButton.hidden = true;
        setStatus(`Searching for “${keyword}”…`);
    } else {
        setStatus("Loading more…");
    }

    showSkeletons(PER_PAGE);

    try {
        const response = await fetch(url, { signal: controller.signal });

        if (!response.ok) {
            // 401 = rejected key, 403 = rate limit. Both used to crash
            // the page, because the error body carries no `results`.
            const reason = response.status === 401
                ? "the API key was rejected"
                : response.status === 403
                    ? "the hourly request limit was reached"
                    : `the service responded ${response.status}`;

            throw new Error(`Search failed — ${reason}.`);
        }

        const data = await response.json();
        const photos = Array.isArray(data.results) ? data.results : [];

        totalPages = Number(data.total_pages) || 0;

        const total = Number(data.total) || 0;

        clearSkeletons();

        if (!photos.length) {
            if (isFirstPage) {
                renderEmptyState(keyword);
                setStatus("");
            } else {
                // Paging ran off the end. The grid already holds results,
                // so "no photos found" would be plainly wrong here.
                setStatus(`That is every photo for “${keyword}”.`);
            }

            moreButton.hidden = true;
            return;
        }

        renderImages(photos);

        const shown = results.querySelectorAll(".card").length;
        setStatus(
            `Showing ${numberFormat.format(shown)} of ${numberFormat.format(total)} photos for “${keyword}”.`
        );

        // Only offer more when more actually exists.
        moreButton.hidden = currentPage >= totalPages;
    } catch (error) {
        // An abort is this code superseding itself, not a failure — and
        // the newer request owns the UI now, so leave it alone.
        if (error.name === "AbortError") return;

        clearSkeletons();

        if (isFirstPage) {
            results.replaceChildren();
            moreButton.hidden = true;
        } else {
            // Step back so the same page can be retried. Previously a
            // single failed "Show more" ended paging for good.
            currentPage -= 1;
            moreButton.hidden = false;
        }

        setStatus(
            navigator.onLine ? error.message : "You appear to be offline.",
            "error"
        );
    } finally {
        // Only the newest request may release the controls.
        if (activeController === controller) {
            activeController = null;
            loading = false;
            moreButton.disabled = false;
        }
    }
}

// Starts a fresh search from page 1.
function runSearch(term) {
    keyword = term;
    currentPage = 1;
    totalPages = 0;
    searchImages();
}

// --- Search bar -------------------------------------------

// Shows the clear button only when there is something to clear.
function syncClearButton() {
    clearButton.hidden = input.value.length === 0;
}

// Highlights the suggestion chip matching the active keyword, if any.
function syncChips() {
    for (const chip of chipGroup.querySelectorAll(".chip")) {
        const matches = chip.textContent.trim().toLowerCase() === keyword.toLowerCase();
        chip.setAttribute("aria-pressed", String(matches));
    }
}

form.addEventListener("submit", (event) => {
    event.preventDefault();

    const value = input.value.trim();

    if (!value) {
        setStatus("Type something to search for.", "error");
        input.focus();
        return;
    }

    runSearch(value);
    syncChips();
});

input.addEventListener("input", syncClearButton);

clearButton.addEventListener("click", () => {
    // Clearing abandons the current search entirely, so stop any
    // in-flight request and reset the page back to its initial state.
    activeController?.abort();
    activeController = null;
    loading = false;

    input.value = "";
    keyword = "";
    currentPage = 1;
    totalPages = 0;

    results.replaceChildren();
    results.setAttribute("aria-busy", "false");
    moreButton.hidden = true;
    moreButton.disabled = false;
    setStatus("");
    syncClearButton();
    syncChips();
    input.focus();
});

chipGroup.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");

    if (!chip) return;

    input.value = chip.textContent.trim();
    syncClearButton();
    runSearch(input.value);
    syncChips();
});

moreButton.addEventListener("click", () => {
    // The button is disabled while a page loads, so this cannot skip a
    // page — but guard anyway in case it is triggered programmatically.
    if (loading) return;

    currentPage += 1;
    searchImages();
});

// --- Theme ------------------------------------------------

// Reads the effective theme. With no explicit choice stored, this
// follows the operating system.
function effectiveTheme() {
    const chosen = document.documentElement.dataset.theme;

    if (chosen === "light" || chosen === "dark") return chosen;

    // Guarded: where matchMedia is unavailable, fall back to light
    // rather than letting the whole theme feature throw.
    const prefersDark = typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-color-scheme: dark)").matches;

    return prefersDark ? "dark" : "light";
}

// Labels the toggle with the theme it will switch *to*.
function syncToggleLabel() {
    const label = effectiveTheme() === "dark"
        ? "Switch to the light theme"
        : "Switch to the dark theme";

    themeToggle.setAttribute("aria-label", label);
    themeToggle.title = label;
}

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    syncToggleLabel();

    try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
        // Private browsing or blocked storage — the choice simply will
        // not persist across reloads.
    }
}

themeToggle.addEventListener("click", () => {
    applyTheme(effectiveTheme() === "dark" ? "light" : "dark");
});

// --- Initial state ----------------------------------------

syncToggleLabel();
syncClearButton();
syncChips();
moreButton.hidden = true;
