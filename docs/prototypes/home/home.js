/* Home prototype — shared shell, four renderers, and the demo harness.
 *
 * Classic script, no build step. It never touches `window.krema`; the data is
 * static and every state is simulated in the page. The floating bar at the
 * bottom is prototype chrome (proto.css), not part of any design.
 *
 * The four variants answer the same question four ways:
 *   a  Four rails     — horizontal shelves, the closest to the spec
 *   b  Quadrants      — all four shelves visible at once, no sideways scroll
 *   c  Seed console   — the cached set and its seeds are the primary object
 *   d  Digest         — an editorial page: lead pick + reasons per form
 */
(function () {
  "use strict";

  /* --------------------------------------------------------------- domains */

  var DOMAINS = {
    movie: { label: "Movies", empty: "films", source: "TMDB", icon: "movie" },
    music: { label: "Music", empty: "songs", source: "Genius", icon: "music" },
    book: { label: "Books", empty: "books", source: "Open Library", icon: "book" },
    game: { label: "Games", empty: "games", source: "TheGamesDB", icon: "game" }
  };
  var ORDER = ["movie", "music", "book", "game"];

  var VARIANTS = {
    a: { page: "v1-rails.html", name: "Four rails" },
    b: { page: "v2-quadrants.html", name: "Quadrants" },
    c: { page: "v3-console.html", name: "Seed console" },
    d: { page: "v4-digest.html", name: "Digest" }
  };
  var VARIANT_KEYS = ["a", "b", "c", "d"];

  /* ----------------------------------------------------------------- icons */

  var ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    movie: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    game: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6.5 12h4M8.5 10v4"/><path d="M16 10.5h.01M18.5 13.5h.01"/>',
    lists: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    favorites: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l8.8 8.6 8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>'
  };

  function icon(name, cls) {
    return (
      '<svg class="' + (cls || "i") + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + "</svg>"
    );
  }

  /* ----------------------------------------------------------------- utils */

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var NOW = new Date("2026-12-01T12:00:00");

  function builtLabel(iso) {
    var then = new Date(iso);
    var hours = Math.floor((NOW - then) / 3600000);
    if (hours < 1) return "built just now";
    if (hours < 24) return "built " + hours + " h ago";
    return "built " + Math.floor(hours / 24) + " d ago";
  }

  function seedLine(seeds) {
    var names = seeds.map(function (seed) {
      return '<span class="home-seed-name">' + esc(seed.title) + "</span>";
    });
    var text = names.length > 1
      ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1]
      : names[0] || "";
    return "Inspired by " + text;
  }

  /* ----------------------------------------------------------------- state */

  var ui = {
    variant: document.body.getAttribute("data-variant") || "a",
    setIndex: 0,
    set: window.HOME_SETS[0],
    mode: "set",           // "set" | "search"
    query: "",
    searchRows: null,
    forceEmpty: false,
    busy: false,           // a Surprise press is waiting on a print
    printing: false,       // the silent background print, harness-only
    notice: "",
    surpriseMode: null,    // nokey | nosaves | fail
    scenario: "set",
    saved: {},
    detail: null
  };

  var searchToken = 0;
  var actionToken = 0;
  var retryTimers = {};
  var printTimer = null;

  function rowsFor(form) {
    if (ui.busy) return { status: "loading", items: [] };
    if (ui.forceEmpty) return { status: "empty", items: [] };
    if (ui.mode === "search" && ui.searchRows) return ui.searchRows[form];
    var items = ui.set.rows[form] || [];
    return { status: items.length ? "ready" : "empty", items: items };
  }

  function isSaved(form, id) {
    return ui.saved[form + ":" + id] || { watchlist: false, favorite: false };
  }

  function findItem(form, id) {
    var rows = ui.searchRows ? ui.searchRows : {};
    var pools = [ui.set.rows[form] || []];
    if (rows[form] && rows[form].items) pools.push(rows[form].items);
    (window.HOME_SETS || []).forEach(function (set) {
      pools.push(set.rows[form] || []);
    });
    for (var p = 0; p < pools.length; p++) {
      for (var i = 0; i < pools[p].length; i++) {
        if (String(pools[p][i].id) === String(id)) return pools[p][i];
      }
    }
    return null;
  }

  /* ------------------------------------------------------------- copy lines */

  function rowTitleHTML(form) {
    var label = DOMAINS[form].label;
    if (ui.mode !== "search") return label;
    var row = rowsFor(form);
    var q = ' for <span class="home-q">"' + esc(ui.query) + '"</span>';
    if (row.status === "loading" || row.status === "error") return label + q;
    var count = row.status === "ready" ? row.items.length : 0;
    return label + " · " + count + q;
  }

  function emptyLine(form) {
    if (ui.mode === "search") {
      return "No " + DOMAINS[form].empty + ' for "' + esc(ui.query) + '"';
    }
    return "No picks this time.";
  }

  function noticeHTML() {
    if (!ui.notice) return "";
    var text = esc(ui.notice);
    if (ui.notice.indexOf("open Settings") !== -1) {
      text = 'Surprise picks need an AI key — ' +
        '<button type="button" class="home-linkish" data-inert="settings">open Settings</button>';
    }
    return '<p class="home-notice" role="status">' + text + "</p>";
  }

  /* ------------------------------------------------------------- card parts */

  function metaHTML(form, item) {
    var bits = [];
    bits.push('<span class="card-meta-item">' + esc(item.year || "–") + "</span>");
    if (form === "book") {
      var authorPages = [item.sub, item.pages ? item.pages + " pages" : ""]
        .filter(Boolean).join(" · ");
      if (authorPages) bits.push('<span class="card-meta-item">' + esc(authorPages) + "</span>");
    } else {
      if (item.meta) bits.push('<span class="card-meta-item">' + esc(item.meta) + "</span>");
      if (form === "game" && item.age) {
        bits.push('<span class="card-meta-item">' + esc(item.age) + "</span>");
      }
    }
    if ((form === "movie" || form === "book") && item.rating) {
      bits.push('<span class="card-meta-item card-rating">★ ' + Number(item.rating).toFixed(1) + "</span>");
    }
    return '<div class="card-meta">' + bits.join("") + "</div>";
  }

  function artHTML(form, item, extraClass) {
    var dom = form === "music" ? "card-cover" : "card-poster";
    return (
      '<div class="' + dom + " " + (extraClass || "") + '">' +
        '<img src="' + esc(item.img) + '" alt="" loading="lazy" decoding="async" ' +
          'onerror="this.style.display=\'none\'; this.nextElementSibling.classList.remove(\'hidden\')">' +
        '<div class="poster-placeholder hidden">' + icon(DOMAINS[form].icon) + "</div>" +
      "</div>"
    );
  }

  function saveButtons(form, item, compact) {
    var saved = isSaved(form, item.id);
    var key = form + ":" + item.id;
    var cls = "card-action-btn" + (compact ? " home-mini-btn" : "");
    return (
      '<div class="card-actions home-card-actions">' +
        '<button type="button" class="' + cls + (saved.watchlist ? " active" : "") + '" ' +
          'data-save="' + esc(key) + '" aria-pressed="' + saved.watchlist + '" ' +
          'title="' + (saved.watchlist ? "Remove from My Lists" : "Save to My Lists") + '" ' +
          'aria-label="' + (saved.watchlist ? "Remove " : "Save ") + esc(item.title) +
            " from My Lists\">" +
          icon("bookmark") +
        "</button>" +
        '<button type="button" class="' + cls + (saved.favorite ? " active" : "") + '" ' +
          'data-fav="' + esc(key) + '" aria-pressed="' + saved.favorite + '" ' +
          'title="' + (saved.favorite ? "Remove from Favorites" : "Add to Favorites") + '" ' +
          'aria-label="' + (saved.favorite ? "Remove " : "Add ") + esc(item.title) + ' to Favorites">' +
          icon("star") +
        "</button>" +
      "</div>"
    );
  }

  function cardHTML(form, item, index) {
    return (
      '<div class="movie-card home-rail-card" data-open="1" data-form="' + form + '" ' +
        'data-id="' + esc(item.id) + '" role="button" tabindex="0" ' +
        'aria-label="Open ' + esc(item.title) + '" style="--i:' + index + '">' +
        saveButtons(form, item) +
        artHTML(form, item) +
        '<div class="card-info">' +
          '<div class="card-title">' + esc(item.title) + "</div>" +
          (form === "music" ? '<div class="card-subtitle">' + esc(item.sub) + "</div>" : "") +
          metaHTML(form, item) +
        "</div>" +
      "</div>"
    );
  }

  function miniHTML(form, item, index) {
    return (
      '<div class="home-mini" data-open="1" data-form="' + form + '" ' +
        'data-id="' + esc(item.id) + '" role="button" tabindex="0" ' +
        'aria-label="Open ' + esc(item.title) + '" style="--i:' + index + '">' +
        '<span class="home-mini-art">' +
          '<img src="' + esc(item.img) + '" alt="" loading="lazy" decoding="async" ' +
            'onerror="this.style.display=\'none\'">' +
        "</span>" +
        '<span class="home-mini-copy">' +
          '<span class="home-mini-title">' + esc(item.title) + "</span>" +
          '<span class="home-mini-meta">' +
            esc(item.year || "") + (item.meta ? " · " + esc(item.meta) : "") +
          "</span>" +
          '<span class="home-mini-why">' + esc(item.why || "") + "</span>" +
        "</span>" +
        '<span class="home-mini-actions">' + saveButtons(form, item, true) + "</span>" +
      "</div>"
    );
  }

  function stripHTML(form, item, index) {
    return (
      '<div class="home-strip-card" data-open="1" data-form="' + form + '" ' +
        'data-id="' + esc(item.id) + '" role="button" tabindex="0" ' +
        'aria-label="Open ' + esc(item.title) + '" style="--i:' + index + '">' +
        '<span class="home-strip-art">' +
          '<img src="' + esc(item.img) + '" alt="" loading="lazy" decoding="async" ' +
            'onerror="this.style.display=\'none\'">' +
          '<span class="home-strip-actions">' + saveButtons(form, item, true) + "</span>" +
        "</span>" +
        '<span class="home-strip-title">' + esc(item.title) + "</span>" +
        '<span class="home-strip-meta">' + esc(item.year || "") + "</span>" +
      "</div>"
    );
  }

  function leadHTML(form, item) {
    var saved = isSaved(form, item.id);
    var key = form + ":" + item.id;
    return (
      '<div class="home-lead" data-open="1" data-form="' + form + '" ' +
        'data-id="' + esc(item.id) + '" role="button" tabindex="0" ' +
        'aria-label="Open ' + esc(item.title) + '">' +
        '<span class="home-lead-art">' +
          '<img src="' + esc(item.img) + '" alt="" loading="lazy" decoding="async" ' +
            'onerror="this.style.display=\'none\'">' +
        "</span>" +
        '<span class="home-lead-copy">' +
          '<span class="home-lead-kicker">' + esc(item.year || "") +
            (item.meta ? " · " + esc(item.meta) : "") +
            ((form === "movie" || form === "book") && item.rating
              ? " · ★ " + Number(item.rating).toFixed(1) : "") +
          "</span>" +
          '<span class="home-lead-title">' + esc(item.title) + "</span>" +
          '<span class="home-lead-sub">' + esc(item.sub || "") + "</span>" +
          '<span class="home-lead-why">' + esc(item.why || "") + "</span>" +
          '<span class="home-lead-actions">' +
            '<button type="button" class="home-save-pill' + (saved.watchlist ? " active" : "") + '" ' +
              'data-save="' + esc(key) + '" aria-pressed="' + saved.watchlist + '">' +
              icon("bookmark") + '<span data-save-label="' + esc(key) + '">' +
              (saved.watchlist ? "Saved to My Lists" : "Save to My Lists") + "</span>" +
            "</button>" +
            '<button type="button" class="home-save-pill' + (saved.favorite ? " active" : "") + '" ' +
              'data-fav="' + esc(key) + '" aria-pressed="' + saved.favorite + '">' +
              icon("star") + '<span data-fav-label="' + esc(key) + '">' +
              (saved.favorite ? "In Favorites" : "Add to Favorites") + "</span>" +
            "</button>" +
          "</span>" +
        "</span>" +
      "</div>" +
      alsoHTML(form, item)
    );
  }

  function alsoHTML(form, lead) {
    var row = rowsFor(form);
    if (row.status !== "ready") return "";
    var rest = row.items.filter(function (item) { return item.id !== lead.id; }).slice(0, 3);
    if (!rest.length) return "";
    return '<div class="home-also">' + rest.map(function (item) {
      var saved = isSaved(form, item.id);
      var key = form + ":" + item.id;
      return (
        '<div class="home-also-row" data-open="1" data-form="' + form + '" ' +
          'data-id="' + esc(item.id) + '" role="button" tabindex="0" ' +
          'aria-label="Open ' + esc(item.title) + '">' +
          '<span class="home-also-art"><img src="' + esc(item.img) + '" alt="" loading="lazy" ' +
            'decoding="async" onerror="this.style.display=\'none\'"></span>' +
          '<span class="home-also-copy">' +
            '<span class="home-also-title">' + esc(item.title) + "</span>" +
            '<span class="home-also-meta">' + esc(item.year || "") +
              (item.meta ? " · " + esc(item.meta) : "") + "</span>" +
          "</span>" +
          '<button type="button" class="card-action-btn home-mini-btn' +
            (saved.favorite ? " active" : "") + '" data-fav="' + esc(key) + '" ' +
            'aria-pressed="' + saved.favorite + '" aria-label="' +
            (saved.favorite ? "Remove " : "Add ") + esc(item.title) + ' to Favorites">' +
            icon("star") +
          "</button>" +
        "</div>"
      );
    }).join("") + "</div>";
  }

  /* --------------------------------------------------------------- loading */

  function cardSkeletons(n) {
    var out = "";
    for (var i = 0; i < n; i++) {
      out +=
        '<div class="movie-card skeleton-card home-rail-card" style="--i:' + i + '">' +
          '<div class="card-poster skeleton-poster"></div>' +
          '<div class="card-info">' +
            '<div class="skeleton-line skeleton-title"></div>' +
            '<div class="skeleton-line skeleton-meta"></div>' +
          "</div>" +
        "</div>";
    }
    return out;
  }

  function miniSkeletons(n) {
    var out = "";
    for (var i = 0; i < n; i++) {
      out +=
        '<div class="home-mini home-mini-sk" aria-hidden="true">' +
          '<span class="home-sk home-sk-thumb"></span>' +
          '<span class="home-mini-copy">' +
            '<span class="home-sk home-sk-line"></span>' +
            '<span class="home-sk home-sk-line short"></span>' +
          "</span>" +
        "</div>";
    }
    return out;
  }

  function stripSkeletons(n) {
    var out = "";
    for (var i = 0; i < n; i++) {
      out +=
        '<div class="home-strip-card home-strip-sk" aria-hidden="true">' +
          '<span class="home-sk home-sk-cover"></span>' +
          '<span class="home-sk home-sk-line"></span>' +
        "</div>";
    }
    return out;
  }

  function leadSkeleton() {
    return (
      '<div class="home-lead home-lead-sk" aria-hidden="true">' +
        '<span class="home-sk home-sk-lead"></span>' +
        '<span class="home-lead-copy">' +
          '<span class="home-sk home-sk-line short"></span>' +
          '<span class="home-sk home-sk-line tall"></span>' +
          '<span class="home-sk home-sk-line"></span>' +
          '<span class="home-sk home-sk-line"></span>' +
        "</span>" +
      "</div>"
    );
  }

  function stateHTML(form, text, retry) {
    return (
      '<div class="home-row-state ' + (retry ? "is-error" : "is-empty") + '">' +
        '<p>' + text + "</p>" +
        (retry
          ? '<button type="button" class="home-retry" data-retry="' + form + '">' +
            icon("refresh") + " Retry</button>"
          : "") +
      "</div>"
    );
  }

  function rowBody(form, kind) {
    var row = rowsFor(form);
    if (row.status === "loading") {
      if (kind === "mini") return miniSkeletons(4);
      if (kind === "strip") return stripSkeletons(6);
      if (kind === "lead") return leadSkeleton();
      return cardSkeletons(4);
    }
    if (row.status === "error") return stateHTML(form, esc(row.error || "Something went wrong."), true);
    if (row.status === "empty") return stateHTML(form, emptyLine(form), false);
    if (kind === "mini") return row.items.map(function (item, i) { return miniHTML(form, item, i); }).join("");
    if (kind === "strip") return row.items.map(function (item, i) { return stripHTML(form, item, i); }).join("");
    if (kind === "lead") return leadHTML(form, row.items[0]);
    return row.items.map(function (item, i) { return cardHTML(form, item, i); }).join("");
  }

  /* ------------------------------------------------------------ page pieces */

  function headHTML() {
    return (
      '<header class="home-head">' +
        '<h1 class="home-title">Home</h1>' +
        // The seed line names the cached set. While a search is on screen the
        // rows are not that set, so the line is held back until Home returns.
        (ui.mode === "search" ? "" : '<p class="home-seeds">' + seedLine(ui.set.seeds) + "</p>") +
        noticeHTML() +
      "</header>"
    );
  }

  /* ------------------------------------------------------- rails: the flow */

  /* A rail is a native scroller whose scrollLeft is advanced every frame. One
   * set of cards plus inert copies make the loop seamless: wrapping by one
   * period lands on identical pixels, so there is no jump to hide.
   *
   * Adjacent rails always run opposite ways. A timer swaps the phase, so all
   * four reverse together and neighbours stay opposed. */
  var RAIL_SPEED = 34;        // px per second
  var RAIL_FLIP_MS = 12000;   // how long a direction lasts
  var RAIL_GAP_FALLBACK = 14;

  var railEntries = [];
  var railFrame = null;
  var railPhase = 0;
  var railFlip = null;
  var railLast = 0;
  // Reduced motion means a still shelf: one set, no copies, no rAF.
  var railMotion = !(window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function railDirection(index) {
    return (index + railPhase) % 2 === 0 ? -1 : 1;
  }

  function railEntry(rail) {
    for (var i = 0; i < railEntries.length; i++) {
      if (railEntries[i].el === rail) return railEntries[i];
    }
    var entry = {
      el: rail,
      period: 0,
      offset: 0,
      index: 0,
      dir: -1
    };
    railEntries.push(entry);
    return entry;
  }

  function forgetRail(rail) {
    railEntries = railEntries.filter(function (entry) { return entry.el !== rail; });
  }

  /* Add or drop whole copies so one period of overflow is always covered.
   * A set that already fits needs no copies — and no loop: repeating two
   * picks across the viewport reads as a glitch, not as a shelf. */
  function fitRail(entry) {
    var rail = entry.el;
    var track = rail.querySelector(".home-rail-track");
    var set = track && track.firstElementChild;
    if (!set) {
      entry.period = 0;
      return;
    }
    var setWidth = set.getBoundingClientRect().width;
    if (!setWidth) return;
    var gap = parseFloat(getComputedStyle(track).columnGap);
    if (!gap && gap !== 0) gap = RAIL_GAP_FALLBACK;
    var period = setWidth + gap;
    var fits = period <= rail.clientWidth + 1;
    // One spare period beyond the viewport, so scrollLeft is never clamped
    // short of the wrap point.
    var copies = !railMotion || fits ? 1 : 2 + Math.ceil(rail.clientWidth / period);
    while (track.children.length < copies) {
      var clone = set.cloneNode(true);
      clone.setAttribute("aria-hidden", "true");
      Array.prototype.forEach.call(clone.querySelectorAll("button, [tabindex]"), function (node) {
        node.setAttribute("tabindex", "-1");
      });
      track.appendChild(clone);
    }
    while (track.children.length > copies) {
      track.removeChild(track.lastElementChild);
    }
    entry.period = fits ? 0 : period;
    entry.offset = entry.period ? entry.offset % entry.period : 0;
    if (entry.offset < 0) entry.offset += entry.period;
    rail.scrollLeft = entry.offset;
  }

  function paintRail(form) {
    var rail = document.querySelector('[data-rail="' + form + '"]');
    if (!rail) return false;
    var row = rowsFor(form);
    if (row.status !== "ready" || !row.items.length) {
      forgetRail(rail);
      rail.classList.remove("is-flowing");
      rail.innerHTML = rowBody(form, "card");
      return true;
    }
    var cards = row.items.map(function (item, i) {
      return cardHTML(form, item, i);
    }).join("");
    rail.innerHTML =
      '<div class="home-rail-track"><div class="home-rail-set">' + cards + "</div></div>";
    var entry = railEntry(rail);
    entry.index = ORDER.indexOf(form);
    entry.dir = railDirection(entry.index);
    if (entry.offset >= entry.period) entry.offset = 0;
    fitRail(entry);
    // A set narrower than the shelf does not loop; drop the fade with it.
    rail.classList.toggle("is-flowing", railMotion && entry.period > 0);
    return true;
  }

  function paintRails() {
    ORDER.forEach(paintRail);
  }

  function railTick(now) {
    railFrame = requestAnimationFrame(railTick);
    var delta = railLast ? Math.min(0.1, (now - railLast) / 1000) : 0;
    railLast = now;
    if (!delta || document.hidden) return;
    if (document.body.classList.contains("detail-open")) return;
    var focus = document.activeElement;
    for (var i = 0; i < railEntries.length; i++) {
      var entry = railEntries[i];
      if (!entry.period) continue;
      // A pointer or the keyboard means the reader is on this rail: hold still.
      if (entry.el.matches(":hover")) continue;
      if (focus && entry.el.contains(focus)) continue;
      // A drag or wheel moves scrollLeft out from under us; adopt it.
      if (Math.abs(entry.el.scrollLeft - entry.offset) > 2) {
        entry.offset = entry.el.scrollLeft;
      }
      entry.offset += entry.dir * RAIL_SPEED * delta;
      // Normalise into one period; the copies repeat, so this is the same
      // pixels but scrollLeft is never left to clamp at the end of the track.
      entry.offset %= entry.period;
      if (entry.offset < 0) entry.offset += entry.period;
      entry.el.scrollLeft = entry.offset;
    }
  }

  function startRailFlow() {
    if (railFrame || !railMotion) return;
    railFrame = requestAnimationFrame(railTick);
    railFlip = setInterval(function () {
      railPhase ^= 1;
      railEntries.forEach(function (entry) {
        entry.dir = railDirection(entry.index);
      });
    }, RAIL_FLIP_MS);
  }

  /* --------------------------------------------------------------- variant A */

  function renderRails() {
    return (
      '<div class="home-wrap home-a">' +
        headHTML() +
        '<div class="home-rows">' +
          ORDER.map(function (form) {
            return (
              '<section class="home-row" data-form="' + form + '">' +
                '<div class="home-row-head">' +
                  '<h2 class="home-row-title" data-row-title="' + form + '">' +
                    rowTitleHTML(form) + "</h2>" +
                "</div>" +
                '<div class="home-rail" data-rail="' + form + '" data-row-body="' + form +
                  '" data-kind="card"></div>' +
              "</section>"
            );
          }).join("") +
        "</div>" +
      "</div>"
    );
  }

  /* --------------------------------------------------------------- variant B */

  function renderQuadrants() {
    return (
      '<div class="home-wrap home-b">' +
        headHTML() +
        '<div class="home-quadrants">' +
          ORDER.map(function (form) {
            return (
              '<section class="home-quad" data-form="' + form + '">' +
                '<div class="home-quad-head">' +
                  '<span class="home-quad-icon">' + icon(DOMAINS[form].icon) + "</span>" +
                  '<h2 class="home-quad-title" data-row-title="' + form + '">' +
                    rowTitleHTML(form) + "</h2>" +
                "</div>" +
                '<div class="home-quad-body" data-row-body="' + form +
                  '" data-kind="mini">' + rowBody(form, "mini") + "</div>" +
              "</section>"
            );
          }).join("") +
        "</div>" +
      "</div>"
    );
  }

  /* --------------------------------------------------------------- variant C */

  function seedListHTML() {
    return '<ul class="home-seedlist">' + ui.set.seeds.map(function (seed) {
      return (
        '<li class="home-seed" data-form="' + seed.form + '">' +
          '<img src="' + esc(seed.img) + '" alt="" loading="lazy" ' +
            'onerror="this.style.display=\'none\'">' +
          '<span class="home-seed-copy">' +
            '<span class="home-seed-form">' + DOMAINS[seed.form].label + "</span>" +
            '<span class="home-seed-title">' + esc(seed.title) + "</span>" +
            '<span class="home-seed-sub">' + esc(seed.sub) + "</span>" +
          "</span>" +
        "</li>"
      );
    }).join("") + "</ul>";
  }

  function renderConsole() {
    var aside = ui.mode === "search"
      ? '<p class="home-taste-eyebrow">Search</p>' +
        '<h2 class="home-taste-title home-taste-query">"' + esc(ui.query) + '"</h2>' +
        '<p class="home-taste-note">Four rows, one query. The cached set is still on disk — ' +
          "a blank submit or Home brings it back.</p>"
      : '<p class="home-taste-eyebrow">This set</p>' +
        '<h2 class="home-taste-title">Inspired by</h2>' +
        seedListHTML() +
        '<p class="home-built">' + builtLabel(ui.set.builtAt) +
          " · four AI calls, one per form</p>";
    return (
      '<div class="home-wrap home-c">' +
        '<header class="home-head"><h1 class="home-title">Home</h1></header>' +
        '<div class="home-console">' +
          '<aside class="home-taste">' +
            aside +
            noticeHTML() +
            '<button type="button" class="home-primary" data-surprise>' +
              icon("spark") + " Surprise me</button>" +
            '<p class="home-taste-note">A new set is prepared in the background on every launch. ' +
              "It never changes this page — press Surprise to reveal it.</p>" +
          "</aside>" +
          '<section class="home-strips" aria-label="Recommendations">' +
            ORDER.map(function (form) {
              return (
                '<section class="home-strip" data-form="' + form + '">' +
                  '<div class="home-strip-head">' +
                    '<h2 class="home-strip-title" data-row-title="' + form + '">' +
                      rowTitleHTML(form) + "</h2>" +
                    '<span class="home-strip-source">' + DOMAINS[form].source + "</span>" +
                  "</div>" +
                  '<div class="home-strip-body" data-row-body="' + form +
                    '" data-kind="strip">' + rowBody(form, "strip") + "</div>" +
                "</section>"
              );
            }).join("") +
          "</section>" +
        "</div>" +
      "</div>"
    );
  }

  /* --------------------------------------------------------------- variant D */

  function digestSection(form, index) {
    return (
      '<section class="home-section" data-form="' + form + '">' +
        '<div class="home-section-head">' +
          '<span class="home-section-num">' + String(index + 1).padStart(2, "0") + "</span>" +
          '<h2 class="home-section-title" data-row-title="' + form + '">' +
            rowTitleHTML(form) + "</h2>" +
          '<span class="home-section-rule" aria-hidden="true"></span>' +
        "</div>" +
        '<div data-row-body="' + form + '" data-kind="lead">' +
          rowBody(form, "lead") + "</div>" +
      "</section>"
    );
  }

  function renderDigest() {
    return (
      '<div class="home-wrap home-d">' +
        '<header class="home-head"><h1 class="home-title">Home</h1></header>' +
        '<div class="home-digest">' +
          '<div class="home-digest-main">' +
            ORDER.map(function (form, i) { return digestSection(form, i); }).join("") +
          "</div>" +
          '<aside class="home-colophon">' +
            (ui.mode === "search"
              ? '<p class="home-taste-eyebrow">Search</p>' +
                '<p class="home-seeds home-taste-query">"' + esc(ui.query) + '"</p>'
              : '<p class="home-taste-eyebrow">This set</p>' +
                '<p class="home-seeds">' + seedLine(ui.set.seeds) + "</p>") +
            noticeHTML() +
            '<p class="home-built">' + builtLabel(ui.set.builtAt) + "</p>" +
            '<button type="button" class="home-primary" data-surprise>' +
              icon("spark") + " Surprise me</button>" +
            '<p class="home-taste-note">Four shelves, four sources, one taste profile. ' +
              "The next set is prepared silently after launch.</p>" +
            '<p class="home-colophon-rule" aria-hidden="true"></p>' +
            '<p class="home-taste-note">The header box is the only search input on Home: ' +
              "one query, four rows, normal or AI.</p>" +
          "</aside>" +
        "</div>" +
      "</div>"
    );
  }

  var RENDERERS = { a: renderRails, b: renderQuadrants, c: renderConsole, d: renderDigest };

  /* -------------------------------------------------------------- shell DOM */

  function shellHTML() {
    return (
      '<div class="sky" aria-hidden="true"></div>' +
      '<div class="veil" aria-hidden="true"></div>' +
      '<div class="app-shell">' +
        '<aside class="sidebar" id="sidebar" aria-label="Sidebar">' +
          '<div class="sidebar-head">' +
            '<div class="brand"><span class="brand-mark" aria-hidden="true">✶</span>' +
              '<span class="brand-text">Van Gogh</span></div>' +
            '<button type="button" id="sidebarToggle" class="icon-btn sidebar-toggle" ' +
              'aria-controls="sidebar" aria-expanded="true" aria-label="Collapse sidebar">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
                'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>' +
            "</button>" +
          "</div>" +
          '<nav class="sidebar-nav" aria-label="Main navigation">' +
            '<p class="nav-label">Menu</p>' +
            '<button type="button" class="nav-item active" id="homeNav" aria-current="page" ' +
              'aria-label="Home">' + icon("home") + '<span class="nav-text">Home</span></button>' +
            ORDER.map(function (form) {
              return '<button type="button" class="nav-item" data-inert="form">' +
                icon(DOMAINS[form].icon) +
                '<span class="nav-text">' + DOMAINS[form].label + "</span></button>";
            }).join("") +
            '<p class="nav-label nav-label-spaced">Library</p>' +
            '<button type="button" class="nav-item" data-inert="lists">' +
              icon("lists") + '<span class="nav-text">My Lists</span></button>' +
            '<button type="button" class="nav-item" data-inert="favorites">' +
              icon("favorites") + '<span class="nav-text">Favorites</span></button>' +
          "</nav>" +
          '<div class="sidebar-foot">' +
            '<button type="button" class="nav-item" data-inert="settings">' +
              icon("settings") + '<span class="nav-text">Settings</span></button>' +
          "</div>" +
        "</aside>" +
        '<div class="main-column">' +
          '<header class="app-header">' +
            '<form class="search-bar home-search" id="searchForm" role="search">' +
              '<input type="text" id="searchInput" class="search-input" ' +
                'placeholder="Search movies, music, books, games…" autocomplete="off" ' +
                'aria-label="Search all four forms">' +
              '<button type="button" id="aiToggle" class="ai-toggle" aria-pressed="false" ' +
                'aria-label="AI recommendations" title="AI recommendations off">AI</button>' +
              '<button type="button" class="surprise-btn" data-surprise ' +
                'title="Draw a new set from three random saved items">' +
                icon("spark") + " Surprise</button>" +
              '<button type="submit" class="search-btn">Search</button>' +
            "</form>" +
            '<div class="quick-actions">' +
              '<button type="button" class="icon-btn round" data-inert="notifications" ' +
                'aria-label="Notifications" title="Notifications (coming soon)">' +
                icon("bell") + "</button>" +
              '<button type="button" class="icon-btn round" data-inert="profile" ' +
                'aria-label="Profile" title="Profile">' + icon("user") + "</button>" +
            "</div>" +
          "</header>" +
          '<main class="home-page" id="homePage"></main>' +
        "</div>" +
      "</div>" +
      '<div class="proto-bar" id="protoBar"></div>' +
      '<div class="proto-toast" id="protoToast" role="status" aria-live="polite"></div>'
    );
  }

  function protoBarHTML() {
    var v = VARIANTS[ui.variant] || VARIANTS.a;
    var states = [
      ["set", "Set"],
      ["search", "Search"],
      ["empty", "Empty row"],
      ["print", "Print in flight"],
      ["nokey", "No AI key"],
      ["nosaves", "Nothing saved"],
      ["fail", "Print fails"]
    ];
    return (
      '<button type="button" class="proto-btn" id="protoPrev" aria-label="Previous variant">' +
        icon("left") + "</button>" +
      '<span class="proto-label"><b>' + ui.variant.toUpperCase() + "</b> · " + v.name + "</span>" +
      '<button type="button" class="proto-btn" id="protoNext" aria-label="Next variant">' +
        icon("right") + "</button>" +
      '<span class="proto-sep" aria-hidden="true"></span>' +
      '<span class="proto-print" id="protoPrint" title="Harness only — the real print is silent">' +
        '<i class="proto-dot" id="protoDot"></i><span id="protoPrintText">print idle</span></span>' +
      '<span class="proto-sep" aria-hidden="true"></span>' +
      '<span class="proto-chips" role="group" aria-label="Demo states">' +
        states.map(function (pair) {
          return '<button type="button" class="proto-chip' +
            (ui.scenario === pair[0] ? " active" : "") + '" data-state="' + pair[0] + '">' +
            pair[1] + "</button>";
        }).join("") +
      "</span>" +
      '<span class="proto-sep" aria-hidden="true"></span>' +
      '<a class="proto-gallery" href="index.html">Gallery</a>'
    );
  }

  function renderProtoBar() {
    var bar = document.getElementById("protoBar");
    if (bar) bar.innerHTML = protoBarHTML();
    updateProto();
  }

  function updateProto() {
    var dot = document.getElementById("protoDot");
    var text = document.getElementById("protoPrintText");
    if (!dot || !text) return;
    dot.className = "proto-dot" + (ui.printing ? " is-printing" : "");
    text.textContent = ui.printing ? "print in flight" : "print idle";
  }

  function toast(message) {
    var el = document.getElementById("protoToast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  /* ---------------------------------------------------------------- painting */

  function render() {
    var page = document.getElementById("homePage");
    if (!page) return;
    railEntries = [];
    page.innerHTML = (RENDERERS[ui.variant] || renderRails)();
    paintRails();
    renderProtoBar();
  }

  function paintRow(form) {
    if (paintRail(form)) {
      var railTitle = document.querySelector('[data-row-title="' + form + '"]');
      if (railTitle) railTitle.innerHTML = rowTitleHTML(form);
      return;
    }
    var body = document.querySelector('[data-row-body="' + form + '"]');
    if (body) {
      body.innerHTML = rowBody(form, body.getAttribute("data-kind") || "card");
    }
    var title = document.querySelector('[data-row-title="' + form + '"]');
    if (title) title.innerHTML = rowTitleHTML(form);
  }

  function paintAllRows() {
    ORDER.forEach(paintRow);
  }

  /* ------------------------------------------------------------- operations */

  function resetToSet(silent) {
    if (ui.mode === "set" && !ui.forceEmpty && !ui.busy) {
      if (!silent) toast("Already showing the cached set");
      return;
    }
    searchToken++;
    actionToken++;
    clearTimeout(printTimer);
    ui.printing = false;
    ui.mode = "set";
    ui.query = "";
    ui.searchRows = null;
    ui.forceEmpty = false;
    ui.busy = false;
    ui.notice = "";
    ui.surpriseMode = null;
    ui.scenario = "set";
    var input = document.getElementById("searchInput");
    if (input) input.value = "";
    render();
  }

  function submitSearch() {
    var input = document.getElementById("searchInput");
    var term = (input && input.value ? input.value : "").trim();
    if (!term) {
      resetToSet();
      return;
    }
    searchToken++;
    actionToken++;
    var token = searchToken;
    clearTimeout(printTimer);
    ui.printing = false;
    ui.mode = "search";
    ui.query = term;
    ui.forceEmpty = false;
    ui.busy = false;
    ui.notice = "";
    ui.surpriseMode = null;
    ui.scenario = "search";
    var plan = term.toLowerCase() === "cyberpunk" ? cyberpunkPlan() : fakePlan(term);
    ui.searchRows = {};
    ORDER.forEach(function (form) {
      ui.searchRows[form] = { status: "loading", items: [] };
    });
    render();
    ORDER.forEach(function (form, index) {
      setTimeout(function () {
        if (token !== searchToken || ui.mode !== "search") return;
        ui.searchRows[form] = plan[form];
        paintRow(form);
        renderProtoBar();
      }, 260 + index * 240);
    });
  }

  function cyberpunkPlan() {
    var source = window.HOME_SEARCH;
    return {
      movie: { status: "ready", items: source.movie.items },
      music: { status: "empty", items: [] },
      book: { status: "error", items: [], error: source.book.error },
      game: { status: "ready", items: source.game.items }
    };
  }

  function fakePlan(term) {
    var h = term.length;
    var counts = {
      movie: 2 + (h % 4),
      music: h % 3,
      book: 1 + (h % 3),
      game: 2 + (h % 4)
    };
    var plan = {};
    ORDER.forEach(function (form) {
      var items = (ui.set.rows[form] || []).slice(0, Math.max(0, counts[form]));
      plan[form] = {
        status: items.length ? "ready" : "empty",
        items: items
      };
    });
    return plan;
  }

  function retryRow(form) {
    if (!ui.searchRows || !ui.searchRows[form]) return;
    clearTimeout(retryTimers[form]);
    ui.searchRows[form] = { status: "loading", items: [] };
    paintRow(form);
    retryTimers[form] = setTimeout(function () {
      var items = (ui.set.rows[form] || []).slice(0, 2);
      ui.searchRows[form] = {
        status: items.length ? "ready" : "empty",
        items: items
      };
      paintRow(form);
      renderProtoBar();
    }, 1100);
  }

  function advanceSet() {
    ui.setIndex = (ui.setIndex + 1) % window.HOME_SETS.length;
    ui.set = window.HOME_SETS[ui.setIndex];
    ui.mode = "set";
    ui.query = "";
    ui.searchRows = null;
    ui.forceEmpty = false;
    ui.notice = "";
    ui.scenario = "set";
    var input = document.getElementById("searchInput");
    if (input) input.value = "";
    render();
  }

  function startPrint() {
    clearTimeout(printTimer);
    ui.printing = true;
    updateProto();
    printTimer = setTimeout(function () {
      ui.printing = false;
      if (ui.busy) {
        ui.busy = false;
        render();
      }
      updateProto();
    }, 2800);
  }

  function surprise() {
    if (ui.surpriseMode === "nokey") {
      ui.scenario = "nokey";
      ui.notice = "Surprise picks need an AI key — open Settings";
      render();
      return;
    }
    if (ui.surpriseMode === "nosaves") {
      ui.scenario = "nosaves";
      ui.notice = "Save a few things first.";
      render();
      return;
    }
    if (ui.surpriseMode === "fail") {
      ui.surpriseMode = null;
      actionToken++;
      var failToken = actionToken;
      ui.scenario = "fail";
      clearTimeout(printTimer);
      ui.busy = true;
      ui.printing = true;
      ui.notice = "";
      paintAllRows();
      updateProto();
      printTimer = setTimeout(function () {
        if (failToken !== actionToken) return;
        ui.busy = false;
        ui.printing = false;
        ui.notice = "Couldn't make a new set — press Surprise to try again.";
        render();
      }, 1700);
      return;
    }

    if (ui.printing) {
      // A press while a print is in flight: four skeletons until it lands.
      actionToken++;
      var busyToken = actionToken;
      ui.busy = true;
      ui.notice = "";
      paintAllRows();
      clearTimeout(printTimer);
      printTimer = setTimeout(function () {
        if (busyToken !== actionToken) return;
        ui.busy = false;
        advanceSet();
        startPrint();
      }, 1800);
      return;
    }

    // Prepared set, no print running: reveal immediately, then print the next.
    advanceSet();
    startPrint();
  }

  function toggleSave(kind, key) {
    var saved = ui.saved[key] || { watchlist: false, favorite: false };
    var field = kind === "save" ? "watchlist" : "favorite";
    saved[field] = !saved[field];
    ui.saved[key] = saved;
    var attr = kind === "save" ? "data-save" : "data-fav";
    var nodes = document.querySelectorAll("[" + attr + '="' + key + '"]');
    Array.prototype.forEach.call(nodes, function (node) {
      node.setAttribute("aria-pressed", String(saved[field]));
      node.classList.toggle("active", saved[field]);
      if (kind === "save") {
        node.setAttribute("title", saved[field] ? "Remove from My Lists" : "Save to My Lists");
      } else {
        node.setAttribute("title", saved[field] ? "Remove from Favorites" : "Add to Favorites");
      }
    });
    var label = document.querySelector(
      "[" + (kind === "save" ? "data-save-label" : "data-fav-label") + '="' + key + '"]'
    );
    if (label) {
      label.textContent = kind === "save"
        ? (saved[field] ? "Saved to My Lists" : "Save to My Lists")
        : (saved[field] ? "In Favorites" : "Add to Favorites");
    }
    toast(kind === "save"
      ? (saved[field] ? "Saved to My Lists" : "Removed from My Lists")
      : (saved[field] ? "Added to Favorites" : "Removed from Favorites"));
  }

  /* ----------------------------------------------------------------- detail */

  function metaLine(form, item) {
    var parts = [item.year, item.meta, item.age].filter(Boolean);
    if ((form === "movie" || form === "book") && item.rating) {
      parts.push("★ " + Number(item.rating).toFixed(1));
    }
    return parts.join(" · ");
  }

  function openDetail(form, id) {
    var item = findItem(form, id);
    if (!item) return;
    closeDetail();
    ui.detail = { form: form, item: item };
    var saved = isSaved(form, item.id);
    var key = form + ":" + item.id;
    var overlay = document.createElement("div");
    overlay.className = "home-detail";
    overlay.setAttribute("data-form", form);
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", item.title + " detail");
    overlay.innerHTML =
      '<div class="home-detail-bar">' +
        '<button type="button" class="home-detail-back" data-detail-close>' +
          icon("back") + " Back to Home</button>" +
        '<span class="home-detail-crumb">Home · ' + DOMAINS[form].label + "</span>" +
      "</div>" +
      '<div class="home-detail-body">' +
        '<div class="home-detail-art">' +
          '<img src="' + esc(item.img) + '" alt="" onerror="this.style.display=\'none\'">' +
        "</div>" +
        '<div class="home-detail-copy">' +
          '<p class="home-detail-kicker">Why this pick</p>' +
          '<h1 class="home-detail-title">' + esc(item.title) + "</h1>" +
          '<p class="home-detail-sub">' + esc(item.sub || "") + "</p>" +
          '<p class="home-detail-meta">' + esc(metaLine(form, item)) + "</p>" +
          '<p class="home-detail-why">' + esc(item.why || "") + "</p>" +
          '<div class="home-detail-actions">' +
            '<button type="button" class="home-save-pill' + (saved.watchlist ? " active" : "") + '" ' +
              'data-save="' + esc(key) + '" aria-pressed="' + saved.watchlist + '">' +
              icon("bookmark") + '<span data-save-label="' + esc(key) + '">' +
              (saved.watchlist ? "Saved to My Lists" : "Save to My Lists") + "</span></button>" +
            '<button type="button" class="home-save-pill' + (saved.favorite ? " active" : "") + '" ' +
              'data-fav="' + esc(key) + '" aria-pressed="' + saved.favorite + '">' +
              icon("star") + '<span data-fav-label="' + esc(key) + '">' +
              (saved.favorite ? "In Favorites" : "Add to Favorites") + "</span></button>" +
          "</div>" +
          '<p class="home-detail-note">Prototype detail. The shipped slice opens the real ' +
            DOMAINS[form].label + " detail in place and returns to Home at the same scroll. " +
            "Escape or Back closes this panel.</p>" +
        "</div>" +
      "</div>";
    document.body.appendChild(overlay);
    document.body.classList.add("detail-open");
    document.documentElement.classList.add("detail-open");
    var back = overlay.querySelector("[data-detail-close]");
    if (back) back.focus();
  }

  function closeDetail() {
    var overlay = document.querySelector(".home-detail");
    if (overlay) overlay.remove();
    ui.detail = null;
    document.body.classList.remove("detail-open");
    document.documentElement.classList.remove("detail-open");
  }

  /* --------------------------------------------------------------- scenarios */

  function applyScenario(name, fromUrl) {
    if (!fromUrl) {
      try {
        history.replaceState(null, "", "?state=" + name);
      } catch (error) {
        // file:// gives the page a null origin; the state still applies.
      }
    }
    ui.scenario = name;
    ui.notice = "";
    ui.surpriseMode = null;
    clearTimeout(printTimer);
    ui.printing = false;

    if (name === "search") {
      searchToken++;
      ui.mode = "search";
      ui.query = "cyberpunk";
      ui.searchRows = cyberpunkPlan();
      ui.busy = false;
      ui.forceEmpty = false;
      var input = document.getElementById("searchInput");
      if (input) input.value = "cyberpunk";
      render();
      return;
    }
    if (name === "empty") {
      searchToken++;
      ui.mode = "set";
      ui.query = "";
      ui.searchRows = null;
      ui.forceEmpty = true;
      ui.busy = false;
      render();
      return;
    }
    if (name === "print") {
      searchToken++;
      ui.mode = "set";
      ui.searchRows = null;
      ui.forceEmpty = false;
      ui.busy = false;
      ui.printing = true;
      render();
      surprise();
      return;
    }
    if (name === "nokey" || name === "nosaves" || name === "fail") {
      searchToken++;
      ui.mode = "set";
      ui.query = "";
      ui.searchRows = null;
      ui.forceEmpty = false;
      ui.busy = false;
      ui.surpriseMode = name;
      render();
      toast("Press Surprise to see this state");
      return;
    }

    // "set"
    ui.scenario = "set";
    ui.mode = "set";
    ui.query = "";
    ui.searchRows = null;
    ui.forceEmpty = false;
    ui.busy = false;
    var field = document.getElementById("searchInput");
    if (field) field.value = "";
    render();
  }

  /* ------------------------------------------------------------------ events */

  function updateNarrow() {
    var sidebar = document.getElementById("sidebar");
    var toggle = document.getElementById("sidebarToggle");
    if (!sidebar || !toggle) return;
    var narrow = window.innerWidth <= 900;
    sidebar.classList.toggle("collapsed", narrow);
    toggle.setAttribute("aria-expanded", String(!sidebar.classList.contains("collapsed")));
  }

  function goVariant(step) {
    var index = VARIANT_KEYS.indexOf(ui.variant);
    var next = VARIANT_KEYS[(index + step + VARIANT_KEYS.length) % VARIANT_KEYS.length];
    var state = new URLSearchParams(location.search).get("state");
    location.href = VARIANTS[next].page + (state ? "?state=" + encodeURIComponent(state) : "");
  }

  function bind() {
    var form = document.getElementById("searchForm");
    if (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        submitSearch();
      });
    }

    var toggle = document.getElementById("sidebarToggle");
    if (toggle) {
      toggle.addEventListener("click", function () {
        var sidebar = document.getElementById("sidebar");
        sidebar.classList.toggle("collapsed");
        toggle.setAttribute("aria-expanded", String(!sidebar.classList.contains("collapsed")));
      });
    }

    var homeNav = document.getElementById("homeNav");
    if (homeNav) {
      homeNav.addEventListener("click", function () {
        if (ui.detail) {
          closeDetail();
          return;
        }
        resetToSet();
      });
    }

    var ai = document.getElementById("aiToggle");
    if (ai) {
      ai.addEventListener("click", function () {
        var on = ai.getAttribute("aria-pressed") !== "true";
        ai.setAttribute("aria-pressed", String(on));
        ai.title = on ? "AI recommendations on" : "AI recommendations off";
        toast("AI affects the next search only — never the cached set");
      });
    }

    var prev = document.getElementById("protoPrev");
    var next = document.getElementById("protoNext");
    if (prev) prev.addEventListener("click", function () { goVariant(-1); });
    if (next) next.addEventListener("click", function () { goVariant(1); });

    window.addEventListener("resize", function () {
      updateNarrow();
      railEntries.forEach(fitRail);
    });

    document.addEventListener("keydown", function (event) {
      var tag = (event.target.tagName || "").toLowerCase();
      var typing = tag === "input" || tag === "textarea" || event.target.isContentEditable;
      if (event.key === "Escape") {
        if (ui.detail) {
          closeDetail();
          return;
        }
      }
      if (typing) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goVariant(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goVariant(-1);
      } else if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-open]")) {
        event.preventDefault();
        openDetail(event.target.getAttribute("data-form"), event.target.getAttribute("data-id"));
      }
    });

    document.addEventListener("click", function (event) {
      var stateChip = event.target.closest("[data-state]");
      if (stateChip) {
        applyScenario(stateChip.getAttribute("data-state"), false);
        return;
      }

      if (event.target.closest("[data-detail-close]")) {
        closeDetail();
        return;
      }

      var save = event.target.closest("[data-save]");
      if (save) {
        event.stopPropagation();
        toggleSave("save", save.getAttribute("data-save"));
        return;
      }

      var fav = event.target.closest("[data-fav]");
      if (fav) {
        event.stopPropagation();
        toggleSave("fav", fav.getAttribute("data-fav"));
        return;
      }

      var retry = event.target.closest("[data-retry]");
      if (retry) {
        retryRow(retry.getAttribute("data-retry"));
        return;
      }

      if (event.target.closest("[data-surprise]")) {
        surprise();
        return;
      }

      var inert = event.target.closest("[data-inert]");
      if (inert) {
        var where = inert.getAttribute("data-inert");
        if (where === "form") {
          toast("Form views are the real app's — this prototype is Home only");
        } else if (where === "settings") {
          toast("Settings is the real app's; this line is the Surprise disclosure");
        } else {
          toast("Not part of this prototype");
        }
        return;
      }

      var open = event.target.closest("[data-open]");
      if (open && !event.target.closest("button")) {
        openDetail(open.getAttribute("data-form"), open.getAttribute("data-id"));
      }
    });
  }

  /* -------------------------------------------------------------------- boot */

  document.addEventListener("DOMContentLoaded", function () {
    var app = document.getElementById("app");
    var variant = document.body.getAttribute("data-variant");
    if (!app || !variant || !VARIANTS[variant] || !window.HOME_SETS) return;

    ui.variant = variant;
    app.innerHTML = shellHTML();
    bind();
    updateNarrow();

    var state = new URLSearchParams(location.search).get("state");
    if (state) {
      applyScenario(state, true);
    } else {
      render();
    }

    // Keep the harness honest about the mobile rail breakpoint.
    if (window.innerWidth <= 900) {
      document.getElementById("sidebar").classList.add("collapsed");
    }

    // Four rails flow from boot; reduced motion leaves them still.
    startRailFlow();
  });

  window.HOME_PROTO = {
    state: ui,
    render: render,
    applyScenario: applyScenario
  };
})();
