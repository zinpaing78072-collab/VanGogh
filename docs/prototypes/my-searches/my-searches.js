/* Van Gogh — My Searches prototype behaviour.
 *
 * Three shared views and a card page:
 *   results  — the live set a query just produced (four shelves on Home, one
 *              shelf from a form tab)
 *   searches — the saved list
 *   detail   — one saved set, painted from its frozen shelves
 *   card     — the stand-in for the real per-form detail page
 *
 * Nothing is persisted: a reload restores data.js. The real slice would write
 * the same shape through a Java command and reload it at launch.
 */
(function () {
  "use strict";

  var D = window.VG_DATA;
  var FORMS = D.forms;
  var LABELS = D.labels;
  var UNITS = D.units;

  var state = {
    view: "results",
    live: clone(D.live),
    saved: clone(D.saved),
    currentId: null,
    pendingUpdateId: null,
    saveMode: "save",
    saveTargetId: null,
    card: null,
    returnTo: null,
    filter: ""
  };

  /* ---------------------------------------------------------------- helpers */
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function formsOf(shelves) {
    return FORMS.filter(function (form) { return (shelves[form] || []).length > 0; });
  }
  function cardCount(shelves) {
    return formsOf(shelves).reduce(function (sum, form) { return sum + shelves[form].length; }, 0);
  }
  function findSaved(id) {
    return state.saved.filter(function (entry) { return entry.id === id; })[0];
  }
  function daysBetween(iso) {
    // Compare calendar days, not times: a save late in the evening is still
    // "yesterday" the next morning, not "0 days ago".
    var then = new Date(iso.slice(0, 10) + "T00:00:00").getTime();
    var today = new Date(D.today + "T00:00:00").getTime();
    return Math.max(0, Math.round((today - then) / 86400000));
  }
  function shortDate(iso) {
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  function savedLabel(iso) {
    var days = daysBetween(iso);
    if (days === 0) return "Saved today";
    if (days === 1) return "Saved yesterday";
    if (days < 7) return "Saved " + days + " days ago";
    return "Saved " + shortDate(iso);
  }
  function scopeLabel(scope) {
    return scope === "home" ? "Home · four shelves" : LABELS[scope] + " tab · one shelf";
  }
  function scopeShort(scope) {
    return scope === "home" ? "4 shelves" : "1 shelf";
  }

  /* ------------------------------------------------------------------ toast */
  var toastTimer = null;
  function toast(message, actionLabel, action) {
    var node = $("toast");
    node.innerHTML = "<span>" + esc(message) + "</span>";
    if (actionLabel && action) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = actionLabel;
      button.addEventListener("click", function () { hideToast(); action(); });
      node.appendChild(button);
    }
    node.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 4200);
  }
  function hideToast() {
    $("toast").hidden = true;
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }

  /* -------------------------------------------------------------- rendering */
  function rowHTML(form, cards, opts) {
    opts = opts || {};
    // The saved set strips the row heading to its label alone; the live
    // results page keeps count + query.
    var title = opts.minimal
      ? LABELS[form]
      : LABELS[form] + " · " + cards.length +
        (opts.query ? ' <span class="row-q">for “' + esc(opts.query) + '”</span>' : "");
    return (
      '<section class="home-row" data-form="' + form + '">' +
        '<div class="home-row-head">' +
          '<h2 class="home-row-title">' + title + "</h2>" +
          (opts.badge ? '<span class="chip ' + esc(opts.badge.className || "") + '">' + esc(opts.badge.text) + "</span>" : "") +
        "</div>" +
        '<div class="home-rail" data-rail="' + form + '" aria-label="' + esc(LABELS[form]) + ' picks">' +
          '<div class="home-rail-track">' + cards.map(function (card, index) { return cardHTML(form, card, index); }).join("") + "</div>" +
        "</div>" +
      "</section>"
    );
  }

  function cardHTML(form, card, index) {
    return (
      '<button type="button" class="rail-card" data-form="' + form + '" data-card="' + esc(form + ":" + card.id) + '" ' +
        'aria-label="' + esc(card.title + " — " + LABELS[form]) + '" style="--i:' + index + '">' +
        '<span class="rail-card-art">' +
          '<img src="' + esc(card.img) + '" alt="" loading="lazy" decoding="async">' +
          '<span class="form-badge">' + esc(LABELS[form]) + "</span>" +
          (card.rating ? '<span class="card-rating">★ ' + card.rating.toFixed(1) + "</span>" : "") +
        "</span>" +
        '<span class="card-info">' +
          '<span class="card-title">' + esc(card.title) + "</span>" +
          '<span class="card-subtitle">' + esc(card.sub) + "</span>" +
          '<span class="card-meta"><span>' + esc(card.year) + '</span><span class="dot">·</span><span>' + esc(card.meta) + "</span></span>" +
        "</span>" +
      "</button>"
    );
  }

  function showView(view) {
    state.view = view;
    $("viewResults").hidden = view !== "results";
    $("viewSearches").hidden = view !== "searches";
    $("viewDetail").hidden = view !== "detail";
    $("viewCard").hidden = view !== "card";
    // The header search filters the saved list by name on Search/Enter.
    $("appHeader").hidden = view !== "results" && view !== "card" && view !== "searches";
    $("navSearches").classList.toggle("active", view === "searches" || view === "detail");
    document.querySelector('[data-nav="home"]').classList.toggle(
      "active", (view === "results" || view === "card") && state.live.scope === "home");
    document.querySelectorAll("[data-nav-form]").forEach(function (button) {
      button.classList.toggle(
        "active", (view === "results" || view === "card") &&
          state.live.scope === button.getAttribute("data-nav-form"));
    });
    renderNavCount();
  }

  function renderNavCount() {
    $("listCount").textContent = state.saved.length;
  }

  function renderResults() {
    state.filter = "";
    showView("results");
    var scope = state.live.scope;
    var forms = scope === "home" ? FORMS : [scope];
    var shelves = state.live.shelves;
    var home = scope === "home";
    var searching = state.live.kind === "search";

    $("resultsEyebrow").textContent = home
      ? (searching ? "Home // Search results" : "Home // Trending")
      : LABELS[scope] + (searching ? " // Search results" : " // Trending");
    $("resultsTitle").innerHTML = searching
      ? 'For <span class="home-q">“' + esc(state.live.query) + '”</span>'
      : "Trending now";
    $("resultsLede").textContent = searching
      ? (home
        ? "AI is on. Four shelves came from one query. Save the ones you want to keep — nothing is written until you do."
        : "AI is on. One shelf came from the " + LABELS[scope] +
          " tab. Saving keeps that shelf and nothing else.")
      : "Default picks — not an answer to a query, so Save this search stays hidden. " +
        "Type a query above and press Search to see the button appear.";
    $("saveSearchBtn").hidden = !searching;

    $("liveRows").innerHTML = forms.map(function (form) {
      var cards = shelves[form] || [];
      return rowHTML(form, cards, searching ? { query: state.live.query } : {});
    }).join("");

    $("scopeHint").innerHTML = searching
      ? (home
        ? "Saving now keeps <strong>all four shelves</strong> — the set Home produced. Cards and artwork are frozen together; nothing else is fetched."
        : "Saving now keeps <strong>only the " + LABELS[scope] +
          " shelf</strong> — the other three were never searched on this tab, so they are not invented at save time.")
      : "Trending and For you have no Save button — it appears only when a query is active. " +
        "Prototype: type a query above and press Search.";
    $("searchInput").value = state.live.query;
  }

  function renderSearches() {
    state.filter = "";
    $("searchInput").value = "";
    showView("searches");
    renderSavedList();
  }

  function renderSavedList() {
    var list = $("savedList");
    var empty = $("emptySearches");
    var filterEmpty = $("filterEmpty");

    if (state.saved.length === 0) {
      list.innerHTML = "";
      filterEmpty.hidden = true;
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    var needle = state.filter.trim().toLowerCase();
    var entries = !needle ? state.saved : state.saved.filter(function (entry) {
      return entry.name.trim().toLowerCase().indexOf(needle) !== -1;
    });
    if (entries.length === 0) {
      list.innerHTML = "";
      filterEmpty.hidden = false;
      return;
    }
    filterEmpty.hidden = true;

    list.innerHTML = entries.map(function (entry) {
      var forms = formsOf(entry.shelves);
      var thumbs = [];
      forms.forEach(function (form) {
        (entry.shelves[form] || []).slice(0, 1).forEach(function (card) { thumbs.push(card); });
      });
      var extra = cardCount(entry.shelves) - Math.min(thumbs.length, 4);
      var shown = thumbs.slice(0, 4);

      return (
        '<article class="search-row" role="button" tabindex="0" data-open="' + esc(entry.id) + '" ' +
          'aria-label="Open saved search ' + esc(entry.name) + '">' +
          '<div class="search-row-main">' +
            '<div class="search-row-name">' + esc(entry.name) + "</div>" +
            '<div class="search-row-query">Query: <em>“' + esc(entry.query) + '”</em></div>' +
            '<div class="search-row-chips">' +
              '<span class="chip scope-chip">' + esc(scopeShort(entry.scope)) + "</span>" +
              forms.map(function (form) {
                return '<span class="chip" data-form="' + form + '">' + esc(LABELS[form]) + " " + entry.shelves[form].length + "</span>";
              }).join("") +
              '<span class="chip frozen-chip">frozen</span>' +
            "</div>" +
          "</div>" +
          '<div class="search-row-thumbs" aria-hidden="true">' +
            shown.map(function (card) {
              return '<img src="' + esc(card.img) + '" alt="" loading="lazy" decoding="async">';
            }).join("") +
            (extra > 0 ? '<span class="more-thumb">+' + extra + "</span>" : "") +
          "</div>" +
          '<div class="search-row-side">' +
            '<span class="search-row-date">' + esc(savedLabel(entry.savedAt)) + "</span>" +
            '<span class="open-hint">Open' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>' +
            "</span>" +
          "</div>" +
        "</article>"
      );
    }).join("");
  }

  function renderDetail(id) {
    var entry = findSaved(id);
    if (!entry) { renderSearches(); return; }
    state.currentId = id;
    showView("detail");

    $("detailName").textContent = entry.name;
    $("detailMeta").textContent = savedLabel(entry.savedAt);

    var forms = formsOf(entry.shelves);
    $("savedRows").innerHTML = forms.map(function (form) {
      return rowHTML(form, entry.shelves[form], { minimal: true });
    }).join("");

    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------ save dialog */
  function openSaveDialog() {
    if (state.live.kind !== "search") return;
    var scope = state.live.scope;
    var forms = scope === "home" ? FORMS : [scope];
    var count = forms.reduce(function (sum, form) { return sum + (state.live.shelves[form] || []).length; }, 0);

    state.saveMode = "save";
    state.saveTargetId = null;
    $("saveName").value = state.live.query;
    $("saveScopeNote").innerHTML =
      "This freezes <strong>" + esc(scopeLabel(scope)) + "</strong>, " +
      count + " cards and their artwork. Opening it later will not fetch.";
    $("saveWarning").hidden = true;
    $("saveSubmit").textContent = "Save search";
    $("saveDialog").hidden = false;
    $("saveName").focus();
    $("saveName").select();
  }

  function findByName(name) {
    var needle = name.trim().toLowerCase();
    return state.saved.filter(function (entry) { return entry.name.trim().toLowerCase() === needle; })[0];
  }

  function currentShelfSet() {
    var scope = state.live.scope;
    var forms = scope === "home" ? FORMS : [scope];
    var shelves = {};
    forms.forEach(function (form) {
      var cards = state.live.shelves[form] || [];
      if (cards.length) shelves[form] = clone(cards);
    });
    return shelves;
  }

  function submitSave() {
    var name = $("saveName").value.trim();
    if (!name) { $("saveName").focus(); return; }
    var duplicate = findByName(name);

    if (state.saveMode === "replace" && state.saveTargetId) {
      var target = findSaved(state.saveTargetId);
      if (target) {
        target.name = name;
        target.query = state.live.query;
        target.scope = state.live.scope;
        target.savedAt = new Date().toISOString();
        target.shelves = currentShelfSet();
      }
      closeDialog("saveDialog");
      renderSearches();
      toast("Saved search replaced.", "Open", function () { renderDetail(state.saveTargetId); });
      return;
    }

    if (duplicate) {
      state.saveMode = "replace";
      state.saveTargetId = duplicate.id;
      $("saveWarning").hidden = false;
      $("saveSubmit").textContent = "Replace search";
      return;
    }

    var entry = {
      id: "s" + Date.now(),
      name: name,
      query: state.live.query,
      scope: state.live.scope,
      savedAt: new Date().toISOString(),
      shelves: currentShelfSet()
    };
    state.saved.unshift(entry);
    closeDialog("saveDialog");
    renderSearches();
    toast("Saved to My Searches.", "Open", function () { renderDetail(entry.id); });
  }

  /* ---------------------------------------------------------- update dialog */
  function openUpdateDialog() {
    var entry = findSaved(state.currentId);
    if (!entry) return;
    state.pendingUpdateId = entry.id;
    $("updateCopy").innerHTML =
      "“" + esc(entry.name) + "” will run “" + esc(entry.query) + "” again. Any cards that come " +
      "back new are added to the front of each shelf; its " + cardCount(entry.shelves) +
      " saved cards are kept.";
    $("updateDialog").hidden = false;
    $("updateConfirm").focus();
  }

  function confirmUpdate() {
    var entry = findSaved(state.pendingUpdateId);
    if (!entry) return;
    var added = 0;
    formsOf(entry.shelves).forEach(function (form) {
      var existing = entry.shelves[form];
      var ids = existing.map(function (card) { return card.id; });
      var fresh = D.rerun(form, ids, 3).filter(function (card) {
        return ids.indexOf(card.id) === -1;
      });
      added += fresh.length;
      // Merge: new cards go to the front, the saved ones stay after them.
      entry.shelves[form] = fresh.concat(existing);
    });
    closeDialog("updateDialog");
    renderDetail(entry.id);
    toast(added === 0
      ? "No new cards this time."
      : "Added " + added + " new " + (added === 1 ? "card" : "cards") + ".");
  }

  /* -------------------------------------------------------------- card detail */
  function findCard(form, id) {
    var sources = [state.live.shelves];
    var entry = findSaved(state.currentId);
    if (entry) sources.push(entry.shelves);
    var found = null;
    sources.some(function (shelves) {
      var match = (shelves[form] || []).filter(function (item) { return item.id === id; })[0];
      if (match) { found = match; return true; }
      return false;
    });
    return found;
  }

  function openCardDetail(form, id) {
    var card = findCard(form, id);
    if (!card) return;

    // Remember where the click came from before the view switches.
    state.returnTo = {
      view: state.view,
      savedId: state.currentId,
      scrollY: window.scrollY
    };
    state.card = { form: form, id: id };

    var entry = state.returnTo.view === "detail" ? findSaved(state.returnTo.savedId) : null;
    var origin = entry
      ? "Saved in “" + entry.name + "”"
      : "Live result for “" + state.live.query + "”";

    showView("card");
    $("backFromCardLabel").textContent = entry ? "Back to " + entry.name : "Back to results";
    $("cardDetail").innerHTML =
      '<div class="card-detail" data-form="' + form + '">' +
        '<div class="card-detail-art"><img src="' + esc(card.img) + '" alt=""></div>' +
        '<div class="card-detail-main">' +
          '<p class="card-detail-kicker">' + esc(LABELS[form]) + " // Detail</p>" +
          '<h1 class="card-detail-title">' + esc(card.title) + "</h1>" +
          '<p class="card-detail-sub">' + esc(card.sub) + "</p>" +
          '<div class="card-detail-meta">' +
            '<span class="chip">' + esc(card.year) + "</span>" +
            '<span class="chip">' + esc(card.meta) + "</span>" +
            (card.rating ? '<span class="chip">★ ' + card.rating.toFixed(1) + "</span>" : "") +
            '<span class="chip frozen-chip">' + esc(origin) + "</span>" +
          "</div>" +
          '<div class="card-detail-section">' +
            "<h3>Where this goes</h3>" +
            "<p>In the app this click opens the existing " + esc(LABELS[form]) +
              " detail page and fetches it live — cast, related titles, artwork and all. " +
              "The saved shelf you came from stays frozen; the detail itself is not saved.</p>" +
          "</div>" +
          '<p class="card-detail-note"><strong>Prototype stand-in.</strong> The real detail pages need the ' +
            "Krema bridge, so this page shows the navigation and the card it would open. " +
            "Back returns to " + (entry ? "the saved set" : "the results") + " at the same scroll.</p>" +
          '<div class="card-detail-actions">' +
            '<button type="button" class="nbtn primary" id="cardBack">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>' +
              "Back</button>" +
            '<button type="button" class="nbtn" id="cardStay">My Searches</button>' +
          "</div>" +
        "</div>" +
      "</div>";

    $("cardBack").addEventListener("click", closeCardDetail);
    $("cardStay").addEventListener("click", function () { renderSearches(); });
    window.scrollTo(0, 0);
  }

  function closeCardDetail() {
    var back = state.returnTo;
    state.card = null;
    if (back && back.view === "detail" && back.savedId) {
      renderDetail(back.savedId);
    } else {
      renderResults();
    }
    var y = back ? back.scrollY : 0;
    requestAnimationFrame(function () { window.scrollTo(0, y); });
  }

  /* ----------------------------------------------------------------- dialogs */
  function closeDialog(id) {
    $(id).hidden = true;
    if (id === "saveDialog") state.saveMode = "save";
  }

  /* ----------------------------------------------------------------- events */
  function bind() {
    document.addEventListener("click", function (event) {
      var navForm = event.target.closest("[data-nav-form]");
      if (navForm) {
        state.live.scope = navForm.getAttribute("data-nav-form");
        renderResults();
        return;
      }
      var nav = event.target.closest("[data-nav]");
      if (nav) {
        var target = nav.getAttribute("data-nav");
        if (target === "home") {
          state.live.scope = "home";
          renderResults();
        } else {
          renderSearches();
        }
        return;
      }
      var close = event.target.closest("[data-close]");
      if (close) { closeDialog(close.getAttribute("data-close")); return; }

      var saved = event.target.closest("[data-open]");
      if (saved) { renderDetail(saved.getAttribute("data-open")); return; }

      var card = event.target.closest("[data-card]");
      if (card) {
        var parts = card.getAttribute("data-card").split(":");
        openCardDetail(parts[0], parts.slice(1).join(":"));
        return;
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (!$("saveDialog").hidden) return closeDialog("saveDialog");
        if (!$("updateDialog").hidden) return closeDialog("updateDialog");
        if (!$("viewCard").hidden) return closeCardDetail();
      }
      if ((event.key === "Enter" || event.key === " ") && event.target.getAttribute && event.target.getAttribute("data-open")) {
        event.preventDefault();
        renderDetail(event.target.getAttribute("data-open"));
      }
    });

    $("saveSearchBtn").addEventListener("click", openSaveDialog);
    $("saveForm").addEventListener("submit", function (event) { event.preventDefault(); submitSave(); });
    $("updateResultsBtn").addEventListener("click", openUpdateDialog);
    $("updateConfirm").addEventListener("click", confirmUpdate);
    $("backToSearches").addEventListener("click", renderSearches);
    $("backFromCard").addEventListener("click", closeCardDetail);

    $("searchForm").addEventListener("submit", function (event) {
      event.preventDefault();
      var term = $("searchInput").value.trim();
      if (state.view === "searches") {
        $("searchInput").value = term;
        state.filter = term;
        renderSavedList();
        return;
      }
      var scope = state.live.scope;
      var forms = scope === "home" ? FORMS : [scope];
      var searching = term.length > 0;
      state.live.kind = searching ? "search" : "trending";
      state.live.query = term;
      state.live.builtAt = new Date().toISOString();
      forms.forEach(function (form) {
        var previous = (state.live.shelves[form] || []).map(function (card) { return card.id; });
        var count = (state.live.shelves[form] || []).length || 4;
        state.live.shelves[form] = D.rerun(form, previous, count);
      });
      renderResults();
      toast(searching
        ? "Prototype: ran a fresh set for “" + term + "”."
        : "Prototype: back to trending — Save is hidden.");
    });

    var ai = $("aiToggle");
    ai.addEventListener("click", function () {
      var on = ai.getAttribute("aria-pressed") === "true";
      ai.setAttribute("aria-pressed", String(!on));
      ai.title = on ? "AI recommendations off" : "AI recommendations on";
    });

    $("sidebarToggle").addEventListener("click", function () {
      var sidebar = $("sidebar");
      var collapsed = sidebar.classList.toggle("collapsed");
      $("sidebarToggle").setAttribute("aria-expanded", String(!collapsed));
    });
  }

  bind();
  renderResults();
})();
