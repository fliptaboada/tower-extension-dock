# Dock

One rail of every renderer the tower serves, beside a stage that holds them, with the tower's own rail entries
(Floors, Messages) above them, shelf pages pinned below and, in Tower.app, its browser tabs below those.

It is an extension of [the tower](https://github.com/RegiByte/the-tower), version 2.116 or later. The tower's
[guide to extending it](https://github.com/RegiByte/the-tower/blob/main/docs/extending.md) explains the terms below.

| Light | Dark |
| --- | --- |
| ![The dock showing the tower page](shots/dock-light.png) | ![The dock showing the tower page](shots/dock-dark.png) |

## Add it

Clone it anywhere outside the tower's checkout, at its latest release:

```sh
git clone --branch v0.5.0 https://github.com/fliptaboada/tower-extension-dock.git
```

Then add it to the tower's config (`~/.tower/config.json`) by the clone's absolute path, and make it the page `/`
opens:

```json
{
  "extensions": { "dock": { "path": "/abs/path/to/tower-extension-dock" } },
  "renderer": "dock"
}
```

It is served at `/r/dock/` either way. The tower picks it up without a restart. It has no dependencies and nothing
to build.

To update, check out a newer tag in the clone (`git fetch --tags && git checkout v<version>`), then
`tower extensions restart dock`.

## How it works

Each renderer opens in a frame of its own,
at the tower's origin as it runs opened alone. For now only the one shown runs: showing another closes its frame,
since each renderer holds its own connections to the tower and several at once exhaust what the browser allows one
origin. A renderer opens again at its own hash as you left it (the worker or view it showed); its scroll and
anything else it held in memory start afresh, and a pinned page reloads.

The frames are same-origin on purpose. A view's document frame (a markdown or text tab) inherits its renderer's
sandbox, and the view draws by reaching into it: at an opaque origin that frame is unreachable and the tab stays blank
(decision `markdown-safe`). A renderer is code the config installs and already runs at this origin at `/r/<name>/`, so
this gives it nothing it lacks there; what it gives up is the dock's isolation from a renderer, which could reach the
dock's page. Shelf pages, which the tower page frames itself, stay at an opaque origin.

It uses the Lobby renderer's tokens. The rail is its own chrome, a step deeper than any renderer's background and
edged by a hairline; the stage is flush, so each renderer draws its own window inside it.

## The tower's rail

Since its 2.114 page, the tower draws a rail of its own, `<tower-rail>`: Floors, then each view that asks for the rail
(`board.rail`, such as Messages), then every renderer listed. A renderer that hosts it (the tower page, the Lobby)
draws it beside its sidebar, and inside the dock it would draw it too, as a second rail beside the dock's: a frame at
the tower's origin isn't `tower.framed`. So the dock draws that rail itself and hides the framed one.

- **One rail.** Every renderer the dock frames gets a style that hides its `<tower-rail>` and gives its column back
  (`--rail-w: 0`), put in as soon as its document begins, so the second rail never shows. The hidden rail stays in the
  page: it keeps each entry's place in the host, and draws the counts the dock reads.
- **Its entries, first on the dock's rail.** Floors and each rail view, as the host lists them (its layout's `order` and
  `hidden` for `board.rail`, the config's and yours included), each with its icon, Floors with its count. The host is the home
  renderer when it hosts the rail (the Lobby, the tower page), else the one the tower picks (`railHost`); its own mark
  leaves the rail, since Floors stands for it, and it still opens at `#<host>`.
- **Clicking one** shows the host at the place that entry was left, else where it opens: Floors the skyline, Messages its
  home. The one open is marked as the host's own rail marks it, from the host's address.
- **The sidebar's toggle** that lived in the hidden rail's foot is at the foot of the dock's rail, above the **+**,
  while the renderer shown has one: it presses that toggle, and is lit while the sidebar is out. Under 900px of the
  page's own width (a window under about 960px beside the dock's rail) the page hides its sidebar and opens it as a
  drawer, closed again as anything opens there: this brings it back. Clicking the rail entry already open does the same,
  as the tower's rail does (its `reselect`).
- **Floors' count.** Who waits on you, as the Waiting on you section counts them: the board's (`tower/waiting`), less
  the waits you dismissed, which the board alone still counts. While the host is shown it takes the colour its rail
  draws (the Lobby's takes the tone of what waits). A rail view carries none: Messages
  tells its count only to its host while mounted, so on the dock it would come and go.
- **Icons.** A renderer with an icon of its own (renderer.json's `icon`, since 2.115: The Week, Tower 3D, the Lobby)
  shows it in place of its initials, and its `title` names it. `marks` still sets initials or a colour over either.
- **Listed as the tower lists.** A renderer left out of the tower's lists (`listed: false`, as the doc renderer) or made
  for a phone is left off the rail, unless `order` names it. The dock itself is `listed: false`, so the tower page's and
  the Lobby's rails don't offer it, and a renderer framed in the dock can't frame a second dock. `/` and `/r/dock/`
  open it as before.

## Use it

- Click a mark, or press ⌃1…⌃9, to show a renderer or a rail entry (⌃1 is Floors). Hovering or focusing a mark shows its name and chord at once.
  A pill on the window's edge marks the one shown.
- The **+** at the foot of the rail pins a shelf page (see [Pins](#pins)). In Tower.app it also opens a new browser
  tab, and pins or unpins one (see [Browser tabs](#browser-tabs)).
- The puzzle piece at the foot of the rail lists every extension with its state and problems, as the tower page's
  sidebar does (`/lib/extensions-panel.js`), and carries a dot while one isn't running. A row, or "Open the full
  panel", shows the Extensions view in the renderer that hosts views.

  | Light | Dark |
  | --- | --- |
  | ![The rail's extensions list](shots/extensions-light.png) | ![The rail's extensions list](shots/extensions-dark.png) |

- The gear below it shows the config's path and opens it in your editor or in Finder, as the tower
  page's sidebar does (the `edit` and `reveal` verbs).
- The address is `#<renderer>`, or `#<renderer>/<its own hash>`, kept on the hash of the renderer shown as it moves
  (a worker selected in it), so a reload lands on the same renderer, where it was.
- A renderer moves within its own frame, as it does opened alone: the palette or a link to a worker in the tower
  page opens it there.

## Pins

Shelf entries, from any floor's shelf, pinned to the rail below the renderers, past a divider, as circles. The **+**
lists every floor's shelf; ticking an entry pins it and unticking unpins it, written to `pins` in the settings below
through the config verbs. A pin names its entry by floor and label, so reordering a shelf doesn't move it; an entry
renamed or removed leaves its pin greyed, its tooltip saying what it looked for.

How each kind opens, as the tower page's shelf view opens it:

| Kind | Opens |
|---|---|
| `html`, an item that isn't markdown, `renderer` | in a frame of the dock's at an opaque origin with the relay: the page reads the board and the API through the dock, and its moves of the tower's view (a worker, a place) land in the renderer that hosts views |
| `url` | in a frame of the dock's, as it is, told the scheme |
| `md`, a markdown item | in the shelf view of the renderer that hosts views, where markdown is drawn |
| `link` | in a tab of its own; an arrow on the pin says so |

**Changed since you last looked.** The dock follows each pinned file through the tower's version stream
(`tower.versions`): an `html` entry's page, an item's file, each file of a markdown glob as listed when the dock began
following it. When you last opened each pin is kept in `tower.store` (`dock.seen`), in your browser. A pin whose file
changed since then carries a blue dot, never a count, and its tooltip says when; opening it clears the dot. A pin first
followed counts its files as seen, so pinning marks nothing. The pinned page shown when its file changes is loaded
again in place, and a word over the stage says so. A `url`, a `link` or a `renderer` has no file to follow.

A routine that keeps a page fresh is a policy whose prompt rewrites one file in place (a repo's `html` entry, or a
kept item edited in place): a new file on each run would be a new entry, and no pin follows it.

## Browser tabs

In Tower.app, its browser tabs are on the rail below the pins, past another divider, as squares drawn in outline: the
pinned ones first, in the settings' order, then every other tab open, in the order they were opened. The tabs are the
app's, each a web view on a persistent profile, so a login lasts across launches; the dock draws their marks, and in
the stage the tab shown, its toolbar (back, forward, reload, the address) above a box the app lays the page over
(`/lib/browser-tab.js`). In a browser tab, with no app to hold them, none of this shows.

| Light | Dark |
| --- | --- |
| ![The rail's tabs and the + menu](shots/tabs-light.png) | ![The rail's tabs and the + menu](shots/tabs-dark.png) |

- **New browser tab**, at the top of the **+** menu, opens an empty tab and shows it, its address field waiting.
  ⌘T and ⌘2 in the app do too, and a tab the tower asks the app to show comes into view the same way.
- Click a tab's mark, or press its ⌃ chord, to show it. The renderer shown before stays open behind it, so going back
  finds it as you left it: a tab holds none of the connections the frames compete for.
- A mark shows its site's icon, the site's `/favicon.ico` loaded by the dock on a white plate (most icons are drawn
  for a light tab strip), and the initials from the site's name (`news.ycombinator.com` → Yc) where there is none. Its
  outline's colour comes from the host, and its tooltip says the tab's address. A dot beside it means its tab is open, and its outline pulses while the page loads.
- Close a tab with the × at the end of its toolbar, or a middle click on its mark. The stage goes back to the renderer
  left open behind it.
- **Pin** a tab with the pin in its toolbar, or by ticking it under "Browser tabs" in the **+** menu: its address and
  title are written to `tabs` in the settings below through the config verbs, as `pins` are. A pinned tab is held by
  its URL (the app's `claim`, keyed `dock:<url>`), so the tab you pinned is closed and the pinned mark opens the same
  URL in a tab of its own, loaded again. It stays on the rail when its tab is closed, and after a restart, and opens
  its URL afresh when next shown. Unpinning leaves its tab open, a tab like any other.
- The **+** menu, and any other popover of the dock's, draws over a tab: while one is open across the tab's box, the
  box shows a picture of the page and the app hides the page, since the app lays the page over the dock's and nothing
  the dock draws could show above it.
- A tab's address is `#~<its id>`, a pinned tab's `#~<its URL, escaped>`.

Tabs a worker's showing holds (the tower's `tower/link` view) are drawn there, never on the rail. A renderer framed in
the dock uses the app's browser as it does opened alone (the tower from 383d7a56 answers every frame of the window at
its origin): the tower page's web strip lists the same tabs and opens one when clicked. A tab the app asks to show
(`show`) opens in the dock, never in the framed page too, and the renderer left open behind a dock tab is out of
layout, so its own box takes its tab off rather than laying it over the dock's.

## Settings

`extensions.dock.settings` in the config, checked by `tower config check`:

| Key | What it does |
|---|---|
| `home` | The renderer the dock opens on when its address names none. Unset: the config's `renderer` unless that is the dock, else `page`. |
| `order` | Renderers drawn first, in this order; the rest follow in the tower's order. A renderer named here is drawn even when the tower leaves it out of its lists. The rail entries above them follow the host's layout of `board.rail`. |
| `hidden` | Renderers left off the rail. A rail entry is hidden in the host's layout of `board.rail` (its Layout settings). |
| `pins` | Shelf entries pinned below the renderers, in this order: `floor` (its id) and `label`, with `initials` and `color` over the ones drawn from the label. The **+** writes it. |
| `tabs` | Tower.app's browser tabs pinned below the pins, in this order: `url` (http or https) and `label`, its name on the rail, with `initials` and `color` over the ones drawn from the label. The **+** and a tab's pin write it. |
| `marks` | By renderer name, or by rail entry id (`floors`, `comms/side`): `initials` (one to three characters), drawn in place of its icon, and `color` (any CSS colour), over the ones drawn from its name; `label`, the name its tooltip shows, over its own title or the title of the extension it came from (the core's three are Tower page, The Week and Tower 3D). Floors takes the host's colour unless given its own. |

```json
{ "extensions": { "dock": { "path": "…", "settings": {
  "order": ["page", "tower3d"],
  "hidden": ["week"],
  "pins": [{ "floor": "tower", "label": "Standup" }, { "floor": "lab", "label": "Radar", "initials": "R" }],
  "tabs": [{ "url": "https://github.com/notifications", "label": "GitHub", "initials": "GH" }],
  "marks": { "tower3d": { "initials": "3D", "color": "#7fb3c9" } }
} } } }
```

## Known edges

- A renderer that draws `<tower-rail>` and puts something of its own in the rail's foot loses it with the rail. The
  tower page and the Lobby put only the sidebar toggle there, which the entry pressed again stands for.

- A renderer in the dock doesn't know it is framed (`tower.framed` is false), so it acts as it does opened alone: a
  link to another renderer, or Tower 3D's shelf entries, open a new tab rather than showing in the dock. Pick the
  renderer on the rail instead. The fix is in the tower: a way for a same-origin frame to ask
  the page framing it to show a renderer or a place.
- A link to `/` inside a framed renderer (The Week's "← the tower") loads the tower in that frame. While the dock is
  the tower's default, the dock loaded there tells the dock framing it, which shows its home and opens that renderer
  afresh next time. With another default, that frame holds the default renderer: open the renderer again from the
  rail after hiding it, or reload.

- A tab's icon is its site's `/favicon.ico`, asked for by the dock's page, not the tab: a site that serves its icon
  only from a `<link rel="icon">` elsewhere, or only to a logged-in session, shows initials. The app doesn't list a
  page's own icon yet; when it does (`icon` on a tab), the dock draws that instead.
- The rail's tooltip is drawn by the dock, so where it reaches over a tab's page the page hides it. A tooltip is
  short-lived and drawn beside the rail, where the toolbar mostly is; the dock doesn't take a picture of the page for
  each one.

## Pictures

From the tower's checkout, `npm run tool:extension-shots -- /abs/path/to/tower-extension-dock` retakes them from
[`shots.json`](shots.json). The browser tabs' pair needs Tower.app's bridge, which that tool can't stand in for: they
were taken in headless Chrome with a stand-in for `window.webkit.messageHandlers.towerBrowser` installed before the
page's scripts, at 2× and cropped to the rail and the **+** menu.
