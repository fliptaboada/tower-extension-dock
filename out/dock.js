// The dock: a rail of every renderer the tower serves beside a stage that holds them. Each renderer opens in a frame of
// its own at the tower's origin, as it runs opened alone. For now only the one shown runs: the others' frames close
// (`close`), each renderer's hash kept so it opens again where it was.
//
// Above the renderers, the tower's own rail (`board.rail`, `/lib/layout.js`), as the renderer that hosts it would draw
// it: Floors, then each view that asks for the rail (Messages), each with its tally, each opening the host (the home
// renderer, when it hosts the rail) at the place it was left. The host's own rail, `<tower-rail>` in its frame, is
// hidden there, so one rail shows; it still keeps each entry's place, which the dock reads.
//
// Below the renderers, the pins: shelf entries the settings name by floor and label. A page is framed as the tower
// page's shelf view frames it, at an opaque origin with the relay; markdown opens in the renderer that hosts views; a
// link opens a tab. Each pinned file is followed (`tower.versions`), and a pin whose file changed since the viewer last
// opened it carries a dot; the one shown is loaded again in place.
//
// Below the pins, in Tower.app only, its browser tabs (`/lib/browser-tab.js`): the tabs the dock pinned, by URL and
// label, then every other tab open. The stage shows one in a box the app lays the tab's page over.
//
// The address is the dock's: `#<renderer>`, or `#<renderer>/<that renderer's own hash>` once the dock moved it there;
// a pin's is `#@<floor>:<label>`; a tab's `#~<its id>`, a pinned tab's `#~<its URL, escaped>`.
//
// Pure functions first, over plain data; the frames, the rail and the listeners after them.
import { declaredLayout, glyphHtml, hashOf, layoutKey, layoutOf, locationOf, railCurrent, railEntries, railHome, railHost, railPlacesKey, rendererGlyphOf, usableConfigLayout, viewGlyphOf } from '/lib/layout.js'
import { boardSubject, settingsOf } from '/lib/board.js'
import { rendererUrl, shelfKind, shelfPage, shelfSource } from '/lib/cards.js'
import { brokenExtensions, extensionsListHtml, extensionsSummary } from '/lib/extensions-panel.js'
import { ICON, panelsCss } from '/lib/view.js'
import { DISMISSED_KEY } from '/lib/viewer.js'

/** @typedef {{ name: string, available: boolean, root: string, entry: string, from?: string, kit?: string[], title?: string, icon?: string, listed?: boolean, madeFor?: string }} Renderer */
/** An entry of the tower's rail (`RailEntry` of `/lib/layout.js`). @typedef {{ t: string, id: string, label: string, hint: string, view?: any, tally?: any, renderer?: Renderer }} RailEntry */
/** A tally as a view's `tab` says it (`TabWords`), and the colour the host's rail draws it in, read from its frame. @typedef {{ text?: string, tone?: string, tip?: string, color?: string, ink?: string }} Tally */
/** @typedef {Parameters<typeof hashOf>[0]} Location */
/** @typedef {{ floor: string, label: string, initials?: string, color?: string }} PinSetting */
/** @typedef {{ url: string, label: string, initials?: string, color?: string }} TabSetting */
/** @typedef {{ home?: string, order: string[], hidden: string[], pins: PinSetting[], tabs: TabSetting[], marks: Record<string, { initials?: string, color?: string, label?: string }> }} Settings */
/** A browser tab as Tower.app lists it (`/lib/browser-tab.js`); `icon`, its page's icon, where the app gives one. @typedef {{ id: string, url: string, title: string, loading: boolean, claim?: string, icon?: string }} WebTab */
/**
 * A browser tab's mark: the tab it shows, if open; a pinned one's key (`claim`) and URL, by which it is opened afresh.
 * @typedef {{ id?: string, claim?: string, url: string, tab?: WebTab }} WebTarget
 */
/** @typedef {import('/lib/board.js').Floor} Floor */
/** @typedef {import('/lib/board.js').ShelfEntry} ShelfEntry */
/**
 * A pin's shelf entry where the board has it: its floor, its index on that floor's shelf, how it opens (`shelfKind`)
 * and where it comes from.
 * @typedef {{ floor: string, floorName: string, n: number, kind: ReturnType<typeof shelfKind>, source: string, entry: ShelfEntry }} PinTarget
 */
/**
 * A mark on the rail. `glyph`, an icon's html drawn in place of its initials (a renderer's, or a rail entry's); `place`,
 * an entry of the tower's rail, which opens the host at its place; `offRail`, a renderer the rail doesn't draw (the
 * host, which Floors stands for) though the dock frames it.
 * @typedef {{ name: string, label: string, initials: string, color: string, available: boolean, why: string, pin?: PinTarget, web?: WebTarget, icon?: string, glyph?: string, place?: RailEntry, offRail?: boolean }} Mark
 */

/** The extension's id: its settings' key in the config. */
const ID = 'dock'

/** The names the core's own renderers go by: theirs are fixed, so a word for each is no guess. */
const CORE_LABELS = /** @type {Record<string, string>} */ ({ page: 'Tower page', week: 'The Week', tower3d: 'Tower 3D' })

/**
 * What a renderer is called on the rail: the setting, else its own title (renderer.json's, since 2.115), else the
 * extension's title it came from (with the renderer's own part of a `<cap>.<name>`), else the core's word for it, else
 * its name.
 * @param {Renderer} r @param {Settings} settings @param {Record<string, string>} titles the extensions' titles, by capability
 */
export const labelOf = (r, settings, titles) => {
  const set = settings.marks[r.name]?.label
  if (set) return set
  if (r.title) return r.title
  const title = r.from ? titles[r.from] : undefined
  if (title) return r.name === r.from ? title : `${title} · ${r.name.slice(/** @type {string} */ (r.from).length + 1)}`
  return CORE_LABELS[r.name] ?? r.name
}

const DEFAULTS = /** @type {Settings} */ ({ order: [], hidden: [], pins: [], tabs: [], marks: {} })

/** FNV-1a over the name: the same name gets the same colour on every load and in every window. @param {string} text */
const hashText = (text) => {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** Two letters for a name: the heads of its first two words (`tower-3d` → `T3`), else its first two (`page` → `Pa`). @param {string} name */
export const initialsOf = (name) => {
  const words = name.split(/[-_.\s]+/).filter(Boolean)
  const two = words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)
  return two[0].toUpperCase() + two.slice(1)
}

/** A colour for a name, one of a ring of hues at one lightness and chroma, so no mark shouts over another. @param {string} name */
export const colorOf = (name) => `oklch(0.74 0.11 ${hashText(name) % 360})`

/**
 * The rail's marks: the renderers the tower serves less the dock itself and the hidden, the ordered first. A renderer
 * left out of the lists (`listed: false`, as the doc renderer) or made for a phone is left off, as the tower's rail
 * leaves it, unless `order` names it. Each draws its icon (renderer.json's, since 2.115) unless `marks` gives it
 * initials. The rail's host, `offRail`, is kept for its frame but not drawn: Floors stands for it.
 * @param {Renderer[]} renderers @param {string} self @param {Settings} settings @param {Record<string, string>} titles @param {string} [host] @returns {Mark[]}
 */
export const marksOf = (renderers, self, settings, titles, host) => {
  const listed = (/** @type {Renderer} */ r) => settings.order.includes(r.name) || (r.listed !== false && r.madeFor === undefined)
  const shown = renderers.filter((r) => r.name !== self && !settings.hidden.includes(r.name) && listed(r))
  const rank = (/** @type {Renderer} */ r) => (settings.order.includes(r.name) ? settings.order.indexOf(r.name) : settings.order.length)
  return shown
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map(({ r }) => ({
      name: r.name,
      label: labelOf(r, settings, titles),
      initials: settings.marks[r.name]?.initials ?? initialsOf(r.name),
      color: settings.marks[r.name]?.color ?? colorOf(r.name),
      available: r.available,
      why: r.available ? '' : `not built: ${r.root}/${r.entry} doesn't exist`,
      ...(!settings.marks[r.name]?.initials && rendererGlyphOf(r) ? { glyph: glyphHtml(/** @type {any} */ (rendererGlyphOf(r))) } : {}),
      ...(r.name === host ? { offRail: true } : {}),
    }))
}

/** A rail entry's mark's name: `:` and its id, which no renderer's name, pin (`@`) or tab (`~`) starts with. @param {string} id */
export const placeName = (id) => `:${id}`

/**
 * The tower's rail's own entries, Floors and the views that ask for the rail, as marks: each its icon (the tower for
 * Floors, the view's own) unless `marks` gives it initials, keyed by the entry's id (`floors`, `comms/side`). Floors
 * takes the host's colour, as it stands for the host. The renderers the entries list are the dock's own marks.
 * @param {RailEntry[]} entries @param {Settings} settings @param {string} host
 * @returns {Mark[]}
 */
export const placeMarksOf = (entries, settings, host) =>
  entries.filter((e) => e.t !== 'renderer').map((e) => {
    const set = settings.marks[e.id] ?? {}
    const glyph = e.t === 'floors' ? ICON.tower : e.view && viewGlyphOf(e.view) ? glyphHtml(/** @type {any} */ (viewGlyphOf(e.view))) : ICON.page
    return {
      name: placeName(e.id), label: set.label ?? e.label, initials: set.initials ?? initialsOf(e.label),
      color: set.color ?? (e.t === 'floors' ? settings.marks[host]?.color ?? colorOf(host) : colorOf(e.id)),
      available: true, why: '', place: e, ...(set.initials ? {} : { glyph }),
    }
  })

/**
 * The tallies the host's own rail draws in its frame, by entry id: what each surface the host mounted told it, which
 * the board alone doesn't say, and the colour it is drawn in (the Lobby's Floors count takes the tone of what waits).
 * @param {Document} doc @returns {Map<string, Tally>}
 */
export const talliesIn = (doc) => {
  const told = new Map()
  for (const a of doc.querySelectorAll('tower-rail [data-rail-entry]')) {
    const b = a.querySelector('.rail-tally')
    if (!b) continue
    const style = getComputedStyle(b)
    told.set(/** @type {HTMLElement} */ (a).dataset.railEntry, { text: b.textContent ?? '', tone: b.classList.contains('loud') ? 'unseen' : '', tip: '', color: style.backgroundColor, ink: style.color })
  }
  return told
}

/**
 * The board as one viewer heeds it: the waits and asks they dismissed (`DISMISSED_KEY`) left out, as the tower's
 * Waiting on you section lists them. A tally view's `tab` reads the board alone, so given the whole board it counts
 * what the viewer dismissed too, and Floors' count would differ from the section's.
 * @param {any} board @param {ReadonlySet<string>} dismissed
 */
export const heededBoard = (board, dismissed) =>
  dismissed.size ? { ...board, waiting: board.waiting?.filter((/** @type {any} */ w) => !dismissed.has(w.key)), asks: board.asks?.filter((/** @type {any} */ a) => !dismissed.has(a.key)) } : board

/** A pin's name on the rail and in the address: its floor and its label, the label escaped so it holds no `/`. */
export const pinName = (/** @type {string} */ floor, /** @type {string} */ label) => `@${floor}:${encodeURIComponent(label)}`

/**
 * The pins' marks, in the settings' order: each found on its floor's shelf by label, or unavailable, saying what it
 * looked for, when the floor or the entry is gone.
 * @param {PinSetting[]} pins @param {Floor[]} floors @returns {Mark[]}
 */
export const pinMarksOf = (pins, floors) =>
  pins.map((p) => {
    const floor = floors.find((f) => f.id === p.floor)
    const n = floor?.shelf?.findIndex((e) => e.label === p.label) ?? -1
    const base = { name: pinName(p.floor, p.label), label: p.label, initials: p.initials ?? initialsOf(p.label), color: p.color ?? colorOf(p.label) }
    if (!floor || n < 0) return { ...base, available: false, why: floor ? `${floor.name}'s shelf has no "${p.label}"` : `no floor "${p.floor}"` }
    const entry = /** @type {ShelfEntry} */ (floor.shelf?.[n])
    return { ...base, available: true, why: '', pin: { floor: floor.id, floorName: floor.name, n, kind: shelfKind(entry), source: shelfSource(entry), entry } }
  })

/** The key a pinned tab is claimed by, so the app finds the same tab again for it. @param {string} url */
export const tabKey = (url) => `dock:${url}`

/** What a tab is called: its title, else its host, else new (as `/lib/browser-tab.js`'s `tabName`). @param {WebTab} tab */
export const tabLabel = (tab) => tab.title || hostOf(tab.url) || 'New tab'

/** A URL's host, less a leading `www.`, or nothing for none. @param {string} url */
export const hostOf = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/**
 * A tab's icon: the one the app gives, else its site's `/favicon.ico`, which most sites serve; none for a page that
 * isn't http(s). The mark shows its initials when the icon doesn't load.
 * @param {string} url @param {WebTab} [tab]
 */
export const iconOf = (url, tab) => {
  if (tab?.icon) return tab.icon
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? `${u.origin}/favicon.ico` : undefined
  } catch {
    return undefined
  }
}

/** A host's own name, less its subdomain and its suffix: `news.ycombinator.com` → `ycombinator`. @param {string} host */
export const siteName = (host) => {
  const parts = host.split('.')
  return parts.length > 1 && !/^\d+$/.test(parts.at(-1) ?? '') ? parts[parts.length - 2] : parts[0]
}

/**
 * The browser tabs' marks: the pinned, in the settings' order, each with its tab while one is open for it; then every
 * other tab open, in the order the app opened them. A tab claimed for anything but a pin of the dock's (a worker's
 * showing) is drawn there, never here; one claimed for a pin since unpinned is a tab like any other.
 * @param {TabSetting[]} pinned @param {WebTab[]} tabs @returns {Mark[]}
 */
export const tabMarksOf = (pinned, tabs) => {
  const keys = new Set(pinned.map((p) => tabKey(p.url)))
  return [
    ...pinned.map((p) => ({
      name: `~${encodeURIComponent(p.url)}`, label: p.label, initials: p.initials ?? initialsOf(p.label), color: p.color ?? colorOf(hostOf(p.url) || p.url),
      available: true, why: '', web: { claim: tabKey(p.url), url: p.url, tab: tabs.find((t) => t.claim === tabKey(p.url)) },
      icon: iconOf(p.url, tabs.find((t) => t.claim === tabKey(p.url))),
    })),
    ...tabs
      .filter((t) => !t.claim || (t.claim.startsWith('dock:') && !keys.has(t.claim)))
      .map((t) => {
        const site = hostOf(t.url)
        return {
          name: `~${t.id}`, label: tabLabel(t), initials: site ? initialsOf(siteName(site)) : '··', color: site ? colorOf(site) : 'var(--deco)',
          available: true, why: '', web: { id: t.id, url: t.url, tab: t }, icon: iconOf(t.url, t),
        }
      }),
  ]
}

/** What a pin's frame and watch stand on: a change to any of it opens and follows the entry afresh. @param {PinTarget} t */
export const pinKey = (t) => JSON.stringify([t.floor, t.n, t.kind, t.source])

/** A shelf file's path under its entry, as `/shelf/<project>/<n>/<file>` and its read name it, each part escaped. */
export const shelfFilePath = (/** @type {PinTarget} */ t, /** @type {string} */ file) => `shelf/${t.floor}/${t.n}/${file.split('/').map(encodeURIComponent).join('/')}`

/** The file an `html` entry's page or an item is, under its entry: the one file such a pin follows. */
export const pageOf = (/** @type {PinTarget} */ t) => shelfPage(t.entry)

/** How long ago `at` was, in a few words. @param {number} at @param {number} now */
export const agoWords = (at, now) => {
  const min = Math.floor((now - at) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`
  return `${Math.floor(min / (24 * 60))} d ago`
}

/**
 * The config edit that makes the dock's setting `name` (`pins`, `tabs`) `value`, given the config as written
 * (`GET /config`): set while it holds one, added (with the objects on the way) while it doesn't.
 * @param {any} raw @param {'pins' | 'tabs'} name @param {unknown[]} value
 */
export const settingWrite = (raw, name, value) => {
  const key = ['extensions', ID, 'settings', name]
  const had = raw?.extensions?.[ID]?.settings?.[name]
  return had === undefined ? { verb: 'config/add', body: { key, value } } : { verb: 'config/set', body: { key, value, was: had } }
}

/**
 * Where a framed page's move of the tower's view lands in the renderer that hosts views: that renderer's hash, or
 * undefined for a subject displayed with no view, which no hash names without the renderer's own placing (a card's
 * short form excepted).
 * @param {string | { key: string }} subject @param {string | undefined} view
 */
export const displayHash = (subject, view) => {
  const key = typeof subject === 'string' ? subject : subject.key
  if (view) return hashOf({ view, subject: key }).slice(1)
  if (key.startsWith('card:')) return key.slice('card:'.length)
  return undefined
}

/** The renderer the dock opens on: the setting, else the tower's default unless that is the dock, else `page`. */
export const homeOf = (/** @type {Mark[]} */ marks, /** @type {Settings} */ settings, /** @type {string} */ towerDefault) =>
  [settings.home, towerDefault, 'page', marks[0]?.name].find((n) => n && marks.some((m) => m.name === n && m.available))

/** The dock's address, split: the renderer it names and that renderer's own hash. @param {string} hash */
export const addressOf = (hash) => {
  const body = hash.replace(/^#/, '')
  const at = body.indexOf('/')
  return at < 0 ? { name: body, inner: undefined } : { name: body.slice(0, at), inner: body.slice(at + 1) }
}

// ── The shell ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The tower loaded in one of a dock's frames, by a renderer's link to `/` (The Week's "← the tower") while the dock is
 * the tower's default: this frame holds no renderer, so this dock says so to the dock framing it, which opens its home in
 * this frame's place, and draws nothing.
 */
const NESTED = 'dock/nested'
if (window.parent !== window) {
  window.parent.postMessage({ t: NESTED }, '*')
  throw new Error('dock: loaded inside a dock, which opens its home in this frame\'s place')
}

const rail = /** @type {HTMLElement} */ (document.querySelector('.rail'))
const marksEl = /** @type {HTMLElement} */ (document.querySelector('.rail .marks'))
const stage = /** @type {HTMLElement} */ (document.querySelector('.stage'))
const self = (await tower.renderer())?.name ?? 'dock'

/** @type {{ renderers: Renderer[], default: string }} */
let served = await tower.get('renderers')
let settings = DEFAULTS
/** The extensions' titles by capability, as the board has them, for the labels. @type {Record<string, string>} */
let titles = {}
/** The floors as the latest board has them, for the pins and the picker. @type {Floor[]} */
let floors = []
/**
 * Tower.app's browser, when the dock runs in it as the window's page (the app answers only its main frame), and its
 * library, loaded only then; in a browser tab neither is there and no tab is drawn.
 * @type {{ postMessage(message: unknown): Promise<any> } | undefined}
 */
const native = /** @type {any} */ (globalThis).webkit?.messageHandlers?.towerBrowser
const browserLib = native ? await import('/lib/browser-tab.js') : undefined
/** The browser's tabs as the app last listed them. @type {WebTab[]} */
let webTabs = native ? await native.postMessage({ t: 'tabs' }).catch(() => []) : []
/** The latest board, for the tower's rail's entries and their tallies. @type {any} */
let board
/** The waits and asks the viewer dismissed, as `tower.store` keeps them for every renderer of theirs. @type {ReadonlySet<string>} */
let dismissed = new Set(/** @type {string[] | null} */ (await tower.store.get(DISMISSED_KEY)) ?? [])
/** The viewer's layout of the rail's host and each entry's place kept there, as `tower.store` has them. */
let hostLayout = /** @type {any} */ (undefined)
/** @type {Record<string, string>} */
let places = {}

/**
 * The renderer that hosts the tower's rail for the dock: the home one when it declares `board.rail`, else as the
 * tower picks (`railHost`). Its rail entries open in its frame, and its own mark is off the rail.
 * @returns {Renderer | undefined}
 */
const railHostOf = () => {
  const home = settings.home ?? (served.default !== self ? served.default : 'page')
  return railHost(/** @type {any} */ (served), home)
}
/** The tower's rail's entries in the host, as the host's own rail lists them, with its layout and the viewer's. @returns {RailEntry[]} */
const entriesOf = () => {
  const h = railHostOf()
  if (!h || !board) return []
  const layout = layoutOf(declaredLayout(board, /** @type {any} */ (h).layout ?? {}), usableConfigLayout(/** @type {any} */ (h)), hostLayout)
  return /** @type {RailEntry[]} */ (railEntries(board, /** @type {any} */ (served.renderers), /** @type {any} */ (h), layout))
}
/** The host's layout and places read again from `tower.store`: all of them, or the one `key` names. @param {string} [key] */
const readHost = async (key) => {
  const h = railHostOf()?.name
  if (!h) return false
  let changed = false
  if (key === undefined || key === layoutKey(h)) (hostLayout = await tower.store.get(layoutKey(h))), (changed = true)
  if (key === undefined || key === railPlacesKey(h)) (places = (await tower.store.get(railPlacesKey(h))) ?? {}), (changed = true)
  return changed
}

/** The rail's marks: the tower's rail's entries, the renderers, then the pins, then the browser's tabs. */
const railOf = () => {
  const h = railHostOf()?.name
  const renderers = marksOf(served.renderers, self, settings, titles, h)
  const hostShown = renderers.some((m) => m.name === h && m.available)
  return [
    ...(h && hostShown ? placeMarksOf(entriesOf(), settings, h) : []),
    ...renderers,
    ...pinMarksOf(settings.pins, floors),
    ...(native ? tabMarksOf(settings.tabs, webTabs) : []),
  ]
}
let marks = railOf()
/** The marks drawn on the rail, in order: the ones ⌃1…⌃9 count. */
const drawn = () => marks.filter((m) => !m.offRail)

/**
 * Each mark opened, by name: its frame, the URL it loaded at, its hash as the dock last set it (a renderer's), and the
 * relay that holds it (a pinned page's).
 * @type {Map<string, { frame: HTMLIFrameElement, base: string, inner: string, relay?: { close(): void } }>}
 */
const open = new Map()
let current = ''

/** The renderer that hosts views (its kit lends `go`): the home one where it does, else the first that does. */
const host = () => {
  const hosts = served.renderers.filter((r) => r.kit?.includes('go') && marks.some((m) => m.name === r.name && m.available))
  const home = homeOf(marks, settings, served.default)
  return hosts.find((r) => r.name === home)?.name ?? hosts[0]?.name
}

/** The renderer that hosts views shown at `inner`, its own hash, or as it is when undefined. @param {string | undefined} inner */
const toHost = (inner) => {
  const to = host()
  if (!to) return console.warn('dock: no renderer that hosts views to show this in')
  show(to, inner)
}

/** A location (views.ts) shown in the renderer that hosts views. @param {Location} location */
const go = (location) => toHost(hashOf(location).slice(1))

/** A floor's shelf entry in the shelf view of the renderer that hosts views, as a markdown pin opens. */
const shelfView = (/** @type {string} */ project, /** @type {number} */ n) => go({ view: 'tower/shelf', subject: `shelf:${project}/${n}` })

/** A floor's shelf entry a framed page opens: its pin where the dock frames one, else the shelf view. */
const openShelf = (/** @type {string} */ project, /** @type {number} */ n) => {
  const pinned = marks.find((m) => m.pin?.floor === project && m.pin.n === n && framedHere(m))
  if (pinned) return show(pinned.name)
  shelfView(project, n)
}

/** Whether the dock shows this mark in its stage: a renderer, a pinned page or a tab, not a markdown pin or a link. */
const framedHere = (/** @type {Mark} */ m) => m.available && m.pin?.kind !== 'md' && m.pin?.kind !== 'link'

/** A pinned page's moves of the tower's view, as the tower page's shelf view takes them, landing in the host. */
const ui = {
  select: (/** @type {{ id: string }} */ { id }) => toHost(id),
  home: () => toHost(''),
  shelf: (/** @type {{ project: string, n: number }} */ { project, n }) => openShelf(project, n),
  go: (/** @type {{ location: Location }} */ { location }) => go(location),
  display: (/** @type {{ subject: string | { key: string }, view?: string }} */ { subject, view }) => toHost(displayHash(subject, view)),
}

/** A sandbox that keeps a framed page from navigating the dock away; same-origin for a renderer of the rail. */
const SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-pointer-lock'

/** A pinned page loaded into its frame: an `html` entry's page or an item's file, or a renderer, relayed. @param {PinTarget} t */
const pinUrl = (t) => (t.kind === 'renderer' ? rendererUrl(/** @type {{ renderer: string }} */ (t.entry).renderer) : `/${shelfFilePath(t, pageOf(t))}`)

/**
 * The mark's frame, made the first time it is opened.
 *
 * A renderer of the rail runs at the tower's origin, as it does opened alone, so it calls the routes itself: a view's
 * document frame inherits this sandbox, and at an opaque origin the view could not reach into it to draw (decision
 * `markdown-safe`).
 *
 * A pinned page is framed as the tower page's shelf view frames it: an `html` entry's page, an item's or a renderer at
 * an opaque origin, given the board and the API by the relay; a `url` page as it is, told the scheme.
 * @param {Mark} m
 */
const frameOf = (m) => {
  const had = open.get(m.name)
  if (had) return had
  stage.querySelector('.empty')?.remove()
  const frame = document.createElement('iframe')
  frame.title = m.label
  stage.append(frame)
  const t = m.pin
  /** @type {{ frame: HTMLIFrameElement, base: string, inner: string, relay?: { close(): void } }} */
  let made
  if (!t) {
    frame.setAttribute('sandbox', `${SANDBOX} allow-same-origin`)
    frame.setAttribute('allow', 'clipboard-write')
    made = { frame, base: rendererUrl(m.name), inner: '' }
    frame.src = made.base
    dressSoon(frame)
    frame.addEventListener('load', () => {
      dress(frame)
      frame.contentWindow?.addEventListener('hashchange', follow)
    })
  } else if (t.kind === 'url') {
    const url = /** @type {{ url: string }} */ (t.entry).url
    frame.setAttribute('allow', 'clipboard-read; clipboard-write')
    frame.addEventListener('load', () => frame.contentWindow?.postMessage({ t: 'scheme', scheme: tower.prefs.get().scheme }, '*'))
    made = { frame, base: url, inner: '' }
    frame.src = url
  } else {
    frame.setAttribute('sandbox', SANDBOX)
    frame.setAttribute('allow', 'clipboard-write')
    const base = pinUrl(t)
    made = { frame, base, inner: '', relay: tower.relay(frame, base, { self: { project: t.floor, n: t.n }, ui, stored: () => {} }) }
  }
  open.set(m.name, made)
  return made
}

/**
 * A renderer framed here draws no rail of its own: the tower's rail is the dock's. `tower.framed` is true only across
 * origins, so a renderer in the dock (same origin, on purpose) draws `<tower-rail>` beside its sidebar, a second rail.
 * The dock hides it and gives its column back (`--rail-w`); it stays in the page, keeping each entry's place in the
 * host and drawing the tallies the dock reads (`talliesIn`). Its foot's sidebar toggle is the dock's entry pressed again.
 */
const DRESS = 'tower-rail { display: none !important; } body { --rail-w: 0px !important; }'
/** @param {HTMLIFrameElement} frame */
const dress = (frame) => {
  let doc
  try { doc = frame.contentDocument } catch { return }
  if (!doc?.documentElement || doc.URL === 'about:blank' || doc.getElementById('dock-dress')) return
  const style = Object.assign(doc.createElement('style'), { id: 'dock-dress', textContent: DRESS })
  ;(doc.head ?? doc.documentElement).append(style)
}
/** Dressed as soon as its document begins, before it draws, so the second rail never shows for a moment. @param {HTMLIFrameElement} frame */
const dressSoon = (frame) => {
  let tries = 0
  const step = () => {
    dress(frame)
    let done = false
    try { done = Boolean(frame.contentDocument?.getElementById('dock-dress')) } catch { done = true }
    if (!done && frame.isConnected && ++tries < 600) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/** A pinned page loaded again in place, its file having changed while it is open. @param {Mark} m */
const reload = (m) => {
  const f = open.get(m.name)
  if (!f || !m.pin) return
  if (!f.relay) return void (f.frame.src = f.base)
  f.relay.close()
  f.relay = tower.relay(f.frame, f.base, { self: { project: m.pin.floor, n: m.pin.n }, ui, stored: () => {} })
}

/**
 * Shows a mark. A renderer moves to its own hash when `inner` names one: a frame already loaded moves in place, with
 * no reload, since only its hash changes. A markdown pin opens in the renderer that hosts views, a link in a tab of
 * its own; either is seen as it opens.
 * @param {string} name @param {string} [inner]
 */
const show = (name, inner) => {
  const m = /** @type {Mark} */ (marks.find((x) => x.name === name))
  if (m.place) return showPlace(m)
  if (m.web) return showTab(m)
  if (m.pin?.kind === 'md') return void (saw(name), shelfView(m.pin.floor, m.pin.n))
  if (m.pin?.kind === 'link') return void (saw(name), window.open(/** @type {{ link: string }} */ (m.pin.entry).link, '_blank', 'noopener'), draw())
  unmountTab()
  if (m.pin) saw(name)
  const reopened = !open.has(name)
  const f = frameOf(m)
  if (m.pin) inner = undefined
  else if (reopened) inner ??= left.get(name)
  if (inner !== undefined && inner !== (reopened ? f.inner : hashIn(f) ?? f.inner)) {
    f.inner = inner
    f.frame.src = `${f.base}#${inner}`
    dressSoon(f.frame)
  }
  current = name
  lastRead = hashIn(f)
  for (const [n, o] of open) o.frame.classList.toggle('on', n === name)
  for (const n of [...open.keys()]) if (n !== name) close(n)
  f.frame.focus()
  paintSide()
  const address = `#${name}${f.inner ? `/${f.inner}` : ''}`
  if (location.hash !== address) history.replaceState(null, '', address)
  draw()
}

/**
 * A rail entry shown: the host at the place the entry was left, else where it opens (`railHome`), as the host's own
 * rail opens it. Pressed while it is the one open, it is pressed again: the host's rail says so (`reselect`), and the
 * tower page and the Lobby show or hide their sidebar.
 * @param {Mark} m
 */
const showPlace = (m) => {
  const h = railHostOf()?.name
  const e = /** @type {RailEntry} */ (m.place)
  if (!h) return
  if (current === h && placeOpen() === e.id) return reselect(e.id)
  const hash = places[e.id] ?? railHome(/** @type {any} */ (e))
  show(h, hash.replace(/^#/, ''))
}

/** The rail entry open in the host while it is shown: the one its location names, as its own rail marks it. */
const placeOpen = () => {
  const h = railHostOf()?.name
  const f = h && current === h ? open.get(h) : undefined
  if (!f || !board) return undefined
  const hash = hashIn(f)
  if (hash === undefined) return undefined
  return railCurrent(/** @type {any} */ (entriesOf()), locationOf(`#${hash}`, board))
}

/** The host's rail told its entry `id` was pressed again. @param {string} id */
const reselect = (id) => {
  const f = open.get(/** @type {string} */ (railHostOf()?.name))
  try {
    const win = /** @type {any} */ (f?.frame.contentWindow)
    win?.document.querySelector('tower-rail')?.dispatchEvent(new win.CustomEvent('reselect', { detail: { id }, bubbles: true }))
  } catch {}
}

/** A renderer's frame's own hash, as its page last set it; undefined where the frame can't be read. @param {{ frame: HTMLIFrameElement }} f */
const hashIn = (f) => {
  try { return /** @type {Window} */ (f.frame.contentWindow).location.hash.slice(1) } catch { return undefined }
}

/** The shown renderer's hash as `follow` last read it, so only a move of the renderer's own is followed. @type {string | undefined} */
let lastRead

/**
 * The dock's address kept on the shown renderer's own hash. A renderer moves within its frame by `replaceState` (the
 * lobby selecting a worker), which tells the dock nothing, so the dock reads the frame's hash itself, often and as the
 * page goes: a reload then lands where the renderer was, not where the dock last moved it. Only a change since the
 * last read is followed, so a move the dock has asked of the frame and the frame hasn't made yet isn't undone. Never a
 * pinned page's, whose address is its mark alone, nor a tab's.
 */
const follow = () => {
  const m = marks.find((x) => x.name === current)
  const f = open.get(current)
  if (!m || m.pin || m.web || !f) return
  readTold(f)
  const now = hashIn(f)
  if (now === undefined || now === lastRead) return
  lastRead = now
  f.inner = now
  const address = `#${current}${now ? `/${now}` : ''}`
  if (location.hash !== address) history.replaceState(null, '', address)
  if (marks.some((x) => x.place)) draw()
}

/** The tallies the host's rail drew in its frame, while it is open: drawn over the board's (`tallyOf`). @type {Map<string, Tally>} */
let told = new Map()
/** Reads the host's rail's tallies from its frame, the one shown, and draws them where they changed. @param {{ frame: HTMLIFrameElement }} f */
const readTold = (f) => {
  if (current !== railHostOf()?.name) return
  let now
  try { now = talliesIn(/** @type {Document} */ (f.frame.contentDocument)) } catch { return }
  if (JSON.stringify([...now]) === JSON.stringify([...told])) return
  told = now
  draw()
}

/** Each tally view's module, once imported, by the view's id: `null` while it arrives, `'broken'` once it failed. @type {Map<string, any>} */
const tallyModules = new Map()
/**
 * An entry's tally. Floors' is always its tally view's `tab` on the board less what the viewer dismissed
 * (`heededBoard`), the count the Waiting on you section shows: the host's rail draws the board's whole count, the
 * dismissed waits in it, so only its colour is taken from there while the host is open. Another entry's is what the
 * host's rail drew while the host is open, else its view's `tab`. A view that fails is left without one.
 * @param {RailEntry} e @returns {Tally | undefined}
 */
const tallyOf = (e) => {
  const h = railHostOf()?.name
  const hostOpen = current === h && open.has(/** @type {string} */ (h))
  if (e.t !== 'floors') return hostOpen ? told.get(e.id) : boardTallyOf(e)
  const counted = boardTallyOf(e)
  const drawn = hostOpen ? told.get(e.id) : undefined
  return counted && drawn ? { ...counted, color: drawn.color, ink: drawn.ink } : counted
}
/** An entry's tally from its tally view's `tab`, on the board as the viewer heeds it. @param {RailEntry} e @returns {Tally | undefined} */
const boardTallyOf = (e) => {
  const view = e.tally
  if (!view?.module || !view.tab || !board) return undefined
  const mod = tallyModules.get(view.id)
  if (mod === undefined) {
    tallyModules.set(view.id, null)
    import(`/x/${view.cap}/${view.module}`).then((x) => (tallyModules.set(view.id, x), draw()), () => tallyModules.set(view.id, 'broken'))
    return undefined
  }
  if (!mod || mod === 'broken') return undefined
  try {
    const heeded = heededBoard(board, dismissed)
    return mod[view.tab](heeded, boardSubject(heeded))
  } catch {
    return undefined
  }
}
setInterval(follow, 500)
addEventListener('pagehide', follow)

// ── The browser's tabs ───────────────────────────────────────────────────────────────────────────────────────────────

/** The stage's box for a tab: the toolbar `/lib/browser-tab.js` draws, and the box the app lays the tab's page over. */
const webEl = document.createElement('div')
webEl.className = 'web'
stage.append(webEl)
/** The tab the stage shows: its mark's name, and its toolbar and box. @type {{ name: string, handle: { visible(on: boolean): void, close(): void } } | undefined} */
let mounted

/** The id of the tab the stage shows, once the app has one for it (a pinned tab's, once claimed). */
const mountedId = () => /** @type {HTMLElement | null} */ (webEl.querySelector('[data-browser-tab]'))?.dataset.browserTab

/**
 * Shows a browser tab in the stage: a pinned one claimed by its key, opened on its URL when no tab holds it. The frame
 * shown before stays open behind it, since a tab holds none of the connections frames compete for, and shows again as
 * it was.
 * @param {Mark} m
 */
const showTab = (m) => {
  const t = /** @type {WebTarget} */ (m.web)
  if (mounted?.name !== m.name) {
    unmountTab()
    stage.querySelector('.empty')?.remove()
    const lib = /** @type {NonNullable<typeof browserLib>} */ (browserLib)
    mounted = { name: m.name, handle: lib.mountBrowserTab(webEl, /** @type {any} */ (native), t.claim ? { claim: t.claim, url: t.url } : { id: /** @type {string} */ (t.id) }) }
    dressBar()
  }
  webEl.classList.add('on')
  sideBtn.hidden = true
  for (const o of open.values()) o.frame.classList.remove('on')
  current = m.name
  const address = `#${m.name}`
  if (location.hash !== address) history.replaceState(null, '', address)
  draw()
}

/** The stage's tab taken down: the tab stays open, off the page, until it is closed. */
const unmountTab = () => {
  if (!mounted) return
  mounted.handle.close()
  mounted = undefined
  webEl.classList.remove('on')
  webEl.replaceChildren()
}

const PIN_ICON = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.6 2.2 13.8 6.4 11.9 7.3 9.4 9.8 9.9 12.6 8.8 13.7 2.3 7.2 3.4 6.1 6.2 6.6 8.7 4.1z"/><path d="M5.5 10.5 2.4 13.6"/></svg>'
const CLOSE_ICON = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>'

/** The toolbar's own two buttons, after the address: pin or unpin the tab, and close it. */
const dressBar = () => {
  const bar = webEl.querySelector('.tower-browser-bar')
  if (!bar) return
  const pin = Object.assign(document.createElement('button'), { className: 'icon-btn', innerHTML: PIN_ICON })
  pin.dataset.webPin = ''
  const shut = Object.assign(document.createElement('button'), { className: 'icon-btn', innerHTML: CLOSE_ICON })
  shut.dataset.webClose = ''
  shut.setAttribute('aria-label', 'close this tab')
  shut.dataset.tip = 'close this tab'
  bar.append(pin, shut)
  paintBar()
}
/** The pin button as the tab shown stands: pressed while it is pinned. */
const paintBar = () => {
  const pin = /** @type {HTMLButtonElement | null} */ (webEl.querySelector('[data-web-pin]'))
  const m = marks.find((x) => x.name === mounted?.name)
  if (!pin || !m) return
  const on = Boolean(m.web?.claim)
  // A tab with no page yet has nothing to pin.
  pin.disabled = !on && !m.web?.url
  pin.setAttribute('aria-pressed', String(on))
  pin.setAttribute('aria-label', on ? 'unpin this tab' : 'pin this tab to the rail')
  pin.dataset.tip = on ? 'unpin from the rail' : 'pin to the rail'
}
webEl.addEventListener('click', (e) => {
  const target = /** @type {Element} */ (e.target)
  const m = marks.find((x) => x.name === mounted?.name)
  if (!m) return
  if (target.closest('[data-web-close]')) return closeTab(m)
  if (target.closest('[data-web-pin]')) void togglePinTab(m)
})

/** The mark shown when the stage's tab goes: the frame left open behind it, else the dock's home. */
const showBack = () => {
  const behind = [...open.keys()].find((n) => marks.some((m) => m.name === n && m.available))
  const to = behind ?? homeOf(marks, settings, served.default)
  if (to) return show(to)
  unmountTab()
  current = ''
  draw()
}

/**
 * A tab closed. The stage moves off it first, since a box holding a pinned tab claims it again. A pinned tab stays on
 * the rail, and opens its URL afresh when next shown.
 * @param {Mark} m
 */
const closeTab = (m) => {
  const id = m.web?.tab?.id ?? (mounted?.name === m.name ? mountedId() : undefined)
  if (current === m.name) showBack()
  if (id) void native?.postMessage({ t: 'close', id })
}

/** A new tab, empty: the app opens it and asks the dock to show it (`show`). */
const newTab = () => void native?.postMessage({ t: 'open' })

/**
 * Pins a tab or unpins it, writing `tabs` in the settings through the config verbs. A tab pinned is held by its URL from
 * then on: the pinned mark claims a tab for it (the page loaded again) and the tab it was closes. An unpinned tab stays
 * open, a tab like any other.
 * @param {Mark} m @returns {Promise<string | undefined>} what went wrong, if anything
 */
const togglePinTab = async (m) => {
  const t = /** @type {WebTarget} */ (m.web)
  const raw = await tower.get('config')
  const had = /** @type {TabSetting[]} */ (raw?.extensions?.[ID]?.settings?.tabs ?? [])
  const pinning = !t.claim
  if (pinning && !t.url) return 'a tab with no page yet has nothing to pin'
  const tabs = pinning ? [...had.filter((p) => p.url !== t.url), { url: t.url, label: m.label }] : had.filter((p) => tabKey(p.url) !== t.claim)
  const { verb, body } = settingWrite(raw, 'tabs', tabs)
  try {
    await tower.call(/** @type {'config/add' | 'config/set'} */ (verb), /** @type {any} */ (body))
  } catch (/** @type {any} */ err) {
    return err.message
  }
  // The rail as the write left it, before the board that follows says so.
  const wasShown = current === m.name
  settings = { ...settings, tabs }
  if (pinning) {
    rerail()
    const to = `~${encodeURIComponent(t.url)}`
    if (wasShown) show(to)
    if (t.id) void native?.postMessage({ t: 'close', id: t.id })
  } else rerail()
  return undefined
}

/**
 * The tabs hidden under a picture of themselves: those a popover of the dock's is open over. The app lays a tab's page
 * on the dock's, which draws nothing over it; while a popover is open across the tab's box, the box shows the tab's
 * picture and the page hides, so the popover draws over it (as the tower page's `coverCheck`).
 * @type {Set<string>}
 */
const covered = new Set()
/** @param {DOMRect} a @param {DOMRect} b */
const overlaps = (a, b) => a.width > 0 && a.height > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const coverCheck = async () => {
  if (!native) return
  const overlays = [...document.querySelectorAll('.pop:not([hidden])')].map((el) => el.getBoundingClientRect())
  /** @type {Map<string, HTMLElement>} */
  const boxes = new Map([...webEl.querySelectorAll('[data-browser-tab]')].map((el) => [/** @type {HTMLElement} */ (el).dataset.browserTab ?? '', /** @type {HTMLElement} */ (el)]))
  const under = [...boxes].filter(([, box]) => overlays.some((o) => overlaps(o, box.getBoundingClientRect()))).map(([id]) => id)
  const uncover = [...covered].filter((id) => !under.includes(id))
  if (uncover.length) {
    uncover.forEach((id) => covered.delete(id))
    await native.postMessage({ t: 'uncover', ids: uncover })
    requestAnimationFrame(() => uncover.forEach((id) => boxes.get(id)?.style.removeProperty('background')))
  }
  const cover = under.filter((id) => !covered.has(id))
  if (!cover.length) return
  cover.forEach((id) => covered.add(id))
  const pictures = /** @type {Record<string, string>} */ (await native.postMessage({ t: 'pictures', ids: cover }))
  const still = cover.filter((id) => covered.has(id) && pictures[id])
  still.forEach((id) => boxes.get(id)?.style.setProperty('background', `center / 100% 100% no-repeat url("${pictures[id]}")`))
  // Hidden a frame after its picture is drawn, unless the popover has closed meanwhile.
  requestAnimationFrame(() => native.postMessage({ t: 'cover', ids: still.filter((id) => covered.has(id)) }))
}
let checking = 0
const scheduleCover = () => {
  cancelAnimationFrame(checking)
  checking = requestAnimationFrame(() => void coverCheck())
}
if (native) {
  const pops = new MutationObserver(scheduleCover)
  for (const pop of document.querySelectorAll('.pop')) pops.observe(pop, { attributes: true, attributeFilter: ['hidden'] })
}

/**
 * Where each renderer was when the dock closed its frame: its own hash, read from its frame at the tower's origin, so
 * opening it again lands there.
 * @type {Map<string, string>}
 */
const left = new Map()

/**
 * A mark's frame closed as another is shown. For now the dock keeps only the one shown: each renderer at the tower's
 * origin holds connections of its own (its board, its streams), and several running at once exhaust what the browser
 * allows the origin. A renderer's hash is kept for its return; a pinned page opens afresh.
 * @param {string} name
 */
const close = (name) => {
  const f = /** @type {{ frame: HTMLIFrameElement }} */ (open.get(name))
  if (!name.startsWith('@')) left.set(name, /** @type {Window} */ (f.frame.contentWindow).location.hash.slice(1))
  drop(name)
}

/** The renderer gone from the rail (hidden, or the tower serves it no longer): its frame closed. @param {string} name */
const drop = (name) => {
  const f = open.get(name)
  if (!f) return
  f.relay?.close()
  f.frame.remove()
  open.delete(name)
}

/** The icons that didn't load, by URL. @type {Set<string>} */
const iconFailed = new Set()

/** A mark's group on the rail: the renderers, the pins and the tabs, each past a divider. @param {Mark} m */
const groupOf = (m) => (m.web ? 'web' : m.place ? 'place' : m.name.startsWith('@') ? 'pin' : 'renderer')

const draw = () => {
  const list = drawn()
  const placeOn = placeOpen()
  marksEl.replaceChildren(
    ...list.flatMap((m, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      const alive = m.web ? Boolean(m.web.tab) : open.has(m.name)
      b.className = ['mark', alive && 'alive', m.name.startsWith('@') && 'pin', m.web && 'web', m.web?.tab?.loading && 'loading', m.pin?.kind === 'link' && 'link', freshOf(m.name) && 'fresh'].filter(Boolean).join(' ')
      b.dataset.name = m.name
      if (m.icon && !iconFailed.has(m.icon)) {
        const img = Object.assign(document.createElement('img'), { src: m.icon, alt: '', decoding: 'async', referrerPolicy: 'no-referrer' })
        // An icon that doesn't load is not asked for again: the mark shows its initials from then on.
        img.addEventListener('error', () => {
          iconFailed.add(/** @type {string} */ (m.icon))
          img.replaceWith(m.initials)
          b.classList.remove('icon')
        }, { once: true })
        b.classList.add('icon')
        b.append(img)
      } else if (m.glyph) {
        b.classList.add('glyphed')
        b.innerHTML = m.glyph
      } else b.textContent = m.initials
      // Floors alone carries a count: a rail view's (Messages') is told only to its host while mounted, so it would come and go.
      const tally = m.place?.t === 'floors' ? tallyOf(m.place) : undefined
      if (tally?.text) {
        const t = Object.assign(document.createElement('b'), { className: `tally${tally.tone === 'unseen' ? ' loud' : ''}`, textContent: tally.text })
        if (tally.color) t.style.setProperty('--tally', tally.color)
        if (tally.ink) t.style.setProperty('--on-tally', tally.ink)
        b.append(t)
      }
      b.style.setProperty('--hue', m.color)
      b.style.setProperty('--on-hue', 'oklch(0.22 0.03 0)')
      // aria-disabled, not disabled: a disabled button hears no pointer, and its tooltip says why it can't open.
      if (!m.available) b.setAttribute('aria-disabled', 'true')
      b.setAttribute('aria-label', m.label)
      if (i < 9 && m.available) b.setAttribute('aria-keyshortcuts', `Control+${i + 1}`)
      if (m.place ? m.place.id === placeOn : m.name === current) b.setAttribute('aria-current', 'page')
      if (i === 0 || groupOf(list[i - 1]) === groupOf(m)) return [b]
      const divider = document.createElement('div')
      divider.className = 'divider'
      divider.setAttribute('role', 'separator')
      return [divider, b]
    }),
  )
  if (tipFor) tipOn(tipFor)
  paintBar()
}

// The rail's tooltips: drawn by the dock, so they show the moment a control on the rail is hovered or focused, beside
// the rail and over the stage. A mark's label and its chord, or why it can't open; a tool's name.
const tip = document.createElement('div')
tip.className = 'tip'
tip.id = 'dock-tip'
tip.setAttribute('role', 'tooltip')
tip.hidden = true
document.body.append(tip)
/** The control the tooltip is on. @type {HTMLElement | undefined} */
let tipEl
/** The renderer whose mark it is on, if a mark: a redraw puts it back on the new mark. @type {string | undefined} */
let tipFor

/**
 * The tooltip beside `el`, level with it: `label`, then `extra` as a chord (`kbd`) or a reason, and `lines` under it,
 * each with its class.
 */
const tipAt = (/** @type {HTMLElement} */ el, /** @type {string} */ label, /** @type {{ kbd?: string, why?: string, lines?: [string, string][] }} */ extra = {}) => {
  tipEl?.removeAttribute('aria-describedby')
  tipEl = el
  const name = document.createElement('span')
  name.textContent = label
  const more = extra.kbd ? Object.assign(document.createElement('kbd'), { textContent: extra.kbd })
    : extra.why ? Object.assign(document.createElement('span'), { className: 'why', textContent: extra.why }) : undefined
  const lines = (extra.lines ?? []).map(([text, className]) => Object.assign(document.createElement('small'), { textContent: text, className }))
  tip.replaceChildren(name, ...(more ? [more] : []), ...lines)
  const r = el.getBoundingClientRect()
  tip.style.top = `${r.top + r.height / 2}px`
  tip.style.left = `${rail.getBoundingClientRect().right + 6}px`
  tip.hidden = false
  el.setAttribute('aria-describedby', tip.id)
}

/** The tooltip on a renderer's mark. @param {string} name */
const tipOn = (name) => {
  const list = drawn()
  const i = list.findIndex((m) => m.name === name)
  const b = /** @type {HTMLElement | null} */ (marksEl.querySelector(`button[data-name="${CSS.escape(name)}"]`))
  if (i < 0 || !b) return tipOff()
  const m = list[i]
  tipFor = name
  tipAt(b, m.label, { ...(m.available ? (i < 9 ? { kbd: `⌃${i + 1}` } : {}) : { why: m.why }), lines: m.pin ? pinLines(m.name, m.pin) : m.web ? tabLines(m.web) : m.place ? placeLines(m.place) : [] })
}

/** What a rail entry's tooltip says under its name: what it holds, its tally's words, and what pressing it again does. @returns {[string, string][]} */
const placeLines = (/** @type {RailEntry} */ e) => {
  const tally = e.t === 'floors' ? tallyOf(e) : undefined
  const again = e.id === placeOpen() ? [['pressed again, shows or hides the sidebar', '']] : []
  return /** @type {[string, string][]} */ ([...(e.hint ? [[e.hint, '']] : []), ...(tally?.tip ? [[tally.tip, '']] : []), ...again])
}

/** What a tab's tooltip says under its name: where it is, and whether it is pinned. @returns {[string, string][]} */
const tabLines = (/** @type {WebTarget} */ t) => {
  const where = t.tab?.url || (t.claim ? t.url : 'no page yet')
  const state = t.claim ? (t.tab ? 'pinned · middle-click closes' : 'pinned · not open') : 'middle-click closes'
  return [[t.tab?.loading ? `loading ${where}` : where, ''], [state, '']]
}

/** What a pin's tooltip says under its name: when its file last changed, and what it is. @returns {[string, string][]} */
const pinLines = (/** @type {string} */ name, /** @type {PinTarget} */ t) => {
  const at = latestOf(name)
  const when = at === undefined ? [] : freshOf(name) ? [[`updated ${agoWords(at, Date.now())}, since you last looked`, 'ago']] : [[`updated ${agoWords(at, Date.now())}`, '']]
  const what = t.kind === 'link' ? 'opens a new tab' : `${t.floorName} shelf · ${t.kind} · ${t.source}`
  return /** @type {[string, string][]} */ ([...when, [what, '']])
}
const tipOff = () => {
  tipEl?.removeAttribute('aria-describedby')
  tipEl = tipFor = undefined
  tip.hidden = true
}
/** What a tooltip shows for a control on the rail: a mark's by its renderer, a tool's by its name. */
const tipFrom = (/** @type {HTMLElement} */ el) => {
  if (el.classList.contains('mark')) return tipOn(/** @type {string} */ (el.dataset.name))
  if (el.getAttribute('aria-expanded') === 'true') return tipOff()
  tipFor = undefined
  tipAt(el, /** @type {string} */ (el.getAttribute('aria-label')))
}
const controlOf = (/** @type {EventTarget | null} */ t) => /** @type {HTMLElement | null} */ (t instanceof Element ? t.closest('.mark, .tool') : null)
rail.addEventListener('pointerover', (e) => {
  const c = controlOf(e.target)
  if (c) tipFrom(c)
})
rail.addEventListener('pointerout', (e) => {
  if (controlOf(e.target) && !controlOf(/** @type {PointerEvent} */ (e).relatedTarget)) tipOff()
})
rail.addEventListener('pointerleave', tipOff)
rail.addEventListener('focusin', (e) => {
  const c = controlOf(e.target)
  if (c?.matches(':focus-visible')) tipFrom(c)
})
rail.addEventListener('focusout', tipOff)
addEventListener('keydown', (e) => { if (e.key === 'Escape' && tipEl) tipOff() })
addEventListener('blur', tipOff)

// The rail's tools: each a button at the foot that opens a popover beside the rail, its foot level with the button. One
// is open at a time; Escape, a press elsewhere (a frame included, which takes the window's focus) or an act closes it.
/** @type {{ btn: HTMLElement, pop: HTMLElement }[]} */
const tools = []
/** @param {string} btnId @param {string} popId @param {() => void} [opened] what to paint as it opens */
const toolOf = (btnId, popId, opened) => {
  const btn = /** @type {HTMLElement} */ (document.getElementById(btnId))
  const pop = /** @type {HTMLElement} */ (document.getElementById(popId))
  const tool = { btn, pop }
  tools.push(tool)
  btn.addEventListener('click', () => (pop.hidden ? toolOpen(tool, opened) : toolClose(tool, false)))
  return tool
}
const toolOpen = (/** @type {{ btn: HTMLElement, pop: HTMLElement }} */ tool, /** @type {(() => void) | undefined} */ opened) => {
  for (const t of tools) toolClose(t, false)
  tipOff()
  opened?.()
  const r = tool.btn.getBoundingClientRect()
  tool.pop.style.left = `${rail.getBoundingClientRect().right + 6}px`
  tool.pop.style.bottom = `${innerHeight - r.bottom}px`
  tool.pop.hidden = false
  tool.btn.setAttribute('aria-expanded', 'true')
  tool.pop.querySelector('button')?.focus()
}
const toolClose = (/** @type {{ btn: HTMLElement, pop: HTMLElement }} */ tool, /** @type {boolean} */ refocus) => {
  if (tool.pop.hidden) return
  tool.pop.hidden = true
  tool.btn.setAttribute('aria-expanded', 'false')
  if (refocus) tool.btn.focus()
}
/** Every tool's popover closed: `refocus` puts focus back on the button of the one that was open. */
const popClose = (/** @type {boolean} */ refocus) => tools.forEach((t) => toolClose(t, refocus && !t.pop.hidden))
addEventListener('keydown', (e) => { if (e.key === 'Escape') popClose(true) })
addEventListener('pointerdown', (e) => {
  const at = /** @type {Node} */ (e.target)
  for (const t of tools) if (!t.pop.contains(at) && !t.btn.contains(at)) toolClose(t, false)
})
addEventListener('blur', () => popClose(false))

// The sidebar's toggle. The tower page and the Lobby keep theirs at the foot of their rail, which the dock hides in
// their frame (`dress`): this one presses it, so the sidebar can always be brought back, hidden by a press or, on a
// window under 900px beside the dock's rail, by the page itself (a drawer there, closed as anything opens). It shows
// while the renderer shown has one, pressed while its sidebar is out.
const sideBtn = /** @type {HTMLButtonElement} */ (document.getElementById('side-btn'))
sideBtn.innerHTML = ICON.sidebar
/** The shown renderer's own toggle and page, while it has one. */
const sideOf = () => {
  const f = open.get(current)
  try {
    const doc = f?.frame.contentDocument
    const toggle = /** @type {HTMLElement | null | undefined} */ (doc?.querySelector('tower-rail [data-toggle-side]'))
    return toggle && doc ? { toggle, doc } : undefined
  } catch {
    return undefined
  }
}
/** The toggle shown or not, pressed or not, as the shown renderer stands. */
const paintSide = () => {
  const side = sideOf()
  sideBtn.hidden = !side
  if (!side) return
  const body = side.doc.body
  const narrow = side.doc.defaultView?.matchMedia('(max-width: 900px)').matches
  const out = narrow ? body.classList.contains('drawer') : !body.classList.contains('collapsed')
  if (sideBtn.getAttribute('aria-pressed') !== String(out)) sideBtn.setAttribute('aria-pressed', String(out))
}
sideBtn.addEventListener('click', () => {
  sideOf()?.toggle.click()
  paintSide()
})
setInterval(paintSide, 500)

// The config, as the tower page keeps its path at the foot of its sidebar: the path, and the same two acts on it, in the
// user's editor and in Finder (`edit`, `reveal`).
const said = /** @type {HTMLElement} */ (document.getElementById('config-said'))
/** The config's path, as the latest board names it. */
let configPath = ''
const config = toolOf('config-btn', 'config-pop', () => (said.hidden = true))
config.pop.addEventListener('click', async (e) => {
  const b = /** @type {Element} */ (e.target).closest('button[data-verb]')
  if (!(b instanceof HTMLButtonElement)) return
  try {
    await tower.call(/** @type {'edit' | 'reveal'} */ (b.dataset.verb), { path: configPath })
    popClose(false)
  } catch (/** @type {any} */ err) {
    said.textContent = err.message
    said.hidden = false
  }
})

// The extensions, as the tower page lists them at the foot of its sidebar (`/lib/extensions-panel.js`): every one with
// its state and problems, those that should run and don't first. A row, or the full panel, opens the core's
// Extensions view in the renderer that hosts views. The button carries a dot while one is broken, and no count.
const EXTENSIONS_VIEW = 'tower/extensions'
const extBtn = /** @type {HTMLElement} */ (document.getElementById('ext-btn'))
const extList = /** @type {HTMLElement} */ (document.getElementById('ext-list'))
const extSummary = /** @type {HTMLElement} */ (document.getElementById('ext-summary'))
const extAlert = /** @type {HTMLElement} */ (extBtn.querySelector('.alert'))
/** @type {import('/lib/board.js').Board['extensions']} */
let extensions = []
let listed = ''
/**
 * The shared list's rows, given what the dock shows beside it: each one's state, so a running one's lamp is green
 * rather than the list's quiet grey, and its version after its title.
 */
const dressRows = () => {
  const byId = new Map(extensions.map((e) => [e.id, e]))
  for (const row of /** @type {NodeListOf<HTMLElement>} */ (extList.querySelectorAll('.extension-row[data-extension]'))) {
    const e = /** @type {(typeof extensions)[number]} */ (byId.get(/** @type {string} */ (row.dataset.extension)))
    row.dataset.state = e.state
    if (!e.version) continue
    const version = document.createElement('span')
    version.className = 'version'
    version.textContent = e.version
    row.querySelector('.line b')?.after(version)
  }
}
const paintExtensions = () => {
  const html = extensionsListHtml(extensions)
  if (html !== listed) {
    extList.innerHTML = listed = html
    dressRows()
  }
  extSummary.textContent = `· ${extensionsSummary(extensions)}`
}
const markExtensions = () => {
  const broken = brokenExtensions(extensions).length
  extAlert.hidden = !broken
  extBtn.setAttribute('aria-label', broken ? `Extensions: ${broken} not running` : 'Extensions')
}
const ext = toolOf('ext-btn', 'ext-pop', paintExtensions)
ext.pop.addEventListener('click', (e) => {
  const target = /** @type {Element} */ (e.target)
  const id = /** @type {HTMLElement | null} */ (target.closest('[data-extension]'))?.dataset.extension
  if (id === undefined && !target.closest('#ext-full')) return
  popClose(false)
  go(id === undefined ? { view: EXTENSIONS_VIEW } : { view: EXTENSIONS_VIEW, subject: 'board', args: [id] })
})

// Each pin's files, followed while it is on the rail (`tower.versions`): an `html` entry's page, an item's file, every
// file of a markdown glob as listed when the watch began. When the viewer last opened each pin is kept in tower.store,
// in their browser; a pin whose newest file is newer carries a dot. A pin first followed starts as seen at its file's
// time, so the dot means a change since it was pinned or opened.
const SEEN = 'dock.seen'
/** @type {Record<string, number>} */
let seen = /** @type {Record<string, number>} */ ((await tower.store.get(SEEN)) ?? {})
/** By pin: what it follows (a change restarts it), its stops, and each file's time (null while it is gone). */
/** @type {Map<string, { key: string, stops: (() => void)[], at: Map<string, number | null> }>} */
const watches = new Map()

/** The newest time of a pin's files, or undefined before any is heard. */
const latestOf = (/** @type {string} */ name) => {
  const times = [...(watches.get(name)?.at.values() ?? [])].filter((t) => t !== null)
  return times.length ? Math.max(...times) : undefined
}
/** Whether a pin's file changed since the viewer last opened it. */
const freshOf = (/** @type {string} */ name) => {
  const at = latestOf(name)
  return at !== undefined && seen[name] !== undefined && at > seen[name]
}
/** The pin opened now: seen at this moment, or at its newest file's time when that is later. */
const saw = (/** @type {string} */ name) => {
  seen = { ...seen, [name]: Math.max(Date.now(), latestOf(name) ?? 0) }
  tower.store.set(SEEN, seen)
}

/** The files a pin follows: none for a url, a link or a renderer. @param {PinTarget} t @returns {Promise<string[]>} */
const filesOf = async (t) => {
  if (t.kind === 'html') return 'renderer' in t.entry ? [] : [pageOf(t)]
  if (t.kind !== 'md') return []
  if ('item' in t.entry) return [pageOf(t)]
  // A shelf entry's file list, `GET /shelf/<project>/<n>`: a read `Reads` doesn't name by its pattern.
  return /** @type {string[]} */ (await tower.get(/** @type {any} */ (`shelf/${t.floor}/${t.n}`)))
}

/** A pin's files followed: each change heard after the first redraws the rail, and loads the pin again while shown. @param {Mark} m */
const watch = async (m) => {
  const t = /** @type {PinTarget} */ (m.pin)
  const key = pinKey(t)
  if (watches.get(m.name)?.key === key) return
  unwatch(m.name)
  /** @type {{ key: string, stops: (() => void)[], at: Map<string, number | null> }} */
  const w = { key, stops: [], at: new Map() }
  watches.set(m.name, w)
  const files = await filesOf(t)
  if (watches.get(m.name) !== w) return
  // Never seen: each file's first time, as its watch begins, counts as seen, so pinning marks nothing fresh.
  const baseline = seen[m.name] === undefined
  for (const file of files) {
    let first = true
    w.stops.push(tower.versions(shelfFilePath(t, file), (msg) => {
      if (msg.t === 'error') return console.warn(`dock: ${m.label}: ${msg.message}`)
      w.at.set(file, msg.modifiedAt)
      if (first && baseline) {
        seen = { ...seen, [m.name]: Math.max(seen[m.name] ?? 0, msg.modifiedAt ?? 0) }
        tower.store.set(SEEN, seen)
      }
      const changed = !first
      first = false
      if (changed && current === m.name && open.has(m.name)) {
        reload(m)
        saw(m.name)
        toast(`${m.label} updated · reloaded`)
      }
      draw()
    }))
  }
}
const unwatch = (/** @type {string} */ name) => {
  watches.get(name)?.stops.forEach((stop) => stop())
  watches.delete(name)
}
/** Every pin on the rail followed, and none that left it. */
const watchPins = () => {
  for (const m of marks) if (m.pin) void watch(m)
  for (const name of watches.keys()) if (!marks.some((m) => m.name === name && m.pin)) unwatch(name)
}

/** A word over the stage for a few seconds, such as a pin loaded again. */
const toastEl = document.createElement('div')
toastEl.className = 'toast'
toastEl.setAttribute('role', 'status')
toastEl.hidden = true
document.body.append(toastEl)
/** @type {ReturnType<typeof setTimeout> | undefined} */
let toastTimer
const toast = (/** @type {string} */ text) => {
  toastEl.textContent = text
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3000)
}

// The pin picker: in Tower.app, a new browser tab, and its tabs; then every floor's shelf. Each entry is a checkbox;
// ticking one pins it, writing the dock's settings through the config verbs, and the board that follows draws the rail
// again.
const pinList = /** @type {HTMLElement} */ (document.getElementById('pin-list'))
const pinSaid = /** @type {HTMLElement} */ (document.getElementById('pin-said'))
/** A picker row: a checkbox, its label and a chip saying what it is. */
const entryOf = (/** @type {string} */ text, /** @type {string} */ chip, /** @type {boolean} */ checked) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'entry'
  b.setAttribute('role', 'menuitemcheckbox')
  b.setAttribute('aria-checked', String(checked))
  const label = Object.assign(document.createElement('span'), { className: 'label', textContent: text })
  const kind = Object.assign(document.createElement('span'), { className: 'kind', textContent: chip })
  b.append(Object.assign(document.createElement('span'), { className: 'check' }), label, kind)
  return b
}
/** The tabs' part of the picker: each pinned tab, then each other tab with a page, a checkbox for its pin. */
const tabEntries = () => {
  const rows = marks.filter((m) => m.web && (m.web.claim || m.web.url)).map((m) => {
    const b = entryOf(m.label, hostOf(/** @type {WebTarget} */ (m.web).url) || 'web', Boolean(m.web?.claim))
    b.dataset.tab = m.name
    return b
  })
  return rows.length ? [Object.assign(document.createElement('p'), { className: 'floor', textContent: 'Browser tabs' }), ...rows] : []
}
/** What the picker last listed: a redraw that lists the same (a tab's page loading) leaves it, and the focus, alone. */
let picked = ''
const paintPins = (/** @type {boolean} */ fresh = true) => {
  const listing = JSON.stringify([settings.pins, settings.tabs, marks.filter((m) => m.web).map((m) => [m.name, m.label, m.web?.url]), floors.map((f) => [f.id, f.name, f.shelf])])
  if (!fresh && listing === picked) return
  picked = listing
  const pinned = new Set(settings.pins.map((p) => pinName(p.floor, p.label)))
  const shelved = floors.filter((f) => f.shelf?.length)
  pinList.replaceChildren(
    ...(native ? tabEntries() : []),
    ...(shelved.length
      ? shelved.flatMap((f) => [
          Object.assign(document.createElement('p'), { className: 'floor', textContent: f.name }),
          ...(f.shelf ?? []).map((e) => {
            const b = entryOf(e.label, shelfKind(e), pinned.has(pinName(f.id, e.label)))
            b.dataset.floor = f.id
            b.dataset.label = e.label
            return b
          }),
        ])
      : [Object.assign(document.createElement('p'), { className: 'none', textContent: 'No floor has a shelf yet: add entries at projects.<floor>.shelf in the config.' })]),
  )
  pinSaid.hidden = true
}
const pinTool = toolOf('pin-btn', 'pin-pop', () => paintPins())
if (native) {
  const acts = /** @type {HTMLElement} */ (document.getElementById('web-acts'))
  const eyebrow = /** @type {HTMLElement} */ (pinTool.pop.querySelector('.eyebrow'))
  const where = /** @type {HTMLElement} */ (pinTool.pop.querySelector('.where'))
  acts.hidden = false
  eyebrow.textContent = 'Pin a page'
  where.innerHTML = 'Kept in <code>extensions.dock.settings</code>'
  pinTool.btn.setAttribute('aria-label', 'Open a tab or pin a page')
  pinTool.pop.setAttribute('aria-label', 'Open a tab or pin a page')
}
pinTool.pop.addEventListener('click', async (e) => {
  if (/** @type {Element} */ (e.target).closest('[data-web-new]')) return void (popClose(false), newTab())
  const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button.entry'))
  if (!b) return
  if (b.dataset.tab) {
    const m = marks.find((x) => x.name === b.dataset.tab)
    const wrong = m && (await togglePinTab(m))
    if (wrong) {
      pinSaid.textContent = wrong
      pinSaid.hidden = false
    }
    return
  }
  const floor = /** @type {string} */ (b.dataset.floor)
  const label = /** @type {string} */ (b.dataset.label)
  const raw = await tower.get('config')
  /** @type {PinSetting[]} */
  const had = /** @type {PinSetting[]} */ (raw?.extensions?.[ID]?.settings?.pins ?? [])
  const pins = had.some((p) => p.floor === floor && p.label === label) ? had.filter((p) => !(p.floor === floor && p.label === label)) : [...had, { floor, label }]
  const { verb, body } = settingWrite(raw, 'pins', pins)
  try {
    await tower.call(/** @type {'config/add' | 'config/set'} */ (verb), /** @type {any} */ (body))
    b.setAttribute('aria-checked', String(pins.some((p) => p.floor === floor && p.label === label)))
  } catch (/** @type {any} */ err) {
    pinSaid.textContent = err.message
    pinSaid.hidden = false
  }
})

const panelStyle = document.createElement('style')
panelStyle.textContent = panelsCss
document.head.prepend(panelStyle)

/** The rail read again from the renderers and the settings as they stand: what left it is closed, what it shows stays. */
const rerail = () => {
  const was = new Map(marks.map((m) => [m.name, m.pin && pinKey(m.pin)]))
  marks = railOf()
  // A pin whose entry moved or changed is framed afresh.
  for (const name of open.keys()) {
    const m = marks.find((x) => x.name === name && x.available)
    if (!m || (m.pin && was.get(name) !== pinKey(m.pin))) drop(name)
  }
  watchPins()
  if (!pinTool.pop.hidden) paintPins(false)
  if (mounted) {
    if (marks.some((m) => m.name === mounted?.name)) return draw()
    // The tab shown left the rail: closed, or unpinned and listed by its id since. Shown by its id while it is open.
    const id = mountedId()
    unmountTab()
    if (id && marks.some((m) => m.name === `~${id}`)) return show(`~${id}`)
    return showBack()
  }
  if (!open.has(current)) {
    const home = homeOf(marks, settings, served.default)
    return home ? show(home) : ((current = ''), draw())
  }
  draw()
}

rail.addEventListener('click', (e) => {
  const b = /** @type {HTMLElement} */ (e.target).closest('button[data-name]')
  if (b instanceof HTMLButtonElement && !b.hasAttribute('aria-disabled')) show(/** @type {string} */ (b.dataset.name))
})
// A middle click closes a tab, as in a browser's tab strip.
rail.addEventListener('auxclick', (e) => {
  const name = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('button[data-name]'))?.dataset.name
  const m = marks.find((x) => x.name === name)
  if (e.button === 1 && m?.web) closeTab(m)
})

/** ⌃1…⌃9 show the rail's renderers, pressed in the dock or forwarded by the frame holding focus. */
const chord = (/** @type {string} */ key, /** @type {string[]} */ mods) => {
  const m = drawn()[Number(key) - 1]
  if (mods.length !== 1 || mods[0] !== 'Ctrl' || !m?.available) return false
  show(m.name)
  return true
}
addEventListener('keydown', (e) => {
  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && chord(e.key, ['Ctrl'])) e.preventDefault()
})
addEventListener('message', (e) => {
  const from = [...open.entries()].find(([, o]) => o.frame.contentWindow === e.source)?.[0]
  if (from === undefined) return
  // Escape pressed while focus is in a frame closes what the dock has open, as it does pressed in the dock.
  if (e.data?.t === 'key' && e.data.key === 'Escape' && !e.data.mods.length) return void (popClose(false), tipOff())
  if (e.data?.t === 'key') return void chord(e.data.key, e.data.mods)
  if (e.data?.t !== NESTED) return
  drop(from)
  const home = homeOf(marks, settings, served.default)
  if (home) show(home)
})

/** A typed or linked address moves the dock as it opened it. */
addEventListener('hashchange', () => {
  const { name, inner } = addressOf(location.hash)
  if (marks.some((m) => m.name === name && m.available)) show(name, inner)
})

/** The settings and the extensions as each board has them: a change re-reads the renderers and draws the rail again. */
let heard = ''
/** @type {(v?: unknown) => void} */
let settled = () => {}
const firstBoard = new Promise((resolve) => (settled = resolve))
/** The rail's entries and their tallies as last drawn, so a board that changes neither leaves the rail alone. */
let railKey = ''
tower.subscribe((next) => {
  const was = board
  board = next
  if (was && heard) {
    const now = JSON.stringify(marks.filter((m) => m.place).map((m) => tallyOf(/** @type {RailEntry} */ (m.place))))
    if (now !== railKey) (railKey = now), draw()
  }
  onBoard(next)
})
tower.store.on((key) => void readHost(key).then((changed) => changed && heard && rerail()))
// A wait dismissed, in any renderer of the viewer's, leaves Floors' count as it leaves the Waiting on you section.
tower.store.on((key) => {
  if (key !== DISMISSED_KEY) return
  void tower.store.get(DISMISSED_KEY).then((/** @type {string[] | null} */ keys) => {
    dismissed = new Set(keys ?? [])
    if (heard) draw()
  })
})
/** @param {any} board */
function onBoard(board) {
  extensions = board.extensions
  markExtensions()
  if (!ext.pop.hidden) paintExtensions()
  if (board.config !== configPath) {
    configPath = board.config
    const shown = /** @type {HTMLElement} */ (document.getElementById('config-path'))
    shown.textContent = configPath
    shown.parentElement?.setAttribute('title', configPath)
  }
  const now = /** @type {Settings} */ ({ ...DEFAULTS, .../** @type {object} */ (settingsOf(board, ID) ?? {}) })
  const shelves = board.floors.map((f) => [f.id, f.name, (f.shelf ?? []).map((e) => [e.label, shelfKind(e), shelfSource(e)])])
  const entries = railEntriesKey()
  const key = JSON.stringify([now, board.extensions.map((x) => [x.id, x.state, x.title]), shelves, entries])
  if (key === heard) return
  const first = heard === ''
  heard = key
  settings = now
  floors = board.floors
  titles = Object.fromEntries(board.extensions.map((x) => [x.provides, x.title]))
  if (first) return settled()
  void tower.get('renderers').then((r) => ((served = r), rerail()))
}

/** What the tower's rail lists, by id and words: a view that asks for the rail, or leaves it, draws the rail again. */
function railEntriesKey() {
  try {
    return entriesOf().map((e) => [e.id, e.label, e.hint, e.view?.words?.icon])
  } catch {
    return []
  }
}

// The app tells the dock of every change to its tabs; `show` brings a tab into view (a new one, ⌘T, a tab the tower
// asked to show). `ready` takes every tab off the page, as one loaded afresh holds none in a box yet.
if (native) {
  addEventListener('tower-browser', (e) => {
    const news = /** @type {CustomEvent<{ tabs: WebTab[], show?: string }>} */ (e).detail
    webTabs = news.tabs
    if (!heard) return
    rerail()
    const asked = news.show && marks.find((m) => m.web?.tab?.id === news.show)
    if (asked) show(asked.name)
  })
  void native.postMessage({ t: 'ready' })
}

await firstBoard
await readHost()
marks = railOf()
watchPins()
const start = addressOf(location.hash)
const startAt = marks.some((m) => m.name === start.name && framedHere(m)) ? start.name : homeOf(marks, settings, served.default)
if (startAt) show(startAt, startAt === start.name ? start.inner : undefined)
else /** @type {HTMLElement} */ (stage.querySelector('.empty')).textContent = 'No renderer to show: the tower serves none but the dock.'
