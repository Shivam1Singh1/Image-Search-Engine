"use strict";

/* ---------------------------------------------------------------
   Image Search Engine

   Fixes:

   - the query was interpolated raw into the URL, so a search for
     "cats & dogs" lost everything from the "&" onwards;
   - there was no error handling at all. A revoked key or a rate limit
     returns JSON without a `results` array, and the old code went
     straight to `data.results.forEach`, throwing TypeError and leaving
     the page silently dead;
   - an empty search still fired a request;
   - "Show more" appeared even when nothing was found, and kept paging
     past the last page.

   On the API key: it is still here because the app is a static page with
   nowhere to hide one, but a key in client-side source is readable by
   anyone. Treat it as public, keep it rate-limited to the demo scope,
   and move it behind a tiny proxy before this goes anywhere real.
---------------------------------------------------------------- */

const ACCESS_KEY = "ZJodlpnfu04QgJgeUzsvE8q1bRlZqiRuCGzbM9cN-wk";
const PER_PAGE = 12;

const form = document.getElementById("search-form");
const input = document.getElementById("search-box");
const results = document.getElementById("search-result");
const moreButton = document.getElementById("show-more-btn");
const status = document.getElementById("status");

let keyword = "";
let currentPage = 1;
let totalPages = 0;
let loading = false;

function setStatus(message, kind = "") {
    status.textContent = message;
    status.hidden = !message;
    status.className = "status" + (kind ? ` status--${kind}` : "");
}

function renderImages(photos) {
    const fragment = document.createDocumentFragment();

    for (const photo of photos) {
        const link = document.createElement("a");
        link.href = photo.links.html;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "result";

        const image = document.createElement("img");
        image.src = photo.urls.small;
        /* Unsplash supplies a description; fall back to something
           meaningful rather than leaving alt empty. */
        image.alt = photo.alt_description || photo.description || `Photo related to ${keyword}`;
        image.loading = "lazy";
        image.width = 400;
        image.height = 300;

        const credit = document.createElement("span");
        credit.className = "result__credit";
        credit.textContent = photo.user ? photo.user.name : "Unsplash";

        link.append(image, credit);
        fragment.append(link);
    }

    results.append(fragment);
}

async function searchImages() {
    if (loading) return;
    loading = true;
    moreButton.disabled = true;

    const url = new URL("https://api.unsplash.com/search/photos");
    url.searchParams.set("page", currentPage);
    url.searchParams.set("query", keyword);     /* encoded for us */
    url.searchParams.set("per_page", PER_PAGE);
    url.searchParams.set("client_id", ACCESS_KEY);

    setStatus(currentPage === 1 ? "Searching…" : "Loading more…");

    try {
        const response = await fetch(url);

        if (!response.ok) {
            /* 401 = bad key, 403 = rate limit. Both used to crash. */
            const reason = response.status === 401
                ? "the API key was rejected"
                : response.status === 403
                    ? "the hourly request limit was reached"
                    : `the service responded ${response.status}`;
            throw new Error(`Search failed — ${reason}.`);
        }

        const data = await response.json();
        const photos = Array.isArray(data.results) ? data.results : [];
        totalPages = data.total_pages || 0;

        if (currentPage === 1) results.textContent = "";

        if (!photos.length) {
            setStatus(`No photos found for “${keyword}”. Try another word.`, "empty");
            moreButton.hidden = true;
            return;
        }

        renderImages(photos);
        setStatus("");

        /* Only offer more when more actually exists. */
        moreButton.hidden = currentPage >= totalPages;
    } catch (error) {
        if (currentPage === 1) results.textContent = "";
        moreButton.hidden = true;
        setStatus(
            navigator.onLine ? error.message : "You appear to be offline.",
            "error"
        );
    } finally {
        loading = false;
        moreButton.disabled = false;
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

    keyword = value;
    currentPage = 1;
    searchImages();
});

moreButton.addEventListener("click", () => {
    currentPage++;
    searchImages();
});

moreButton.hidden = true;
