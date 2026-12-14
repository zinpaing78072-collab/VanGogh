---
title: "Top bar — what ships on each screen"
date: 2026-12-14
project: "[[VanGogh]]"
tags: [shell, header, navigation, themes]
status: current
---

# Top bar — what ships on each screen

Current state only: which top-bar components render where. It records today's
split, not a plan.

VanGogh has one shared header, and eight screens replace it with chrome of their
own. That split decides what sits in the top-right corner of any page.

## The shared header

`frontend/src/components/shell/Header.tsx`, mounted by `App.tsx` for every view
except the eight in the next section. Sticky (`top: 0`, `z-index: 100`), frosted
through role tokens, so themes may offset it (`docs/themes.md`).

Three clusters, left to right:

| Cluster | Selector | Contents | Behaviour |
|---|---|---|---|
| Search | `.search-bar` | `#searchInput`, `#aiToggle`, `#surpriseBtn`, `#searchBtn` | The input is uncontrolled so the preview harness can set and submit in one task. On Home a submit fills the four rails and a blank submit restores the cached set; on a form it runs `loadContent`. |
| Profile | `.profile-bar` | `#profileBack`, `#editProfile` | `display: none` until `view === "profile"` adds `profile-mode`. The search bar hides instead; the input stays mounted so typed text survives. |
| Quick actions | `.quick-actions` | `#backdropBtn` (`BackdropControls`), notifications, `#profileBtn` | The only place brightness/blur, notifications and Profile appear. The notifications bell is inert (`aria-disabled`) today. |

There is no wordmark in the shared header: the sidebar carries the brand.

## Screens that own the column

`App.tsx` renders `<Header>` only when `view` is not one of `mymusic`,
`mygames`, `searches`, `searchset`, `create`, `projects`, `project`, `artifact`.

| View | What stands in for the header | Search box | Quick actions |
|---|---|---|---|
| `mymusic` | `.topbar` — brand only once the rail collapses, `.topnav` library tabs, `.topbar-actions` (add music, notification popover, account menu with Settings and Clear local library) | no | no; its own icons only |
| `mygames` | `.mg-topbar` — kicker, title, sub, Add a folder | no | no |
| `searches` | `.searches-head` — eyebrow, title, count, lede | none by design (`docs/my-searches.md`) | no |
| `searchset` | `#backToSearches`, then `.searches-head` with the name, rerun query, saved counts and Update results | no | no |
| `create` | `cg-workspace` (seed rail, run panel, concept doc) plus `cg-page-tools` with Projects | no | no |
| `projects` | `.cg-projects-head` and `.cg-rootbar` (the concept folder control) | no | no |
| `project` | `.cg-toprow` back to Projects, then the concept head | no | no |
| `artifact` | `cg-doc-head` inside the concept document | no | no |

Views that keep the shared header: `home`, `browse`, `detail` (all four forms),
`lists`, `favorites`, `collection`, `settings`, `profile`.

## Present on every screen

- The sidebar (`components/shell/Sidebar.tsx`), which collapses below 900px.
- `FloatingPlayer` (`components/mymusic/FloatingPlayer.tsx`), fixed and floating over
  every view once My Music has a track; it belongs to My Music wherever it is shown.
- The backdrop stack: `.backdrop` holding `.sky`, and `.veil`, behind every view.
- `CreateDiscardDialog` and `ConceptFolderDialog`, both always mounted.

## What that means today

- The backdrop sun exists only where the shared header renders. On the eight
  replacement screens brightness and blur are reachable only by navigating back;
  Settings lists theme chips but not the two sliders.
- Notifications exist twice with different status: an inert bell in the shared
  header, a working popover in My Music's top bar.
- The shared header's box is the only app-wide query and the only route to
  Home's four-rail search. My Music's own `type="search"` field filters its local
  library; Create's fields are document editors, not search.
- My Music's account menu is the only in-page Settings entry outside the sidebar.

## Source anchors

- `frontend/src/app/App.tsx` — the view condition that hides the header.
- `frontend/src/components/shell/Header.tsx` — the three clusters.
- `frontend/src/components/shell/BackdropControls.tsx` — the backdrop popover.
- `frontend/src/styles/base.css` — `.app-header`, `.search-bar`, `.profile-bar`,
  `.quick-actions`, `.backdrop-control`.
- `frontend/src/components/mymusic/MyMusicView.tsx` — `.topbar`.
- `frontend/src/components/mygames/MyGamesView.tsx` — `.mg-topbar`.
- `frontend/src/components/searches/MySearchesView.tsx`,
  `SavedSearchView.tsx` — `.searches-head`.
- `frontend/src/components/create/` — `cg-*` page chrome.
