/* Create prototype — one page, five screens.
 *
 * Plain classic script, no build step and no backend. The shell is the app's
 * (base.css + theme-darkplatinum.css); everything under `.cg-` is the Create
 * surface described in docs/superpowers/specs/2026-12-09-create-feature-design.md.
 *
 * The page never calls a model. Generate returns a prepared concept from
 * data.js after a short delay, which is enough to review the flow, the states
 * and the artifact layout.
 */
(function () {
  "use strict";

  var DATA = window.CREATE_DATA;
  var KINDS = DATA.kinds;
  var KIND_ORDER = DATA.kindOrder;
  var ROMAN = ["I", "II", "III", "IV", "V"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var NOW = new Date("2026-12-10T20:50:00");

  var DOMAIN_LABEL = { movie: "Movie", music: "Music", book: "Book", game: "Game" };

  var ICONS = {
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
    file: '<path d="M6 2h8l4 4v16H6z"/><path d="M14 2v4h4"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    alert: '<path d="M12 3 2 21h20L12 3z"/><path d="M12 9v5M12 18h.01"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'
  };

  function icon(name, cls) {
    return (
      '<svg class="' + (cls || "cg-i") + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + "</svg>"
    );
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function slug(text) {
    return String(text)
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function pad(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function dateLabel(iso) {
    var d = new Date(iso);
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear() + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function relTime(iso) {
    if (!iso) return "not yet";
    var mins = Math.round((NOW - new Date(iso)) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + " h ago";
    var days = Math.round(hours / 24);
    return days + " d ago";
  }

  /* ------------------------------------------------------------------ state */

  var state = {
    /* create */
    seeds: [],          // ids: saved works, typed:<n>, concept:<project>:<concept>
    typed: [],          // { id, title }
    typedSeq: 0,
    typedDraft: "",
    template: null,
    angle: "",
    dest: "field-notes",
    lastUsed: "field-notes",
    destOpen: false,
    newProjectOpen: false,
    newProjectDraft: "",
    pendingProject: "",
    seedFilter: "all",
    notice: "",
    noticeKind: "",
    generating: false,
    genCount: 0,
    failure: "",
    focusTyped: false,
    focusNewProject: false,
    focusSeeds: false,
    pendingProjectForm: false,

    /* project */
    filterKind: "all",

    /* artifact */
    artifactMode: "normal",   // normal | partial | raw | vanished
    artifactModeKey: "",      // the hash the mode was requested for
    artifactKey: "",          // project/concept the loaded baseline belongs to
    baseline: null,
    dirty: false,
    conflict: false,
    forceConflict: false,
    adjustDraft: "",
    adjustBusy: false,
    adjustTarget: "",
    adjustedAt: null,
    modal: null,
    pendingNav: null,
    origin: null,

    /* harness */
    projectsEmptyDemo: false
  };

  var genToken = 0;
  var adjustToken = 0;
  var toastTimer = null;
  var view = document.getElementById("view");
  var modalRoot = document.getElementById("modalRoot");
  var toastEl = document.getElementById("toast");
  var sidebar = document.getElementById("sidebar");

  /* ---------------------------------------------------------------- lookups */

  function projectById(id) {
    for (var i = 0; i < DATA.projects.length; i++) {
      if (DATA.projects[i].id === id) return DATA.projects[i];
    }
    return null;
  }

  /* A project exists when it has at least one concept file. Folders with no
     concepts are not listed and are the user's to remove in Finder. */
  function visibleProjects() {
    return DATA.projects.filter(function (p) { return p.concepts.length > 0; });
  }

  function projectByName(name) {
    var wanted = name.trim().toLowerCase();
    for (var i = 0; i < DATA.projects.length; i++) {
      if (DATA.projects[i].name.toLowerCase() === wanted) return DATA.projects[i];
    }
    return null;
  }

  function pendingName() {
    return state.pendingProject.trim();
  }

  /* The destination can be a last-used project or a name that does not have a
     folder yet. Nothing is created until Generate writes the first concept. */
  function destLabel() {
    if (pendingName()) return pendingName();
    var project = projectById(state.dest);
    return project ? project.name : "No project";
  }

  function destMeta() {
    if (pendingName()) return "New project · created with the first concept";
    var project = projectById(state.dest);
    if (!project) return "Choose a project";
    return project.concepts.length + (project.concepts.length === 1 ? " concept" : " concepts");
  }

  function conceptById(project, id) {
    if (!project) return null;
    for (var i = 0; i < project.concepts.length; i++) {
      if (project.concepts[i].id === id) return project.concepts[i];
    }
    return null;
  }

  function templateById(id) {
    for (var i = 0; i < DATA.templates.length; i++) {
      if (DATA.templates[i].id === id) return DATA.templates[i];
    }
    return null;
  }

  function seedInfo(id) {
    if (!id) return null;
    if (id.indexOf("typed:") === 0) {
      for (var t = 0; t < state.typed.length; t++) {
        if (state.typed[t].id === id) {
          return { id: id, title: state.typed[t].title, typed: true, domain: "typed" };
        }
      }
      return null;
    }
    if (id.indexOf("concept:") === 0) {
      var parts = id.split(":");
      var project = projectById(parts[1]);
      var concept = conceptById(project, parts[2]);
      if (!project || !concept) return null;
      return {
        id: id,
        title: concept.title,
        domain: concept.kind,
        conceptSeed: true,
        project: project.name
      };
    }
    for (var i = 0; i < DATA.seeds.length; i++) {
      if (DATA.seeds[i].id === id) return DATA.seeds[i];
    }
    return null;
  }

  function seedMeta(seed) {
    if (seed.typed) return "Typed seed";
    if (seed.conceptSeed) return "Concept · " + (KINDS[seed.domain] ? KINDS[seed.domain].label : "Concept");
    return (DOMAIN_LABEL[seed.domain] || seed.domain) + " · " + seed.year;
  }

  function seedCount() {
    return state.seeds.length;
  }

  function seedTitles() {
    return state.seeds.map(function (id) {
      var seed = seedInfo(id);
      return seed ? seed.title : "";
    }).filter(Boolean);
  }

  function kindMeta(kind) {
    return KINDS[kind] || KINDS.world;
  }

  function excerpt(concept) {
    var first = (concept.prose && concept.prose[0]) || "";
    var stop = first.indexOf(". ");
    return stop > 40 ? first.slice(0, stop + 1) : first;
  }

  function projectCounts(project) {
    var counts = { all: project.concepts.length };
    KIND_ORDER.forEach(function (kind) { counts[kind] = 0; });
    project.concepts.forEach(function (c) {
      if (counts[c.kind] != null) counts[c.kind]++;
    });
    return counts;
  }

  /* --------------------------------------------------------------- routing */

  function parseRoute() {
    var hash = (location.hash || "").replace(/^#\/?/, "");
    var parts = hash.split("/").filter(Boolean);
    if (!parts.length) return { name: "create" };
    if (parts[0] === "create") return { name: "create" };
    if (parts[0] === "projects") return { name: "projects" };
    if (parts[0] === "favorites") return { name: "favorites", collectionId: parts[1] || "anthropocene" };
    if (parts[0] === "project") {
      return { name: "project", projectId: parts[1] || "field-notes" };
    }
    if (parts[0] === "artifact") {
      return { name: "artifact", projectId: parts[1], conceptId: parts[2] };
    }
    return { name: "create" };
  }

  function originLabel(route) {
    if (route.name === "favorites") {
      for (var i = 0; i < DATA.collections.length; i++) {
        if (DATA.collections[i].id === route.collectionId) return DATA.collections[i].title;
      }
      return "Favorites";
    }
    if (route.name === "project" || route.name === "artifact") {
      var project = projectById(route.projectId);
      return project ? project.name : "Projects";
    }
    return "Projects";
  }

  function go(hash) {
    var current = parseRoute();

    /* A document with unsaved edits may not be left silently. The whole
       artifact is one save unit, so one prompt covers every exit. */
    if (current.name === "artifact" && state.dirty && hash !== location.hash) {
      state.pendingNav = hash;
      openModal("discard");
      return;
    }
    commitNavigation(hash);
  }

  function commitNavigation(hash) {
    state.artifactModeKey = "";
    state.modal = null;
    var current = parseRoute();
    var keepProjectForm = state.pendingProjectForm;
    state.pendingProjectForm = false;

    /* Create can be opened from a project, an artifact or a collection. Keep
       the place it came from so the screen can offer a real way back. */
    if (hash.indexOf("#create") === 0) {
      if (current.name !== "create") {
        state.origin = { hash: location.hash, label: originLabel(current) };
      }
    } else {
      state.origin = null;
    }
    var parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    var targetProject = parts[0] === "project" || parts[0] === "artifact" ? parts[1] : null;
    if (targetProject && targetProject !== current.projectId) state.filterKind = "all";
    if (hash.indexOf("#artifact/") !== 0) {
      state.dirty = false;
      state.baseline = null;
      state.artifactKey = "";
      state.conflict = false;
      state.forceConflict = false;
    }
    state.artifactMode = "normal";
    state.projectsEmptyDemo = false;
    state.destOpen = false;
    state.newProjectOpen = false;
    if (keepProjectForm) {
      state.newProjectOpen = true;
      state.focusNewProject = true;
    }
    if (hash.indexOf("#create") !== 0) state.notice = "";
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  /* ----------------------------------------------------------------- toast */

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("is-on");
    }, 2800);
  }

  /* ---------------------------------------------------------------- sidebar */

  function syncNav(route) {
    var createOn = route.name === "create" || route.name === "artifact";
    var projectsOn = route.name === "projects" || route.name === "project";
    setNav("navCreate", createOn);
    setNav("navProjects", projectsOn);
    setNav("navFavorites", route.name === "favorites");
  }

  function setNav(id, on) {
    var el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle("active", on);
    if (on) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  }

  function applyNarrow() {
    var narrow = window.innerWidth < 900;
    sidebar.classList.toggle("collapsed", narrow);
    var toggle = document.getElementById("sidebarToggle");
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(!narrow));
      toggle.setAttribute("aria-label", narrow ? "Expand sidebar" : "Collapse sidebar");
      toggle.title = narrow ? "Expand sidebar" : "Collapse sidebar";
    }
  }

  /* ------------------------------------------------------------ create view */

  var SEED_FILTERS = [
    ["all", "All"],
    ["movie", "Movies"],
    ["music", "Music"],
    ["book", "Books"],
    ["game", "Games"]
  ];

  function seedArt(seed) {
    var square = seed.square ? " is-square" : "";
    if (seed.img) {
      return '<img class="cg-seed-art' + square + '" src="' + esc(seed.img) + '" alt="" loading="lazy">';
    }
    var iconName = KINDS[seed.domain] ? KINDS[seed.domain].icon : "spark";
    return '<span class="cg-seed-art is-icon' + square + '">' + icon(iconName) + "</span>";
  }

  function seedChip(seed) {
    var on = state.seeds.indexOf(seed.id) >= 0;
    return (
      '<button type="button" class="cg-seed' + (on ? " is-on" : "") + '" ' +
        'data-action="seed-toggle" data-id="' + esc(seed.id) + '" aria-pressed="' + on + '">' +
        seedArt(seed) +
        '<span class="cg-seed-copy">' +
          '<span class="cg-seed-title">' + esc(seed.title) + "</span>" +
          '<span class="cg-seed-meta">' + esc(seedMeta(seed)) + "</span>" +
        "</span>" +
        '<span class="cg-seed-check" aria-hidden="true">' + (on ? icon("check") : "") + "</span>" +
      "</button>"
    );
  }

  function extraSeedIds() {
    return state.seeds.filter(function (id) { return id.indexOf("concept:") === 0; });
  }

  function seedsPanel() {
    var picked = seedCount();
    var extras = extraSeedIds().map(function (id) { return seedInfo(id); }).filter(Boolean);
    var saved = DATA.seeds.filter(function (seed) {
      return state.seedFilter === "all" || seed.domain === state.seedFilter;
    });
    return (
      '<section class="cg-panel" id="seedsPanel">' +
        '<header class="cg-panel-head">' +
          '<div class="cg-panel-title"><span class="cg-step">01</span><h2>Seeds</h2>' +
            '<span class="cg-count">' + picked + " / 5 picked</span></div>" +
          '<div class="cg-filters" role="group" aria-label="Filter saved works">' +
            SEED_FILTERS.map(function (pair) {
              return '<button type="button" class="cg-chip' +
                (state.seedFilter === pair[0] ? " is-on" : "") + '" data-action="seed-filter" ' +
                'data-value="' + pair[0] + '" aria-pressed="' + (state.seedFilter === pair[0]) + '">' +
                pair[1] + "</button>";
            }).join("") +
          "</div>" +
        "</header>" +
        (extras.length
          ? '<div class="cg-seed-extra"><span class="cg-label">From your concepts</span><div class="cg-seedgrid">' +
            extras.map(seedChip).join("") + "</div></div>"
          : "") +
        '<div class="cg-seedgrid">' + saved.map(seedChip).join("") + "</div>" +
        '<form class="cg-typed" data-form="typed-seed">' +
          '<label class="cg-label" for="typedSeedInput">Add a typed seed</label>' +
          '<div class="cg-typed-row">' +
            '<input class="cg-input" id="typedSeedInput" name="seed" type="text" ' +
              'placeholder="A place, a feeling, a title…" autocomplete="off" ' +
              'value="' + esc(state.typedDraft) + '" data-draft="typed">' +
            '<button type="submit" class="cg-btn" ' + (picked >= 5 ? "disabled" : "") + ">Add</button>" +
          "</div>" +
          (state.typed.length
            ? '<div class="cg-typed-list">' + state.typed.map(function (seed) {
                return '<span class="cg-typed-chip">' + esc(seed.title) +
                  '<button type="button" class="cg-typed-x" data-action="typed-remove" data-id="' +
                  esc(seed.id) + '" aria-label="Remove typed seed ' + esc(seed.title) + '">' +
                  icon("x") + "</button></span>";
              }).join("") + "</div>"
            : "") +
        "</form>" +
        (picked >= 5 ? '<p class="cg-hint">Five seeds maximum.</p>' : "") +
      "</section>"
    );
  }

  function templatesPanel() {
    return (
      '<section class="cg-panel">' +
        '<header class="cg-panel-head">' +
          '<div class="cg-panel-title"><span class="cg-step">02</span><h2>Template</h2></div>' +
        "</header>" +
        '<div class="cg-templates">' +
          DATA.templates.map(function (tpl) {
            var on = state.template === tpl.id;
            return (
              '<button type="button" class="cg-template' + (on ? " is-on" : "") + '" ' +
                'data-action="template" data-value="' + tpl.id + '" aria-pressed="' + on + '">' +
                '<span class="cg-template-icon">' + icon(kindMeta(tpl.id).icon) + "</span>" +
                '<span class="cg-template-copy">' +
                  '<span class="cg-template-name">' + esc(tpl.name) + "</span>" +
                  '<span class="cg-template-blurb">' + esc(tpl.blurb) + "</span>" +
                  '<span class="cg-template-fields">' + tpl.fields.map(esc).join(" · ") + "</span>" +
                "</span>" +
                '<span class="cg-template-mark">' + (on ? icon("check") : "") + "</span>" +
              "</button>"
            );
          }).join("") +
        "</div>" +
      "</section>"
    );
  }

  function destinationMenu() {
    if (!state.destOpen) return "";
    var rows = visibleProjects().map(function (project) {
      var on = project.id === state.dest;
      return (
        '<button type="button" class="cg-dest-option' + (on ? " is-on" : "") + '" ' +
          'data-action="dest-pick" data-id="' + esc(project.id) + '">' +
          icon("folder") +
          '<span class="cg-dest-option-copy"><span>' + esc(project.name) + "</span>" +
          '<span class="cg-dest-option-meta">' + project.concepts.length + " concepts</span></span>" +
          (on ? '<span class="cg-dest-option-check">' + icon("check") + "</span>" : "") +
        "</button>"
      );
    }).join("");
    return (
      '<div class="cg-dest-menu" role="listbox" aria-label="Destination project">' +
        rows +
        '<div class="cg-dest-divider"></div>' +
        '<button type="button" class="cg-dest-option cg-dest-new" data-action="dest-new">' +
          icon("plus") + '<span class="cg-dest-option-copy"><span>New project…</span>' +
          '<span class="cg-dest-option-meta">The folder is created with the first concept</span></span>' +
        "</button>" +
      "</div>"
    );
  }

  function newProjectForm(context) {
    return (
      '<form class="cg-newform" data-form="create-project" data-context="' + context + '">' +
        '<input class="cg-input" type="text" name="projectName" placeholder="Project name" ' +
          'value="' + esc(state.newProjectDraft) + '" data-draft="project" autocomplete="off" ' +
          'aria-label="New project name">' +
        '<button type="submit" class="cg-btn primary">Use this name</button>' +
        '<button type="button" class="cg-btn ghost" data-action="new-project-cancel">Cancel</button>' +
      "</form>" +
      '<p class="cg-hint">No folder is made yet. The first concept creates it.</p>'
    );
  }

  function runPanel() {
    return (
      '<section class="cg-panel">' +
        '<header class="cg-panel-head">' +
          '<div class="cg-panel-title"><span class="cg-step">03</span><h2>Run</h2></div>' +
        "</header>" +
        '<div class="cg-formfield">' +
          '<label class="cg-label" for="angleInput">Angle <span class="cg-label-soft">optional, one line</span></label>' +
          '<input class="cg-input" id="angleInput" type="text" data-draft="angle" ' +
            'value="' + esc(state.angle) + '" autocomplete="off" ' +
            'placeholder="A tone, a point of view, a constraint…">' +
        "</div>" +
        '<div class="cg-dest-wrap">' +
          '<span class="cg-label">Destination</span>' +
          '<div class="cg-dest">' +
            '<button type="button" class="cg-dest-btn" data-action="dest-toggle" aria-expanded="' + state.destOpen + '">' +
              icon("folder") +
              '<span class="cg-dest-copy"><span class="cg-dest-name">' + esc(destLabel()) + "</span>" +
                '<span class="cg-dest-meta">' + esc(destMeta()) + "</span></span>" +
              icon("chevron") +
            "</button>" +
            destinationMenu() +
          "</div>" +
          (state.newProjectOpen ? newProjectForm("destination") : "") +
        "</div>" +
      "</section>"
    );
  }

  function railSeeds() {
    var rows = "";
    for (var i = 0; i < 5; i++) {
      var id = state.seeds[i];
      var seed = id ? seedInfo(id) : null;
      if (seed) {
        rows +=
          '<li class="cg-rail-seed">' +
            '<span class="cg-rail-num">' + pad(i + 1) + "</span>" +
            '<span class="cg-rail-seed-title">' + esc(seed.title) + "</span>" +
            '<button type="button" class="cg-rail-x" data-action="seed-remove" data-id="' +
              esc(seed.id) + '" aria-label="Remove ' + esc(seed.title) + '">' + icon("x") + "</button>" +
          "</li>";
      } else {
        rows +=
          '<li class="cg-rail-slot"><span class="cg-rail-num">' + pad(i + 1) +
          '</span><span>Pick a seed</span></li>';
      }
    }
    return rows;
  }

  function summaryRail() {
    var tpl = templateById(state.template);
    var hasDest = !!pendingName() || !!projectById(state.dest);
    var can = seedCount() > 0 && !!tpl && hasDest && !state.generating && !state.failure;
    var reason;
    if (state.generating) reason = "Working…";
    else if (state.failure) reason = "Retry or change the run";
    else if (!seedCount()) reason = "Add a seed";
    else if (!tpl) reason = "Pick a template";
    else if (!hasDest) reason = "Choose a destination";
    else reason = "Ready";
    return (
      '<aside class="cg-rail" aria-label="Run summary">' +
        '<div class="cg-rail-head"><span class="cg-step">04</span><h2>Run sheet</h2></div>' +
        '<ol class="cg-rail-seeds">' + railSeeds() + "</ol>" +
        '<dl class="cg-rail-meta">' +
          '<div><dt>Template</dt><dd>' + (tpl
            ? '<span class="cg-rail-value">' + icon(kindMeta(tpl.id).icon) + esc(tpl.name) + "</span>"
            : '<span class="cg-rail-empty">Not chosen</span>') + "</dd></div>" +
          '<div><dt>Angle</dt><dd data-rail-angle>' + (state.angle.trim()
            ? "“" + esc(state.angle.trim()) + "”"
            : '<span class="cg-rail-empty">None</span>') + "</dd></div>" +
          '<div><dt>Destination</dt><dd><span class="cg-rail-value">' + icon("folder") +
            esc(destLabel()) + "</span></dd></div>" +
        "</dl>" +
        (state.failure
          ? '<div class="cg-failure" role="alert">' + icon("alert") +
            '<div><strong>Generation failed.</strong><span>' + esc(state.failure) + "</span></div>" +
            '<button type="button" class="cg-link" data-action="retry">Retry</button></div>'
          : "") +
        '<button type="button" class="cg-btn primary cg-generate" data-action="generate" ' +
          (can ? "" : "disabled") + ">" +
          (state.generating
            ? '<span class="cg-spinner" aria-hidden="true"></span> Making a concept…'
            : icon("spark") + " Generate concept") +
        "</button>" +
        '<p class="cg-run-reason' + (can ? " is-ready" : "") + '">' + esc(reason) + "</p>" +
        (state.generating
          ? '<div class="cg-run-progress" role="status"><span></span></div>'
          : "") +
      "</aside>"
    );
  }

  function backButton() {
    if (!state.origin) return "";
    return (
      '<div class="cg-backrow">' +
        '<button type="button" class="cg-back" data-action="back">' +
          icon("arrowLeft") + " Back to " + esc(state.origin.label) +
        "</button>" +
      "</div>"
    );
  }

  function noticeBlock() {
    if (!state.notice) return "";
    return (
      '<div class="cg-notice" role="status">' +
        icon("spark") +
        '<p>' + esc(state.notice) + "</p>" +
        (state.noticeKind === "collection"
          ? '<button type="button" class="cg-link" data-action="choose-seeds">Choose different seeds</button>'
          : "") +
        '<button type="button" class="cg-notice-x" data-action="dismiss-notice" aria-label="Dismiss">' +
          icon("x") + "</button>" +
      "</div>"
    );
  }

  function renderCreate() {
    return (
      '<div class="cg-page">' +
        backButton() +
        noticeBlock() +
        '<div class="cg-workspace">' +
          '<div class="cg-stack">' +
            (state.generating
              ? artifactSkeleton()
              : seedsPanel() + templatesPanel() + runPanel()) +
          "</div>" +
          summaryRail() +
        "</div>" +
      "</div>"
    );
  }

  /* The first thing Generate shows is the shape of what is coming: the
     artifact's header, its field grid and its prose, with no invented text. */
  function artifactSkeleton() {
    var tpl = templateById(state.template);
    var rows = tpl ? tpl.fields : ["Field", "Field", "Field", "Field", "Field"];
    return (
      '<article class="cg-doc cg-skel-doc" aria-label="Generating a concept" aria-busy="true">' +
        '<header class="cg-doc-head">' +
          '<span class="cg-skel cg-skel-tag"></span>' +
          '<span class="cg-skel cg-skel-title"></span>' +
          '<span class="cg-skel cg-skel-prov"></span>' +
        "</header>" +
        '<div class="cg-fieldgrid">' +
          rows.map(function (label) {
            return '<div class="cg-field is-skel"><span class="cg-skel cg-skel-label"></span>' +
              '<span class="cg-skel cg-skel-line"></span>' +
              '<span class="cg-skel cg-skel-line short"></span></div>';
          }).join("") +
        "</div>" +
        '<div class="cg-prose">' +
          '<span class="cg-skel cg-skel-para"></span>' +
          '<span class="cg-skel cg-skel-para"></span>' +
          '<span class="cg-skel cg-skel-para short"></span>' +
        "</div>" +
        '<p class="cg-status"><span class="cg-spinner" aria-hidden="true"></span> Making a ' +
          esc(tpl ? tpl.name.toLowerCase() : "concept") + "…</p>" +
      "</article>"
    );
  }

  /* ---------------------------------------------------------- artifact view */

  function templateFieldsFor(concept) {
    var tpl = templateById(concept.kind);
    if (tpl) return tpl.fields.slice();
    return concept.fields.map(function (f) { return f.label; });
  }

  function artifactPath(project, concept) {
    return project.name + "/" + kindMeta(concept.kind).folder + "/" + slug(concept.title) + ".md";
  }

  function rawMarkdown(concept) {
    if (concept.rawText) return concept.rawText;
    var lines = ["# " + concept.title, ""];
    concept.fields.forEach(function (field) {
      lines.push("- **" + field.label + "** — " + field.value);
    });
    if (concept.fields.length) lines.push("");
    concept.prose.forEach(function (paragraph) { lines.push(paragraph); lines.push(""); });
    return lines.join("\n").trim();
  }

  function renderArtifact() {
    var route = parseRoute();
    var project = projectById(route.projectId);
    var concept = conceptById(project, route.conceptId);
    if (!project || !concept) return renderNotFound("That concept is not in the folder any more.");

    /* A demo state belongs to the one render the jump bar asked for. It is
       consumed here, so following a link, reloading, or arriving from a real
       screen never shows the last demo's state. */
    var mode = state.artifactModeKey === location.hash ? state.artifactMode : "normal";
    state.artifactModeKey = "";

    if (mode === "vanished") {
      return (
        '<div class="cg-page">' +
          '<div class="cg-toprow">' +
            '<button type="button" class="cg-back" data-go="#project/' + esc(project.id) + '">' +
              icon("arrowLeft") + " Back to " + esc(project.name) + "</button>" +
            '<nav class="cg-crumb" aria-label="Breadcrumb">' +
              '<button type="button" data-go="#projects">Projects</button><span>/</span>' +
              '<button type="button" data-go="#project/' + esc(project.id) + '">' + esc(project.name) + "</button>" +
              "<span>/</span><span>" + esc(kindMeta(concept.kind).plural) + "</span>" +
            "</nav>" +
          "</div>" +
          '<div class="cg-vanished">' +
            '<span class="cg-vanished-icon">' + icon("alert") + "</span>" +
            "<h1>This file is no longer here.</h1>" +
            '<div class="cg-vanished-actions">' +
              '<button type="button" class="cg-btn" data-go="#project/' + esc(project.id) + '">' +
                icon("arrowLeft") + " Back to " + esc(project.name) + "</button>" +
              '<button type="button" class="cg-btn primary" data-action="new-creation" data-project="' +
                esc(project.id) + '">' + icon("spark") + " New creation</button>" +
            "</div>" +
          "</div>" +
        "</div>"
      );
    }

    /* One artifact is one save unit. The baseline is the file as loaded; the
       concept in memory carries edits until Save replaces that baseline. */
    var key = route.projectId + "/" + route.conceptId;
    if (state.artifactKey !== key) {
      state.artifactKey = key;
      state.baseline = clone(concept);
      state.dirty = false;
      state.conflict = false;
    }
    if (state.forceConflict) {
      state.conflict = true;
      state.forceConflict = false;
    }

    var partial = mode === "partial";
    var raw = mode === "raw";
    var labels = templateFieldsFor(concept);
    var shownFields = labels.map(function (label, index) {
      var found = null;
      for (var i = 0; i < concept.fields.length; i++) {
        if (concept.fields[i].label.toLowerCase() === label.toLowerCase()) found = concept.fields[i];
      }
      if (partial && index >= 2) found = null;
      return { label: label, value: found ? found.value : "", missing: !found };
    });
    var recognised = shownFields.filter(function (f) { return !f.missing; }).length;
    var missing = shownFields.filter(function (f) { return f.missing; }).map(function (f) { return f.label; });
    var locked = state.adjustBusy && state.adjustTarget === concept.id;
    var editable = !locked;
    var adjusted = state.adjustedAt && state.adjustedAt.conceptId === concept.id;
    var kind = kindMeta(concept.kind);
    var path = artifactPath(project, concept);

    return (
      '<div class="cg-page cg-artifact-page">' +
        '<div class="cg-toprow">' +
          '<button type="button" class="cg-back" data-go="#project/' + esc(project.id) + '">' +
            icon("arrowLeft") + " Back to " + esc(project.name) + "</button>" +
          '<nav class="cg-crumb" aria-label="Breadcrumb">' +
            '<button type="button" data-go="#projects">Projects</button><span>/</span>' +
            '<button type="button" data-go="#project/' + esc(project.id) + '">' + esc(project.name) + "</button>" +
            "<span>/</span><span>" + esc(kind.plural) + "</span>" +
          "</nav>" +
        "</div>" +
        '<article class="cg-doc' + (locked ? " is-locked" : "") + '">' +
          '<header class="cg-doc-head">' +
            '<span class="cg-kindtag">' + icon(kind.icon) + esc(kind.label) + "</span>" +
            '<h1 class="cg-doc-title">' + esc(concept.title) + "</h1>" +
            '<div class="cg-prov">' +
              '<div class="cg-prov-group"><span class="cg-prov-label">Seeds</span><div class="cg-prov-seeds">' +
                concept.seeds.map(function (s) { return '<span class="cg-tag">' + esc(s) + "</span>"; }).join("") +
              "</div></div>" +
              '<div class="cg-prov-group"><span class="cg-prov-label">Angle</span><span class="cg-prov-text">' +
                (concept.angle ? "“" + esc(concept.angle) + "”" : '<span class="cg-muted">None</span>') + "</span></div>" +
              '<div class="cg-prov-group"><span class="cg-prov-label">Created</span><span class="cg-prov-text">' +
                esc(dateLabel(concept.created)) + "</span></div>" +
            "</div>" +
            '<div class="cg-pathrow">' +
              '<span class="cg-prov-label">File</span>' +
              '<code class="cg-path">' + esc(path) + "</code>" +
              '<span class="cg-path-actions">' +
                '<button type="button" class="cg-mini" data-action="copy-path" data-path="' + esc(path) + '">' +
                  icon("copy") + " Copy path</button>" +
                '<button type="button" class="cg-mini" data-action="reveal-path" data-path="' + esc(path) + '">' +
                  icon("folder") + " Reveal in Finder</button>" +
              "</span>" +
            "</div>" +
          "</header>" +
          (state.conflict
            ? '<div class="cg-conflict" role="alert">' + icon("alert") +
              "<div><strong>This file changed on disk.</strong><span>The version you loaded is out of date. " +
              "Reload it, or keep your edits and overwrite it.</span></div>" +
              '<div class="cg-conflict-actions">' +
                '<button type="button" class="cg-mini" data-action="conflict-reload">Reload from disk</button>' +
                '<button type="button" class="cg-mini is-danger" data-action="conflict-overwrite">Overwrite anyway</button>' +
              "</div></div>"
            : "") +
          (partial
            ? '<div class="cg-partial">' + icon("alert") +
              "<div><strong>" + recognised + " of " + labels.length + " labels recognised.</strong> " +
              "Missing labels are empty slots you can fill in. " +
              (missing.length ? "Missing: " + esc(missing.join(", ")) + "." : "") + "</div></div>"
            : "") +
          (raw
            ? '<div class="cg-partial">' + icon("alert") +
              "<div><strong>No field labels recognised.</strong> The body is shown as editable Markdown. " +
              "Add the labels by hand if you want the fields back.</div></div>"
            : "") +
          '<div class="cg-edit-note"><span class="cg-label">Fields</span>' +
            '<span class="cg-edit-tools">' +
              '<span class="cg-doc-status' + (state.dirty ? " is-dirty" : "") + '" data-doc-status>' +
                (locked ? "Locked while adjusting" : state.dirty ? "Unsaved changes" : "All changes saved") +
              "</span>" +
              '<button type="button" class="cg-btn cg-save" data-action="save" data-save ' +
                (state.dirty && !locked ? "" : "disabled") + ">Save</button>" +
            "</span>" +
          "</div>" +
          (raw
            ? '<div class="cg-raw" contenteditable="' + (editable ? "true" : "false") + '" ' +
              'data-edit-raw data-project="' + esc(project.id) + '" data-concept="' + esc(concept.id) + '" ' +
              'spellcheck="false">' + esc(rawMarkdown(concept)) + "</div>"
            : '<div class="cg-fieldgrid">' +
              shownFields.map(function (field) {
                return (
                  '<div class="cg-field' + (field.missing ? " is-missing" : "") + '">' +
                    '<div class="cg-field-label">' + esc(field.label) + "</div>" +
                    '<div class="cg-field-value" contenteditable="' + (editable ? "true" : "false") + '" ' +
                      'data-edit-field data-project="' + esc(project.id) + '" data-concept="' + esc(concept.id) +
                      '" data-label="' + esc(field.label) + '" data-placeholder="Add this field" ' +
                      'spellcheck="false">' + esc(field.value) + "</div>" +
                  "</div>"
                );
              }).join("") +
            "</div>" +
            '<div class="cg-prose">' +
              concept.prose.map(function (paragraph, index) {
                return '<p contenteditable="' + (editable ? "true" : "false") + '" ' +
                  'data-edit-prose data-project="' + esc(project.id) + '" data-concept="' + esc(concept.id) +
                  '" data-index="' + index + '" spellcheck="false">' + esc(paragraph) + "</p>";
              }).join("") +
            "</div>") +
          '<form class="cg-adjust" data-form="adjust" data-project="' + esc(project.id) +
            '" data-concept="' + esc(concept.id) + '">' +
            '<div class="cg-adjust-head"><span class="cg-label">Adjust in place</span>' +
              '<span class="cg-hint">Overwrites the file · no history</span></div>' +
            '<div class="cg-adjust-row">' +
              '<input class="cg-input" name="note" type="text" data-draft="adjust" ' +
                'value="' + esc(state.adjustDraft) + '" ' + (locked ? "disabled" : "") +
                ' placeholder="e.g. Make the tension economic, not military." autocomplete="off">' +
              '<button type="submit" class="cg-btn primary" data-adjust-submit ' +
                (!state.adjustDraft.trim() || locked ? "disabled" : "") + ">" +
                (locked ? "Adjusting…" : "Adjust") + "</button>" +
            "</div>" +
            (locked
              ? '<p class="cg-status"><span class="cg-spinner" aria-hidden="true"></span> Adjusting…</p>'
              : adjusted
                ? '<p class="cg-status is-ok">Saved · just now</p>'
                : "") +
          "</form>" +
          '<footer class="cg-doc-actions">' +
            '<button type="button" class="cg-btn primary" data-action="use-seed" data-project="' +
              esc(project.id) + '" data-concept="' + esc(concept.id) + '">' + icon("spark") +
              " Use as a seed</button>" +
            '<button type="button" class="cg-btn" data-action="new-creation" data-project="' +
              esc(project.id) + '">' + icon("pen") + " New creation</button>" +
            '<button type="button" class="cg-btn danger" data-action="delete-open" data-project="' +
              esc(project.id) + '" data-concept="' + esc(concept.id) + '">' + icon("trash") +
              " Delete</button>" +
          "</footer>" +
        "</article>" +
      "</div>"
    );
  }

  /* ------------------------------------------------------------ project view */

  function renderConceptCard(project, concept) {
    var kind = kindMeta(concept.kind);
    return (
      '<button type="button" class="cg-concept" data-go="#artifact/' + esc(project.id) + "/" +
        esc(concept.id) + '">' +
        '<span class="cg-concept-kind">' + icon(kind.icon) + esc(kind.label) + "</span>" +
        '<span class="cg-concept-title">' + esc(concept.title) + "</span>" +
        '<span class="cg-concept-copy">' + esc(excerpt(concept)) + "</span>" +
        '<span class="cg-concept-foot"><span>' + concept.fields.length + " fields</span><span>" +
          esc(relTime(concept.created)) + "</span></span>" +
      "</button>"
    );
  }

  function emptySlot(project, kind) {
    return (
      '<button type="button" class="cg-slot" data-action="empty-slot" data-project="' +
        esc(project.id) + '" data-kind="' + kind + '">' +
        '<span class="cg-slot-plus">' + icon("plus") + "</span>" +
        "<span>Start a " + esc(kindMeta(kind).label.toLowerCase()) + "</span>" +
      "</button>"
    );
  }

  function shelfSections(project, filter) {
    var kinds = filter === "all" ? KIND_ORDER : [filter];
    return kinds.map(function (kind, index) {
      var items = project.concepts.filter(function (c) { return c.kind === kind; });
      var numeral = filter === "all" ? ROMAN[index] : "—";
      return (
        '<section class="cg-shelf">' +
          '<header class="cg-shelf-head">' +
            '<span class="cg-numeral">' + numeral + "</span>" +
            '<h2>' + esc(kindMeta(kind).plural) + "</h2>" +
            '<span class="cg-rule"></span>' +
            '<span class="cg-count">' + items.length + "</span>" +
          "</header>" +
          '<div class="cg-cards">' +
            items.map(function (concept) { return renderConceptCard(project, concept); }).join("") +
            (items.length === 0 ? emptySlot(project, kind) : "") +
          "</div>" +
        "</section>"
      );
    }).join("");
  }

  function renderProject() {
    var route = parseRoute();
    var project = projectById(route.projectId);
    if (!project) return renderNotFound("That project folder is not in this prototype's sample data.");

    var counts = projectCounts(project);
    var filter = state.filterKind;
    if (filter !== "all" && !KINDS[filter]) filter = "all";

    var filterChips = [["all", "All"]].concat(KIND_ORDER.map(function (kind) {
      return [kind, kindMeta(kind).plural];
    })).map(function (pair) {
      var on = filter === pair[0];
      return '<button type="button" class="cg-chip' + (on ? " is-on" : "") + '" ' +
        'data-action="kind-filter" data-value="' + pair[0] + '" aria-pressed="' + on + '">' +
        pair[1] + ' <span class="cg-chip-count">' + counts[pair[0]] + "</span></button>";
    }).join("");

    return (
      '<div class="cg-page cg-project-page">' +
        '<div class="cg-toprow">' +
          '<button type="button" class="cg-back" data-go="#projects">' +
            icon("arrowLeft") + " Back to Projects</button>" +
          '<nav class="cg-crumb" aria-label="Breadcrumb">' +
            '<button type="button" data-go="#projects">Projects</button><span>/</span>' +
            "<span>" + esc(project.name) + "</span>" +
          "</nav>" +
          '<div class="cg-head-actions cg-top-actions">' +
            '<button type="button" class="cg-btn primary" data-action="new-creation" data-project="' +
              esc(project.id) + '">' + icon("spark") + " New creation</button>" +
            '<button type="button" class="cg-btn" data-action="open-folder">' + icon("folder") +
              " Open folder</button>" +
          "</div>" +
        "</div>" +
        '<div class="cg-project-head">' +
          '<h1 class="cg-project-title">' + esc(project.name) + "</h1>" +
          '<span class="cg-project-total">' + project.concepts.length +
            (project.concepts.length === 1 ? " concept" : " concepts") + "</span>" +
        "</div>" +
        '<div class="cg-project-bar">' +
          '<div class="cg-filters" role="group" aria-label="Filter by kind">' + filterChips + "</div>" +
        "</div>" +
        shelfSections(project, filter) +
      "</div>"
    );
  }

  function renderProjects() {
    var projects = visibleProjects().slice().sort(function (a, b) {
      var av = a.modified || "";
      var bv = b.modified || "";
      if (av === bv) return a.name.localeCompare(b.name);
      return av < bv ? 1 : -1;
    });
    var empty = state.projectsEmptyDemo || projects.length === 0;
    var total = projects.reduce(function (n, p) { return n + p.concepts.length; }, 0);

    return (
      '<div class="cg-page cg-projects-page">' +
        '<div class="cg-projects-head">' +
          "<h1>Projects</h1>" +
          (empty ? "" : '<span class="cg-project-total">' + projects.length +
            (projects.length === 1 ? " project" : " projects") + " · " + total +
            (total === 1 ? " concept" : " concepts") + "</span>") +
        "</div>" +
        (empty ? "" : '<div class="cg-page-tools">' +
          '<button type="button" class="cg-btn primary" data-action="new-project">' +
            icon("plus") + " New project</button>" +
          '<span class="cg-hint">Names a project; the first creation makes the folder.</span>' +
        "</div>") +
        (empty
          ? '<div class="cg-empty cg-empty-projects">' +
              '<span class="cg-empty-icon">' + icon("folder") + "</span>" +
              "<h2>No projects yet.</h2>" +
              "<p>Your first creation makes one.</p>" +
              '<button type="button" class="cg-btn primary" data-action="new-project">' + icon("spark") +
                " Start a creation</button>" +
            "</div>"
          : '<div class="cg-project-list">' +
              projects.map(function (project) {
                return (
                  '<button type="button" class="cg-project-row" data-go="#project/' + esc(project.id) + '">' +
                    '<span class="cg-project-icon">' + icon("folder") + "</span>" +
                    '<span class="cg-project-copy"><span class="cg-project-name">' + esc(project.name) + "</span>" +
                      '<span class="cg-project-meta">' + project.concepts.length +
                        (project.concepts.length === 1 ? " concept" : " concepts") +
                        " · modified " + esc(relTime(project.modified)) +
                      "</span></span>" +
                    '<span class="cg-project-chev">' + icon("chevron") + "</span>" +
                  "</button>"
                );
              }).join("") +
            "</div>") +
      "</div>"
    );
  }

  /* ---------------------------------------------------------- favorites view */

  function renderFavorites() {
    var route = parseRoute();
    var collection = null;
    for (var i = 0; i < DATA.collections.length; i++) {
      if (DATA.collections[i].id === route.collectionId) collection = DATA.collections[i];
    }
    if (!collection) return renderNotFound("That collection is not in this prototype's sample data.");

    var works = collection.items.map(function (id) {
      for (var s = 0; s < DATA.seeds.length; s++) {
        if (DATA.seeds[s].id === id) return DATA.seeds[s];
      }
      return null;
    }).filter(Boolean);

    return (
      '<div class="cg-page cg-fav-page">' +
        '<nav class="cg-crumb" aria-label="Breadcrumb">' +
          '<button type="button" data-inert="favorites">Favorites</button><span>/</span>' +
          "<span>" + esc(collection.title) + "</span>" +
        "</nav>" +
        '<div class="cg-page-tools">' +
          '<button type="button" class="cg-btn primary" data-action="collection-create" data-id="' +
            esc(collection.id) + '">' + icon("spark") + " Create from this</button>" +
        "</div>" +
        '<div class="cg-works">' +
          works.map(function (work) {
            var square = work.domain === "music" ? " is-square" : "";
            return (
              '<div class="cg-work">' +
                '<div class="cg-work-art' + square + '"><img src="' + esc(work.img) + '" alt="" loading="lazy"></div>' +
                '<div class="cg-work-title">' + esc(work.title) + "</div>" +
                '<div class="cg-work-meta">' + esc(DOMAIN_LABEL[work.domain] || work.domain) +
                  " · " + work.year + "</div>" +
              "</div>"
            );
          }).join("") +
        "</div>" +
      "</div>"
    );
  }

  function renderNotFound(message) {
    return (
      '<div class="cg-page">' +
        '<div class="cg-empty">' +
          '<span class="cg-empty-icon">' + icon("alert") + "</span>" +
          "<h2>Nothing here.</h2><p>" + esc(message) + "</p>" +
          '<button type="button" class="cg-btn" data-go="#create">' + icon("spark") +
            " Back to Create</button>" +
        "</div>" +
      "</div>"
    );
  }

  /* --------------------------------------------------------------- modals */

  function openModal(type, payload) {
    state.modal = { type: type, payload: payload || null };
    renderModal();
  }

  function closeModal() {
    state.modal = null;
    state.pendingNav = null;
    renderModal();
  }

  function renderModal() {
    if (!state.modal) {
      modalRoot.innerHTML = "";
      return;
    }
    if (state.modal.type === "delete") {
      var target = state.modal.payload;
      var project = projectById(target.projectId);
      var concept = conceptById(project, target.conceptId);
      if (!project || !concept) {
        state.modal = null;
        modalRoot.innerHTML = "";
        return;
      }
      modalRoot.innerHTML =
        '<div class="cg-scrim" data-action="modal-cancel"></div>' +
        '<div class="cg-modal" role="dialog" aria-modal="true" aria-labelledby="cgDeleteTitle">' +
          '<h2 id="cgDeleteTitle">Delete “' + esc(concept.title) + '”?</h2>' +
          "<p>This removes the file from <strong>" + esc(project.name) + "</strong>. There is no undo. " +
          "If it was the last concept, the folder stops being listed.</p>" +
          '<div class="cg-modal-actions">' +
            '<button type="button" class="cg-btn" data-action="modal-cancel">Cancel</button>' +
            '<button type="button" class="cg-btn danger" data-action="delete-confirm">' + icon("trash") +
              " Delete file</button>" +
          "</div>" +
        "</div>";
      var cancel = modalRoot.querySelector("[data-action='modal-cancel']");
      if (cancel) cancel.focus();
      return;
    }
    if (state.modal.type === "discard") {
      modalRoot.innerHTML =
        '<div class="cg-scrim" data-action="modal-cancel"></div>' +
        '<div class="cg-modal" role="dialog" aria-modal="true" aria-labelledby="cgDiscardTitle">' +
          '<h2 id="cgDiscardTitle">Discard unsaved changes?</h2>' +
          "<p>This concept has edits that have not been saved. Leaving now loses them. " +
          "Save first if you want to keep the file as it is.</p>" +
          '<div class="cg-modal-actions">' +
            '<button type="button" class="cg-btn" data-action="modal-cancel">Keep editing</button>' +
            '<button type="button" class="cg-btn danger" data-action="discard-confirm">Discard changes</button>' +
          "</div>" +
        "</div>";
      var keep = modalRoot.querySelector("[data-action='modal-cancel']");
      if (keep) keep.focus();
    }
  }

  /* --------------------------------------------------------------- render */

  function render() {
    var route = parseRoute();
    syncNav(route);

    /* Create and the project views are focused workspaces: they drop the
       global search header. Everything else keeps the shell. */
    document.body.classList.toggle(
      "cg-no-header",
      route.name === "project" || route.name === "create"
    );

    if (route.name === "create") view.innerHTML = renderCreate();
    else if (route.name === "projects") view.innerHTML = renderProjects();
    else if (route.name === "project") view.innerHTML = renderProject();
    else if (route.name === "artifact") view.innerHTML = renderArtifact();
    else if (route.name === "favorites") view.innerHTML = renderFavorites();
    else view.innerHTML = renderCreate();

    renderModal();

    if (state.focusTyped) {
      state.focusTyped = false;
      requestAnimationFrame(function () {
        var input = document.getElementById("typedSeedInput");
        if (input) input.focus();
      });
    }
    if (state.focusNewProject) {
      state.focusNewProject = false;
      requestAnimationFrame(function () {
        var input = view.querySelector("[data-draft='project']");
        if (input) input.focus();
      });
    }
    if (state.focusSeeds) {
      state.focusSeeds = false;
      requestAnimationFrame(function () {
        var panel = document.getElementById("seedsPanel");
        if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  /* -------------------------------------------------------------- actions */

  function toggleSeed(id) {
    var at = state.seeds.indexOf(id);
    if (at >= 0) {
      state.seeds.splice(at, 1);
      state.notice = "";
      render();
      return;
    }
    if (seedCount() >= 5) {
      state.notice = "Five seeds maximum.";
      state.noticeKind = "limit";
      render();
      return;
    }
    state.seeds.push(id);
    state.notice = "";
    render();
  }

  function removeSeed(id) {
    var at = state.seeds.indexOf(id);
    if (at >= 0) state.seeds.splice(at, 1);
    state.typed = state.typed.filter(function (seed) { return seed.id !== id; });
    state.notice = "";
    render();
  }

  function addTypedSeed(text) {
    var title = text.trim();
    if (!title) return;
    if (seedCount() >= 5) {
      state.notice = "Five seeds maximum.";
      state.noticeKind = "limit";
      render();
      return;
    }
    state.typedSeq += 1;
    var id = "typed:" + state.typedSeq;
    state.typed.push({ id: id, title: title });
    state.seeds.push(id);
    state.typedDraft = "";
    state.notice = "";
    state.focusTyped = true;
    render();
  }

  /* Naming a new project does not make a folder. Generate creates it with the
     first concept, and an existing name forks a sibling folder instead. */
  function setPendingProject() {
    var name = state.newProjectDraft.trim();
    if (!name) {
      toast("Give the project a name first.");
      return;
    }
    state.pendingProject = name;
    state.dest = "";
    state.newProjectDraft = "";
    state.newProjectOpen = false;
    state.notice = "";
    render();
    toast("New project: " + name + " · created with the first concept.");
  }

  function makeProject(name) {
    var base = slug(name) || "project";
    var id = base;
    var n = 2;
    while (projectById(id)) {
      id = base + "-" + n;
      n += 1;
    }
    var project = { id: id, name: name, modified: NOW.toISOString(), concepts: [] };
    DATA.projects.push(project);
    return project;
  }

  function ensureProject(name) {
    if (!projectByName(name)) return makeProject(name);
    var n = 2;
    var candidate = name + " (" + n + ")";
    while (projectByName(candidate)) {
      n += 1;
      candidate = name + " (" + n + ")";
    }
    return makeProject(candidate);
  }

  function uniqueTitle(project, title) {
    var candidate = title;
    var n = 2;
    while (project.concepts.some(function (c) { return c.title === candidate; })) {
      candidate = title + " (" + n + ")";
      n += 1;
    }
    return candidate;
  }

  function uniqueConceptId(project, base) {
    var id = base || "concept";
    var n = 2;
    while (conceptById(project, id)) {
      id = base + "-" + n;
      n += 1;
    }
    return id;
  }

  function markDirty() {
    state.dirty = true;
    var status = view.querySelector("[data-doc-status]");
    if (status) {
      status.textContent = "Unsaved changes";
      status.classList.add("is-dirty");
    }
    var save = view.querySelector("[data-save]");
    if (save) save.disabled = false;
  }

  function saveArtifact() {
    var route = parseRoute();
    if (route.name !== "artifact") return;
    var project = projectById(route.projectId);
    var concept = conceptById(project, route.conceptId);
    if (!project || !concept) return;
    if (!state.dirty) {
      toast("No changes to save.");
      return;
    }
    state.baseline = clone(concept);
    state.dirty = false;
    state.conflict = false;
    var status = view.querySelector("[data-doc-status]");
    if (status) {
      status.textContent = "All changes saved";
      status.classList.remove("is-dirty");
    }
    var save = view.querySelector("[data-save]");
    if (save) save.disabled = true;
    toast("Saved to " + project.name + ".");
  }

  function generate() {
    if (!seedCount() || !state.template || state.generating) return;
    var tpl = templateById(state.template);
    if (!tpl) return;
    if (!pendingName() && !projectById(state.dest)) return;

    state.generating = true;
    state.failure = "";
    genToken += 1;
    var token = genToken;
    render();

    setTimeout(function () {
      if (token !== genToken) return;
      state.generating = false;
      var pool = DATA.generated[tpl.id] || [];
      if (!pool.length) {
        state.failure = "No prepared concept for this template in the prototype.";
        render();
        return;
      }
      var project = pendingName() ? ensureProject(pendingName()) : projectById(state.dest);
      if (!project) {
        state.failure = "The destination project could not be opened.";
        render();
        return;
      }
      var sample = clone(pool[state.genCount % pool.length]);
      state.genCount += 1;
      var title = uniqueTitle(project, sample.title);
      var concept = {
        id: uniqueConceptId(project, slug(title)),
        kind: tpl.id,
        title: title,
        created: NOW.toISOString(),
        seeds: seedTitles(),
        angle: state.angle.trim(),
        fields: sample.fields,
        prose: sample.prose
      };
      project.concepts.push(concept);
      project.modified = NOW.toISOString();
      state.pendingProject = "";
      state.dest = project.id;
      state.lastUsed = project.id;
      state.notice = "";
      state.adjustDraft = "";
      state.adjustedAt = null;
      state.artifactMode = "normal";
      state.artifactKey = "";
      state.dirty = false;
      state.conflict = false;
      location.hash = "#artifact/" + project.id + "/" + concept.id;
      toast("Saved to " + project.name + ".");
    }, 1250);
  }

  function useAsSeed(projectId, conceptId) {
    var project = projectById(projectId);
    var concept = conceptById(project, conceptId);
    if (!project || !concept) return;
    var id = "concept:" + project.id + ":" + concept.id;
    if (state.seeds.indexOf(id) >= 0) {
      toast("Already a seed.");
      return;
    }
    state.dest = project.id;
    state.pendingProject = "";
    state.lastUsed = project.id;
    if (seedCount() >= 5) {
      state.notice = "Five seeds maximum.";
      state.noticeKind = "limit";
      go("#create");
      return;
    }
    state.seeds.push(id);
    state.notice = "Added “" + concept.title + "” as a seed.";
    state.noticeKind = "concept";
    go("#create");
  }

  function startNewCreation(projectId) {
    if (projectId) {
      state.dest = projectId;
      state.pendingProject = "";
      state.lastUsed = projectId;
    }
    go("#create");
  }

  function restoreBaseline() {
    var route = parseRoute();
    var concept = conceptById(projectById(route.projectId), route.conceptId);
    if (concept && state.baseline) {
      concept.title = state.baseline.title;
      concept.fields = clone(state.baseline.fields);
      concept.prose = clone(state.baseline.prose);
    }
    state.dirty = false;
  }

  function runScenario(kind) {
    state.artifactMode = "normal";
    state.projectsEmptyDemo = false;
    state.failure = "";
    state.forceConflict = false;
    state.pendingProject = "";
    var hash = "#create";
    if (kind === "artifact") hash = "#artifact/field-notes/the-weather-archive";
    else if (kind === "project") hash = "#project/field-notes";
    else if (kind === "projects") hash = "#projects";
    else if (kind === "empty-projects") {
      state.projectsEmptyDemo = true;
      hash = "#projects";
    } else if (kind === "partial") {
      state.artifactMode = "partial";
      hash = "#artifact/field-notes/the-weather-archive";
    } else if (kind === "raw") {
      state.artifactMode = "raw";
      hash = "#artifact/field-notes/the-weather-archive";
    } else if (kind === "conflict") {
      state.forceConflict = true;
      hash = "#artifact/field-notes/the-weather-archive";
    } else if (kind === "failure") {
      state.seeds = ["m-inception", "b-piranesi"];
      state.typed = [];
      state.template = "character";
      state.angle = "Keep it dry, almost comic";
      state.dest = "field-notes";
      state.pendingProject = "";
      state.failure = "The model returned an empty reply. Your seeds, template, angle and destination are still here.";
      hash = "#create";
    } else if (kind === "vanished") {
      state.artifactMode = "vanished";
      hash = "#artifact/field-notes/the-weather-archive";
    } else if (kind === "collection") {
      hash = "#favorites/anthropocene";
    }
    state.artifactModeKey = hash;
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function handleAction(el) {
    var action = el.dataset.action;
    var route = parseRoute();

    if (action === "back") {
      if (!state.origin) return;
      return go(state.origin.hash);
    }
    if (action === "seed-toggle") return toggleSeed(el.dataset.id);
    if (action === "seed-remove" || action === "typed-remove") return removeSeed(el.dataset.id);
    if (action === "seed-filter") {
      state.seedFilter = el.dataset.value;
      return render();
    }
    if (action === "template") {
      state.template = el.dataset.value;
      return render();
    }
    if (action === "dest-toggle") {
      state.destOpen = !state.destOpen;
      state.newProjectOpen = false;
      return render();
    }
    if (action === "dest-pick") {
      state.dest = el.dataset.id;
      state.pendingProject = "";
      state.lastUsed = el.dataset.id;
      state.destOpen = false;
      return render();
    }
    if (action === "dest-new") {
      state.destOpen = false;
      state.newProjectOpen = true;
      state.newProjectDraft = "";
      state.focusNewProject = true;
      return render();
    }
    if (action === "new-project") {
      state.pendingProjectForm = true;
      state.newProjectOpen = true;
      state.newProjectDraft = "";
      state.focusNewProject = true;
      if (route.name === "create") return render();
      return go("#create");
    }
    if (action === "new-project-cancel") {
      state.newProjectOpen = false;
      state.newProjectDraft = "";
      return render();
    }
    if (action === "generate") return generate();
    if (action === "retry") {
      state.failure = "";
      return generate();
    }
    if (action === "dismiss-notice") {
      state.notice = "";
      return render();
    }
    if (action === "choose-seeds") {
      state.notice = "";
      state.focusSeeds = true;
      return render();
    }
    if (action === "kind-filter") {
      state.filterKind = el.dataset.value;
      return render();
    }
    if (action === "empty-slot") {
      var project = projectById(el.dataset.project);
      state.template = el.dataset.kind;
      state.dest = el.dataset.project;
      state.pendingProject = "";
      state.lastUsed = el.dataset.project;
      state.notice = "New " + kindMeta(el.dataset.kind).label.toLowerCase() +
        " · " + (project ? project.name : "project");
      state.noticeKind = "slot";
      return go("#create");
    }
    if (action === "new-creation") return startNewCreation(el.dataset.project);
    if (action === "use-seed") return useAsSeed(el.dataset.project, el.dataset.concept);
    if (action === "save") return saveArtifact();
    if (action === "open-folder") {
      return toast("Open folder works in the app.");
    }
    if (action === "copy-path") {
      var full = "~/Documents/VanGogh/" + el.dataset.path;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(full).catch(function () {});
      }
      return toast("Copied " + full);
    }
    if (action === "reveal-path") {
      return toast("Reveal in Finder works in the app.");
    }
    if (action === "conflict-reload") {
      restoreBaseline();
      state.conflict = false;
      render();
      toast("Reloaded from disk.");
      return;
    }
    if (action === "conflict-overwrite") {
      state.conflict = false;
      if (state.dirty) {
        saveArtifact();
        render();
      } else {
        render();
        toast("The disk version is untouched.");
      }
      return;
    }
    if (action === "modal-cancel") return closeModal();
    if (action === "delete-open") {
      openModal("delete", { projectId: el.dataset.project, conceptId: el.dataset.concept });
      return;
    }
    if (action === "delete-confirm") {
      var target = state.modal && state.modal.payload;
      if (!target) return;
      var project = projectById(target.projectId);
      var concept = conceptById(project, target.conceptId);
      if (!project || !concept) return closeModal();
      project.concepts = project.concepts.filter(function (c) { return c.id !== concept.id; });
      project.modified = NOW.toISOString();
      state.modal = null;
      state.dirty = false;
      state.baseline = null;
      state.artifactKey = "";
      if (!project.concepts.length) {
        DATA.projects = DATA.projects.filter(function (p) { return p.id !== project.id; });
        if (state.dest === project.id) state.dest = "";
        if (state.lastUsed === project.id) state.lastUsed = "";
        renderModal();
        go("#projects");
        toast("Deleted “" + concept.title + "”. The empty folder is no longer listed.");
        return;
      }
      renderModal();
      go("#project/" + project.id);
      toast("Deleted “" + concept.title + "”.");
      return;
    }
    if (action === "discard-confirm") {
      restoreBaseline();
      var next = state.pendingNav;
      state.modal = null;
      state.pendingNav = null;
      renderModal();
      if (next) commitNavigation(next);
      return;
    }
    if (action === "collection-create") {
      var collection = null;
      for (var i = 0; i < DATA.collections.length; i++) {
        if (DATA.collections[i].id === el.dataset.id) collection = DATA.collections[i];
      }
      if (!collection) return;
      state.seeds = collection.items.slice(0, 5);
      state.typed = [];
      state.typedDraft = "";
      state.pendingProject = "";
      state.dest = state.lastUsed;
      state.notice = "5 of " + collection.items.length + " · " +
        (collection.items.length - 5) + " more in this collection";
      state.noticeKind = "collection";
      return go("#create");
    }
  }

  /* --------------------------------------------------------------- events */

  document.addEventListener("click", function (event) {
    var actionEl = event.target.closest("[data-action]");
    if (actionEl) {
      event.preventDefault();
      handleAction(actionEl);
      return;
    }
    var goEl = event.target.closest("[data-go]");
    if (goEl) {
      event.preventDefault();
      go(goEl.dataset.go);
      return;
    }
    var inertEl = event.target.closest("[data-inert]");
    if (inertEl) {
      event.preventDefault();
      var label = inertEl.dataset.inert;
      toast(label.charAt(0).toUpperCase() + label.slice(1) + " is not in this prototype.");
      return;
    }
    var scenarioEl = event.target.closest("[data-scenario]");
    if (scenarioEl) {
      event.preventDefault();
      runScenario(scenarioEl.dataset.scenario);
    }
  });

  document.addEventListener("submit", function (event) {
    var form = event.target;
    if (!form.dataset.form) return;
    event.preventDefault();

    if (form.dataset.form === "typed-seed") {
      var input = form.querySelector("[name='seed']");
      addTypedSeed(input ? input.value : "");
      return;
    }
    if (form.dataset.form === "create-project") {
      setPendingProject();
      return;
    }
    if (form.dataset.form === "adjust") {
      var noteEl = form.querySelector("[name='note']");
      var note = noteEl ? noteEl.value.trim() : "";
      if (!note || state.adjustBusy) return;
      state.adjustDraft = "";
      state.adjustBusy = true;
      state.adjustTarget = form.dataset.concept;
      state.adjustedAt = null;
      adjustToken += 1;
      var token = adjustToken;
      var conceptId = form.dataset.concept;
      render();
      setTimeout(function () {
        if (token !== adjustToken) return;
        var project = projectById(parseRoute().projectId);
        var concept = conceptById(project, conceptId);
        state.adjustBusy = false;
        state.adjustTarget = "";
        state.adjustedAt = { conceptId: conceptId, note: note };
        if (project && concept) {
          project.modified = NOW.toISOString();
          state.baseline = clone(concept);
          state.dirty = false;
        }
        render();
        toast("File overwritten.");
      }, 1400);
    }
  });

  document.addEventListener("input", function (event) {
    var el = event.target;
    if (el.dataset.draft === "angle") {
      state.angle = el.value;
      var railAngle = view.querySelector("[data-rail-angle]");
      if (railAngle) {
        railAngle.innerHTML = el.value.trim()
          ? "“" + esc(el.value.trim()) + "”"
          : '<span class="cg-rail-empty">None</span>';
      }
      return;
    }
    if (el.dataset.draft === "typed") {
      state.typedDraft = el.value;
      return;
    }
    if (el.dataset.draft === "adjust") {
      state.adjustDraft = el.value;
      var submit = el.form ? el.form.querySelector("[data-adjust-submit]") : null;
      if (submit) submit.disabled = !el.value.trim() || state.adjustBusy;
      return;
    }
    if (el.dataset.draft === "project") {
      state.newProjectDraft = el.value;
      return;
    }

    var field = el.closest("[data-edit-field]");
    if (field) {
      var fieldProject = projectById(field.dataset.project);
      var fieldConcept = conceptById(fieldProject, field.dataset.concept);
      if (fieldConcept) {
        var label = field.dataset.label;
        var value = field.textContent.trim();
        var found = false;
        for (var i = 0; i < fieldConcept.fields.length; i++) {
          if (fieldConcept.fields[i].label.toLowerCase() === label.toLowerCase()) {
            fieldConcept.fields[i].value = value;
            found = true;
          }
        }
        if (!found && value) fieldConcept.fields.push({ label: label, value: value });
        field.classList.remove("is-missing");
        markDirty();
      }
      return;
    }

    var prose = el.closest("[data-edit-prose]");
    if (prose) {
      var proseProject = projectById(prose.dataset.project);
      var proseConcept = conceptById(proseProject, prose.dataset.concept);
      var proseIndex = Number(prose.dataset.index);
      if (proseConcept && proseConcept.prose[proseIndex] != null) {
        proseConcept.prose[proseIndex] = prose.textContent.trim();
        markDirty();
      }
      return;
    }

    var raw = el.closest("[data-edit-raw]");
    if (raw) {
      var rawProject = projectById(raw.dataset.project);
      var rawConcept = conceptById(rawProject, raw.dataset.concept);
      if (rawConcept) {
        rawConcept.rawText = raw.textContent;
        markDirty();
      }
    }
  });

  document.addEventListener("keydown", function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      if (parseRoute().name === "artifact") {
        event.preventDefault();
        saveArtifact();
      }
      return;
    }
    if (event.key !== "Escape") return;
    if (state.modal) {
      closeModal();
    } else if (state.destOpen) {
      state.destOpen = false;
      render();
    } else if (state.newProjectOpen) {
      state.newProjectOpen = false;
      render();
    }
  });

  window.addEventListener("hashchange", function () {
    /* A dialog belongs to the screen that opened it. Any hop — sidebar, jump
       bar, browser back — closes it instead of pinning it over a new route. */
    state.modal = null;
    state.destOpen = false;
    state.newProjectOpen = false;
    window.scrollTo(0, 0);
    render();
  });
  window.addEventListener("resize", applyNarrow);

  /* Header and sidebar chrome */
  var headerSearch = document.getElementById("headerSearch");
  if (headerSearch) {
    headerSearch.addEventListener("submit", function (event) {
      event.preventDefault();
      toast("Search is not in this prototype.");
    });
  }

  var aiToggle = document.getElementById("aiToggle");
  if (aiToggle) {
    aiToggle.addEventListener("click", function () {
      var on = aiToggle.getAttribute("aria-pressed") === "true";
      aiToggle.setAttribute("aria-pressed", String(!on));
      aiToggle.title = on ? "AI recommendations off" : "AI recommendations on";
      toast(on ? "AI recommendations off." : "AI recommendations on.");
    });
  }

  var sidebarToggle = document.getElementById("sidebarToggle");
  if (sidebarToggle) {
    sidebarToggle.addEventListener("click", function () {
      var collapsed = sidebar.classList.toggle("collapsed");
      sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
      var label = collapsed ? "Expand sidebar" : "Collapse sidebar";
      sidebarToggle.setAttribute("aria-label", label);
      sidebarToggle.title = label;
    });
  }

  /* ------------------------------------------------------------------ boot */

  applyNarrow();
  if (!location.hash) history.replaceState(null, "", "#create");
  render();
})();
