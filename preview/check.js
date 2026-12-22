#!/usr/bin/env node
/* Headless UI checks — one command, pass or fail, no eyeballs.
 *
 * Boots the preview server on an ephemeral port, drives a headless Chromium
 * over the DevTools protocol, and asserts the invariants that were previously
 * verified by hand: card counts, per-form card shapes, the artwork stream
 * settling, placeholder fallback, overflow, the empty/error states, and the
 * supersede guard when the sidebar switcher is clicked quickly.
 *
 * No dependencies. Node 22 has global fetch and WebSocket, which is all a CDP
 * client needs. The browser is any local Chromium/Chrome (see findBrowser());
 * override with CHROME=/path/to/binary.
 *
 *   node preview/check.js
 *   node preview/check.js --verbose     # per-test stats and console output
 *
 * Exits 1 on any failure, so it can gate a commit.
 */
"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { startPreviewServer } = require("./serve.js");

const VERBOSE = process.argv.includes("--verbose");
// --page=frontend/dist runs the same assertions against a staged build.
const PAGE_ARG = process.argv.find((arg) => arg.startsWith("--page="));
const PAGE_DIR_ARG = PAGE_ARG ? PAGE_ARG.slice("--page=".length) : undefined;

// One hover contract test per skin, discovered from the sheets themselves. A
// fourth skin gets the runtime check without anyone remembering to add a test;
// a sheet missing from the page's registry fails the "paints the skin" check.
const THEME_IDS = fs.readdirSync(path.join(__dirname, "..", "frontend", "public"))
    .map((name) => /^theme-([a-z0-9]+)\.css$/.exec(name))
    .filter(Boolean)
    .map((match) => match[1])
    .sort();

// --------------------------------------------------------------- the browser

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function existsFile(p) {
    try {
        return fs.statSync(p).isFile();
    } catch (e) {
        return false;
    }
}

// Playwright and Puppeteer keep browsers in caches; using one means a machine
// that already runs end-to-end browser tests needs nothing installed.
function cachedBrowsers() {
    const home = os.homedir();
    const roots = [
        path.join(home, "Library", "Caches", "ms-playwright"),
        path.join(home, ".cache", "ms-playwright"),
        path.join(home, ".cache", "puppeteer"),
        path.join(home, ".cache", "puppeteer", "chrome")
    ];
    const found = [];

    roots.forEach((root) => {
        let entries;
        try {
            entries = fs.readdirSync(root, { withFileTypes: true });
        } catch (e) {
            return;
        }
        entries.filter((e) => e.isDirectory()).forEach((entry) => {
            const base = path.join(root, entry.name);
            [
                "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
                "chrome-mac/headless_shell",
                "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
                "chrome-linux/chrome",
                "chrome-linux64/chrome",
                "chrome-win/chrome.exe"
            ].forEach((rel) => {
                const candidate = path.join(base, rel);
                if (existsFile(candidate)) {
                    found.push(candidate);
                }
            });
        });
    });

    return found;
}

function findBrowser() {
    if (process.env.CHROME) {
        if (!existsFile(process.env.CHROME)) {
            throw new Error("CHROME is set but is not a file: " + process.env.CHROME);
        }
        return { binary: process.env.CHROME, headless: !/headless_shell/.test(process.env.CHROME) };
    }

    const installed = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser"
    ];

    const candidates = installed.concat(cachedBrowsers());
    const binary = candidates.find(existsFile);

    if (!binary) {
        throw new Error(
            "No Chromium/Chrome found. Install Chrome, or set CHROME=/path/to/binary.\n" +
            "Looked in:\n  " + candidates.join("\n  ")
        );
    }

    return { binary: binary, headless: !/headless_shell/.test(binary) };
}

function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once("error", reject);
        probe.listen(0, "127.0.0.1", () => {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
}

async function launchBrowser(browser) {
    const port = await freePort();
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vangogh-check-"));

    const args = [
        "--remote-debugging-port=" + port,
        "--user-data-dir=" + userDataDir,
        "--remote-allow-origins=*",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-background-networking",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        // macOS marks a window occluded when another app covers it, and an
        // occluded page is a different page: rAF stops (so the rail flow never
        // advances) and timers throttle (so a detail load outruns its wait).
        // The suite ran green behind an editor and failed in front of one until
        // these two flags pinned the page visible.
        "--disable-backgrounding-occluded-windows",
        "--disable-features=CalculateNativeWinOcclusion",
        "--disable-sync",
        "--metrics-recording-only",
        "--hide-scrollbars",
        "--mute-audio",
        "--window-size=1280,900",
        "about:blank"
    ];
    if (browser.headless) {
        args.unshift("--headless=new");
    }

    const child = spawn(browser.binary, args, { stdio: "ignore" });
    let exited = false;
    child.on("exit", () => { exited = true; });

    const base = "http://127.0.0.1:" + port;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
        if (exited) {
            throw new Error("browser exited before DevTools was ready: " + browser.binary);
        }
        try {
            const res = await fetch(base + "/json/version");
            if (res.ok) {
                await res.json();
                return { port: port, base: base, child: child, userDataDir: userDataDir };
            }
        } catch (e) {
            // not listening yet
        }
        await sleep(100);
    }

    child.kill("SIGKILL");
    throw new Error("browser DevTools did not come up on port " + port);
}

async function stopBrowser(handle) {
    if (!handle) {
        return;
    }
    try {
        const res = await fetch(handle.base + "/json/version");
        const info = await res.json();
        const ws = new WebSocket(info.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
            ws.addEventListener("open", () => resolve(), { once: true });
            ws.addEventListener("error", reject, { once: true });
        });
        ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
        ws.close();
        await sleep(200);
    } catch (e) {
        // fall through to the signal path
    }
    try {
        handle.child.kill("SIGKILL");
    } catch (e) {
        // already gone
    }
    try {
        fs.rmSync(handle.userDataDir, { recursive: true, force: true });
    } catch (e) {
        // temp dir, best effort
    }
}

// ------------------------------------------------------------------- a page

const SETTLE = `(() => {
    const s = window.__preview && window.__preview.stats();
    if (!s) return false;
    if (s.status === "error") return true;
    return s.status === "done" && s.artDone;
})()`;

const DOM_STATS = `JSON.stringify({
    title: document.getElementById("sectionTitle").textContent,
    cards: document.querySelectorAll("#movieGrid .movie-card:not(.skeleton-card)").length,
    skeletons: document.querySelectorAll("#movieGrid .skeleton-card").length,
    cardClass: (document.querySelector("#movieGrid .movie-card:not(.skeleton-card)") || {}).className || "",
    withArt: document.querySelectorAll("#movieGrid .poster-img:not(.hidden)").length,
    placeholders: document.querySelectorAll("#movieGrid .poster-placeholder:not(.hidden)").length,
    broken: [...document.querySelectorAll("#movieGrid .poster-img")]
        .filter(i => i.getAttribute("src") && i.complete && i.naturalWidth === 0).length,
    // Real overflow = text painting outside its card. Deliberate ellipsis
    // (nowrap + text-overflow) and deliberate line clamping both keep text
    // inside the box, so they must not be flagged. Comparing scrollHeight to
    // clientHeight would flag every clamped title as a bug.
    overflowing: [...document.querySelectorAll("#movieGrid .movie-card")].filter(card => {
        const cr = card.getBoundingClientRect();
        return [...card.querySelectorAll(".card-title, .card-subtitle, .card-meta-item")]
            .some(el => {
                const r = el.getBoundingClientRect();
                return r.right > cr.right + 1 || r.left < cr.left - 1 || r.bottom > cr.bottom + 1;
            });
    }).length,
    gridOverflow: (() => {
        const grid = document.getElementById("movieGrid");
        return grid ? Math.max(0, grid.scrollWidth - grid.clientWidth) : 0;
    })(),
    titles: [...document.querySelectorAll("#movieGrid .card-title")].map(e => e.textContent),
    subtitle: (document.querySelector("#movieGrid .card-subtitle") || {}).textContent || "",
    emptyText: (document.querySelector("#movieGrid .empty-state p") || {}).textContent || "",
    meta: [...document.querySelectorAll("#movieGrid .movie-card:not(.skeleton-card)")]
        .map(c => [...c.querySelectorAll(".card-meta-item")].map(e => e.textContent).join(" / "))
})`;

class Page {
    constructor(port, id, wsUrl) {
        this.port = port;
        this.id = id;
        this.wsUrl = wsUrl;
        this.ws = null;
        this.seq = 0;
        this.pending = new Map();
        this.errors = [];
        this.loaded = false;
        this.loadWaiters = [];
    }

    static async open(browser, url) {
        const res = await fetch(browser.base + "/json/new", { method: "PUT" });
        if (!res.ok) {
            throw new Error("/json/new failed with HTTP " + res.status);
        }
        const target = await res.json();
        const page = new Page(browser.port, target.id, target.webSocketDebuggerUrl);
        await page.connect();
        await page.send("Runtime.enable");
        await page.send("Page.enable");
        // A hidden page is a different page: rAF stops and timers throttle, so
        // the rail flow never advances and a detail load can outrun its wait.
        // Chromium marks a window hidden when another app covers it, which made
        // this suite fail on a machine where the browser sat behind the editor.
        await page.send("Page.bringToFront").catch(() => {});
        await page.goto(url);
        return page;
    }

    connect() {
        return new Promise((resolve, reject) => {
            this.ws = new WebSocket(this.wsUrl);
            this.ws.addEventListener("open", () => resolve(), { once: true });
            this.ws.addEventListener("error", () => reject(new Error("CDP socket failed: " + this.wsUrl)), { once: true });
            this.ws.addEventListener("message", (event) => this.onMessage(event.data));
        });
    }

    onMessage(raw) {
        let msg;
        try {
            msg = JSON.parse(raw);
        } catch (e) {
            return;
        }

        if (msg.id && this.pending.has(msg.id)) {
            const waiter = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) {
                waiter.reject(new Error(msg.error.message || "CDP error"));
            } else {
                waiter.resolve(msg.result);
            }
            return;
        }

        if (msg.method === "Page.loadEventFired") {
            this.loaded = true;
            this.loadWaiters.splice(0).forEach((fn) => fn());
            return;
        }

        if (msg.method === "Runtime.exceptionThrown") {
            const d = msg.params.exceptionDetails || {};
            this.errors.push((d.exception && d.exception.description) || d.text || "uncaught exception");
            return;
        }

        if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
            const text = (msg.params.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(" ");
            this.errors.push(text);
        }
    }

    send(method, params) {
        const id = ++this.seq;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve: resolve, reject: reject });
            this.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
        });
    }

    async goto(url) {
        const loaded = new Promise((resolve) => this.loadWaiters.push(resolve));
        await this.send("Page.navigate", { url: url });
        await Promise.race([loaded, sleep(20000)]);
    }

    async evaluate(script) {
        const result = await this.send("Runtime.evaluate", {
            expression: script,
            awaitPromise: true,
            returnByValue: true,
            userGesture: true
        });
        if (result.exceptionDetails) {
            const d = result.exceptionDetails;
            throw new Error((d.exception && d.exception.description) || d.text || "page evaluation failed");
        }
        return result.result.value;
    }

    async waitFor(script, timeoutMs) {
        const limit = timeoutMs || 20000;
        const ok = await this.evaluate(`(async () => {
            const deadline = Date.now() + ${limit};
            while (Date.now() < deadline) {
                try { if (${script}) return true; } catch (e) { /* retry */ }
                await new Promise(r => setTimeout(r, 25));
            }
            return false;
        })()`);
        if (!ok) {
            throw new Error("timed out waiting for: " + script.replace(/\s+/g, " ").trim());
        }
    }

    async stats() {
        const raw = await this.evaluate("window.__preview ? JSON.stringify(window.__preview.stats()) : null");
        return raw ? JSON.parse(raw) : null;
    }

    async dom() {
        return JSON.parse(await this.evaluate(DOM_STATS));
    }

    /** The launch read is asynchronous now: the first paint is either the
     *  gate's splash or, once `loadAccount` answers, the shell or a gate
     *  screen. Every test starts here so none races that decision — settle the
     *  splash before anything reads the page, then let the test wait for the
     *  screen it needs. */
    async boot(timeoutMs) {
        await this.waitFor(`(() => {
            if (document.getElementById("sidebarNav") !== null) return true;
            return document.getElementById("accountGate") !== null
                && document.getElementById("accountLoading") === null;
        })()`, timeoutMs);
    }

    /** Emulate a viewport — the only way to exercise a CSS breakpoint without
     *  relaunching the browser with a different --window-size. */
    async resize(width, height) {
        await this.send("Emulation.setDeviceMetricsOverride", {
            width: width,
            height: height || 860,
            deviceScaleFactor: 1,
            mobile: false
        });
    }

    async resetViewport() {
        await this.send("Emulation.clearDeviceMetricsOverride");
    }

    async settle(timeoutMs) {
        // The app launches on Home. This suite is mostly about the browse grid,
        // so the first settle opens the default form; a Home test uses
        // settleHome() instead and never calls this.
        const onHome = await this.evaluate(
            `!document.getElementById("homeView").classList.contains("hidden")`);
        if (onHome) {
            await this.evaluate(
                `document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await this.waitFor(
                `!document.getElementById("browseView").classList.contains("hidden")`);
        }
        await this.waitFor(SETTLE, timeoutMs);
        return this.stats();
    }

    /** The Home launch: the cached set painted and its artwork stream drained. */
    async settleHome(timeoutMs) {
        await this.waitFor(`(() => {
            const s = window.__preview && window.__preview.stats();
            if (!s || !s.homeLoads) return false;
            const view = document.getElementById("homeView");
            if (!view || view.classList.contains("hidden")) return false;
            const cards = view.querySelectorAll(
                ".home-rail-set:first-child .home-rail-card:not(.skeleton-card)").length;
            return cards > 0
                && view.querySelectorAll(".skeleton-card").length === 0
                && s.homeArtDone
                && s.homeArtEmitted > 0;
        })()`, timeoutMs);
        return this.stats();
    }

    async selectForm(value) {
        const before = (await this.stats()).generation;
        await this.evaluate(`document.querySelector('#sidebarNav [data-domain="${value}"]').click(); true`);
        // A form with a saved session restores without firing a request, so
        // wait for the form to become active rather than for a new generation.
        await this.waitFor(
            `document.querySelector('#sidebarNav .nav-item.active[data-domain="${value}"]') !== null`);
        await sleep(50);
        const after = (await this.stats()).generation;
        return after > before ? this.settle() : this.stats();
    }

    async search(term) {
        const before = (await this.stats()).generation;
        await this.evaluate(`document.getElementById("searchInput").value = ${JSON.stringify(term)};
            document.getElementById("searchBtn").click(); true`);
        await this.waitFor(`window.__preview.stats().generation > ${before}`);
        return this.settle();
    }

    async close() {
        try {
            this.ws.close();
        } catch (e) {
            // already closed
        }
        try {
            await fetch("http://127.0.0.1:" + this.port + "/json/close/" + this.id);
        } catch (e) {
            // target may already be gone
        }
    }
}

// ------------------------------------------------------------------ asserts

function check(label, ok, detail) {
    return { label: label, ok: !!ok, detail: detail === undefined ? "" : String(detail) };
}

// One reading of the card grid at the current viewport. The responsive tests
// walk a ladder of widths, so they need the column count and the overflow
// numbers rather than the page's own DOM stats.
const GRID_PROBE = `JSON.stringify((() => {
    const grid = document.getElementById("movieGrid");
    const card = grid.querySelector(".movie-card:not(.skeleton-card)");
    if (!card) return null;
    const cr = card.getBoundingClientRect();
    const text = [...card.querySelectorAll(".card-title, .card-subtitle, .card-meta-item")];
    return {
        vw: Math.round(window.innerWidth),
        columns: getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length,
        cardWidth: Math.round(cr.width),
        gridOverflow: Math.max(0, grid.scrollWidth - grid.clientWidth),
        pageOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        escaping: text.filter((el) => {
            const r = el.getBoundingClientRect();
            return r.right > cr.right + 1 || r.left < cr.left - 1 || r.bottom > cr.bottom + 1;
        }).length
    };
})())`;

// A real pointer move, not a synthetic event or a forced :hover: this is the
// CDP event a physical mouse sends, so Blink owns the hover state. Returns the
// transitions the hover started, as `property@element`. The card is chosen by
// artwork, because a card whose poster never arrived has a hidden <img> and
// therefore no scale to ease.
async function hoverTransitions(page) {
    const box = JSON.parse(await page.evaluate(`(() => {
        const cards = [...document.querySelectorAll("#movieGrid .movie-card")];
        const index = cards.findIndex((c) => {
            const img = c.querySelector(".poster-img");
            return img && !img.classList.contains("hidden");
        });
        window.__hoverCard = cards[index];
        const r = cards[index].getBoundingClientRect();
        return JSON.stringify({
            x: Math.round(r.x + r.width / 2),
            y: Math.round(r.y + r.height / 2)
        });
    })()`));
    await page.send("Input.dispatchMouseEvent", {
        type: "mouseMoved", x: box.x, y: box.y, button: "none", buttons: 0
    });
    // Only the hovered card's own subtree: leaving the pointer over the sidebar
    // on the way in can start a transition there, and that is not card motion.
    const running = JSON.parse(await page.evaluate(`JSON.stringify([...document.getAnimations()]
        .filter((a) => a instanceof CSSTransition && a.playState === "running"
            && window.__hoverCard.contains(a.effect.target))
        .map((a) => a.transitionProperty + "@" + (a.effect.target.className || a.effect.target.tagName)))`));
    await page.send("Input.dispatchMouseEvent", {
        type: "mouseMoved", x: 2, y: 2, button: "none", buttons: 0
    });
    return running;
}

// A real pointer click at the element's centre: `element.click()` bypasses
// hit-testing, so it cannot catch a control that is visually covered or
// positioned over a different card. Returns the hit test for the assertion.
async function clickAt(page, selector) {
    const box = JSON.parse(await page.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return JSON.stringify({ found: false });
        const r = el.getBoundingClientRect();
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        return JSON.stringify({
            found: true,
            x: Math.round(x),
            y: Math.round(y),
            hit: !!hit && (hit === el || el.contains(hit))
        });
    })()`));
    if (!box.found) {
        throw new Error("clickAt: no element for " + selector);
    }
    await page.send("Input.dispatchMouseEvent", {
        type: "mousePressed", x: box.x, y: box.y, button: "left", buttons: 1, clickCount: 1
    });
    await page.send("Input.dispatchMouseEvent", {
        type: "mouseReleased", x: box.x, y: box.y, button: "left", buttons: 0, clickCount: 1
    });
    return box;
}

// A real right-click at a viewport point, after the test has chosen the target
// with its own hit test (the menu probes are computed, not selected).
async function rightClickPoint(page, x, y) {
    await page.send("Input.dispatchMouseEvent", {
        type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1
    });
    await page.send("Input.dispatchMouseEvent", {
        type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1
    });
}

// A detail page's Collections button opens the same menu a card right-click
// does. Escape is a real key press, so the menu's capture handler closes it
// before the detail page's own Escape handler can leave the page.
async function collectionMenuOn(page, viewSelector) {
    const viewId = viewSelector.slice(1);
    await page.evaluate(`document.querySelector('${viewSelector} [data-action="collections"]').click(); true`);
    await page.waitFor('!!document.getElementById("cardMenu")');
    const open = JSON.parse(await page.evaluate(`JSON.stringify((() => {
        const button = document.querySelector('${viewSelector} [data-action="collections"]');
        const menu = document.getElementById("cardMenu");
        const b = button.getBoundingClientRect();
        const m = menu.getBoundingClientRect();
        // CardMenu clamps to an 8px viewport margin after measuring, so a
        // button near an edge shifts the menu rather than overflowing.
        const wantLeft = Math.max(8, Math.min(b.left, window.innerWidth - m.width - 8));
        const wantTop = Math.max(8, Math.min(b.bottom + 6, window.innerHeight - m.height - 8));
        return {
            shelves: menu.querySelectorAll(".card-menu-item[data-collection]").length,
            pressed: [...menu.querySelectorAll('.card-menu-item[aria-pressed="true"]')]
                .map((item) => item.dataset.collection),
            anchored: Math.abs(m.left - wantLeft) <= 2 && Math.abs(m.top - wantTop) <= 2,
            viewVisible: !document.getElementById(${JSON.stringify(viewId)}).classList.contains("hidden")
        };
    })())`));
    await page.send("Input.dispatchKeyEvent", {
        type: "keyDown", key: "Escape", code: "Escape",
        windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27
    });
    await page.send("Input.dispatchKeyEvent", {
        type: "keyUp", key: "Escape", code: "Escape",
        windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27
    });
    await page.waitFor('!document.getElementById("cardMenu")');
    const closed = await page.evaluate(
        `!document.getElementById(${JSON.stringify(viewId)}).classList.contains("hidden")`);
    return { ...open, closed };
}

// A real right-click: Chrome fires contextmenu on the release, after the
// pointerdown a browser menu would consume. The hit test proves the card
// itself was under the pointer, not a control or another card.
async function rightClickAt(page, selector) {
    const box = JSON.parse(await page.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return JSON.stringify({ found: false });
        const r = el.getBoundingClientRect();
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        return JSON.stringify({
            found: true,
            x: Math.round(x),
            y: Math.round(y),
            hit: !!hit && (hit === el || el.contains(hit))
        });
    })()`));
    if (!box.found) {
        throw new Error("rightClickAt: no element for " + selector);
    }
    await rightClickPoint(page, box.x, box.y);
    return box;
}

// A hover may animate only what the compositor can carry. A `filter` or
// `box-shadow` tween re-rasterizes the poster, or re-blurs the shadow, on every
// frame of the transition — work Starry Night's hover never does, and the
// reason the other two skins felt rougher under the pointer.
const CHEAP_HOVER = ["transform", "border-color", "background-color", "color", "opacity"];
// Starry Night's hover is base's own, and it is the standard for every skin: the
// lift and the edge on the card, the scale on the poster, the colour on the
// title. A theme picks the colours; it does not add motion.
const STANDARD_HOVER = ["border-color", "color", "transform"];

function hoverMotionChecks(skin, running, declared) {
    // A border tween arrives as one transition per side.
    const animated = [...new Set(running.map((r) =>
        r.split("@")[0].replace(/^border-(top|right|bottom|left)-color$/, "border-color")))];
    const heavy = animated.concat(declared.split(", "))
        .filter((p) => p === "filter" || p === "box-shadow");
    const set = animated.slice().sort();
    return [
        check(skin + ": hovering a card starts its transitions",
            running.length > 0, running.join(" ")),
        check(skin + ": the hover only animates compositor-cheap properties",
            heavy.length === 0 && animated.every((p) => CHEAP_HOVER.includes(p)),
            animated.join(", ")),
        check(skin + ": the lift, the edge and the poster scale all move",
            animated.includes("transform") && animated.includes("border-color")
                && running.some((r) => r.startsWith("transform@poster-img")),
            running.join(" ")),
        check(skin + ": the hover animates exactly Starry Night's set",
            set.join(", ") === STANDARD_HOVER.join(", "), set.join(", "))
    ];
}

function hoverTest(id) {
    return {
        name: "hover: the " + id + " skin's card motion is composited",
        // Ask for the skin explicitly: a stored pick from an earlier test must
        // not make this one quietly measure a different sheet.
        path: "/movie-page/index.html?theme=" + id,
        run: async (page) => {
            await page.settle();
            const skin = JSON.parse(await page.evaluate(`JSON.stringify({
                theme: document.documentElement.dataset.theme,
                href: document.getElementById("themeSkin").getAttribute("href")
            })`));
            const running = await hoverTransitions(page);
            const declared = await page.evaluate(
                `getComputedStyle(document.querySelector("#movieGrid .movie-card")).transitionProperty`);
            return [
                check(id + ": the page paints the skin under test",
                    skin.theme === id && skin.href === "theme-" + id + ".css",
                    skin.theme + " / " + skin.href)
            ].concat(hoverMotionChecks(id, running, declared));
        }
    };
}

// The alt skins share one contract: a vector sky copied from the music-player
// prototype plus the circular "spiral" groove texture on the veil's ::before
// layer. The palettes stay their base skin's, so only the backdrop is asserted.
function altSkinTest(id, label, file) {
    return {
        name: "theme: " + label + " paints its vector sky and ring texture",
        path: "/movie-page/index.html?theme=" + id,
        run: async (page) => {
            await page.settle();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                theme: document.documentElement.dataset.theme,
                skin: document.getElementById("themeSkin").getAttribute("href"),
                sky: getComputedStyle(document.querySelector(".sky")).backgroundImage,
                rings: getComputedStyle(document.querySelector(".veil"), "::before").backgroundImage
            })`));

            return [
                check("the saved skin is the one loaded",
                    d.theme === id && d.skin === "theme-" + id + ".css",
                    d.theme + " / " + d.skin),
                check("the backdrop is the prototype's vector sky",
                    d.sky.indexOf(file) !== -1, d.sky),
                check("the veil carries the circular spiral rings",
                    d.rings.indexOf("repeating-radial-gradient") !== -1,
                    d.rings.slice(0, 96))
            ];
        }
    };
}

// My Music ships the exact standalone prototype UI scoped under .mymusic-proto.
// Its sheet reads only role tokens, so each skin must repaint the dock and the
// play button through --border-strong and --accent alone; nothing per-theme is added.
function myMusicSkinTest(id) {
    return {
        name: "my music: the " + id + " skin repaints the dock",
        path: "/movie-page/index.html?theme=" + id,
        run: async (page) => {
            await page.settle();
            await page.evaluate(
                `document.querySelector('#sidebarNav [data-nav="mymusic"]').click(); true`);
            await page.waitFor(
                '!document.getElementById("myMusicView").classList.contains("hidden")');
            await page.waitFor('document.getElementById("player-dock") !== null');

            const d = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const probe = document.createElement("div");
                document.body.appendChild(probe);
                probe.style.color = "var(--border-strong)";
                const border = getComputedStyle(probe).color;
                probe.style.color = "var(--accent)";
                const accent = getComputedStyle(probe).color;
                probe.remove();
                return {
                    theme: document.documentElement.dataset.theme,
                    border: border,
                    accent: accent,
                    dockBorder: getComputedStyle(document.getElementById("player-dock")).borderTopColor,
                    playBg: getComputedStyle(document.getElementById("play-btn")).backgroundColor
                };
            })())`));

            return [
                check("the page paints the skin under test", d.theme === id, d.theme),
                check("the dock border is the skin's --border-strong",
                    d.dockBorder === d.border, d.dockBorder + " vs " + d.border),
                check("the play button is the skin's --accent",
                    d.playBg === d.accent, d.playBg + " vs " + d.accent)
            ];
        }
    };
}

async function measureGrid(page, width) {
    await page.resize(width, 860);
    // hooks/useNarrowSidebar.ts collapses the sidebar below 900px, and that rail animates: wait
    // until it has stopped moving before trusting the card widths.
    await page.evaluate(`(async () => {
        const rail = document.querySelector(".sidebar");
        let last = -1;
        for (let i = 0; i < 80; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            const w = Math.round(rail.getBoundingClientRect().width);
            if (w === last) return true;
            last = w;
        }
        return false;
    })()`);
    return JSON.parse(await page.evaluate(GRID_PROBE));
}

// Every rendered card should finish with real artwork or a visible placeholder,
// never both and never a broken image.
function artworkInvariants(d) {
    return [
        check("no broken images", d.broken === 0, d.broken),
        check("no text escapes its card", d.overflowing === 0, d.overflowing),
        check("the grid does not overflow horizontally", d.gridOverflow === 0, d.gridOverflow),
        check("artwork and placeholders are exclusive", d.withArt + d.placeholders === d.cards,
            d.withArt + " art + " + d.placeholders + " placeholder for " + d.cards + " cards")
    ];
}

// Every aspect-ratio frame in a detail view must render at a real size. A rail
// card is a <button>; WebKit's UA sheet gives it `align-items: flex-start`, so
// a poster holding only absolutely positioned art can collapse to 2×3px while
// every other assertion still passes. This scans the whole view instead of one
// named selector, so a rail added later is covered without a new test entry.
async function shapeInvariants(page, selector) {
    const view = JSON.parse(await page.evaluate(`JSON.stringify((() => {
        const root = document.querySelector(${JSON.stringify(selector)});
        if (!root) return { found: false, frames: [] };
        const frames = [];
        root.querySelectorAll("*").forEach((el) => {
            const declared = getComputedStyle(el).aspectRatio;
            if (!/^[\\d.]+\\s*\\/\\s*[\\d.]+$/.test(declared)) return;
            if (!el.getClientRects().length) return;
            const r = el.getBoundingClientRect();
            frames.push({
                cls: el.getAttribute("class") || el.tagName,
                w: Math.round(r.width),
                h: Math.round(r.height)
            });
        });
        return { found: true, frames };
    })())`));

    const collapsed = view.frames.filter((f) => f.w < 24 || f.h < 24);
    return [
        check(selector + ": renders its aspect-ratio artwork",
            view.found && view.frames.length > 0, view.frames.length + " frames"),
        check(selector + ": no aspect-ratio frame collapses below 24px",
            collapsed.length === 0,
            collapsed.map((f) => f.cls + " " + f.w + "×" + f.h).join("; "))
    ];
}

// --------------------------------------------------------------- the account

// The identity both gate tests type in. The mock answers the confirmation with
// the row the signup created, so the profile must paint this name, not the
// fixture the default launch is signed in as.
const SIGN_UP_NAME = "Vincent";

/** Assign a value the way typing does, through React's tracked setter. */
function typeInto(page, id, value) {
    return page.evaluate(`(() => {
        const el = document.getElementById(${JSON.stringify(id)});
        const setter = Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype, "value").set;
        setter.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
    })()`);
}

/**
 * Reach the code screen. No launch reply opens it directly — the store only
 * enters "verify" after a signup parks `code-sent` — so every gate flow drives
 * the real form once, exactly like a first run.
 */
async function submitSignUpForm(page, name) {
    await page.waitFor(`document.getElementById("signupForm") !== null`);
    await typeInto(page, "signupName", name);
    await typeInto(page, "signupEmail", "vincent@example.com");
    await typeInto(page, "signupPassword", "Starry-Night-1889");
    await page.evaluate(`document.getElementById("signupSubmit").click(); true`);
    await page.waitFor(`document.getElementById("signupCode") !== null`);
}

/** Open the reset-code screen the way the user does: sign-in -> Forgot -> send. */
async function openResetScreen(page, email = "john@example.com") {
    await page.waitFor(`document.getElementById("signinForm") !== null`);
    await page.evaluate(`document.getElementById("signinForgot").click(); true`);
    await page.waitFor(`document.getElementById("forgotForm") !== null`);
    await typeInto(page, "forgotEmail", email);
    await page.evaluate(`document.getElementById("forgotSubmit").click(); true`);
    await page.waitFor(`document.getElementById("resetForm") !== null`, 4000);
}

const TESTS = [
    {
        name: "account: first run opens signup and nothing else mounts",
        path: "/movie-page/index.html?scenario=signup",
        run: async (page) => {
            await page.waitFor(`document.getElementById("signupForm") !== null`);

            const gate = JSON.parse(await page.evaluate(`JSON.stringify({
                gate: !!document.getElementById("accountGate"),
                sidebar: !!document.getElementById("sidebarNav"),
                search: !!document.getElementById("searchInput"),
                home: !!document.getElementById("homeView"),
                fields: ["signupName", "signupEmail", "signupPassword"].map((id) => {
                    const el = document.getElementById(id);
                    return el ? el.tagName + ":" + el.type : "missing";
                }),
                submit: !!document.getElementById("signupSubmit")
            })`));

            await submitSignUpForm(page, SIGN_UP_NAME);

            const code = JSON.parse(await page.evaluate(`JSON.stringify({
                form: !!document.getElementById("verifyForm"),
                signupGone: document.getElementById("signupForm") === null,
                field: !!document.getElementById("signupCode"),
                maxLength: (document.getElementById("signupCode") || { maxLength: 0 }).maxLength,
                resend: ((document.getElementById("signupResend") || {}).textContent || "").trim(),
                stats: window.__preview.stats()
            })`));

            return [
                check("the gate is on screen and the shell never mounted",
                    gate.gate && !gate.sidebar && !gate.search && !gate.home,
                    gate.gate + " / sidebar " + gate.sidebar + " / search " + gate.search
                        + " / home " + gate.home),
                check("the form asks for a name, an email and a password",
                    gate.submit
                        && gate.fields.join(",") === "INPUT:text,INPUT:email,INPUT:password",
                    gate.submit + " / " + gate.fields.join(",")),
                check("submitting sends the signup and opens the code screen",
                    code.form && code.signupGone && code.field,
                    code.form + " / form gone " + code.signupGone),
                check("the code field takes exactly six digits", code.maxLength === 6,
                    code.maxLength),
                check("one signup request settled as code-sent",
                    code.stats.accountSignUps === 1 && code.stats.accountStatus === "code-sent",
                    code.stats.accountSignUps + " / " + code.stats.accountStatus),
                check("the cooldown waits for a send, not the mount",
                    code.resend === "Resend code", code.resend)
            ];
        }
    },
    {
        name: "account: the code screen confirms with the mailed code",
        path: "/movie-page/index.html?scenario=verify",
        run: async (page) => {
            await submitSignUpForm(page, SIGN_UP_NAME);

            // A wrong code stays on the screen, under the field, with what the
            // user typed still in it.
            await typeInto(page, "signupCode", "000000");
            await page.evaluate(`document.getElementById("signupConfirm").click(); true`);
            await page.waitFor(
                `document.getElementById("signupCodeLine").textContent.length > 0`);

            const wrong = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("signupCodeLine").textContent,
                kept: document.getElementById("signupCode").value,
                onCode: !!document.getElementById("verifyForm"),
                shell: document.getElementById("sidebarNav") !== null
            })`));

            // The mailed code opens the shell, and the account the signup just
            // created — not the fixture identity — paints the profile.
            await typeInto(page, "signupCode", "123456");
            await page.evaluate(`document.getElementById("signupConfirm").click(); true`);
            await page.waitFor(`document.getElementById("sidebarNav") !== null
                && document.getElementById("accountGate") === null`);

            // The header pill opens the account menu; Profile is its first row.
            await page.evaluate(`document.getElementById("profileBtn").click(); true`);
            await page.waitFor(`document.getElementById("account-popover") !== null`);
            await page.evaluate(`document.getElementById("profileMenuBtn").click(); true`);
            await page.waitFor(
                `!document.getElementById("profileView").classList.contains("hidden")`);

            const signedIn = JSON.parse(await page.evaluate(`JSON.stringify({
                gate: document.getElementById("accountGate") === null,
                sidebar: !!document.getElementById("sidebarNav"),
                search: !!document.getElementById("searchInput"),
                name: ((document.getElementById("profileName") || {}).textContent || "").trim(),
                member: ((document.getElementById("profileMember") || {}).textContent || "").trim(),
                stats: window.__preview.stats()
            })`));

            // Edit Profile prefills from the same identity the header paints:
            // a dialog showing the fixture's John under a Vincent heading is a
            // save that silently renames the account back.
            await page.evaluate(`document.getElementById("editProfile").click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") !== null`);
            const edit = JSON.parse(await page.evaluate(`JSON.stringify({
                name: document.getElementById("editDisplayName").value,
                username: document.getElementById("editUsername").value,
                email: document.getElementById("editEmail").value,
                createdAt: document.getElementById("accountCreatedAt").textContent.trim()
            })`));
            await page.evaluate(
                `document.querySelector('#editProfileDialog [data-close="edit"]').click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null`);

            return [
                check("a wrong code reports under the field and keeps what was typed",
                    wrong.error.indexOf("wrong or has expired") !== -1
                        && wrong.kept === "000000" && wrong.onCode && !wrong.shell,
                    wrong.error + " / kept " + wrong.kept + " / on code " + wrong.onCode),
                check("the mailed code mounts the shell",
                    signedIn.gate && signedIn.sidebar && signedIn.search,
                    signedIn.gate + " / sidebar " + signedIn.sidebar
                        + " / search " + signedIn.search),
                check("the profile is the account just confirmed, not the sketch's",
                    signedIn.name === SIGN_UP_NAME, signedIn.name),
                check("the account carries the signup's own start date",
                    /^Member since [A-Z][a-z]+ \d{1,2}, \d{4}$/.test(signedIn.member)
                        && signedIn.member.indexOf("March 14, 2024") < 0,
                    signedIn.member),
                check("Edit Profile prefills the account the header paints",
                    edit.name === SIGN_UP_NAME && edit.username === "vincent"
                        && edit.email === "vincent@example.com"
                        && /^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(edit.createdAt)
                        && edit.createdAt.indexOf("March 14, 2024") < 0,
                    edit.name + " / " + edit.username + " / " + edit.email
                        + " / " + edit.createdAt),
                check("two confirms settled: the guess refused, the code accepted",
                    signedIn.stats.accountConfirms === 2
                        && signedIn.stats.accountStatus === "ok",
                    signedIn.stats.accountConfirms + " / " + signedIn.stats.accountStatus)
            ];
        }
    },
    {
        name: "account: a resend keeps the code screen and reports",
        path: "/movie-page/index.html?scenario=verify",
        run: async (page) => {
            await submitSignUpForm(page, SIGN_UP_NAME);

            const before = JSON.parse(await page.evaluate(`JSON.stringify({
                resends: window.__preview.stats().accountResends,
                label: document.getElementById("signupResend").textContent.trim()
            })`));

            await page.evaluate(`document.getElementById("signupResend").click(); true`);
            await page.waitFor(
                `window.__preview.stats().accountResends > ${before.resends}`);
            // The 60 s cooldown only starts on a real send, so its label is the
            // proof the code-sent reply reached the page. Never the exact number.
            await page.waitFor(`document.getElementById("signupResend").textContent
                .indexOf("Resend in ") === 0`);

            const after = JSON.parse(await page.evaluate(`JSON.stringify({
                onCode: !!document.getElementById("verifyForm"),
                signupGone: document.getElementById("signupForm") === null,
                shell: document.getElementById("sidebarNav") !== null,
                notice: document.getElementById("accountNotice").textContent,
                error: document.getElementById("signupCodeLine").textContent,
                label: document.getElementById("signupResend").textContent.trim(),
                disabled: document.getElementById("signupResend").disabled,
                stats: window.__preview.stats()
            })`));

            return [
                check("Resend is pressable before any resend",
                    before.label === "Resend code", before.label),
                check("a resend reports on the code screen, which stays put",
                    after.onCode && after.signupGone && !after.shell,
                    after.onCode + " / form gone " + after.signupGone
                        + " / shell " + after.shell),
                check("the notice says the code went out again",
                    after.notice.indexOf("check your inbox") !== -1 && after.error === "",
                    after.notice + " / error " + after.error),
                check("the page starts its cooldown on the send",
                    after.label.indexOf("Resend in ") === 0 && after.disabled,
                    after.label + " / disabled " + after.disabled),
                check("one resend counted, settled as code-sent",
                    after.stats.accountResends === before.resends + 1
                        && after.stats.accountStatus === "code-sent",
                    after.stats.accountResends + " / " + after.stats.accountStatus)
            ];
        }
    },
    {
        name: "account: a missing mail config reports on the signup form",
        path: "/movie-page/index.html?scenario=signuperror",
        run: async (page) => {
            await page.waitFor(`document.getElementById("signupForm") !== null`);
            await typeInto(page, "signupName", SIGN_UP_NAME);
            await typeInto(page, "signupEmail", "vincent@example.com");
            await typeInto(page, "signupPassword", "Starry-Night-1889");
            await page.evaluate(`document.getElementById("signupSubmit").click(); true`);
            await page.waitFor(
                `document.getElementById("signupError").textContent.length > 0`);

            const failed = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("signupError").textContent,
                name: document.getElementById("signupName").value,
                onForm: !!document.getElementById("signupForm"),
                code: !!document.getElementById("verifyForm"),
                shell: document.getElementById("sidebarNav") !== null,
                busy: document.getElementById("signupSubmit").disabled,
                stats: window.__preview.stats()
            })`));

            return [
                check("a failed send reports the shipped mail-config message",
                    failed.error.indexOf("email is not configured") !== -1
                        && failed.error.indexOf("docs/account.md") !== -1,
                    failed.error),
                check("the form stays put with what was typed",
                    failed.onForm && !failed.code && !failed.shell
                        && failed.name === SIGN_UP_NAME,
                    failed.onForm + " / code " + failed.code + " / shell " + failed.shell),
                check("the button is pressable again after the failure",
                    !failed.busy && failed.stats.accountStatus === "error",
                    failed.busy + " / " + failed.stats.accountStatus)
            ];
        }
    },
    {
        name: "account: a signed-out launch opens the sign-in form",
        path: "/movie-page/index.html?scenario=signin",
        run: async (page) => {
            await page.waitFor(`document.getElementById("signinForm") !== null`);

            const opened = JSON.parse(await page.evaluate(`JSON.stringify({
                gate: !!document.getElementById("accountGate"),
                form: !!document.getElementById("signinForm"),
                signup: !!document.getElementById("signupForm"),
                shell: document.getElementById("sidebarNav") !== null,
                email: !!document.getElementById("signinEmail"),
                password: !!document.getElementById("signinPassword")
            })`));

            await typeInto(page, "signinEmail", "john@example.com");
            await typeInto(page, "signinPassword", "not-the-password");
            await page.evaluate(`document.getElementById("signinSubmit").click(); true`);
            await page.waitFor(`document.getElementById("signinError").textContent.length > 0`);

            const refused = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("signinError").textContent,
                form: !!document.getElementById("signinForm"),
                shell: document.getElementById("sidebarNav") !== null,
                email: document.getElementById("signinEmail").value,
                status: window.__preview.stats().accountStatus
            })`));

            await typeInto(page, "signinPassword", "Starry-Night-1889");
            await page.evaluate(`document.getElementById("signinSubmit").click(); true`);
            await page.waitFor(`document.getElementById("sidebarNav") !== null`, 4000);

            const accepted = JSON.parse(await page.evaluate(`JSON.stringify({
                shell: document.getElementById("sidebarNav") !== null,
                gateGone: document.getElementById("accountGate") === null,
                stats: window.__preview.stats()
            })`));

            return [
                check("a signed-out launch shows the sign-in form and nothing else",
                    opened.gate && opened.form && !opened.signup && !opened.shell
                        && opened.email && opened.password,
                    opened.form + " / signup " + opened.signup + " / shell " + opened.shell),
                check("a wrong password reports on the form and keeps the address",
                    refused.error === "email or password is incorrect"
                        && refused.form && !refused.shell
                        && refused.email === "john@example.com",
                    refused.error + " / " + refused.email),
                check("the refusal is an error reply, not a stuck drain",
                    refused.status === "error", refused.status),
                check("the right password opens the shell",
                    accepted.shell && accepted.gateGone
                        && accepted.stats.accountSignIns === 2,
                    accepted.shell + " / gate gone " + accepted.gateGone
                        + " / sign-ins " + accepted.stats.accountSignIns)
            ];
        }
    },
    {
        name: "account: Remember me rides on the sign-in request",
        path: "/movie-page/index.html?scenario=signin",
        run: async (page) => {
            await page.waitFor(`document.getElementById("signinForm") !== null`);

            const box = JSON.parse(await page.evaluate(`JSON.stringify({
                remember: !!document.getElementById("signinRemember"),
                checked: (document.getElementById("signinRemember") || {}).checked,
                forgot: !!document.getElementById("signinForgot"),
                forgotText: ((document.getElementById("signinForgot") || {}).textContent || "").trim(),
                signUp: !!document.getElementById("signinSignUp"),
                switchText: ((document.querySelector(".account-switch") || {}).textContent || "").trim()
            })`));

            await page.evaluate(`document.getElementById("signinSignUp").click(); true`);
            await page.waitFor(`document.getElementById("signupForm") !== null`, 4000);
            const signup = JSON.parse(await page.evaluate(`JSON.stringify({
                form: !!document.getElementById("signupForm"),
                back: !!document.getElementById("signupSignIn")
            })`));
            await page.evaluate(`document.getElementById("signupSignIn").click(); true`);
            await page.waitFor(`document.getElementById("signinForm") !== null`, 4000);

            await typeInto(page, "signinEmail", "john@example.com");
            await typeInto(page, "signinPassword", "Starry-Night-1889");
            await page.evaluate(`document.getElementById("signinRemember").click(); true`);
            await page.evaluate(`document.getElementById("signinSubmit").click(); true`);
            await page.waitFor(`document.getElementById("sidebarNav") !== null`, 4000);

            const done = JSON.parse(await page.evaluate(`JSON.stringify({
                checked: document.getElementById("signinRemember") === null,
                stats: window.__preview.stats()
            })`));

            return [
                check("the sign-in form has an unchecked Remember me box and a Forgot password? link",
                    box.remember && box.checked === false && box.forgot
                        && box.forgotText === "Forgot password?",
                    box.remember + " / checked " + box.checked + " / " + box.forgotText),
                check("the sign-in form links to signup and back",
                    box.signUp && box.switchText.indexOf("Don't have an account?") === 0
                        && signup.form && signup.back,
                    box.switchText + " / signup " + signup.form + " / back " + signup.back),
                check("ticking Remember me sends remember true",
                    done.stats.accountRememberedSignIns === 1
                        && done.stats.accountUnrememberedSignIns === 0
                        && done.stats.accountSignIns === 1,
                    done.stats.accountRememberedSignIns + " remembered / "
                        + done.stats.accountUnrememberedSignIns + " unremembered")
            ];
        }
    },
    {
        name: "account: forgot password mails a code and resets the password",
        path: "/movie-page/index.html?scenario=signin",
        run: async (page) => {
            await page.waitFor(`document.getElementById("signinForm") !== null`);
            await page.evaluate(`document.getElementById("signinForgot").click(); true`);
            await page.waitFor(`document.getElementById("forgotForm") !== null`);

            const forgot = JSON.parse(await page.evaluate(`JSON.stringify({
                title: document.getElementById("accountTitle").textContent.trim(),
                email: !!document.getElementById("forgotEmail"),
                back: !!document.getElementById("forgotBack"),
                signinGone: document.getElementById("signinForm") === null,
                shell: document.getElementById("sidebarNav") !== null
            })`));

            await typeInto(page, "forgotEmail", "john@example.com");
            await page.evaluate(`document.getElementById("forgotSubmit").click(); true`);
            await page.waitFor(`document.getElementById("resetForm") !== null`, 4000);

            const reset = JSON.parse(await page.evaluate(`JSON.stringify({
                title: document.getElementById("accountTitle").textContent.trim(),
                notice: document.getElementById("resetNotice").textContent.trim(),
                code: !!document.getElementById("resetCode"),
                password: !!document.getElementById("resetPassword"),
                confirm: !!document.getElementById("resetConfirm"),
                resend: document.getElementById("resetResend").textContent.trim(),
                back: !!document.getElementById("resetBack"),
                stats: window.__preview.stats()
            })`));

            await typeInto(page, "resetCode", "000000");
            await typeInto(page, "resetPassword", "new-password-9");
            await typeInto(page, "resetConfirm", "new-password-9");
            await page.evaluate(`document.getElementById("resetSubmit").click(); true`);
            await page.waitFor(`document.getElementById("resetError").textContent.length > 0`, 4000);

            const refused = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("resetError").textContent.trim(),
                code: document.getElementById("resetCode").value,
                form: !!document.getElementById("resetForm"),
                status: window.__preview.stats().accountStatus
            })`));

            await typeInto(page, "resetCode", "654321");
            await typeInto(page, "resetPassword", "new-password-9");
            await typeInto(page, "resetConfirm", "new-password-9");
            await page.evaluate(`document.getElementById("resetSubmit").click(); true`);
            await page.waitFor(`document.getElementById("signinForm") !== null`, 4000);

            const done = JSON.parse(await page.evaluate(`JSON.stringify({
                backOnSignIn: !!document.getElementById("signinForm"),
                notice: document.getElementById("signinNotice").textContent.trim(),
                shell: document.getElementById("sidebarNav") !== null,
                stats: window.__preview.stats()
            })`));

            await typeInto(page, "signinEmail", "john@example.com");
            await typeInto(page, "signinPassword", "Starry-Night-1889");
            await page.evaluate(`document.getElementById("signinSubmit").click(); true`);
            await page.waitFor(`document.getElementById("signinError").textContent.length > 0`, 4000);

            const oldRefused = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("signinError").textContent.trim(),
                form: !!document.getElementById("signinForm")
            })`));

            await typeInto(page, "signinPassword", "new-password-9");
            await page.evaluate(`document.getElementById("signinSubmit").click(); true`);
            await page.waitFor(`document.getElementById("sidebarNav") !== null`, 4000);

            const signedIn = JSON.parse(await page.evaluate(`JSON.stringify({
                shell: document.getElementById("sidebarNav") !== null,
                status: window.__preview.stats().accountStatus
            })`));

            return [
                check("Forgot password? replaces sign-in with the email form",
                    forgot.title === "Forgot your password?" && forgot.email
                        && forgot.back && forgot.signinGone && !forgot.shell,
                    forgot.title + " / form gone " + forgot.signinGone),
                check("sending the reset mail opens the reset code form",
                    reset.title === "Set a new password" && reset.code && reset.password
                        && reset.confirm && reset.resend === "Resend code" && reset.back
                        && reset.stats.accountPasswordResets === 1
                        && reset.stats.accountStatus === "code-sent",
                    reset.title + " / " + reset.notice + " / resets "
                        + reset.stats.accountPasswordResets),
                check("the reset form never says whether the address exists",
                    reset.notice === "if that address has an account, a code is on its way",
                    reset.notice),
                check("a wrong reset code reports and keeps the typed digits",
                    refused.error === "that code is wrong or has expired"
                        && refused.code === "000000" && refused.form
                        && refused.status === "error",
                    refused.error + " / " + refused.code + " / " + refused.status),
                check("a valid reset code returns to sign-in with a success notice",
                    done.backOnSignIn && !done.shell
                        && done.notice === "your password has been updated — sign in with your new password"
                        && done.stats.accountPasswordResetConfirms === 2
                        && done.stats.accountStatus === "ok",
                    done.notice + " / shell " + done.shell + " / confirms "
                        + done.stats.accountPasswordResetConfirms),
                check("the old password stops working and the new one signs in",
                    oldRefused.error === "email or password is incorrect"
                        && oldRefused.form && signedIn.shell && signedIn.status === "ok",
                    oldRefused.error + " / signed in " + signedIn.shell)
            ];
        }
    },
    {
        name: "account: reset code resend starts the 60 s cooldown",
        path: "/movie-page/index.html?scenario=signin",
        run: async (page) => {
            await openResetScreen(page);
            await page.evaluate(`document.getElementById("resetResend").click(); true`);
            await page.waitFor(
                `document.getElementById("resetResend").textContent.trim().indexOf("Resend in ") === 0`,
                4000);

            const after = JSON.parse(await page.evaluate(`JSON.stringify({
                label: document.getElementById("resetResend").textContent.trim(),
                disabled: document.getElementById("resetResend").disabled,
                form: !!document.getElementById("resetForm"),
                stats: window.__preview.stats()
            })`));

            return [
                check("Resend code mails another reset code and disables on a cooldown",
                    after.form && after.disabled && /^Resend in \d+s$/.test(after.label)
                        && after.stats.accountPasswordResets === 2,
                    after.label + " / disabled " + after.disabled + " / resets "
                        + after.stats.accountPasswordResets)
            ];
        }
    },
    {
        name: "account: Settings signs out back to the gate",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor(
                `!document.getElementById("settingsView").classList.contains("hidden")`);

            const before = JSON.parse(await page.evaluate(`JSON.stringify({
                card: !!document.getElementById("accountCard"),
                name: document.getElementById("accountSettingName").textContent,
                email: document.getElementById("accountSettingEmail").textContent,
                button: document.getElementById("settingsSignOut").textContent.trim()
            })`));

            await page.evaluate(`document.getElementById("settingsSignOut").click(); true`);
            await page.waitFor(`document.getElementById("signinForm") !== null`);

            const after = JSON.parse(await page.evaluate(`JSON.stringify({
                gate: !!document.getElementById("accountGate"),
                form: !!document.getElementById("signinForm"),
                shell: document.getElementById("sidebarNav") !== null,
                error: document.getElementById("signinError").textContent,
                stats: window.__preview.stats()
            })`));

            return [
                check("the Account card names the signed-in profile",
                    before.card && before.name === "John"
                        && before.email === "john@example.com"
                        && before.button === "Sign out",
                    before.name + " / " + before.email + " / " + before.button),
                check("Sign out replaces the shell with the sign-in form",
                    after.gate && after.form && !after.shell,
                    after.form + " / shell " + after.shell),
                check("the form arrives clean, with no stale error",
                    after.error === "", after.error),
                check("one sign-out request reached the controller",
                    after.stats.accountSignOuts === 1, after.stats.accountSignOuts)
            ];
        }
    },
    {
        name: "home: four rails paint from the cached set",
        path: "/movie-page/index.html",
        run: async (page) => {
            // The loop is motion: a still shelf is the reduced-motion answer, so
            // pin the setting this test is about before the page reads it.
            await page.send("Emulation.setEmulatedMedia", {
                features: [{ name: "prefers-reduced-motion", value: "no-preference" }]
            });
            await page.settleHome();
            await page.waitFor(
                `document.querySelector("#homeView .home-rail.is-flowing") !== null`, 2000);

            const d = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const view = document.getElementById("homeView");
                const rows = [...view.querySelectorAll(".home-row")];
                return {
                    visible: !view.classList.contains("hidden"),
                    rows: rows.map((row) => ({
                        form: row.dataset.form,
                        title: (row.querySelector(".home-row-title") || {}).textContent || "",
                        cards: row.querySelectorAll(
                            ".home-rail-set:first-child .home-rail-card:not(.skeleton-card)").length,
                        art: row.querySelectorAll(
                            ".home-rail-set:first-child .rail-card-art .poster-img:not(.hidden)").length,
                        placeholders: row.querySelectorAll(
                            ".home-rail-set:first-child .rail-card-art .poster-placeholder:not(.hidden)").length,
                        loop: (() => {
                            const rail = row.querySelector(".home-rail");
                            const set = rail && rail.querySelector(".home-rail-set");
                            const track = rail && rail.querySelector(".home-rail-track");
                            if (!set || !track) return { fits: true, sets: 0, flowing: false, copiesInert: true };
                            const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
                            const period = set.getBoundingClientRect().width + gap;
                            const sets = rail.querySelectorAll(".home-rail-set");
                            return {
                                fits: period <= rail.clientWidth + 1,
                                sets: sets.length,
                                flowing: rail.classList.contains("is-flowing"),
                                copiesDecorative: [...sets].slice(1).every((copy) =>
                                    copy.getAttribute("aria-hidden") === "true"
                                    && [...copy.querySelectorAll("button")].every((button) =>
                                        button.tabIndex === -1))
                            };
                        })()
                    })),
                    seeds: (view.querySelector(".home-seeds") || {}).textContent || "",
                    seeAll: view.textContent.indexOf("See all") !== -1,
                    surprise: !!document.getElementById("surpriseBtn"),
                    order: [...document.querySelectorAll("#sidebarNav .nav-item[data-domain], #sidebarNav [data-nav=home]")]
                        .map((node) => node.dataset.domain || node.dataset.nav)
                };
            })())`));

            const flowBefore = Number(await page.evaluate(
                `document.querySelector("#homeView .home-rail.is-flowing").scrollLeft`));
            await sleep(400);
            const flowAfter = Number(await page.evaluate(
                `document.querySelector("#homeView .home-rail.is-flowing").scrollLeft`));

            const forms = d.rows.map((row) => row.form).join(",");
            const titles = d.rows.map((row) => row.title).join("|");

            return [
                check("Home is the launch view", d.visible, d.visible),
                check("four rails in Movie, Music, Books, Games order",
                    forms === "movie,music,book,game" && titles === "Movies|Music|Books|Games",
                    forms + " / " + titles),
                check("every rail paints the set's cards",
                    d.rows.every((row) => row.cards === 6),
                    d.rows.map((row) => row.cards).join(",")),
                check("rail artwork renders at a real size or keeps a placeholder",
                    d.rows.every((row) => row.art + row.placeholders === row.cards),
                    d.rows.map((row) => row.art + "+" + row.placeholders).join(" ")),
                check("the seed line names the set's sources",
                    d.seeds.indexOf("Inspired by Inception, Anti-Hero and Dune") !== -1,
                    d.seeds),
                check("there is no See all on Home", !d.seeAll, d.seeAll),
                check("the header carries Surprise", d.surprise, d.surprise),
                check("the sidebar starts with Home, then the four forms",
                    d.order.slice(0, 5).join(",") === "home,movie,music,book,game",
                    d.order.join(",")),
                check("an overflowing rail loops with decorative copies",
                    d.rows.every((row) => row.loop.fits
                        ? row.loop.sets === 1 && !row.loop.flowing
                        : row.loop.sets > 1 && row.loop.flowing && row.loop.copiesDecorative),
                    d.rows.map((row) => row.loop.sets + (row.loop.flowing ? " flow" : " still")).join(",")),
                check("the launch rails are wide enough to flow",
                    d.rows.some((row) => !row.loop.fits),
                    d.rows.map((row) => (row.loop.fits ? "fits" : "overflows")).join(",")),
                check("a flowing rail advances on its own",
                    flowAfter !== flowBefore, flowBefore + " → " + flowAfter)
            ].concat(await shapeInvariants(page, "#homeView .home-rail"));
        }
    },
    {
        name: "home: a cached launch paints complete rails without a fetch",
        path: "/movie-page/index.html?scenario=homecached",
        run: async (page) => {
            // No streaming at all: the set arrives with every cached image, so
            // the launch is complete before the art drain is even asked.
            await page.waitFor(`(() => {
                const s = window.__preview && window.__preview.stats();
                if (!s || !s.homeLoads) return false;
                const view = document.getElementById("homeView");
                return view && !view.classList.contains("hidden")
                    && view.querySelectorAll(".home-rail-card:not(.skeleton-card)").length > 0
                    && view.querySelectorAll(".skeleton-card").length === 0
                    && s.homeArtDone;
            })()`, 10000);

            const d = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const view = document.getElementById("homeView");
                const rows = [...view.querySelectorAll(".home-row")];
                const s = window.__preview.stats();
                return {
                    cached: s.homeCachedArt,
                    emitted: s.homeArtEmitted,
                    rows: rows.map((row) => ({
                        cards: row.querySelectorAll(
                            ".home-rail-set:first-child .home-rail-card:not(.skeleton-card)").length,
                        art: row.querySelectorAll(
                            ".home-rail-set:first-child .rail-card-art .poster-img:not(.hidden)").length
                    }))
                };
            })())`));

            const painted = d.rows.reduce((sum, row) => sum + row.art, 0);
            return [
                check("a cached launch streams no artwork", d.emitted === 0, d.emitted + " streamed"),
                check("every cached image is painted on the first pass",
                    painted === d.cached && d.cached > 0, painted + " of " + d.cached),
                check("all four rails are complete", d.rows.every((row) => row.cards === 6),
                    d.rows.map((row) => row.cards).join(","))
            ];
        }
    },
    {
        name: "home: one search fills all four rows",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settleHome();

            await page.evaluate(`document.getElementById("searchInput").value = "inception";
                document.getElementById("searchBtn").click(); true`);
            await page.waitFor(`(() => {
                const view = document.getElementById("homeView");
                return view.querySelectorAll(".skeleton-card").length === 0
                    && [...view.querySelectorAll(".home-row-title")]
                        .every((node) => node.textContent.indexOf("for") !== -1);
            })()`);

            const d = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const view = document.getElementById("homeView");
                return {
                    titles: [...view.querySelectorAll(".home-row-title")].map((n) => n.textContent),
                    counts: [...view.querySelectorAll(".home-row")].map((row) =>
                        row.querySelectorAll(
                            ".home-rail-set:first-child .home-rail-card:not(.skeleton-card)").length),
                    empty: [...view.querySelectorAll(".home-row-state p")].map((n) => n.textContent),
                    seeds: !!view.querySelector(".home-seeds")
                };
            })())`));

            return [
                check("the movie row counts its match",
                    d.titles[0].indexOf('Movies · 1 for "inception"') === 0,
                    d.titles[0]),
                check("the other rows say there is nothing for the query",
                    d.empty.some((line) => line.indexOf('No songs for "inception"') !== -1),
                    d.empty.join(" | ")),
                check("the cached set's seed line is held back during a search",
                    d.seeds === false, d.seeds),
                check("all four rows answered", d.counts.length === 4, d.counts.join(","))
            ];
        }
    },
    {
        name: "home: Surprise without a key explains itself",
        path: "/movie-page/index.html",
        run: async (page) => {
            // The replay is motion: pin the setting the entrance is about before
            // the page reads it, as the rails test does.
            await page.send("Emulation.setEmulatedMedia", {
                features: [{ name: "prefers-reduced-motion", value: "no-preference" }]
            });
            await page.settleHome();

            await page.evaluate(`(() => {
                window.__preSurpriseCard = document.querySelector(
                    "#homeView .home-rail-set .home-rail-card");
                return true;
            })()`);
            await page.evaluate(`document.getElementById("surpriseBtn").click(); true`);
            // A reveal re-keys every rail card, so the old node is replaced even
            // when the prepared set repeats the same picks. A miss is a finding,
            // not a harness crash: the check below reports it.
            let fresh = true;
            try {
                await page.waitFor(
                    `document.querySelector("#homeView .home-rail-set .home-rail-card") !== window.__preSurpriseCard`,
                    3000);
            } catch (e) {
                fresh = false;
            }
            const replay = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const card = document.querySelector("#homeView .home-rail-set .home-rail-card");
                return {
                    entrance: card.getAnimations()
                        .filter((a) => a instanceof CSSAnimation)
                        .map((a) => a.animationName)
                };
            })())`));
            replay.fresh = fresh;
            await page.waitFor(
                `(document.querySelector("#homeView .home-notice") || {}).textContent?.indexOf("AI key") !== -1`,
                5000);

            const d = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const view = document.getElementById("homeView");
                return {
                    visible: !view.classList.contains("hidden"),
                    notice: (view.querySelector(".home-notice") || {}).textContent || "",
                    cards: view.querySelectorAll(
                        ".home-rail-set:first-child .home-rail-card:not(.skeleton-card)").length,
                    busy: view.querySelectorAll(".skeleton-card").length
                };
            })())`));

            return [
                check("the press stays on Home", d.visible, d.visible),
                check("the notice points at Settings", d.notice.indexOf("open Settings") !== -1, d.notice),
                check("the prepared set stays on screen", d.cards === 24 && d.busy === 0,
                    d.cards + " cards, " + d.busy + " skeletons"),
                check("the press replays the staggered card entrance",
                    replay.fresh && replay.entrance.indexOf("cardIn") !== -1,
                    (replay.fresh ? "fresh node, " : "same node, ") + replay.entrance.join(","))
            ];
        }
    },
    {
        name: "home: a card opens its own detail and Back restores the scroll",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settleHome();

            await page.evaluate(`window.scrollTo(0, 420); true`);
            await page.evaluate(`document.querySelector("#homeView .home-rail-set .home-rail-card").click(); true`);
            await page.waitFor(`!document.getElementById("movieView").classList.contains("hidden")`);

            const open = JSON.parse(await page.evaluate(`JSON.stringify({
                detail: !document.getElementById("movieView").classList.contains("hidden"),
                home: !document.getElementById("homeView").classList.contains("hidden"),
                active: (document.querySelector("#sidebarNav .nav-item.active") || {dataset: {}}).dataset.domain || "",
                homeActive: document.querySelector('#sidebarNav [data-nav="home"]').classList.contains("active"),
                form: window.__preview.stats().movieDetailGeneration
            })`));

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
            await page.waitFor(`!document.getElementById("homeView").classList.contains("hidden")`);
            await page.waitFor(`Math.abs(window.scrollY - 420) < 4`);

            const back = JSON.parse(await page.evaluate(`JSON.stringify({
                home: !document.getElementById("homeView").classList.contains("hidden"),
                homeActive: document.querySelector('#sidebarNav [data-nav="home"]').classList.contains("active"),
                scroll: window.scrollY,
                cards: document.querySelectorAll(
                    "#homeView .home-rail-set:first-child .home-rail-card:not(.skeleton-card)").length
            })`));

            return [
                check("the card opens the form's own detail", open.detail && !open.home, open.detail + " / " + open.home),
                check("a Home detail highlights its form in the sidebar",
                    open.active === "movie" && !open.homeActive,
                    open.active + (open.homeActive ? " + Home" : "")),
                check("the detail is a real movie detail request", open.form > 0, open.form),
                check("Escape returns to Home", back.home && back.homeActive, back.home + " / " + back.homeActive),
                check("Home keeps the scroll it had", Math.abs(back.scroll - 420) < 4, back.scroll),
                check("the rows are still there", back.cards === 24, back.cards)
            ];
        }
    },
    {
        name: "trending movies",
        path: "/movie-page/index.html",
        run: async (page) => {
            const stats = await page.settle();
            const d = await page.dom();

            return [
                check("6 cards rendered", d.cards === 6, d.cards),
                check('section title is "Trending Movies"', d.title === "Trending Movies", d.title),
                check("5 posters streamed from the drain", d.withArt === 5, d.withArt),
                check("1 placeholder for the art-less fixture", d.placeholders === 1, d.placeholders),
                check("data drain settled", stats.status === "done", stats.status),
                check("every queued poster was emitted", stats.artworkEmitted === 5, stats.artworkEmitted)
            ].concat(artworkInvariants(d));
        }
    },
    {
        name: "browse cards save and favorite in place",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const cardState = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const card = document.querySelector('#movieGrid .movie-card[data-movie-id="157336"]');
                if (!card) return { card: false };
                const save = card.querySelector("[data-card-save]");
                const fav = card.querySelector("[data-card-favorite]");
                const actions = card.querySelector(".card-actions");
                const cr = card.getBoundingClientRect();
                const ar = actions ? actions.getBoundingClientRect() : null;
                return {
                    card: true,
                    save: !!save,
                    fav: !!fav,
                    savePressed: save ? save.getAttribute("aria-pressed") : null,
                    favPressed: fav ? fav.getAttribute("aria-pressed") : null,
                    topRight: !!ar && ar.top - cr.top < 24 && cr.right - ar.right < 24,
                    detailOpen: !document.getElementById("movieView").classList.contains("hidden")
                };
            })())`));

            const queueState = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const row = document.querySelector('#libraryQueue .lib-qcard[data-id="movie:157336"]');
                return {
                    inQueue: !!row,
                    title: row ? (row.querySelector(".lib-qtitle") || {}).textContent || "" : "",
                    favorite: !!row && !!row.querySelector(".lib-pill.favorite"),
                    queueLength: document.querySelectorAll("#libraryQueue .lib-qcard").length
                };
            })())`));

            const openLists = async () => {
                await page.evaluate(`document.querySelector('#sidebarNav [data-nav="lists"]').click(); true`);
                await page.waitFor('!document.getElementById("listsView").classList.contains("hidden")');
                await page.waitFor("window.__preview.stats().libraryArtDone === true");
            };

            const backToGrid = async () => {
                await page.evaluate(`document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
                await page.waitFor('!document.getElementById("browseView").classList.contains("hidden")');
            };

            const before = await cardState();

            // Save from the bookmark: the card flips pressed, the detail stays shut.
            const saveHit = await clickAt(page, '#movieGrid .movie-card[data-movie-id="157336"] [data-card-save]');
            await page.waitFor("window.__preview.stats().librarySaves >= 1");
            const saved = await cardState();

            await openLists();
            const queued = await queueState();

            // Back to the grid and star it.
            await backToGrid();
            const favHit = await clickAt(page, '#movieGrid .movie-card[data-movie-id="157336"] [data-card-favorite]');
            await page.waitFor("window.__preview.stats().librarySaves >= 2");
            const starred = await cardState();

            await openLists();
            const queuedStar = await queueState();

            // The bookmark now removes the row from My Saved.
            await backToGrid();
            const removeHit = await clickAt(page, '#movieGrid .movie-card[data-movie-id="157336"] [data-card-save]');
            await page.waitFor("window.__preview.stats().libraryRemoves >= 1");
            const removed = await cardState();

            await openLists();
            const afterRemove = await queueState();

            // Every form's grid cards carry the same two controls.
            const formButtons = {};
            for (const form of ["game", "music", "book", "movie"]) {
                await page.selectForm(form);
                formButtons[form] = await page.evaluate(`(() => {
                    const cards = [...document.querySelectorAll("#movieGrid .movie-card:not(.skeleton-card)")];
                    return cards.length > 0 && cards.every(card =>
                        !!card.querySelector("[data-card-save]")
                        && !!card.querySelector("[data-card-favorite]"));
                })()`);
            }

            return [
                check("every grid card carries a save and a favorite button",
                    before.card && before.save && before.fav, before.card + " / " + before.save + " / " + before.fav),
                check("the controls sit in the card's top-right corner", before.topRight, before.topRight),
                check("a real pointer click lands on the card's own control",
                    saveHit.hit && favHit.hit && removeHit.hit,
                    saveHit.hit + " / " + favHit.hit + " / " + removeHit.hit),
                check("the bookmark saves the card in place",
                    saved.savePressed === "true" && !saved.detailOpen,
                    saved.savePressed + " / detail " + saved.detailOpen),
                check("a grid save lands in My Saved with the card's title",
                    queued.inQueue && queued.title === "Interstellar",
                    queued.inQueue + " / " + queued.title),
                check("the star flags the saved card",
                    starred.favPressed === "true" && !starred.detailOpen,
                    starred.favPressed + " / detail " + starred.detailOpen),
                check("My Saved paints the starred row as a favorite",
                    queuedStar.inQueue && queuedStar.favorite, queuedStar.favorite),
                check("clicking the bookmark again removes the row",
                    removed.savePressed === "false" && !afterRemove.inQueue
                        && afterRemove.queueLength === 7,
                    removed.savePressed + " / " + afterRemove.queueLength),
                check("the controls exist on all four forms",
                    Object.values(formButtons).every(Boolean), JSON.stringify(formButtons))
            ];
        }
    },
    {
        name: "card menu files a card without starring it",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const menu = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const el = document.getElementById("cardMenu");
                return {
                    open: !!el,
                    pairs: el ? [...el.querySelectorAll(".card-menu-item[data-collection]")].map(button => ({
                        id: button.dataset.collection,
                        name: (button.querySelector(".card-menu-name") || {}).textContent || "",
                        pressed: button.getAttribute("aria-pressed")
                    })) : [],
                    checked: el ? [...el.querySelectorAll('.card-menu-item[aria-pressed="true"]')]
                        .map(button => button.dataset.collection) : [],
                    createOpen: !!el && !!el.querySelector(".card-menu-create input"),
                    error: ((el && el.querySelector(".card-menu-error")) || {}).textContent || "",
                    detailOpen: !document.getElementById("movieView").classList.contains("hidden")
                };
            })())`));

            const card = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const el = document.querySelector('#movieGrid .movie-card[data-movie-id="157336"]');
                const save = el.querySelector("[data-card-save]");
                const fav = el.querySelector("[data-card-favorite]");
                return {
                    savePressed: save.getAttribute("aria-pressed"),
                    favPressed: fav.getAttribute("aria-pressed")
                };
            })())`));

            const setInput = (selector, value) => page.evaluate(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                const setter = Object.getOwnPropertyDescriptor(
                    window.HTMLInputElement.prototype, "value").set;
                setter.call(el, ${JSON.stringify(value)});
                el.dispatchEvent(new Event("input", { bubbles: true }));
                return el.value;
            })()`);

            const before = await card();

            // Right-click the poster: the menu opens and the detail stays shut.
            const hit = await rightClickAt(page, '#movieGrid .movie-card[data-movie-id="157336"]');
            await page.waitFor('!!document.getElementById("cardMenu")');
            const opened = await menu();

            // Tick Neon Noir. The card was unsaved, so this saves it first.
            await page.evaluate(`document.querySelector('.card-menu-item[data-collection="1"]').click(); true`);
            await page.waitFor("window.__preview.stats().collectionMemberWrites >= 1");
            const filed = await menu();
            const afterFile = await card();

            // Escape closes the menu without opening the card.
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor('!document.getElementById("cardMenu")');
            const closed = await menu();

            // The new row is in My Saved and not starred.
            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="lists"]').click(); true`);
            await page.waitFor('!document.getElementById("listsView").classList.contains("hidden")');
            const row = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const row = document.querySelector('#libraryQueue .lib-qcard[data-id="movie:157336"]');
                return {
                    inQueue: !!row,
                    favorite: !!row && !!row.querySelector(".lib-pill.favorite")
                };
            })())`));

            // Back to the grid; the ellipsis opens the same menu.
            await page.evaluate(`document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await page.waitFor('!document.getElementById("browseView").classList.contains("hidden")');
            const menuHit = await clickAt(page, '#movieGrid .movie-card[data-movie-id="157336"] [data-card-menu]');
            await page.waitFor('!!document.getElementById("cardMenu")');
            await page.evaluate(`document.querySelector("[data-card-menu-new]").click(); true`);
            await page.waitFor('!!document.querySelector(".card-menu-create input")');
            await setInput(".card-menu-create input", "Weekend Rewatch");
            await page.evaluate(`document.querySelector(".card-menu-create button[type=submit]").click(); true`);
            await page.waitFor("window.__preview.stats().collectionSaves >= 1");
            await page.waitFor("window.__preview.stats().collectionMemberWrites >= 2");
            const created = await menu();
            const createdShelf = created.pairs.find((pair) => pair.name === "Weekend Rewatch");

            // Both shelves are in My Collections and hold the card.
            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="favorites"]').click(); true`);
            await page.waitFor('!document.getElementById("favoritesView").classList.contains("hidden")');
            const lanes = JSON.parse(await page.evaluate(`JSON.stringify({
                neon: !!document.querySelector('#lane-1 [data-id="movie:157336"]'),
                created: [...document.querySelectorAll("#favoritesLanes [data-lane]")]
                    .some(lane => lane.querySelector('[data-id="movie:157336"]')
                        && (lane.querySelector(".fav-lane-title") || {}).textContent.indexOf("Weekend Rewatch") >= 0)
            })`));

            return [
                check("a real right-click lands on the card", hit.hit, hit.hit),
                check("right-click opens the collection menu without the detail",
                    opened.open && !opened.detailOpen && opened.pairs.length === 4,
                    opened.open + " / detail " + opened.detailOpen + " / " + opened.pairs.length),
                check("ticking a shelf saves an unstarred card first",
                    afterFile.savePressed === "true" && afterFile.favPressed === "false",
                    afterFile.savePressed + " / " + afterFile.favPressed),
                check("the card is in My Saved but not starred",
                    row.inQueue && !row.favorite, row.inQueue + " / " + row.favorite),
                check("the menu paints the shelf as ticked",
                    filed.checked.indexOf("1") >= 0, filed.checked.join(",")),
                check("Escape closes the menu without opening the detail",
                    !closed.open && !closed.detailOpen, closed.open + " / " + closed.detailOpen),
                check("the ellipsis opens the same menu",
                    menuHit.hit && created.createOpen === false, menuHit.hit + " / " + created.createOpen),
                check("the inline create adds a shelf and files the card",
                    !!createdShelf && createdShelf.pressed === "true"
                        && created.checked.indexOf(createdShelf.id) >= 0 && !created.error,
                    createdShelf ? createdShelf.pressed + " / " + created.checked.join(",") : "missing"),
                check("My Collections shows the card under the ticked and created shelves",
                    lanes.neon && lanes.created, lanes.neon + " / " + lanes.created)
            ];
        }
    },
    {
        name: "home rail cards open the collection menu",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settleHome();

            const controls = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const rails = [...document.querySelectorAll("#homeView .home-rail")];
                return {
                    rails: rails.length,
                    cards: rails.map(rail => rail.querySelectorAll(".home-rail-card:not(.skeleton-card)").length),
                    menus: rails.map(rail => rail.querySelectorAll("[data-card-menu]").length)
                };
            })())`));

            const menu = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const el = document.getElementById("cardMenu");
                return {
                    open: !!el,
                    names: el ? [...el.querySelectorAll(".card-menu-item[data-collection] .card-menu-name")]
                        .map(node => node.textContent) : [],
                    pressed: el ? [...el.querySelectorAll(".card-menu-item[data-collection]")]
                        .map(node => node.getAttribute("aria-pressed")) : [],
                    detailOpen: !document.getElementById("movieView").classList.contains("hidden")
                };
            })())`));

            // Hovering a rail holds its flow, so the card cannot slide out from
            // under the pointer between the hit test and the right-click.
            const railBox = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const r = document.querySelector('#homeView .home-rail[data-rail="movie"]')
                    .getBoundingClientRect();
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
            })())`));
            await page.send("Input.dispatchMouseEvent", {
                type: "mouseMoved", x: railBox.x, y: railBox.y, button: "none", buttons: 0
            });
            await page.evaluate(`new Promise(resolve => setTimeout(resolve, 120))`);

            // The visible part of a looping rail may be any copy, so pick the
            // first unsaved card the pointer can actually reach inside the
            // shelf: clicking its shelf must save a plain row, not just toggle.
            const target = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const rail = document.querySelector('#homeView .home-rail[data-rail="movie"]');
                const bounds = rail.getBoundingClientRect();
                const cards = [...rail.querySelectorAll(".home-rail-card:not(.skeleton-card)")];
                const card = cards.find((node) => {
                    const save = node.querySelector("[data-card-save]");
                    if (!save || save.getAttribute("aria-pressed") !== "false") return false;
                    const r = node.getBoundingClientRect();
                    const x = r.left + r.width / 2;
                    const y = r.top + r.height / 2;
                    if (x < bounds.left + r.width / 2 || x > bounds.right - r.width / 2) return false;
                    if (y < bounds.top || y > bounds.bottom) return false;
                    const hit = document.elementFromPoint(x, y);
                    return !!hit && (hit === node || node.contains(hit));
                });
                if (!card) return { found: false };
                const r = card.getBoundingClientRect();
                return {
                    found: true,
                    id: card.dataset.movieId,
                    x: Math.round(r.left + r.width / 2),
                    y: Math.round(r.top + r.height / 2),
                    copy: [...rail.querySelectorAll(".home-rail-set")]
                        .indexOf(card.closest(".home-rail-set"))
                };
            })())`));

            if (target.found) await rightClickPoint(page, target.x, target.y);
            let opened = await menu();
            if (target.found && !opened.open) {
                try {
                    await page.waitFor('!!document.getElementById("cardMenu")', 2000);
                    opened = await menu();
                } catch (err) {
                    opened = await menu();
                }
            }

            // Tick the first shelf: the card is unsaved, so this files it as a
            // plain save, the same way the browse grid's menu does.
            let filed = opened;
            let filedStats = null;
            if (opened.open) {
                await page.evaluate(
                    `document.querySelector('.card-menu-item[data-collection]').click(); true`);
                try {
                    await page.waitFor("window.__preview.stats().collectionMemberWrites >= 1", 2000);
                } catch (err) { /* asserted below */ }
                filedStats = await page.stats();
                filed = await menu();
            }

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.evaluate(`new Promise(resolve => setTimeout(resolve, 80))`);
            const closed = await menu();

            return [
                check("every Home rail card carries the save controls",
                    controls.rails === 4
                        && controls.cards.every((count, index) => count > 0
                            && controls.menus[index] === count),
                    JSON.stringify(controls)),
                check("right-click on a Home card lands on the card",
                    target.found && !opened.detailOpen,
                    JSON.stringify(target) + " / detail " + opened.detailOpen),
                check("right-click on a Home card opens the collection menu",
                    target.found && opened.open && opened.names.length === 4,
                    opened.open + " / " + opened.names.length + " / copy "
                        + (target.copy === undefined ? "?" : target.copy)),
                check("a Home card's menu files an unstarred save",
                    filed.pressed[0] === "true" && !!filedStats && filedStats.librarySaves >= 1,
                    filed.pressed.join(",") + " / saved "
                        + (filedStats ? filedStats.librarySaves : "?")
                        + " / " + target.id),
                check("Escape closes the Home card menu", !closed.open, closed.open)
            ];
        }
    },
    {
        name: "sidebar switches all four forms",
        path: "/movie-page/index.html",
        run: async (page) => {
            const results = [];
            await page.settle();

            const forms = [
                { value: "game", title: "Trending Games", cls: "game-card", art: 6 },
                { value: "music", title: "Trending Music", cls: "music-card", art: 6 },
                { value: "book", title: "Trending Books", cls: "book-card", art: 6 },
                // movies: one fixture is deliberately art-less, so 5 of 6
                { value: "movie", title: "Trending Movies", cls: "movie-card", art: 5 }
            ];

            for (const form of forms) {
                await page.selectForm(form.value);
                const d = await page.dom();
                results.push(check(
                    form.value + ": title + card class",
                    d.title === form.title && d.cardClass.indexOf(form.cls) !== -1,
                    d.title + " / " + d.cardClass
                ));
                results.push(check(form.value + ": 6 cards, " + form.art + " with artwork",
                    d.cards === 6 && d.withArt === form.art, d.cards + " cards, " + d.withArt + " art"));
            }

            // The music row is the only one with an artist subtitle; the book row
            // carries the author in its meta line. Those are the domain-specific
            // shapes worth pinning.
            await page.selectForm("music");
            const music = await page.dom();
            results.push(check("music shows an artist subtitle", music.subtitle.trim().length > 0, music.subtitle));

            await page.selectForm("book");
            const book = await page.dom();
            results.push(check("book meta carries the author", /Tolkien|Herbert|Fitzgerald/.test(book.meta.join(" ")),
                book.meta[0]));

            return results;
        }
    },
    {
        name: "account pill: John sits in every page's top-right corner",
        path: "/movie-page/index.html",
        run: async (page) => {
            const results = [];

            const probe = async (selector, label) => {
                const d = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                    const pill = document.querySelector(${JSON.stringify(selector)});
                    if (!pill) return { found: false };
                    const rect = pill.getBoundingClientRect();
                    const bar = pill.closest(".app-header, .topbar");
                    const barRect = bar ? bar.getBoundingClientRect() : null;
                    const name = pill.querySelector(".avatar-name");
                    const avatar = pill.querySelector(".avatar");
                    const caret = pill.querySelector(".avatar-caret");
                    const search = document.querySelector(".app-header .search-bar");
                    return {
                        found: true,
                        visible: rect.width > 0 && rect.height > 0,
                        name: name ? name.textContent.trim() : "",
                        initial: avatar ? avatar.textContent.trim() : "",
                        caret: caret ? caret.textContent.trim() : "",
                        rightGap: barRect ? Math.round(barRect.right - rect.right) : null,
                        centerGap: barRect
                            ? Math.round((rect.top + rect.height / 2) - (barRect.top + barRect.height / 2))
                            : null,
                        searchGap: search
                            ? Math.round(rect.left - search.getBoundingClientRect().right)
                            : null
                    };
                })())`));

                results.push(check(label + ": John pill is visible",
                    d.found === true && d.visible === true, d.found ? "visible" : "missing"));
                results.push(check(label + ": avatar J, name John, caret",
                    d.initial === "J" && d.name === "John" && d.caret === "▾",
                    d.initial + " / " + d.name + " / " + d.caret));
                results.push(check(label + ": pill sits at the top-right",
                    d.rightGap !== null && d.rightGap >= 0 && d.rightGap < 40
                        && d.centerGap !== null && Math.abs(d.centerGap) <= 6,
                    d.rightGap + "px right / " + d.centerGap + "px from centre"));
                if (d.searchGap !== null) {
                    results.push(check(label + ": pill clears the search bar",
                        d.searchGap >= 0, d.searchGap + "px clear"));
                }
            };

            await page.settle();

            // The app header is shared by Home, the four forms, My Saved and
            // My Collections; My Music keeps its own top bar with the same pill.
            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="home"]').click(); true`);
            await page.waitFor(`!document.getElementById("homeView").classList.contains("hidden")`);
            await probe(".app-header .avatar-btn", "home");

            for (const form of ["movie", "music", "book", "game"]) {
                await page.selectForm(form);
                await probe(".app-header .avatar-btn", form);
            }

            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="lists"]').click(); true`);
            await page.waitFor(`!document.getElementById("listsView").classList.contains("hidden")`);
            await probe(".app-header .avatar-btn", "my lists");

            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="favorites"]').click(); true`);
            await page.waitFor(`!document.getElementById("favoritesView").classList.contains("hidden")`);
            await probe(".app-header .avatar-btn", "favorites");

            // On a narrow window the label folds away (the music bar already
            // does this below 1040px) and the avatar still clears the search
            // bar instead of colliding with it or the page title.
            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="home"]').click(); true`);
            await page.waitFor(`!document.getElementById("homeView").classList.contains("hidden")`);
            await page.resize(600, 800);
            // The emulated viewport lands before media-dependent styles do;
            // let the next frames settle, like measureGrid does for the ladder.
            await page.evaluate(`(async () => {
                for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
                return true;
            })()`);
            const narrow = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const pill = document.querySelector(".app-header .avatar-btn");
                const search = document.querySelector(".app-header .search-bar");
                const name = pill.querySelector(".avatar-name");
                const rect = pill.getBoundingClientRect();
                const searchRect = search.getBoundingClientRect();
                const header = document.querySelector(".app-header").getBoundingClientRect();
                return {
                    visible: rect.width > 0 && rect.height > 0,
                    nameHidden: getComputedStyle(name).display === "none",
                    rightGap: Math.round(header.right - rect.right),
                    centerGap: Math.round((rect.top + rect.height / 2) - (header.top + header.height / 2)),
                    searchGap: Math.round(rect.left - searchRect.right),
                    overflow: Math.max(0,
                        document.documentElement.scrollWidth - document.documentElement.clientWidth)
                };
            })())`));
            await page.resetViewport();
            results.push(check("600px: the pill keeps its place and folds the name",
                narrow.visible && narrow.nameHidden && narrow.rightGap >= 0 && narrow.rightGap < 40
                    && Math.abs(narrow.centerGap) <= 6 && narrow.searchGap >= 0,
                narrow.rightGap + "px right / " + narrow.searchGap + "px clear / name hidden "
                    + narrow.nameHidden));
            results.push(check("600px: the header never overflows", narrow.overflow === 0, narrow.overflow));

            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="mymusic"]').click(); true`);
            await page.waitFor(`!document.getElementById("myMusicView").classList.contains("hidden")`);
            await probe(".mymusic-view .avatar-btn", "my music");

            return results;
        }
    },
    {
        name: "a second click on the active form refreshes trending",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const before = await page.dom();
            const beforeGen = (await page.stats()).generation;

            await page.evaluate(`document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await page.waitFor(`window.__preview.stats().generation > ${beforeGen}`);
            const during = await page.dom();
            const duringStats = await page.stats();
            await page.settle();
            const after = await page.dom();

            return [
                check("the second click asks for fresh trending",
                    duringStats.kind === "trending" && duringStats.refresh === true,
                    duringStats.kind + " refresh=" + duringStats.refresh),
                check("the old cards stay painted while it runs",
                    during.cards === before.cards && during.skeletons === 0,
                    during.cards + " cards, " + during.skeletons + " skeletons"),
                check("the refreshed grid replaces the old one",
                    after.cards === before.cards && after.titles.join("|") === before.titles.join("|"),
                    after.cards + " cards")
            ];
        }
    },
    {
        name: "an empty search box refreshes trending",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const before = await page.stats();

            await page.evaluate(`document.getElementById("searchInput").value = "";
                document.getElementById("searchBtn").click(); true`);
            await page.waitFor(`window.__preview.stats().generation > ${before.generation}`);
            const stats = await page.stats();
            await page.settle();
            const d = await page.dom();

            return [
                check("the empty box asks for fresh trending",
                    stats.kind === "trending" && stats.refresh === true,
                    stats.kind + " refresh=" + stats.refresh),
                check("the grid is still trending after the refresh",
                    d.title === "Trending Movies" && d.cards === 6, d.title + " / " + d.cards)
            ];
        }
    },
    {
        name: "a typed search leaves the snapshot alone",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const stats = await page.search("Inception");
            const d = await page.dom();

            return [
                check("a typed search sends refresh=false",
                    stats.kind === "search" && stats.refresh === false,
                    stats.kind + " refresh=" + stats.refresh),
                check("the search still narrows the grid", d.cards === 1 && d.title === "Search Results",
                    d.cards + " / " + d.title)
            ];
        }
    },
    {
        name: "a failed refresh keeps the grid and reports above it",
        path: "/movie-page/index.html?scenario=errorafterfirst",
        run: async (page) => {
            await page.settle();
            const before = await page.dom();

            await page.evaluate(`document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await page.waitFor(`window.__preview.stats().status === "error"`);
            const after = await page.dom();
            const stats = await page.stats();

            return [
                check("the failed refresh asked for fresh trending",
                    stats.refresh === true, "refresh=" + stats.refresh),
                check("the old cards survive the failure",
                    after.cards === before.cards && after.cards === 6,
                    after.cards + " cards"),
                check("the failure reports above the grid",
                    /Simulated fetch failure/.test(after.emptyText), after.emptyText),
                check("the kept cards still carry their artwork",
                    after.withArt === before.withArt, after.withArt + " / " + before.withArt)
            ];
        }
    },
    {
        name: "a form's last search survives switching away and back",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.search("Inception");
            const searched = await page.dom();

            await page.selectForm("game");
            const game = await page.dom();
            const afterGameGen = (await page.stats()).generation;
            await page.selectForm("movie");
            const back = await page.dom();
            const backGen = (await page.stats()).generation;
            const input = await page.evaluate(`document.getElementById("searchInput").value`);

            return [
                check("the search narrows the grid", searched.cards === 1, searched.cards),
                check("a form visited for the first time still loads",
                    game.cards === 6 && game.title === "Trending Games",
                    game.cards + " / " + game.title),
                check("returning restores the saved cards",
                    back.cards === 1 && back.title === "Search Results",
                    back.cards + " / " + back.title),
                check("returning restores the query in the box", input === "Inception", input),
                check("returning restores the posters", back.withArt === 1, back.withArt),
                check("returning fires no request", backGen === afterGameGen,
                    afterGameGen + " → " + backGen)
            ].concat(artworkInvariants(back));
        }
    },
    {
        name: "double-clicking a form clears the search and returns to trending",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.search("Inception");
            const searched = await page.dom();

            // Two clicks on the same entry inside the one-second window.
            await page.evaluate(`(() => {
                const nav = document.querySelector('#sidebarNav [data-domain="movie"]');
                nav.click();
                nav.click();
                return true;
            })()`);
            await page.waitFor(`window.__preview.stats().kind === "trending"
                && window.__preview.stats().query === ""`);
            await page.settle();
            const d = await page.dom();
            const input = await page.evaluate(`document.getElementById("searchInput").value`);

            return [
                check("the search narrowed the grid first", searched.cards === 1, searched.cards),
                check("the double-click drops the query", input === "", input),
                check("the grid is back on trending",
                    d.title === "Trending Movies" && d.cards === 6, d.title + " / " + d.cards)
            ].concat(artworkInvariants(d));
        }
    },
    {
        name: "an open detail survives form switches and Settings",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            await page.evaluate(`document.querySelector("#movieGrid .movie-card").click(); true`);
            await page.waitFor(`window.__preview.stats().movieDetailArtDone
                && document.querySelectorAll("#movieView .movie-facts > div").length > 0`);
            const opened = await page.stats();

            await page.selectForm("music");
            await page.selectForm("movie");
            await page.waitFor(`!document.getElementById("movieView").classList.contains("hidden")`);

            const restored = JSON.parse(await page.evaluate(`JSON.stringify({
                movieVisible: !document.getElementById("movieView").classList.contains("hidden"),
                title: ((document.querySelector("#movieView .movie-title") || {}).textContent || "").trim(),
                posterArt: document.querySelectorAll("#movieView .movie-poster-img:not(.hidden)").length,
                castArt: document.querySelectorAll("#movieView .movie-cast-img:not(.hidden)").length,
                stillArt: document.querySelectorAll("#movieView .movie-shot-img:not(.hidden)").length,
                simArt: document.querySelectorAll("#movieView .movie-sim-img:not(.hidden)").length,
                generation: window.__preview.stats().movieDetailGeneration
            })`));

            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor(`!document.getElementById("settingsView").classList.contains("hidden")`);
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.getElementById("movieView").classList.contains("hidden")`);

            const afterSettings = JSON.parse(await page.evaluate(`JSON.stringify({
                movieVisible: !document.getElementById("movieView").classList.contains("hidden"),
                title: ((document.querySelector("#movieView .movie-title") || {}).textContent || "").trim(),
                generation: window.__preview.stats().movieDetailGeneration
            })`));

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")
                && document.getElementById("movieView").classList.contains("hidden")`);
            const back = await page.dom();

            return [
                check("the detail reopens after a form switch",
                    restored.movieVisible && restored.title === "Inception",
                    restored.movieVisible + " / " + restored.title),
                check("every artwork slot comes back",
                    restored.posterArt === 1 && restored.castArt === 8
                        && restored.stillArt === 3 && restored.simArt === 5,
                    restored.posterArt + "/" + restored.castArt + "/" + restored.stillArt + "/" + restored.simArt),
                check("reopening the detail fires no request",
                    restored.generation === opened.movieDetailGeneration,
                    opened.movieDetailGeneration + " → " + restored.generation),
                check("Settings returns to the detail it covered",
                    afterSettings.movieVisible && afterSettings.title === "Inception"
                        && afterSettings.generation === opened.movieDetailGeneration,
                    afterSettings.movieVisible + " / " + afterSettings.title),
                check("Back then returns to the restored grid",
                    back.cards === 6 && back.title === "Trending Movies",
                    back.cards + " / " + back.title)
            ];
        }
    },
    {
        name: "a form's scroll position survives switching away and back",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            // Narrow enough that the six-card grid is taller than the viewport.
            await page.resize(600, 700);
            await page.evaluate(`window.scrollTo(0, 300); true`);
            await page.waitFor(`window.scrollY > 0`);
            const before = await page.evaluate(`window.scrollY`);

            await page.selectForm("game");
            const left = await page.evaluate(`window.scrollY`);

            await page.selectForm("movie");
            await page.waitFor(`Math.abs(window.scrollY - ${before}) <= 1`);
            const after = await page.evaluate(`window.scrollY`);
            await page.resetViewport();

            return [
                check("a fresh form starts at the top", left === 0, left),
                check("returning restores the scroll position",
                    Math.abs(after - before) <= 1, before + " → " + after)
            ];
        }
    },
    {
        name: "music card opens the song detail",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.selectForm("music");

            await page.evaluate(`document.querySelector("#movieGrid .music-card").click(); true`);
            await page.waitFor(`document.querySelectorAll("#songView .lyrics-line").length > 0`);
            // The related thumbnails are the one artwork in the detail that is a
            // plain URL, so give the browser up to 3s to fetch/decode them before
            // sampling. A `display:none` + loading="lazy" image never gets there.
            await page.evaluate(`(async () => {
                const deadline = Date.now() + 3000;
                while (Date.now() < deadline) {
                    if (Array.prototype.every.call(
                        document.querySelectorAll("#songView .related-img"),
                        function (img) { return img.complete && img.naturalWidth > 0; })) return true;
                    await new Promise(function (resolve) { setTimeout(resolve, 25); });
                }
                return false;
            })()`);
            const shapes = await shapeInvariants(page, "#songView");

            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                songVisible: !document.getElementById("songView").classList.contains("hidden"),
                title: ((document.querySelector("#songView .song-title") || {}).textContent || "").trim(),
                artist: ((document.querySelector("#songView .song-artist") || {}).textContent || "").trim(),
                credits: document.querySelectorAll("#songView .credit-row").length,
                lyrics: document.querySelectorAll("#songView .lyrics-line").length,
                related: document.querySelectorAll("#songView .related-row").length,
                relatedArt: document.querySelectorAll("#songView .related-img").length,
                relatedLoaded: Array.prototype.filter.call(
                    document.querySelectorAll("#songView .related-img"),
                    function (img) { return img.naturalWidth > 0; }).length,
                dummyMarks: document.querySelectorAll("#songView .dummy-mark").length,
                artShown: !!document.querySelector("#songView .song-art-img:not(.hidden)"),
                language: ((document.querySelector("#songView .song-lang") || {}).textContent || "")
                    .replace(/\\s+/g, " ").trim(),
                relatedAll: (document.querySelector("#songView .related-all") || {}).href || "",
                creditsToggle: document.querySelectorAll("#songView .credits-toggle").length,
                creditsHidden: (function () {
                    var panel = document.querySelector("#songView .credit-all");
                    return !!panel && panel.classList.contains("hidden");
                })(),
                listenLinks: document.querySelectorAll("#songView .song-listen-link").length,
                aboutParas: document.querySelectorAll("#songView .about-body p").length,
                hasAboutToggle: document.querySelectorAll('#songView [data-action="about"]').length,
                verified: document.querySelectorAll("#songView .artist-verified").length,
                avatar: document.querySelectorAll("#songView .artist-avatar").length,
                albumCover: document.querySelectorAll("#songView .meta-cover").length,
                recorded: document.querySelectorAll("#songView .song-meta-cell.wide").length,
                stats: document.querySelectorAll("#songView .song-stat").length,
                palette: (document.querySelector("#songView .song-artwork") || {getAttribute: function () { return ""; }})
                    .getAttribute("style") || "",
                tiles: document.querySelectorAll("#songView .song-bento > .song-tile").length,
                paletteChips: document.querySelectorAll("#songView .song-palette .palette-chip").length,
                headPlay: document.querySelectorAll("#songView .t-head .song-action-primary").length,
                headGenius: document.querySelectorAll("#songView .t-head a.song-action").length,
                actionOrder: [...document.querySelectorAll("#songView .song-actions > .song-action")]
                    .map(function (el) {
                        return el.tagName === "A" ? "genius" : (el.dataset.action || "?");
                    }),
                saveText: document.querySelector('#songView [data-action="watchlist"]').textContent.trim(),
                collectionsActive: !!document.querySelector('#songView [data-action="collections"].active'),
                hasPlaylist: document.querySelectorAll('#songView [data-action="playlist"]').length,
                overflow: Math.max(0, document.getElementById("songView").scrollWidth
                    - document.getElementById("songView").clientWidth)
            })`));

            // Rumours is not seeded in My Saved, so the Collections action starts
            // unlit and its menu paints every shelf unticked.
            const menu = await collectionMenuOn(page, "#songView");

            await page.evaluate(`document.querySelector('#songView [data-action="credits"]').click(); true`);
            const creditsOpen = JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.querySelector("#songView .credit-all").classList.contains("hidden"),
                rows: document.querySelectorAll("#songView .credit-all-row").length
            })`));

            await page.evaluate(`document.querySelector('#songView [data-action="about"]').click(); true`);
            const aboutOpen = JSON.parse(await page.evaluate(`JSON.stringify({
                expanded: document.querySelector("#songView .about-body").classList.contains("expanded"),
                label: document.querySelector('#songView [data-action="about"]').textContent.trim()
            })`));

            // The primary action looks the title up in local_song. The preview
            // index is empty, so it must report the miss, not start the old
            // silent demo timer or show an unmocked-command error.
            await page.evaluate(`(async () => {
                const button = document.querySelector('#songView [data-action="play-local"]');
                for (let attempt = 0; attempt < 20; attempt++) {
                    button.click();
                    const note = document.querySelector("#songView .song-local-note");
                    if (note && note.textContent.indexOf("still loading") === -1) return true;
                    await new Promise((resolve) => setTimeout(resolve, 50));
                }
                return false;
            })()`);
            const localLookup = JSON.parse(await page.evaluate(`JSON.stringify({
                label: document.querySelector('#songView [data-action="play-local"]').textContent.trim(),
                note: ((document.querySelector("#songView .song-local-note") || {}).textContent || "").trim(),
                picker: document.querySelectorAll("#songView .song-local-choice").length
            })`));

            await page.evaluate(`document.querySelector('#songView [data-action="back"]').click(); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")
                && document.getElementById("songView").classList.contains("hidden")`);
            const back = JSON.parse(await page.evaluate(`JSON.stringify({
                cards: document.querySelectorAll("#movieGrid .movie-card").length,
                title: document.getElementById("sectionTitle").textContent
            })`));

            return [
                check("clicking a music card opens the detail view",
                    d.browseHidden && d.songVisible, d.browseHidden + "/" + d.songVisible),
                check("detail shows the song title and artist",
                    d.title === "Rumours" && d.artist === "Fleetwood Mac",
                    d.title + " / " + d.artist),
                check("detail streams the hero artwork", d.artShown, d.artShown),
                check("credits rows rendered", d.credits >= 2, d.credits),
                check("lyrics stream in from the LRCLIB lookup", d.lyrics === 8, d.lyrics),
                check("related rail resolves rows", d.related === 5, d.related),
                check("related rail paints a thumbnail per row",
                    d.relatedArt === 5 && d.relatedLoaded === 5,
                    d.relatedArt + "/" + d.relatedLoaded),
                check("duration is marked as demo data", d.dummyMarks === 1, d.dummyMarks),
                check("language pill carries the translation count",
                    d.language === "English · 22 translations", d.language),
                check("related rail links Genius' full relationships page",
                    d.relatedAll.indexOf("/relationships") !== -1, d.relatedAll),
                check("all-credits expander opens with the full bill",
                    d.creditsToggle === 1 && d.creditsHidden
                        && creditsOpen.open && creditsOpen.rows === 3,
                    d.creditsToggle + "/" + creditsOpen.rows),
                check("listen links render per provider", d.listenLinks === 2, d.listenLinks),
                check("About this song is collapsed behind Read more",
                    d.aboutParas === 3 && d.hasAboutToggle === 1
                        && aboutOpen.expanded && aboutOpen.label === "Show less",
                    d.aboutParas + "/" + aboutOpen.label),
                check("artist identity shows avatar and verified badge",
                    d.avatar === 1 && d.verified === 1, d.avatar + "/" + d.verified),
                check("album cover, recording location and community stats render",
                    d.albumCover === 1 && d.recorded === 1 && d.stats === 4,
                    d.albumCover + "/" + d.recorded + "/" + d.stats),
                check("artwork palette is applied to the hero",
                    d.palette.indexOf("--song-primary") !== -1, d.palette),
                check("detail lays out as seven bento tiles",
                    d.tiles === 7, d.tiles),
                check("details tile shows the three palette swatches",
                    d.paletteChips === 3, d.paletteChips),
                check("identity tile carries the local-play pill and Genius link",
                    d.headPlay === 1 && d.headGenius === 1,
                    d.headPlay + "/" + d.headGenius),
                check("identity actions run play, save, favorite, collections, Genius",
                    d.actionOrder.join(",") === "play-local,watchlist,favorite,collections,genius"
                        && d.saveText === "+ Save" && d.hasPlaylist === 0,
                    d.actionOrder.join(",") + " / " + d.saveText + " / playlists " + d.hasPlaylist),
                check("the Collections action opens the shelf menu in place",
                    !d.collectionsActive && menu.shelves === 4 && menu.pressed.length === 0
                        && menu.anchored && menu.viewVisible && menu.closed,
                    d.collectionsActive + " / " + menu.shelves + " / ["
                        + menu.pressed.join(",") + "] / anchored " + menu.anchored
                        + " / detail " + menu.closed),
                check("the primary action searches My Music and reports a miss",
                    localLookup.label.indexOf("Play") !== -1
                        && localLookup.label.indexOf("local") === -1
                        && localLookup.note.indexOf("Not found in My Music") !== -1
                        && localLookup.picker === 0,
                    localLookup.label + " / " + localLookup.note + " / choices " + localLookup.picker),
                check("detail view does not overflow horizontally", d.overflow === 0, d.overflow),
                check("back returns to the intact card grid",
                    back.cards === 6 && back.title === "Trending Music", back.cards + " / " + back.title)
            ].concat(shapes);
        }
    },
    {
        name: "movie card opens the movie detail",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            await page.evaluate(`document.querySelector("#movieGrid .movie-card").click(); true`);
            await page.waitFor(`window.__preview.stats().movieDetailArtDone
                && document.querySelectorAll("#movieView .movie-facts > div").length > 0`);
            const shapes = await shapeInvariants(page, "#movieView");

            const stats = await page.stats();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                movieVisible: !document.getElementById("movieView").classList.contains("hidden"),
                title: ((document.querySelector("#movieView .movie-title") || {}).textContent || "").trim(),
                tagline: ((document.querySelector("#movieView .movie-tagline") || {}).textContent || "").trim(),
                chips: document.querySelectorAll("#movieView .movie-kicker .chip").length,
                facts: document.querySelectorAll("#movieView .movie-facts > div").length,
                firstFact: ((document.querySelector("#movieView .movie-facts dt") || {}).textContent || "").trim()
                    + " = " + ((document.querySelector("#movieView .movie-facts dd") || {}).textContent || "").trim(),
                mutedFacts: document.querySelectorAll("#movieView .movie-facts dd.muted").length,
                keywords: document.querySelectorAll("#movieView .movie-keywords li").length,
                cast: document.querySelectorAll("#movieView .movie-cast-card").length,
                crewRoles: document.querySelectorAll("#movieView .movie-cast-meta .role.crew").length,
                stills: document.querySelectorAll("#movieView .movie-shot").length,
                similar: document.querySelectorAll("#movieView .movie-sim-card").length,
                tiles: document.querySelectorAll("#movieView .movie-bento > .movie-tile").length,
                posterHeight: document.querySelector("#movieView .t-poster").getBoundingClientRect().height,
                identHeight: document.querySelector("#movieView .t-ident").getBoundingClientRect().height,
                posterArt: document.querySelectorAll("#movieView .movie-poster-img:not(.hidden)").length,
                castArt: document.querySelectorAll("#movieView .movie-cast-img:not(.hidden)").length,
                stillArt: document.querySelectorAll("#movieView .movie-shot-img:not(.hidden)").length,
                simArt: document.querySelectorAll("#movieView .movie-sim-img:not(.hidden)").length,
                // The rail card is a <button>; WebKit's UA sheet sets it to
                // align-items:flex-start, which collapsed this aspect-ratio box
                // to 2×3px on macOS. Assert the 2:3 shape, not just the event.
                simPoster: (function () {
                    var r = document.querySelector("#movieView .movie-sim-poster").getBoundingClientRect();
                    return { w: Math.round(r.width), h: Math.round(r.height) };
                })(),
                visiblePlaceholders: document.querySelectorAll("#movieView .poster-placeholder:not(.hidden)").length,
                broken: [...document.querySelectorAll("#movieView img")]
                    .filter(i => i.getAttribute("src") && i.complete && i.naturalWidth === 0).length,
                trailerButton: !!document.querySelector('#movieView [data-action="trailer"]'),
                myMoviesButton: !!document.querySelector('#movieView [data-action="my-movies"]'),
                myMoviesPressed: document.querySelector('#movieView [data-action="my-movies"]').getAttribute("aria-pressed"),
                collectionsActive: !!document.querySelector('#movieView [data-action="collections"].active'),
                tmdb: [...document.querySelectorAll("#movieView a.movie-action")]
                    .map(a => a.href).filter(h => h.indexOf("themoviedb.org") !== -1).length,
                actions: document.querySelectorAll("#movieView .movie-action").length,
                overflow: Math.max(0, document.getElementById("movieView").scrollWidth
                    - document.getElementById("movieView").clientWidth)
            })`));

            // Inception is seeded in Neon Noir, so the Collections action is lit
            // and its menu paints that shelf as ticked. Escape closes the menu
            // and leaves the detail open.
            const menu = await collectionMenuOn(page, "#movieView");

            // The saved row *is* the watchlist membership (storage has no
            // separate flag), so the first click removes the row and the second
            // saves it again. Both directions must repaint the button.
            await page.evaluate(`document.querySelector('#movieView [data-action="watchlist"]').click(); true`);
            await page.waitFor(`document.querySelector('#movieView [data-action="watchlist"]')
                .getAttribute("aria-pressed") === "false"`);
            const watchlistOff = JSON.parse(await page.evaluate(`JSON.stringify({
                pressed: document.querySelector('#movieView [data-action="watchlist"]').getAttribute("aria-pressed"),
                text: document.querySelector('#movieView [data-action="watchlist"]').textContent.trim()
            })`));
            await page.evaluate(`document.querySelector('#movieView [data-action="watchlist"]').click(); true`);
            await page.waitFor(`document.querySelector('#movieView [data-action="watchlist"]')
                .getAttribute("aria-pressed") === "true"`);
            const watchlist = JSON.parse(await page.evaluate(`JSON.stringify({
                pressed: document.querySelector('#movieView [data-action="watchlist"]').getAttribute("aria-pressed"),
                text: document.querySelector('#movieView [data-action="watchlist"]').textContent.trim()
            })`));

            // My Movies is a second, independent library: the pill writes an
            // unlinked catalogue row and locks itself once the index owns it.
            await page.evaluate(`document.querySelector('#movieView [data-action="my-movies"]').click(); true`);
            await page.waitFor(`document.querySelector('#movieView [data-action="my-movies"]').getAttribute("aria-pressed") === "true"`);
            const myMovies = JSON.parse(await page.evaluate(`JSON.stringify({
                pressed: document.querySelector('#movieView [data-action="my-movies"]').getAttribute("aria-pressed"),
                text: document.querySelector('#movieView [data-action="my-movies"]').textContent.trim(),
                disabled: document.querySelector('#movieView [data-action="my-movies"]').disabled
            })`));

            // The trailer plays in-page: the button opens an embedded YouTube
            // player, and Escape closes the player without leaving the detail.
            await page.evaluate(`document.querySelector('#movieView [data-action="trailer"]').click(); true`);
            await page.waitFor(`!!document.querySelector(".movie-trailer iframe")`);
            const trailer = JSON.parse(await page.evaluate(`JSON.stringify((function () {
                var overlay = document.querySelector(".movie-trailer");
                var frame = document.querySelector(".movie-trailer-frame").getBoundingClientRect();
                var topLeft = document.elementFromPoint(6, 6);
                return {
                    overlay: !!overlay,
                    dialog: overlay.getAttribute("role"),
                    lightbox: overlay.dataset.lightboxOpen,
                    src: overlay.querySelector("iframe").src,
                    title: overlay.querySelector("iframe").title,
                    coversShell: !!topLeft && overlay.contains(topLeft),
                    ratio: frame.width / frame.height,
                    inViewport: frame.top >= 0 && frame.left >= 0
                        && frame.bottom <= window.innerHeight && frame.right <= window.innerWidth
                };
            })())`));
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.querySelector(".movie-trailer")`);
            const trailerClosed = await page.evaluate(
                `!document.getElementById("movieView").classList.contains("hidden")`);

            // The related rail opens another film through the same detail pair.
            const firstGen = stats.movieDetailGeneration;
            const relatedTitle = await page.evaluate(
                `document.querySelector("#movieView .movie-sim-card").dataset.title`);
            await page.evaluate(`document.querySelector("#movieView .movie-sim-card").click(); true`);
            await page.waitFor(`window.__preview.stats().movieDetailGeneration > ${firstGen}
                && window.__preview.stats().movieDetailStatus === "done"
                && ((document.querySelector("#movieView .movie-title") || {}).textContent || "").trim()
                    === ${JSON.stringify(relatedTitle)}`);
            const related = JSON.parse(await page.evaluate(`JSON.stringify({
                title: ((document.querySelector("#movieView .movie-title") || {}).textContent || "").trim(),
                generation: window.__preview.stats().movieDetailGeneration
            })`));

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")
                && document.getElementById("movieView").classList.contains("hidden")`);
            const back = JSON.parse(await page.evaluate(`JSON.stringify({
                cards: document.querySelectorAll("#movieGrid .movie-card").length,
                title: document.getElementById("sectionTitle").textContent
            })`));

            // The pill wrote a real row: My Movies paints it as a title waiting
            // for a video, so the link actions are the next step.
            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="mymovies"]').click(); true`);
            await page.waitFor(`!document.getElementById("myMoviesView").classList.contains("hidden")
                && !!document.querySelector('#myMoviesView .mm-card[data-movie="tmdb:27205"]')`);
            const shelf = JSON.parse(await page.evaluate(`JSON.stringify((function () {
                var card = document.querySelector('#myMoviesView .mm-card[data-movie="tmdb:27205"]');
                return {
                    title: (card.querySelector(".mm-card-title") || {}).textContent.trim(),
                    state: card.dataset.state,
                    meta: (card.querySelector(".mm-card-meta") || {}).textContent.trim()
                };
            })())`));

            return [
                check("clicking a movie card opens the detail view",
                    d.browseHidden && d.movieVisible, d.browseHidden + "/" + d.movieVisible),
                check("detail shows the clicked film's identity",
                    d.title === "Inception" && d.tagline.indexOf("Your mind") === 0,
                    d.title + " / " + d.tagline),
                check("kicker carries year, certification and runtime", d.chips === 3, d.chips),
                check("facts ledger renders all twelve rows", d.facts === 12, d.facts),
                check("facts start with the release date",
                    d.firstFact === "Release = Jul 16, 2010" && d.mutedFacts === 5,
                    d.firstFact + " / " + d.mutedFacts + " muted"),
                check("keywords render as chips", d.keywords === 6, d.keywords),
                check("cast & crew render with the two crew roles",
                    d.cast === 8 && d.crewRoles === 2, d.cast + " / " + d.crewRoles),
                check("artwork stills render", d.stills === 3, d.stills),
                check("similar rail renders", d.similar === 5, d.similar),
                check("detail lays out as seven bento tiles", d.tiles === 7, d.tiles),
                check("the poster tile matches the identity tile's height",
                    Math.abs(d.posterHeight - d.identHeight) <= 1,
                    d.posterHeight + " / " + d.identHeight),
                check("poster streams into its slot", d.posterArt === 1, d.posterArt),
                check("every headshot streams into its slot", d.castArt === 8, d.castArt),
                check("every still streams into its slot", d.stillArt === 3, d.stillArt),
                check("every similar poster streams into its slot", d.simArt === 5, d.simArt),
                check("similar rail lays every poster out at 2:3",
                    d.simPoster.h > 100 && Math.abs(d.simPoster.w / d.simPoster.h - 2 / 3) < 0.02,
                    d.simPoster.w + "×" + d.simPoster.h),
                check("artwork replaces every placeholder",
                    d.visiblePlaceholders === 0 && d.broken === 0,
                    d.visiblePlaceholders + " placeholders / " + d.broken + " broken"),
                check("every queued image was emitted", stats.movieDetailArtEmitted === 17,
                    stats.movieDetailArtEmitted),
                check("identity carries trailer, my-movies, save, favorite, collections and TMDB actions",
                    d.trailerButton && d.myMoviesButton && d.tmdb === 1 && d.actions === 6,
                    d.trailerButton + " / " + d.myMoviesButton + " / " + d.actions),
                check("the my-movies pill adds an unlinked row and locks itself",
                    myMovies.pressed === "true" && myMovies.text.indexOf("In My Movies") !== -1
                        && myMovies.disabled,
                    myMovies.pressed + " / " + myMovies.text + " / disabled " + myMovies.disabled),
                check("the trailer opens an in-page YouTube embed",
                    trailer.overlay && trailer.dialog === "dialog" && trailer.lightbox === "true"
                        && trailer.src.indexOf("youtube.com/embed/preview") !== -1
                        && trailer.title === "Inception trailer",
                    trailer.src + " / " + trailer.title),
                check("the player covers the shell at 16:9",
                    trailer.coversShell && Math.abs(trailer.ratio - 16 / 9) < 0.02
                        && trailer.inViewport,
                    trailer.coversShell + " / " + trailer.ratio.toFixed(3)),
                check("Escape closes the player and stays on the detail",
                    trailerClosed === true, trailerClosed),
                check("watchlist toggles off, then back on and says so",
                    watchlistOff.pressed === "false" && watchlistOff.text.indexOf("+ Save") !== -1
                        && watchlist.pressed === "true"
                        && watchlist.text.indexOf("Saved") !== -1,
                    watchlistOff.text + " → " + watchlist.text),
                check("the Collections action opens the shelf menu in place",
                    d.collectionsActive && menu.shelves === 4 && menu.pressed.indexOf("1") >= 0
                        && menu.anchored && menu.viewVisible && menu.closed,
                    d.collectionsActive + " / " + menu.shelves + " / ["
                        + menu.pressed.join(",") + "] / anchored " + menu.anchored
                        + " / detail " + menu.closed),
                check("detail view does not overflow horizontally", d.overflow === 0, d.overflow),
                check("a similar card opens that film in the same view",
                    related.title === relatedTitle && related.generation === firstGen + 1,
                    related.title + " / gen " + related.generation),
                check("Escape returns to the intact card grid",
                    back.cards === 6 && back.title === "Trending Movies",
                    back.cards + " / " + back.title),
                check("the catalogue row opens My Movies waiting for a video",
                    shelf.title === "Inception" && shelf.state === "unlinked"
                        && shelf.meta.indexOf("Not linked") !== -1,
                    shelf.title + " / " + shelf.state + " / " + shelf.meta)
            ].concat(shapes);
        }
    },
    {
        name: "book card opens the book detail",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.selectForm("book");

            await page.evaluate(`document.querySelector("#movieGrid .book-card").click(); true`);
            await page.waitFor(`window.__preview.stats().bookDetailArtDone
                && document.querySelectorAll("#bookView .book-facts > div").length > 0`);
            const shapes = await shapeInvariants(page, "#bookView");

            const stats = await page.stats();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                bookVisible: !document.getElementById("bookView").classList.contains("hidden"),
                title: ((document.querySelector("#bookView .book-title") || {}).textContent || "").trim(),
                byline: ((document.querySelector("#bookView .book-byline-who b") || {}).textContent || "").trim(),
                chips: document.querySelectorAll("#bookView .book-kicker .chip").length,
                facts: document.querySelectorAll("#bookView .book-facts > div").length,
                firstFact: ((document.querySelector("#bookView .book-facts dt") || {}).textContent || "").trim()
                    + " = " + ((document.querySelector("#bookView .book-facts dd") || {}).textContent || "").trim(),
                spanFacts: document.querySelectorAll("#bookView .book-facts > div.span-all").length,
                keywords: document.querySelectorAll("#bookView .book-keywords li").length,
                editions: document.querySelectorAll("#bookView .book-edition").length,
                expenses: document.querySelectorAll("#bookView .book-edition-meta b").length,
                similar: document.querySelectorAll("#bookView .book-sim-card").length,
                tiles: document.querySelectorAll("#bookView .book-bento > .book-tile").length,
                actions: document.querySelectorAll("#bookView .book-action").length,
                sampleButton: !!document.querySelector('#bookView [data-action="sample"]'),
                myBooksButton: !!document.querySelector('#bookView [data-action="my-books"]'),
                myBooksPressed: document.querySelector('#bookView [data-action="my-books"]').getAttribute("aria-pressed"),
                saveText: document.querySelector('#bookView [data-action="watchlist"]').textContent.trim(),
                collectionsActive: !!document.querySelector('#bookView [data-action="collections"].active'),
                coverArt: document.querySelectorAll("#bookView .book-cover-img:not(.hidden)").length,
                authorArt: document.querySelectorAll("#bookView .book-author-img:not(.hidden)").length,
                editionArt: document.querySelectorAll("#bookView .book-edition-img:not(.hidden)").length,
                simArt: document.querySelectorAll("#bookView .book-sim-img:not(.hidden)").length,
                // Same button/flex trap as the movie rail (see its comment).
                simPoster: (function () {
                    var r = document.querySelector("#bookView .book-sim-poster").getBoundingClientRect();
                    return { w: Math.round(r.width), h: Math.round(r.height) };
                })(),
                visiblePlaceholders: document.querySelectorAll("#bookView .poster-placeholder:not(.hidden)").length,
                broken: [...document.querySelectorAll("#bookView img")]
                    .filter(i => i.getAttribute("src") && i.complete && i.naturalWidth === 0).length,
                overflow: Math.max(0, document.getElementById("bookView").scrollWidth
                    - document.getElementById("bookView").clientWidth)
            })`));

            // My Books is a second, independent library: the pill writes the
            // row and locks itself once the index owns it.
            await page.evaluate(`document.querySelector('#bookView [data-action="my-books"]').click(); true`);
            await page.waitFor(`document.querySelector('#bookView [data-action="my-books"]').getAttribute("aria-pressed") === "true"`);
            const myBooks = JSON.parse(await page.evaluate(`JSON.stringify({
                pressed: document.querySelector('#bookView [data-action="my-books"]').getAttribute("aria-pressed"),
                text: document.querySelector('#bookView [data-action="my-books"]').textContent.trim(),
                disabled: document.querySelector('#bookView [data-action="my-books"]').disabled
            })`));

            // The Lord of the Rings is not seeded in My Saved, so the Collections
            // action starts unlit and its menu paints every shelf unticked.
            const menu = await collectionMenuOn(page, "#bookView");

            // Browse sample opens the Internet Archive reader in an overlay;
            // Escape closes the reader without leaving the detail.
            await page.evaluate(`document.querySelector('#bookView [data-action="sample"]').click(); true`);
            await page.waitFor(`!!document.querySelector(".book-sample-overlay iframe")`);
            const sample = JSON.parse(await page.evaluate(`JSON.stringify((function () {
                var overlay = document.querySelector(".book-sample-overlay");
                var frame = document.querySelector(".book-sample-frame").getBoundingClientRect();
                var topLeft = document.elementFromPoint(6, 6);
                return {
                    overlay: !!overlay,
                    dialog: overlay.getAttribute("role"),
                    lightbox: overlay.dataset.lightboxOpen,
                    src: overlay.querySelector("iframe").src,
                    title: overlay.querySelector("iframe").title,
                    coversShell: !!topLeft && overlay.contains(topLeft),
                    inViewport: frame.top >= 0 && frame.left >= 0
                        && frame.bottom <= window.innerHeight && frame.right <= window.innerWidth
                };
            })())`));
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.querySelector(".book-sample-overlay")`);
            const sampleClosed = await page.evaluate(
                `!document.getElementById("bookView").classList.contains("hidden")`);

            // The similar rail opens another work through the same detail pair.
            const firstGen = stats.bookDetailGeneration;
            const relatedTitle = await page.evaluate(
                `document.querySelector("#bookView .book-sim-card").dataset.title`);
            await page.evaluate(`document.querySelector("#bookView .book-sim-card").click(); true`);
            await page.waitFor(`window.__preview.stats().bookDetailGeneration > ${firstGen}
                && window.__preview.stats().bookDetailStatus === "done"
                && ((document.querySelector("#bookView .book-title") || {}).textContent || "").trim()
                    === ${JSON.stringify(relatedTitle)}`);
            const related = JSON.parse(await page.evaluate(`JSON.stringify({
                title: ((document.querySelector("#bookView .book-title") || {}).textContent || "").trim(),
                generation: window.__preview.stats().bookDetailGeneration
            })`));

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")
                && document.getElementById("bookView").classList.contains("hidden")`);
            const back = JSON.parse(await page.evaluate(`JSON.stringify({
                cards: document.querySelectorAll("#movieGrid .book-card").length,
                title: document.getElementById("sectionTitle").textContent
            })`));

            return [
                check("clicking a book card opens the detail view",
                    d.browseHidden && d.bookVisible, d.browseHidden + "/" + d.bookVisible),
                check("detail shows the clicked work's identity",
                    d.title === "The Lord of the Rings" && d.byline === "J. R. R. Tolkien",
                    d.title + " / " + d.byline),
                check("kicker carries year, pages and edition count", d.chips === 3, d.chips),
                check("facts ledger renders all eight rows", d.facts === 8, d.facts),
                check("facts start with the publication year",
                    d.firstFact === "First published = 1954" && d.spanFacts === 2,
                    d.firstFact + " / " + d.spanFacts + " full width"),
                check("subjects render as chips", d.keywords === 3, d.keywords),
                check("other editions render", d.editions === 4 && d.expenses === 4,
                    d.editions + " / " + d.expenses),
                check("similar rail renders", d.similar === 5, d.similar),
                check("detail lays out as seven bento tiles", d.tiles === 7, d.tiles),
                check("identity carries sample, my-books, save, favorite, collections and Open Library actions",
                    d.sampleButton && d.myBooksButton && d.actions === 6 && d.saveText === "+ Save",
                    d.sampleButton + " / " + d.actions + " / " + d.saveText),
                check("the my-books pill adds the row and locks itself",
                    myBooks.pressed === "true" && myBooks.text.indexOf("In My Books") !== -1
                        && myBooks.disabled,
                    myBooks.pressed + " / " + myBooks.text + " / disabled " + myBooks.disabled),
                check("the Collections action opens the shelf menu in place",
                    !d.collectionsActive && menu.shelves === 4 && menu.pressed.length === 0
                        && menu.anchored && menu.viewVisible && menu.closed,
                    d.collectionsActive + " / " + menu.shelves + " / ["
                        + menu.pressed.join(",") + "] / anchored " + menu.anchored
                        + " / detail " + menu.closed),
                check("cover streams into its slot", d.coverArt === 1, d.coverArt),
                check("the author photo paints the byline and the author tile", d.authorArt === 2, d.authorArt),
                check("every covered edition streams into its slot", d.editionArt === 3, d.editionArt),
                check("every similar cover streams into its slot", d.simArt === 5, d.simArt),
                check("similar rail lays every cover out at 2:3",
                    d.simPoster.h > 100 && Math.abs(d.simPoster.w / d.simPoster.h - 2 / 3) < 0.02,
                    d.simPoster.w + "×" + d.simPoster.h),
                check("a coverless edition keeps its placeholder instead of breaking",
                    d.visiblePlaceholders === 1 && d.broken === 0,
                    d.visiblePlaceholders + " placeholders / " + d.broken + " broken"),
                check("every queued image was emitted", stats.bookDetailArtEmitted === 10,
                    stats.bookDetailArtEmitted),
                check("Browse sample opens the Internet Archive reader",
                    sample.overlay && sample.dialog === "dialog" && sample.lightbox === "true"
                        && sample.src.indexOf("archive.org/embed/lordofrings0000tolk") !== -1
                        && sample.title === "The Lord of the Rings sample reader",
                    sample.src + " / " + sample.title),
                check("the sample reader covers the shell and fits the viewport",
                    sample.coversShell && sample.inViewport,
                    sample.coversShell + " / " + sample.inViewport),
                check("Escape closes the sample and stays on the detail",
                    sampleClosed === true, sampleClosed),
                check("detail view does not overflow horizontally", d.overflow === 0, d.overflow),
                check("a similar card opens that work in the same view",
                    related.title === relatedTitle && related.generation === firstGen + 1,
                    related.title + " / gen " + related.generation),
                check("Escape returns to the intact card grid",
                    back.cards === 6 && back.title === "Trending Books",
                    back.cards + " / " + back.title)
            ].concat(shapes);
        }
    },
    {
        name: "game card opens the game detail",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.selectForm("game");

            await page.evaluate(`document.querySelector("#movieGrid .game-card").click(); true`);
            await page.waitFor(`window.__preview.stats().gameDetailArtDone
                && document.querySelectorAll("#gameView .game-facts > div").length > 0`);
            const shapes = await shapeInvariants(page, "#gameView");

            const stats = await page.stats();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                gameVisible: !document.getElementById("gameView").classList.contains("hidden"),
                title: ((document.querySelector("#gameView .game-title") || {}).textContent || "").trim(),
                lede: ((document.querySelector("#gameView .game-lede") || {}).textContent || "").trim(),
                chips: document.querySelectorAll("#gameView .game-chip").length,
                meta: document.querySelectorAll("#gameView .game-meta-row span:not(.game-dot)").length,
                stats: document.querySelectorAll("#gameView .game-stat").length,
                firstStat: ((document.querySelector("#gameView .game-stat dt") || {}).textContent || "").trim()
                    + " = " + ((document.querySelector("#gameView .game-stat dd") || {}).textContent || "").trim(),
                facts: document.querySelectorAll("#gameView .game-facts > div").length,
                firstFact: ((document.querySelector("#gameView .game-facts dt") || {}).textContent || "").trim()
                    + " = " + ((document.querySelector("#gameView .game-facts dd") || {}).textContent || "").trim(),
                quote: document.querySelectorAll("#gameView .game-opening").length,
                paragraphs: document.querySelectorAll("#gameView .game-prose p").length,
                stills: document.querySelectorAll("#gameView .game-still").length,
                platforms: document.querySelectorAll("#gameView .game-platform-tile").length,
                specs: document.querySelectorAll("#gameView .game-spec-row").length,
                related: document.querySelectorAll("#gameView .game-rel-card").length,
                relatedKicker: ((document.querySelector("#gameView .game-related .game-kicker") || {}).textContent || "").trim(),
                actions: document.querySelectorAll("#gameView .game-action").length,
                saveText: document.querySelector('#gameView [data-action="watchlist"]').textContent.trim(),
                collectionsActive: !!document.querySelector('#gameView [data-action="collections"].active'),
                recordLink: [...document.querySelectorAll("#gameView a")]
                    .filter(a => a.href.indexOf("thegamesdb.net") !== -1).length,
                boxartArt: document.querySelectorAll("#gameView .game-cover-img:not(.hidden)").length,
                heroArt: document.querySelectorAll("#gameView .game-hero-bg:not(.hidden)").length,
                stillArt: document.querySelectorAll("#gameView .game-still-img:not(.hidden)").length,
                relatedArt: document.querySelectorAll("#gameView .game-rel-img:not(.hidden)").length,
                // Same button/flex trap as the movie and book rails (see their
                // comments): WebKit collapses the aspect-ratio box to 2×3px.
                relPoster: (function () {
                    var r = document.querySelector("#gameView .game-rel-poster").getBoundingClientRect();
                    return { w: Math.round(r.width), h: Math.round(r.height) };
                })(),
                visiblePlaceholders: document.querySelectorAll("#gameView .poster-placeholder:not(.hidden)").length,
                broken: [...document.querySelectorAll("#gameView img")]
                    .filter(i => i.getAttribute("src") && i.complete && i.naturalWidth === 0).length,
                overflow: Math.max(0, document.getElementById("gameView").scrollWidth
                    - document.getElementById("gameView").clientWidth)
            })`));

            // Minecraft is not seeded in My Saved, so the Collections action
            // starts unlit and its menu paints every shelf unticked.
            const menu = await collectionMenuOn(page, "#gameView");

            // The save pill writes to the library store, not local state.
            await page.evaluate(`document.querySelector('#gameView [data-action="watchlist"]').click(); true`);
            const watchlist = JSON.parse(await page.evaluate(`JSON.stringify({
                pressed: document.querySelector('#gameView [data-action="watchlist"]').getAttribute("aria-pressed"),
                text: document.querySelector('#gameView [data-action="watchlist"]').textContent.trim()
            })`));

            // My Games is a second, independent library: the pill writes the
            // row and locks itself once the index owns it.
            await page.evaluate(`document.querySelector('#gameView [data-action="my-games"]').click(); true`);
            await page.waitFor(`document.querySelector('#gameView [data-action="my-games"]').getAttribute("aria-pressed") === "true"`);
            const myGames = JSON.parse(await page.evaluate(`JSON.stringify({
                pressed: document.querySelector('#gameView [data-action="my-games"]').getAttribute("aria-pressed"),
                text: document.querySelector('#gameView [data-action="my-games"]').textContent.trim(),
                disabled: document.querySelector('#gameView [data-action="my-games"]').disabled,
                listPressed: document.querySelector('#gameView [data-action="watchlist"]').getAttribute("aria-pressed")
            })`));

            // A screenshot opens the in-view lightbox; Escape closes the
            // lightbox first and only the second Escape leaves the page.
            await page.evaluate(`document.querySelector("#gameView .game-still-open").click(); true`);
            const lightbox = JSON.parse(await page.evaluate(`JSON.stringify((function () {
                const l = document.querySelector("#gameView .game-lightbox");
                const r = l.getBoundingClientRect();
                const vw = document.documentElement.clientWidth;
                const vh = document.documentElement.clientHeight;
                const atSidebar = document.elementFromPoint(20, Math.round(vh / 2));
                return {
                    open: !l.classList.contains("hidden"),
                    src: (l.querySelector(".game-lightbox-img") || {}).src || "",
                    caption: (l.querySelector(".game-lightbox-caption") || {}).textContent || "",
                    covers: Math.abs(r.top) < 1 && Math.abs(r.left) < 1
                        && Math.abs(r.width - vw) < 1 && Math.abs(r.height - vh) < 1,
                    aboveShell: !!atSidebar && l.contains(atSidebar)
                };
            })())`));
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            const afterFirstEscape = JSON.parse(await page.evaluate(`JSON.stringify({
                lightbox: !document.querySelector("#gameView .game-lightbox").classList.contains("hidden"),
                gameVisible: !document.getElementById("gameView").classList.contains("hidden")
            })`));

            // The related rail opens another game through the same detail pair.
            const firstGen = stats.gameDetailGeneration;
            const relatedTitle = await page.evaluate(
                `document.querySelector("#gameView .game-rel-card").dataset.title`);
            await page.evaluate(`document.querySelector("#gameView .game-rel-card").click(); true`);
            await page.waitFor(`window.__preview.stats().gameDetailGeneration > ${firstGen}
                && window.__preview.stats().gameDetailStatus === "done"
                && ((document.querySelector("#gameView .game-title") || {}).textContent || "").trim()
                    === ${JSON.stringify(relatedTitle)}`);
            const related = JSON.parse(await page.evaluate(`JSON.stringify({
                title: ((document.querySelector("#gameView .game-title") || {}).textContent || "").trim(),
                generation: window.__preview.stats().gameDetailGeneration,
                facts: document.querySelectorAll("#gameView .game-facts > div").length
            })`));

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")
                && document.getElementById("gameView").classList.contains("hidden")`);
            const back = JSON.parse(await page.evaluate(`JSON.stringify({
                cards: document.querySelectorAll("#movieGrid .game-card").length,
                title: document.getElementById("sectionTitle").textContent
            })`));

            // The sparse fixture: no rating, platform, publisher or developer,
            // no boxart and one screenshot — the page keeps placeholders and
            // drops the sections the record cannot fill.
            const sparseGen = await page.evaluate(`window.__preview.stats().gameDetailGeneration`);
            await page.evaluate(`document.querySelectorAll("#movieGrid .game-card")[3].click(); true`);
            await page.waitFor(`window.__preview.stats().gameDetailGeneration > ${sparseGen}
                && window.__preview.stats().gameDetailStatus === "done"
                && window.__preview.stats().gameDetailArtDone`);
            const sparse = JSON.parse(await page.evaluate(`JSON.stringify({
                title: ((document.querySelector("#gameView .game-title") || {}).textContent || "").trim(),
                facts: document.querySelectorAll("#gameView .game-facts > div").length,
                chips: document.querySelectorAll("#gameView .game-chip").length,
                platforms: document.querySelectorAll("#gameView .game-platform-tile").length,
                stills: document.querySelectorAll("#gameView .game-still").length,
                coverPlaceholder: document.querySelectorAll("#gameView .game-hero-cover .poster-placeholder:not(.hidden)").length,
                broken: [...document.querySelectorAll("#gameView img")]
                    .filter(i => i.getAttribute("src") && i.complete && i.naturalWidth === 0).length
            })`));

            return [
                check("clicking a game card opens the detail view",
                    d.browseHidden && d.gameVisible, d.browseHidden + "/" + d.gameVisible),
                check("detail shows the clicked game's identity",
                    d.title === "Minecraft" && d.lede.indexOf("Build, explore") === 0,
                    d.title + " / " + d.lede.slice(0, 32)),
                check("kicker and meta line carry year, genres, rating, players and platforms",
                    d.chips === 4 && d.meta === 3, d.chips + " chips / " + d.meta + " meta"),
                check("stat band renders four cells starting with the release year",
                    d.stats === 4 && d.firstStat.indexOf("Released = 2011") === 0,
                    d.stats + " / " + d.firstStat),
                check("record rail renders eight facts starting with the release date",
                    d.facts === 8 && d.firstFact === "Release = 2011-11-18",
                    d.facts + " / " + d.firstFact),
                check("the opening pull quote and both overview paragraphs render",
                    d.quote === 1 && d.paragraphs === 2, d.quote + " / " + d.paragraphs),
                check("screenshots render", d.stills === 3, d.stills),
                check("every platform renders as a tile", d.platforms === 4, d.platforms),
                check("the spec grid pairs players, release, genres and rating", d.specs === 4, d.specs),
                check("the related rail labels itself as same-series",
                    d.related === 4 && d.relatedKicker === "Same series",
                    d.related + " / " + d.relatedKicker),
                check("hero carries save, collections, my games, trailer and record actions",
                    d.actions === 6 && d.recordLink >= 1 && d.saveText === "+ Save",
                    d.actions + " / " + d.recordLink + " / " + d.saveText),
                check("boxart and fanart stream into their slots",
                    d.boxartArt === 1 && d.heroArt === 1, d.boxartArt + " / " + d.heroArt),
                check("every screenshot streams into its slot", d.stillArt === 3, d.stillArt),
                check("every related boxart streams into its slot", d.relatedArt === 4, d.relatedArt),
                check("related rail lays every boxart out at 2:3",
                    d.relPoster.h > 100 && Math.abs(d.relPoster.w / d.relPoster.h - 2 / 3) < 0.02,
                    d.relPoster.w + "×" + d.relPoster.h),
                check("artwork replaces every placeholder",
                    d.visiblePlaceholders === 0 && d.broken === 0,
                    d.visiblePlaceholders + " placeholders / " + d.broken + " broken"),
                check("every queued image was emitted", stats.gameDetailArtEmitted === 9,
                    stats.gameDetailArtEmitted),
                check("save toggles on and says so",
                    watchlist.pressed === "true" && watchlist.text.indexOf("Saved") !== -1,
                    watchlist.pressed + " / " + watchlist.text),
                check("the Collections action opens the shelf menu in place",
                    !d.collectionsActive && menu.shelves === 4 && menu.pressed.length === 0
                        && menu.anchored && menu.viewVisible && menu.closed,
                    d.collectionsActive + " / " + menu.shelves + " / ["
                        + menu.pressed.join(",") + "] / anchored " + menu.anchored
                        + " / detail " + menu.closed),
                check("the my-games pill adds the row and locks itself",
                    myGames.pressed === "true" && myGames.text.indexOf("In My Games") !== -1
                        && myGames.disabled && myGames.listPressed === "true",
                    myGames.pressed + " / " + myGames.text + " / " + myGames.disabled),
                check("a screenshot opens the lightbox with the same image",
                    lightbox.open && lightbox.src.indexOf("data:image/svg") === 0
                        && lightbox.caption.indexOf("Screenshot 1") !== -1,
                    lightbox.open + " / " + lightbox.caption.trim()),
                check("the lightbox covers the viewport above the shell",
                    lightbox.covers && lightbox.aboveShell,
                    lightbox.covers + " / " + lightbox.aboveShell),
                check("Escape closes the lightbox without leaving the page",
                    !afterFirstEscape.lightbox && afterFirstEscape.gameVisible,
                    afterFirstEscape.lightbox + " / " + afterFirstEscape.gameVisible),
                check("detail view does not overflow horizontally", d.overflow === 0, d.overflow),
                check("a related card opens that game in the same view",
                    related.title === relatedTitle && related.generation === firstGen + 1,
                    related.title + " / gen " + related.generation),
                check("Escape returns to the intact card grid",
                    back.cards === 6 && back.title === "Trending Games",
                    back.cards + " / " + back.title),
                check("a sparse record keeps its boxart placeholder",
                    sparse.coverPlaceholder === 1 && sparse.broken === 0,
                    sparse.coverPlaceholder + " placeholder / " + sparse.broken + " broken"),
                check("a sparse record drops the sections it cannot fill",
                    sparse.title.indexOf("Supercalifragilistic") === 0
                        && sparse.facts === 2 && sparse.chips === 1
                        && sparse.platforms === 0 && sparse.stills === 1,
                    sparse.facts + " facts / " + sparse.chips + " chips / "
                        + sparse.platforms + " platforms / " + sparse.stills + " stills")
            ].concat(shapes);
        }
    },
    {
        name: "sidebar: form buttons, inert items, collapse",
        path: "/movie-page/index.html",
        run: async (page) => {
            const shell = async () => JSON.parse(await page.evaluate(`JSON.stringify({
                forms: document.querySelectorAll("#sidebarNav [data-domain]").length,
                inert: document.querySelectorAll('[data-nav][aria-disabled="true"]').length,
                labels: [...document.querySelectorAll("#sidebarNav .nav-label")]
                    .map(el => el.textContent.trim()).join(" / "),
                active: (document.querySelector("#sidebarNav .nav-item.active") || {dataset: {}}).dataset.domain || "",
                sidebarWidth: document.getElementById("sidebar").getBoundingClientRect().width,
                gridWidth: document.getElementById("movieGrid").getBoundingClientRect().width,
                brandDisplay: getComputedStyle(document.querySelector(".brand")).display,
                expanded: document.getElementById("sidebarToggle").getAttribute("aria-expanded"),
                title: document.getElementById("sectionTitle").textContent
            })`));

            await page.settle();
            const open = await shell();

            // Home is a real destination now: it switches the page and leaves
            // the form sessions untouched.
            const beforeHome = await page.stats();
            await page.evaluate(`document.querySelector('#sidebarNav [data-nav="home"]').click(); true`);
            await page.waitFor(`!document.getElementById("homeView").classList.contains("hidden")`);
            const home = await shell();
            const afterHome = await page.stats();
            const homeActive = await page.evaluate(
                `document.querySelector('#sidebarNav [data-nav="home"]').classList.contains("active")`);

            // Back to the grid for the width measurements.
            await page.evaluate(`document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")`);

            await page.evaluate(`document.getElementById("sidebarToggle").click(); true`);
            await page.waitFor(`document.getElementById("sidebar").getBoundingClientRect().width < 100`);
            const collapsed = await shell();

            await page.evaluate(`document.getElementById("sidebarToggle").click(); true`);
            await page.waitFor(`document.getElementById("sidebar").getBoundingClientRect().width > 200`);
            const restored = await shell();

            return [
                check("four form buttons in the sidebar", open.forms === 4, open.forms),
                check("Home is a wired nav item, not inert", open.inert === 0, open.inert),
                check("Menu and Library are section labels", open.labels === "Menu / Library", open.labels),
                check("the form on screen is the active button", open.active === "movie", open.active),
                check("Home fires no request", afterHome.generation === beforeHome.generation,
                    beforeHome.generation + " → " + afterHome.generation),
                check("Home takes the active marker from the form",
                    homeActive, homeActive),
                check("the toggle collapses to the icon rail",
                    collapsed.sidebarWidth < 100 && collapsed.brandDisplay === "none"
                        && collapsed.expanded === "false",
                    collapsed.sidebarWidth + "px, brand " + collapsed.brandDisplay),
                check("collapsing hands the width to the card grid",
                    collapsed.gridWidth > open.gridWidth + 100,
                    open.gridWidth + " → " + collapsed.gridWidth),
                check("expanding restores the labels and the width",
                    restored.sidebarWidth > 200 && restored.brandDisplay !== "none"
                        && restored.expanded === "true",
                    restored.sidebarWidth + "px, brand " + restored.brandDisplay)
            ];
        }
    },

    {
        name: "my music: dashboard, library and dock",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const click = (selector) => page.evaluate(
                `document.querySelector(${JSON.stringify(selector)}).click(); true`);
            const clickText = (selector, text) => page.evaluate(`(() => {
                const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
                    .find((node) => node.textContent.trim() === ${JSON.stringify(text)});
                if (!el) throw new Error("missing: " + ${JSON.stringify(text)});
                el.click();
                return true;
            })()`);

            const read = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const view = document.getElementById("myMusicView");
                const dock = document.getElementById("player-dock");
                const main = view.querySelector(".main-column");
                const d = dock ? dock.getBoundingClientRect() : null;
                const m = main ? main.getBoundingClientRect() : null;
                const play = document.getElementById("play-btn");
                return {
                    view: !view.classList.contains("hidden"),
                    browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                    navActive: document.querySelector('#sidebarNav [data-nav="mymusic"]')
                        .classList.contains("active"),
                    formActive: document.querySelectorAll("#sidebarNav [data-domain].active").length,
                    appHeader: !!document.querySelector(".app-header"),
                    topbar: !!view.querySelector(".topbar"),
                    brand: !!view.querySelector(".topbar-brand"),
                    navItems: view.querySelectorAll(".topnav-item").length,
                    nowNav: [...view.querySelectorAll(".topnav-item")]
                        .filter((item) => item.textContent.trim() === "Now playing").length,
                    playIcon: play ? play.querySelectorAll("svg").length : 0,
                    playInk: play ? getComputedStyle(play).color : "",
                    playFill: play ? getComputedStyle(play).backgroundColor : "",
                    activeNav: (view.querySelector(".topnav-item.is-active") || {}).textContent || "",
                    greeting: (view.querySelector("#dash-greeting") || {}).textContent || "",
                    stats: (view.querySelector("#dash-stats") || {}).textContent || "",
                    collections: view.querySelectorAll(".collection-card").length,
                    collectionTracks: view.querySelectorAll(".collection-track").length,
                    recent: view.querySelectorAll(".recent-row").length,
                    deck: (view.querySelector("#dash-now-title") || {}).textContent || "",
                    dockTitle: (document.getElementById("dock-title") || {}).textContent || "",
                    playing: play ? play.getAttribute("aria-pressed") : null,
                    seekMax: Number((document.getElementById("seek") || {}).max || 0),
                    trackRows: view.querySelectorAll("#track-rows .track-row").length,
                    filter: (view.querySelector("#filter-row .filter-chip") || {}).textContent || "",
                    brokenArt: [...view.querySelectorAll("img")]
                        .filter((img) => img.complete && img.naturalWidth === 0).length,
                    dockInside: !!d && !!m
                        && d.left >= m.left - 1 && d.right <= m.right + 1
                        && d.bottom <= window.innerHeight + 1,
                    overflow: Math.max(0,
                        document.documentElement.scrollWidth - document.documentElement.clientWidth)
                };
            })())`));

            await click('#sidebarNav [data-nav="mymusic"]');
            await page.waitFor(
                '!document.getElementById("myMusicView").classList.contains("hidden")');
            const opened = await read();

            // The dashboard is populated from the demo library, not left empty.
            await click("#myMusicView .recent-row");
            await page.waitFor('document.getElementById("seek").max > 0');
            const started = await read();

            // The dock is the only door to Now playing: the nav has no entry.
            await click("#dock-track");
            await page.waitFor(
                '!document.getElementById("view-now").classList.contains("hidden")');
            await page.waitFor(
                '(() => { const c = document.getElementById("viz-canvas"); return !!c && c.width > 0; })()');
            const stage = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const canvas = document.getElementById("viz-canvas");
                return {
                    now: !document.getElementById("view-now").classList.contains("hidden"),
                    modes: document.querySelectorAll("#mode-tabs .mode-tab").length,
                    canvas: !!canvas && canvas.width > 0,
                    status: (document.getElementById("viz-status") || {}).textContent || ""
                };
            })())`));

            // The queue exposes a drag handle, a centred play mark and a remove
            // control on every row.
            await clickText("#myMusicView .topnav-item", "Queue");
            await page.waitFor('document.querySelectorAll("#queue-list .queue-row").length > 0');
            const queueState = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const rows = [...document.querySelectorAll("#queue-list .queue-row")];
                const first = rows[0];
                const ring = first ? first.querySelector(".queue-play") : null;
                const glyph = ring ? ring.querySelector("svg") : null;
                const centred = Boolean(ring && glyph) && (() => {
                    const a = ring.getBoundingClientRect();
                    const b = glyph.getBoundingClientRect();
                    return Math.abs((a.left + a.width / 2) - (b.left + b.width / 2)) <= 1
                        && Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) <= 1;
                })();
                return {
                    rows: rows.length,
                    grips: document.querySelectorAll("#queue-list .queue-grip").length,
                    removes: document.querySelectorAll("#queue-list .queue-remove").length,
                    centred
                };
            })())`));
            const removedRow = await page.evaluate(`(() => {
                const rows = [...document.querySelectorAll("#queue-list .queue-row")];
                const last = rows[rows.length - 1];
                if (!last) return false;
                last.querySelector(".queue-remove").click();
                return true;
            })()`);
            await page.waitFor(
                'document.querySelectorAll("#queue-list .queue-row").length === ' +
                (queueState.rows - 1));
            const queueAfter = JSON.parse(await page.evaluate(
                'JSON.stringify({ rows: document.querySelectorAll("#queue-list .queue-row").length })'));

            // All tracks pages 50 at a time like the prototype.
            await clickText("#myMusicView .topnav-item", "All tracks");
            await page.waitFor('document.querySelectorAll("#track-rows .track-row").length === 50');
            const paged = await read();
            await click("#load-more");
            await page.waitFor('document.querySelectorAll("#track-rows .track-row").length === 60');
            const loaded = await read();

            // A collection card opens the list pre-filtered.
            await clickText("#myMusicView .topnav-item", "Home");
            await page.waitFor('document.querySelectorAll(".collection-card").length === 3');
            await click("#myMusicView .collection-open");
            await page.waitFor('document.querySelectorAll("#track-rows .track-row").length > 0');
            const filtered = await read();

            // Narrow: no horizontal overflow and the dock stays inside the
            // content column instead of covering the app sidebar.
            await page.resize(640);
            await page.evaluate('new Promise((resolve) => setTimeout(resolve, 300))');
            const narrow = await read();
            await page.resetViewport();

            // Escape closes the settings drawer before it closes My Music.
            await click("#eq-btn");
            await page.waitFor('document.getElementById("settings-drawer").hidden === false');
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor('document.getElementById("settings-drawer").hidden === true');
            const afterDrawer = await read();
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor(
                'document.getElementById("myMusicView").classList.contains("hidden")');
            const closed = await read();

            return [
                check("My Music opens from the sidebar and hides the grid",
                    opened.view && opened.browseHidden && opened.navActive && opened.formActive === 0,
                    opened.view + " / " + opened.browseHidden + " / " + opened.formActive),
                check("the music page replaces the app header instead of stacking two bars",
                    opened.topbar && !opened.appHeader && opened.navItems === 4,
                    opened.topbar + " / header " + opened.appHeader + " / " + opened.navItems),
                check("the top-bar wordmark waits for the sidebar to collapse",
                    opened.brand === false && narrow.brand === true,
                    opened.brand + " / " + narrow.brand),
                check("the dashboard is populated from the demo library",
                    opened.collections === 3 && opened.collectionTracks > 0 && opened.recent > 0
                        && opened.stats.indexOf("tracks") !== -1 && opened.greeting !== "",
                    opened.collections + " cards, " + opened.recent + " recent, " + opened.stats),
                check("no artwork slot is a broken image",
                    opened.brokenArt === 0 && narrow.brokenArt === 0,
                    opened.brokenArt + " / " + narrow.brokenArt),
                check("playing a recent row loads the dock",
                    started.dockTitle !== "—" && started.playing === "true" && started.seekMax > 0,
                    started.dockTitle + " / " + started.playing + " / " + started.seekMax),
                check("the pause mark stays visible on the accent play button",
                    started.playing === "true" && started.playInk !== started.playFill,
                    started.playInk + " on " + started.playFill),
                check("the dock track opens Now playing and mounts the stage",
                    stage.now && stage.canvas && stage.modes === 6 && stage.status.length > 0,
                    stage.now + " / canvas " + stage.canvas + " / " + stage.modes + " modes"),
                check("the play mark survives playback and the nav drops Now playing",
                    started.playIcon === 1 && opened.nowNav === 0,
                    started.playIcon + " svg / " + opened.nowNav + " nav entry"),
                check("queue rows carry a grip, a centred play mark and remove",
                    queueState.rows > 0 && queueState.grips === queueState.rows
                        && queueState.removes === queueState.rows && queueState.centred,
                    queueState.rows + " rows / " + queueState.grips + " grips / "
                        + queueState.removes + " removes / centred " + queueState.centred),
                check("removing a queue row drops just that row",
                    removedRow && queueAfter.rows === queueState.rows - 1,
                    queueState.rows + " → " + queueAfter.rows),
                check("All tracks pages 50 rows and Load more adds the rest",
                    paged.trackRows === 50 && loaded.trackRows === 60,
                    paged.trackRows + " then " + loaded.trackRows),
                check("a collection card opens the list pre-filtered",
                    filtered.activeNav === "All tracks" && filtered.filter.indexOf("Album") === 0,
                    filtered.activeNav + " / " + filtered.filter),
                check("no horizontal overflow and the dock stays inside",
                    opened.overflow === 0 && opened.dockInside,
                    opened.overflow + " / inside " + opened.dockInside),
                check("the dashboard and dock fit a 640px viewport",
                    narrow.overflow === 0 && narrow.dockInside,
                    narrow.overflow + " / inside " + narrow.dockInside),
                check("Escape closes the drawer first, then My Music",
                    afterDrawer.view && afterDrawer.appHeader === false
                        && !closed.view && !closed.browseHidden,
                    afterDrawer.view + " / " + closed.view + " / " + closed.browseHidden)
            ];
        }
    },

    {
        name: "my music: the floating player follows the transport",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const click = (selector) => page.evaluate(
                `document.querySelector(${JSON.stringify(selector)}).click(); true`);

            const floated = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const el = document.getElementById("mini-player");
                if (!el) return { present: false };
                const r = el.getBoundingClientRect();
                const grip = el.querySelector(".mini-grip");
                return {
                    present: true,
                    corner: el.classList.contains("is-corner"),
                    left: Math.round(r.left),
                    top: Math.round(r.top),
                    inside: r.left >= 0 && r.top >= 0
                        && r.right <= window.innerWidth + 0.5
                        && r.bottom <= window.innerHeight + 0.5,
                    viz: !!el.querySelector("canvas.mini-viz"),
                    cover: !!el.querySelector("img.mini-media"),
                    grip: grip ? (() => {
                        const g = grip.getBoundingClientRect();
                        return { x: Math.round(g.x + g.width / 2), y: Math.round(g.y + g.height / 2) };
                    })() : null
                };
            })())`));

            const playback = () => page.evaluate(
                `document.getElementById("play-btn").getAttribute("aria-pressed")`);

            // Play a track in My Music, then leave the page the normal way.
            await click('#sidebarNav [data-nav="mymusic"]');
            await page.waitFor(
                '!document.getElementById("myMusicView").classList.contains("hidden")');
            await click("#myMusicView .recent-row");
            await page.waitFor('document.getElementById("seek").max > 0');
            const whileOpen = await floated();

            await click('#sidebarNav [data-domain="movie"]');
            await page.waitFor('document.getElementById("mini-player") !== null');
            const arrived = await floated();

            // Drag it by the grip with a real pointer, then release.
            await page.send("Input.dispatchMouseEvent", {
                type: "mousePressed", x: arrived.grip.x, y: arrived.grip.y,
                button: "left", buttons: 1, clickCount: 1
            });
            await page.send("Input.dispatchMouseEvent", {
                type: "mouseMoved", x: 1180, y: 820,
                button: "left", buttons: 1
            });
            await page.send("Input.dispatchMouseEvent", {
                type: "mouseReleased", x: 1180, y: 820,
                button: "left", buttons: 0, clickCount: 1
            });
            await page.waitFor(
                '!document.getElementById("mini-player").classList.contains("is-corner")');
            const dragged = await floated();

            // A narrow window must not strand the panel off-screen.
            await page.resize(640);
            await page.waitFor(`(() => {
                const el = document.getElementById("mini-player");
                const r = el.getBoundingClientRect();
                return r.right <= window.innerWidth + 0.5 && r.left >= 0;
            })()`);
            const narrow = await floated();
            await page.resetViewport();

            // The visualizer toggle swaps the spectrum for the cover.
            await click('#mini-player .mini-tool[aria-label="Hide visualizer"]');
            await page.waitFor('document.querySelector("#mini-player img.mini-media") !== null');
            const covered = await floated();
            await click('#mini-player .mini-tool[aria-label="Show visualizer"]');
            await page.waitFor('document.querySelector("#mini-player canvas.mini-viz") !== null');
            const spectated = await floated();

            // Closing with the default switch on pauses the transport.
            await click('#mini-player .mini-tool[aria-label="Close floating player"]');
            await page.waitFor('document.getElementById("mini-player") === null');
            const stopped = await playback();

            // Settings owns the same switches: recall the window, let closing
            // keep the music alive, and put the panel back in its corner.
            await click("#settingsNav");
            await page.waitFor(
                '!document.getElementById("settingsView").classList.contains("hidden")');
            const showDisabled = await page.evaluate(
                'document.getElementById("showMiniPlayer").disabled');
            await click("#showMiniPlayer");
            await page.waitFor('document.getElementById("mini-player") !== null');
            const recalled = await floated();

            await click("#miniStopOnClose");
            await click('#mini-player .mini-btn[aria-label="Play"]');
            await page.waitFor('document.getElementById("play-btn").getAttribute("aria-pressed") === "true"');
            await click('#mini-player .mini-tool[aria-label="Close floating player"]');
            await page.waitFor('document.getElementById("mini-player") === null');
            const keptPlaying = await playback();

            await click("#showMiniPlayer");
            await page.waitFor('document.getElementById("mini-player") !== null');
            await click("#resetMiniPlayerPosition");
            await page.waitFor(
                'document.getElementById("mini-player").classList.contains("is-corner")');
            const reset = await floated();

            // Leave the shared switches as found for the next test.
            await click("#miniStopOnClose");
            await click('#mini-player .mini-tool[aria-label="Close floating player"]');
            await page.waitFor('document.getElementById("mini-player") === null');

            // Maximize is the way back: the floating window hands control to
            // the full My Music page and gets out of its way.
            await click("#showMiniPlayer");
            await page.waitFor('document.getElementById("mini-player") !== null');
            await click('#mini-player .mini-tool[aria-label="Open My Music"]');
            await page.waitFor(`!document.getElementById("myMusicView").classList.contains("hidden")
                && document.getElementById("mini-player") === null`);
            const maximized = JSON.parse(await page.evaluate(`JSON.stringify({
                music: !document.getElementById("myMusicView").classList.contains("hidden"),
                mini: document.getElementById("mini-player") !== null
            })`));

            return [
                check("My Music shows no floating window over its own dock",
                    whileOpen.present === false, String(whileOpen.present)),
                check("leaving My Music floats the player in the corner",
                    arrived.present && arrived.corner && arrived.inside && arrived.viz,
                    arrived.present + " / corner " + arrived.corner + " / inside " + arrived.inside
                        + " / viz " + arrived.viz),
                check("the grip drags the window and keeps it on screen",
                    dragged.present && !dragged.corner && dragged.inside
                        && (dragged.left !== arrived.left || dragged.top !== arrived.top),
                    dragged.left + "," + dragged.top + " / corner " + dragged.corner
                        + " / inside " + dragged.inside),
                check("a 640px viewport pulls the window back inside",
                    narrow.present && narrow.inside, narrow.left + "," + narrow.top
                        + " / inside " + narrow.inside),
                check("the visualizer toggle swaps the spectrum for the cover",
                    covered.cover && !covered.viz && spectated.viz && !spectated.cover,
                    "cover " + covered.cover + " / viz " + spectated.viz),
                check("closing stops the music when the switch is on",
                    stopped === "false", String(stopped)),
                check("Settings recalls the window and closing keeps music when off",
                    showDisabled === false && recalled.present && keptPlaying === "true",
                    "disabled " + showDisabled + " / recalled " + recalled.present
                        + " / playing " + keptPlaying),
                check("Reset position returns the window to its corner",
                    reset.present && reset.corner, reset.left + "," + reset.top),
                check("maximize returns to My Music and hides the floating window",
                    maximized.music && !maximized.mini,
                    maximized.music + " / mini " + maximized.mini)
            ];
        }
    },

    {
        name: "my lists: queue, filters, actions, detail round-trip",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const view = async () => JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("listsView").classList.contains("hidden"),
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                listsActive: document.querySelector('#sidebarNav [data-nav="lists"]').classList.contains("active"),
                favoritesActive: document.querySelector('#sidebarNav [data-nav="favorites"]').classList.contains("active"),
                formActive: document.querySelectorAll("#sidebarNav [data-domain].active").length,
                title: (document.querySelector("#listsView .lib-title") || {}).textContent || "",
                headless: !document.querySelector("#listsView .lib-pagehead")
                    && !document.getElementById("librarySummary"),
                firstBlock: (document.getElementById("listsView").firstElementChild || {}).className || "",
                statusLabel: (document.querySelector(".lib-status-value") || {}).textContent || "",
                cards: [...document.querySelectorAll("#libraryQueue .lib-qcard")].map(card => ({
                    status: card.dataset.status,
                    id: card.dataset.id,
                    title: (card.querySelector(".lib-qtitle") || {}).textContent || "",
                    form: (card.querySelector(".lib-qfoot span") || {}).textContent || "",
                    favorite: !!card.querySelector(".lib-pill.favorite"),
                    ratio: (() => {
                        const r = card.querySelector(".lib-qposter").getBoundingClientRect();
                        return r.width ? Math.round((r.height / r.width) * 100) / 100 : 0;
                    })(),
                    withArt: !!card.querySelector(".lib-qposter .poster-img:not(.hidden)"),
                    broken: [...card.querySelectorAll("img")]
                        .filter(i => i.getAttribute("src") && i.complete && i.naturalWidth === 0).length
                })),
                columns: getComputedStyle(document.getElementById("libraryQueue")).gridTemplateColumns.split(" ").length,
                overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                empty: (document.getElementById("libraryEmpty") || {textContent: ""}).textContent.trim(),
                chips: [...document.querySelectorAll("#listsView .lib-chip")]
                    .map(b => b.dataset.queueForm + ":" + b.getAttribute("aria-pressed")).join(","),
                favoritesPressed: (document.getElementById("libraryFavoritesOnly") || {getAttribute: () => ""})
                    .getAttribute("aria-pressed"),
                detailOpen: !document.getElementById("movieView").classList.contains("hidden"),
                search: !!document.getElementById("searchInput"),
                searchValue: (document.getElementById("searchInput") || {}).value || "",
                ai: !!document.getElementById("aiToggle"),
                surprise: !!document.getElementById("surpriseBtn")
            })`));

            const click = (selector) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
            const type = (selector, value) => page.evaluate(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                const setter = Object.getOwnPropertyDescriptor(
                    window.HTMLInputElement.prototype, "value").set;
                setter.call(el, ${JSON.stringify(value)});
                el.dispatchEvent(new Event("input", { bubbles: true }));
                return el.value;
            })()`);
            const ids = (state) => state.cards.map(card => card.id).join(",");

            await click('#sidebarNav [data-nav="lists"]');
            await page.waitFor("window.__preview.stats().libraryArtDone === true");
            const open = await view();

            // The shared search box filters saved rows locally on submit.
            const searchStatsBefore = await page.stats();
            await type("#searchInput", "  dune ");
            const typedSearch = await view();
            await click("#searchBtn");
            await page.waitFor('document.querySelectorAll("#libraryQueue .lib-qcard").length === 1');
            const filteredSearch = await view();
            await type("#searchInput", "zzz");
            await click("#searchBtn");
            await page.waitFor(
                '(document.getElementById("libraryEmpty") || {}).textContent.indexOf("No saved items match") >= 0');
            const missedSearch = await view();
            await type("#searchInput", "");
            await click("#searchBtn");
            await page.waitFor('document.querySelectorAll("#libraryQueue .lib-qcard").length === 7');
            const clearedSearch = await view();
            const searchStatsAfter = await page.stats();

            // Leaving and reopening My Saved clears the filter and the box.
            await type("#searchInput", "dune");
            await click("#searchBtn");
            await page.waitFor('document.querySelectorAll("#libraryQueue .lib-qcard").length === 1');
            await click('#sidebarNav [data-domain="movie"]');
            await page.waitFor('!document.getElementById("browseView").classList.contains("hidden")');
            await click('#sidebarNav [data-nav="lists"]');
            await page.waitFor('!document.getElementById("listsView").classList.contains("hidden")');
            await page.waitFor('document.querySelectorAll("#libraryQueue .lib-qcard").length === 7');
            const reopenedSearch = await view();

            // The status dropdown filters in place and keeps the counts.
            await click("#libraryStatusButton");
            const menuOpen = await page.evaluate(
                '!document.getElementById("libraryStatusMenu").classList.contains("hidden")');
            await click('#libraryStatusMenu [data-status-filter="progress"]');
            const inProgress = await view();

            await click("#libraryStatusButton");
            await click('#libraryStatusMenu [data-status-filter="all"]');
            const allAgain = await view();

            // Form chips narrow the same library.
            await click('#listsView [data-queue-form="movie"]');
            const movies = await view();
            await click('#listsView [data-queue-form="all"]');

            // Favorites only is the sidebar My Collections entry's filter too.
            await click("#libraryFavoritesOnly");
            const favorites = await view();
            await click("#libraryFavoritesOnly");
            const favoritesOff = await view();

            // Advance moves want → progress and writes through the bridge.
            await click('#libraryQueue [data-q-advance="movie:680"]');
            await page.waitFor("window.__preview.stats().librarySaves >= 1");
            const advanced = await view();

            // A star on a watchlisted row keeps the row (it still belongs to a list).
            await click('#libraryQueue [data-q-fav="movie:680"]');
            await page.waitFor("window.__preview.stats().librarySaves >= 2");
            const starred = await view();

            // Remove drops the row.
            await click('#libraryQueue [data-q-remove="music:8434253"]');
            await page.waitFor("window.__preview.stats().libraryRemoves >= 1");
            const removed = await view();

            // Opening a row lands on its detail; Escape returns to the queue.
            await click('#libraryQueue .lib-qcard[data-id="movie:27205"]');
            await page.waitFor("window.__preview.stats().movieDetailStatus === \"done\"");
            const detail = await view();
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            const back = await view();

            // Below 1180px the queue becomes one column.
            await page.resize(1180);
            const narrow = await view();
            await page.resize(1280);

            // My Collections is its own destination: the entry leaves My Saved.
            await click('#sidebarNav [data-nav="favorites"]');
            const viaFavorites = JSON.parse(await page.evaluate(`JSON.stringify({
                favorites: !document.getElementById("favoritesView").classList.contains("hidden"),
                lists: !document.getElementById("listsView").classList.contains("hidden"),
                active: document.querySelector('#sidebarNav [data-nav="favorites"]').classList.contains("active"),
                listsActive: document.querySelector('#sidebarNav [data-nav="lists"]').classList.contains("active")
            })`));

            // The form the user came from must leave My Saved on the first
            // click, not be swallowed as an "already here" no-op.
            await click('#sidebarNav [data-domain="movie"]');
            await page.waitFor('!document.getElementById("browseView").classList.contains("hidden")');
            const backToForm = await view();

            const progressCount = allAgain.cards.filter(card => card.status === "progress").length;
            const musicCard = open.cards.filter(card => card.form === "Music")[0];
            const movieCard = open.cards.filter(card => card.form === "Movies")[0];

            return [
                check("My Saved opens from the sidebar and hides the grid",
                    open.open && open.browseHidden && open.listsActive && open.formActive === 0,
                    open.open + " / " + open.browseHidden + " / " + open.formActive),
                check("My Saved keeps the search box but not AI or Surprise",
                    open.search && !open.ai && !open.surprise,
                    open.search + " / AI " + open.ai + " / Surprise " + open.surprise),
                check("typing in the My Saved search box does not filter yet",
                    typedSearch.cards.length === 7, typedSearch.cards.length),
                check("Search filters My Saved rows by trimmed title substring",
                    filteredSearch.cards.length === 1
                        && filteredSearch.cards[0].title === "Dune"
                        && filteredSearch.searchValue === "dune",
                    ids(filteredSearch) + " / " + filteredSearch.searchValue),
                check("a My Saved search miss shows the local empty state",
                    missedSearch.cards.length === 0
                        && missedSearch.empty.indexOf("No saved items match") >= 0,
                    missedSearch.cards.length + " / " + missedSearch.empty),
                check("an empty My Saved search clears the filter",
                    clearedSearch.cards.length === 7, clearedSearch.cards.length),
                check("My Saved filtering fires no content request",
                    searchStatsAfter.generation === searchStatsBefore.generation
                        && searchStatsAfter.libraryLoads === searchStatsBefore.libraryLoads,
                    searchStatsBefore.generation + " -> " + searchStatsAfter.generation),
                check("reopening My Saved clears the applied filter and box",
                    reopenedSearch.cards.length === 7 && reopenedSearch.searchValue === "",
                    reopenedSearch.cards.length + " / " + reopenedSearch.searchValue),
                check("the queue paints every saved row", open.cards.length === 7, open.cards.length),
                check("rows are newest-save first",
                    open.cards[0].title === "Dune" && open.cards[6].title === "Pulp Fiction",
                    open.cards[0].title + " → " + open.cards[6].title),
                check("two queue rows per line on a wide window", open.columns === 2, open.columns),
                check("one row per line below 1180px", narrow.columns === 1, narrow.columns),
                check("every row streamed its artwork",
                    open.cards.every(card => card.withArt) && open.cards.every(card => card.broken === 0),
                    open.cards.filter(card => !card.withArt).length + " missing"),
                check("artwork keeps its real shape",
                    movieCard.ratio > 1.45 && movieCard.ratio < 1.55
                        && musicCard.ratio > 0.95 && musicCard.ratio < 1.05,
                    "movie " + movieCard.ratio + " / music " + musicCard.ratio),
                check("the page opens straight into the filter toolbar",
                    open.headless && open.firstBlock.indexOf("lib-toolbar") !== -1
                        && open.title === "",
                    open.firstBlock + " / " + open.headless),
                check("the status menu opens", menuOpen === true, menuOpen),
                check("In progress filters the queue in place",
                    inProgress.cards.length === progressCount && inProgress.cards.length === 3
                        && inProgress.cards.every(card => card.status === "progress")
                        && inProgress.statusLabel === "In progress",
                    inProgress.cards.length + " / " + inProgress.statusLabel),
                check("All saved restores the whole queue",
                    allAgain.cards.length === 7 && allAgain.statusLabel === "All saved",
                    allAgain.cards.length + " / " + allAgain.statusLabel),
                check("a form chip narrows to that form",
                    movies.cards.length === 2 && movies.cards.every(card => card.form === "Movies"),
                    ids(movies)),
                check("Favorites only shows the starred rows",
                    favorites.cards.length === 5 && favorites.cards.every(card => card.favorite)
                        && favorites.favoritesPressed === "true",
                    favorites.cards.length + " / " + favorites.favoritesPressed),
                check("turning the filter off restores the queue",
                    favoritesOff.cards.length === 7 && favoritesOff.favoritesPressed === "false",
                    favoritesOff.cards.length),
                check("advance moves a row want → in progress",
                    advanced.cards.filter(card => card.id === "movie:680")
                        .every(card => card.status === "progress"),
                    ids(advanced)),
                check("a star on a watchlisted row keeps the row",
                    starred.cards.length === 7
                        && starred.cards.filter(card => card.id === "movie:680")
                            .every(card => card.favorite),
                    starred.cards.length),
                check("remove drops the row",
                    removed.cards.length === 6
                        && !removed.cards.some(card => card.id === "music:8434253"),
                    removed.cards.length),
                check("a queue row opens its detail",
                    detail.detailOpen && !detail.open, detail.detailOpen + " / " + detail.open),
                check("Escape returns to the queue, not the grid",
                    back.open && !back.detailOpen && back.listsActive,
                    back.open + " / " + back.detailOpen),
                check("the My Collections entry is its own destination",
                    viaFavorites.favorites && !viaFavorites.lists
                        && viaFavorites.active && !viaFavorites.listsActive,
                    viaFavorites.favorites + " / " + viaFavorites.lists
                        + " / " + viaFavorites.active),
                check("the covered form's own button leaves My Saved on the first click",
                    !backToForm.open && !backToForm.browseHidden && backToForm.formActive === 1,
                    backToForm.open + " / " + backToForm.browseHidden + " / " + backToForm.formActive),
                check("the queue never overflows horizontally", open.overflow === 0, open.overflow)
            ];
        }
    },
    {
        name: "favorites: lanes, collection page, filing, detail round-trip",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const click = (selector) =>
                page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
            const type = (selector, value) => page.evaluate(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                const setter = Object.getOwnPropertyDescriptor(
                    window.HTMLInputElement.prototype, "value").set;
                setter.call(el, ${JSON.stringify(value)});
                el.dispatchEvent(new Event("input", { bubbles: true }));
                return el.value;
            })()`);
            const lanes = async () => JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("favoritesView").classList.contains("hidden"),
                lists: !document.getElementById("listsView").classList.contains("hidden"),
                names: [...document.querySelectorAll("#favoritesLanes [data-lane] .fav-lane-title")]
                    .map(node => node.textContent.replace(/\\s+/g, " ").trim()),
                lanes: document.querySelectorAll("#favoritesLanes [data-lane]").length,
                unfiledLane: !!document.querySelector('[data-lane="unfiled"]'),
                unfiledChip: !!document.querySelector('#favoritesIndex [data-jump="unfiled"]'),
                allCount: (() => {
                    const count = document.querySelector('#favoritesIndex [data-jump="all"] .fav-n');
                    return count ? Number(count.textContent) : -1;
                })(),
                cards: [...document.querySelectorAll("#favoritesLanes .fav-card")].map(card => ({
                    id: card.dataset.id,
                    ratio: (() => {
                        const r = card.querySelector(".fav-art").getBoundingClientRect();
                        return r.width ? Math.round((r.height / r.width) * 100) / 100 : 0;
                    })(),
                    body: (() => {
                        const copy = card.querySelector(".fav-copy");
                        const style = getComputedStyle(copy);
                        const meta = card.querySelector(".fav-card-meta");
                        const art = card.querySelector(".fav-art").getBoundingClientRect();
                        return {
                            padTop: parseFloat(style.paddingTop),
                            divider: parseFloat(style.borderTopWidth),
                            tint: getComputedStyle(card).backgroundColor,
                            footer: card.querySelector(".fav-card-foot").textContent.trim(),
                            below: Math.round(card.getBoundingClientRect().height - art.height),
                            metaFits: meta.scrollWidth <= meta.clientWidth + 1,
                            meta: meta.textContent.trim()
                        };
                    })()
                })),
                index: [...document.querySelectorAll("#favoritesIndex [data-jump]")]
                    .map(button => button.dataset.jump),
                indexNew: !!document.querySelector("#favoritesIndex #newCollection"),
                header: !!document.querySelector("#favoritesView .fav-head"),
                firstSwatch: (() => {
                    const node = document.querySelector(
                        "#favoritesLanes [data-lane] .fav-lane-title .fav-swatch");
                    return node ? node.getAttribute("style") : "";
                })(),
                favoritesActive: document.querySelector('#sidebarNav [data-nav="favorites"]')
                    .classList.contains("active"),
                listsActive: document.querySelector('#sidebarNav [data-nav="lists"]')
                    .classList.contains("active"),
                search: !!document.getElementById("searchInput"),
                searchValue: (document.getElementById("searchInput") || {}).value || "",
                empty: (document.getElementById("favoritesEmpty") || {textContent: ""}).textContent.trim(),
                ai: !!document.getElementById("aiToggle"),
                surprise: !!document.getElementById("surpriseBtn"),
                overflow: Math.max(0,
                    document.documentElement.scrollWidth - document.documentElement.clientWidth)
            })`));

            const collection = async () => JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("collectionView").classList.contains("hidden"),
                name: (document.getElementById("collectionName") || {}).value || "",
                blurb: (document.getElementById("collectionBlurb") || {}).value || "",
                heading: (document.getElementById("collectionTitle") || {}).textContent || "",
                checked: [...document.querySelectorAll("#collectionMembers input:checked")]
                    .map(input => input.dataset.member),
                rows: [...document.querySelectorAll("#collectionMembers input")]
                    .map(input => input.dataset.member),
                disabled: [...document.querySelectorAll("#collectionMembers input")]
                    .every(input => input.disabled),
                hint: !!document.getElementById("collectionHint"),
                error: (document.getElementById("collectionError") || {}).textContent || "",
                confirm: !!document.getElementById("collectionConfirm"),
                confirmText: (document.getElementById("collectionConfirm") || {}).textContent || "",
                favoritesActive: document.querySelector('#sidebarNav [data-nav="favorites"]')
                    .classList.contains("active"),
                search: !!document.getElementById("searchInput"),
                ai: !!document.getElementById("aiToggle"),
                surprise: !!document.getElementById("surpriseBtn"),
                detailOpen: !document.getElementById("movieView").classList.contains("hidden")
            })`));

            // --- the lanes screen
            await click('#sidebarNav [data-nav="favorites"]');
            await page.waitFor(
                '!document.getElementById("favoritesView").classList.contains("hidden")');
            const open = await lanes();

            await click('#favoritesIndex [data-jump="1"]');
            const jumped = JSON.parse(await page.evaluate(`JSON.stringify({
                active: document.querySelector('#favoritesIndex [data-jump="1"]')
                    .classList.contains("active")
            })`));

            // The shared search box filters collection names locally on submit.
            const searchStatsBefore = await page.stats();
            await type("#searchInput", "  night ");
            const typedSearch = await lanes();
            await click("#searchBtn");
            await page.waitFor('document.querySelectorAll("#favoritesLanes [data-lane]").length === 1');
            const filteredSearch = await lanes();
            await type("#searchInput", "zzz");
            await click("#searchBtn");
            await page.waitFor(
                '(document.getElementById("favoritesEmpty") || {}).textContent.indexOf("No collections match") >= 0');
            const missedSearch = await lanes();
            await type("#searchInput", "");
            await click("#searchBtn");
            await page.waitFor('document.querySelectorAll("#favoritesLanes [data-lane]").length === 4');
            const clearedSearch = await lanes();
            const searchStatsAfter = await page.stats();

            // Opening a collection clears the filter; returning shows every lane.
            await type("#searchInput", "reads");
            await click("#searchBtn");
            await page.waitFor('document.querySelectorAll("#favoritesLanes [data-lane]").length === 1');
            await click('[data-collection-edit="2"]');
            await page.waitFor(
                '!document.getElementById("collectionView").classList.contains("hidden")');
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor(
                '!document.getElementById("favoritesView").classList.contains("hidden")');
            const reopenedSearch = await lanes();

            // --- one shelf's page: rename, recolour, refile
            await click('[data-collection-edit="1"]');
            await page.waitFor(
                '!document.getElementById("collectionView").classList.contains("hidden")');
            const editing = await collection();
            await type("#collectionName", "Chrome Rain");
            await type("#collectionBlurb", "Neon and wet asphalt.");
            await click('.coll-accent[data-accent="cyan"]');
            await click("#collectionSave");
            await page.waitFor("window.__preview.stats().collectionSaves >= 1");
            await page.waitFor(
                'document.getElementById("collectionTitle").textContent === "Chrome Rain"');
            const renamed = await collection();

            // Unfiling is immediate, one local write, no Save button. The
            // starred row stays in My Saved but leaves the lanes entirely.
            await click('#collectionMembers input[data-member="movie:27205"]');
            await page.waitFor("window.__preview.stats().collectionMemberWrites >= 1");
            await page.waitFor(
                '!document.querySelector(\'#collectionMembers input[data-member="movie:27205"]\').checked');
            const unfiled = await collection();
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor(
                '!document.getElementById("favoritesView").classList.contains("hidden")');
            const afterUnfile = await lanes();
            await click('[data-collection-edit="1"]');
            await page.waitFor(
                '!document.getElementById("collectionView").classList.contains("hidden")');
            await click('#collectionMembers input[data-member="movie:27205"]');
            await page.waitFor("window.__preview.stats().collectionMemberWrites >= 2");

            // A saved row that is not starred can be filed too.
            await click('#collectionMembers input[data-member="music:5049949"]');
            await page.waitFor("window.__preview.stats().collectionMemberWrites >= 3");
            const unstarredFiled = await collection();

            // The name is unique per user: the error stays inline on the page.
            await type("#collectionName", "Late-Night Reads");
            await click("#collectionSave");
            await page.waitFor('!!document.getElementById("collectionError")');
            const duplicate = await collection();
            await type("#collectionName", "Chrome Rain");

            // A detail opened from the checklist returns to the collection.
            // The row's Open button sits beside the tick, not inside it.
            await page.evaluate(`(() => {
                const row = [...document.querySelectorAll("#collectionMembers li")]
                    .find(li => li.querySelector('input[data-member="movie:27205"]'));
                row.querySelector(".coll-open").click();
                return true;
            })()`);
            await page.waitFor("window.__preview.stats().movieDetailStatus === \"done\"");
            const fromCollection = await collection();
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor(
                '!document.getElementById("collectionView").classList.contains("hidden")');
            const backToCollection = await collection();
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor(
                '!document.getElementById("favoritesView").classList.contains("hidden")');

            // The renamed shelf and its colour came back to the lanes.
            const afterEdit = await lanes();
            const unstarredInLane = afterEdit.cards.some(
                card => card.id === "music:5049949");

            // --- a fresh draft: fields save before the checklist unlocks
            await click("#newCollection");
            await page.waitFor(
                '!document.getElementById("collectionView").classList.contains("hidden")');
            const draft = await collection();
            const draftDelete = await page.evaluate(
                '!document.getElementById("collectionDelete")');
            await type("#collectionName", "Test Shelf");
            await click("#collectionSave");
            await page.waitFor("window.__preview.stats().collectionSaves >= 2");
            await page.waitFor(
                'document.getElementById("collectionTitle").textContent === "Test Shelf"');
            const created = await collection();

            // --- delete with the inline confirmation
            await click("#collectionDelete");
            await page.waitFor('!!document.getElementById("collectionConfirm")');
            const confirming = await collection();
            await click("#collectionConfirm .coll-confirm-actions .coll-delete");
            await page.waitFor("window.__preview.stats().collectionDeletes >= 1");
            await page.waitFor(
                '!document.getElementById("favoritesView").classList.contains("hidden")');
            const afterDelete = await lanes();

            // --- a card opens its detail; Escape returns to My Collections
            await click('#favoritesLanes .fav-card[data-id="movie:27205"]');
            await page.waitFor("window.__preview.stats().movieDetailStatus === \"done\"");
            await page.waitFor(
                '!document.getElementById("movieView").classList.contains("hidden")');
            const fromCard = await lanes();
            const cardDetail = JSON.parse(await page.evaluate(`JSON.stringify({
                movieHidden: document.getElementById("movieView").classList.contains("hidden"),
                title: (document.querySelector("#movieView .movie-title") || {}).textContent || ""
            })`));
            await page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            await page.waitFor(
                '!document.getElementById("favoritesView").classList.contains("hidden")');
            const backToFavorites = await lanes();

            const movieCard = open.cards.find(card => card.id === "movie:27205");
            const musicCard = open.cards.find(card => card.id === "music:8434253");

            return [
                check("the sidebar My Collections entry opens the lanes screen",
                    open.open && !open.lists && open.favoritesActive && !open.listsActive,
                    open.open + " / " + open.lists),
                check("My Collections keeps the search box but not AI or Surprise",
                    open.search && !open.ai && !open.surprise,
                    open.search + " / AI " + open.ai + " / Surprise " + open.surprise),
                check("every collection renders in creation order, with no Unfiled lane",
                    open.lanes === 4
                        && open.names[0].indexOf("Neon Noir") === 0
                        && open.names[1].indexOf("Late-Night Reads") === 0
                        && open.names[2].indexOf("Focus Loop") === 0
                        && open.names[3].indexOf("Long Haul") === 0
                        && !open.unfiledLane
                        && open.names.every(name => name.indexOf("Unfiled") < 0),
                    open.names.join(" | ")),
                check("the index lists All and four collections, with no Unfiled chip",
                    open.index.length === 5 && open.index[0] === "all"
                        && open.index.join(",") === "all,1,2,3,4"
                        && !open.unfiledChip && open.allCount === 5,
                    open.index.join(",") + " / all " + open.allCount),
                check("the lanes screen opens on the index, with no page header",
                    !open.header && open.index.length > 0, open.header),
                check("New collection lives in the index",
                    open.indexNew, open.indexNew),
                check("the index jump marks the chosen lane", jumped.active === true,
                    jumped.active),
                check("typing in the My Collections search box does not filter yet",
                    typedSearch.lanes === 4, typedSearch.lanes),
                check("Search filters My Collections by trimmed name substring",
                    filteredSearch.lanes === 1
                        && filteredSearch.names[0].indexOf("Late-Night Reads") === 0
                        && filteredSearch.searchValue === "night",
                    filteredSearch.names.join(" | ") + " / " + filteredSearch.searchValue),
                check("a My Collections search miss shows the local empty state",
                    missedSearch.lanes === 0 && missedSearch.index.length === 0
                        && missedSearch.empty.indexOf("No collections match") >= 0,
                    missedSearch.lanes + " / " + missedSearch.empty),
                check("an empty My Collections search clears the filter",
                    clearedSearch.lanes === 4, clearedSearch.lanes),
                check("My Collections filtering fires no content request",
                    searchStatsAfter.generation === searchStatsBefore.generation
                        && searchStatsAfter.libraryLoads === searchStatsBefore.libraryLoads,
                    searchStatsBefore.generation + " -> " + searchStatsAfter.generation),
                check("opening a collection clears the filter and the box",
                    reopenedSearch.lanes === 4 && reopenedSearch.searchValue === "",
                    reopenedSearch.lanes + " / " + reopenedSearch.searchValue),
                check("posters keep 2:3 and covers stay square",
                    movieCard.ratio > 1.45 && movieCard.ratio < 1.55
                        && musicCard.ratio > 0.95 && musicCard.ratio < 1.05,
                    movieCard.ratio + " / " + musicCard.ratio),
                check("the copy sits in a card body under the poster",
                    movieCard.body.below > 40 && movieCard.body.padTop >= 8
                        && movieCard.body.divider >= 1
                        && movieCard.body.footer.toUpperCase() === "MOVIES"
                        && movieCard.body.tint !== "rgba(0, 0, 0, 0)"
                        && movieCard.body.metaFits,
                    JSON.stringify(movieCard.body)),
                check("the lanes screen never overflows horizontally",
                    open.overflow === 0, open.overflow),
                check("an edit button opens the collection page",
                    editing.open && !editing.detailOpen && editing.name === "Neon Noir"
                        && editing.favoritesActive,
                    editing.open + " / " + editing.name),
                check("a collection keeps the My Saved bar, without AI or Surprise",
                    editing.search && !editing.ai && !editing.surprise,
                    editing.search + " / AI " + editing.ai + " / Surprise " + editing.surprise),
                check("Save renames the shelf and recolours it",
                    renamed.heading === "Chrome Rain"
                        && renamed.blurb === "Neon and wet asphalt.",
                    renamed.heading + " / " + renamed.blurb),
                check("unfiling a favorite writes immediately and keeps the saved row",
                    unfiled.checked.indexOf("movie:27205") < 0
                        && unfiled.rows.indexOf("movie:27205") >= 0,
                    unfiled.checked.join(",") + " / rows " + unfiled.rows.join(",")),
                check("a starred row with no shelf disappears from the lanes",
                    afterUnfile.open && afterUnfile.lanes === 4
                        && !afterUnfile.unfiledLane && !afterUnfile.unfiledChip
                        && afterUnfile.allCount === 4
                        && !afterUnfile.cards.some(card => card.id === "movie:27205"),
                    "lanes " + afterUnfile.lanes + " / all " + afterUnfile.allCount
                        + " / cards " + afterUnfile.cards.map(card => card.id).join(",")),
                check("a saved row joins a collection without being starred",
                    unstarredFiled.checked.indexOf("music:5049949") >= 0
                        && unstarredInLane,
                    unstarredFiled.checked.join(",") + " / lane " + unstarredInLane),
                check("a taken name reports inline, not as a page error",
                    duplicate.error.indexOf("already taken") !== -1,
                    duplicate.error),
                check("an item opened from the checklist returns to the collection",
                    fromCollection.detailOpen && !fromCollection.open
                        && backToCollection.open && !backToCollection.detailOpen,
                    fromCollection.detailOpen + " / " + backToCollection.open),
                check("the renamed shelf keeps its lane and its new colour",
                    afterEdit.names[0].indexOf("Chrome Rain") === 0
                        && afterEdit.firstSwatch.indexOf("--collection-cyan") !== -1,
                    afterEdit.names[0] + " / " + afterEdit.firstSwatch),
                check("a fresh draft has fields but a locked checklist",
                    draft.open && draft.name === "" && draft.disabled && draft.hint,
                    draft.name + " / " + draft.disabled + " / " + draft.hint),
                check("a draft has nothing to delete yet", draftDelete === true, draftDelete),
                check("the first Save stores the draft on the same page",
                    created.open && created.heading === "Test Shelf"
                        && !created.disabled && !created.hint,
                    created.heading + " / " + created.disabled + " / " + created.hint),
                check("delete asks inline before removing the shelf",
                    confirming.confirm === true
                        && confirming.confirmText.indexOf("stay saved in My Saved") !== -1
                        && confirming.confirmText.indexOf("Unfiled") < 0,
                    confirming.confirm + " / " + confirming.confirmText.trim()),
                check("delete returns to the lanes without the shelf",
                    afterDelete.open && afterDelete.lanes === 4
                        && afterDelete.names.every(name => name.indexOf("Test Shelf") < 0),
                    afterDelete.names.join(" | ")),
                check("a lane card opens its detail",
                    !fromCard.open && !cardDetail.movieHidden
                        && cardDetail.title.trim() === "Inception",
                    fromCard.open + " / " + cardDetail.movieHidden + " / " + cardDetail.title),
                check("Escape from a detail returns to My Collections",
                    backToFavorites.open && !backToFavorites.detailOpen,
                    backToFavorites.open + " / " + backToFavorites.detailOpen)
            ];
        }
    },
    {
        name: "my searches: search-only save, trimmed set, duplicate replace, merge update",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settleHome();

            const click = (selector) =>
                page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
            const type = (selector, value) => page.evaluate(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                const setter = Object.getOwnPropertyDescriptor(
                    window.HTMLInputElement.prototype, "value").set;
                setter.call(el, ${JSON.stringify(value)});
                el.dispatchEvent(new Event("input", { bubbles: true }));
                return el.value;
            })()`);
            const escape = () => page.evaluate(
                'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
            const clickRow = (name) => page.evaluate(`(() => {
                const row = [...document.querySelectorAll("#savedSearches .search-row")]
                    .find(node => node.querySelector(".search-row-name").textContent
                        === ${JSON.stringify(name)});
                if (!row) return false;
                row.click();
                return true;
            })()`);
            const rowDate = (name) => page.evaluate(`(() => {
                const row = [...document.querySelectorAll("#savedSearches .search-row")]
                    .find(node => node.querySelector(".search-row-name").textContent
                        === ${JSON.stringify(name)});
                return row
                    ? (row.querySelector(".search-row-date") || {}).textContent || ""
                    : "";
            })()`);

            const nav = JSON.parse(await page.evaluate(`JSON.stringify({
                labels: [...document.querySelectorAll("#sidebarNav [data-nav]")]
                    .map(node => node.dataset.nav),
                badge: !!document.querySelector('#sidebarNav [data-nav="searches"] .nav-count')
            })`));
            const homeTrending = JSON.parse(await page.evaluate(`JSON.stringify({
                view: !document.getElementById("homeView").classList.contains("hidden"),
                save: !!document.getElementById("saveHomeSearch")
            })`));

            // --- Home: Save is hidden on the default set, shown once a query runs
            await page.evaluate(`document.getElementById("searchInput").value = "inception";
                document.getElementById("searchBtn").click(); true`);
            await page.waitFor(`(() => {
                const view = document.getElementById("homeView");
                const button = document.getElementById("saveHomeSearch");
                return view.querySelectorAll(".skeleton-card").length === 0
                    && [...view.querySelectorAll(".home-row-title")]
                        .every((node) => node.textContent.indexOf("for") !== -1)
                    && button !== null && !button.disabled;
            })()`);
            const homeSearchSave = await page.evaluate(
                '!!document.getElementById("saveHomeSearch")');
            const genBefore = (await page.stats()).generation;

            // --- the list
            await click('#sidebarNav [data-nav="searches"]');
            await page.waitFor(
                '!document.getElementById("searchesView").classList.contains("hidden")');
            const list = JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("searchesView").classList.contains("hidden"),
                header: !!document.getElementById("searchInput"),
                ai: !!document.getElementById("aiToggle"),
                surprise: !!document.getElementById("surpriseBtn"),
                newSearch: !!document.getElementById("newSearch"),
                count: (document.querySelector("#searchesView .searches-count") || {})
                    .textContent || "",
                navActive: document.querySelector('#sidebarNav [data-nav="searches"]')
                    .classList.contains("active"),
                rows: [...document.querySelectorAll("#savedSearches .search-row")].map(row => ({
                    name: (row.querySelector(".search-row-name") || {}).textContent || "",
                    chips: [...row.querySelectorAll(".search-chip")]
                        .map(chip => chip.textContent.trim()),
                    thumbs: row.querySelectorAll(".search-row-thumb img").length,
                    more: (row.querySelector(".search-row-more") || {}).textContent || "",
                    date: (row.querySelector(".search-row-date") || {}).textContent || ""
                }))
            })`));

            // --- the header search filters the saved list by name on submit
            const genBeforeFilter = (await page.stats()).generation;
            await page.evaluate(
                'document.getElementById("searchInput").value = "trend"; true');
            const filterTyped = JSON.parse(await page.evaluate(`JSON.stringify({
                names: [...document.querySelectorAll("#savedSearches .search-row .search-row-name")]
                    .map(node => node.textContent)
            })`));
            await page.evaluate('document.getElementById("searchBtn").click(); true');
            await page.waitFor(
                'document.querySelectorAll("#savedSearches .search-row").length === 1');
            const filtered = JSON.parse(await page.evaluate(`JSON.stringify({
                names: [...document.querySelectorAll("#savedSearches .search-row .search-row-name")]
                    .map(node => node.textContent),
                count: (document.querySelector("#searchesView .searches-count") || {})
                    .textContent || ""
            })`));
            await page.evaluate(
                'document.getElementById("searchInput").value = ""; document.getElementById("searchBtn").click(); true');
            await page.waitFor(
                'document.querySelectorAll("#savedSearches .search-row").length === 2');
            const cleared = await page.evaluate(
                'document.querySelectorAll("#savedSearches .search-row").length');
            await page.evaluate(
                'document.getElementById("searchInput").value = "zzz"; document.getElementById("searchBtn").click(); true');
            await page.waitFor('!!document.getElementById("savedSearchesEmpty")');
            const noMatch = JSON.parse(await page.evaluate(`JSON.stringify({
                message: (document.getElementById("savedSearchesEmpty") || {})
                    .textContent || "",
                rows: document.querySelectorAll("#savedSearches .search-row").length,
                count: (document.querySelector("#searchesView .searches-count") || {})
                    .textContent || ""
            })`));
            await page.evaluate(
                'document.getElementById("searchInput").value = "dream"; document.getElementById("searchBtn").click(); true');
            await page.waitFor(
                'document.querySelectorAll("#savedSearches .search-row").length === 1');
            await escape();
            await page.waitFor(
                'document.getElementById("searchesView").classList.contains("hidden")');
            await click('#sidebarNav [data-nav="searches"]');
            await page.waitFor(
                '!document.getElementById("searchesView").classList.contains("hidden")');
            const reopened = JSON.parse(await page.evaluate(`JSON.stringify({
                rows: document.querySelectorAll("#savedSearches .search-row").length,
                input: document.getElementById("searchInput").value,
                empty: !!document.getElementById("savedSearchesEmpty"),
                count: (document.querySelector("#searchesView .searches-count") || {})
                    .textContent || ""
            })`));
            const genAfterFilter = (await page.stats()).generation;

            // --- one saved set, painted from the frozen shelves
            await page.evaluate(
                'document.querySelectorAll("#savedSearches .search-row")[0].click(); true');
            await page.waitFor(
                '!document.getElementById("searchSetView").classList.contains("hidden")');
            const setPage = JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("searchSetView").classList.contains("hidden"),
                listHidden: document.getElementById("searchesView").classList.contains("hidden"),
                title: (document.querySelector("#searchSetView .searches-title") || {})
                    .textContent || "",
                head: !!document.querySelector("#searchSetView #backToSearches"),
                update: !!document.getElementById("updateResultsBtn"),
                eyebrow: !!document.querySelector("#searchSetView .searches-eyebrow"),
                banner: !!document.querySelector("#searchSetView .snapshot-banner"),
                meta: (document.querySelector("#searchSetView .searches-set-meta") || {})
                    .textContent || "",
                chips: document.querySelectorAll("#searchSetView .search-chip").length,
                titles: [...document.querySelectorAll("#searchSetView .home-row-title")]
                    .map(row => row.textContent.trim()),
                header: !!document.getElementById("searchInput"),
                ai: !!document.getElementById("aiToggle"),
                rows: [...document.querySelectorAll("#searchSetView [data-saved-row]")]
                    .map(row => ({
                        form: row.dataset.savedRow,
                        cards: row.querySelectorAll(".home-rail-card").length,
                        art: [...row.querySelectorAll(".rail-card-art img.poster-img")]
                            .filter(img => !img.classList.contains("hidden")
                                && !!img.getAttribute("src")).length
                    }))
            })`));
            const railShape = await shapeInvariants(page, "#searchSetView");
            const genAfterRead = (await page.stats()).generation;
            const readStats = await page.stats();

            // --- a frozen card opens the live detail, and Back returns here
            await page.evaluate(
                'document.querySelector(\'#searchSetView [data-saved-row="movie"] .home-rail-card\').click(); true');
            await page.waitFor("window.__preview.stats().movieDetailStatus === \"done\"");
            const cardDetail = JSON.parse(await page.evaluate(`JSON.stringify({
                movieOpen: !document.getElementById("movieView").classList.contains("hidden"),
                setHidden: document.getElementById("searchSetView").classList.contains("hidden"),
                title: (document.querySelector("#movieView .movie-title") || {}).textContent || ""
            })`));
            await escape();
            await page.waitFor(
                '!document.getElementById("searchSetView").classList.contains("hidden")');
            const backToSet = JSON.parse(await page.evaluate(`JSON.stringify({
                setOpen: !document.getElementById("searchSetView").classList.contains("hidden"),
                detailHidden: document.getElementById("movieView").classList.contains("hidden")
            })`));

            // Escape leaves the set for the list, and the list for the grid.
            await escape();
            await page.waitFor(
                '!document.getElementById("searchesView").classList.contains("hidden")');
            const backToList = await page.evaluate(
                '!document.getElementById("searchesView").classList.contains("hidden")');
            await escape();
            await page.waitFor(
                '!document.getElementById("browseView").classList.contains("hidden")');

            // --- Save is hidden on a trending tab, shown once a query runs
            await page.selectForm("movie");
            const tabTrendingSave = await page.evaluate(
                '!!document.getElementById("saveBrowseSearch")');
            await page.search("inception");
            const tabSearchSave = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const button = document.getElementById("saveBrowseSearch");
                return { present: !!button, enabled: button ? !button.disabled : false };
            })())`));
            await click("#saveBrowseSearch");
            await page.waitFor('!!document.getElementById("saveSearchDialog")');
            const dialog = JSON.parse(await page.evaluate(`JSON.stringify({
                prefill: (document.getElementById("saveSearchName") || {}).value || "",
                scope: (document.getElementById("saveSearchScope") || {}).textContent || ""
            })`));
            await type("#saveSearchName", "Dreams and deserts");
            await click("#saveSearchSubmit");
            await page.waitFor("window.__preview.stats().searchesDuplicates >= 1");
            const duplicate = JSON.parse(await page.evaluate(`JSON.stringify({
                warning: !!document.getElementById("saveSearchWarning"),
                stillOpen: !!document.getElementById("saveSearchDialog"),
                entries: window.__preview.stats().savedSearches
            })`));
            await click("#saveSearchSubmit");
            await page.waitFor("window.__preview.stats().searchesReplaces >= 1");
            await page.waitFor('!document.getElementById("saveSearchDialog")');
            const replaced = JSON.parse(await page.evaluate(`JSON.stringify({
                toast: (document.querySelector(".search-toast") || {}).textContent || "",
                open: window.__preview.stats().savedSearches,
                replaces: window.__preview.stats().searchesReplaces
            })`));

            // --- a new name stores a third entry
            await click("#saveBrowseSearch");
            await page.waitFor('!!document.getElementById("saveSearchDialog")');
            await type("#saveSearchName", "Rainy neon");
            await click("#saveSearchSubmit");
            await page.waitFor("window.__preview.stats().searchesSaves >= 3");
            await page.waitFor('!document.getElementById("saveSearchDialog")');
            const added = await page.stats();

            // --- Update merges onto the seeded entry: Shawshank is new, old five stay
            await click('#sidebarNav [data-nav="searches"]');
            await page.waitFor(
                '!document.getElementById("searchesView").classList.contains("hidden")');
            const trendingDateBefore = await rowDate("Trending now");
            await clickRow("Trending now");
            await page.waitFor(
                '!document.getElementById("searchSetView").classList.contains("hidden")');
            const genBeforeUpdate = (await page.stats()).generation;
            await click("#updateResultsBtn");
            await page.waitFor('!!document.getElementById("updateSearchDialog")');
            const updateDialog = JSON.parse(await page.evaluate(`JSON.stringify({
                copy: (document.querySelector("#updateSearchDialog .pm-lede") || {})
                    .textContent || "",
                note: (document.querySelector("#updateSearchDialog .pm-hint") || {})
                    .textContent || "",
                primary: (document.querySelector("#updateSearchDialog .pm-btn-primary") || {})
                    .textContent || ""
            })`));
            // Escape stages: the dialog first, then the page.
            await escape();
            await page.waitFor('!document.getElementById("updateSearchDialog")');
            const afterDialogClose = await page.evaluate(
                '!document.getElementById("searchSetView").classList.contains("hidden")');
            await click("#updateResultsBtn");
            await page.waitFor('!!document.getElementById("updateSearchDialog")');
            await click("#updateSearchDialog .pm-btn-primary");
            await page.waitFor("window.__preview.stats().searchesReplaces >= 2");
            await page.waitFor(
                '!!document.querySelector("#searchSetView .searches-notice")');
            const merged = JSON.parse(await page.evaluate(`JSON.stringify({
                notice: (document.querySelector("#searchSetView .searches-notice") || {})
                    .textContent || "",
                cards: document.querySelectorAll("#searchSetView .home-rail-card").length,
                titles: [...document.querySelectorAll(
                    "#searchSetView .home-rail-card .card-title")]
                    .map(node => node.textContent.trim()),
                generation: window.__preview.stats().generation,
                replacing: window.__preview.stats().searchesReplaces
            })`));

            await escape();
            await page.waitFor(
                '!document.getElementById("searchesView").classList.contains("hidden")');
            const trendingDateAfter = await rowDate("Trending now");

            // --- Updating a set with nothing new reports that instead of wiping
            await clickRow("Rainy neon");
            await page.waitFor(
                '!document.getElementById("searchSetView").classList.contains("hidden")');
            await click("#updateResultsBtn");
            await page.waitFor('!!document.getElementById("updateSearchDialog")');
            await click("#updateSearchDialog .pm-btn-primary");
            await page.waitFor("window.__preview.stats().searchesReplaces >= 3");
            await page.waitFor(
                '!!document.querySelector("#searchSetView .searches-notice")');
            const repeat = JSON.parse(await page.evaluate(`JSON.stringify({
                notice: (document.querySelector("#searchSetView .searches-notice") || {})
                    .textContent || "",
                cards: document.querySelectorAll("#searchSetView .home-rail-card").length
            })`));

            const [first, second] = list.rows;
            return [
                check("the sidebar keeps My Searches right under My Collections",
                    nav.labels.indexOf("searches") === nav.labels.indexOf("favorites") + 1,
                    nav.labels.join(" | ")),
                check("the sidebar keeps My Searches free of a count badge",
                    nav.badge === false, nav.badge),
                check("Home hides Save while the default set is showing",
                    homeTrending.view && !homeTrending.save,
                    homeTrending.view + " / " + homeTrending.save),
                check("Home shows Save once a query has results",
                    homeSearchSave === true, homeSearchSave),
                check("My Searches carries the My Saved bar, without AI or Surprise",
                    list.open && list.header && !list.ai && !list.surprise
                        && !list.newSearch && list.navActive,
                    list.open + " / bar " + list.header + " / AI " + list.ai
                        + " / Surprise " + list.surprise),
                check("the list paints one row per saved set with its count",
                    list.rows.length === 2 && list.count === "2",
                    list.rows.length + " rows, count " + list.count),
                check("typing in My Searches does not filter until Search",
                    filterTyped.names.length === 2,
                    filterTyped.names.join("|")),
                check("Search filters My Searches by saved search name",
                    filtered.names.join("|") === "Trending now" && filtered.count === "2",
                    filtered.names.join("|") + " / count " + filtered.count),
                check("an empty Search clears the My Searches filter",
                    cleared === 2, cleared),
                check("no matching saved name shows the short empty message",
                    noMatch.message.trim() === "No saved searches match."
                        && noMatch.rows === 0 && noMatch.count === "2",
                    noMatch.message.trim() + " / rows " + noMatch.rows
                        + " / count " + noMatch.count),
                check("reopening My Searches clears the filter and search box",
                    reopened.rows === 2 && reopened.input === "" && !reopened.empty
                        && reopened.count === "2",
                    reopened.rows + " / input " + JSON.stringify(reopened.input)
                        + " / count " + reopened.count),
                check("filtering My Searches runs no content request",
                    genAfterFilter === genBeforeFilter,
                    genBeforeFilter + " -> " + genAfterFilter),
                check("a Home entry claims four shelves and freezes them",
                    !!first && first.name === "Dreams and deserts"
                        && first.chips.indexOf("4 shelves") >= 0
                        && first.chips.indexOf("frozen") >= 0,
                    first ? first.name + " / " + first.chips.join(",") : "missing"),
                check("a tab entry claims one shelf",
                    !!second && second.chips.indexOf("1 shelf") >= 0,
                    second ? second.chips.join(",") : "missing"),
                check("row thumbnails are the saved artwork itself",
                    !!first && first.thumbs === 3 && first.more === "+3",
                    first ? first.thumbs + " thumbs, " + first.more : "missing"),
                check("a saved row is dated",
                    !!first && /^Saved /.test(first.date), first ? first.date : "missing"),
                check("opening a saved set paints it from the entry",
                    setPage.open && setPage.listHidden && setPage.title === "Dreams and deserts"
                        && setPage.head && setPage.update && setPage.header
                        && !setPage.ai,
                    setPage.title + " / bar " + setPage.header + " / AI " + setPage.ai),
                check("the saved set page is name, date and shelves only",
                    !setPage.eyebrow && !setPage.banner && setPage.chips === 0
                        && /^Saved /.test(setPage.meta)
                        && !/Query|cards|shelves|·/.test(setPage.meta)
                        && setPage.titles.join("|") === "Movies|Music|Books",
                    setPage.meta + " / " + setPage.titles.join("|")),
                check("only the shelves with cards are painted",
                    setPage.rows.length === 3
                        && setPage.rows.every(row => row.cards === 2),
                    setPage.rows.map(row => row.form + ":" + row.cards).join(" ")),
                check("every frozen card paints its saved artwork",
                    setPage.rows.every(row => row.art === 2),
                    setPage.rows.map(row => row.form + ":" + row.art).join(" ")),
                check("opening a set runs no request",
                    genAfterRead === genBefore && readStats.searchesLoads === 1,
                    genBefore + " -> " + genAfterRead + ", loads " + readStats.searchesLoads),
                ...railShape,
                check("a frozen card opens the live per-form detail",
                    cardDetail.movieOpen && cardDetail.setHidden
                        && cardDetail.title.trim() === "Inception",
                    cardDetail.movieOpen + " / " + cardDetail.setHidden + " / " + cardDetail.title),
                check("Back from a card returns to the saved set",
                    backToSet.setOpen && backToSet.detailHidden,
                    backToSet.setOpen + " / " + backToSet.detailHidden),
                check("Escape leaves the set for the list", backToList === true, backToList),
                check("a trending form tab hides Save",
                    tabTrendingSave === false, tabTrendingSave),
                check("a queried form tab shows Save prefilled with the query",
                    tabSearchSave.present && tabSearchSave.enabled
                        && dialog.prefill === "inception" && /Movies tab/.test(dialog.scope),
                    tabSearchSave.present + " / " + dialog.prefill + " / " + dialog.scope),
                check("a duplicate name asks before writing anything",
                    duplicate.warning && duplicate.stillOpen && duplicate.entries === 2,
                    duplicate.warning + " / " + duplicate.stillOpen + " / " + duplicate.entries),
                check("Replace rewrites the existing entry and reports it",
                    replaced.open === 2 && replaced.replaces === 1
                        && /Saved to My Searches/.test(replaced.toast),
                    replaced.open + " / " + replaced.replaces + " / " + replaced.toast),
                check("a fresh name stores another entry",
                    added.savedSearches === 3, added.savedSearches),
                check("Update asks before touching the frozen set",
                    afterDialogClose === true, afterDialogClose),
                check("Update dialog explains the merge",
                    /Any cards that come back new are added to the front of each shelf/
                        .test(updateDialog.copy)
                        && /its 5 saved cards are kept/.test(updateDialog.copy)
                        && updateDialog.note.trim()
                            === "New cards go to the front of each shelf; the cards already saved are kept."
                        && updateDialog.primary.trim() === "Update results",
                    updateDialog.primary.trim() + " / " + updateDialog.copy + " / "
                        + updateDialog.note),
                check("Update re-runs and prepends new cards while keeping saved ones",
                    merged.generation > genBeforeUpdate
                        && merged.notice.trim() === "Added 1 new card."
                        && merged.cards === 6
                        && merged.titles.join("|")
                            === "The Shawshank Redemption|Inception|The Dark Knight|Interstellar|Pulp Fiction|The Godfather",
                    merged.generation + " > " + genBeforeUpdate + " / " + merged.notice
                        + " / " + merged.cards + " / " + merged.titles.join("|")),
                check("Update keeps the saved date",
                    /^Saved /.test(trendingDateBefore)
                        && trendingDateAfter === trendingDateBefore,
                    trendingDateBefore + " -> " + trendingDateAfter),
                check("Update with no new cards reports that and keeps the cards",
                    repeat.notice.trim() === "No new cards this time."
                        && repeat.cards === 1,
                    repeat.notice.trim() + " / " + repeat.cards)
            ];
        }
    },
    {
        name: "search hit and miss",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.selectForm("book");

            await page.search("dune");
            const hit = await page.dom();

            await page.search("zzzz");
            const miss = await page.dom();

            return [
                check('search title is "Search Results"', hit.title === "Search Results", hit.title),
                check("dune matches exactly one book", hit.cards === 1 && hit.titles[0] === "Dune",
                    hit.cards + " cards: " + hit.titles.join(", ")),
                check("a miss falls through to the empty state", /No books found\./.test(miss.emptyText), miss.emptyText)
            ];
        }
    },
    {
        name: "AI toggle: opt-in, recommend kind, survives form switch",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            const toggleState = () => page.evaluate(
                `document.getElementById("aiToggle").getAttribute("aria-pressed")`);
            const initial = await toggleState();

            // The AI toggle is absolutely positioned inside the search bar; it
            // must never end up under the Search button.
            const overlap = await page.evaluate(`(() => {
                const a = document.getElementById("aiToggle").getBoundingClientRect();
                const b = document.getElementById("searchBtn").getBoundingClientRect();
                return a.right > b.left + 1;   // 1px rounding guard
            })()`);

            // Off by default: the box stays a direct catalog search.
            await page.search("dreams");
            const off = await page.stats();

            await page.evaluate(`document.getElementById("aiToggle").click(); true`);
            const pressed = await toggleState();

            await page.search("dreams");
            const on = await page.stats();
            const d = await page.dom();

            // A form switch reloads trending; it must not silently flip AI off.
            await page.selectForm("book");
            const afterSwitch = await toggleState();

            // Empty box with AI on: trending, never a model call.
            const beforeEmpty = (await page.stats()).generation;
            await page.evaluate(`document.getElementById("searchInput").value = "";
                document.getElementById("searchBtn").click(); true`);
            await page.waitFor(`window.__preview.stats().generation > ${beforeEmpty}`);
            await page.settle();
            const empty = await page.stats();

            return [
                check("AI mode starts off", initial === "false", initial),
                check("the AI toggle never sits under the Search button", overlap === false, overlap),
                check("AI off sends a direct search",
                    off.kind === "search" && off.query === "dreams",
                    off.kind + " / " + off.query),
                check("the toggle reports its pressed state", pressed === "true", pressed),
                check("AI on sends kind=recommend",
                    on.kind === "recommend" && on.query === "dreams",
                    on.kind + " / " + on.query),
                check('AI results are titled "AI Recommendations"',
                    d.title === "AI Recommendations" && d.cards === 6,
                    d.title + " / " + d.cards + " cards"),
                check("the toggle survives a form switch", afterSwitch === "true", afterSwitch),
                check("an empty AI search falls back to trending",
                    empty.kind === "trending" && empty.query === "",
                    empty.kind + " / " + empty.query)
            ];
        }
    },
    {
        name: "settings: loads the stored config, validates, saves, keeps the key",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const before = await page.stats();
            const gridBefore = (await page.dom()).cards;

            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            // The form paints from the backend reply, not from the markup.
            await page.waitFor("window.__preview.stats().settingsLoads > 0");

            const view = async () => JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("settingsView").classList.contains("hidden"),
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                navActive: document.getElementById("settingsNav").classList.contains("active"),
                formActive: document.querySelectorAll("#sidebarNav .nav-item.active").length,
                heading: document.getElementById("settingsTitle").textContent,
                baseUrl: document.getElementById("settingsBaseUrl").value,
                model: document.getElementById("settingsModel").value,
                timeout: document.getElementById("settingsTimeout").value,
                titles: document.getElementById("settingsTitles").value,
                temperature: document.getElementById("settingsTemperature").value,
                keyType: document.getElementById("settingsApiKey").type,
                keyValue: document.getElementById("settingsApiKey").value,
                keyPlaceholder: document.getElementById("settingsApiKey").placeholder,
                revealDisabled: document.getElementById("settingsReveal").disabled,
                preset: [...document.querySelectorAll(".provider-chip[data-provider]")]
                    .filter(b => b.getAttribute("aria-pressed") === "true")
                    .map(b => b.dataset.provider).join(","),
                status: document.getElementById("settingsStatus").textContent,
                statusError: document.getElementById("settingsStatus").classList.contains("is-error"),
                search: !!document.getElementById("searchInput"),
                ai: !!document.getElementById("aiToggle"),
                surprise: !!document.getElementById("surpriseBtn"),
                backdrop: !!document.getElementById("backdropBtn")
            })`));

            const open = await view();

            // Custom is a state, not a value: typing a URL and pressing it keeps
            // what was typed. The Groq preset then fills the base URL back in.
            await page.evaluate(`
                const url = document.getElementById("settingsBaseUrl");
                url.value = "https://example.test/v1";
                url.dispatchEvent(new Event("input"));
                document.querySelector('.provider-chip[data-provider="custom"]').click();
                true`);
            const custom = await view();
            await page.evaluate(`document.querySelector('.provider-chip[data-provider="groq"]').click(); true`);
            const preset = await view();

            // Saving without a key (none stored, none typed) is refused by the
            // backend, and nothing is written.
            await page.evaluate(`document.getElementById("settingsSave").click(); true`);
            await page.waitFor(`document.getElementById("settingsStatus").classList.contains("is-error")`);
            const refused = await view();
            const afterRefusal = await page.stats();

            // Typing a key enables Reveal; the key is only ever sent on Save.
            await page.evaluate(`
                const key = document.getElementById("settingsApiKey");
                key.value = "sk-test-key";
                key.dispatchEvent(new Event("input"));
                true`);
            const typed = await view();

            // Save succeeds, the key leaves the field, and the page says the
            // stored key is now on the engine's side of the bridge.
            await page.evaluate(`document.getElementById("settingsSave").click(); true`);
            await page.waitFor("window.__preview.stats().settingsSaves === 1");
            const saved = await view();
            const afterSave = await page.stats();

            // Leaving and reopening loads the stored state, still without the key.
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            const closed = await view();
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor("window.__preview.stats().settingsLoads > 1");
            const reopened = await view();

            // A blank key on a second save keeps the secret the page cannot read.
            await page.evaluate(`
                document.getElementById("settingsModel").value = "model-b";
                document.getElementById("settingsTemperature").value = "1.4";
                document.getElementById("settingsSave").click();
                true`);
            await page.waitFor("window.__preview.stats().settingsSaves === 2");
            const kept = await page.stats();

            // Reveal is a field toggle only: it never fills or reads the key.
            await page.evaluate(`document.getElementById("settingsReveal").click(); true`);
            const revealed = await view();
            await page.evaluate(`document.getElementById("settingsReveal").click(); true`);
            const remasked = await view();

            // The hiatus switches are their own card: armed and music-pausing
            // by default, and each press is written to the page's storage.
            const hiatusDefaults = JSON.parse(await page.evaluate(`JSON.stringify({
                enabled: document.getElementById("hiatusEnabled").checked,
                keepMusic: document.getElementById("hiatusKeepMusic").checked
            })`));
            await page.evaluate(`document.getElementById("hiatusKeepMusic").click(); true`);
            const hiatusStored = JSON.parse(await page.evaluate(`JSON.stringify({
                keepMusic: document.getElementById("hiatusKeepMusic").checked,
                stored: JSON.parse(localStorage.getItem("vangogh.hiatus") || "{}")
            })`));
            await page.evaluate(`document.getElementById("hiatusKeepMusic").click(); true`);

            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            const d = await page.dom();

            return [
                check("Settings opens from the sidebar",
                    open.open && open.browseHidden && open.navActive === true
                        && open.formActive === 0,
                    open.open + " / nav " + open.navActive + " / forms " + open.formActive),
                check("Settings keeps only the quick actions, nothing about search",
                    !open.search && !open.ai && !open.surprise && open.backdrop,
                    open.search + " / AI " + open.ai + " / Surprise " + open.surprise
                        + " / backdrop " + open.backdrop),
                check("the form paints the loaded config, not markup defaults",
                    open.heading === "Settings"
                        && open.baseUrl === "https://api.groq.com/openai/v1"
                        && open.model === "llama-3.3-70b-versatile"
                        && open.timeout === "30" && open.titles === "10"
                        && open.temperature === "0.7",
                    open.baseUrl + " / " + open.model + " / " + open.timeout + " / "
                        + open.titles + " / " + open.temperature),
                check("no stored key: empty field, nothing to reveal",
                    open.keyValue === "" && open.keyType === "password"
                        && open.revealDisabled === true
                        && open.keyPlaceholder === "gsk_…",
                    open.keyType + " / " + (open.keyValue === "" ? "empty" : "filled")
                        + " / reveal " + open.revealDisabled),
                check("Custom keeps the URL that was typed",
                    custom.baseUrl === "https://example.test/v1" && custom.preset === "custom",
                    custom.baseUrl + " / " + custom.preset),
                check("a provider preset fills the base URL",
                    preset.baseUrl === "https://api.groq.com/openai/v1" && preset.preset === "groq",
                    preset.baseUrl + " / " + preset.preset),
                check("saving with no key anywhere is an error, not a write",
                    refused.statusError && /apiKey/.test(refused.status)
                        && afterRefusal.settingsSaves === 0,
                    refused.status + " / saves " + afterRefusal.settingsSaves),
                check("typing a key enables Reveal",
                    typed.revealDisabled === false && typed.keyValue === "sk-test-key",
                    "reveal " + typed.revealDisabled),
                check("Save writes the file and reports the stored values",
                    !saved.statusError && /Saved/.test(saved.status)
                        && afterSave.settingsSaves === 1 && afterSave.settingsHasKey === true,
                    saved.status + " / saves " + afterSave.settingsSaves),
                check("the key leaves the field and the stored-key hint appears",
                    saved.keyValue === ""
                        && /Key saved/.test(saved.keyPlaceholder)
                        && saved.revealDisabled === false,
                    saved.keyValue + " / " + saved.keyPlaceholder),
                check("reopening loads the saved config, still without the key",
                    reopened.baseUrl === "https://api.groq.com/openai/v1"
                        && reopened.temperature === "0.7"
                        && reopened.keyValue === "" && reopened.keyType === "password"
                        && /Key saved/.test(reopened.keyPlaceholder),
                    reopened.baseUrl + " / " + (reopened.keyValue === "" ? "empty" : "filled")),
                check("a blank key on a later save keeps the stored one",
                    kept.settingsSaves === 2 && kept.settingsHasKey === true,
                    "saves " + kept.settingsSaves + " / key " + kept.settingsHasKey),
                check("a changed temperature is saved with the rest",
                    kept.settingsTemperature === 1.4,
                    "temperature " + kept.settingsTemperature),
                check("Reveal toggles the field, never the key",
                    revealed.keyType === "text" && remasked.keyType === "password"
                        && revealed.keyValue === "" && remasked.keyValue === "",
                    revealed.keyType + " → " + remasked.keyType),
                check("the hiatus switches default to hiding the app and pausing music",
                    hiatusDefaults.enabled === true && hiatusDefaults.keepMusic === false,
                    hiatusDefaults.enabled + " / " + hiatusDefaults.keepMusic),
                check("the music-during-hiatus switch persists with the page",
                    hiatusStored.keepMusic === true && hiatusStored.stored.keepMusic === true,
                    hiatusStored.keepMusic + " / stored " + hiatusStored.stored.keepMusic),
                check("opening and saving fire no browse request",
                    afterSave.generation === before.generation,
                    before.generation + " → " + afterSave.generation),
                check("Escape returns to the intact grid",
                    !closed.open && closed.navActive === false && closed.formActive === 1
                        && d.cards === gridBefore && d.title === "Trending Movies",
                    closed.open + " / nav " + closed.navActive + " / " + d.cards + " cards, " + d.title)
            ];
        }
    },
    {
        name: "settings: General, Movie, Song, Book and Game tabs keep their groups apart",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor(
                '!document.getElementById("settingsView").classList.contains("hidden")');

            const tabs = () => page.evaluate(`JSON.stringify({
                labels: [...document.querySelectorAll("#settingsView .settings-tab")]
                    .map(b => b.textContent.trim()),
                selected: [...document.querySelectorAll("#settingsView .settings-tab")]
                    .filter(b => b.getAttribute("aria-selected") === "true")
                    .map(b => b.dataset.settingsTab).join(","),
                general: !document.getElementById("settingsPanel-general").hidden,
                movie: !document.getElementById("settingsPanel-movie").hidden,
                song: !document.getElementById("settingsPanel-song").hidden,
                book: !document.getElementById("settingsPanel-book").hidden,
                game: !document.getElementById("settingsPanel-game").hidden
            })`);

            const initial = JSON.parse(await tabs());
            await page.evaluate(`document.getElementById("settingsTab-movie").click(); true`);
            const movieOpen = JSON.parse(await tabs());

            const movie = () => page.evaluate(`JSON.stringify({
                seek: (document.querySelector('#movieSeekStepChips [aria-pressed="true"]') || {})
                    .dataset?.seekStep || "",
                autoNext: document.getElementById("movieAutoNext").checked,
                volume: document.getElementById("movieDefaultVolume").value,
                label: document.getElementById("movieDefaultVolumeValue").textContent.trim()
            })`);
            const movieDefaults = JSON.parse(await movie());
            await page.evaluate(`
                document.querySelector('#movieSeekStepChips [data-seek-step="30"]').click();
                document.getElementById("movieAutoNext").click();
                (() => {
                    const el = document.getElementById("movieDefaultVolume");
                    const setter = Object.getOwnPropertyDescriptor(
                        window.HTMLInputElement.prototype, "value").set;
                    setter.call(el, "50");
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                })();
                true`);
            const movieChanged = JSON.parse(await movie());
            const savedMovie = JSON.parse(await page.evaluate(
                `JSON.stringify(JSON.parse(localStorage.getItem("vangogh.video-player") || "{}"))`));

            await page.evaluate(`document.getElementById("settingsTab-song").click(); true`);
            const songOpen = JSON.parse(await tabs());
            const song = () => page.evaluate(`JSON.stringify({
                cards: ["musicPlaybackCard", "playbackCard", "equalizerCard",
                        "visualizerCard", "musicLibraryCard"]
                    .filter(id => !!document.getElementById(id)),
                eqPreset: (document.querySelector('#eqPresetChips [aria-pressed="true"]') || {})
                    .dataset?.eqPreset || "",
                vizMode: (document.querySelector('#visualizerModeChips [aria-pressed="true"]') || {})
                    .dataset?.vizMode || "",
                hud: document.getElementById("visualizerHud").checked,
                importButton: !!document.getElementById("settingsMusicImportFolder"),
                addButton: !!document.getElementById("settingsMusicAddFiles"),
                clearButton: !!document.getElementById("settingsMusicClear")
            })`);
            const songBefore = JSON.parse(await song());
            await page.evaluate(`
                document.querySelector('#eqPresetChips [data-eq-preset="Bass"]').click();
                document.querySelector('#visualizerModeChips [data-viz-mode="waveform"]').click();
                document.getElementById("visualizerHud").click();
                true`);
            const songAfter = JSON.parse(await song());
            const storedSong = JSON.parse(await page.evaluate(`JSON.stringify({
                eq: JSON.parse(localStorage.getItem("vangogh.equalizer") || "{}"),
                viz: JSON.parse(localStorage.getItem("vangogh.visualizer") || "{}")
            })`));

            await page.evaluate(`document.getElementById("settingsTab-book").click(); true`);
            const bookOpen = JSON.parse(await tabs());
            const bookBefore = JSON.parse(await page.evaluate(`JSON.stringify({
                cards: ["readingCard"].filter(id => !!document.getElementById(id))
            })`));

            await page.evaluate(`document.getElementById("settingsTab-game").click(); true`);
            const gameOpen = JSON.parse(await tabs());
            const game = () => page.evaluate(`JSON.stringify({
                cards: ["hiatusCard"].filter(id => !!document.getElementById(id)),
                enabled: document.getElementById("hiatusEnabled").checked,
                keepMusic: document.getElementById("hiatusKeepMusic").checked
            })`);
            const gameBefore = JSON.parse(await game());
            await page.evaluate(`document.getElementById("hiatusKeepMusic").click(); true`);
            const gameAfter = JSON.parse(await game());
            const storedGame = JSON.parse(await page.evaluate(
                `JSON.stringify(JSON.parse(localStorage.getItem("vangogh.hiatus") || "{}"))`));
            // Restore the default so a later test does not inherit the toggle.
            await page.evaluate(`document.getElementById("hiatusKeepMusic").click(); true`);

            await page.evaluate(`document.getElementById("settingsTab-game").dispatchEvent(
                new KeyboardEvent("keydown", { key: "Home", bubbles: true })); true`);
            const keyboard = JSON.parse(await tabs());

            return [
                check("Settings has General, Movie, Song, Book and Game tabs with General open first",
                    initial.labels.join(",") === "General,Movie,Song,Book,Game"
                        && initial.selected === "general"
                        && initial.general && !initial.movie && !initial.song
                        && !initial.book && !initial.game,
                    initial.labels.join(",") + " / " + initial.selected
                        + " / panels " + [initial.general, initial.movie, initial.song,
                            initial.book, initial.game].join(",")),
                check("Movie shows only the movie playback card",
                    movieOpen.selected === "movie"
                        && !movieOpen.general && movieOpen.movie && !movieOpen.song
                        && !movieOpen.book && !movieOpen.game,
                    movieOpen.selected + " / panels "
                        + [movieOpen.general, movieOpen.movie, movieOpen.song,
                            movieOpen.book, movieOpen.game].join(",")),
                check("Movie player defaults start at 10s, auto-next and 80%",
                    movieDefaults.seek === "10" && movieDefaults.autoNext === true
                        && movieDefaults.volume === "80" && movieDefaults.label === "80%",
                    movieDefaults.seek + "s / next " + movieDefaults.autoNext
                        + " / " + movieDefaults.label),
                check("Movie tab controls persist to the shared player preferences",
                    movieChanged.seek === "30" && movieChanged.autoNext === false
                        && movieChanged.volume === "50" && movieChanged.label === "50%"
                        && savedMovie.seekStep === 30 && savedMovie.autoNext === false
                        && savedMovie.volume === 0.5,
                    JSON.stringify(movieChanged) + " / " + JSON.stringify(savedMovie)),
                check("Song shows the player, equalizer, visualizer and library cards",
                    songOpen.selected === "song"
                        && !songOpen.general && !songOpen.movie && songOpen.song
                        && !songOpen.book && !songOpen.game
                        && songBefore.cards.join(",")
                            === "musicPlaybackCard,playbackCard,equalizerCard,visualizerCard,musicLibraryCard"
                        && songBefore.importButton && songBefore.addButton && songBefore.clearButton,
                    songOpen.selected + " / " + songBefore.cards.join(",")),
                check("Song controls start from flat, spectrum and HUD on",
                    songBefore.eqPreset === "Flat" && songBefore.vizMode === "spectrum"
                        && songBefore.hud === true,
                    songBefore.eqPreset + " / " + songBefore.vizMode + " / " + songBefore.hud),
                check("Song choices apply and persist for a relaunch",
                    songAfter.eqPreset === "Bass" && songAfter.vizMode === "waveform"
                        && songAfter.hud === false
                        && storedSong.eq.preset === "Bass" && storedSong.viz.mode === "waveform"
                        && storedSong.viz.hud === false,
                    JSON.stringify(songAfter) + " / " + JSON.stringify(storedSong)),
                check("Book shows only the PDF reading card",
                    bookOpen.selected === "book" && bookOpen.book
                        && !bookOpen.general && !bookOpen.movie && !bookOpen.song && !bookOpen.game
                        && bookBefore.cards.join(",") === "readingCard",
                    bookOpen.selected + " / " + bookBefore.cards.join(",")),
                check("Game shows only the hiatus card and persists its switches",
                    gameOpen.selected === "game" && gameOpen.game
                        && !gameOpen.general && !gameOpen.movie && !gameOpen.song && !gameOpen.book
                        && gameBefore.cards.join(",") === "hiatusCard"
                        && gameBefore.enabled === true && gameBefore.keepMusic === false
                        && gameAfter.enabled === true && gameAfter.keepMusic === true
                        && storedGame.enabled === true && storedGame.keepMusic === true,
                    gameOpen.selected + " / " + JSON.stringify(gameAfter) + " / "
                        + JSON.stringify(storedGame)),
                check("the tablist switches back to General from the keyboard",
                    keyboard.selected === "general" && keyboard.general
                        && !keyboard.movie && !keyboard.song && !keyboard.book && !keyboard.game,
                    keyboard.selected)
            ];
        }
    },
    {
        name: "settings: backdrop, reading and music defaults stay in sync",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor(
                '!document.getElementById("settingsView").classList.contains("hidden")');
            await page.waitFor("window.__preview.stats().themeLoads > 0");

            const general = () => page.evaluate(`JSON.stringify({
                cards: ["backgroundCard", "readingCard"].filter(id => {
                    const el = document.getElementById(id);
                    return !!el && !el.closest(".settings-panel[hidden]");
                }),
                brightness: document.getElementById("settingsBackdropBrightness").value,
                brightnessLabel: document.getElementById("settingsBackdropBrightnessValue")
                    .textContent.trim(),
                blur: document.getElementById("settingsBackdropBlur").value,
                blurLabel: document.getElementById("settingsBackdropBlurValue").textContent.trim()
            })`);
            const generalBefore = JSON.parse(await general());

            await page.evaluate(`
                (() => {
                    const set = (id, value) => {
                        const el = document.getElementById(id);
                        const setter = Object.getOwnPropertyDescriptor(
                            window.HTMLInputElement.prototype, "value").set;
                        setter.call(el, value);
                        el.dispatchEvent(new Event("input", { bubbles: true }));
                    };
                    set("settingsBackdropBrightness", "120");
                    set("settingsBackdropBlur", "4");
                })();
                true`);
            await page.waitFor("window.__preview.stats().backdropSaves === 1");
            const generalAfter = JSON.parse(await general());
            const savedGeneral = JSON.parse(await page.evaluate(`JSON.stringify({
                brightness: document.documentElement.style.getPropertyValue("--backdrop-brightness"),
                blur: document.documentElement.style.getPropertyValue("--backdrop-blur"),
                headerBrightness: document.getElementById("backdropBrightness").value,
                backdrop: window.__preview.stats().backdrops.starry
            })`));

            await page.evaluate(`document.getElementById("settingsTab-book").click(); true`);
            const book = () => page.evaluate(`JSON.stringify({
                cards: ["readingCard"].filter(id => !!document.getElementById(id)),
                layout: (document.querySelector('#readerLayoutChips [aria-pressed="true"]') || {})
                    .dataset?.readerLayout || "",
                paper: (document.querySelector('#readerPaperChips [aria-pressed="true"]') || {})
                    .dataset?.readerPaper || "",
                fullWidth: document.getElementById("readerFullWidth").checked
            })`);
            const bookBefore = JSON.parse(await book());
            await page.evaluate(`
                document.querySelector('#readerLayoutChips [data-reader-layout="page"]').click();
                document.querySelector('#readerPaperChips [data-reader-paper="dark"]').click();
                document.getElementById("readerFullWidth").click();
                true`);
            const bookAfter = JSON.parse(await book());
            const savedBook = JSON.parse(await page.evaluate(
                `JSON.stringify(JSON.parse(localStorage.getItem("vangogh.pdf-reader") || "{}"))`));

            await page.evaluate(`document.getElementById("settingsTab-song").click(); true`);
            const song = () => page.evaluate(`JSON.stringify({
                card: !!document.getElementById("musicPlaybackCard"),
                volume: document.getElementById("musicDefaultVolume").value,
                volumeLabel: document.getElementById("musicDefaultVolumeValue").textContent.trim(),
                rate: (document.querySelector('#musicRateChips [aria-pressed="true"]') || {})
                    .dataset?.musicRate || ""
            })`);
            const songBefore = JSON.parse(await song());
            await page.evaluate(`
                (() => {
                    const el = document.getElementById("musicDefaultVolume");
                    const setter = Object.getOwnPropertyDescriptor(
                        window.HTMLInputElement.prototype, "value").set;
                    setter.call(el, "45");
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    document.querySelector('#musicRateChips [data-music-rate="1.5"]').click();
                })();
                true`);
            const songAfter = JSON.parse(await song());
            const savedSong = JSON.parse(await page.evaluate(`JSON.stringify({
                stored: JSON.parse(localStorage.getItem("vangogh.music-player") || "{}"),
                dockVolume: document.getElementById("volume")
                    ? document.getElementById("volume").value : null,
                dockRate: document.getElementById("rate")
                    ? document.getElementById("rate").value : null
            })`));

            return [
                check("General carries the Background card but not Reading",
                    generalBefore.cards.join(",") === "backgroundCard"
                        && generalBefore.brightness === "100"
                        && generalBefore.brightnessLabel === "100%"
                        && generalBefore.blur === "0" && generalBefore.blurLabel === "0px",
                    JSON.stringify(generalBefore)),
                check("Settings sliders tune the live backdrop and save its pair",
                    generalAfter.brightness === "120"
                        && generalAfter.brightnessLabel === "120%"
                        && generalAfter.blur === "4" && generalAfter.blurLabel === "4px"
                        && savedGeneral.brightness === "1.2"
                        && savedGeneral.blur === "4px"
                        && savedGeneral.headerBrightness === "120"
                        && savedGeneral.backdrop && savedGeneral.backdrop.brightness === 1.2
                        && savedGeneral.backdrop.blur === 4,
                    JSON.stringify(generalAfter) + " / " + JSON.stringify(savedGeneral)),
                check("Book carries Reading and its choices persist for the next book",
                    bookBefore.cards.join(",") === "readingCard"
                        && bookBefore.layout === "strip" && bookBefore.paper === "theme"
                        && bookBefore.fullWidth === false
                        && bookAfter.layout === "page" && bookAfter.paper === "dark"
                        && bookAfter.fullWidth === true
                        && savedBook.fullWidth === true
                        && savedBook.paper === "dark"
                        && savedBook.layout === "page",
                    JSON.stringify(bookBefore) + " / " + JSON.stringify(bookAfter)
                        + " / " + JSON.stringify(savedBook)),
                check("Song shows music defaults starting at 80% and 1x",
                    songBefore.card && songBefore.volume === "80"
                        && songBefore.volumeLabel === "80%" && songBefore.rate === "1",
                    JSON.stringify(songBefore)),
                check("Music volume and speed apply and persist",
                    songAfter.volume === "45" && songAfter.volumeLabel === "45%"
                        && songAfter.rate === "1.5"
                        && savedSong.stored.volume === 0.45
                        && savedSong.stored.rate === 1.5
                        && (savedSong.dockVolume === null || savedSong.dockVolume === "45")
                        && (savedSong.dockRate === null || savedSong.dockRate === "1.5"),
                    JSON.stringify(songAfter) + " / " + JSON.stringify(savedSong))
            ];
        }
    },
    {
        name: "profile: identity, dialogs, password flows, collections",
        path: "/movie-page/index.html",
        run: async (page) => {
            const probe = async () => JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const visible = !document.getElementById("profileView").classList.contains("hidden");
                const grid = document.getElementById("profileCollections");
                const stats = document.querySelector(".profile-stats");
                return {
                    visible,
                    headerActive: document.getElementById("profileBtn").classList.contains("active"),
                    formsActive: document.querySelectorAll("#sidebarNav .nav-item.active").length,
                    name: document.getElementById("profileName").textContent,
                    member: document.querySelector(".profile-member").textContent,
                    stats: [...document.querySelectorAll(".profile-stat-value")]
                        .map(e => e.textContent).join(" / "),
                    cover: (() => {
                        const el = document.querySelector(".profile-cover");
                        if (!el) {
                            return {
                                kind: "none", w: 0, h: 0, flush: false, wide: false,
                                above: false, inside: false, veiled: false, video: null
                            };
                        }
                        const rect = el.getBoundingClientRect();
                        const view = document.getElementById("profileView").getBoundingClientRect();
                        const inner = document.querySelector(".profile-inner").getBoundingClientRect();
                        const name = document.getElementById("profileName").getBoundingClientRect();
                        const avatar = document.getElementById("profileAvatar").getBoundingClientRect();
                        const blur = document.querySelector(".profile-cover-blur");
                        const img = document.getElementById("profileCoverImg");
                        const video = document.getElementById("profileCoverVideo");
                        const kind = video ? "video" : img ? "photo" : "band";
                        const blurFilter = blur ? getComputedStyle(blur).backdropFilter : "";
                        return {
                            kind,
                            w: Math.round(rect.width),
                            h: Math.round(rect.height),
                            // Full-bleed: spans the profile view box edge to edge,
                            // wider than the inner column, with the identity in
                            // its lower half.
                            flush: Math.abs(rect.left - view.left) < 3
                                && Math.abs(rect.right - view.right) < 3,
                            wide: rect.width > inner.width,
                            above: rect.top <= name.top,
                            inside: avatar.top >= rect.top && avatar.bottom <= rect.bottom
                                && name.top >= rect.top && name.bottom <= rect.bottom,
                            veiled: kind === "band"
                                ? el.classList.contains("profile-cover-band")
                                    && getComputedStyle(el).borderBottomWidth === "2px"
                                : !!blur && blurFilter !== "none" && blurFilter !== ""
                                    && blurFilter.indexOf("blur") > -1,
                            video: video ? {
                                muted: video.muted,
                                loop: video.loop,
                                autoplay: video.autoplay,
                                playsInline: video.playsInline,
                                controls: video.controls
                            } : null
                        };
                    })(),
                    statLabels: [...document.querySelectorAll(".profile-stat-label")]
                        .map(e => e.textContent).join(" / "),
                    collectionTitles: [...document.querySelectorAll(".profile-collection-title")]
                        .map(e => e.textContent).join(" / "),
                    collectionCounts: [...document.querySelectorAll(".profile-collection-count")]
                        .map(e => e.textContent).join(" / "),
                    collectionAccents: [...document.querySelectorAll("#profileCollections .profile-collection")]
                        .map(e => e.dataset.accent).join(" / "),
                    collectionLatest: [...document.querySelectorAll("#profileCollections .profile-collection-art img")]
                        .map(e => e.alt).join(" / "),
                    collectionArt: [...document.querySelectorAll("#profileCollections .profile-collection-art")]
                        .map(e => {
                            const img = e.querySelector("img");
                            return img && !img.classList.contains("hidden") ? "image" : "placeholder";
                        }).join(" / "),
                    collectionButtons: document.querySelectorAll("#profileCollections .profile-collection")
                        .length,
                    statButtons: document.querySelectorAll(".profile-stat-btn").length,
                    viewAll: document.getElementById("profileViewAllCollections") !== null,
                    collectionColumns: grid
                        ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length : 0,
                    statColumns: stats
                        ? getComputedStyle(stats).gridTemplateColumns.trim().split(/\\s+/).length : 0,
                    overflow: Math.max(0,
                        document.documentElement.scrollWidth - document.documentElement.clientWidth),
                    scrollY: window.scrollY,
                    modalOpen: document.body.classList.contains("modal-open"),
                    editDialog: document.getElementById("editProfileDialog") !== null,
                    passwordDialog: document.getElementById("passwordDialog") !== null,
                    editExpanded: document.getElementById("editProfile").getAttribute("aria-expanded"),
                    browseVisible: !document.getElementById("browseView").classList.contains("hidden"),
                    headerProfileMode: document.querySelector(".app-header")
                        .classList.contains("profile-mode"),
                    searchDisplay: getComputedStyle(document.querySelector(".search-bar")).display,
                    profileDisplay: getComputedStyle(document.querySelector(".profile-bar")).display,
                    backInHeader: document.querySelector(".app-header #profileBack") !== null,
                    editInHeader: document.querySelector(".app-header #editProfile") !== null,
                    editInBody: document.getElementById("profileView")
                        .contains(document.getElementById("editProfile"))
                };
            })())`));

            const setValue = (id, value) => `(() => {
                const el = document.getElementById(${JSON.stringify(id)});
                el.value = ${JSON.stringify(value)};
                el.dispatchEvent(new Event("input", { bubbles: true }));
                return true;
            })()`;

            const openProfile = async () => {
                // The header's pill opens the account menu first; Profile is
                // its first row, alongside Settings.
                await page.evaluate(`document.getElementById("profileBtn").click(); true`);
                await page.waitFor(`document.getElementById("account-popover") !== null`);
                await page.evaluate(`document.getElementById("profileMenuBtn").click(); true`);
                await page.waitFor(`!document.getElementById("profileView").classList.contains("hidden")`);
                await new Promise((resolve) => setTimeout(resolve, 60));
            };

            const openEditor = async () => {
                await page.evaluate(`document.getElementById("editProfile").click(); true`);
                await page.waitFor(`document.getElementById("editProfileDialog") !== null`);
                await new Promise((resolve) => setTimeout(resolve, 60));
            };

            const openPassword = async () => {
                await page.evaluate(`document.getElementById("changePasswordBtn").click(); true`);
                await page.waitFor(`document.getElementById("passwordDialog") !== null`);
                await new Promise((resolve) => setTimeout(resolve, 60));
            };

            const closePassword = async () => {
                await page.evaluate(
                    `document.querySelector('#passwordDialog [data-close="password"]').click(); true`);
                await page.waitFor(`document.getElementById("passwordDialog") === null`);
            };

            const closeEditor = async () => {
                await page.evaluate(
                    `document.querySelector('#editProfileDialog [data-close="edit"]').click(); true`);
                await page.waitFor(`document.getElementById("editProfileDialog") === null`);
            };

            await page.settle();
            const gridBefore = (await page.dom()).cards;

            // Open from the header's avatar, from a scrolled grid: the page must
            // start at its own top and the form buttons must go quiet.
            await page.evaluate(`window.scrollTo(0, 220); true`);
            await openProfile();
            await page.waitFor(
                `document.querySelectorAll("#profileCollections .profile-collection-art img:not(.hidden)").length === 4`);
            const open = await probe();

            // The dialog is prefilled from the store, blurred behind, and the
            // read-only facts come from created_at.
            await openEditor();
            const edit = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const shell = getComputedStyle(document.querySelector(".app-shell"));
                return {
                    name: document.getElementById("editDisplayName").value,
                    username: document.getElementById("editUsername").value,
                    email: document.getElementById("editEmail").value,
                    createdAt: document.getElementById("accountCreatedAt").textContent,
                    status: document.getElementById("accountStatus").textContent,
                    mask: document.getElementById("securityMask").textContent,
                    focused: document.activeElement === document.getElementById("editDisplayName"),
                    bodyClass: document.body.classList.contains("modal-open"),
                    blurred: shell.filter !== "none" && shell.filter !== "",
                    readOnly: document.querySelector("#editProfileDialog .pm-readonly-badge").textContent
                };
            })())`));

            await page.evaluate(setValue("editDisplayName", "Vincent"));
            await page.evaluate(setValue("editUsername", "vincent"));
            await page.evaluate(setValue("editEmail", "vincent@example.com"));
            await page.evaluate(`document.getElementById("saveProfileBtn").click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null`);
            const saved = await probe();
            const toast = await page.evaluate(
                `document.querySelector(".pm-toast.visible") ? document.querySelector(".pm-toast.visible").textContent : ""`);

            // Banner round-trip: a photo replaces the band, a short clip
            // replaces the photo and plays muted/looping without controls, and
            // Remove brings the full-bleed theme band back.
            const pickBanner = async (name, type, bytes) => {
                await page.evaluate(`(() => {
                    const input = document.getElementById("bannerInput");
                    const dt = new DataTransfer();
                    dt.items.add(new File([new Uint8Array(${JSON.stringify(bytes)})],
                        ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} }));
                    input.files = dt.files;
                    input.dispatchEvent(new Event("change", { bubbles: true }));
                    return true;
                })()`);
            };

            await openEditor();
            const bannerAccept = await page.evaluate(
                `document.getElementById("bannerInput").accept`);
            await pickBanner("cover.png", "image/png", [137, 80, 78, 71]);
            await page.waitFor(`document.getElementById("editBannerImg") !== null`);
            await page.evaluate(`document.getElementById("saveProfileBtn").click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null`);
            const photoCover = await probe();

            await openEditor();
            await pickBanner("clip.webm", "video/webm", [26, 69, 223, 163]);
            await page.waitFor(`document.getElementById("editBannerVideo") !== null`);
            await page.evaluate(`document.getElementById("saveProfileBtn").click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null`);
            const videoCover = await probe();

            // The saved identity and cover are stored in the mock account, so
            // closing Profile and opening it again paints the same cover.
            await page.evaluate(`document.getElementById("profileBack").click(); true`);
            await page.waitFor(`document.getElementById("profileView").classList.contains("hidden")`);
            await openProfile();
            await page.waitFor(`document.querySelector("#profileCoverVideo") !== null`);
            const reopenedVideo = await probe();

            await openEditor();
            await page.evaluate(`document.getElementById("removeBannerBtn").click(); true`);
            await page.evaluate(`document.getElementById("saveProfileBtn").click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null`);
            const bandAgain = await probe();

            // Escape unwinds password -> editor -> page; never both at once.
            await openEditor();
            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null
                && !document.getElementById("profileView").classList.contains("hidden")`);
            const afterFirstEscape = await probe();

            await openEditor();
            await openPassword();
            const stacked = JSON.parse(await page.evaluate(`JSON.stringify({
                passwordOpen: document.getElementById("passwordDialog") !== null,
                editorBehind: document.getElementById("editProfileDialog").classList.contains("pm-dialog-behind"),
                bodyClass: document.body.classList.contains("modal-open"),
                currentFocused: document.activeElement === document.getElementById("currentPassword"),
                maskText: document.getElementById("securityMask").textContent
            })`));

            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
            await page.waitFor(`document.getElementById("passwordDialog") === null
                && document.getElementById("editProfileDialog") !== null`);
            const afterPasswordEscape = await probe();

            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") === null`);
            const afterEditorEscape = await probe();

            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
            await page.waitFor(`document.getElementById("profileView").classList.contains("hidden")`);
            const closed = await probe();
            const gridAfter = await page.dom();

            // Flow A: a wrong current password is rejected, then the demo
            // fixture and a strong new password succeed.
            await openProfile();
            await openEditor();
            await openPassword();
            await page.evaluate(setValue("currentPassword", "wrong-password"));
            await page.evaluate(setValue("newPassword", "NewPassword!23"));
            await page.evaluate(setValue("confirmPassword", "NewPassword!23"));
            await page.evaluate(`document.getElementById("savePasswordBtn").click(); true`);
            await page.waitFor(`document.getElementById("currentPasswordError").textContent.length > 0`);
            const wrongCurrent = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("currentPasswordError").textContent,
                alert: document.getElementById("passwordAlert")
                    ? document.getElementById("passwordAlert").textContent : "",
                step: document.querySelector("#passwordDialog [data-pw-step]")
                    .getAttribute("data-pw-step")
            })`));

            await page.evaluate(`document.getElementById("fillFixtureBtn").click(); true`);
            await page.evaluate(`document.getElementById("savePasswordBtn").click(); true`);
            await page.waitFor(
                `document.querySelector('#passwordDialog [data-pw-step="done"]') !== null`);
            const changed = JSON.parse(await page.evaluate(`JSON.stringify({
                title: document.querySelector("#passwordDialog [data-pw-step='done'] h3").textContent,
                note: document.getElementById("passwordDoneNote").textContent,
                mask: document.getElementById("securityMask").textContent
            })`));
            await closePassword();

            // Flow B: the OTP arrives in the labelled demo inbox, a wrong code
            // costs an attempt, and the verified session resets the password.
            await openPassword();
            await page.evaluate(setValue("newPassword", "NewPassword!23"));
            // React paints the meter from component state, so read it after the
            // input event has flushed rather than in the same tick.
            await page.waitFor(
                `document.getElementById("strengthLabel").textContent === "Strong"`);
            const strength = JSON.parse(await page.evaluate(`JSON.stringify({
                label: document.getElementById("strengthLabel").textContent,
                met: document.querySelectorAll("#passwordRules li.met").length,
                segments: document.querySelectorAll(".pm-strength-track .is-strong").length
            })`));

            await page.evaluate(`document.getElementById("forgotPasswordBtn").click(); true`);
            await page.waitFor(`document.querySelector('#passwordDialog [data-pw-step="otp"]') !== null`);
            const otpStep = JSON.parse(await page.evaluate(`JSON.stringify({
                email: document.getElementById("otpEmailMasked").textContent,
                inbox: document.getElementById("mockInboxValue").textContent,
                expiry: document.getElementById("otpExpiry").textContent,
                resend: document.getElementById("resendOtpBtn").textContent,
                resendDisabled: document.getElementById("resendOtpBtn").disabled
            })`));
            const code = otpStep.inbox;
            const wrongCode = code === "000000" ? "111111" : "000000";
            await page.evaluate(setValue("otpInput", wrongCode));
            await page.evaluate(`document.getElementById("verifyOtpBtn").click(); true`);
            await page.waitFor(`document.getElementById("otpError").textContent.length > 0`);
            const otpWrong = await page.evaluate(`document.getElementById("otpError").textContent`);

            await page.evaluate(setValue("otpInput", code));
            await page.evaluate(`document.getElementById("verifyOtpBtn").click(); true`);
            await page.waitFor(`document.querySelector('#passwordDialog [data-pw-step="reset"]') !== null`);
            const verified = await page.evaluate(
                `document.querySelector('#passwordDialog .pm-step-badge').textContent`);

            await page.evaluate(setValue("resetNewPassword", "ResetPassword!23"));
            await page.evaluate(setValue("resetConfirmPassword", "ResetPassword!23"));
            await page.evaluate(`document.getElementById("resetPasswordBtn").click(); true`);
            await page.waitFor(
                `document.querySelector('#passwordDialog [data-pw-step="done"]') !== null`);
            const resetDone = await page.evaluate(
                `document.getElementById("passwordDoneNote").textContent`);
            await closePassword();
            await closeEditor();

            // Back closes to the covered view too; reopening keeps the identity.
            await page.evaluate(`document.getElementById("profileBack").click(); true`);
            await page.waitFor(`document.getElementById("profileView").classList.contains("hidden")`);
            const backed = await probe();
            await openProfile();
            const reopened = await probe();

            // A collection opened from Profile comes back there on Back or
            // Escape, at Profile's own scroll, with Back named for where it goes.
            await page.resize(1200, 520);
            await new Promise((resolve) => setTimeout(resolve, 120));
            await page.evaluate(`window.scrollTo(0, 9999); true`);
            await page.waitFor(`window.scrollY > 20`);
            const profileScroll = await page.evaluate(`window.scrollY`);
            await page.evaluate(
                `document.querySelector('#profileCollections .profile-collection[data-collection="2"]').click(); true`);
            await page.waitFor(
                `!document.getElementById("collectionView").classList.contains("hidden")
                    && document.getElementById("profileView").classList.contains("hidden")`);
            await page.waitFor(`Math.abs(window.scrollY) < 4`);
            const collectionOpen = JSON.parse(await page.evaluate(`JSON.stringify({
                title: document.getElementById("collectionTitle").textContent,
                back: document.getElementById("collectionBack").textContent.trim(),
                scrollY: window.scrollY
            })`));
            await page.evaluate(`document.getElementById("collectionBack").click(); true`);
            await page.waitFor(
                `!document.getElementById("profileView").classList.contains("hidden")
                    && Math.abs(window.scrollY - ${profileScroll}) <= 1`);
            const profileReturn = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("profileView").classList.contains("hidden"),
                scrollY: window.scrollY
            })`));
            await page.evaluate(
                `document.querySelector('#profileCollections .profile-collection[data-collection="1"]').click(); true`);
            await page.waitFor(`!document.getElementById("collectionView").classList.contains("hidden")`);
            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
            await page.waitFor(
                `!document.getElementById("profileView").classList.contains("hidden")
                    && Math.abs(window.scrollY - ${profileScroll}) <= 1`);
            const profileEscape = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("profileView").classList.contains("hidden"),
                scrollY: window.scrollY
            })`));

            // The ladder: two collection tiles per row below 1180, one below
            // 640; stats stack below 900. Nothing may overflow sideways.
            await page.resize(1000, 900);
            await new Promise((resolve) => setTimeout(resolve, 120));
            const mid = await probe();
            await page.resize(600, 900);
            await new Promise((resolve) => setTimeout(resolve, 120));
            const narrow = await probe();

            // The password dialog still fits a phone-width viewport.
            await page.resize(380, 800);
            await new Promise((resolve) => setTimeout(resolve, 120));
            await openEditor();
            await openPassword();
            const narrowModal = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const rect = document.getElementById("passwordDialog").getBoundingClientRect();
                return {
                    fits: rect.left >= 0 && rect.right <= window.innerWidth
                        && rect.width <= window.innerWidth,
                    width: Math.round(rect.width),
                    viewport: window.innerWidth
                };
            })())`));
            await closePassword();
            await closeEditor();
            await page.resetViewport();

            // The three headline numbers are destinations of their own.
            await page.evaluate(
                `document.querySelector('.profile-stat[data-stat="saved"] .profile-stat-btn').click(); true`);
            await page.waitFor(`!document.getElementById("listsView").classList.contains("hidden")`);
            const statSaved = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("listsView").classList.contains("hidden"),
                profileHidden: document.getElementById("profileView").classList.contains("hidden"),
                favoritesOnly: document.getElementById("libraryFavoritesOnly").getAttribute("aria-pressed"),
                cards: document.querySelectorAll("#libraryQueue .lib-qcard").length
            })`));
            await openProfile();
            await page.evaluate(
                `document.querySelector('.profile-stat[data-stat="favorites"] .profile-stat-btn').click(); true`);
            await page.waitFor(`!document.getElementById("listsView").classList.contains("hidden")`);
            const statFavorites = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("listsView").classList.contains("hidden"),
                favoritesOnly: document.getElementById("libraryFavoritesOnly").getAttribute("aria-pressed"),
                cards: document.querySelectorAll("#libraryQueue .lib-qcard").length
            })`));
            await openProfile();
            await page.evaluate(
                `document.querySelector('.profile-stat[data-stat="collections"] .profile-stat-btn').click(); true`);
            await page.waitFor(`!document.getElementById("favoritesView").classList.contains("hidden")`);
            const statCollections = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("favoritesView").classList.contains("hidden"),
                lanes: document.querySelectorAll("#favoritesLanes [data-lane]").length
            })`));
            const profileSaves = await page.evaluate(
                `window.__preview.stats().accountProfileSaves`);

            return [
                check("the header avatar opens the profile",
                    open.visible && open.headerActive && open.browseVisible === false,
                    open.visible + " / active " + open.headerActive),
                check("profile mode swaps the search bar for Back/Edit in the header",
                    open.headerProfileMode && open.searchDisplay === "none"
                        && open.profileDisplay === "flex" && open.backInHeader
                        && open.editInHeader && open.editInBody === false,
                    open.searchDisplay + " / " + open.profileDisplay
                        + " / header " + open.backInHeader + "," + open.editInHeader),
                check("Back restores the search bar",
                    !closed.headerProfileMode && closed.searchDisplay === "flex"
                        && closed.profileDisplay === "none",
                    closed.searchDisplay + " / " + closed.profileDisplay),
                check("no form button is active behind the overlay",
                    open.formsActive === 0, open.formsActive),
                check("entering starts at the top of the page",
                    open.scrollY === 0, open.scrollY + "px"),
                check("identity matches the sketch",
                    open.name === "John" && open.member === "Member since March 14, 2024",
                    open.name + " / " + open.member),
                check("the cover is a full-bleed veil with the identity on it",
                    open.cover.kind === "band" && open.cover.h >= 240
                        && open.cover.flush && open.cover.wide && open.cover.above
                        && open.cover.inside && open.cover.veiled,
                    JSON.stringify(open.cover)),
                check("a chosen photo fills the cover with a blurred veil",
                    photoCover.cover.kind === "photo" && photoCover.cover.veiled
                        && photoCover.cover.flush && photoCover.cover.inside,
                    JSON.stringify(photoCover.cover)),
                check("a chosen clip plays as a muted looping veil without controls",
                    videoCover.cover.kind === "video" && videoCover.cover.veiled
                        && videoCover.cover.flush && videoCover.cover.inside
                        && videoCover.cover.video.muted && videoCover.cover.video.loop
                        && videoCover.cover.video.autoplay && videoCover.cover.video.playsInline
                        && videoCover.cover.video.controls === false,
                    JSON.stringify(videoCover.cover)),
                check("the saved identity and cover survive closing and reopening Profile",
                    reopenedVideo.name === "Vincent"
                        && reopenedVideo.cover.kind === "video"
                        && reopenedVideo.cover.video.loop
                        && reopenedVideo.cover.video.controls === false,
                    reopenedVideo.name + " / " + reopenedVideo.cover.kind),
                check("Remove restores the full-bleed theme band",
                    bandAgain.cover.kind === "band" && bandAgain.cover.veiled
                        && bandAgain.cover.flush && bandAgain.cover.inside,
                    JSON.stringify(bandAgain.cover)),
                check("the banner picker accepts photos and clips",
                    /image\/\*/.test(bannerAccept) && /video\/\*/.test(bannerAccept),
                    bannerAccept),
                check("three live universe numbers, in order",
                    open.stats === "7 / 5 / 4"
                        && open.statLabels === "Saved / Favorites / Collections",
                    open.stats + " / " + open.statLabels),
                check("the newest collections show latest-member art, accents and counts",
                    open.collectionTitles === "Long Haul / Focus Loop / Late-Night Reads / Neon Noir"
                        && open.collectionCounts === "1 item / 1 item / 2 items / 1 item"
                        && open.collectionAccents === "lime / cyan / violet / pink"
                        && open.collectionLatest === "Elden Ring / Anti-Hero / Project Hail Mary / Inception"
                        && open.collectionArt === "image / image / image / image"
                        && open.collectionButtons === 4,
                    open.collectionTitles + " / " + open.collectionCounts + " / "
                        + open.collectionLatest),
                check("stats and collection tiles are clickable; View all waits for a fifth shelf",
                    open.statButtons === 3 && open.collectionButtons === 4 && open.viewAll === false,
                    open.statButtons + " stats / " + open.collectionButtons + " tiles / viewAll "
                        + open.viewAll),
                check("Edit Profile opens prefilled with the account facts",
                    edit.name === "John" && edit.username === "john"
                        && edit.email === "john@example.com"
                        && edit.createdAt === "March 14, 2024"
                        && edit.status === "Active" && edit.mask === "••••••••••"
                        && edit.readOnly === "Read-only",
                    JSON.stringify(edit)),
                check("the dialog blurs the page and focuses the first field",
                    edit.bodyClass && edit.blurred && edit.focused,
                    "body " + edit.bodyClass + " / blur " + edit.blurred
                        + " / focus " + edit.focused),
                check("Save updates the identity without leaving the page",
                    saved.name === "Vincent" && saved.member === "Member since March 14, 2024"
                        && !saved.editDialog && !saved.modalOpen && saved.editExpanded === "false"
                        && toast === "Profile updated.",
                    saved.name + " / " + toast),
                check("each profile save went through the backend command",
                    profileSaves === 4, profileSaves + " saveProfile calls"),
                check("Escape closes the editor but stays on the profile",
                    !afterFirstEscape.editDialog && afterFirstEscape.visible
                        && !afterFirstEscape.modalOpen,
                    afterFirstEscape.editDialog + " / " + afterFirstEscape.visible),
                check("Change Password stacks over the still-open editor",
                    stacked.passwordOpen && stacked.editorBehind && stacked.bodyClass
                        && stacked.currentFocused && stacked.maskText === "••••••••••",
                    JSON.stringify(stacked)),
                check("Escape closes the password dialog first",
                    !afterPasswordEscape.passwordDialog && afterPasswordEscape.editDialog
                        && afterPasswordEscape.visible,
                    afterPasswordEscape.passwordDialog + " / " + afterPasswordEscape.editDialog),
                check("a second Escape closes the editor only",
                    !afterEditorEscape.editDialog && afterEditorEscape.visible
                        && !afterEditorEscape.modalOpen,
                    afterEditorEscape.editDialog + " / " + afterEditorEscape.visible),
                check("a third Escape returns to the intact grid",
                    !closed.visible && closed.browseVisible && closed.formsActive === 1
                        && gridAfter.cards === gridBefore && gridAfter.title === "Trending Movies",
                    closed.visible + " / " + gridAfter.cards + " cards, " + gridAfter.title),
                check("a wrong current password is rejected in place",
                    wrongCurrent.step === "verify"
                        && wrongCurrent.error === "That current password is not correct."
                        && /rejected the current password/.test(wrongCurrent.alert),
                    wrongCurrent.step + " / " + wrongCurrent.error),
                check("the fixture plus a strong password succeeds",
                    changed.title === "Password updated"
                        && /password has been changed/.test(changed.note)
                        && changed.mask === "••••••••••",
                    changed.title + " / " + changed.note),
                check("the strength meter tracks the four rules",
                    strength.label === "Strong" && strength.met === 4 && strength.segments === 4,
                    strength.label + " / " + strength.met + " rules / "
                        + strength.segments + " segments"),
                check("the masked OTP flow starts a cooldown and a 5-minute expiry",
                    otpStep.email === "j•••@e••••••.com" && /^\d{6}$/.test(otpStep.inbox)
                        && /^Expires in \d{2}:\d{2}$/.test(otpStep.expiry)
                        && otpStep.resendDisabled && /Resend in \d+s/.test(otpStep.resend),
                    otpStep.email + " / " + otpStep.expiry + " / " + otpStep.resend),
                check("a wrong OTP costs an attempt",
                    /not right/.test(otpWrong), otpWrong),
                check("the verified OTP opens the reset step",
                    verified === "Email verified", verified),
                check("the reset stores a new hash and reports success",
                    /password has been reset/.test(resetDone), resetDone),
                check("Back closes the page and keeps the edited identity",
                    !backed.visible && reopened.name === "Vincent",
                    backed.visible + " / " + reopened.name),
                check("a Profile collection opens its edit page with Back labeled Profile",
                    collectionOpen.title === "Late-Night Reads" && collectionOpen.back === "Profile"
                        && collectionOpen.scrollY === 0,
                    collectionOpen.title + " / " + collectionOpen.back + " / "
                        + collectionOpen.scrollY + "px"),
                check("Back from a Profile collection restores Profile and its scroll",
                    profileReturn.visible && profileReturn.scrollY === profileScroll,
                    profileReturn.visible + " / " + profileReturn.scrollY + " vs " + profileScroll),
                check("Escape from a Profile collection restores Profile too",
                    profileEscape.visible && profileEscape.scrollY === profileScroll,
                    profileEscape.visible + " / " + profileEscape.scrollY + " vs " + profileScroll),
                check("Saved opens My Saved with every row",
                    statSaved.visible && statSaved.profileHidden
                        && statSaved.favoritesOnly === "false" && statSaved.cards === 7,
                    JSON.stringify(statSaved)),
                check("Favorites opens My Saved filtered to the five starred rows",
                    statFavorites.visible && statFavorites.favoritesOnly === "true"
                        && statFavorites.cards === 5,
                    JSON.stringify(statFavorites)),
                check("Collections opens My Collections",
                    statCollections.visible && statCollections.lanes === 4,
                    JSON.stringify(statCollections)),
                check("collections step 4 -> 2 -> 1 columns; stats stack below 900",
                    open.collectionColumns === 4 && mid.collectionColumns === 2
                        && narrow.collectionColumns === 1 && mid.statColumns === 3
                        && narrow.statColumns === 1,
                    open.collectionColumns + " / " + mid.collectionColumns + " / "
                        + narrow.collectionColumns + " cols"),
                check("the profile never overflows horizontally",
                    open.overflow === 0 && mid.overflow === 0 && narrow.overflow === 0,
                    open.overflow + " / " + mid.overflow + " / " + narrow.overflow),
                check("the password dialog fits a 380px viewport",
                    narrowModal.fits,
                    narrowModal.width + "px in " + narrowModal.viewport + "px")
            ];
        }
    },
    {
        name: "profile: a backend refusal stays in the editor",
        path: "/movie-page/index.html?scenario=profileerror",
        run: async (page) => {
            await page.settle();
            await page.evaluate(`document.getElementById("profileBtn").click(); true`);
            await page.waitFor(`document.getElementById("account-popover") !== null`);
            await page.evaluate(`document.getElementById("profileMenuBtn").click(); true`);
            await page.waitFor(`!document.getElementById("profileView").classList.contains("hidden")`);
            await page.evaluate(`document.getElementById("editProfile").click(); true`);
            await page.waitFor(`document.getElementById("editProfileDialog") !== null`);
            await page.evaluate(`document.getElementById("saveProfileBtn").click(); true`);
            await page.waitFor(`document.getElementById("editProfileError").textContent.length > 0`);
            const refused = JSON.parse(await page.evaluate(`JSON.stringify({
                error: document.getElementById("editProfileError").textContent,
                dialogOpen: document.getElementById("editProfileDialog") !== null,
                profileName: document.getElementById("profileName").textContent,
                toast: document.querySelector(".pm-toast.visible")
                    ? document.querySelector(".pm-toast.visible").textContent : "",
                saves: window.__preview.stats().accountProfileSaves
            })`));

            return [
                check("the backend refusal is shown inside the open editor",
                    refused.error === "name: use at most 48 characters"
                        && refused.dialogOpen && refused.saves === 1,
                    refused.error + " / open " + refused.dialogOpen
                        + " / saves " + refused.saves),
                check("a refused save keeps the stored profile and shows no toast",
                    refused.profileName === "John" && refused.toast === "",
                    refused.profileName + " / toast " + refused.toast)
            ];
        }
    },
    {
        name: "scenario: empty",
        path: "/movie-page/index.html?scenario=empty",
        run: async (page) => {
            await page.settle();
            const d = await page.dom();
            return [
                check("no cards", d.cards === 0, d.cards),
                check("empty state explains why", /No movies found\./.test(d.emptyText), d.emptyText)
            ];
        }
    },
    {
        name: "scenario: error",
        path: "/movie-page/index.html?scenario=error",
        run: async (page) => {
            const stats = await page.settle();
            const d = await page.dom();
            return [
                check("drain reports an error", stats.status === "error", stats.status),
                check("error text reaches the page", /Simulated fetch failure/.test(d.emptyText), d.emptyText)
            ];
        }
    },
    {
        name: "scenario: no posters",
        path: "/movie-page/index.html?scenario=noposters",
        run: async (page) => {
            await page.settle();
            const d = await page.dom();
            return [
                check("6 cards still render", d.cards === 6, d.cards),
                check("every card keeps its placeholder", d.placeholders === 6 && d.withArt === 0,
                    d.withArt + " art, " + d.placeholders + " placeholders")
            ].concat(artworkInvariants(d));
        }
    },
    {
        name: "scenario: slow shows skeletons",
        path: "/movie-page/index.html?scenario=slow",
        run: async (page) => {
            // The app launches on Home; open the grid so the skeleton count is
            // the browse grid's, not the Home rail's.
            await page.evaluate(`document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await page.waitFor(`!document.getElementById("browseView").classList.contains("hidden")`);
            await page.waitFor('document.querySelectorAll("#movieGrid .skeleton-card").length === 10', 8000);
            const during = await page.dom();

            await page.settle(30000);
            const after = await page.dom();

            return [
                check("10 skeletons while the fetch is pending", during.skeletons === 10, during.skeletons),
                check("no real cards before the reply", during.cards === 0, during.cards),
                check("skeletons are replaced by 6 cards", after.cards === 6 && after.skeletons === 0,
                    after.cards + " cards, " + after.skeletons + " skeletons")
            ];
        }
    },
    {
        name: "rapid form switching settles on the last form",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const start = (await page.stats()).generation;

            // Three kicks with no wait between them: only the last may paint.
            await page.evaluate(`["game", "music", "book"].forEach(d =>
                document.querySelector('#sidebarNav [data-domain="' + d + '"]').click()); true`);

            await page.settle(30000);
            const d = await page.dom();
            const stats = await page.stats();

            return [
                check("every switch opened a generation", stats.generation === start + 3,
                    start + " → " + stats.generation),
                check("the last form wins", d.title === "Trending Books" && d.cardClass.indexOf("book-card") !== -1,
                    d.title + " / " + d.cardClass),
                check("no stale cards from the superseded forms",
                    d.cards === 6 && !d.cardClass.match(/game-card|music-card/), d.cardClass)
            ].concat(artworkInvariants(d));
        }
    },
    {
        name: "theme: the picker applies, saves and survives reopening",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor("window.__preview.stats().themeLoads > 0");

            // Everything the Appearance card promises, read back from the page.
            const view = async () => JSON.parse(await page.evaluate(`JSON.stringify({
                open: !document.getElementById("settingsView").classList.contains("hidden"),
                chips: [...document.querySelectorAll("#themeChips .theme-chip")]
                    .map(c => ({ id: c.dataset.themeId, label: c.textContent.trim(),
                                 pressed: c.getAttribute("aria-pressed") })),
                theme: document.documentElement.dataset.theme,
                skin: document.getElementById("themeSkin").getAttribute("href"),
                status: document.getElementById("themeStatus").textContent,
                statusError: document.getElementById("themeStatus").classList.contains("is-error"),
                header: getComputedStyle(document.querySelector(".app-header")).backgroundColor,
                cardBorder: getComputedStyle(document.querySelector("#movieGrid .movie-card")).borderColor,
                // Settings has no search row, so the skin's reach is read on a
                // control that lives here: an unpressed theme chip.
                chipColor: getComputedStyle(
                    document.querySelector('#themeChips .theme-chip[data-theme-id="darkplatinum"]')
                ).color,
                sky: getComputedStyle(document.querySelector(".sky")).backgroundImage
            })`));

            const starry = await view();

            await page.evaluate(`document.querySelector('#themeChips .theme-chip[data-theme-id="liquidneon"]').click(); true`);
            await page.waitFor("window.__preview.stats().themeSaves === 1");
            // Swapping the theme <link> is instant, but the browser fetches the
            // new sheet asynchronously — read the painted colours only once it
            // has landed, or every comparison sees the old skin.
            const skinLoaded = await page.evaluate(`new Promise((resolve) => {
                const hrefs = () => [...document.styleSheets].map((s) => String(s.href || ""));
                const active = () => hrefs().some((h) => h.indexOf("theme-liquidneon.css") !== -1)
                    && !hrefs().some((h) => h.indexOf("theme-starry.css") !== -1);
                if (active()) return resolve(true);
                const tick = setInterval(() => { if (active()) { clearInterval(tick); resolve(true); } }, 25);
                setTimeout(() => { clearInterval(tick); resolve(false); }, 3000);
            })`);
            // The controls transition their colours (0.2s), and a transition only
            // starts on the first style recalc — which is the read itself. Force
            // that recalc, then let the fade finish before comparing skins.
            await page.evaluate(`getComputedStyle(
                document.querySelector('#themeChips .theme-chip[data-theme-id="darkplatinum"]')
            ).color`);
            await page.evaluate(`new Promise((resolve) => setTimeout(resolve, 700))`);
            const neon = await view();
            const saved = await page.stats();

            // Leaving and reopening must paint the stored choice as pressed.
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            const reopened = await view();
            await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);

            return [
                check("the Appearance card lists one chip per known theme",
                    starry.open && starry.chips.length === 6
                        && starry.chips[0].id === "starry"
                        && starry.chips[1].id === "liquidneon"
                        && starry.chips[2].id === "darkplatinum"
                        && starry.chips[3].id === "starryalt"
                        && starry.chips[4].id === "liquidneonalt"
                        && starry.chips[5].id === "darkplatinumalt"
                        && starry.chips[0].label === "Starry Night"
                        && starry.chips[1].label === "Liquid Neon"
                        && starry.chips[2].label === "Dark Platinum"
                        && starry.chips[3].label === "Starry Night Alt"
                        && starry.chips[4].label === "Liquid Neon Alt"
                        && starry.chips[5].label === "Dark Platinum Alt",
                    JSON.stringify(starry.chips)),
                check("Starry Night is the default and is pressed",
                    starry.theme === "starry" && starry.skin === "theme-starry.css"
                        && starry.chips[0].pressed === "true"
                        && starry.chips[1].pressed === "false",
                    starry.theme + " / " + starry.skin),
                check("picking Liquid Neon repaints the whole shell",
                    skinLoaded && neon.theme === "liquidneon" && neon.skin === "theme-liquidneon.css"
                        && neon.header !== starry.header
                        && neon.cardBorder !== starry.cardBorder
                        && neon.sky.indexOf("liquidneon.png") !== -1,
                    [neon.theme, neon.skin, "loaded " + skinLoaded, neon.header,
                        neon.cardBorder, neon.sky.slice(-46)].join(" / ")),
                check("the Settings chips are styled by whichever theme is active",
                    starry.chipColor !== neon.chipColor
                        && /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.test(neon.chipColor),
                    starry.chipColor + " → " + neon.chipColor),
                check("the pick is saved at once, exactly once",
                    saved.themeSaves === 1 && saved.theme === "liquidneon"
                        && !neon.statusError && /saved/i.test(neon.status),
                    "saves " + saved.themeSaves + " / " + neon.status),
                check("reopening shows the saved theme pressed",
                    reopened.chips[1].pressed === "true"
                        && reopened.chips[0].pressed === "false"
                        && reopened.theme === "liquidneon",
                    JSON.stringify(reopened.chips.map(c => c.pressed)))
            ];
        }
    },
    {
        name: "theme: the backdrop control tunes one skin without touching the others",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            await page.evaluate(`document.getElementById("backdropBtn").click(); true`);
            await page.waitFor('!document.getElementById("backdropPanel").hidden');
            const opened = JSON.parse(await page.evaluate(`JSON.stringify({
                expanded: document.getElementById("backdropBtn").getAttribute("aria-expanded"),
                brightness: document.getElementById("backdropBrightness").value,
                blur: document.getElementById("backdropBlur").value
            })`));

            // React tracks a controlled range's value; assign through the
            // prototype setter so the input event is not swallowed.
            await page.evaluate(`(() => {
                const set = (id, value) => {
                    const el = document.getElementById(id);
                    const setter = Object.getOwnPropertyDescriptor(
                        HTMLInputElement.prototype, "value").set;
                    setter.call(el, String(value));
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                };
                set("backdropBrightness", 70);
                set("backdropBlur", 6);
                return true;
            })()`);
            await page.waitFor("window.__preview.stats().backdropSaves === 1");

            const readVars = () => page.evaluate(`JSON.stringify({
                brightness: document.documentElement.style.getPropertyValue("--backdrop-brightness"),
                blur: document.documentElement.style.getPropertyValue("--backdrop-blur"),
                filter: getComputedStyle(document.querySelector(".backdrop")).filter,
                stats: window.__preview.stats().backdrops
            })`);
            const starry = JSON.parse(await readVars());
            const saved = await page.stats();

            // A different skin keeps its own pair; coming back restores Starry's.
            await page.evaluate(`document.getElementById("settingsNav").click(); true`);
            await page.waitFor("window.__preview.stats().themeLoads > 0");
            await page.evaluate(`document.querySelector('#themeChips .theme-chip[data-theme-id="liquidneon"]').click(); true`);
            await page.waitFor("window.__preview.stats().themeSaves === 1");
            const neon = JSON.parse(await readVars());
            await page.evaluate(`document.querySelector('#themeChips .theme-chip[data-theme-id="starry"]').click(); true`);
            await page.waitFor("window.__preview.stats().themeSaves === 2");
            const back = JSON.parse(await readVars());

            return [
                check("the toggle opens the panel on the two defaults",
                    opened.expanded === "true" && opened.brightness === "100"
                        && opened.blur === "0",
                    opened.expanded + " / " + opened.brightness + "% / " + opened.blur + "px"),
                check("moving the sliders paints the wrapper's filter",
                    starry.brightness === "0.7" && starry.blur === "6px"
                        && starry.filter.indexOf("brightness(0.7)") !== -1
                        && starry.filter.indexOf("blur(6px)") !== -1,
                    starry.brightness + " / " + starry.blur + " / " + starry.filter),
                check("one drag ends in one save, for that theme only",
                    saved.backdropSaves === 1
                        && saved.backdrops.starry.brightness === 0.7
                        && saved.backdrops.starry.blur === 6
                        && !saved.backdrops.liquidneon,
                    JSON.stringify(saved.backdrops)),
                check("another skin starts from its own defaults",
                    neon.brightness === "1" && neon.blur === "0px",
                    neon.brightness + " / " + neon.blur),
                check("returning to Starry Night restores its tuning",
                    back.brightness === "0.7" && back.blur === "6px",
                    back.brightness + " / " + back.blur)
            ];
        }
    },
    {
        name: "theme: a stored theme is painted at launch",
        path: "/movie-page/index.html?theme=liquidneon",
        run: async (page) => {
            await page.settle();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                theme: document.documentElement.dataset.theme,
                skin: document.getElementById("themeSkin").getAttribute("href"),
                sky: getComputedStyle(document.querySelector(".sky")).backgroundImage,
                cardBorder: getComputedStyle(document.querySelector("#movieGrid .movie-card")).borderColor,
                toggle: getComputedStyle(document.getElementById("aiToggle")).color,
                aiToggleStyled: getComputedStyle(document.getElementById("aiToggle")).borderTopWidth,
                cardTween: getComputedStyle(document.querySelector("#movieGrid .movie-card")).transitionProperty,
                artTween: getComputedStyle(document.querySelector("#movieGrid .movie-card .card-poster img")).transitionProperty,
                navTween: getComputedStyle(document.querySelector(".nav-item svg")).transitionProperty
            })`));

            return [
                check("the saved skin is the one loaded",
                    d.theme === "liquidneon" && d.skin === "theme-liquidneon.css",
                    d.theme + " / " + d.skin),
                check("the backdrop is the Liquid Neon image",
                    d.sky.indexOf("liquidneon.png") !== -1, d.sky),
                check("the neon tokens reached the cards and the AI toggle",
                    d.cardBorder === "rgba(0, 240, 255, 0.2)"
                        && d.toggle === "rgb(0, 240, 255)"
                        && d.aiToggleStyled === "1px",
                    d.cardBorder + " / " + d.toggle + " / border " + d.aiToggleStyled),
                check("the card hover eases the same lift and edge as Starry Night",
                    d.cardTween === "transform, border-color", d.cardTween),
                check("the poster scale eases, the grade stays put",
                    d.artTween === "transform", d.artTween),
                check("the nav icon's cyan turns on the tween too",
                    d.navTween === "opacity, color", d.navTween)
            ];
        }
    },
    {
        name: "theme: Dark Platinum paints its own backdrop and tokens",
        path: "/movie-page/index.html?theme=darkplatinum",
        run: async (page) => {
            await page.settle();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                theme: document.documentElement.dataset.theme,
                skin: document.getElementById("themeSkin").getAttribute("href"),
                sky: getComputedStyle(document.querySelector(".sky")).backgroundImage,
                cardBorder: getComputedStyle(document.querySelector("#movieGrid .movie-card")).borderColor,
                toggle: getComputedStyle(document.getElementById("aiToggle")).color,
                cardTween: getComputedStyle(document.querySelector("#movieGrid .movie-card")).transitionProperty,
                artTween: getComputedStyle(document.querySelector("#movieGrid .movie-card .card-poster img")).transitionProperty,
                navTween: getComputedStyle(document.querySelector(".nav-item svg")).transitionProperty
            })`));

            const rgba = (s) => (s.match(/[\d.]+/g) || []).map(Number);
            const border = rgba(d.cardBorder);
            const toggle = rgba(d.toggle);

            return [
                check("the saved skin is the one loaded",
                    d.theme === "darkplatinum" && d.skin === "theme-darkplatinum.css",
                    d.theme + " / " + d.skin),
                check("the backdrop is the Dark Platinum image",
                    d.sky.indexOf("darkplatinum.jpeg") !== -1, d.sky),
                check("the platinum tokens reached the cards and the AI toggle",
                    // A visible silver hairline (cool, light, not washed out)…
                    border[0] > 180 && border[1] > 190 && border[2] > 200
                        && border[3] > 0.18
                        // …and a quiet, cool grey for the resting AI label.
                        && toggle[0] > 140 && toggle[0] < 200
                        && Math.abs(toggle[0] - toggle[2]) < 40,
                    d.cardBorder + " / " + d.toggle),
                check("the card hover eases the same lift and edge as Starry Night",
                    d.cardTween === "transform, border-color",
                    d.cardTween),
                check("the poster scale eases, the grade stays put",
                    d.artTween === "transform", d.artTween),
                check("the nav icon eases opacity, colour and glow",
                    d.navTween === "opacity, color, filter", d.navTween)
            ];
        }
    },
    {
        name: "my games: a card opens its local detail, Play becomes Now Playing",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const click = (selector) => page.evaluate(
                `document.querySelector(${JSON.stringify(selector)}).click(); true`);
            const back = async () => {
                await click('#myGameDetail [data-action="back-to-library"]');
                await page.waitFor('document.getElementById("myGameDetail") === null');
            };

            await click('#sidebarNav [data-nav="mygames"]');
            await page.waitFor(
                '!document.getElementById("myGamesView").classList.contains("hidden")');
            await page.waitFor(
                'document.querySelectorAll("#myGamesView .mg-card[data-game]").length === 3');

            const opened = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("myGamesView").classList.contains("hidden"),
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                appHeader: !!document.querySelector(".app-header"),
                topbar: !!document.querySelector("#myGamesView .library-bar"),
                navActive: document.querySelector('#sidebarNav [data-nav="mygames"]')
                    .classList.contains("active"),
                formActive: document.querySelectorAll("#sidebarNav [data-domain].active").length,
                lanes: [...document.querySelectorAll("#myGamesView .library-bar-item")]
                    .map((item) => (item.childNodes[0]?.textContent || "").trim()).join(","),
                addToggle: !!document.getElementById("games-add-toggle"),
                cards: document.querySelectorAll("#myGamesView .mg-card[data-game]").length,
                states: [...document.querySelectorAll("#myGamesView .mg-card[data-game]")]
                    .map((card) => card.dataset.state).join(","),
                overflow: Math.max(0,
                    document.documentElement.scrollWidth - document.documentElement.clientWidth)
            })`));

            // The import routes live behind +, like My Music's add popover.
            await click('#games-add-toggle');
            await page.waitFor('!!document.getElementById("addGameFolder")');
            const add = JSON.parse(await page.evaluate(`JSON.stringify({
                open: document.getElementById("games-add-toggle").getAttribute("aria-expanded"),
                folder: !!document.getElementById("addGameFolder")
            })`));
            await click('#games-add-toggle');

            // Every card carries its own Play control, so a session can start
            // from the grid without opening the detail first.
            const cardControls = Number(await page.evaluate(
                'document.querySelectorAll(\'#myGamesView .mg-card [data-action="play"]\').length'));

            // A card leaves the grid for My Games' own detail page, never the
            // IGDB catalogue detail. It leads with tracked total playtime.
            await click('#myGamesView .mg-card[data-state="ready"] .mg-card-open');
            await page.waitFor('document.getElementById("myGameDetail") !== null');
            const ready = JSON.parse(await page.evaluate(`JSON.stringify({
                gridHidden: document.querySelector("#myGamesView .mg-card[data-game]") === null,
                title: ((document.querySelector("#myGameDetail .mg-detail-title") || {}).textContent || "").trim(),
                folder: ((document.querySelector("#myGameDetail .mg-path") || {}).textContent || "").trim(),
                file: document.querySelectorAll("#myGameDetail .mg-path")[1]?.textContent || "",
                playtime: ((document.querySelector("#myGameDetail .mg-stat .mg-stat-value") || {}).textContent || "").trim(),
                playDisabled: document.querySelector('#myGameDetail [data-action="play"]').disabled,
                playLabel: (document.querySelector('#myGameDetail [data-action="play"]') || {}).textContent || "",
                state: ((document.querySelector("#myGameDetail .mg-detail-state") || {}).textContent || "").trim(),
                localDetail: document.querySelector("#myGameDetail") !== null,
                catalogueHidden: document.getElementById("gameView").classList.contains("hidden")
            })`));
            // The cover frame is only mounted while a row is open, so its shape
            // is measured here rather than after the test leaves the page.
            const heroShape = await shapeInvariants(page, "#myGameDetail .mg-hero");

            // The install lists every file it can start; the dropdown's value
            // is the row's executable, so Play follows the picker.
            await page.waitFor(
                'document.querySelectorAll("#mgLaunchSelect option").length === 2');
            const launch = JSON.parse(await page.evaluate(`JSON.stringify({
                options: [...document.querySelectorAll("#mgLaunchSelect option")]
                    .map((option) => option.textContent.trim()),
                value: document.getElementById("mgLaunchSelect").value,
                browse: !!document.querySelector('#myGameDetail [data-action="browse-launch"]'),
                dropZone: !!document.getElementById("myGameDropZone")
            })`));

            await page.evaluate(`(() => {
                const select = document.getElementById("mgLaunchSelect");
                const setter = Object.getOwnPropertyDescriptor(
                    HTMLSelectElement.prototype, "value").set;
                setter.call(select, "C:/Games/Night Circuit/Launcher.exe");
                select.dispatchEvent(new Event("change", { bubbles: true }));
                return true;
            })()`);
            await page.waitFor(
                'document.getElementById("mgLaunchSelect").value.endsWith("Launcher.exe")'
                + ' && window.__preview.stats().localGameLaunchSelects === 1');
            const picked = JSON.parse(await page.evaluate(`JSON.stringify({
                value: document.getElementById("mgLaunchSelect").value,
                file: ((document.querySelectorAll("#myGameDetail .mg-path")[1] || {}).textContent || "").trim()
            })`));

            // A dropped shortcut joins the list and becomes the selected file.
            await page.evaluate(`(() => {
                const file = new File(["shortcut"], "Bootstrap.exe");
                Object.defineProperty(file, "path", {
                    value: "C:/Games/Night Circuit/Bootstrap.exe"
                });
                const data = new DataTransfer();
                data.items.add(file);
                document.getElementById("myGameDropZone").dispatchEvent(
                    new DragEvent("drop", {
                        bubbles: true, cancelable: true, dataTransfer: data
                    }));
                return true;
            })()`);
            await page.waitFor(
                'window.__preview.stats().localGameLaunchAdds === 1'
                + ' && document.querySelectorAll("#mgLaunchSelect option").length === 3'
                + ' && !document.getElementById("myGameDropZone").classList.contains("is-busy")');
            const dropped = JSON.parse(await page.evaluate(`JSON.stringify({
                options: [...document.querySelectorAll("#mgLaunchSelect option")]
                    .map((option) => option.textContent.trim()),
                value: document.getElementById("mgLaunchSelect").value
            })`));

            // WebView2 hides `path` on a dropped File; the bare name still
            // resolves on the Java side, so the drop records the same file.
            await page.evaluate(`(() => {
                const file = new File(["shortcut"], "Launcher.exe");
                const data = new DataTransfer();
                data.items.add(file);
                document.getElementById("myGameDropZone").dispatchEvent(
                    new DragEvent("drop", {
                        bubbles: true, cancelable: true, dataTransfer: data
                    }));
                return true;
            })()`);
            await page.waitFor(
                'document.getElementById("mgLaunchSelect").value.endsWith("Launcher.exe")'
                + ' && !document.getElementById("myGameDropZone").classList.contains("is-busy")');
            const named = JSON.parse(await page.evaluate(`JSON.stringify({
                value: document.getElementById("mgLaunchSelect").value,
                adds: window.__preview.stats().localGameLaunchAdds
            })`));

            // Play flips the button to Now Playing on the same reply, and a
            // disabled second press never reaches the bridge.
            const playHit = await clickAt(page, '#myGameDetail [data-action="play"]');
            await page.waitFor('window.__preview.stats().localGamePlays === 1');
            await page.waitFor(
                `(document.querySelector('#myGameDetail [data-action="play"]') || {}).textContent?.indexOf("Now Playing") !== -1`);
            const playing = JSON.parse(await page.evaluate(`JSON.stringify({
                label: ((document.querySelector('#myGameDetail [data-action="play"]') || {}).textContent || "").trim(),
                disabled: document.querySelector('#myGameDetail [data-action="play"]').disabled,
                live: !!document.querySelector("#myGameDetail .mg-now")
            })`));

            // Hiatus mode replaces the whole shell with one flat panel; the
            // views stay mounted behind it, so the session survives.
            await page.waitFor('document.getElementById("hiatusView") !== null');
            const resting = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const panel = document.getElementById("hiatusView");
                const shell = getComputedStyle(document.querySelector(".app-shell"));
                const backdrop = document.querySelector(".backdrop");
                return {
                    on: document.documentElement.getAttribute("data-hiatus") === "true",
                    title: ((document.getElementById("hiatusTitle") || {}).textContent || "").trim(),
                    stop: !!(panel && panel.querySelector('[data-action="stop-game"]')),
                    show: !!(panel && panel.querySelector('[data-action="show-vangogh"]')),
                    hidden: shell.visibility === "hidden",
                    backdrop: backdrop ? getComputedStyle(backdrop).display === "none" : false,
                    mounted: document.getElementById("myGamesView") !== null
                        && document.getElementById("myGameDetail") !== null
                };
            })())`));

            // Show Van Gogh lifts hiatus for this game only; the hidden shell
            // comes back exactly where the session left it.
            await page.evaluate(
                `document.querySelector('#hiatusView [data-action="show-vangogh"]').click(); true`);
            await page.waitFor(
                'document.getElementById("hiatusView") === null'
                + ' && !document.documentElement.hasAttribute("data-hiatus")');
            const revealed = JSON.parse(await page.evaluate(`JSON.stringify({
                visibility: getComputedStyle(document.querySelector(".app-shell")).visibility,
                demo: document.getElementById("myGameDetail") !== null
            })`));

            await clickAt(page, '#myGameDetail [data-action="play"]');
            await sleep(250);
            const playsAfterSecondPress = Number(await page.evaluate(
                "window.__preview.stats().localGamePlays"));

            // Back on the grid the running row reads Now playing and offers
            // Stop, while every other card's Play is held by the one launch.
            await back();
            const runningCard = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const card = document.querySelector("#myGamesView .mg-card.is-running");
                const others = [...document.querySelectorAll("#myGamesView .mg-card:not(.is-running)")];
                return {
                    pill: ((card && card.querySelector(".mg-state")) || {}).textContent || "",
                    hasStop: !!(card && card.querySelector('[data-action="stop"]')),
                    hasPlay: !!(card && card.querySelector('[data-action="play"]')),
                    othersBlocked: others.every((other) => {
                        const play = other.querySelector('[data-action="play"]');
                        return play ? play.disabled : true;
                    })
                };
            })())`));

            await click('#myGamesView .mg-card.is-running [data-action="stop"]');
            await page.waitFor('window.__preview.stats().localGameStops === 1');
            await page.waitFor(
                `((document.querySelector("#myGamesView .mg-card[data-state=\\"ready\\"] .mg-state") || {}).textContent || "").indexOf("Ready to play") !== -1`);
            const stopped = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const card = document.querySelector('#myGamesView .mg-card[data-state="ready"]');
                const play = card.querySelector('[data-action="play"]');
                return {
                    pill: (card.querySelector(".mg-state") || {}).textContent || "",
                    hasStop: !!card.querySelector('[data-action="stop"]'),
                    playDisabled: play ? play.disabled : true,
                    hiatus: document.documentElement.hasAttribute("data-hiatus")
                };
            })())`));

            // An unlinked row opens the same local page with Play disabled.
            await click('#myGamesView .mg-card[data-state="unlinked"] .mg-card-open');
            await page.waitFor('document.getElementById("myGameDetail") !== null');
            const unlinked = JSON.parse(await page.evaluate(`JSON.stringify({
                playDisabled: document.querySelector('#myGameDetail [data-action="play"]').disabled,
                state: ((document.querySelector("#myGameDetail .mg-detail-state") || {}).textContent || "").trim()
            })`));

            // A lane is the shelf's filter, so it leaves the open game too. It
            // used to change the lane behind the detail, which made Playing and
            // Needs setup look dead.
            await click('#myGamesView .library-bar-item:nth-child(3)');
            await page.waitFor('document.getElementById("myGameDetail") === null');
            const lane = JSON.parse(await page.evaluate(`JSON.stringify({
                heading: document.getElementById("mgLibraryHeading").childNodes[0]
                    .textContent.trim(),
                active: document.querySelector("#myGamesView .library-bar-item.is-active")
                    .childNodes[0].textContent.trim(),
                states: [...document.querySelectorAll("#myGamesView .mg-card[data-game]")]
                    .map((card) => card.dataset.state).join(",")
            })`));
            await click('#myGamesView .library-bar-item:nth-child(1)');

            // Removing a row drops it from the index; the folder is not the
            // page's to touch.
            await click('#myGamesView .mg-card[data-state="missing"] .mg-card-open');
            await page.waitFor('document.getElementById("myGameDetail") !== null');
            await click('#myGameDetail [data-action="remove"]');
            await page.waitFor(
                'document.getElementById("myGameDetail") === null && document.querySelectorAll("#myGamesView .mg-card[data-game]").length === 2');
            const removed = JSON.parse(await page.evaluate(
                'document.querySelectorAll("#myGamesView .mg-card[data-game]").length'));

            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            const closed = JSON.parse(await page.evaluate(`JSON.stringify({
                hidden: document.getElementById("myGamesView").classList.contains("hidden"),
                browse: !document.getElementById("browseView").classList.contains("hidden")
            })`));

            // The Zzz button beside Settings parks the app by hand, with no game
            // running: one Stop hiatus button, and the shell comes back as it
            // was. The gesture is session state, not a stored switch.
            await click("#hiatusNav");
            await page.waitFor('document.getElementById("hiatusView") !== null');
            const parked = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const panel = document.getElementById("hiatusView");
                return {
                    on: document.documentElement.getAttribute("data-hiatus") === "true",
                    kicker: ((panel.querySelector(".hiatus-kicker") || {}).textContent || "").trim(),
                    title: ((document.getElementById("hiatusTitle") || {}).textContent || "").trim(),
                    stop: !!panel.querySelector('[data-action="stop-hiatus"]'),
                    gameStop: !!panel.querySelector('[data-action="stop-game"]'),
                    hidden: getComputedStyle(document.querySelector(".app-shell")).visibility === "hidden",
                    stored: JSON.parse(localStorage.getItem("vangogh.hiatus") || "{}").manual
                };
            })())`));
            await page.evaluate(
                `document.querySelector('#hiatusView [data-action="stop-hiatus"]').click(); true`);
            await page.waitFor(
                'document.getElementById("hiatusView") === null'
                + ' && !document.documentElement.hasAttribute("data-hiatus")');
            const resumed = JSON.parse(await page.evaluate(`JSON.stringify({
                visibility: getComputedStyle(document.querySelector(".app-shell")).visibility,
                browse: !document.getElementById("browseView").classList.contains("hidden")
            })`));

            return [
                check("My Games opens from the sidebar and hides the grid",
                    opened.visible && opened.browseHidden && opened.appHeader === false,
                    opened.visible + " / " + opened.browseHidden + " / " + opened.appHeader),
                check("the destination has its own heading and no form reads active",
                    opened.topbar && opened.navActive && opened.formActive === 0,
                    opened.topbar + " / " + opened.navActive + " / " + opened.formActive),
                check("the nav bar offers the install lanes and a + import popover",
                    opened.lanes === "Installed,Playing,Needs setup"
                        && opened.addToggle && add.open === "true" && add.folder,
                    opened.lanes + " / + " + opened.addToggle + " / " + add.open),
                check("every indexed row paints a card with its install state",
                    opened.cards === 3 && opened.states === "ready,unlinked,missing",
                    opened.cards + " / " + opened.states),
                check("every card carries its own Play control",
                    cardControls === 3, cardControls + " play buttons"),
                check("a nav lane leaves the open game and shows its shelf",
                    lane.heading === "Needs setup" && lane.active === "Needs setup"
                        && lane.states.split(",").sort().join(",") === "missing,unlinked",
                    lane.heading + " / " + lane.active + " / " + lane.states),
                check("a card opens My Games' own detail, not the IGDB game page",
                    ready.localDetail && ready.gridHidden && ready.catalogueHidden,
                    ready.localDetail + " / grid " + ready.gridHidden
                        + " / igdb " + ready.catalogueHidden),
                check("the local detail names the game and its install",
                    ready.title === "Night Circuit"
                        && ready.folder.indexOf("C:/Games/Night Circuit") !== -1
                        && ready.file.indexOf("NightCircuit.exe") !== -1,
                    ready.title + " / " + ready.folder + " / " + ready.file),
                check("the install lists every launch file and starts on the detected one",
                    launch.options.length === 2
                        && launch.options[0].indexOf("NightCircuit.exe") === 0
                        && launch.options[1] === "Launcher.exe"
                        && launch.value.endsWith("NightCircuit.exe")
                        && launch.browse && launch.dropZone,
                    launch.options.join(", ") + " / " + launch.value),
                check("picking another file points Play at it",
                    picked.value.endsWith("Launcher.exe")
                        && picked.file === "Launcher.exe",
                    picked.value + " / " + picked.file),
                check("a dropped shortcut joins the list and becomes the launch file",
                    dropped.options.length === 3
                        && dropped.options[2].indexOf("Bootstrap.exe") === 0
                        && dropped.value.endsWith("Bootstrap.exe"),
                    dropped.options.join(", ") + " / " + dropped.value),
                check("a drop without a path resolves by name, no duplicate row",
                    named.value.endsWith("Launcher.exe") && named.adds === 1,
                    named.value + " / " + named.adds + " added"),
                check("the stat band leads with Steam-style total playtime",
                    ready.playtime === "3.4 hours" && ready.playDisabled === false,
                    ready.playtime + " / play disabled " + ready.playDisabled),
                check("Play is a live control on a ready row",
                    playHit.hit && ready.playLabel.indexOf("Play") !== -1,
                    playHit.hit + " / " + ready.playLabel.trim()),
                check("Play turns into Now Playing and disables itself",
                    playing.label.indexOf("Now Playing") !== -1 && playing.disabled && playing.live,
                    playing.label + " / " + playing.disabled + " / " + playing.live),
                check("hiatus replaces the shell with one flat panel while a game runs",
                    resting.on && resting.title === "Night Circuit" && resting.stop
                        && resting.show && resting.hidden && resting.backdrop && resting.mounted,
                    resting.on + " / " + resting.title + " / hidden " + resting.hidden
                        + " / backdrop " + resting.backdrop + " / mounted " + resting.mounted),
                check("Show Van Gogh lifts hiatus without losing the session",
                    revealed.visibility !== "hidden" && revealed.demo,
                    revealed.visibility + " / detail " + revealed.demo),
                check("a second press cannot start another copy",
                    playsAfterSecondPress === 1, playsAfterSecondPress + " launches"),
                check("the running card reads Now playing and offers Stop",
                    runningCard.pill.indexOf("Now playing") !== -1 && runningCard.hasStop
                        && !runningCard.hasPlay && runningCard.othersBlocked,
                    runningCard.pill + " / stop " + runningCard.hasStop
                        + " / others blocked " + runningCard.othersBlocked),
                check("Stop returns the card to Ready to play",
                    stopped.pill.indexOf("Ready to play") !== -1 && !stopped.hasStop
                        && stopped.playDisabled === false && stopped.hiatus === false,
                    stopped.pill + " / stop " + stopped.hasStop
                        + " / play disabled " + stopped.playDisabled
                        + " / hiatus " + stopped.hiatus),
                check("an unlinked row disables Play and says why",
                    unlinked.playDisabled && unlinked.state.indexOf("No folder yet") === 0,
                    unlinked.playDisabled + " / " + unlinked.state.slice(0, 24)),
                check("removing a row drops it from the index", removed === 2, removed),
                check("Escape returns to the browse grid",
                    closed.hidden && closed.browse, closed.hidden + " / " + closed.browse),
                check("the sidebar Zzz parks the app with no game running",
                    parked.on && parked.kicker === "Hiatus" && parked.title === "Van Gogh is resting"
                        && parked.stop && !parked.gameStop && parked.hidden
                        && parked.stored === undefined,
                    parked.on + " / " + parked.title + " / stop " + parked.stop
                        + " / hidden " + parked.hidden),
                check("Stop hiatus brings the parked shell back",
                    resumed.visibility !== "hidden" && resumed.browse,
                    resumed.visibility + " / browse " + resumed.browse),
                check("My Games adds no horizontal overflow", opened.overflow === 0, opened.overflow)
            ].concat(heroShape);
        }
    },
    {
        name: "my books: a card opens its local detail, the PDF picker switches files",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const click = (selector) => page.evaluate(
                `document.querySelector(${JSON.stringify(selector)}).click(); true`);

            await click('#sidebarNav [data-nav="mybooks"]');
            await page.waitFor(
                '!document.getElementById("myBooksView").classList.contains("hidden")');
            await page.waitFor(
                'document.querySelectorAll("#myBooksView .mb-card[data-book]").length === 3');

            const opened = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("myBooksView").classList.contains("hidden"),
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                appHeader: !!document.querySelector(".app-header"),
                topbar: !!document.querySelector("#myBooksView .library-bar"),
                navActive: document.querySelector('#sidebarNav [data-nav="mybooks"]')
                    .classList.contains("active"),
                formActive: document.querySelectorAll("#sidebarNav [data-domain].active").length,
                lanes: [...document.querySelectorAll("#myBooksView .library-bar-item")]
                    .map((item) => (item.childNodes[0]?.textContent || "").trim()).join(","),
                addToggle: !!document.getElementById("books-add-toggle"),
                cards: document.querySelectorAll("#myBooksView .mb-card[data-book]").length,
                states: [...document.querySelectorAll("#myBooksView .mb-card[data-book]")]
                    .map((card) => card.dataset.state).join(","),
                overflow: Math.max(0,
                    document.documentElement.scrollWidth - document.documentElement.clientWidth)
            })`));

            // Both import routes live behind +, like My Music's add popover.
            await click('#books-add-toggle');
            await page.waitFor(
                '!!document.getElementById("addBookFile") && !!document.getElementById("addBookFolder")');
            const add = JSON.parse(await page.evaluate(`JSON.stringify({
                open: document.getElementById("books-add-toggle").getAttribute("aria-expanded"),
                file: !!document.getElementById("addBookFile"),
                folder: !!document.getElementById("addBookFolder")
            })`));
            await click('#books-add-toggle');

            // The folder row is the one with more than one PDF to pick from.
            await click('#myBooksView .mb-card[data-book="folder:C:/Books/Le Guin"] .mb-card-open');
            await page.waitFor('!!document.getElementById("myBookDetail")');
            const heroShape = await shapeInvariants(page, "#myBookDetail .mb-hero");
            const detail = JSON.parse(await page.evaluate(`JSON.stringify({
                title: (document.querySelector("#mbDetailTitle") || {}).textContent.trim(),
                state: document.querySelector("#myBookDetail").dataset.state,
                readDisabled: document.querySelector('#myBookDetail [data-action="read"]').disabled,
                options: [...document.querySelectorAll("#mbFileSelect option")].map((o) => o.value),
                selected: document.querySelector("#mbFileSelect").value,
                current: document.querySelectorAll("#myBookDetail .mb-paths")[0]
                    .querySelectorAll("dd")[1].textContent.trim(),
                progress: (document.querySelector("#myBookDetail .mb-stat-value") || {})
                    .textContent.trim()
            })`));

            // Switching the picker writes the chosen PDF onto the row.
            await page.evaluate(`(() => {
                const select = document.getElementById("mbFileSelect");
                select.value = "C:/Books/Le Guin/dispossessed.pdf";
                select.dispatchEvent(new Event("change", { bubbles: true }));
                return true;
            })()`);
            await page.waitFor(`(() => {
                const paths = document.querySelectorAll("#myBookDetail .mb-paths");
                return paths.length > 0
                    && paths[0].querySelectorAll("dd")[1].textContent.trim()
                        === "dispossessed.pdf";
            })()`);
            const picked = JSON.parse(await page.evaluate(`JSON.stringify({
                value: document.querySelector("#mbFileSelect").value,
                current: document.querySelectorAll("#myBookDetail .mb-paths")[0]
                    .querySelectorAll("dd")[1].textContent.trim()
            })`));

            // The rail beside an open reader is a plain flow column. A sticky
            // box with its own scrollbar let one tile paint over the next, so
            // the split stage is exercised here even without a real PDF.
            await page.resize(1280, 900);
            const rail = JSON.parse(await page.evaluate(`(() => {
                const stage = document.querySelector("#myBookDetail .mb-stage");
                const before = stage.dataset.reader;
                stage.dataset.reader = "split";
                const bento = document.querySelector("#myBookDetail .mb-bento");
                const style = getComputedStyle(bento);
                const shape = {
                    display: style.display,
                    position: style.position,
                    overflow: style.overflowY
                };
                const boxes = [...document.querySelectorAll("#myBookDetail .mb-tile")]
                    .map((tile) => tile.getBoundingClientRect())
                    .filter((box) => box.height > 0);
                stage.dataset.reader = before;
                const overlaps = boxes.some((box, index) =>
                    boxes.slice(index + 1).some((other) =>
                        box.bottom > other.top + 1 && other.bottom > box.top + 1
                        && box.right > other.left + 1 && other.right > box.left + 1));
                return JSON.stringify({
                    display: shape.display,
                    position: shape.position,
                    overflow: shape.overflow,
                    overlaps,
                    boxes: boxes.length
                });
            })()`));
            await page.resetViewport();

            // The nav lanes filter the shelf, so they leave an open book too.
            // They used to change the lane behind the detail, which made the
            // bar's Reading and To read items look dead.
            await click('#myBooksView .library-bar-item:nth-child(2)');
            await page.waitFor('document.getElementById("myBookDetail") === null');
            const lane = JSON.parse(await page.evaluate(`JSON.stringify({
                heading: document.getElementById("mbLibraryHeading").childNodes[0]
                    .textContent.trim(),
                active: document.querySelector("#myBooksView .library-bar-item.is-active")
                    .childNodes[0].textContent.trim(),
                cards: [...document.querySelectorAll("#myBooksView .mb-card[data-book]")]
                    .map((card) => card.dataset.book).join(",")
            })`));

            // Re-open the book, then walk the detail's own back button to the
            // shelf, which also restores the unfiltered lane.
            await click('#myBooksView .library-bar-item:nth-child(1)');
            await click('#myBooksView .mb-card[data-book="folder:C:/Books/Le Guin"] .mb-card-open');
            await page.waitFor('!!document.getElementById("myBookDetail")');
            await click('#myBookDetail [data-action="back-to-library"]');
            await page.waitFor('document.getElementById("myBookDetail") === null');
            await click('#myBooksView .mb-card[data-book="file:C:/Books/poems.pdf"] .mb-card-open');
            await page.waitFor('!!document.getElementById("myBookDetail")');
            await click('#myBookDetail [data-action="remove"]');
            await page.waitFor('document.getElementById("myBookDetail") === null');
            const removed = await page.evaluate(
                'document.querySelectorAll("#myBooksView .mb-card[data-book]").length');

            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor('!document.getElementById("browseView").classList.contains("hidden")');
            const closed = JSON.parse(await page.evaluate(`JSON.stringify({
                hidden: document.getElementById("myBooksView").classList.contains("hidden"),
                browse: !document.getElementById("browseView").classList.contains("hidden")
            })`));

            return [
                check("My Books opens from the sidebar and hides the grid",
                    opened.visible && opened.browseHidden
                        && !opened.appHeader && opened.topbar,
                    opened.visible + " / browse hidden " + opened.browseHidden
                        + " / header " + opened.appHeader + " / topbar " + opened.topbar),
                check("the destination has its own heading and no form reads active",
                    opened.navActive && opened.formActive === 0,
                    opened.navActive + " / forms " + opened.formActive),
                check("the shelf offers both import routes",
                    add.open === "true" && add.file && add.folder,
                    add.open + " / " + add.file + " / " + add.folder),
                check("the nav bar carries the three reading lanes",
                    opened.lanes === "Shelf,Reading,To read" && opened.addToggle,
                    opened.lanes + " / + " + opened.addToggle),
                check("every indexed row paints a card with its PDF state",
                    opened.cards === 3 && opened.states === "ready,ready,unlinked",
                    opened.cards + " / " + opened.states),
                check("a card opens My Books' own detail, not the Open Library page",
                    detail.title === "Le Guin shelf" && detail.state === "ready",
                    detail.title + " / " + detail.state),
                check("the detail lists every PDF in the folder and starts on the recorded one",
                    detail.options.length === 2
                        && detail.selected === "C:/Books/Le Guin/darkness.pdf"
                        && detail.current === "darkness.pdf"
                        && detail.progress === "Page 42 of 320",
                    detail.options.join(", ") + " / " + detail.current
                        + " / " + detail.progress),
                check("the reader waits for the local server in the preview",
                    detail.readDisabled === true, detail.readDisabled),
                check("picking another PDF points the reader at it",
                    picked.value === "C:/Books/Le Guin/dispossessed.pdf"
                        && picked.current === "dispossessed.pdf",
                    picked.value + " / " + picked.current),
                check("the reading rail flows beside the PDF, not inside a sticky scroller",
                    rail.display === "flex" && rail.position === "static"
                        && rail.overflow === "visible" && rail.boxes === 4,
                    rail.display + " / " + rail.position + " / " + rail.overflow
                        + " / " + rail.boxes + " tiles"),
                check("rail tiles keep their own height and never overlap",
                    rail.overlaps === false, rail.overlaps),
                check("a nav lane leaves the open book and shows its shelf",
                    lane.heading === "Reading now" && lane.active === "Reading"
                        && lane.cards === "folder:C:/Books/Le Guin",
                    lane.heading + " / " + lane.active + " / " + lane.cards),
                check("removing a row drops it from the index", removed === 2, removed),
                check("Escape returns to the browse grid",
                    closed.hidden && closed.browse, closed.hidden + " / " + closed.browse),
                check("My Books adds no horizontal overflow", opened.overflow === 0, opened.overflow)
            ].concat(heroShape);
        }
    },
    {
        name: "my movies: a card opens its local detail, the video picker switches files",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const click = (selector) => page.evaluate(
                `document.querySelector(${JSON.stringify(selector)}).click(); true`);

            await click('#sidebarNav [data-nav="mymovies"]');
            await page.waitFor(
                '!document.getElementById("myMoviesView").classList.contains("hidden")');
            await page.waitFor(
                'document.querySelectorAll("#myMoviesView .mm-card[data-movie]").length === 4');
            // The shelf streams each row's poster the way the window does; the
            // preview paints a 2:3 fixture in place of the TMDB image.
            await page.waitFor(
                'document.querySelectorAll("#myMoviesView .mm-card img.mm-card-img").length === 4');

            const opened = JSON.parse(await page.evaluate(`JSON.stringify({
                visible: !document.getElementById("myMoviesView").classList.contains("hidden"),
                browseHidden: document.getElementById("browseView").classList.contains("hidden"),
                appHeader: !!document.querySelector(".app-header"),
                topbar: !!document.querySelector("#myMoviesView .library-bar"),
                navActive: document.querySelector('#sidebarNav [data-nav="mymovies"]')
                    .classList.contains("active"),
                formActive: document.querySelectorAll("#sidebarNav [data-domain].active").length,
                lanes: [...document.querySelectorAll("#myMoviesView .library-bar-item")]
                    .map((item) => (item.childNodes[0]?.textContent || "").trim()).join(","),
                addToggle: !!document.getElementById("movies-add-toggle"),
                cards: document.querySelectorAll("#myMoviesView .mm-card[data-movie]").length,
                states: [...document.querySelectorAll("#myMoviesView .mm-card[data-movie]")]
                    .map((card) => card.dataset.state).join(","),
                frames: [...document.querySelectorAll("#myMoviesView .mm-card-art")]
                    .map((art) => Math.round(art.getBoundingClientRect().height))
                    .filter((height) => height > 0).length,
                art: (() => {
                    const box = document.querySelector("#myMoviesView .mm-card-art")
                        .getBoundingClientRect();
                    return Math.round((box.height / box.width) * 100) / 100;
                })(),
                covers: [...document.querySelectorAll("#myMoviesView .mm-card img.mm-card-img")]
                    .filter((img) => img.src.startsWith("data:image")).length,
                coverFit: getComputedStyle(
                    document.querySelector("#myMoviesView .mm-card img.mm-card-img")).objectFit,
                overflow: Math.max(0,
                    document.documentElement.scrollWidth - document.documentElement.clientWidth)
            })`));

            // Both import routes live behind +, like My Music's add popover.
            await click('#movies-add-toggle');
            await page.waitFor(
                '!!document.getElementById("addMovieFile") && !!document.getElementById("addMovieFolder")');
            const add = JSON.parse(await page.evaluate(`JSON.stringify({
                open: document.getElementById("movies-add-toggle").getAttribute("aria-expanded"),
                file: !!document.getElementById("addMovieFile"),
                folder: !!document.getElementById("addMovieFolder")
            })`));
            await click('#movies-add-toggle');

            // The folder row is the one with more than one video to pick from.
            await click('#myMoviesView .mm-card[data-movie="folder:C:/Films/Metropolis"] .mm-card-open');
            await page.waitFor('!!document.getElementById("myMovieDetail")');
            const heroShape = await shapeInvariants(page, "#myMovieDetail .mm-hero");
            const detail = JSON.parse(await page.evaluate(`JSON.stringify({
                title: (document.querySelector("#mmDetailTitle") || {}).textContent.trim(),
                state: document.querySelector("#myMovieDetail").dataset.state,
                kind: document.querySelector("#myMovieDetail").dataset.kind,
                watchDisabled: document.querySelector('#myMovieDetail [data-action="watch"]').disabled,
                options: [...document.querySelectorAll("#mmFileSelect option")].map((o) => o.value),
                selected: document.querySelector("#mmFileSelect").value,
                current: document.querySelectorAll("#myMovieDetail .mm-paths")[0]
                    .querySelectorAll("dd")[1].textContent.trim(),
                progress: (document.querySelector("#myMovieDetail .mm-stat-value") || {})
                    .textContent.trim(),
                heroCover: !!document.querySelector("#myMovieDetail .mm-hero .mm-hero-cover"),
                heroPoster: document.querySelectorAll("#myMovieDetail .mm-hero-cover img").length,
                heroCoverFit: (() => {
                    const img = document.querySelector("#myMovieDetail .mm-hero-cover img");
                    return img ? getComputedStyle(img).objectFit : "";
                })(),
                heroTitle: !!document.querySelector("#myMovieDetail .mm-hero #mmDetailTitle"),
                heroWatch: !!document.querySelector('#myMovieDetail .mm-hero [data-action="watch"]'),
                heroTiles: document.querySelectorAll("#myMovieDetail .mm-bento > .mm-hero").length
            })`));

            // Switching the picker writes the chosen video onto the row.
            await page.evaluate(`(() => {
                const select = document.getElementById("mmFileSelect");
                select.value = "C:/Films/Metropolis/extras/restoration.mp4";
                select.dispatchEvent(new Event("change", { bubbles: true }));
                return true;
            })()`);
            await page.waitFor(`(() => {
                const paths = document.querySelectorAll("#myMovieDetail .mm-paths");
                return paths.length > 0
                    && paths[0].querySelectorAll("dd")[1].textContent.trim()
                        === "restoration.mp4";
            })()`);
            const picked = JSON.parse(await page.evaluate(`JSON.stringify({
                value: document.querySelector("#mmFileSelect").value,
                current: document.querySelectorAll("#myMovieDetail .mm-paths")[0]
                    .querySelectorAll("dd")[1].textContent.trim()
            })`));

            // The rail beside an open player is a plain flow column, the same
            // shape the book reader needed: a sticky box let one tile paint
            // over the next.
            await page.resize(1280, 900);
            const rail = JSON.parse(await page.evaluate(`(() => {
                const stage = document.querySelector("#myMovieDetail .mm-stage");
                const before = stage.dataset.player;
                stage.dataset.player = "open";
                const bento = document.querySelector("#myMovieDetail .mm-bento");
                const style = getComputedStyle(bento);
                const shape = {
                    display: style.display,
                    position: style.position,
                    overflow: style.overflowY
                };
                const boxes = [...document.querySelectorAll("#myMovieDetail .mm-tile")]
                    .map((tile) => tile.getBoundingClientRect())
                    .filter((box) => box.height > 0);
                stage.dataset.player = before;
                const overlaps = boxes.some((box, index) =>
                    boxes.slice(index + 1).some((other) =>
                        box.bottom > other.top + 1 && other.bottom > box.top + 1
                        && box.right > other.left + 1 && other.right > box.left + 1));
                return JSON.stringify({
                    display: shape.display,
                    position: shape.position,
                    overflow: shape.overflow,
                    overlaps,
                    boxes: boxes.length
                });
            })()`));
            await page.resetViewport();

            // The series row is a watch page: the player slot is there on the
            // first paint, the rail lists episodes in natural order, and the
            // rail switches the episode the player points at.
            await click('#myMovieDetail [data-action="back-to-library"]');
            await page.waitFor('document.getElementById("myMovieDetail") === null');
            await click('#myMoviesView .mm-card[data-movie="folder:C:/Films/Andor"] .mm-card-open');
            await page.waitFor('!!document.getElementById("myMovieDetail")');
            await page.waitFor(
                'document.querySelectorAll("#mmEpisodeList .mm-episode").length === 3');
            const series = JSON.parse(await page.evaluate(`JSON.stringify({
                kind: document.querySelector("#myMovieDetail").dataset.kind,
                player: !!document.querySelector(
                    "#myMovieDetail .mm-series-stage .mm-player-wrap"),
                playerState: document.querySelector("#myMovieDetail .mm-series-stage")
                    .dataset.player,
                episodes: [...document.querySelectorAll("#mmEpisodeList .mm-episode")]
                    .map((item) => item.dataset.episode),
                selected: document.querySelector("#mmEpisodeList .mm-episode.is-selected")
                    .querySelector(".mm-episode-title").textContent.trim(),
                toggle: [...document.querySelectorAll("#myMovieDetail .mm-kind-option")]
                    .map((button) => button.getAttribute("aria-pressed")).join(","),
                facts: document.querySelectorAll("#myMovieDetail .mm-series-facts .mm-tile").length
            })`));

            await click(
                '#mmEpisodeList .mm-episode[data-episode="C:/Films/Andor/Episode 2.mp4"]');
            await page.waitFor(`(() => {
                const current = document.querySelector("#mmEpisodeList .mm-episode.is-selected");
                return current
                    && current.dataset.episode === "C:/Films/Andor/Episode 2.mp4";
            })()`);
            const episode = JSON.parse(await page.evaluate(`JSON.stringify({
                selected: document.querySelector("#mmEpisodeList .mm-episode.is-selected")
                    .querySelector(".mm-episode-title").textContent.trim(),
                current: document.querySelectorAll("#myMovieDetail .mm-series-facts .mm-paths")[0]
                    .querySelectorAll("dd")[0].textContent.trim(),
                order: document.querySelectorAll("#myMovieDetail .mm-series-facts .mm-paths")[0]
                    .querySelectorAll("dd")[1].textContent.trim()
            })`));

            // The rail fills the whole watch column (player, controls and the
            // title box), so no dead space is left beside the hero.
            await page.resize(1280, 900);
            await page.waitFor(`(() => {
                const rail = document.querySelector("#myMovieDetail .mm-episode-rail");
                const column = document.querySelector("#myMovieDetail .mm-series-main");
                return !!rail && !!column
                    && Math.abs(rail.getBoundingClientRect().height
                        - column.getBoundingClientRect().height) <= 1;
            })()`);
            const seriesFrame = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const wrap = document.querySelector(
                    "#myMovieDetail .mm-series-stage .mm-player-wrap");
                const frame = wrap.querySelector(".mm-video");
                const rail = document.querySelector("#myMovieDetail .mm-episode-rail");
                const column = document.querySelector("#myMovieDetail .mm-series-main");
                const list = document.querySelector("#mmEpisodeList");
                const head = document.querySelector("#myMovieDetail .mm-series-head");
                return {
                    player: Math.round(frame.getBoundingClientRect().height),
                    wrap: Math.round(wrap.getBoundingClientRect().height),
                    column: Math.round(column.getBoundingClientRect().height),
                    rail: Math.round(rail.getBoundingClientRect().height),
                    railVar: rail.style.getPropertyValue("--mm-rail-height"),
                    list: getComputedStyle(list).overflowY,
                    railBox: getComputedStyle(rail).overflow,
                    header: head.classList.contains("mm-tile"),
                    headerBox: Math.round(head.getBoundingClientRect().width) > 0
                };
            })())`));
            await page.resetViewport();

            // Dragging an episode row onto another reorders the rail, renumbers
            // the ordinals and keeps the selected episode playing.
            const dragStart = JSON.parse(await page.evaluate(`(() => {
                const rows = [...document.querySelectorAll("#mmEpisodeList .mm-episode-row")];
                const source = rows.find((row) =>
                    row.dataset.episode === "C:/Films/Andor/Episode 10.mp4");
                const target = rows.find((row) =>
                    row.dataset.episode === "C:/Films/Andor/Episode 1.mp4");
                if (!source || !target) return JSON.stringify({ ok: false });
                const data = new DataTransfer();
                const box = target.getBoundingClientRect();
                const y = box.top + 2;
                source.dispatchEvent(new DragEvent("dragstart", {
                    bubbles: true, cancelable: true, dataTransfer: data
                }));
                target.dispatchEvent(new DragEvent("dragover", {
                    bubbles: true, cancelable: true, dataTransfer: data, clientY: y
                }));
                target.dispatchEvent(new DragEvent("drop", {
                    bubbles: true, cancelable: true, dataTransfer: data, clientY: y
                }));
                source.dispatchEvent(new DragEvent("dragend", {
                    bubbles: true, cancelable: true, dataTransfer: data
                }));
                return JSON.stringify({
                    ok: true,
                    grips: document.querySelectorAll("#mmEpisodeList .mm-episode-grip").length,
                    draggable: [...document.querySelectorAll("#mmEpisodeList .mm-episode-row")]
                        .every((row) => row.getAttribute("draggable") === "true")
                });
            })()`));
            await page.waitFor(`(() => {
                const rows = [...document.querySelectorAll("#mmEpisodeList .mm-episode-row")];
                return rows.length === 3
                    && rows[0].dataset.episode === "C:/Films/Andor/Episode 10.mp4"
                    && rows[1].dataset.episode === "C:/Films/Andor/Episode 1.mp4"
                    && rows[2].dataset.episode === "C:/Films/Andor/Episode 2.mp4";
            })()`);
            const reordered = JSON.parse(await page.evaluate(`JSON.stringify({
                episodes: [...document.querySelectorAll("#mmEpisodeList .mm-episode")]
                    .map((item) => item.querySelector(".mm-episode-title").textContent.trim()),
                ordinals: [...document.querySelectorAll("#mmEpisodeList .mm-episode-order")]
                    .map((item) => item.textContent.trim()),
                selected: document.querySelector("#mmEpisodeList .mm-episode.is-selected")
                    .querySelector(".mm-episode-title").textContent.trim()
            })`));

            // Every rail entry carries its own remove control; removing an
            // episode (the file stays on disk) renumbers the rail, and removing
            // the selected one moves the row to the episode that takes its place.
            const removeButtons = JSON.parse(await page.evaluate(`JSON.stringify(
                [...document.querySelectorAll("#mmEpisodeList .mm-episode-row")].map((row) => ({
                    title: row.querySelector(".mm-episode").querySelector(".mm-episode-title")
                        .textContent.trim(),
                    button: !!row.querySelector(".mm-episode-remove[data-action='remove-episode']"),
                    label: row.querySelector(".mm-episode-remove")
                        .getAttribute("aria-label")
                })))`));
            await click(
                '#mmEpisodeList .mm-episode-remove[data-episode="C:/Films/Andor/Episode 10.mp4"]');
            await page.waitFor(
                'document.querySelectorAll("#mmEpisodeList .mm-episode").length === 2');
            const afterRemove = JSON.parse(await page.evaluate(`JSON.stringify({
                episodes: [...document.querySelectorAll("#mmEpisodeList .mm-episode")]
                    .map((item) => item.querySelector(".mm-episode-title").textContent.trim()),
                selected: document.querySelector("#mmEpisodeList .mm-episode.is-selected")
                    .querySelector(".mm-episode-title").textContent.trim(),
                ordinals: [...document.querySelectorAll("#mmEpisodeList .mm-episode-order")]
                    .map((item) => item.textContent.trim())
            })`));
            await click(
                '#mmEpisodeList .mm-episode-remove[data-episode="C:/Films/Andor/Episode 2.mp4"]');
            await page.waitFor(`(() => {
                const items = document.querySelectorAll("#mmEpisodeList .mm-episode");
                return items.length === 1
                    && items[0].querySelector(".mm-episode-title").textContent.trim()
                        === "Episode 1";
            })()`);
            const afterSelectedRemove = JSON.parse(await page.evaluate(`JSON.stringify({
                selected: document.querySelector("#mmEpisodeList .mm-episode.is-selected")
                    .querySelector(".mm-episode-title").textContent.trim(),
                current: document.querySelectorAll("#myMovieDetail .mm-series-facts .mm-paths")[0]
                    .querySelectorAll("dd")[0].textContent.trim()
            })`));

            await click('#myMovieDetail [data-action="back-to-library"]');
            await page.waitFor('document.getElementById("myMovieDetail") === null');

            // The nav lanes filter the shelf, so they leave an open movie too.
            await click('#myMoviesView .library-bar-item:nth-child(2)');
            await page.waitFor('document.getElementById("myMovieDetail") === null');
            const lane = JSON.parse(await page.evaluate(`JSON.stringify({
                heading: document.getElementById("mmLibraryHeading").childNodes[0]
                    .textContent.trim(),
                active: document.querySelector("#myMoviesView .library-bar-item.is-active")
                    .childNodes[0].textContent.trim(),
                cards: [...document.querySelectorAll("#myMoviesView .mm-card[data-movie]")]
                    .map((card) => card.dataset.movie).join(",")
            })`));

            // Re-open the movie, walk the detail's own back button to the shelf,
            // then remove a row and leave the view with Escape.
            await click('#myMoviesView .library-bar-item:nth-child(1)');
            await click('#myMoviesView .mm-card[data-movie="folder:C:/Films/Metropolis"] .mm-card-open');
            await page.waitFor('!!document.getElementById("myMovieDetail")');
            await click('#myMovieDetail [data-action="back-to-library"]');
            await page.waitFor('document.getElementById("myMovieDetail") === null');
            await click('#myMoviesView .mm-card[data-movie="file:C:/Films/short-film.mp4"] .mm-card-open');
            await page.waitFor('!!document.getElementById("myMovieDetail")');
            await click('#myMovieDetail [data-action="remove"]');
            await page.waitFor('document.getElementById("myMovieDetail") === null');
            const removed = await page.evaluate(
                'document.querySelectorAll("#myMoviesView .mm-card[data-movie]").length');

            await page.evaluate(
                `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true`);
            await page.waitFor('!document.getElementById("browseView").classList.contains("hidden")');
            const closed = JSON.parse(await page.evaluate(`JSON.stringify({
                hidden: document.getElementById("myMoviesView").classList.contains("hidden"),
                browse: !document.getElementById("browseView").classList.contains("hidden")
            })`));

            return [
                check("My Movies opens from the sidebar and hides the grid",
                    opened.visible && opened.browseHidden
                        && !opened.appHeader && opened.topbar,
                    opened.visible + " / browse hidden " + opened.browseHidden
                        + " / header " + opened.appHeader + " / topbar " + opened.topbar),
                check("the destination has its own heading and no form reads active",
                    opened.navActive && opened.formActive === 0,
                    opened.navActive + " / forms " + opened.formActive),
                check("the shelf offers both import routes",
                    add.open === "true" && add.file && add.folder,
                    add.open + " / " + add.file + " / " + add.folder),
                check("the nav bar carries the three watch lanes",
                    opened.lanes === "Shelf,Watching,Unwatched" && opened.addToggle,
                    opened.lanes + " / + " + opened.addToggle),
                check("every indexed row paints the movie grid's tall poster card",
                    opened.cards === 4 && opened.states === "ready,ready,ready,missing"
                        && opened.frames === 4 && Math.abs(opened.art - 1.5) <= 0.02,
                    opened.cards + " / " + opened.states + " / " + opened.frames
                        + " frames / ratio " + opened.art),
                check("each shelf card shows its cached poster as a cover",
                    opened.covers === 4 && opened.coverFit === "cover",
                    opened.covers + " covers / fit " + opened.coverFit),
                check("a card opens My Movies' own detail, not the TMDB page",
                    detail.title === "Metropolis" && detail.state === "ready"
                        && detail.kind === "movie",
                    detail.title + " / " + detail.state + " / " + detail.kind),
                check("the film's cover, title and actions share one boxed hero tile",
                    detail.heroCover && detail.heroTitle && detail.heroWatch
                        && detail.heroTiles === 1,
                    detail.heroCover + " / " + detail.heroTitle + " / "
                        + detail.heroWatch + " / " + detail.heroTiles + " tile"),
                check("the detail hero paints the row's cached poster, not a monogram",
                    detail.heroPoster === 1 && detail.heroCoverFit === "cover",
                    detail.heroPoster + " poster / fit " + detail.heroCoverFit),
                check("the detail lists every video in the folder and starts on the recorded one",
                    detail.options.length === 2
                        && detail.selected === "C:/Films/Metropolis/metropolis.mkv"
                        && detail.current === "metropolis.mkv"
                        && detail.progress === "31:00 of 2:33:00",
                    detail.options.join(", ") + " / " + detail.current
                        + " / " + detail.progress),
                check("the player waits for the local server in the preview",
                    detail.watchDisabled === true, detail.watchDisabled),
                check("picking another video points the player at it",
                    picked.value === "C:/Films/Metropolis/extras/restoration.mp4"
                        && picked.current === "restoration.mp4",
                    picked.value + " / " + picked.current),
                check("the watch rail flows beside the player, not inside a sticky scroller",
                    rail.display === "flex" && rail.position === "static"
                        && rail.overflow === "visible" && rail.boxes === 4,
                    rail.display + " / " + rail.position + " / " + rail.overflow
                        + " / " + rail.boxes + " tiles"),
                check("rail tiles keep their own height and never overlap",
                    rail.overlaps === false, rail.overlaps),
                check("a series opens as a watch page with its player already in place",
                    series.kind === "series" && series.player === true
                        && series.playerState === "open",
                    series.kind + " / player " + series.player
                        + " / state " + series.playerState),
                check("the episode rail lists the folder in natural order",
                    series.episodes.join("|")
                        === "C:/Films/Andor/Episode 1.mp4|C:/Films/Andor/Episode 2.mp4"
                            + "|C:/Films/Andor/Episode 10.mp4"
                        && series.selected === "Episode 1",
                    series.episodes.join(", ") + " / " + series.selected),
                check("the movie / TV series toggle reads the row's layout",
                    series.toggle === "false,true", series.toggle),
                check("a series keeps its records below the rail",
                    series.facts === 3, series.facts),
                check("the episode rail fills the whole watch column, not just the player",
                    seriesFrame.rail === seriesFrame.column
                        && seriesFrame.column > seriesFrame.wrap,
                    seriesFrame.rail + " / player " + seriesFrame.wrap
                        + " / column " + seriesFrame.column
                        + " / var '" + seriesFrame.railVar + "'"),
                check("the episode list scrolls inside the fixed rail",
                    seriesFrame.list === "auto" && seriesFrame.railBox === "hidden",
                    seriesFrame.list + " / " + seriesFrame.railBox),
                check("the series header sits in a panel tile like the records",
                    seriesFrame.header && seriesFrame.headerBox,
                    seriesFrame.header + " / " + seriesFrame.headerBox),
                check("picking an episode points the player and the records at it",
                    episode.selected === "Episode 2" && episode.current === "Episode 2"
                        && episode.order === "Episode 2 of 3",
                    episode.selected + " / " + episode.current + " / " + episode.order),
                check("dragging an episode reorders the rail and keeps the selection",
                    dragStart.ok && dragStart.grips === 3 && dragStart.draggable
                        && reordered.episodes.join("|") === "Episode 10|Episode 1|Episode 2"
                        && reordered.ordinals.join(",") === "1,2,3"
                        && reordered.selected === "Episode 2",
                    JSON.stringify(dragStart) + " / " + reordered.episodes.join(", ")
                        + " / " + reordered.ordinals.join(",") + " / " + reordered.selected),
                check("every episode in the rail carries a remove button",
                    removeButtons.length === 3
                        && removeButtons.every((row) => row.button
                            && row.label === "Remove " + row.title + " from Andor"),
                    JSON.stringify(removeButtons)),
                check("removing an episode renumbers the rail and the file stays",
                    afterRemove.episodes.join("|") === "Episode 1|Episode 2"
                        && afterRemove.selected === "Episode 2"
                        && afterRemove.ordinals.join(",") === "1,2",
                    afterRemove.episodes.join(", ") + " / " + afterRemove.selected
                        + " / " + afterRemove.ordinals.join(",")),
                check("removing the selected episode moves the row to the one that takes its place",
                    afterSelectedRemove.selected === "Episode 1"
                        && afterSelectedRemove.current === "Episode 1",
                    afterSelectedRemove.selected + " / " + afterSelectedRemove.current),
                check("a nav lane leaves the open movie and shows its shelf",
                    lane.heading === "Watching now" && lane.active === "Watching"
                        && lane.cards === "folder:C:/Films/Metropolis",
                    lane.heading + " / " + lane.active + " / " + lane.cards),
                check("removing a row drops it from the index", removed === 3, removed),
                check("Escape returns to the browse grid",
                    closed.hidden && closed.browse, closed.hidden + " / " + closed.browse),
                check("My Movies adds no horizontal overflow", opened.overflow === 0, opened.overflow)
            ].concat(heroShape);
        }
    },
    myMusicSkinTest("starry"),
    myMusicSkinTest("liquidneon"),
    myMusicSkinTest("darkplatinum"),
    altSkinTest("starryalt", "Starry Night Alt", "starry-alt.svg"),
    altSkinTest("liquidneonalt", "Liquid Neon Alt", "liquidneon-alt.svg"),
    altSkinTest("darkplatinumalt", "Dark Platinum Alt", "darkplatinum-alt.svg"),
    {
        name: "theme: an unknown stored id falls back to Starry Night",
        path: "/movie-page/index.html?theme=vaporwave",
        run: async (page) => {
            await page.settle();
            const d = JSON.parse(await page.evaluate(`JSON.stringify({
                theme: document.documentElement.dataset.theme,
                skin: document.getElementById("themeSkin").getAttribute("href")
            })`));

            return [
                check("an unknown id reads as the default skin",
                    d.theme === "starry" && d.skin === "theme-starry.css",
                    d.theme + " / " + d.skin)
            ];
        }
    },
    ...THEME_IDS.map(hoverTest),
    {
        name: "responsive: one grid ladder serves every width",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();

            // [viewport width, expected columns] — base.css owns the ladder.
            const LADDER = [[1280, 5], [1180, 4], [1000, 4], [900, 3], [800, 3], [768, 2], [600, 2]];
            const rows = [];
            for (const [width, columns] of LADDER) {
                const m = await measureGrid(page, width);
                rows.push({ expected: columns, ...m });
            }

            // Every card shape must survive both ends of the ladder, not only
            // movies: the book meta ("Author · N pages") is a prose phrase and
            // the music subtitle is nowrap, so they stress the tightest column
            // count differently.
            const forms = [];
            for (const form of ["game", "music", "book"]) {
                await page.selectForm(form);
                const wide = await measureGrid(page, 1280);
                const narrow = await measureGrid(page, 600);
                forms.push({ form: form, wide: wide, narrow: narrow });
            }
            await page.resetViewport();

            const squeezed = rows.filter((r) => r.cardWidth < 150).map((r) => r.vw + "→" + r.cardWidth);
            const escaping = rows.filter((r) => r.escaping > 0 || r.gridOverflow > 0 || r.pageOverflow > 0);

            const clean = (m) => m.escaping === 0 && m.gridOverflow === 0 && m.pageOverflow === 0;

            return rows.map((r) => check(
                r.vw + "px shows " + r.expected + " columns",
                r.columns === r.expected,
                r.columns + " columns / card " + r.cardWidth + "px"))
                .concat([
                    check("every step keeps a readable card", squeezed.length === 0,
                        squeezed.length ? squeezed.join(", ") : rows.map((r) => r.cardWidth).join(", ")),
                    check("no card text escapes at any width", escaping.length === 0,
                        escaping.length
                            ? escaping.map((r) => r.vw + "px escape=" + r.escaping
                                + " grid=" + r.gridOverflow + " page=" + r.pageOverflow).join("; ")
                            : rows.map((r) => r.cardWidth).join(", "))
                ])
                .concat(forms.map((f) => check(
                    "the " + f.form + " cards fit five columns and two",
                    f.wide.columns === 5 && f.narrow.columns === 2 && clean(f.wide) && clean(f.narrow),
                    f.wide.columns + " cols/" + f.wide.escaping + " escape → "
                        + f.narrow.columns + " cols/" + f.narrow.escaping + " escape")));
        }
    },
    {
        name: "responsive: the neon skin reflows exactly like Starry Night",
        path: "/movie-page/index.html?theme=liquidneon",
        run: async (page) => {
            await page.settle();
            const widths = [1280, 1180, 1000, 900, 800, 768, 600];
            const columns = [];
            const widths_ = [];
            for (const width of widths) {
                const m = await measureGrid(page, width);
                columns.push(m.columns);
                widths_.push(m.cardWidth);
            }
            await page.resetViewport();

            return [
                check("the shared ladder is the only ladder",
                    columns.join(" ") === "5 4 4 3 3 2 2",
                    columns.join(" ")),
                check("neon cards are never squeezed below the default skin's floor",
                    Math.min(...widths_) >= 150, widths_.join(", "))
            ];
        }
    },
    {
        name: "create: the page and picker hide their scrollbars, other views keep theirs",
        path: "/movie-page/index.html",
        run: async (page) => {
            await page.settle();
            const before = JSON.parse(await page.evaluate(`JSON.stringify({
                root: getComputedStyle(document.documentElement).scrollbarWidth
            })`));

            // The Create page carries both of the bars that used to show: the
            // document's own and the inner saved-works picker's.
            await page.evaluate(
                `document.querySelector('#sidebarNav [data-nav="create"]').click(); true`);
            await page.waitFor(
                `!document.getElementById("createView").classList.contains("hidden")`);
            await page.waitFor(
                `document.querySelectorAll("#createView .cg-seedgrid.is-scroll .cg-seed").length > 0`);

            const create = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const grid = document.querySelector("#createView .cg-seedgrid.is-scroll");
                return {
                    htmlClass: document.documentElement.classList.contains("create-view-open"),
                    root: getComputedStyle(document.documentElement).scrollbarWidth,
                    body: getComputedStyle(document.body).scrollbarWidth,
                    sidebar: getComputedStyle(document.getElementById("sidebarNav")).scrollbarWidth,
                    picker: getComputedStyle(grid).scrollbarWidth,
                    pickerOverflows: grid.scrollHeight > grid.clientHeight
                };
            })())`));

            const scrolled = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                window.scrollTo(0, 240);
                const grid = document.querySelector("#createView .cg-seedgrid.is-scroll");
                grid.scrollTop = 500;
                return { page: window.scrollY, picker: grid.scrollTop };
            })())`));

            // Leaving Create gives every bar back.
            await page.evaluate(
                `document.querySelector('#sidebarNav [data-domain="movie"]').click(); true`);
            await page.waitFor(
                `document.getElementById("createView") === null
                    && !document.getElementById("browseView").classList.contains("hidden")`);
            const after = JSON.parse(await page.evaluate(`JSON.stringify({
                htmlClass: document.documentElement.classList.contains("create-view-open"),
                root: getComputedStyle(document.documentElement).scrollbarWidth
            })`));

            return [
                check("other views keep the page scrollbar", before.root === "auto",
                    before.root),
                check("Create marks <html> scroll-bar-free", create.htmlClass,
                    create.htmlClass),
                check("Create's document paints no scrollbar",
                    create.root === "none" && create.body === "none",
                    create.root + " / " + create.body),
                check("Create's sidebar and picker paint no scrollbar",
                    create.sidebar === "none" && create.picker === "none",
                    create.sidebar + " / " + create.picker),
                check("Create still scrolls with its bars hidden",
                    scrolled.page > 0 && (!create.pickerOverflows || scrolled.picker > 0),
                    scrolled.page + " / " + create.pickerOverflows + " / " + scrolled.picker),
                check("leaving Create restores the page scrollbar",
                    !after.htmlClass && after.root === "auto",
                    after.htmlClass + " / " + after.root)
            ];
        }
    }
];

// -------------------------------------------------------------------- runner

async function run() {
    const browserInfo = findBrowser();
    const server = await startPreviewServer({ port: 0, pageDir: PAGE_DIR_ARG });
    let browser = null;

    const results = [];
    let failures = 0;

    console.log("VanGogh UI checks");
    console.log("  browser: " + path.basename(browserInfo.binary));
    console.log("  server:  " + server.url);
    console.log("");

    try {
        browser = await launchBrowser(browserInfo);

        for (const test of TESTS) {
            const page = await Page.open(browser, server.url + test.path);
            process.stdout.write(test.name + "\n");

            let assertions = [];
            try {
                await page.boot();
                assertions = await test.run(page);
            } catch (err) {
                assertions = [check("test crashed: " + err.message, false)];
            }

            if (VERBOSE) {
                const stats = await page.stats().catch(() => null);
                if (stats) {
                    console.log("    · " + JSON.stringify(stats));
                }
            }

            // Page-level console errors count once per test, not per assertion.
            if (page.errors.length > 0) {
                assertions.push(check("no console errors", false, page.errors.slice(0, 3).join(" | ")));
            }

            assertions.forEach((assertion) => {
                console.log("    " + (assertion.ok ? "✓" : "✗") + " " + assertion.label +
                    (assertion.ok || assertion.detail === "" ? "" : "  → " + assertion.detail));
                results.push(assertion);
                if (!assertion.ok) {
                    failures++;
                }
            });

            await page.close();
            console.log("");
        }
    } finally {
        await stopBrowser(browser);
        await server.close();
    }

    const passed = results.length - failures;
    if (failures === 0) {
        console.log(passed + " checks passed.");
    } else {
        console.log(failures + " of " + results.length + " checks FAILED (" + passed + " passed).");
    }

    return failures === 0 ? 0 : 1;
}

run().then((code) => {
    process.exit(code);
}).catch((err) => {
    console.error("check run failed: " + err.message);
    process.exit(1);
});
