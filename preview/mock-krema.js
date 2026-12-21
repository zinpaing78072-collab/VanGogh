/* Preview mock bridge — a stand-in for Krema's window.krema.
 *
 * Loaded as a classic script in <head>, before the module bundle, so the seam
 * is filled before the app asks for it. Nothing under src/main/java or the
 * app's own JS changes for this to work: the page has exactly one shell seam,
 * invoke() + on().
 *
 * Implements the real contracts, not simplified ones:
 *   invoke("request<Form>", { kind, query, refresh })  → generation (kicks off a fetch)
 *   invoke("poll<Form>Data", { generation })  → { status, items?, error? }
 *   invoke("poll<Form>Art", {})               → remaining posters, −1 when done
 *   invoke("requestSongDetail", { id })       → song-detail generation
 *   invoke("pollSongDetail", { generation })  → { status, detail?, error? }
 *   invoke("pollSongDetailArt", {})           → remaining song art, −1 when done
 *   invoke("pollSongDetailLyrics", {})        → { status, error, lines, timed }
 *   invoke("requestMovieDetail", { id })      → movie-detail generation
 *   invoke("pollMovieDetail", { generation }) → { status, detail?, error? }
 *   invoke("pollMovieDetailArt", {})          → remaining detail art, −1 when done
 *   invoke("requestBookDetail", { workKey })  → book-detail generation
 *   invoke("pollBookDetail", { generation })  → { status, detail?, error? }
 *   invoke("pollBookDetailArt", {})           → remaining book art, −1 when done
 *   invoke("requestGameDetail", { id })       → game-detail generation
 *   invoke("pollGameDetail", { generation })  → { status, detail?, error? }
 *   invoke("pollGameDetailArt", {})           → remaining game art, −1 when done
 *   invoke("loadLlmSettings", {})             → { status, baseUrl, model, …, hasApiKey }
 *   invoke("saveLlmSettings", { … })          → the stored values, never the key
 *   invoke("loadTheme", {})                   → { status, theme, themes }
 *   invoke("saveTheme", { theme })            → the stored id + the theme list
 *   invoke("loadLibrary", {})                 → { status, error, items }
 *   invoke("refreshLibraryArt", {})           → images to stream, −1 when none
 *   invoke("pollLibraryArt", {})              → remaining images, −1 when done
 *   invoke("saveLibraryItem", { …item })      → the whole library
 *   invoke("removeLibraryItem", { key })      → the whole library
 *   invoke("saveCollection", { …draft })      → the whole page (lists + shelves)
 *   invoke("deleteCollection", { id })        → the whole page
 *   invoke("setCollectionMember", { … })      → the whole page
 *   invoke("loadAccount", {})                 → { status, error, account, notice }
 *   invoke("saveProfile", { name, username, email, photo, banner }) → AccountReply
 *   invoke("requestSignUp", { email, password, name }) → generation
 *   invoke("requestResendSignUpCode", {})     → generation
 *   invoke("requestConfirmSignUp", { code })  → generation
 *   invoke("pollSignUp", { generation })      → the gate reply; "pending" while
 *                                               the worker has not parked yet
 *   invoke("loadLocalGames", {})              → { status, error, games }
 *   invoke("addLocalGame", { …draft })        → the whole local index
 *   invoke("addLocalGameFolder", { path })    → the whole local index
 *   invoke("linkLocalGameFolder", { key, path }) → the whole local index
 *   invoke("removeLocalGame", { key })        → the whole local index
 *   invoke("playLocalGame", { key })          → { status, error } (never launches)
 *   invoke("loadLocalMovies", {})             → { status, error, baseUrl, movies }
 *   invoke("addLocalMovie", { key, title })   → the whole local index
 *   invoke("addLocalMovieFile", { path })     → the whole local index
 *   invoke("addLocalMovieFolder", { path, kind }) → the whole local index
 *   invoke("linkLocalMovie", { key, path, kind }) → the whole local index
 *   invoke("removeLocalMovie", { key })       → the whole local index
 *   invoke("loadLocalMovieFiles", { key })    → { status, files, movies }
 *   invoke("selectLocalMovieFile", { … })     → { status, files, movies }
 *   invoke("saveLocalMovieProgress", { … })   → the whole local index
 *   invoke("refreshLocalMoviePosters", {})    → poster count, or -1
 *   invoke("pollLocalMoviePosters", {})       → one drain step, or -1
 *   invoke("loadLocalMovieEpisodes", { key }) → { status, episodes, movies }
 *   invoke("setLocalMovieKind", { … })        → { status, episodes, movies }
 *   invoke("addLocalMovieEpisodes", { … })    → { status, episodes, movies }
 *   invoke("selectLocalMovieEpisode", { … })  → { status, episodes, movies }
 *   invoke("saveLocalMovieEpisodeProgress", { … }) → { status, episodes, movies }
 *   invoke("resolveLocalMovieDrop", { … })    → { status, path }
 *   invoke("loadSavedSearches", {})           → { status, error, entries }
 *   invoke("saveSavedSearch", { …draft })     → the whole list, or "duplicate"
 *   invoke("loadProjects", {})                 → { status, root, defaultRoot, projects }
 *   invoke("requestCreate", { …draft })        → generation (kicks off a run)
 *   invoke("pollCreate", { generation })       → { status, concept?, error? }
 *   invoke("requestAdjust", { path, note })    → generation (rewrites in place)
 *   invoke("pollAdjust", { generation })       → { status, concept?, error? }
 *   invoke("loadConcept", { path })            → { status, concept?, error? }
 *   invoke("saveConcept", { …draft })          → { status, concept?, error? }
 *   invoke("deleteConcept", { path })          → { status, path }
 *   invoke("revealConcept", { path })          → { status, path } (never reveals)
 *   on("<artEvent>", handler)                 → { payload: { id, dataUri }, timestamp }
 *   on("movieDetailArt", handler)             → { payload: { slot, dataUri }, timestamp }
 *   on("musicDetailArt", handler)             → { payload: { slot, dataUri }, timestamp }
 *   on("gameDetailArt", handler)              → { payload: { slot, dataUri }, timestamp }
 *   on("libraryArt", handler)                 → { payload: { id, dataUri }, timestamp }
 *
 * Because pacing stays pending→done like the real drains, the skeleton cards
 * and the staggered artwork stream are both exercised, which is the whole
 * point: those states are otherwise impossible to inspect on demand.
 *
 * Scenarios, via ?scenario=:
 *   (none)          trending results, ~3 polls of skeleton, artwork streams in
 *   slow            40 pending polls (~4s of skeletons)
 *   empty           a done reply with zero items (the empty state)
 *   error           an error reply (the red error state)
 *   errorafterfirst the first request succeeds, later ones error (a failed refresh)
 *   noposters       done, artwork never arrives (every card shows its placeholder)
 *   signup          first run: the gate opens on the signup form
 *   verify          the same first-run signup as `signup`; kept so a human's
 *                   preview URL stays stable (the code screen is only reached by
 *                   submitting the form, which mails the code)
 *   signuperror     the signup form's mail send fails (no mail.conf configured)
 *   signin          claimed profile with no session: the gate opens on the
 *                   sign-in form and accepts the one password below
 *   profileerror    the profile editor's saveProfile is refused by the backend
 *
 * The four gate scenarios are independent of the content ones: every other
 * scenario (including the default) stays signed in as the fixture account, so
 * a content check keeps its shell. The page can only reach the code screen
 * through `requestSignUp` — no launch reply opens it directly — so the signup
 * flows start on the signup form, and the sign-in flow on `signin`.
 *
 * ?theme=<id> starts the mock with that theme stored, so either skin can be
 * inspected without clicking through Settings (unknown ids fall back to starry,
 * exactly like ThemeConfig.read).
 */
(function () {
    "use strict";

    // A real bridge present means a real shell; never shadow it.
    if (window.krema && typeof window.krema.invoke === "function") {
        return;
    }

    var fixtures = window.__previewFixtures;
    if (!fixtures) {
        console.error("[preview] fixtures.js did not load before mock-krema.js");
        return;
    }

    var scenario = new URLSearchParams(location.search).get("scenario") || "trending";

    var FORM_BY_REQUEST = {
        requestMovies: "movie",
        requestGames: "game",
        requestMusic: "music",
        requestGeniusMusic: "music",
        requestBooks: "book"
    };
    var FORM_BY_DATA = {
        pollMovieData: "movie",
        pollGameData: "game",
        pollMusicData: "music",
        pollGeniusMusicData: "music",
        pollBookData: "book"
    };
    var FORM_BY_ART = {
        pollMoviePosters: "movie",
        pollGamePosters: "game",
        pollMusicPosters: "music",
        pollGeniusMusicPosters: "music",
        pollBookCovers: "book"
    };
    // The re-arm is the same drain retried: the mock answers with what is still
    // queued, exactly like the Java side (which re-fetches only its misses).
    var FORM_BY_ART_REFRESH = {
        refreshMoviePosters: "movie",
        refreshGamePosters: "game",
        refreshGeniusMusicPosters: "music",
        refreshBookCovers: "book"
    };
    var EVENT_BY_FORM = {
        movie: "poster",
        game: "gamePoster",
        music: "musicPoster",
        book: "bookCover"
    };
    var ID_FIELD = { movie: "id", game: "id", music: "id", book: "workKey" };

    // Real local artwork for movies (they exist under movie-page/posters/).
    // 278 is deliberately absent so the placeholder path stays visible.
    var MOVIE_ART = {
        "27205": "posters/inception.jpg",
        "155": "posters/dark_knight.jpg",
        "157336": "posters/interstellar.jpg",
        "680": "posters/pulp_fiction.jpg",
        "238": "posters/godfather.jpg"
    };

    var handlers = {};
    // The last request overall, for stats() and the single-form browse checks.
    var active = { gen: 0, form: "movie", kind: "trending", query: "", refresh: false };
    // One live request per form: Home fires four in parallel, and one form's
    // load must not supersede another's.
    var byForm = { movie: null, music: null, book: null, game: null };
    var polls = {};       // generation → data-poll ticks
    var delivered = {};   // generation → items a done reply handed over
    var artQueue = {};    // generation → remaining { id, dataUri }
    var emitted = {};     // generation → artwork events sent
    var status = {};      // generation → "pending" | "done" | "error"
    var artDone = {};     // generation → the artwork drain reported −1

    // Detail has its own generation counter, like the real controller: opening
    // a song must not supersede the browse request (or its artwork stream).
    // The hero art streams through musicDetailArt after the detail is delivered.
    var detail = {
        gen: 0,
        polls: 0,
        status: "idle",
        id: null,
        value: null,
        delivered: false,
        artQueue: null,
        artEmitted: 0,
        artDone: false,
        lyricsPolls: 0,
        lyrics: null
    };

    // Movie detail is its own pair too (poster, headshots, stills and similar
    // posters stream as data URIs through the movieDetailArt event).
    var movieDetail = {
        gen: 0,
        polls: 0,
        status: "idle",
        id: null,
        value: null,
        delivered: false,
        artQueue: null,
        artEmitted: 0,
        artDone: false
    };

    // Book detail is its own pair too (work cover, author photo, edition
    // covers and similar covers stream as data URIs through bookDetailArt).
    var bookDetail = {
        gen: 0,
        polls: 0,
        status: "idle",
        workKey: null,
        value: null,
        delivered: false,
        artQueue: null,
        artEmitted: 0,
        artDone: false
    };

    // Game detail is its own pair too (boxart, fanart, stills and related
    // boxarts stream as data URIs through gameDetailArt).
    var gameDetail = {
        gen: 0,
        polls: 0,
        status: "idle",
        id: null,
        value: null,
        delivered: false,
        artQueue: null,
        artEmitted: 0,
        artDone: false
    };

    // Settings: an in-memory stand-in for ~/.van-gogh/llm.conf, with the same
    // contract as SettingsController — the key never comes back out, and a
    // blank key on save keeps the stored one.
    var llm = {
        baseUrl: "https://api.groq.com/openai/v1",
        model: "llama-3.3-70b-versatile",
        timeoutSeconds: 30,
        titles: 10,
        temperature: 0.7,
        apiKey: null,
        loads: 0,
        saves: 0
    };
    var LLM_CONFIG_PATH = "~/.van-gogh/llm.conf";

    // Theme: one stored id, and the same registry ThemeConfig.KNOWN holds in
    // Java — one row per skin. The page renders its chips from this reply, so
    // the mock must not invent a second list either.
    var THEMES = [
        { id: "starry", label: "Starry Night" },
        { id: "liquidneon", label: "Liquid Neon" },
        { id: "darkplatinum", label: "Dark Platinum" },
        { id: "starryalt", label: "Starry Night Alt" },
        { id: "liquidneonalt", label: "Liquid Neon Alt" },
        { id: "darkplatinumalt", label: "Dark Platinum Alt" }
    ];
    var theme = {
        id: new URLSearchParams(location.search).get("theme") || "starry",
        loads: 0,
        saves: 0
    };
    if (!THEMES.some(function (t) { return t.id === theme.id; })) {
        theme.id = "starry";
    }
    var THEME_CONFIG_PATH = "~/.van-gogh/theme.conf";

    // Per-theme backdrop tuning, mirroring BackdropConfig: defaults are not
    // stored, so the map holds only themes the user has adjusted.
    var backdrop = {
        tunings: {},
        saves: 0
    };
    var BACKDROP_CONFIG_PATH = "~/.van-gogh/backdrop.conf";

    // ---------------------------------------------------------------- artwork

    function initialsOf(title) {
        var words = String(title || "?").split(/\s+/).filter(Boolean);
        return words.slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join("") || "?";
    }

    // Generated cover so every generated card is visually distinct — a card
    // grid of identical grey boxes tells you nothing about layout.
    function svgCover(title, w, h, hue) {
        var mark = initialsOf(title).replace(/[<&>"]/g, "");
        var svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '">' +
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="hsl(' + hue + ',42%,22%)"/>' +
            '<stop offset="1" stop-color="hsl(' + ((hue + 42) % 360) + ',52%,42%)"/>' +
            "</linearGradient></defs>" +
            '<rect width="' + w + '" height="' + h + '" fill="url(#g)"/>' +
            '<circle cx="' + (w * 0.78) + '" cy="' + (h * 0.22) + '" r="' + (w * 0.16) + '" fill="rgba(255,255,255,0.12)"/>' +
            '<circle cx="' + (w * 0.2) + '" cy="' + (h * 0.62) + '" r="' + (w * 0.05) + '" fill="rgba(255,255,255,0.18)"/>' +
            '<text x="50%" y="52%" text-anchor="middle" dominant-baseline="middle" ' +
            'font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="' + Math.round(w * 0.3) + '" ' +
            'font-weight="700" fill="rgba(255,255,255,0.82)">' + mark + "</text>" +
            "</svg>";
        return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    }

    function hueOf(id) {
        var hash = 0;
        var s = String(id || "");
        for (var i = 0; i < s.length; i++) {
            hash = (hash * 31 + s.charCodeAt(i)) % 360;
        }
        return hash;
    }

    function artFor(form, item) {
        if (form === "movie") {
            return MOVIE_ART[String(item.id)] || null;   // null → placeholder stays
        }
        var title = item.title || item.game_title || "";
        var id = item[ID_FIELD[form]];
        var square = form === "music";
        return svgCover(title, square ? 300 : 300, square ? 300 : 450, hueOf(id));
    }

    // ------------------------------------------------------------------ reply

    function itemsFor(form, kind, query) {
        var list = fixtures[form] || [];
        if (kind !== "search") {
            return list;
        }
        var q = String(query || "").trim().toLowerCase();
        if (q === "") {
            return list;
        }
        return list.filter(function (item) {
            var title = String(item.title || item.game_title || "").toLowerCase();
            return title.indexOf(q) !== -1;
        });
    }

    // The real browse records carry the source artwork URL (`posterUrl` on
    // films, songs and games, `coverUrl` on books). The fixtures keep the card
    // text only, so the reply adds the same field the Java records have — a
    // card saved from the grid stores that URL in My Lists.
    function withArtUrl(form, item) {
        var copy = {};
        Object.keys(item).forEach(function (key) { copy[key] = item[key]; });
        var field = form === "book" ? "coverUrl" : "posterUrl";
        if (!copy[field]) {
            copy[field] = artFor(form, item) || "";
        }
        return copy;
    }

    function emit(eventName, payload) {
        var hs = handlers[eventName];
        if (!hs) {
            return;
        }
        var data = { payload: payload, timestamp: Date.now() };
        hs.slice().forEach(function (h) {
            try {
                h(data);
            } catch (e) {
                console.error("[preview] artwork handler failed", e);
            }
        });
    }

    function buildArtQueue(generation, form) {
        var items = delivered[generation] || [];
        return items
            .map(function (item) {
                return { id: item[ID_FIELD[form]], dataUri: artFor(form, item) };
            })
            .filter(function (entry) {
                return entry.id != null && entry.dataUri;
            });
    }

    // ---------------------------------------------------------------- bridge

    function request(form, args) {
        var next = {
            gen: active.gen + 1,
            form: form,
            kind: (args && args.kind) || "trending",
            query: (args && args.query) || "",
            refresh: !!(args && args.refresh)
        };
        active = next;
        byForm[form] = next;
        polls[next.gen] = 0;
        emitted[next.gen] = 0;
        artQueue[next.gen] = null;
        status[next.gen] = "pending";
        artDone[next.gen] = false;
        console.log("[preview] " + form + " request gen=" + next.gen +
            " kind=" + next.kind + " refresh=" + next.refresh + " scenario=" + scenario);
        return next.gen;
    }

    function pollData(form, args) {
        var generation = args && args.generation;
        var current = byForm[form];
        if (!current || generation !== current.gen) {
            return { status: "superseded" };
        }

        polls[generation] = (polls[generation] || 0) + 1;
        var ticks = scenario === "slow" ? 40 : 3;
        if (polls[generation] <= ticks) {
            return { status: "pending" };
        }

        if (scenario === "error" || (scenario === "errorafterfirst" && generation > 1)) {
            status[generation] = "error";
            return {
                status: "error",
                error: "Simulated fetch failure (scenario=" + scenario + ")."
            };
        }

        var items = scenario === "empty" ? [] : itemsFor(form, current.kind, current.query)
            .map(function (item) { return withArtUrl(form, item); });
        delivered[generation] = items;
        status[generation] = "done";
        console.log("[preview] " + form + " done gen=" + generation + " items=" + items.length);
        return { status: "done", items: items };
    }

    function pollArt(form) {
        var current = byForm[form];
        var generation = current && current.gen;
        if (!generation || !delivered[generation] || scenario === "noposters") {
            if (generation) artDone[generation] = true;
            return -1;
        }
        return drainArtQueue(generation, form);
    }

    /**
     * Re-arm for a form. The fixtures' unfetchable card (movie 278) has no
     * artwork URL, so there is nothing to retry: answer with what the first
     * stream still owes, so the page drains it instead of skipping the poll.
     */
    function refreshArtMock(form) {
        var current = byForm[form];
        var generation = current && current.gen;
        if (!generation || !delivered[generation] || scenario === "noposters") {
            return -1;
        }
        if (artQueue[generation] !== null) {
            return artQueue[generation].length === 0 ? -1 : artQueue[generation].length;
        }
        var queue = buildArtQueue(generation, form);
        artQueue[generation] = queue;
        return queue.length === 0 ? -1 : queue.length;
    }

    function drainArtQueue(generation, form) {
        if (artQueue[generation] === null) {
            artQueue[generation] = buildArtQueue(generation, form);
        }

        // Two per drain call, like a network stream landing in bursts.
        var batch = artQueue[generation].splice(0, 2);
        batch.forEach(function (entry) {
            emitted[generation] = (emitted[generation] || 0) + 1;
            emit(EVENT_BY_FORM[form], { id: entry.id, dataUri: entry.dataUri });
        });

        if (artQueue[generation].length === 0) {
            artDone[generation] = true;
            return -1;
        }
        return artQueue[generation].length;
    }

    // ----------------------------------------------------------- song detail

    function detailFor(id) {
        var list = fixtures.music || [];
        var item = list.filter(function (x) { return String(x.id) === String(id); })[0] || list[0];
        if (!item) {
            return null;
        }
        var dummy = fixtures.songDetail || {};
        var related = list
            .filter(function (x) { return x.id !== item.id; })
            .slice(0, 5)
            .map(function (x, i) {
                return {
                    id: x.id,
                    title: x.title,
                    artist: x.artist || "Unknown Artist",
                    relation: i % 2 ? "Remix" : "Cover",
                    // A real over-the-wire URL (served by the preview server),
                    // not a data URI: the detail's related thumbnails are the
                    // one artwork painted straight from a URL, and a hidden,
                    // lazy image would never start its fetch.
                    posterUrl: "posters/forrest_gump.jpg",
                    durationSeconds: 180 + i * 13
                };
            });
        var stats = dummy.stats || {};
        return {
            id: item.id,
            title: item.title,
            artist: item.artist || "Unknown Artist",
            album: item.title + " (Preview Album)",
            releaseDate: String(item.year) + "-01-01",
            releaseDateDisplay: "January 1, " + item.year,
            year: item.year,
            writers: dummy.writers || [],
            producers: dummy.producers || [],
            featuredArtists: [],
            geniusUrl: "https://genius.com",
            pageviews: 2364330,
            lyricsState: "complete",
            artUrl: "",
            durationSeconds: dummy.durationSeconds || 252,
            audioUrl: dummy.audioUrl || "",
            related: related,

            language: dummy.language || "",
            translationCount: dummy.translationCount || 0,
            relationshipsIndexUrl: "https://genius.com/albums/preview/relationships",
            credits: dummy.credits || [],
            media: dummy.media || [],
            artPrimaryColor: "#b98d55",
            artSecondaryColor: "#744a19",
            artTextColor: "#fff",

            about: dummy.about || "",
            albumUrl: "https://genius.com/albums/preview",
            albumCoverUrl: svgCover("Album", 64, 64, 40),
            artistImageUrl: svgCover("Artist", 64, 64, 200),
            artistUrl: "https://genius.com/artists/preview",
            artistVerified: true,
            recordingLocation: dummy.recordingLocation || "",
            contributors: stats.contributors || 0,
            transcribers: stats.transcribers || 0,
            acceptedAnnotations: stats.acceptedAnnotations || 0,
            annotationCount: stats.annotationCount || 0,
            pyongsCount: stats.pyongsCount || 0
        };
    }

    function requestDetail(args) {
        detail = {
            gen: detail.gen + 1,
            polls: 0,
            status: "pending",
            id: (args && args.id) || null,
            value: null,
            delivered: false,
            artQueue: null,
            artEmitted: 0,
            artDone: false,
            lyricsPolls: 0,
            lyrics: null
        };
        console.log("[preview] song detail request gen=" + detail.gen + " id=" + detail.id);
        return detail.gen;
    }

    function pollDetail(args) {
        var generation = args && args.generation;
        if (generation !== detail.gen) {
            return { generation: generation, status: "superseded", detail: null };
        }
        detail.polls += 1;
        var ticks = scenario === "slow" ? 20 : 2;
        if (detail.polls <= ticks) {
            return { generation: generation, status: "pending", detail: null };
        }
        if (scenario === "error") {
            detail.status = "error";
            return { generation: generation, status: "error", error: "Simulated song fetch failure (scenario=error).", detail: null };
        }
        var song = detailFor(detail.id);
        if (!song) {
            detail.status = "error";
            return { generation: generation, status: "error", error: "No song fixture for id " + detail.id, detail: null };
        }
        detail.status = "done";
        detail.value = song;
        detail.delivered = true;
        console.log("[preview] song detail done gen=" + generation + " title=" + song.title);
        return {
            generation: generation,
            status: "done",
            detail: song
        };
    }

    function pollSongDetailArt() {
        if (!detail.delivered || !detail.value || scenario === "noposters") {
            detail.artDone = true;
            return -1;
        }
        if (detail.artQueue === null) {
            detail.artQueue = [{
                slot: "art",
                dataUri: svgCover(detail.value.title, 600, 600, hueOf(detail.value.id))
            }];
        }

        var batch = detail.artQueue.splice(0, 2);
        batch.forEach(function (entry) {
            detail.artEmitted += 1;
            emit("musicDetailArt", { slot: entry.slot, dataUri: entry.dataUri });
        });

        if (detail.artQueue.length === 0) {
            detail.artDone = true;
            return -1;
        }
        return detail.artQueue.length;
    }

    /* LRCLIB's answer, idempotent like the real controller: the once-resolved
     * reply keeps answering, so a page that comes back still paints lyrics. */
    var SONG_LYRICS = [
        { time: "0:12", text: "Starlight on the water, city lights below," },
        { time: "0:20", text: "we were only passing through the afterglow." },
        { time: "0:28", text: "Every quiet corner keeps a little flame," },
        { time: "0:36", text: "every open window calls me by my name." },
        { time: "0:46", text: "Hold the night a little longer," },
        { time: "0:54", text: "let the morning wait its turn." },
        { time: "1:02", text: "We are made of borrowed light and slow-burning embers," },
        { time: "1:12", text: "painted in the colours that the sky remembers." }
    ];

    function pollSongDetailLyrics() {
        if (!detail.delivered || !detail.value) {
            return { status: "pending", error: null, lines: [], timed: false };
        }
        if (detail.lyrics) {
            return detail.lyrics;
        }
        detail.lyricsPolls += 1;
        if (detail.lyricsPolls <= (scenario === "slow" ? 20 : 1)) {
            return { status: "pending", error: null, lines: [], timed: false };
        }
        if (scenario === "error") {
            detail.lyrics = { status: "error", error: "Simulated lyrics lookup failure (scenario=error).", lines: [], timed: false };
        } else if (scenario === "nolyrics") {
            detail.lyrics = { status: "notfound", error: null, lines: [], timed: false };
        } else {
            detail.lyrics = { status: "found", error: null, lines: SONG_LYRICS, timed: true };
        }
        console.log("[preview] song lyrics " + detail.lyrics.status + " gen=" + detail.gen);
        return detail.lyrics;
    }

// ------------------------------------------------------------------ create
    // Concepts live under <Documents>/VanGogh/<Project>/<kind-folder>/. The mock
    // keeps the same shape in memory so the page can run its real save, delete
    // and drain paths without touching a file.

    var CREATE_FIELDS = {
        world: ["Rule one", "Rule two", "Rule three", "Tension", "Key place"],
        faction: ["Creed", "Method", "Leverage", "Weakness"],
        character: ["Role", "Want", "Need", "Wound", "Voice"],
        storyline: ["Premise", "Beat 1", "Beat 2", "Beat 3", "Beat 4", "Beat 5", "Turn"],
        conflict: ["Sides", "Stakes", "Flashpoint"]
    };
    var CREATE_FOLDERS = {
        world: "worlds", faction: "factions", character: "characters",
        storyline: "storylines", conflict: "conflicts"
    };
    var createDefaultRoot = "~/Documents/VanGogh";
    var createRoot = createDefaultRoot;
    var createGeneration = 0;
    var createSlot = null;
    var adjustGeneration = 0;
    var adjustSlot = null;

    function createSlug(text) {
        return String(text || "untitled").toLowerCase()
            .replace(/['\u2019]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "untitled";
    }

    function createSummary(concept) {
        return {
            path: concept.path,
            kind: concept.kind,
            title: concept.title,
            excerpt: concept.prose[0] || "",
            fieldCount: concept.fields.length,
            created: concept.created,
            modified: concept.modified
        };
    }

    function makeCreateConcept(project, kind, title, fields, prose, seeds, angle) {
        var folder = CREATE_FOLDERS[kind] || "concepts";
        var slug = createSlug(title);
        var now = new Date().toISOString();
        return {
            path: project + "/" + folder + "/" + slug + ".md",
            project: project,
            kind: kind,
            title: title,
            fields: fields,
            prose: prose,
            raw: "",
            seeds: seeds || [],
            angle: angle || "",
            created: now,
            modified: Date.now()
        };
    }

    var createProjects = [
        {
            name: "Field Notes",
            modified: Date.now() - 3600000,
            concepts: [
                makeCreateConcept("Field Notes", "character", "Mira Voss, the Water Auditor",
                    [
                        { label: "Role", value: "Keeper of the city's ration ledger." },
                        { label: "Want", value: "To keep the numbers honest." },
                        { label: "Need", value: "To admit the ledger is a lie." },
                        { label: "Wound", value: "Her mother's name was struck from it." },
                        { label: "Voice", value: "Precise, dry, apologises for arithmetic." }
                    ],
                    ["Mira has spent nineteen years checking a river against a book.",
                        "She keeps her mother's page folded inside the cover."],
                    ["Dune"], "Keep it dry"),
                makeCreateConcept("Field Notes", "world", "The Receipt River",
                    [
                        { label: "Rule one", value: "Water is currency." },
                        { label: "Rule two", value: "Every drop is signed for." },
                        { label: "Rule three", value: "The archive is underwater." },
                        { label: "Tension", value: "The pumps are failing." },
                        { label: "Key place", value: "A drowned station." }
                    ],
                    ["The city floats on a river of receipts.",
                        "Nobody remembers who signed the first one."],
                    ["Inception"], "")
            ]
        }
    ];

    function conceptRootReply() {
        return {
            status: "ok",
            error: null,
            root: createRoot,
            defaultRoot: createDefaultRoot
        };
    }

    function createFind(path) {
        for (var i = 0; i < createProjects.length; i++) {
            var project = createProjects[i];
            for (var j = 0; j < project.concepts.length; j++) {
                if (project.concepts[j].path === path) {
                    return { project: project, concept: project.concepts[j] };
                }
            }
        }
        return null;
    }

    function cloneCreateConcept(concept) {
        return JSON.parse(JSON.stringify(concept));
    }

    function projectsReply() {
        return {
            status: "ok",
            error: null,
            root: createRoot,
            defaultRoot: createDefaultRoot,
            projects: createProjects.map(function (project) {
                return {
                    name: project.name,
                    modified: project.modified,
                    concepts: project.concepts.map(createSummary)
                };
            })
        };
    }

    function createProjectFor(destination, existing) {
        var name = String(destination || "").trim() || "Untitled Project";
        if (existing) {
            for (var i = 0; i < createProjects.length; i++) {
                if (createProjects[i].name === name) return createProjects[i];
            }
        }
        var base = name;
        var candidate = base;
        var n = 2;
        while (createProjects.some(function (project) { return project.name === candidate; })) {
            candidate = base + " (" + n + ")";
            n += 1;
        }
        var project = { name: candidate, modified: Date.now(), concepts: [] };
        createProjects.push(project);
        return project;
    }

    function requestCreateMock(args) {
        createGeneration += 1;
        createSlot = {
            generation: createGeneration,
            polls: 0,
            draft: args || {},
            concept: null
        };
        console.log("[preview] create request gen=" + createGeneration);
        return createGeneration;
    }

    function pollCreateMock(args) {
        var generation = args && args.generation;
        if (!createSlot || generation !== createSlot.generation) {
            if (generation !== createGeneration) {
                return { generation: generation, status: "superseded", error: null, concept: null };
            }
            return { generation: generation, status: "pending", error: null, concept: null };
        }
        createSlot.polls += 1;
        if (createSlot.polls < 2) {
            return { generation: generation, status: "pending", error: null, concept: null };
        }
        if (!createSlot.concept) {
            var draft = createSlot.draft;
            var kind = draft.kind || "character";
            var labels = CREATE_FIELDS[kind] || CREATE_FIELDS.character;
            var seed = (draft.seeds && draft.seeds[0] && draft.seeds[0].title) || "the seed";
            var title = "Untitled " + kind.charAt(0).toUpperCase() + kind.slice(1);
            var project = createProjectFor(draft.destination, draft.existingProject);
            var fields = labels.map(function (label) {
                return { label: label, value: label + " drawn from " + seed + "." };
            });
            var concept = makeCreateConcept(project.name, kind, title, fields,
                ["A first paragraph shaped by " + seed + ".",
                    "A second paragraph that turns the tension once."],
                (draft.seeds || []).map(function (entry) { return entry.title; }),
                draft.angle || "");
            project.concepts.unshift(concept);
            project.modified = concept.modified;
            createSlot.concept = concept;
        }
        return {
            generation: generation,
            status: "done",
            error: null,
            concept: cloneCreateConcept(createSlot.concept)
        };
    }

    function requestAdjustMock(args) {
        adjustGeneration += 1;
        adjustSlot = {
            generation: adjustGeneration,
            polls: 0,
            path: args && args.path,
            note: args && args.note
        };
        console.log("[preview] adjust request gen=" + adjustGeneration);
        return adjustGeneration;
    }

    function pollAdjustMock(args) {
        var generation = args && args.generation;
        if (!adjustSlot || generation !== adjustSlot.generation) {
            if (generation !== adjustGeneration) {
                return { generation: generation, status: "superseded", error: null, concept: null };
            }
            return { generation: generation, status: "pending", error: null, concept: null };
        }
        adjustSlot.polls += 1;
        if (adjustSlot.polls < 2) {
            return { generation: generation, status: "pending", error: null, concept: null };
        }
        var found = createFind(adjustSlot.path);
        if (!found) {
            return { generation: generation, status: "error", error: "That file is no longer here.", concept: null };
        }
        var concept = found.concept;
        concept.prose = concept.prose.length ? concept.prose.slice() : [""];
        concept.prose[0] = concept.prose[0] + " (" + adjustSlot.note + ")";
        concept.modified = Date.now();
        found.project.modified = concept.modified;
        return {
            generation: generation,
            status: "done",
            error: null,
            concept: cloneCreateConcept(concept)
        };
    }

    function loadConceptMock(args) {
        var found = createFind(args && args.path);
        if (!found) {
            return { status: "vanished", error: "This file is no longer here.", concept: null };
        }
        return { status: "ok", error: null, concept: cloneCreateConcept(found.concept) };
    }

    function saveConceptMock(args) {
        var draft = args || {};
        var found = createFind(draft.path);
        if (!found) {
            return { status: "vanished", error: "This file is no longer here.", concept: null };
        }
        var concept = found.concept;
        concept.title = String(draft.title || concept.title);
        concept.fields = (draft.fields || []).map(function (field) {
            return { label: field.label, value: field.value };
        });
        concept.prose = (draft.prose || []).slice();
        concept.raw = String(draft.raw || "");
        concept.modified = Date.now();
        found.project.modified = concept.modified;
        return { status: "ok", error: null, concept: cloneCreateConcept(concept) };
    }

    function deleteConceptMock(args) {
        var path = args && args.path;
        var found = createFind(path);
        if (!found) {
            return { status: "vanished", error: "This file is no longer here.", path: path };
        }
        found.project.concepts = found.project.concepts.filter(function (concept) {
            return concept.path !== path;
        });
        found.project.modified = Date.now();
        if (found.project.concepts.length === 0) {
            createProjects = createProjects.filter(function (project) {
                return project.name !== found.project.name;
            });
        }
        return { status: "ok", error: null, path: path };
    }

    // ----------------------------------------------------------- movie detail

    function movieDetailFor(id) {
        var list = fixtures.movie || [];
        var item = list.filter(function (x) { return String(x.id) === String(id); })[0] || list[0];
        if (!item) {
            return null;
        }
        var dummy = fixtures.movieDetail || {};
        var others = list
            .filter(function (x) { return String(x.id) !== String(item.id); })
            .slice(0, 5);

        return {
            id: Number(item.id),
            title: item.title,
            tagline: dummy.tagline || "",
            overview: item.overview || "",
            releaseDate: String(item.year) + "-07-16",
            year: Number(item.year) || 0,
            runtimeMinutes: dummy.runtimeMinutes || 0,
            certification: dummy.certification || "",
            rating: Number(item.rating) || 0,
            voteCount: 2340000,
            genres: item.genre ? [item.genre] : [],
            keywords: dummy.keywords || [],
            posterUrl: "https://image.tmdb.org/t/p/w500/" + item.id + "-poster.jpg",
            tmdbUrl: "https://www.themoviedb.org/movie/" + item.id,
            trailerUrl: "https://www.youtube.com/watch?v=preview",
            facts: dummy.facts || [],
            cast: (dummy.cast || []).map(function (c) {
                return {
                    name: c.name,
                    role: c.role || "",
                    crew: !!c.crew,
                    imageUrl: "https://image.tmdb.org/t/p/w500/cast-" + c.name.replace(/\s+/g, "-") + ".jpg"
                };
            }),
            stills: (dummy.stills || []).map(function (s, i) {
                return {
                    caption: s.caption || "",
                    imageUrl: "https://image.tmdb.org/t/p/w500/still-" + i + ".jpg"
                };
            }),
            similar: others.map(function (x) {
                return {
                    movie: {
                        id: Number(x.id),
                        title: x.title,
                        year: x.year,
                        rating: x.rating,
                        genre: x.genre || "",
                        overview: x.overview || "",
                        posterUrl: ""
                    },
                    posterUrl: "https://image.tmdb.org/t/p/w500/similar-" + x.id + ".jpg"
                };
            })
        };
    }

    // One generated image per slot, keyed exactly like the controller's refs:
    // poster, cast:<i>, still:<i>, similar:<id>.
    function buildMovieArtQueue(value) {
        var entries = [];
        if (value.posterUrl) {
            entries.push({
                slot: "poster",
                dataUri: svgCover(value.title, 500, 750, hueOf(value.id))
            });
        }
        (value.cast || []).forEach(function (credit, i) {
            if (credit.imageUrl) {
                entries.push({
                    slot: "cast:" + i,
                    dataUri: svgCover(credit.name, 300, 450, hueOf(credit.name))
                });
            }
        });
        (value.stills || []).forEach(function (still, i) {
            if (still.imageUrl) {
                entries.push({
                    slot: "still:" + i,
                    dataUri: svgCover(still.caption || value.title, 640, 400, hueOf("still" + i))
                });
            }
        });
        (value.similar || []).forEach(function (entry) {
            if (entry.posterUrl) {
                entries.push({
                    slot: "similar:" + entry.movie.id,
                    dataUri: svgCover(entry.movie.title, 300, 450, hueOf(entry.movie.id))
                });
            }
        });
        return entries;
    }

    function requestMovieDetail(args) {
        movieDetail = {
            gen: movieDetail.gen + 1,
            polls: 0,
            status: "pending",
            id: (args && args.id) || null,
            value: null,
            delivered: false,
            artQueue: null,
            artEmitted: 0,
            artDone: false
        };
        console.log("[preview] movie detail request gen=" + movieDetail.gen +
            " id=" + movieDetail.id);
        return movieDetail.gen;
    }

    function pollMovieDetail(args) {
        var generation = args && args.generation;
        if (generation !== movieDetail.gen) {
            return { generation: generation, status: "superseded", detail: null };
        }
        movieDetail.polls += 1;
        var ticks = scenario === "slow" ? 20 : 2;
        if (movieDetail.polls <= ticks) {
            return { generation: generation, status: "pending", detail: null };
        }
        if (scenario === "error") {
            movieDetail.status = "error";
            return {
                generation: generation,
                status: "error",
                error: "Simulated movie fetch failure (scenario=error).",
                detail: null
            };
        }
        var value = movieDetailFor(movieDetail.id);
        if (!value) {
            movieDetail.status = "error";
            return {
                generation: generation,
                status: "error",
                error: "No movie fixture for id " + movieDetail.id,
                detail: null
            };
        }
        movieDetail.status = "done";
        movieDetail.value = value;
        movieDetail.delivered = true;
        console.log("[preview] movie detail done gen=" + generation +
            " title=" + value.title);
        return { generation: generation, status: "done", detail: value };
    }

    function pollMovieDetailArt() {
        if (!movieDetail.delivered || !movieDetail.value || scenario === "noposters") {
            movieDetail.artDone = true;
            return -1;
        }
        if (movieDetail.artQueue === null) {
            movieDetail.artQueue = buildMovieArtQueue(movieDetail.value);
        }

        // Two per drain call, like a network stream landing in bursts.
        var batch = movieDetail.artQueue.splice(0, 2);
        batch.forEach(function (entry) {
            movieDetail.artEmitted += 1;
            emit("movieDetailArt", { slot: entry.slot, dataUri: entry.dataUri });
        });

        if (movieDetail.artQueue.length === 0) {
            movieDetail.artDone = true;
            return -1;
        }
        return movieDetail.artQueue.length;
    }

    // ------------------------------------------------------------ book detail

    function bookDetailFor(workKey) {
        var list = fixtures.book || [];
        var item = list.filter(function (x) { return String(x.workKey) === String(workKey); })[0] || list[0];
        if (!item) {
            return null;
        }
        var extras = fixtures.bookDetail || {};
        var year = Number(item.year) || 0;
        var pages = Number(item.pages) || 0;
        var editionCount = Number(item.editionCount) || 0;
        var rating = Number(item.rating) || 0;
        var setting = (extras.settings || {})[item.workKey] || "";
        var ratingCount = extras.ratingCount || 0;

        var editions = [0, 1, 2, 3].map(function (i) {
            return {
                year: year ? String(year + i * 3) : "",
                pages: pages ? (pages + i * 8) + " pp" : "",
                isbn: "97800000000" + (10 + i),
                // The last edition deliberately has no cover, so the preview
                // keeps one edition placeholder visible.
                coverUrl: i < 3 ? "https://covers.openlibrary.org/b/id/" + (700000 + i) + "-L.jpg" : ""
            };
        });

        var facts = [];
        function fact(label, value, muted, spanAll) {
            if (value !== "" && value != null) {
                facts.push({ label: label, value: String(value), muted: !!muted, spanAll: !!spanAll });
            }
        }
        fact("First published", year, false, false);
        fact("Pages", pages, false, false);
        fact("Editions", editionCount, false, false);
        fact("Setting", setting, false, false);
        if (rating > 0) {
            fact("Rating", rating.toFixed(1) + " / 5", false, false);
        }
        fact("Ratings", ratingCount, false, false);
        fact("Featured", item.author + ", " + year, true, true);
        fact("ISBN", editions[0].isbn, true, true);

        var authorName = item.author || "Unknown author";
        var author = {
            name: authorName,
            dates: (extras.authorDates || {})[authorName] || "",
            bio: (extras.authorBios || {})[authorName] || "",
            photoUrl: "https://covers.openlibrary.org/a/id/" + (9000 + year % 100) + "-L.jpg",
            wikipediaUrl: "https://en.wikipedia.org/wiki/" + encodeURIComponent(authorName.replace(/ /g, "_")),
            openLibraryUrl: "https://openlibrary.org/authors/OL" + (1000 + year % 900) + "A"
        };

        var others = list
            .filter(function (x) { return String(x.workKey) !== String(item.workKey); })
            .slice(0, 6)
            .map(function (x, i) {
                return {
                    workKey: x.workKey,
                    title: x.title,
                    author: x.author || "",
                    year: Number(x.year) || 0,
                    rating: Number(x.rating) || 0,
                    subjects: x.subjects || "",
                    firstSentence: x.firstSentence || "",
                    pages: Number(x.pages) || 0,
                    editionCount: Number(x.editionCount) || 0,
                    coverUrl: "https://covers.openlibrary.org/b/id/" + (800000 + i) + "-L.jpg"
                };
            });

        return {
            workKey: item.workKey,
            title: item.title,
            year: year,
            pages: pages,
            editionCount: editionCount,
            rating: rating,
            ratingCount: ratingCount,
            description: (extras.descriptions || {})[item.workKey] || "",
            sampleUrl: (extras.iaIds || {})[item.workKey]
                ? "https://archive.org/embed/" + extras.iaIds[item.workKey]
                : "",
            subjects: item.subjects
                ? String(item.subjects).split(/[,;\u00b7]/).map(function (s) { return s.trim(); })
                    .filter(Boolean)
                : [],
            setting: setting,
            coverUrl: "https://covers.openlibrary.org/b/id/600000-L.jpg",
            openLibraryUrl: "https://openlibrary.org/works/" + item.workKey,
            facts: facts,
            editions: editions,
            author: author,
            similar: others
        };
    }

    // One generated image per slot, keyed exactly like the controller's refs:
    // cover, author, edition:<i>, similar:<workKey>.
    function buildBookArtQueue(value) {
        var entries = [];
        if (value.coverUrl) {
            entries.push({
                slot: "cover",
                dataUri: svgCover(value.title, 500, 750, hueOf(value.workKey))
            });
        }
        if (value.author && value.author.photoUrl) {
            entries.push({
                slot: "author",
                dataUri: svgCover(value.author.name, 300, 450, hueOf(value.author.name))
            });
        }
        (value.editions || []).forEach(function (edition, i) {
            if (edition.coverUrl) {
                entries.push({
                    slot: "edition:" + i,
                    dataUri: svgCover((edition.year || value.title) + " edition", 300, 450, hueOf("edition" + i))
                });
            }
        });
        (value.similar || []).forEach(function (book) {
            if (book.coverUrl) {
                entries.push({
                    slot: "similar:" + book.workKey,
                    dataUri: svgCover(book.title, 300, 450, hueOf(book.workKey))
                });
            }
        });
        return entries;
    }

    function requestBookDetail(args) {
        bookDetail = {
            gen: bookDetail.gen + 1,
            polls: 0,
            status: "pending",
            workKey: (args && args.workKey) || null,
            value: null,
            delivered: false,
            artQueue: null,
            artEmitted: 0,
            artDone: false
        };
        console.log("[preview] book detail request gen=" + bookDetail.gen +
            " workKey=" + bookDetail.workKey);
        return bookDetail.gen;
    }

    function pollBookDetail(args) {
        var generation = args && args.generation;
        if (generation !== bookDetail.gen) {
            return { generation: generation, status: "superseded", detail: null };
        }
        bookDetail.polls += 1;
        var ticks = scenario === "slow" ? 20 : 2;
        if (bookDetail.polls <= ticks) {
            return { generation: generation, status: "pending", detail: null };
        }
        if (scenario === "error") {
            bookDetail.status = "error";
            return {
                generation: generation,
                status: "error",
                error: "Simulated book fetch failure (scenario=error).",
                detail: null
            };
        }
        var value = bookDetailFor(bookDetail.workKey);
        if (!value) {
            bookDetail.status = "error";
            return {
                generation: generation,
                status: "error",
                error: "No book fixture for workKey " + bookDetail.workKey,
                detail: null
            };
        }
        bookDetail.status = "done";
        bookDetail.value = value;
        bookDetail.delivered = true;
        console.log("[preview] book detail done gen=" + generation +
            " title=" + value.title);
        return { generation: generation, status: "done", detail: value };
    }

    function pollBookDetailArt() {
        if (!bookDetail.delivered || !bookDetail.value || scenario === "noposters") {
            bookDetail.artDone = true;
            return -1;
        }
        if (bookDetail.artQueue === null) {
            bookDetail.artQueue = buildBookArtQueue(bookDetail.value);
        }

        // Two per drain call, like a network stream landing in bursts.
        var batch = bookDetail.artQueue.splice(0, 2);
        batch.forEach(function (entry) {
            bookDetail.artEmitted += 1;
            emit("bookDetailArt", { slot: entry.slot, dataUri: entry.dataUri });
        });

        if (bookDetail.artQueue.length === 0) {
            bookDetail.artDone = true;
            return -1;
        }
        return bookDetail.artQueue.length;
    }

    // ------------------------------------------------------------ game detail

    /** The rail's record sheet, in the same order GameDetailMapper builds it. */
    function gameFacts(value) {
        var facts = [];
        function fact(label, text) {
            if (text !== "" && text != null) {
                facts.push({ label: label, value: String(text) });
            }
        }
        fact("Release", value.releaseDate);
        fact("Age rating", value.rating);
        fact("Players", value.players > 0 ? value.players : "");
        fact("Platform", value.platforms.join(" \u00b7 "));
        fact("Genres", value.genres.join(" \u00b7 "));
        fact("Publisher", value.publishers.join(" \u00b7 "));
        fact("Developer", value.developers.join(" \u00b7 "));
        fact("Game ID", value.id > 0 ? value.id : "");
        return facts;
    }

    function gameDetailFor(id) {
        var list = fixtures.game || [];
        var extras = fixtures.gameDetail || {};
        var item = list.filter(function (x) { return String(x.id) === String(id); })[0];

        if (!item) {
            // A related-rail card is a record too. Build it from the fixture's
            // related row instead of falling back to an unrelated game.
            var found = null;
            Object.keys(extras).forEach(function (key) {
                (extras[key].related || []).forEach(function (r) {
                    if (String(r.id) === String(id)) {
                        found = r;
                    }
                });
            });
            if (!found) {
                return null;
            }
            item = {
                id: found.id,
                game_title: found.title,
                year: found.year,
                rating: found.rating,
                genre: found.genre
            };
        }

        var extra = extras[String(item.id)] || {};
        var stills = Number(extra.stills) || 0;

        var value = {
            id: Number(item.id),
            title: item.game_title,
            releaseDate: extra.releaseDate || "",
            year: Number(item.year) || 0,
            rating: extra.rating || "",
            players: Number(extra.players) || 0,
            genres: extra.genres || (item.genre ? [item.genre] : []),
            platforms: extra.platforms || [],
            publishers: extra.publishers || [],
            developers: extra.developers || [],
            overview: extra.overview || item.overview || "",
            youtubeUrl: extra.youtube || "",
            recordUrl: "https://thegamesdb.net/game/" + item.id + "/",
            boxartUrl: extra.boxart
                ? "https://cdn.thegamesdb.net/images/original/boxart/" + item.id + ".jpg" : "",
            heroUrl: extra.hero
                ? "https://cdn.thegamesdb.net/images/medium/fanart/" + item.id + ".jpg" : "",
            stillUrls: [],
            facts: [],
            relatedSource: extra.relatedSource || "catalogue",
            related: (extra.related || []).map(function (r) {
                return {
                    id: Number(r.id),
                    title: r.title,
                    year: Number(r.year) || 0,
                    rating: r.rating || "",
                    genre: r.genre || "",
                    posterUrl: "https://cdn.thegamesdb.net/images/medium/boxart/" + r.id + ".jpg"
                };
            })
        };

        for (var i = 0; i < stills; i++) {
            value.stillUrls.push(
                "https://cdn.thegamesdb.net/images/medium/screenshots/" + item.id + "-" + i + ".jpg");
        }
        // Same fallback the mapper applies: no fanart → the first screenshot.
        if (!value.heroUrl && value.stillUrls.length) {
            value.heroUrl = value.stillUrls[0];
        }
        value.facts = gameFacts(value);
        return value;
    }

    // One generated image per slot, keyed exactly like the controller's refs:
    // boxart, hero, still:<i>, related:<id>.
    function buildGameArtQueue(value) {
        var entries = [];
        if (value.boxartUrl) {
            entries.push({
                slot: "boxart",
                dataUri: svgCover(value.title, 460, 690, hueOf(value.id))
            });
        }
        if (value.heroUrl) {
            entries.push({
                slot: "hero",
                dataUri: svgCover(value.title.charAt(0), 1280, 620, hueOf("hero" + value.id))
            });
        }
        (value.stillUrls || []).forEach(function (still, i) {
            entries.push({
                slot: "still:" + i,
                dataUri: svgCover(value.title.charAt(0), 800, 450, hueOf("still" + value.id + i))
            });
        });
        (value.related || []).forEach(function (game) {
            if (game.posterUrl) {
                entries.push({
                    slot: "related:" + game.id,
                    dataUri: svgCover(game.title, 300, 450, hueOf(game.id))
                });
            }
        });
        return entries;
    }

    function requestGameDetail(args) {
        gameDetail = {
            gen: gameDetail.gen + 1,
            polls: 0,
            status: "pending",
            id: (args && args.id) || null,
            value: null,
            delivered: false,
            artQueue: null,
            artEmitted: 0,
            artDone: false
        };
        console.log("[preview] game detail request gen=" + gameDetail.gen +
            " id=" + gameDetail.id);
        return gameDetail.gen;
    }

    function pollGameDetail(args) {
        var generation = args && args.generation;
        if (generation !== gameDetail.gen) {
            return { generation: generation, status: "superseded", detail: null };
        }
        gameDetail.polls += 1;
        var ticks = scenario === "slow" ? 20 : 2;
        if (gameDetail.polls <= ticks) {
            return { generation: generation, status: "pending", detail: null };
        }
        if (scenario === "error") {
            gameDetail.status = "error";
            return {
                generation: generation,
                status: "error",
                error: "Simulated game fetch failure (scenario=error).",
                detail: null
            };
        }
        var value = gameDetailFor(gameDetail.id);
        if (!value) {
            gameDetail.status = "error";
            return {
                generation: generation,
                status: "error",
                error: "No game fixture for id " + gameDetail.id,
                detail: null
            };
        }
        gameDetail.status = "done";
        gameDetail.value = value;
        gameDetail.delivered = true;
        console.log("[preview] game detail done gen=" + generation +
            " title=" + value.title);
        return { generation: generation, status: "done", detail: value };
    }

    function pollGameDetailArt() {
        if (!gameDetail.delivered || !gameDetail.value || scenario === "noposters") {
            gameDetail.artDone = true;
            return -1;
        }
        if (gameDetail.artQueue === null) {
            gameDetail.artQueue = buildGameArtQueue(gameDetail.value);
        }

        // Two per drain call, like a network stream landing in bursts.
        var batch = gameDetail.artQueue.splice(0, 2);
        batch.forEach(function (entry) {
            gameDetail.artEmitted += 1;
            emit("gameDetailArt", { slot: entry.slot, dataUri: entry.dataUri });
        });

        if (gameDetail.artQueue.length === 0) {
            gameDetail.artDone = true;
            return -1;
        }
        return gameDetail.artQueue.length;
    }

    function llmReply() {
        return {
            status: "ok",
            error: null,
            baseUrl: llm.baseUrl,
            model: llm.model,
            timeoutSeconds: llm.timeoutSeconds,
            titles: llm.titles,
            temperature: llm.temperature,
            hasApiKey: !!llm.apiKey,
            configPath: LLM_CONFIG_PATH
        };
    }

    function llmError(field, reason) {
        return {
            status: "error",
            error: field + ": " + reason,
            baseUrl: null,
            model: null,
            timeoutSeconds: 0,
            titles: 0,
            temperature: 0,
            hasApiKey: !!llm.apiKey,
            configPath: LLM_CONFIG_PATH
        };
    }

    // ---------------------------------------------------------------- my lists

    var library = {
        items: (fixtures.library || []).map(function (item, index) {
            var copy = cloneLibraryItem(item);
            copy.savedId = index + 1;
            return copy;
        }),
        collections: (fixtures.collections || []).map(cloneCollection),
        loads: 0,
        saves: 0,
        removes: 0,
        collectionSaves: 0,
        collectionDeletes: 0,
        memberWrites: 0,
        artQueue: null,
        artEmitted: 0,
        artDone: true,
        nextSavedId: (fixtures.library || []).length + 1,
        memberAddedAt: {},
        memberSeq: 0
    };

    library.items.forEach(function (item) {
        (item.collectionIds || []).forEach(function (collectionId) {
            library.memberSeq += 1;
            library.memberAddedAt[collectionId + ":" + item.savedId] = library.memberSeq;
        });
    });

    // ------------------------------------------------------------------ home

    var home = {
        set: fixtures.homeSet ? JSON.parse(JSON.stringify(fixtures.homeSet)) : null,
        loads: 0,
        saves: 0,
        /* Cached artwork the launch hands back with the set, keyed form:id.
         * The `homecached` scenario pre-fills it, so the harness can prove a
         * cached launch paints complete rails and fetches nothing. */
        art: {},
        artQueue: [],
        artEmitted: 0,
        artDone: true
    };

    function cloneHomeSet(value) {
        return value ? JSON.parse(JSON.stringify(value)) : null;
    }

    /* What the real controller returns: the set plus every cached image. */
    function homeSnapshot() {
        return { set: cloneHomeSet(home.set), art: Object.assign({}, home.art) };
    }

    function loadHomeMock() {
        home.loads += 1;
        if (scenario === "homecached" && Object.keys(home.art).length === 0) {
            buildHomeArtQueue(home.set).forEach(function (entry) {
                home.art[entry.id] = entry.dataUri;
            });
        }
        return homeSnapshot();
    }

    function saveHomeMock(value) {
        home.saves += 1;
        home.set = cloneHomeSet(value);
        // The controller prunes the cache to the rows the new set can show.
        var keys = buildHomeArtQueue(home.set).map(function (entry) { return entry.id; });
        var kept = {};
        keys.forEach(function (key) {
            if (home.art[key]) kept[key] = home.art[key];
        });
        home.art = kept;
        return { status: "ok", error: null, art: Object.assign({}, home.art) };
    }

    function buildHomeArtQueue(set) {
        var entries = [];
        ["movie", "music", "book", "game"].forEach(function (form) {
            var row = (set && set.rows && set.rows[form]) || [];
            row.forEach(function (item) {
                var id = item[ID_FIELD[form]];
                var uri = artFor(form, item);
                if (id != null && uri) {
                    entries.push({ id: form + ":" + id, dataUri: uri });
                }
            });
        });
        return entries;
    }

    function refreshHomeArtMock() {
        home.artQueue = buildHomeArtQueue(home.set).filter(function (entry) {
            return !home.art[entry.id];
        });
        home.artEmitted = 0;
        home.artDone = home.artQueue.length === 0;
        return home.artDone ? -1 : home.artQueue.length;
    }

    function pollHomeArtMock() {
        if (home.artDone) return -1;
        // Two per drain call, like the form poster streams.
        home.artQueue.splice(0, 2).forEach(function (entry) {
            home.artEmitted += 1;
            home.art[entry.id] = entry.dataUri;
            emit("homeArt", { id: entry.id, dataUri: entry.dataUri });
        });
        if (home.artQueue.length === 0) {
            home.artDone = true;
            return -1;
        }
        return home.artQueue.length;
    }

    // ------------------------------------------------------------ my searches

    var searches = {
        entries: [],
        seeded: false,
        loads: 0,
        saves: 0,
        replaces: 0,
        duplicates: 0
    };

    function cloneSavedSearch(entry) {
        return {
            id: entry.id,
            name: entry.name,
            query: entry.query,
            scope: entry.scope,
            kind: entry.kind,
            savedAt: entry.savedAt,
            shelves: JSON.parse(JSON.stringify(entry.shelves)),
            art: Object.assign({}, entry.art)
        };
    }

    /* The real store persists artwork with each entry, so a saved set opens
     * with no request. The fixture ships cards only, so the first load paints
     * the same generated art every other surface shows. */
    function seedSearches() {
        if (searches.seeded) {
            return;
        }
        searches.seeded = true;
        (fixtures.savedSearches || []).forEach(function (entry) {
            var art = {};
            Object.keys(entry.shelves || {}).forEach(function (form) {
                (entry.shelves[form] || []).forEach(function (item) {
                    var id = item[ID_FIELD[form]];
                    var uri = artFor(form, item);
                    if (id != null && uri) {
                        art[form + ":" + id] = uri;
                    }
                });
            });
            searches.entries.push({
                id: entry.id,
                name: entry.name,
                query: entry.query || "",
                scope: entry.scope,
                kind: entry.kind || "search",
                savedAt: entry.savedAt || new Date().toISOString(),
                shelves: JSON.parse(JSON.stringify(entry.shelves)),
                art: art
            });
        });
    }

    function searchesReply() {
        return {
            status: "ok",
            error: null,
            entries: searches.entries.map(cloneSavedSearch)
        };
    }

    function searchesProblem(status, message) {
        return {
            status: status,
            error: message,
            entries: searches.entries.map(cloneSavedSearch)
        };
    }

    /* Same shape rule as SavedSearch.usable: a Home entry claims all four
     * shelves, a tab entry claims its own. An empty array is a real answer. */
    function savedShelfShapeOk(scope, shelves) {
        if (!shelves) {
            return false;
        }
        if (scope === "home") {
            return ["movie", "music", "book", "game"].every(function (form) {
                return Array.isArray(shelves[form]);
            });
        }
        return Array.isArray(shelves[scope]);
    }

    /* The Java store keeps only data-URI images; the preview also shows
     * relative fixture paths, so this is the lenient version of the same
     * filter (a `form:id` key with a non-empty string under the size cap). */
    function savedArt(input) {
        var art = {};
        if (!input) {
            return art;
        }
        Object.keys(input).forEach(function (key) {
            var uri = input[key];
            var colon = key.indexOf(":");
            var form = colon > 0 ? key.slice(0, colon) : "";
            if (["movie", "music", "book", "game"].indexOf(form) >= 0
                && typeof uri === "string" && uri.length > 0 && uri.length <= 1000000) {
                art[key] = uri;
            }
        });
        return art;
    }

    function loadSavedSearchesMock() {
        seedSearches();
        searches.loads += 1;
        return searchesReply();
    }

    function saveSavedSearchMock(args) {
        seedSearches();
        args = args || {};
        searches.saves += 1;

        var name = String(args.name || "").trim();
        if (!name) {
            return searchesProblem("error", "Give this search a name.");
        }

        var id = String(args.id || "").trim();
        var scope = String(args.scope || "").toLowerCase();
        var shelves = args.shelves || null;
        if (["home", "movie", "music", "book", "game"].indexOf(scope) < 0
            || !savedShelfShapeOk(scope, shelves)) {
            return searchesProblem("error", "This search has no shelves to save.");
        }

        var byId = -1;
        var byName = -1;
        var key = name.toLowerCase();
        searches.entries.forEach(function (entry, index) {
            if (id && entry.id === id) {
                byId = index;
            }
            if (index !== byId && entry.name.trim().toLowerCase() === key) {
                byName = index;
            }
        });

        // A new name that already exists is a question, not a write.
        if (byId < 0 && byName >= 0 && !args.replace) {
            searches.duplicates += 1;
            console.log("[preview] saved search duplicate: " + name);
            return { status: "duplicate", error: null, entries: searches.entries.map(cloneSavedSearch) };
        }

        var target = byId >= 0 ? byId : (args.replace ? byName : -1);
        var frozen = {
            name: name,
            query: args.query || "",
            scope: scope,
            kind: String(args.kind || "search").toLowerCase() || "search",
            shelves: JSON.parse(JSON.stringify(shelves)),
            art: savedArt(args.art)
        };

        if (target >= 0) {
            var old = searches.entries[target];
            // Replacing keeps the entry's identity and the day it was saved.
            searches.entries[target] = Object.assign({ id: old.id, savedAt: old.savedAt }, frozen);
            searches.replaces += 1;
            console.log("[preview] saved search replaced: " + name);
        } else {
            var entryId = id || ("preview-search-" + (searches.entries.length + 1) + "-" + Date.now());
            searches.entries.push(Object.assign(
                { id: entryId, savedAt: new Date().toISOString() }, frozen));
            console.log("[preview] saved search saved: " + name + " scope=" + scope);
        }
        return searchesReply();
    }

    function cloneLibraryItem(item) {
        var copy = {};
        Object.keys(item).forEach(function (key) { copy[key] = item[key]; });
        return copy;
    }

    function libraryKeyOf(item) {
        return item.form + ":" + item.id;
    }

    function cloneCollection(collection) {
        var copy = {};
        Object.keys(collection).forEach(function (key) {
            copy[key] = Array.isArray(collection[key]) ? collection[key].slice() : collection[key];
        });
        return copy;
    }

    /**
     * Shelf members are `saved` row ids, ordered by when the membership was
     * added (`added_at ASC, id ASC`). Re-adding un-files then files again, so
     * the row moves to the end of the shelf.
     */
    function memberIdsOf(collectionId) {
        var ids = [];
        library.items.forEach(function (item) {
            if ((item.collectionIds || []).indexOf(collectionId) >= 0 && item.savedId != null) {
                ids.push(item.savedId);
            }
        });
        ids.sort(function (a, b) {
            var addedA = library.memberAddedAt[collectionId + ":" + a];
            var addedB = library.memberAddedAt[collectionId + ":" + b];
            if (addedA == null) addedA = Number.MAX_SAFE_INTEGER;
            if (addedB == null) addedB = Number.MAX_SAFE_INTEGER;
            return addedA - addedB || a - b;
        });
        return ids;
    }

    function libraryArtFor(item) {
        var square = item.form === "music";
        return svgCover(item.title, 300, square ? 300 : 450, hueOf(libraryKeyOf(item)));
    }

    function libraryReply() {
        return {
            status: "ok",
            error: null,
            items: library.items.map(cloneLibraryItem),
            collections: library.collections.map(function (collection) {
                var copy = cloneCollection(collection);
                copy.memberIds = memberIdsOf(collection.id);
                return copy;
            })
        };
    }

    function libraryError(message) {
        var reply = libraryReply();
        reply.status = "error";
        reply.error = message;
        return reply;
    }

    function loadLibraryMock() {
        library.loads += 1;
        return libraryReply();
    }

    // The preview has no Java index behind it: an empty local_song keeps the
    // demo library in My Music and lets the song detail's lookup show its
    // honest "not found" state instead of an unmocked-command error.
    function loadLocalMusicMock() {
        return { status: "ok", error: null, baseUrl: "", songs: [] };
    }

    // The preview never has rows, so a tag write is a no-op acknowledgement
    // rather than an unmocked-command error.
    function saveLocalSongTagsMock() {
        return { status: "ok", error: null, saved: 0 };
    }

    // My Books: a tiny in-memory index so the shelf paints real cards and the
    // add/link/remove round-trips work. The preview has no loopback reader
    // server, so the reader button shows its honest unavailable hint instead of
    // loading a PDF that cannot exist here.
    var localBooksBaseUrl = "";
    var localBooks = [
        {
            key: "openlibrary:OL1W",
            title: "The Left Hand of Darkness",
            author: "Ursula K. Le Guin",
            year: 1969,
            coverUrl: "",
            folder: null,
            file: null,
            addedAt: 1735689600,
            lastReadAt: 0,
            lastPage: 0,
            pageCount: 0,
            progress: 0,
            state: "unlinked"
        },
        {
            key: "folder:C:/Books/Le Guin",
            title: "Le Guin shelf",
            author: "Ursula K. Le Guin",
            year: 0,
            coverUrl: "",
            folder: "C:/Books/Le Guin",
            file: "C:/Books/Le Guin/darkness.pdf",
            addedAt: 1735776000,
            lastReadAt: 1736294400,
            lastPage: 42,
            pageCount: 320,
            progress: 0.13125,
            state: "ready"
        },
        {
            key: "file:C:/Books/poems.pdf",
            title: "poems.pdf",
            author: "",
            year: 0,
            coverUrl: "",
            folder: null,
            file: "C:/Books/poems.pdf",
            addedAt: 1735862400,
            lastReadAt: 0,
            lastPage: 0,
            pageCount: 0,
            progress: 0,
            state: "ready"
        }
    ];
    var localBookFiles = {
        "folder:C:/Books/Le Guin": [
            {
                path: "C:/Books/Le Guin/darkness.pdf",
                name: "darkness.pdf",
                relative: "darkness.pdf",
                custom: false,
                selected: true,
                recommended: true
            },
            {
                path: "C:/Books/Le Guin/dispossessed.pdf",
                name: "dispossessed.pdf",
                relative: "dispossessed.pdf",
                custom: false,
                selected: false,
                recommended: false
            }
        ],
        "file:C:/Books/poems.pdf": [
            {
                path: "C:/Books/poems.pdf",
                name: "poems.pdf",
                relative: "poems.pdf",
                custom: true,
                selected: true,
                recommended: false
            }
        ]
    };
    var localBookProgressSaves = 0;

    function cloneLocalBook(book) {
        return Object.assign({}, book);
    }

    function localBooksReply() {
        return {
            status: "ok",
            error: null,
            baseUrl: localBooksBaseUrl,
            books: localBooks.map(cloneLocalBook)
        };
    }

    function localBookFilesReply(key) {
        var found = null;
        localBooks.forEach(function (book) {
            if (book.key === key) found = book;
        });
        if (!found) {
            return {
                status: "error",
                error: "That book is not in My Books.",
                key: key,
                files: [],
                books: []
            };
        }
        return {
            status: "ok",
            error: null,
            key: key,
            files: (localBookFiles[key] || []).map(function (file) {
                return Object.assign({}, file);
            }),
            books: localBooks.map(cloneLocalBook)
        };
    }

    function baseNameMock(path) {
        return String(path || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Untitled book";
    }

    function loadLocalBooksMock() {
        return localBooksReply();
    }

    function addLocalBookMock(args) {
        args = args || {};
        if (!args.key) {
            return { status: "error", error: "The book has no catalogue id.", baseUrl: "", books: [] };
        }
        if (!localBooks.some(function (book) { return book.key === args.key; })) {
            localBooks.push({
                key: String(args.key),
                title: args.title || "Untitled book",
                author: args.author || "",
                year: Number(args.year) || 0,
                coverUrl: args.coverUrl || "",
                folder: null,
                file: null,
                addedAt: Math.floor(Date.now() / 1000),
                lastReadAt: 0,
                lastPage: 0,
                pageCount: 0,
                progress: 0,
                state: "unlinked"
            });
        }
        return localBooksReply();
    }

    function addLocalBookFileMock(args) {
        args = args || {};
        if (!args.path) {
            return { status: "error", error: "Choose a PDF first.", baseUrl: "", books: [] };
        }
        var key = "file:" + args.path;
        if (!localBooks.some(function (book) { return book.key === key; })) {
            localBooks.push({
                key: key,
                title: baseNameMock(args.path),
                author: "",
                year: 0,
                coverUrl: "",
                folder: null,
                file: String(args.path),
                addedAt: Math.floor(Date.now() / 1000),
                lastReadAt: 0,
                lastPage: 0,
                pageCount: 0,
                progress: 0,
                state: "ready"
            });
            localBookFiles[key] = [
                {
                    path: String(args.path),
                    name: baseNameMock(args.path),
                    relative: baseNameMock(args.path),
                    custom: true,
                    selected: true,
                    recommended: false
                }
            ];
        }
        return localBooksReply();
    }

    function addLocalBookFolderMock(args) {
        args = args || {};
        if (!args.path) {
            return { status: "error", error: "Choose a book folder first.", baseUrl: "", books: [] };
        }
        var key = "folder:" + args.path;
        if (!localBooks.some(function (book) { return book.key === key; })) {
            var first = String(args.path).replace(/[\\/]+$/, "") + "/book.pdf";
            localBooks.push({
                key: key,
                title: baseNameMock(args.path),
                author: "",
                year: 0,
                coverUrl: "",
                folder: String(args.path),
                file: first,
                addedAt: Math.floor(Date.now() / 1000),
                lastReadAt: 0,
                lastPage: 0,
                pageCount: 0,
                progress: 0,
                state: "ready"
            });
            localBookFiles[key] = [
                {
                    path: first,
                    name: "book.pdf",
                    relative: "book.pdf",
                    custom: false,
                    selected: true,
                    recommended: true
                }
            ];
        }
        return localBooksReply();
    }

    function linkLocalBookMock(args) {
        args = args || {};
        var found = null;
        localBooks.forEach(function (book) {
            if (book.key === args.key) found = book;
        });
        if (!found) {
            return { status: "error", error: "That book is not in My Books.", baseUrl: "", books: [] };
        }
        if (!args.path) {
            return { status: "error", error: "Choose a PDF or folder first.", baseUrl: "", books: [] };
        }
        var isPdf = /\.pdf$/i.test(args.path);
        if (isPdf) {
            found.file = String(args.path);
            found.state = "ready";
            localBookFiles[found.key] = [
                {
                    path: String(args.path),
                    name: baseNameMock(args.path),
                    relative: baseNameMock(args.path),
                    custom: true,
                    selected: true,
                    recommended: false
                }
            ];
        } else {
            found.folder = String(args.path);
            found.file = String(args.path).replace(/[\\/]+$/, "") + "/book.pdf";
            found.state = "ready";
            localBookFiles[found.key] = [
                {
                    path: found.file,
                    name: "book.pdf",
                    relative: "book.pdf",
                    custom: false,
                    selected: true,
                    recommended: true
                }
            ];
        }
        return localBooksReply();
    }

    function removeLocalBookMock(args) {
        args = args || {};
        localBooks = localBooks.filter(function (book) { return book.key !== args.key; });
        delete localBookFiles[args.key];
        return localBooksReply();
    }

    function loadLocalBookFilesMock(args) {
        args = args || {};
        return localBookFilesReply(args.key);
    }

    function selectLocalBookFileMock(args) {
        args = args || {};
        var files = localBookFiles[args.key] || [];
        var chosen = null;
        files.forEach(function (file) {
            file.selected = file.path === args.path;
            if (file.selected) chosen = file;
        });
        var found = null;
        localBooks.forEach(function (book) {
            if (book.key === args.key) found = book;
        });
        if (!chosen || !found) {
            return {
                status: "error",
                error: "That PDF is not in this book's folder.",
                key: args.key,
                files: [],
                books: []
            };
        }
        found.file = chosen.path;
        found.state = "ready";
        return localBookFilesReply(args.key);
    }

    function saveLocalBookProgressMock(args) {
        args = args || {};
        localBookProgressSaves += 1;
        var found = null;
        localBooks.forEach(function (book) {
            if (book.key === args.key) found = book;
        });
        if (!found) {
            return { status: "error", error: "That book is not in My Books.", baseUrl: "", books: [] };
        }
        var page = Math.max(0, Number(args.page) || 0);
        var count = Math.max(0, Number(args.pageCount) || 0);
        found.lastPage = page;
        found.pageCount = count;
        found.progress = count > 0 ? Math.min(1, page / count) : 0;
        found.lastReadAt = Math.floor(Date.now() / 1000);
        return localBooksReply();
    }

    // My Movies: a tiny in-memory index so the shelf paints real cards and the
    // add/link/remove round-trips work. The preview has no loopback player
    // server, so Watch shows its honest unavailable hint instead of loading a
    // video that cannot exist here.
    var localMoviesBaseUrl = "";
    var localMovies = [
        {
            key: "folder:C:/Films/Metropolis",
            title: "Metropolis",
            folder: "C:/Films/Metropolis",
            file: "C:/Films/Metropolis/metropolis.mkv",
            kind: "movie",
            addedAt: 1735776000,
            lastWatchedAt: 1736294400,
            positionSeconds: 1860,
            durationSeconds: 9180,
            progress: 0.2026,
            state: "ready"
        },
        {
            key: "file:C:/Films/short-film.mp4",
            title: "short-film",
            folder: null,
            file: "C:/Films/short-film.mp4",
            kind: "movie",
            addedAt: 1735862400,
            lastWatchedAt: 0,
            positionSeconds: 0,
            durationSeconds: 0,
            progress: 0,
            state: "ready"
        },
        {
            key: "folder:C:/Films/Andor",
            title: "Andor",
            folder: "C:/Films/Andor",
            file: "C:/Films/Andor/Episode 1.mp4",
            kind: "series",
            addedAt: 1735600000,
            lastWatchedAt: 0,
            positionSeconds: 0,
            durationSeconds: 0,
            progress: 0,
            state: "ready"
        },
        {
            key: "folder:C:/Films/Gone",
            title: "Gone",
            folder: "C:/Films/Gone",
            file: null,
            kind: "movie",
            addedAt: 1735689600,
            lastWatchedAt: 0,
            positionSeconds: 0,
            durationSeconds: 0,
            progress: 0,
            state: "missing"
        }
    ];
    var localMovieFiles = {
        "folder:C:/Films/Metropolis": [
            {
                path: "C:/Films/Metropolis/metropolis.mkv",
                name: "metropolis.mkv",
                relative: "metropolis.mkv",
                custom: false,
                selected: true,
                recommended: true
            },
            {
                path: "C:/Films/Metropolis/extras/restoration.mp4",
                name: "restoration.mp4",
                relative: "extras/restoration.mp4",
                custom: false,
                selected: false,
                recommended: false
            }
        ],
        "file:C:/Films/short-film.mp4": [
            {
                path: "C:/Films/short-film.mp4",
                name: "short-film.mp4",
                relative: "short-film.mp4",
                custom: true,
                selected: true,
                recommended: false
            }
        ]
    };
    var localMovieProgressSaves = 0;
    var localMovieEpisodes = {
        "folder:C:/Films/Andor": [
            {
                path: "C:/Films/Andor/Episode 1.mp4",
                title: "Episode 1",
                ordinal: 1,
                addedAt: 1735600000,
                lastWatchedAt: 0,
                positionSeconds: 0,
                durationSeconds: 2940,
                progress: 0,
                selected: true,
                state: "ready"
            },
            {
                path: "C:/Films/Andor/Episode 2.mp4",
                title: "Episode 2",
                ordinal: 2,
                addedAt: 1735600000,
                lastWatchedAt: 0,
                positionSeconds: 0,
                durationSeconds: 2880,
                progress: 0,
                selected: false,
                state: "ready"
            },
            {
                path: "C:/Films/Andor/Episode 10.mp4",
                title: "Episode 10",
                ordinal: 3,
                addedAt: 1735600000,
                lastWatchedAt: 0,
                positionSeconds: 0,
                durationSeconds: 2760,
                progress: 0,
                selected: false,
                state: "ready"
            }
        ]
    };

    function cloneLocalMovie(movie) {
        return Object.assign({}, movie);
    }

    function localMoviesReply() {
        return {
            status: "ok",
            error: null,
            baseUrl: localMoviesBaseUrl,
            movies: localMovies.map(cloneLocalMovie)
        };
    }

    function localMovieFilesReply(key) {
        var found = null;
        localMovies.forEach(function (movie) {
            if (movie.key === key) found = movie;
        });
        if (!found) {
            return {
                status: "error",
                error: "That movie is not in My Movies.",
                key: key,
                files: [],
                movies: []
            };
        }
        return {
            status: "ok",
            error: null,
            key: key,
            files: (localMovieFiles[key] || []).map(function (file) {
                return Object.assign({}, file);
            }),
            movies: localMovies.map(cloneLocalMovie)
        };
    }

    function movieNameMock(path) {
        return String(path || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Untitled movie";
    }

    function movieTitleMock(path) {
        return movieNameMock(path).replace(/\.[^.]+$/, "").replace(/_/g, " ");
    }

    function loadLocalMoviesMock() {
        return localMoviesReply();
    }

    // My Movies shelf posters: the window matches each row's title on TMDB and
    // caches the image, which the preview cannot reach. The mock paints a 2:3
    // fixture instead and streams it through the same drain commands, so the
    // card markup, the ratio and the hover behave exactly as in the window.
    var localMovieArtQueue = [];
    var localMovieArtDone = true;

    function refreshLocalMoviePostersMock() {
        localMovieArtQueue = localMovies.map(function (movie) {
            return { id: movie.key, dataUri: svgCover(movie.title, 500, 750, hueOf(movie.key)) };
        });
        localMovieArtDone = localMovieArtQueue.length === 0;
        return localMovieArtDone ? -1 : localMovieArtQueue.length;
    }

    function pollLocalMoviePostersMock() {
        if (localMovieArtDone) {
            return -1;
        }
        for (var i = 0; i < 2 && localMovieArtQueue.length > 0; i++) {
            emit("localMoviePoster", localMovieArtQueue.shift());
        }
        if (localMovieArtQueue.length === 0) {
            localMovieArtDone = true;
            return -1;
        }
        return localMovieArtQueue.length;
    }

    function addLocalMovieMock(args) {
        args = args || {};
        var key = String(args.key || "");
        if (!key) {
            return { status: "error", error: "No movie to add.", baseUrl: "", movies: [] };
        }
        if (!localMovies.some(function (movie) { return movie.key === key; })) {
            localMovies.push({
                key: key,
                title: String(args.title || "Untitled movie"),
                folder: null,
                file: null,
                kind: "movie",
                addedAt: Math.floor(Date.now() / 1000),
                lastWatchedAt: 0,
                positionSeconds: 0,
                durationSeconds: 0,
                progress: 0,
                state: "unlinked"
            });
        }
        return localMoviesReply();
    }

    function addLocalMovieFileMock(args) {
        args = args || {};
        if (!args.path) {
            return { status: "error", error: "Choose a video first.", baseUrl: "", movies: [] };
        }
        var key = "file:" + args.path;
        if (!localMovies.some(function (movie) { return movie.key === key; })) {
            localMovies.push({
                key: key,
                title: movieTitleMock(args.path),
                folder: null,
                file: String(args.path),
                kind: "movie",
                addedAt: Math.floor(Date.now() / 1000),
                lastWatchedAt: 0,
                positionSeconds: 0,
                durationSeconds: 0,
                progress: 0,
                state: "ready"
            });
            localMovieFiles[key] = [
                {
                    path: String(args.path),
                    name: movieNameMock(args.path),
                    relative: movieNameMock(args.path),
                    custom: true,
                    selected: true,
                    recommended: false
                }
            ];
        }
        return localMoviesReply();
    }

    function addLocalMovieFolderMock(args) {
        args = args || {};
        if (!args.path) {
            return { status: "error", error: "Choose a movie folder first.", baseUrl: "", movies: [] };
        }
        var key = "folder:" + args.path;
        var kind = args.kind === "series" ? "series" : "movie";
        if (!localMovies.some(function (movie) { return movie.key === key; })) {
            var first = String(args.path).replace(/[\\/]+$/, "") + "/movie.mp4";
            localMovies.push({
                key: key,
                title: movieTitleMock(args.path),
                folder: String(args.path),
                file: first,
                kind: kind,
                addedAt: Math.floor(Date.now() / 1000),
                lastWatchedAt: 0,
                positionSeconds: 0,
                durationSeconds: 0,
                progress: 0,
                state: "ready"
            });
            localMovieFiles[key] = [
                {
                    path: first,
                    name: "movie.mp4",
                    relative: "movie.mp4",
                    custom: false,
                    selected: true,
                    recommended: true
                }
            ];
            if (kind === "series") {
                localMovieEpisodes[key] = [
                    {
                        path: first,
                        title: "movie",
                        ordinal: 1,
                        addedAt: Math.floor(Date.now() / 1000),
                        lastWatchedAt: 0,
                        positionSeconds: 0,
                        durationSeconds: 0,
                        progress: 0,
                        selected: true,
                        state: "ready"
                    }
                ];
            }
        }
        return localMoviesReply();
    }

    function linkLocalMovieMock(args) {
        args = args || {};
        var found = null;
        localMovies.forEach(function (movie) {
            if (movie.key === args.key) found = movie;
        });
        if (!found) {
            return { status: "error", error: "That movie is not in My Movies.", baseUrl: "", movies: [] };
        }
        if (!args.path) {
            return { status: "error", error: "Choose a video or folder first.", baseUrl: "", movies: [] };
        }
        var kind = args.kind === "series" || args.kind === "movie" ? args.kind : found.kind;
        found.kind = kind;
        var isFile = /\.(mp4|m4v|mov|webm|ogv|mkv|avi|wmv|mpg|mpeg|m2ts|ts)$/i.test(args.path);
        if (isFile) {
            found.file = String(args.path);
            found.folder = null;
            found.state = "ready";
            localMovieFiles[found.key] = [
                {
                    path: String(args.path),
                    name: movieNameMock(args.path),
                    relative: movieNameMock(args.path),
                    custom: true,
                    selected: true,
                    recommended: false
                }
            ];
        } else {
            found.folder = String(args.path);
            found.file = String(args.path).replace(/[\\/]+$/, "") + "/movie.mp4";
            found.state = "ready";
            localMovieFiles[found.key] = [
                {
                    path: found.file,
                    name: "movie.mp4",
                    relative: "movie.mp4",
                    custom: false,
                    selected: true,
                    recommended: true
                }
            ];
        }
        if (kind === "series") {
            localMovieEpisodes[found.key] = mergeMovieEpisodes(
                found.key, found.file ? [found.file] : []);
        } else {
            delete localMovieEpisodes[found.key];
        }
        return localMoviesReply();
    }

    function removeLocalMovieMock(args) {
        args = args || {};
        localMovies = localMovies.filter(function (movie) { return movie.key !== args.key; });
        delete localMovieFiles[args.key];
        delete localMovieEpisodes[args.key];
        return localMoviesReply();
    }

    function loadLocalMovieFilesMock(args) {
        args = args || {};
        return localMovieFilesReply(args.key);
    }

    function selectLocalMovieFileMock(args) {
        args = args || {};
        var files = localMovieFiles[args.key] || [];
        var chosen = null;
        files.forEach(function (file) {
            file.selected = file.path === args.path;
            if (file.selected) chosen = file;
        });
        var found = null;
        localMovies.forEach(function (movie) {
            if (movie.key === args.key) found = movie;
        });
        if (!chosen || !found) {
            return {
                status: "error",
                error: "That video is not in this movie's folder.",
                key: args.key,
                files: [],
                movies: []
            };
        }
        found.file = chosen.path;
        found.state = "ready";
        return localMovieFilesReply(args.key);
    }

    function saveLocalMovieProgressMock(args) {
        args = args || {};
        localMovieProgressSaves += 1;
        var found = null;
        localMovies.forEach(function (movie) {
            if (movie.key === args.key) found = movie;
        });
        if (!found) {
            return { status: "error", error: "That movie is not in My Movies.", baseUrl: "", movies: [] };
        }
        var position = Math.max(0, Number(args.position) || 0);
        var duration = Math.max(0, Number(args.duration) || 0);
        var safe = duration > 0 ? Math.min(position, duration) : position;
        found.positionSeconds = safe;
        found.durationSeconds = duration;
        found.progress = duration > 0 ? Math.min(1, safe / duration) : 0;
        found.lastWatchedAt = Math.floor(Date.now() / 1000);
        return localMoviesReply();
    }

    // A series: the rail is the episode set. The mock keeps the same shape the
    // Java view has, so the detail paints exactly as it does in the window.
    function localMovieByKey(key) {
        var found = null;
        localMovies.forEach(function (movie) {
            if (movie.key === key) found = movie;
        });
        return found;
    }

    function episodesError(key, message) {
        return { status: "error", error: message, key: key, episodes: [], movies: [] };
    }

    function episodesReply(key) {
        var found = localMovieByKey(key);
        var episodes = (localMovieEpisodes[key] || []).map(function (episode) {
            var copy = Object.assign({}, episode);
            copy.selected = !!found && episode.path === found.file;
            return copy;
        });
        return {
            status: "ok",
            error: null,
            key: key,
            episodes: episodes,
            movies: localMovies.map(cloneLocalMovie)
        };
    }

    function mergeMovieEpisodes(key, paths, preserveOrder) {
        var previous = {};
        (localMovieEpisodes[key] || []).forEach(function (episode) {
            previous[episode.path] = episode;
        });
        var unique = [];
        paths.forEach(function (path) {
            var text = String(path || "");
            if (text && unique.indexOf(text) < 0) unique.push(text);
        });
        if (!preserveOrder) {
            unique.sort(function (left, right) {
                return movieNameMock(left).localeCompare(
                    movieNameMock(right), undefined, { numeric: true, sensitivity: "base" });
            });
        }
        return unique.map(function (path, index) {
            var old = previous[path] || {};
            return {
                path: path,
                title: movieTitleMock(path),
                ordinal: index + 1,
                addedAt: old.addedAt || Math.floor(Date.now() / 1000),
                lastWatchedAt: old.lastWatchedAt || 0,
                positionSeconds: old.positionSeconds || 0,
                durationSeconds: old.durationSeconds || 0,
                progress: old.progress || 0,
                selected: false,
                state: old.state || "ready"
            };
        });
    }

    function loadLocalMovieEpisodesMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        if (found.kind === "series" && !localMovieEpisodes[args.key]) {
            localMovieEpisodes[args.key] = mergeMovieEpisodes(
                args.key, found.file ? [found.file] : []);
        }
        return episodesReply(args.key);
    }

    function setLocalMovieKindMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        var kind = args.kind === "series" ? "series" : "movie";
        found.kind = kind;
        if (kind === "series") {
            var paths = [found.file].concat(
                (localMovieEpisodes[args.key] || []).map(function (episode) {
                    return episode.path;
                }));
            localMovieEpisodes[args.key] = mergeMovieEpisodes(args.key, paths);
        } else {
            var chosen = args.path || found.file;
            var kept = null;
            (localMovieEpisodes[args.key] || []).forEach(function (episode) {
                if (episode.path === chosen) kept = episode;
            });
            found.file = chosen || null;
            if (kept) {
                found.positionSeconds = kept.positionSeconds;
                found.durationSeconds = kept.durationSeconds;
                found.progress = kept.progress;
                found.lastWatchedAt = kept.lastWatchedAt;
            }
        }
        return episodesReply(args.key);
    }

    function addLocalMovieEpisodesMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        if (found.kind !== "series") {
            return episodesError(args.key, "movie: Switch this movie to a TV series first.");
        }
        var added = Array.isArray(args.paths) ? args.paths : [];
        if (added.length === 0) {
            return episodesError(args.key, "movie: Choose at least one video.");
        }
        var existing = (localMovieEpisodes[args.key] || []).map(function (episode) {
            return episode.path;
        });
        var settled = existing.slice();
        if (found.file && settled.indexOf(found.file) < 0) settled.push(found.file);
        var fresh = added.filter(function (path) {
            var text = String(path || "");
            return text && settled.indexOf(text) < 0;
        });
        fresh.sort(function (left, right) {
            return movieNameMock(left).localeCompare(
                movieNameMock(right), undefined, { numeric: true, sensitivity: "base" });
        });
        localMovieEpisodes[args.key] = mergeMovieEpisodes(
            args.key, settled.concat(fresh), true);
        if (!found.file && localMovieEpisodes[args.key].length > 0) {
            found.file = localMovieEpisodes[args.key][0].path;
        }
        return episodesReply(args.key);
    }

    function reorderLocalMovieEpisodesMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        if (found.kind !== "series") {
            return episodesError(args.key, "movie: Switch this movie to a TV series first.");
        }
        var paths = Array.isArray(args.paths) ? args.paths : [];
        var rows = localMovieEpisodes[args.key] || [];
        if (paths.length === 0 || paths.length !== rows.length) {
            return episodesError(args.key, "movie: That episode order is out of date.");
        }
        var byPath = {};
        rows.forEach(function (episode) { byPath[episode.path] = episode; });
        var seen = {};
        var ordered = [];
        for (var i = 0; i < paths.length; i++) {
            var path = String(paths[i] || "");
            if (!byPath[path] || seen[path]) {
                return episodesError(args.key, "movie: That episode order is out of date.");
            }
            seen[path] = true;
            ordered.push(Object.assign({}, byPath[path], { ordinal: ordered.length + 1 }));
        }
        localMovieEpisodes[args.key] = ordered;
        return episodesReply(args.key);
    }

    function selectLocalMovieEpisodeMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        var chosen = null;
        (localMovieEpisodes[args.key] || []).forEach(function (episode) {
            if (episode.path === args.path) chosen = episode;
        });
        if (!chosen) {
            return episodesError(args.key, "movie: That episode is not in this series.");
        }
        found.file = chosen.path;
        found.positionSeconds = chosen.positionSeconds;
        found.durationSeconds = chosen.durationSeconds;
        found.progress = chosen.progress;
        found.lastWatchedAt = chosen.lastWatchedAt;
        return episodesReply(args.key);
    }

    function removeLocalMovieEpisodeMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        var rows = localMovieEpisodes[args.key] || [];
        var removedIndex = -1;
        var remaining = [];
        rows.forEach(function (episode) {
            if (episode.path === args.path) {
                removedIndex = remaining.length;
            } else {
                remaining.push(episode);
            }
        });
        if (removedIndex < 0) {
            return episodesError(args.key, "movie: That episode is not in this series.");
        }
        remaining = remaining.map(function (episode, index) {
            return Object.assign({}, episode, { ordinal: index + 1, selected: false });
        });
        localMovieEpisodes[args.key] = remaining;
        if (found.file === args.path) {
            var next = remaining.length
                ? remaining[Math.min(removedIndex, remaining.length - 1)]
                : null;
            found.file = next ? next.path : null;
            found.positionSeconds = next ? next.positionSeconds : 0;
            found.durationSeconds = next ? next.durationSeconds : 0;
            found.progress = next ? next.progress : 0;
            found.lastWatchedAt = next ? next.lastWatchedAt : 0;
            found.state = found.folder ? "nofile" : "unlinked";
            if (next) found.state = next.state || "ready";
        }
        return episodesReply(args.key);
    }

    function saveLocalMovieEpisodeProgressMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        if (!found) return episodesError(args.key, "movie: That movie is not in My Movies.");
        var chosen = null;
        (localMovieEpisodes[args.key] || []).forEach(function (episode) {
            if (episode.path === args.path) chosen = episode;
        });
        if (!chosen) return episodesReply(args.key);
        var position = Math.max(0, Number(args.position) || 0);
        var duration = Math.max(0, Number(args.duration) || 0);
        var safe = duration > 0 ? Math.min(position, duration) : position;
        chosen.positionSeconds = safe;
        chosen.durationSeconds = duration;
        chosen.progress = duration > 0 ? Math.min(1, safe / duration) : 0;
        chosen.lastWatchedAt = Math.floor(Date.now() / 1000);
        // Only the episode the row still points at mirrors onto the row: a
        // late save from the player that just unmounted never steals the row
        // back from the episode the viewer switched to.
        if (found.file === chosen.path) {
            found.positionSeconds = chosen.positionSeconds;
            found.durationSeconds = chosen.durationSeconds;
            found.progress = chosen.progress;
            found.lastWatchedAt = chosen.lastWatchedAt;
        }
        return episodesReply(args.key);
    }

    function resolveLocalMovieDropMock(args) {
        args = args || {};
        var found = localMovieByKey(args.key);
        var name = String(args.name || "");
        if (!found || !name) return { status: "ok", error: null, path: null };
        var matched = null;
        (localMovieEpisodes[args.key] || []).forEach(function (episode) {
            if (movieNameMock(episode.path).toLowerCase() === name.toLowerCase()) {
                matched = episode.path;
            }
        });
        if (!matched && found.folder) {
            matched = found.folder.replace(/[\\/]+$/, "") + "/" + name;
        }
        return { status: "ok", error: null, path: matched };
    }

    // My Games: a tiny in-memory index so the destination paints real cards and
    // the pill/removal round-trips work. Nothing is launched or written to disk.
    var localGames = [
        {
            key: "thegamesdb:1024",
            title: "Night Circuit",
            year: 2021,
            genre: "Racing",
            coverUrl: "",
            folder: "C:/Games/Night Circuit",
            executable: "C:/Games/Night Circuit/NightCircuit.exe",
            addedAt: 1735689600,
            lastPlayedAt: 1736294400,
            playtimeSeconds: 12240,
            state: "ready",
            running: false
        },
        {
            key: "thegamesdb:2048",
            title: "The Long Orchard",
            year: 2018,
            genre: "Adventure",
            coverUrl: "",
            folder: null,
            executable: null,
            addedAt: 1735776000,
            lastPlayedAt: 0,
            playtimeSeconds: 0,
            state: "unlinked",
            running: false
        },
        {
            key: "folder:C:/Games/Old Harbour",
            title: "Old Harbour",
            year: 0,
            genre: "",
            coverUrl: "",
            folder: "C:/Games/Old Harbour",
            executable: null,
            addedAt: 1735862400,
            lastPlayedAt: 0,
            playtimeSeconds: 0,
            state: "missing",
            running: false
        }
    ];
    // The check suite presses Play twice and asserts one launch reached the mock.
    var localGamePlays = 0;
    var localGameStops = 0;
    var localGameLaunchAdds = 0;
    var localGameLaunchSelects = 0;

    // Every launch file a row can start. The ready demo row lists the file
    // detection picked plus a launcher; a drop or browse appends a custom one.
    var localGameLaunchFiles = {
        "thegamesdb:1024": [
            {
                path: "C:/Games/Night Circuit/NightCircuit.exe",
                name: "NightCircuit.exe",
                relative: "NightCircuit.exe",
                custom: false,
                selected: true,
                recommended: true
            },
            {
                path: "C:/Games/Night Circuit/Launcher.exe",
                name: "Launcher.exe",
                relative: "Launcher.exe",
                custom: false,
                selected: false,
                recommended: false
            }
        ]
    };

    function localGamesReply() {
        return {
            status: "ok",
            error: null,
            games: localGames.map(function (game) { return Object.assign({}, game); })
        };
    }

    function localGameLaunchReply(key) {
        return {
            status: "ok",
            error: null,
            key: key,
            files: (localGameLaunchFiles[key] || []).map(function (file) {
                return Object.assign({}, file);
            }),
            games: localGames.map(function (game) { return Object.assign({}, game); })
        };
    }

    function loadLocalGamesMock() {
        return localGamesReply();
    }

    function addLocalGameMock(args) {
        args = args || {};
        if (!args.key) {
            return { status: "error", error: "The game has no catalogue id.", games: [] };
        }
        if (!localGames.some(function (game) { return game.key === args.key; })) {
            localGames.push({
                key: String(args.key),
                title: args.title || "Untitled game",
                year: Number(args.year) || 0,
                genre: args.genre || "",
                coverUrl: args.coverUrl || "",
                folder: null,
                executable: null,
                addedAt: Math.floor(Date.now() / 1000),
                lastPlayedAt: 0,
                playtimeSeconds: 0,
                state: "unlinked",
                running: false
            });
        }
        return localGamesReply();
    }

    function addLocalGameFolderMock(args) {
        args = args || {};
        if (!args.path) {
            return { status: "error", error: "Choose a game folder first.", games: [] };
        }
        if (!localGames.some(function (game) { return game.folder === args.path; })) {
            localGames.push({
                key: "folder:" + args.path,
                title: String(args.path).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Untitled game",
                year: 0,
                genre: "",
                coverUrl: "",
                folder: args.path,
                executable: null,
                addedAt: Math.floor(Date.now() / 1000),
                lastPlayedAt: 0,
                playtimeSeconds: 0,
                state: "nofile",
                running: false
            });
        }
        return localGamesReply();
    }

    function linkLocalGameFolderMock(args) {
        args = args || {};
        var found = null;
        localGames.forEach(function (game) {
            if (game.key === args.key) found = game;
        });
        if (!found) {
            return { status: "error", error: "That game is not in My Games.", games: [] };
        }
        found.folder = args.path || found.folder;
        found.executable = null;
        found.state = "nofile";
        localGameLaunchFiles[found.key] = [];
        return localGamesReply();
    }

    function loadLocalGameLaunchFilesMock(args) {
        args = args || {};
        if (!localGames.some(function (game) { return game.key === args.key; })) {
            return { status: "error", error: "That game is not in My Games.", key: args.key, files: [], games: [] };
        }
        return localGameLaunchReply(args.key);
    }

    function addLocalGameLaunchFileMock(args) {
        args = args || {};
        var found = null;
        localGames.forEach(function (game) {
            if (game.key === args.key) found = game;
        });
        if (!found) {
            return { status: "error", error: "That game is not in My Games.", key: args.key, files: [], games: [] };
        }
        if (!args.path) {
            return { status: "error", error: "That launch file is not readable.", key: args.key, files: [], games: [] };
        }
        var files = localGameLaunchFiles[args.key] || [];
        var name = String(args.path).split(/[\\/]/).pop();
        var existing = files.filter(function (file) { return file.path === args.path; })[0];
        if (!existing) {
            files.forEach(function (file) { file.selected = false; });
            files.push({
                path: String(args.path),
                name: name,
                relative: name,
                custom: true,
                selected: true,
                recommended: false
            });
            localGameLaunchAdds += 1;
        }
        files.forEach(function (file) {
            file.selected = file.path === args.path;
        });
        localGameLaunchFiles[args.key] = files;
        found.executable = String(args.path);
        found.state = "ready";
        return localGameLaunchReply(args.key);
    }

    function selectLocalGameExecutableMock(args) {
        args = args || {};
        var files = localGameLaunchFiles[args.key] || [];
        var chosen = files.filter(function (file) { return file.path === args.path; })[0];
        if (!chosen) {
            return {
                status: "error",
                error: "That launch file is not in the list.",
                key: args.key,
                files: [],
                games: []
            };
        }
        files.forEach(function (file) { file.selected = file.path === args.path; });
        var found = null;
        localGames.forEach(function (game) {
            if (game.key === args.key) found = game;
        });
        if (found) {
            found.executable = chosen.path;
            found.state = "ready";
        }
        localGameLaunchSelects += 1;
        return localGameLaunchReply(args.key);
    }

    function resolveLocalGameDropMock(args) {
        args = args || {};
        var files = localGameLaunchFiles[args.key] || [];
        var match = files.filter(function (file) {
            return file.name.toLowerCase() === String(args.name || "").toLowerCase();
        })[0];
        return { status: "ok", error: null, path: match ? match.path : null };
    }

    function removeLocalGameMock(args) {
        args = args || {};
        localGames = localGames.filter(function (game) { return game.key !== args.key; });
        return localGamesReply();
    }

    function playLocalGameMock(args) {
        args = args || {};
        var found = null;
        var live = null;
        localGames.forEach(function (game) {
            if (game.key === args.key) found = game;
            if (game.running) live = game;
        });
        if (!found) {
            return { status: "error", error: "That game is not in My Games." };
        }
        if (live) {
            return {
                status: "error",
                error: live.key === found.key
                    ? "This game is already running."
                    : "Another game is already running. Stop it first.",
                games: []
            };
        }
        if (found.state === "ready") {
            localGamePlays += 1;
            found.lastPlayedAt = Math.floor(Date.now() / 1000);
            found.running = true;
            return localGamesReply();
        }
        return {
            status: "error",
            error: found.state === "unlinked"
                ? "Link a game folder first."
                : "No game file was found in this folder.",
            games: []
        };
    }

    function stopLocalGameMock(args) {
        args = args || {};
        var found = null;
        localGames.forEach(function (game) {
            if (game.key === args.key) found = game;
        });
        if (!found) {
            return { status: "error", error: "That game is not in My Games.", games: [] };
        }
        if (!found.running) {
            return { status: "error", error: "That game is not running.", games: [] };
        }
        found.running = false;
        localGameStops += 1;
        return localGamesReply();
    }

    function refreshLibraryArtMock() {
        library.artQueue = library.items
            .filter(function (item) { return !!item.artUrl; })
            .map(function (item) {
                return { id: libraryKeyOf(item), dataUri: libraryArtFor(item) };
            });
        library.artEmitted = 0;
        library.artDone = library.artQueue.length === 0;
        return library.artQueue.length === 0 ? -1 : library.artQueue.length;
    }

    function pollLibraryArtMock() {
        if (!library.artQueue) {
            return -1;
        }
        for (var i = 0; i < 2 && library.artQueue.length > 0; i++) {
            emit("libraryArt", library.artQueue.shift());
            library.artEmitted += 1;
        }
        if (library.artQueue.length === 0) {
            library.artDone = true;
            return -1;
        }
        return library.artQueue.length;
    }

    function saveLibraryMock(args) {
        args = args || {};
        if (!args.id) {
            return { status: "error", error: "Cannot save an item without an id.", items: library.items.map(cloneLibraryItem) };
        }
        var previous = null;
        library.items.forEach(function (item) {
            if (libraryKeyOf(item) === (args.form || "movie") + ":" + String(args.id)) {
                previous = item;
            }
        });
        var savedId = previous && previous.savedId != null ? previous.savedId : library.nextSavedId++;
        var beforeIds = previous ? (previous.collectionIds || []).slice() : [];
        var afterIds = Array.isArray(args.collectionIds)
            ? args.collectionIds.slice()
            : beforeIds.slice();
        beforeIds.forEach(function (collectionId) {
            if (afterIds.indexOf(collectionId) < 0) {
                delete library.memberAddedAt[collectionId + ":" + savedId];
            }
        });
        afterIds.forEach(function (collectionId) {
            if (beforeIds.indexOf(collectionId) < 0) {
                library.memberSeq += 1;
                library.memberAddedAt[collectionId + ":" + savedId] = library.memberSeq;
            }
        });
        var saved = {
            savedId: savedId,
            id: String(args.id),
            form: args.form || "movie",
            title: args.title || "Untitled",
            creator: args.creator || "",
            year: Number(args.year) || 0,
            meta: args.meta || "",
            rating: args.rating || "",
            artUrl: args.artUrl || "",
            overview: args.overview || "",
            watchlist: !!args.watchlist,
            favorite: !!args.favorite,
            status: args.status || "want",
            progress: Number(args.progress) || 0,
            note: args.note || "",
            savedAt: args.savedAt || new Date().toISOString(),
            // Membership is derived from `saved`, never from the card: the
            // shelves a row already belongs to survive a star toggle.
            collectionIds: afterIds
        };
        var key = libraryKeyOf(saved);
        var index = -1;
        library.items.forEach(function (item, i) {
            if (libraryKeyOf(item) === key) {
                index = i;
            }
        });
        if (index >= 0) {
            library.items[index] = saved;
        } else {
            library.items.unshift(saved);
        }
        library.saves += 1;
        console.log("[preview] library saved: " + key);
        return libraryReply();
    }

    function removeLibraryMock(args) {
        var key = args && args.key;
        library.items = library.items.filter(function (item) {
            if (libraryKeyOf(item) !== key) return true;
            (item.collectionIds || []).forEach(function (collectionId) {
                delete library.memberAddedAt[collectionId + ":" + item.savedId];
            });
            return false;
        });
        library.removes += 1;
        console.log("[preview] library removed: " + key);
        return libraryReply();
    }

    // -------------------------------------------------------------- collections

    function saveCollectionMock(args) {
        args = args || {};
        var name = String(args.name || "").trim();
        var accent = args.accent || "violet";
        if (!name) {
            return libraryError("name: A collection needs a name.");
        }
        if (["pink", "violet", "cyan", "lime"].indexOf(accent) < 0) {
            return libraryError("accent: Unknown collection colour.");
        }
        var id = Number(args.id) || 0;
        var taken = library.collections.some(function (collection) {
            return collection.id !== id && collection.name === name;
        });
        if (taken) {
            return libraryError("name: That name is already taken.");
        }
        var blurb = String(args.blurb || "").trim();
        if (id) {
            var shelf = library.collections.filter(function (collection) {
                return collection.id === id;
            })[0];
            if (!shelf) {
                return libraryError("collection: That collection is gone.");
            }
            shelf.name = name;
            shelf.accent = accent;
            shelf.blurb = blurb;
        } else {
            id = library.collections.reduce(function (max, collection) {
                return Math.max(max, collection.id);
            }, 0) + 1;
            library.collections.push({ id: id, name: name, accent: accent, blurb: blurb });
        }
        library.collectionSaves += 1;
        console.log("[preview] collection saved: " + name);
        return libraryReply();
    }

    function deleteCollectionMock(args) {
        var id = Number(args && args.id);
        library.collections = library.collections.filter(function (collection) {
            return collection.id !== id;
        });
        Object.keys(library.memberAddedAt).forEach(function (key) {
            if (key.indexOf(id + ":") === 0) delete library.memberAddedAt[key];
        });
        library.items.forEach(function (item) {
            item.collectionIds = (item.collectionIds || []).filter(function (held) {
                return held !== id;
            });
        });
        library.collectionDeletes += 1;
        console.log("[preview] collection deleted: " + id);
        return libraryReply();
    }

    function setCollectionMemberMock(args) {
        args = args || {};
        var id = Number(args.collectionId);
        var key = args.key;
        var member = !!args.member;
        var item = library.items.filter(function (row) {
            return libraryKeyOf(row) === key;
        })[0];
        if (!item) {
            return libraryError("key: That item is not in My Saved.");
        }
        var held = item.collectionIds || [];
        var memberKey = id + ":" + item.savedId;
        if (member && held.indexOf(id) < 0) {
            item.collectionIds = held.concat([id]);
            library.memberSeq += 1;
            library.memberAddedAt[memberKey] = library.memberSeq;
        } else if (!member) {
            item.collectionIds = held.filter(function (other) { return other !== id; });
            delete library.memberAddedAt[memberKey];
        }
        library.memberWrites += 1;
        console.log("[preview] collection member: " + key + " -> " + id + " = " + member);
        return libraryReply();
    }

    function loadLlm() {
        llm.loads += 1;
        return llmReply();
    }

    function themeReply(id) {
        return {
            status: "ok",
            error: null,
            theme: id || theme.id,
            themes: THEMES,
            backdrops: THEMES.map(function (t) {
                var tuning = backdrop.tunings[t.id];
                return {
                    theme: t.id,
                    brightness: tuning ? tuning.brightness : 1,
                    blur: tuning ? tuning.blur : 0
                };
            })
        };
    }

    function loadTheme() {
        theme.loads += 1;
        return themeReply();
    }

    function saveTheme(args) {
        var id = args && typeof args.theme === "string" ? args.theme.trim() : "";
        if (!THEMES.some(function (t) { return t.id === id; })) {
            theme.saves += 1;
            var rejected = themeReply();
            rejected.status = "error";
            rejected.error = "theme: unknown theme: " + id;
            return rejected;
        }
        theme.id = id;
        theme.saves += 1;
        console.log("[preview] theme saved: " + id);
        return themeReply(id);
    }

    function saveBackdrop(args) {
        var id = args && typeof args.theme === "string" ? args.theme.trim() : "";
        if (!THEMES.some(function (t) { return t.id === id; })) {
            var rejected = themeReply();
            rejected.status = "error";
            rejected.error = "theme: unknown theme: " + id;
            return rejected;
        }
        var brightness = Number(args.brightness);
        var blur = Number(args.blur);
        backdrop.tunings[id] = {
            brightness: isFinite(brightness) ? Math.min(1.5, Math.max(0.5, brightness)) : 1,
            blur: isFinite(blur) ? Math.min(16, Math.max(0, blur)) : 0
        };
        backdrop.saves += 1;
        console.log("[preview] backdrop saved: " + id
            + " brightness=" + backdrop.tunings[id].brightness
            + " blur=" + backdrop.tunings[id].blur);
        return themeReply();
    }

    function saveLlm(args) {
        args = args || {};
        var typed = typeof args.apiKey === "string" ? args.apiKey.trim() : "";
        var key = typed || llm.apiKey;
        if (!key) {
            return llmError("apiKey", "required — enter a key");
        }
        var baseUrl = String(args.baseUrl || "").trim().replace(/\/+$/, "");
        var model = String(args.model || "").trim();
        if (!baseUrl) {
            return llmError("baseUrl", "required");
        }
        if (!model) {
            return llmError("model", "required");
        }

        // Same normalization the record applies, so the harness sees the
        // clamped values the page will paint.
        llm.apiKey = key;
        llm.baseUrl = baseUrl;
        llm.model = model;
        llm.timeoutSeconds = clamp(Number(args.timeoutSeconds) || 60, 10, 300);
        llm.titles = clamp(Number(args.titles) || 10, 1, 50);
        llm.temperature = clampDecimal(args.temperature, 0.7, 0, 2);
        llm.saves += 1;
        console.log("[preview] settings saved, hasApiKey=" + !!llm.apiKey);
        return llmReply();
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, Math.round(value)));
    }

    function clampDecimal(value, fallback, min, max) {
        var parsed = Number(value);
        if (!Number.isFinite(parsed)) parsed = fallback;
        return Math.max(min, Math.min(max, parsed));
    }

    // ---------------------------------------------------------------- account

    /* The gate, shaped like AccountController: the launch read answers a screen
     * synchronously, and every request bumps one generation and parks one
     * outcome. The page drains pollSignUp until it answers something other than
     * "pending", so two pending polls are the mock's copy of the IO worker's
     * head start — the same cadence the frontend's own account test fakes. */

    var ACCOUNT_SCENARIOS = ["signup", "verify", "signuperror", "signin"];
    var SIGNUP_CODE = "123456";
    /* The sign-in scenario starts signed out; this is the one password it
     * accepts, the same one the gate tests type. A reset replaces it. */
    var SIGNIN_PASSWORD = "Starry-Night-1889";
    var RESET_CODE = "654321";
    var INVALID_CREDENTIALS = "email or password is incorrect";
    var CODE_SENT_NOTICE = "check your inbox for the code";
    var RESET_CODE_SENT_NOTICE =
        "if that address has an account, a code is on its way";
    var RESET_DONE_NOTICE =
        "your password has been updated — sign in with your new password";
    // The real FetchError.uiMessage strings, so the page's lines read exactly
    // as they do against the shipped controller.
    var CODE_INVALID = "that code is wrong or has expired";
    var EMAIL_NOT_CONFIGURED = "email is not configured; see docs/account.md";

    var NOT_LOGGED_IN = "you are not signed in";

    var account = {
        // A gate scenario always loads unclaimed, so loadAccount answers
        // "signup" and the page's code screen only opens through requestSignUp.
        pending: false,
        pendingName: "",
        pendingEmail: "",
        pendingUsername: "",
        claimed: null,      // the confirmed AccountView once the code lands
        status: "idle",     // the last account reply the mock answered
        generation: 0,
        slot: null,         // { generation, polls, outcome } — one in flight
        loads: 0,
        signUps: 0,
        resends: 0,
        confirms: 0,
        profileSaves: 0,
        signedIn: scenario !== "signin",
        signIns: 0,
        signOuts: 0,
        rememberedSignIns: 0,
        unrememberedSignIns: 0,
        resetEmail: "",
        resetPending: false,
        passwordResets: 0,
        passwordResetConfirms: 0
    };

    function accountReply(status, extra) {
        return Object.assign(
            { status: status, error: null, account: null, notice: null },
            extra || {}
        );
    }

    /** A fresh AccountView, so a reply can never alias the fixture table. */
    function accountView(source) {
        return {
            id: source.id,
            name: source.name,
            email: source.email,
            createdAt: source.createdAt,
            username: source.username == null ? null : source.username,
            photo: source.photo == null ? null : source.photo,
            banner: source.banner == null ? null : source.banner
        };
    }

    /** Mirrors AccountService.sanitizeUsername; empty when too short. */
    function sanitizeUsername(raw) {
        if (raw == null) {
            return "";
        }
        var cleaned = String(raw).trim().toLowerCase()
            .replace(/[^a-z0-9._]+/g, ".")
            .replace(/\.{2,}/g, ".")
            .replace(/^\.+|\.+$/g, "");
        if (cleaned.length > 24) {
            cleaned = cleaned.substring(0, 24).replace(/\.+$/, "");
        }
        return cleaned.length >= 3 ? cleaned : "";
    }

    /** Mirrors AccountService.deriveUsername at signup. */
    function deriveUsername(name, email, userId) {
        var fromName = sanitizeUsername(name);
        if (fromName.length >= 3) {
            return fromName;
        }
        var at = email == null ? -1 : email.indexOf("@");
        var local = at > 0 ? email.substring(0, at) : "";
        var fromEmail = sanitizeUsername(local);
        if (fromEmail.length >= 3) {
            return fromEmail;
        }
        return "user" + userId;
    }

    /** Who a signed-in launch answers with: the fixture, or the confirmed row. */
    function signedInAccount() {
        return account.claimed ? accountView(account.claimed) : accountView(fixtures.account);
    }

    /** A gate scenario starts unclaimed; every content scenario stays signed in. */
    function gateScenario() {
        return ACCOUNT_SCENARIOS.indexOf(scenario) >= 0;
    }

    /** The address that owns the claimed row, or null before signup claims it. */
    function claimedEmail() {
        if (account.claimed) {
            return String(account.claimed.email).toLowerCase();
        }
        if (scenario === "signin" || !gateScenario()) {
            return String(fixtures.account.email).toLowerCase();
        }
        return null;
    }

    /** The row saveProfile edits, or null when there is no claimed session. */
    function activeProfile() {
        if (!account.signedIn) {
            return null;
        }
        if (account.claimed) {
            return account.claimed;
        }
        return gateScenario() ? null : fixtures.account;
    }

    /** Base64 decode length, or -1 when the payload is not valid base64. */
    function base64Length(payload) {
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(payload) || payload.length % 4 !== 0) {
            return -1;
        }
        try {
            return atob(payload).length;
        } catch (error) {
            return -1;
        }
    }

    function validMedia(field, payload, maxBytes, tooBig) {
        var length = base64Length(payload);
        if (length < 0) {
            return { error: field + ": the file is not valid base64" };
        }
        if (length === 0) {
            return { error: field + ": the file is empty" };
        }
        if (length > maxBytes) {
            return { error: field + ": " + tooBig };
        }
        return { value: payload };
    }

    /** Mirrors AccountService.saveProfile's rules and error wording. */
    function saveProfileMock(args) {
        args = args || {};
        account.profileSaves += 1;

        var reply;
        if (scenario === "profileerror") {
            reply = accountReply("error", { error: "name: use at most 48 characters" });
        } else if (!activeProfile()) {
            reply = accountReply("error", { error: NOT_LOGGED_IN });
        } else {
            var name = String(args.name == null ? "" : args.name).trim();
            var username = String(args.username == null ? "" : args.username).trim();
            var email = String(args.email == null ? "" : args.email).trim().toLowerCase();
            var photo = args.photo == null || String(args.photo).trim() === ""
                ? null : String(args.photo).trim();
            var banner = args.banner == null || String(args.banner).trim() === ""
                ? null : String(args.banner).trim();
            var failure = null;
            var cleanPhoto = null;
            var cleanBanner = null;

            if (name.length < 2) {
                failure = "name: enter at least 2 characters";
            } else if (name.length > 48) {
                failure = "name: use at most 48 characters";
            } else if (!/^[A-Za-z0-9._]{3,24}$/.test(username)) {
                failure = "username: use 3-24 letters, numbers, dots or underscores";
            } else if (email.length === 0 || email.length > 254
                    || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
                failure = "email: enter a valid email address";
            } else if (photo != null) {
                var photoMatch = /^data:image\/[A-Za-z0-9.+-]+;base64,([\s\S]+)$/.exec(photo);
                if (!photoMatch) {
                    failure = "photo: choose an image file";
                } else {
                    var checkedPhoto = validMedia("photo", photoMatch[1],
                        2 * 1024 * 1024, "the image must be under 2 MB");
                    if (checkedPhoto.error) {
                        failure = checkedPhoto.error;
                    } else {
                        cleanPhoto = photo;
                    }
                }
            }
            if (failure == null && banner != null) {
                var bannerImage = /^data:image\/[A-Za-z0-9.+-]+;base64,([\s\S]+)$/.exec(banner);
                if (bannerImage) {
                    var checkedBannerImage = validMedia("banner", bannerImage[1],
                        2 * 1024 * 1024, "the image must be under 2 MB");
                    if (checkedBannerImage.error) {
                        failure = checkedBannerImage.error;
                    } else {
                        cleanBanner = banner;
                    }
                } else {
                    var bannerVideo = /^data:video\/[A-Za-z0-9.+-]+;base64,([\s\S]+)$/.exec(banner);
                    if (!bannerVideo) {
                        failure = "banner: choose an image or video file";
                    } else {
                        var checkedBannerVideo = validMedia("banner", bannerVideo[1],
                            8 * 1024 * 1024, "the clip must be under 8 MB");
                        if (checkedBannerVideo.error) {
                            failure = checkedBannerVideo.error;
                        } else {
                            cleanBanner = banner;
                        }
                    }
                }
            }

            if (failure) {
                reply = accountReply("error", { error: failure });
            } else {
                var current = activeProfile();
                account.claimed = {
                    id: current.id,
                    name: name,
                    email: email,
                    createdAt: current.createdAt,
                    username: username,
                    photo: cleanPhoto,
                    banner: cleanBanner
                };
                reply = accountReply("ok", { account: signedInAccount() });
            }
        }
        account.status = reply.status;
        console.log("[preview] saveProfile → " + reply.status
            + (reply.error ? " (" + reply.error + ")" : ""));
        return reply;
    }

    function loadAccountMock() {
        account.loads += 1;
        var reply;
        if (scenario === "signin") {
            // The sign-in scenario is the claimed-profile-no-session launch.
            reply = account.signedIn
                ? accountReply("ok", { account: signedInAccount() })
                : accountReply("signed-out");
        } else {
            reply = gateScenario() && !account.claimed
                ? accountReply("signup")
                : accountReply("ok", { account: signedInAccount() });
        }
        account.status = reply.status;
        console.log("[preview] loadAccount → " + reply.status + " scenario=" + scenario);
        return reply;
    }

    /** One request, one generation, one parked outcome (LatestResult's slot). */
    function parkAccount(outcome) {
        account.generation += 1;
        account.slot = { generation: account.generation, polls: 0, outcome: outcome };
        account.status = "pending";
        return account.generation;
    }

    function requestSignUpMock(args) {
        args = args || {};
        account.signUps += 1;

        if (scenario === "signuperror") {
            // A missing mail.conf leaves nothing written and no code live, so a
            // later resend still has no parked signup to work on.
            console.log("[preview] signup refused: " + EMAIL_NOT_CONFIGURED);
            return parkAccount(accountReply("error", { error: EMAIL_NOT_CONFIGURED }));
        }

        account.pending = true;
        account.pendingName = String(args.name || "").trim();
        account.pendingEmail = String(args.email || "").trim().toLowerCase();
        account.pendingUsername = deriveUsername(account.pendingName, account.pendingEmail,
            fixtures.account.id);
        console.log("[preview] signup code sent to " + account.pendingEmail);
        return parkAccount(accountReply("code-sent", { notice: CODE_SENT_NOTICE }));
    }

    function requestResendSignUpCodeMock() {
        account.resends += 1;
        if (!account.pending) {
            // AccountService.resendSignUpCode's BadInput("signup", "start again").
            return parkAccount(accountReply("error", { error: "signup: start again" }));
        }
        console.log("[preview] signup code re-sent to " + account.pendingEmail);
        return parkAccount(accountReply("code-sent", { notice: CODE_SENT_NOTICE }));
    }

    function requestConfirmSignUpMock(args) {
        account.confirms += 1;
        var code = String((args && args.code) || "").trim();

        if (!account.pending || code !== SIGNUP_CODE) {
            console.log("[preview] signup confirm refused: " + code);
            return parkAccount(accountReply("error", { error: CODE_INVALID }));
        }

        account.pending = false;
        account.claimed = {
            id: fixtures.account.id,
            name: account.pendingName || "Vincent",
            email: account.pendingEmail || fixtures.account.email,
            // The database stamps the row at signup, in epoch seconds.
            createdAt: Math.floor(Date.now() / 1000),
            username: account.pendingUsername || deriveUsername(account.pendingName,
                account.pendingEmail, fixtures.account.id),
            photo: null,
            banner: null
        };
        console.log("[preview] signup confirmed as " + account.claimed.name);
        return parkAccount(accountReply("ok", { account: signedInAccount() }));
    }

    function requestSignInMock(args) {
        args = args || {};
        account.signIns += 1;
        var email = String(args.email || "").trim().toLowerCase();
        var password = String(args.password || "");

        if (password !== SIGNIN_PASSWORD
            || email !== String(fixtures.account.email).toLowerCase()) {
            console.log("[preview] signin refused for " + email);
            return parkAccount(accountReply("error", { error: INVALID_CREDENTIALS }));
        }

        account.signedIn = true;
        account.claimed = account.claimed || accountView(fixtures.account);
        if (args.remember === false) {
            account.unrememberedSignIns += 1;
        } else {
            account.rememberedSignIns += 1;
        }
        console.log("[preview] signin accepted for " + email
            + " (remember=" + (args.remember !== false) + ")");
        return parkAccount(accountReply("ok", { account: signedInAccount() }));
    }

    function requestPasswordResetMock(args) {
        args = args || {};
        account.passwordResets += 1;
        var email = String(args.email || "").trim().toLowerCase();

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
            return parkAccount(accountReply("error", {
                error: "email: enter a valid email address"
            }));
        }

        // Enumeration-resistant: an unknown or unclaimed address answers the
        // same code-sent notice without recording a code.
        var claimed = claimedEmail();
        if (claimed !== null && email === claimed) {
            account.resetEmail = email;
            account.resetPending = true;
            console.log("[preview] reset code sent to " + email);
        } else {
            console.log("[preview] reset request for unknown address " + email);
        }
        return parkAccount(accountReply("code-sent", { notice: RESET_CODE_SENT_NOTICE }));
    }

    function requestConfirmPasswordResetMock(args) {
        args = args || {};
        account.passwordResetConfirms += 1;
        var email = String(args.email || "").trim().toLowerCase();
        var code = String(args.code || "").trim();
        var password = String(args.password || "");

        if (!account.resetPending || email !== account.resetEmail || code !== RESET_CODE) {
            console.log("[preview] reset confirm refused for " + email);
            return parkAccount(accountReply("error", { error: CODE_INVALID }));
        }
        if (password.length < 8) {
            return parkAccount(accountReply("error", {
                error: "choose a longer password"
            }));
        }

        account.resetPending = false;
        SIGNIN_PASSWORD = password;
        account.signedIn = false;
        account.claimed = account.claimed || accountView(fixtures.account);
        console.log("[preview] password reset for " + email);
        return parkAccount(accountReply("ok", { notice: RESET_DONE_NOTICE }));
    }

    /* AccountController.pollPasswordReset answers from the same slot. */
    function pollPasswordResetMock(args) {
        return pollSignUpMock(args);
    }

    /* AccountController.pollSignIn answers from the same slot as pollSignUp. */
    function pollSignInMock(args) {
        return pollSignUpMock(args);
    }

    /** One DELETE on the Java side, so it answers at once and parks nothing. */
    function requestSignOutMock() {
        account.signOuts += 1;
        account.signedIn = false;
        account.pending = false;
        account.slot = null;
        account.status = "signed-out";
        console.log("[preview] signed out");
        return accountReply("signed-out");
    }

    function pollSignUpMock(args) {
        var generation = args && args.generation;
        var slot = account.slot;

        // LatestResult only hands a caller its own generation; a superseded
        // drain keeps seeing pending, exactly like a cleared slot.
        if (!slot || slot.generation !== generation) {
            return accountReply("pending");
        }

        slot.polls += 1;
        if (slot.polls <= 2) {
            return accountReply("pending");
        }

        // Consumed once, like LatestResult.take.
        account.slot = null;
        account.status = slot.outcome.status;
        console.log("[preview] signup drain settled: " + slot.outcome.status);
        return slot.outcome;
    }

    window.krema = {
        invoke: function (command, args) {
            var form;

            if (FORM_BY_REQUEST[command]) {
                return Promise.resolve(request(FORM_BY_REQUEST[command], args));
            }
            if (FORM_BY_DATA[command]) {
                form = FORM_BY_DATA[command];
                return Promise.resolve(pollData(form, args));
            }
            if (FORM_BY_ART[command]) {
                return Promise.resolve(pollArt(FORM_BY_ART[command]));
            }
            if (FORM_BY_ART_REFRESH[command]) {
                return Promise.resolve(refreshArtMock(FORM_BY_ART_REFRESH[command]));
            }
            if (command === "requestSongDetail") {
                return Promise.resolve(requestDetail(args));
            }
            if (command === "pollSongDetail") {
                return Promise.resolve(pollDetail(args));
            }
            if (command === "pollSongDetailArt") {
                return Promise.resolve(pollSongDetailArt());
            }
            if (command === "pollSongDetailLyrics") {
                return Promise.resolve(pollSongDetailLyrics());
            }
            if (command === "requestMovieDetail") {
                return Promise.resolve(requestMovieDetail(args));
            }
            if (command === "pollMovieDetail") {
                return Promise.resolve(pollMovieDetail(args));
            }
            if (command === "pollMovieDetailArt") {
                return Promise.resolve(pollMovieDetailArt());
            }
            if (command === "requestBookDetail") {
                return Promise.resolve(requestBookDetail(args));
            }
            if (command === "pollBookDetail") {
                return Promise.resolve(pollBookDetail(args));
            }
            if (command === "pollBookDetailArt") {
                return Promise.resolve(pollBookDetailArt());
            }
            if (command === "requestGameDetail") {
                return Promise.resolve(requestGameDetail(args));
            }
            if (command === "pollGameDetail") {
                return Promise.resolve(pollGameDetail(args));
            }
            if (command === "pollGameDetailArt") {
                return Promise.resolve(pollGameDetailArt());
            }
            if (command === "loadLlmSettings") {
                return Promise.resolve(loadLlm());
            }
            if (command === "saveLlmSettings") {
                return Promise.resolve(saveLlm(args));
            }
            if (command === "loadTheme") {
                return Promise.resolve(loadTheme());
            }
            if (command === "saveTheme") {
                return Promise.resolve(saveTheme(args));
            }
            if (command === "saveBackdrop") {
                return Promise.resolve(saveBackdrop(args));
            }
            if (command === "loadLibrary") {
                return Promise.resolve(loadLibraryMock());
            }
            if (command === "loadLocalMusic") {
                return Promise.resolve(loadLocalMusicMock());
            }
            if (command === "saveLocalSongTags") {
                return Promise.resolve(saveLocalSongTagsMock());
            }
            if (command === "addLocalMusicFiles") {
                // The preview has no Java index to write to; acknowledge the
                // picked paths so the UI returns to the demo library.
                return Promise.resolve(loadLocalMusicMock());
            }
            if (command === "loadLocalGames") {
                return Promise.resolve(loadLocalGamesMock());
            }
            if (command === "addLocalGame") {
                return Promise.resolve(addLocalGameMock(args));
            }
            if (command === "addLocalGameFolder") {
                return Promise.resolve(addLocalGameFolderMock(args));
            }
            if (command === "linkLocalGameFolder") {
                return Promise.resolve(linkLocalGameFolderMock(args));
            }
            if (command === "removeLocalGame") {
                return Promise.resolve(removeLocalGameMock(args));
            }
            if (command === "playLocalGame") {
                return Promise.resolve(playLocalGameMock(args));
            }
            if (command === "stopLocalGame") {
                return Promise.resolve(stopLocalGameMock(args));
            }
            if (command === "loadLocalGameLaunchFiles") {
                return Promise.resolve(loadLocalGameLaunchFilesMock(args));
            }
            if (command === "addLocalGameLaunchFile") {
                return Promise.resolve(addLocalGameLaunchFileMock(args));
            }
            if (command === "selectLocalGameExecutable") {
                return Promise.resolve(selectLocalGameExecutableMock(args));
            }
            if (command === "resolveLocalGameDrop") {
                return Promise.resolve(resolveLocalGameDropMock(args));
            }
            if (command === "dialog:selectFolder" && args
                && /concept folder/i.test(args.title || "")) {
                // A real folder so the confirm dialog and the header can be walked
                // in preview; every other folder picker cancels.
                return Promise.resolve("~/Writing/Concepts");
            }
            if (command === "loadLocalBooks") {
                return Promise.resolve(loadLocalBooksMock());
            }
            if (command === "addLocalBook") {
                return Promise.resolve(addLocalBookMock(args));
            }
            if (command === "addLocalBookFile") {
                return Promise.resolve(addLocalBookFileMock(args));
            }
            if (command === "addLocalBookFolder") {
                return Promise.resolve(addLocalBookFolderMock(args));
            }
            if (command === "linkLocalBook") {
                return Promise.resolve(linkLocalBookMock(args));
            }
            if (command === "removeLocalBook") {
                return Promise.resolve(removeLocalBookMock(args));
            }
            if (command === "loadLocalBookFiles") {
                return Promise.resolve(loadLocalBookFilesMock(args));
            }
            if (command === "selectLocalBookFile") {
                return Promise.resolve(selectLocalBookFileMock(args));
            }
            if (command === "saveLocalBookProgress") {
                return Promise.resolve(saveLocalBookProgressMock(args));
            }
            if (command === "loadLocalMovies") {
                return Promise.resolve(loadLocalMoviesMock());
            }
            if (command === "addLocalMovie") {
                return Promise.resolve(addLocalMovieMock(args));
            }
            if (command === "addLocalMovieFile") {
                return Promise.resolve(addLocalMovieFileMock(args));
            }
            if (command === "addLocalMovieFolder") {
                return Promise.resolve(addLocalMovieFolderMock(args));
            }
            if (command === "linkLocalMovie") {
                return Promise.resolve(linkLocalMovieMock(args));
            }
            if (command === "removeLocalMovie") {
                return Promise.resolve(removeLocalMovieMock(args));
            }
            if (command === "loadLocalMovieFiles") {
                return Promise.resolve(loadLocalMovieFilesMock(args));
            }
            if (command === "selectLocalMovieFile") {
                return Promise.resolve(selectLocalMovieFileMock(args));
            }
            if (command === "saveLocalMovieProgress") {
                return Promise.resolve(saveLocalMovieProgressMock(args));
            }
            if (command === "refreshLocalMoviePosters") {
                return Promise.resolve(refreshLocalMoviePostersMock());
            }
            if (command === "pollLocalMoviePosters") {
                return Promise.resolve(pollLocalMoviePostersMock());
            }
            if (command === "loadLocalMovieEpisodes") {
                return Promise.resolve(loadLocalMovieEpisodesMock(args));
            }
            if (command === "setLocalMovieKind") {
                return Promise.resolve(setLocalMovieKindMock(args));
            }
            if (command === "addLocalMovieEpisodes") {
                return Promise.resolve(addLocalMovieEpisodesMock(args));
            }
            if (command === "selectLocalMovieEpisode") {
                return Promise.resolve(selectLocalMovieEpisodeMock(args));
            }
            if (command === "removeLocalMovieEpisode") {
                return Promise.resolve(removeLocalMovieEpisodeMock(args));
            }
            if (command === "reorderLocalMovieEpisodes") {
                return Promise.resolve(reorderLocalMovieEpisodesMock(args));
            }
            if (command === "saveLocalMovieEpisodeProgress") {
                return Promise.resolve(saveLocalMovieEpisodeProgressMock(args));
            }
            if (command === "resolveLocalMovieDrop") {
                return Promise.resolve(resolveLocalMovieDropMock(args));
            }
            if (command === "dialog:openFile"
                || command === "dialog:openFiles"
                || command === "dialog:selectFolder") {
                // Cancelling the picker is the honest preview behaviour.
                return Promise.resolve(null);
            }
            if (command === "refreshLibraryArt") {
                return Promise.resolve(refreshLibraryArtMock());
            }
            if (command === "pollLibraryArt") {
                return Promise.resolve(pollLibraryArtMock());
            }
            if (command === "saveLibraryItem") {
                return Promise.resolve(saveLibraryMock(args));
            }
            if (command === "removeLibraryItem") {
                return Promise.resolve(removeLibraryMock(args));
            }
            if (command === "saveCollection") {
                return Promise.resolve(saveCollectionMock(args));
            }
            if (command === "deleteCollection") {
                return Promise.resolve(deleteCollectionMock(args));
            }
            if (command === "setCollectionMember") {
                return Promise.resolve(setCollectionMemberMock(args));
            }
            if (command === "loadHomeSet") {
                return Promise.resolve(loadHomeMock());
            }
            if (command === "saveHomeSet") {
                return Promise.resolve(saveHomeMock(args));
            }
            if (command === "refreshHomeArt") {
                return Promise.resolve(refreshHomeArtMock());
            }
            if (command === "pollHomeArt") {
                return Promise.resolve(pollHomeArtMock());
            }
            if (command === "loadAccount") {
                return Promise.resolve(loadAccountMock());
            }
            if (command === "saveProfile") {
                return Promise.resolve(saveProfileMock(args));
            }
            if (command === "requestSignUp") {
                return Promise.resolve(requestSignUpMock(args));
            }
            if (command === "requestResendSignUpCode") {
                return Promise.resolve(requestResendSignUpCodeMock());
            }
            if (command === "requestConfirmSignUp") {
                return Promise.resolve(requestConfirmSignUpMock(args));
            }
            if (command === "pollSignUp") {
                return Promise.resolve(pollSignUpMock(args));
            }
            if (command === "requestSignIn") {
                return Promise.resolve(requestSignInMock(args));
            }
            if (command === "pollSignIn") {
                return Promise.resolve(pollSignInMock(args));
            }
            if (command === "requestPasswordReset") {
                return Promise.resolve(requestPasswordResetMock(args));
            }
            if (command === "requestConfirmPasswordReset") {
                return Promise.resolve(requestConfirmPasswordResetMock(args));
            }
            if (command === "pollPasswordReset") {
                return Promise.resolve(pollPasswordResetMock(args));
            }
            if (command === "requestSignOut") {
                return Promise.resolve(requestSignOutMock());
            }
            if (command === "loadSavedSearches") {
                return Promise.resolve(loadSavedSearchesMock());
            }
            if (command === "saveSavedSearch") {
                return Promise.resolve(saveSavedSearchMock(args));
            }
            if (command === "loadProjects") {
                return Promise.resolve(projectsReply());
            }
            if (command === "chooseConceptRoot") {
                // The canned library stays; only the folder label changes, so the
                // header, the confirm and the caption can all be seen in preview.
                if (!args || typeof args.path !== "string" || !args.path) {
                    return Promise.resolve({
                        status: "invalid", error: "no folder was picked", root: "", defaultRoot: ""
                    });
                }
                createRoot = args.path.replace(/[\/]+$/, "");
                return Promise.resolve(conceptRootReply());
            }
            if (command === "useDefaultConceptRoot") {
                createRoot = createDefaultRoot;
                return Promise.resolve(conceptRootReply());
            }
            if (command === "requestCreate") {
                return Promise.resolve(requestCreateMock(args));
            }
            if (command === "pollCreate") {
                return Promise.resolve(pollCreateMock(args));
            }
            if (command === "requestAdjust") {
                return Promise.resolve(requestAdjustMock(args));
            }
            if (command === "pollAdjust") {
                return Promise.resolve(pollAdjustMock(args));
            }
            if (command === "loadConcept") {
                return Promise.resolve(loadConceptMock(args));
            }
            if (command === "saveConcept") {
                return Promise.resolve(saveConceptMock(args));
            }
            if (command === "deleteConcept") {
                return Promise.resolve(deleteConceptMock(args));
            }
            if (command === "revealConcept") {
                return Promise.resolve({ status: "ok", error: null, path: args && args.path });
            }

            console.warn("[preview] unmocked command: " + command);
            return Promise.reject(new Error("preview: command not mocked: " + command));
        },

        on: function (eventName, handler) {
            if (!handlers[eventName]) {
                handlers[eventName] = [];
            }
            handlers[eventName].push(handler);
            console.log("[preview] subscribed " + eventName);
        }
    };

    // Read-only introspection for scripts and agents asserting on a run.
    // `status` and `artDone` are what preview/check.js waits on: a page is
    // settled when the data drain resolved and the artwork drain reported −1.
    window.__preview = {
        scenario: scenario,
        stats: function () {
            var g = active.gen;
            return {
                scenario: scenario,
                form: active.form,
                kind: active.kind,
                query: active.query,
                refresh: active.refresh,
                generation: g,
                status: status[g] || "idle",
                dataPolls: polls[g] || 0,
                delivered: (delivered[g] || []).length,
                artworkEmitted: emitted[g] || 0,
                artDone: !!artDone[g],
                detailGeneration: detail.gen,
                detailStatus: detail.status,
                detailPolls: detail.polls,
                detailArtEmitted: detail.artEmitted,
                detailArtDone: detail.artDone,
                detailLyrics: detail.lyrics ? detail.lyrics.status : "pending",
                movieDetailGeneration: movieDetail.gen,
                movieDetailStatus: movieDetail.status,
                movieDetailPolls: movieDetail.polls,
                movieDetailArtEmitted: movieDetail.artEmitted,
                movieDetailArtDone: movieDetail.artDone,
                bookDetailGeneration: bookDetail.gen,
                bookDetailStatus: bookDetail.status,
                bookDetailPolls: bookDetail.polls,
                bookDetailArtEmitted: bookDetail.artEmitted,
                bookDetailArtDone: bookDetail.artDone,
                gameDetailGeneration: gameDetail.gen,
                gameDetailStatus: gameDetail.status,
                gameDetailPolls: gameDetail.polls,
                gameDetailArtEmitted: gameDetail.artEmitted,
                gameDetailArtDone: gameDetail.artDone,
                libraryLoads: library.loads,
                librarySaves: library.saves,
                libraryRemoves: library.removes,
                collectionSaves: library.collectionSaves,
                collectionDeletes: library.collectionDeletes,
                collectionMemberWrites: library.memberWrites,
                libraryItems: library.items.length,
                libraryArtEmitted: library.artEmitted,
                libraryArtDone: library.artDone,
                localGamePlays: localGamePlays,
                localGameStops: localGameStops,
                localGameLaunchAdds: localGameLaunchAdds,
                localGameLaunchSelects: localGameLaunchSelects,
                homeLoads: home.loads,
                homeSaves: home.saves,
                homeArtEmitted: home.artEmitted,
                homeArtDone: home.artDone,
                homeCachedArt: Object.keys(home.art).length,
                homeRows: home.set ? ["movie", "music", "book", "game"].map(function (form) {
                    return ((home.set.rows && home.set.rows[form]) || []).length;
                }) : [],
                searchesLoads: searches.loads,
                searchesSaves: searches.saves,
                searchesReplaces: searches.replaces,
                searchesDuplicates: searches.duplicates,
                savedSearches: searches.entries.length,
                savedShelfCounts: searches.entries.map(function (entry) {
                    return Object.keys(entry.shelves || {}).reduce(function (sum, form) {
                        return sum + (entry.shelves[form] || []).length;
                    }, 0);
                }),
                settingsLoads: llm.loads,
                settingsSaves: llm.saves,
                settingsHasKey: !!llm.apiKey,
                settingsTemperature: llm.temperature,
                theme: theme.id,
                themeLoads: theme.loads,
                themeSaves: theme.saves,
                themeConfigPath: THEME_CONFIG_PATH,
                backdropSaves: backdrop.saves,
                backdrops: backdrop.tunings,
                accountStatus: account.status,
                accountLoads: account.loads,
                accountSignUps: account.signUps,
                accountResends: account.resends,
                accountConfirms: account.confirms,
                accountProfileSaves: account.profileSaves,
                accountSignIns: account.signIns,
                accountSignOuts: account.signOuts,
                accountRememberedSignIns: account.rememberedSignIns,
                accountUnrememberedSignIns: account.unrememberedSignIns,
                accountPasswordResets: account.passwordResets,
                accountPasswordResetConfirms: account.passwordResetConfirms
            };
        }
    };

    console.log("[preview] mock bridge installed, scenario=" + scenario);
})();
