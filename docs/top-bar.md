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

There is one shared header, drawn at three widths. My Music, My Games and My
Books replace it with a bar of their own.

## The shared header

`frontend/src/components/shell/Header.tsx`, mounted by `App.tsx` for every view
except `mymusic`, `mygames` and `mybooks`. Sticky (`top: 0`, `z-index: 100`), frosted
through
role tokens, so themes may offset it (`docs/themes.md`).

What it renders is chosen from the view:

| Width | Views | Search box | AI | Surprise | Quick actions |
|---|---|---|---|---|---|
| Full query row | `home`, `browse`, `detail`, `profile` | yes | yes | yes | yes |
| Library bar | `lists`, `favorites`, `collection`, `searches`, `searchset` | yes | no | no | yes |
| Actions only | `settings`, `create`, `projects`, `project`, `artifact` | no | no | no | yes |

`profile` gets the full row but `.profile-mode` hides it and shows the Back /
Edit Profile pair instead; the input stays mounted so typed text survives.

`AI` and `Surprise` act on a form's results, which is why a library page keeps
the box and drops them. On an actions-only screen `.app-header.no-search` lays
the quick actions against the right edge, where the eye already looks for them.

The clusters:

| Cluster | Selector | Contents |
|---|---|---|
| Search | `.search-bar` | `#searchInput`, `#aiToggle`, `#surpriseBtn`, `#searchBtn` |
| Profile | `.profile-bar` | `#profileBack`, `#editProfile` — `display: none` until `profile-mode` |
| Quick actions | `.quick-actions` | `#backdropBtn` (`BackdropControls`), notifications, `#profileBtn` |

The input is uncontrolled so the preview harness can set and submit in one task.
On Home a submit fills the four rails and a blank submit restores the cached set;
on any other screen it runs `loadContent` for the active form, which switches to
that form's `browse` view. There is no wordmark in the header: the sidebar
carries the brand.

## Screens that own the bar

| View | What stands in for the header | Search box | Quick actions |
|---|---|---|---|
| `mymusic` | `.topbar` — brand only once the rail collapses, `.topnav` library tabs, `.topbar-actions` (add music, notification popover, account menu with Settings and Clear local library) | no | no; its own icons only |
| `mygames`, `mybooks` | `.library-bar` (`LibraryNavBar`) — lane tabs with counts, add popover, notes, account menu; stays above an open item | no | no |

## Present on every screen

- The sidebar (`components/shell/Sidebar.tsx`), which collapses below 900px.
- `FloatingPlayer` (`components/mymusic/FloatingPlayer.tsx`), fixed and floating over
  every view once My Music has a track; it belongs to My Music wherever it is shown.
- The backdrop stack: `.backdrop` holding `.sky`, and `.veil`, behind every view.
- `CreateDiscardDialog` and `ConceptFolderDialog`, both always mounted.

## What that means today

- The backdrop sun, notifications and Profile exist everywhere except My Music,
  My Games and My Books, which carry their own top bars.
- Notifications exist twice with different status: an inert bell in the shared
  header, a working popover in My Music's top bar.
- The shared header's box is the only app-wide query and the only route to
  Home's four-rail search; from a library page it takes the active form's
  `browse` view. My Music's own `type="search"` field filters its local library;
  Create's fields are document editors, not search.
- Settings and Create show the quick actions with nothing to search: their
  content is settings and documents, not query results.

## Source anchors

- `frontend/src/app/App.tsx` — mounts the header everywhere except My Music,
  My Games and My Books.
- `frontend/src/components/shell/Header.tsx` — `searchMode` and the three widths.
- `frontend/src/components/shell/BackdropControls.tsx` — the backdrop popover.
- `frontend/src/styles/base.css` — `.app-header`, `.app-header.no-search`,
  `.search-bar`, `.profile-bar`, `.quick-actions`, `.backdrop-control`.
- `frontend/src/components/mymusic/MyMusicView.tsx` — `.topbar`.
- `frontend/src/components/shell/LibraryNavBar.tsx` — used by My Games and
  My Books.
- `frontend/src/components/searches/MySearchesView.tsx`,
  `SavedSearchView.tsx` — `.searches-head`.
- `frontend/src/components/create/` — `cg-*` page chrome.
