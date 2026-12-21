# Repertoire, in the browser

Search [Repertoire](https://repertoire.pedroboudoux.com) with a photo of a piece you found
somewhere else on the web. Two ways to start:

- **Right-click an image → "Search on Repertoire".**
- **Click the toolbar button, or press `Alt+Shift+S`.** The page dims, you drag a box around the
  piece, and the box is searched. `esc` cancels.

Either way the catalog opens in the tab next to the one you were on, with the photo already handed
over and the search running.

Firefox and Chrome both work from one codebase. Firefox is the one this was built and tested
against first; Chrome is supported and tested to the same bar (see [Tests](#tests)).

## Building

```sh
npm install
npm run build          # Firefox: .output/firefox-mv3/
npm run build:chrome   # Chrome:  .output/chrome-mv3/
```

`npm run dev` rebuilds on every change (and launches a browser if WXT finds one).

The site the extension hands photos to is baked in at build time. The default is
`https://repertoire.pedroboudoux.com`; override it to point at a local copy of the site:

```sh
WXT_SITE=http://localhost:5274 npm run build
```

## Loading it in Firefox

1. `npm run build`.
2. Open `about:debugging#/runtime/this-firefox`.
3. **Load Temporary Add-on…** and pick `.output/firefox-mv3/manifest.json`.
4. The viewfinder icon appears in the toolbar. Right-click an image anywhere, or click the icon.

If you just want to test it, skip the build: [releases/](releases/README.md) holds a packaged,
unsigned `.xpi` of the latest version, which loads the same way. The same file is attached to the
[latest GitHub release](https://github.com/pedro-boudoux/repertoire-extension/releases).

A temporary add-on **disappears when Firefox restarts**. Load it again the same way, or do the
permanent install below.

`about:` pages, addons.mozilla.org, the PDF viewer and reader view cannot be scripted by an
extension. There the toolbar button shows a small `!` badge for a few seconds instead of doing
anything, and the right-click item is not offered on images it cannot reach.

## Loading it in Chrome

1. `npm run build:chrome`.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. **Load unpacked** and pick `.output/chrome-mv3/`.
5. Pin the viewfinder from the puzzle-piece menu. Right-click an image anywhere, or click it.

`releases/repertoire-extension-0.2.0-chrome.zip` is the same thing zipped: unzip it and load the
folder. Chrome keeps unpacked extensions across restarts, so there is nothing to redo — but it
shows a "disable developer-mode extensions" warning at every launch, and a permanent, warning-free
install would mean a store listing (or an enterprise policy), which this does not have.

Chrome cannot script `chrome://` pages, the Web Store, or the PDF viewer. Same graceful failure as
Firefox: a `!` badge on the button for a few seconds.

## A permanent install (Firefox)

Firefox only keeps signed add-ons across restarts, and Mozilla's store is not involved: sign it as
**unlisted**, which produces an `.xpi` for your own use.

1. Get an API key from <https://addons.mozilla.org/developers/addon/api/key/> (it needs a Mozilla
   account; the key is a pair of strings).
2. Build and zip:

   ```sh
   npm run zip          # .output/repertoire-extension-0.2.0-firefox.zip
   ```

3. Sign it, with the key and secret from step 1:

   ```sh
   npx web-ext sign \
     --channel=unlisted \
     --api-key="$AMO_JWT_ISSUER" \
     --api-secret="$AMO_JWT_SECRET" \
     --source-dir=.output/firefox-mv3
   ```

   The signed `.xpi` lands in `web-ext-artifacts/`.

4. Install it: open the `.xpi` in Firefox, or `about:addons` → gear menu → **Install Add-on From
   File…**.

Unlisted means Mozilla reviews and signs the build but does not list it anywhere. The `gecko.id` in
`wxt.config.ts` (`repertoire-extension@pedroboudoux.com`) is what makes future versions upgrade the
installed one instead of sitting beside it.

The manifest declares `data_collection_permissions: { required: ["websiteContent"] }` because the
piece of the page you pick is sent to the Repertoire server. That is the whole feature, and it is
the only thing that leaves the browser.

## Permissions, and why each one

| Permission | Why |
| --- | --- |
| `contextMenus` | The "Search on Repertoire" item on right-clicked images. In Firefox this is the same permission as `menus`, which also provides `menus.getTargetElement` to find the picture that was clicked. |
| `activeTab` | Temporary access to the page you just acted on, granted by your click or keystroke. It is how the extension reads an image from another site, screenshots the tab, or draws the snipping overlay, without asking for standing access to every site. |
| `scripting` | Injects the snipping overlay and, for images that cannot be fetched, measures the picture on the page. |
| `storage` | `storage.session`, in memory only, to hold a photo until the Repertoire tab picks it up. |
| host `repertoire.pedroboudoux.com` | The one site the extension talks to. |

There is deliberately **no** "access all sites" permission. On any other site the extension only
sees what your click or keystroke gives it, for that tab, until you navigate away. That is also why
`captureVisibleTab` works at all: the click that starts a search is what grants it.

## Privacy

- The photo never touches the disk, is never logged, and is never sent anywhere except to the
  Repertoire page, through the handshake below.
- It waits in `storage.session` (memory, gone when the browser closes) for at most **ten minutes**,
  and is deleted as soon as the site confirms it arrived.
- Photos are re-encoded as JPEG on the way out. That drops EXIF, so location and camera data never
  leave the page you took the picture from.
- The extension does not call the Repertoire API itself. The site's own signed-in page does the
  search, exactly as if you had dropped the photo on it. The site's promise that photos are not
  stored is unchanged.

## How the handoff works

The extension and the site talk over `window.postMessage` on the catalog page, in both directions,
always with the page's own origin as the target:

```
extension → { source: 'repertoire-extension', type: 'hello' }
site      → { source: 'repertoire', type: 'ready' }      (also sent when the site's listener mounts)
extension → { source: 'repertoire-extension', type: 'photo', bytes: ArrayBuffer, mime: 'image/jpeg' }
site      → { source: 'repertoire', type: 'received' }   (the site then runs its normal photo search)
```

The background takes the photo, stores it under the id of the tab it is about to open, and opens
`/catalog` right after the current tab. The content script on the site asks the background for the
photo for its tab, posts it, and only asks the background to forget it once `received` arrives. If
the page reloads first — to sign in, say — the photo is still there and is handed over again. If no
`ready` arrives within twenty seconds, the content script gives up quietly and leaves the photo
pending.

The site side lives in the site repository, in `PhotoSearch.tsx`.

## How the two browsers differ

The extension is one codebase; the differences are in the edges, and each is handled in place:

| | Firefox | Chrome |
| --- | --- | --- |
| Background | a background page (`scripts`) | a service worker, stopped whenever Chrome likes |
| Finding the clicked picture | `menus.getTargetElement` first, then by `src` | by `src` only |
| Toolbar icon | one SVG | PNGs at 16/32/48/128 |
| Message replies | a promise from the listener, or `sendResponse` | `sendResponse` with `return true` |
| `fetch()` of a `data:` URL | allowed | refused in a service worker, so it is decoded here instead |
| Photo on `blob:` URLs | not fetchable, so screenshotted | fetchable, so used directly |
| Badge reset timer | runs on a page that stays alive | may be cut short, so the badge is also cleared on the next try |

## Tests

```sh
npm run check   # tsc, strict
npm test        # vitest: crop maths, pending expiry, the handshake, data URLs
```

The end-to-end run uses a real browser, a real install of the built add-on and a local fake site: it
drags a box with real mouse events, drives the right-click path through a test-only hook, and checks
the JPEG the site receives (bytes, dimensions, colour). It runs against Firefox 162 and Chrome 159,
at device pixel ratios 1 and 2. Test builds (`--mode test`) add those hooks and `<all_urls>`;
normal builds have neither, and the release script refuses to ship either. That harness needs a
downloaded browser, a driver and selenium, so it is not part of this repository.

One thing the harness cannot do is click the browser's own toolbar, so the `activeTab` grant behind
`captureVisibleTab` is exercised only through the `<all_urls>` test build; the production path rests
on Chrome's and Firefox's documented grant-on-invocation behaviour.

## The icon

`public/icon/icon.svg` is a viewfinder, white on a black square; Firefox uses it as it is. The PNGs
next to it (16, 32, 48, 128) are what Chrome uses. Both come from one description of the shapes:

```sh
npm run icons
```
