# Themes

The app ships three base skins — **Starry Night** (default), **Liquid Neon**,
**Dark Platinum** — plus a vector alt of each, and a theme is a CSS file, not a
mode in the code.

## The files

- `frontend/src/styles/base.css` — structure, geometry, skeletons, focus rings,
  reduced motion, **and the role tokens' default values** (Starry Night's). The
  column ladder lives here too.
- `frontend/public/theme-<id>.css` — one per skin: role-token overrides, the
  shape rules that differ, and any decorations. Copied verbatim to the page root,
  so it stays a separate swappable file.
- `frontend/src/styles/*-detail.css`, `settings.css`, `profile.css`,
  `library.css` — layout only, role tokens only, no palette literals.

`main.tsx` imports the `src/styles/` sheets once, so Vite emits a single bundle
stylesheet. The built `index.html` loads the theme sheet **last** (the
`themeLast()` Vite plugin moves `#themeSkin` back after Vite's own link), so last
wins the cascade and a theme never needs `!important`. `<html data-theme="starry">`
mirrors the loaded sheet — a marker for scripts and tests, not a selector prefix.

## The token contract

Everything outside a theme file references **role tokens** only. They are all
declared in `base.css :root` (backgrounds, panels, accent + tints, muted tints,
text scale, `--border`, `--focus`, `--blur-glass`, `--radius`, `--mono`, …) — read
that block for the current list. Two rules follow from it:

- A theme overrides the roles it changes and declares its own private palette
  *inside its own file* (Liquid Neon keeps `--neon-pink` there for that reason).
  Private names must never leak into a shared sheet: `var(--undefined)` does not
  fall back, it invalidates the declaration.
- `base.css` declares Starry defaults for every role, so a missing or broken
  theme link still paints a coherent page.

## What a theme sheet may change

1. **Role tokens** — the palette.
2. **Rules whose shape differs** — type scale, radii, letter-spacing, uppercase,
   backdrop treatment, the `.sky` / `.veil` layers, the header offsets.
3. **Decorations base never had** — HUD corners, glows, scanlines.

CSS has no per-property reset, so a theme that wants a base shadow or gradient
gone must say so (`box-shadow: none`, `background-image: none`). Every droplet of
Liquid Neon's flat look is one of those explicit null-outs — keep that invariant,
or a stray gold glow reappears in the neon skin.

## Adding a theme

1. **Write `theme-<id>.css`** in `frontend/public/`. The id is lowercase
   alphanumerics (`^[a-z][a-z0-9]*$`, asserted by `ThemeConfigTest`); the filename
   *is* the mapping. Start from `:root { … }`, add only the shape rules that
   differ, ship a backdrop beside it if there is one.
2. **Add one row to `ThemeConfig.KNOWN`** (`src/main/java/vangogh/theme/`):
   `new Choice("<id>", "Display Name")`. That list is the only registry — the
   Settings chips render from the `loadTheme` reply, so the React app knows no
   theme exists.
3. **One more row in `preview/mock-krema.js` `THEMES`** (it mirrors `KNOWN`).
   `preview/check.js` discovers every `theme-*.css` and runs the composited-hover
   contract against it, so there is no hover test to add; add assertions only for
   values the skin pins.
4. **Nothing else.** No component or controller edit. `npm run build` copies the
   sheet into the committed page; `mvn test` + `npm run verify` prove it.

## How switching works

`frontend/src/theme/theme.ts` is the one module that knows a theme exists: it
moves `html[data-theme]` and the `#themeSkin` href, and paints the chips from the
backend reply. Clicking a chip applies **and** saves immediately — a theme is not
form state, so there is no Save button and Escape leaves it in place; a failed
save reverts the repaint and shows the message under the chips. Persistence is
`~/.van-gogh/theme.conf` (`theme = liquidneon`), written by `ThemeConfig` with
the same atomic replace as `llm.conf` — deliberately not `localStorage`, because
the config dir is already the single source of truth and survives a webview cache
clear. `main.tsx` awaits `initTheme()` before the first render, so the saved skin
lands while the grid still shows skeletons.

## Backdrop tuning

The header's sun toggle opens two sliders — brightness and blur — that apply to
the background artwork only. `App` wraps the theme-painted `.sky` in a
`.backdrop` wrapper and `base.css` gives that wrapper the filter
(`brightness(var(--backdrop-brightness)) blur(var(--backdrop-blur))`). A theme's
own `.sky` filter composes inside it, so Dark Platinum's resting grade survives,
and no card ever carries a filter or a tween.

Each skin keeps its own pair:

- `frontend/src/theme/theme.ts` holds the live map, paints the two custom
  properties on `<html>`, and re-applies them from `applyTheme`.
- `BackdropConfig` stores only the adjusted themes in
  `~/.van-gogh/backdrop.conf` (`liquidneon = 1.0, 4.0`), separately from
  `theme.conf`, so switching skins never wipes another skin's tuning. Values are
  clamped (brightness 0.5–1.5, blur 0–16 px) on both sides of the bridge.
- `saveBackdrop` rides on `ThemeController`; its reply carries every theme's
  tuning, the same way a theme reply carries the whole chip list.

A new theme needs nothing here: an untuned skin reads `1` / `0` and looks
exactly as authored.

## Traps

- **A hover state is a transition contract.** Every property a theme adds to a
  hover rule belongs in the base rule's `transition` list too, or it snaps while
  the rest eases — the tell that made Liquid Neon and Dark Platinum feel rougher
  than Starry Night (card tint and artwork grade, nav icon colour, icon-button
  gradient, card-title gradient). `background-image` and gradient swaps cannot
  tween: use a colour, or a `filter` that stays put. A theme's
  `prefers-reduced-motion` block must also reset its own card transitions,
  because the theme sheet loads after base and outranks base's media block.
- **Every skin hovers the same way.** Base owns the card hover; Starry uses it
  untouched. The contract: the card eases `transform` (lift) and `border-color`
  (edge), the poster eases `transform` (scale), the title eases `color`, and the
  shadow changes in one paint because it is not in the transition list. A theme
  adds no hover motion of its own — no brightening tint, lit brackets or subtitle
  colour change. A theme's identity is its resting look.
- **Only ease what the compositor can carry.** A `filter` tween re-rasterizes the
  whole poster; a `box-shadow` tween re-blurs every frame — the stutter that
  showed up after the snapping was fixed. Graded or glowing looks are *static*:
  put them in the resting rule. An `opacity` tween on a pseudo-element is not free
  either — WebKit promotes and rasters a layer on the hover's first frame,
  measured in the system webview at 90–105 ms worst frames for Liquid Neon's
  brackets against 19 ms for Starry Night's card. `npm run check:themes` fails a
  sheet that tweens `filter`/`box-shadow` on card-sized artwork or declares a
  width media query; `preview/check.js` moves a real pointer over a card in every
  skin and fails if `filter`/`box-shadow` runs or if a skin animates anything
  Starry Night does not.
- **A theme change is two resets, not one.** The new sheet loads asynchronously
  and the controls transition their colours, so a read of computed styles right
  after a swap sees the *old* skin. `preview/check.js` waits for the new sheet in
  `document.styleSheets` and lets the 0.2 s fade finish. Tests that skip this are
  flaky, not wrong about the feature.
- **Header offsets are theme-owned, not base-owned.** Each skin places the Search
  button and the AI toggle; sharing the numbers makes the toggle overlap the
  button in Liquid Neon. The harness asserts the boxes do not overlap per skin.
- **Breakpoints belong to the grid, not the skin.** The column ladder lives once
  at the end of `base.css` — 5 columns, 4 at `1180px`, 3 at `900px`, 2 at `768px`.
  A theme decorates, it never reflows; a `@media` rule changing `.card-grid` in a
  `theme-*.css` is the bug this replaced. The `900px` step is tied to
  `hooks/useNarrowSidebar.ts` (`NARROW_WIDTH = 900`): change one and the other
  must move, or the ladder steps in a visible seam. Theme `prefers-reduced-motion`
  queries are decoration, not layout, and stay per-skin.
- **Card meta is `nowrap` for tokens, wrapping for prose.** `.card-meta-item`
  stays whole (`2010`, `Science Fiction`, `★ 8.5`) so a label never breaks
  mid-word; the book card overrides it to `normal`, because its meta is
  `Author · N pages` and an author name has no length limit.
