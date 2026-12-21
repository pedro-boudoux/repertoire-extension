# Releases

Two packages, one per browser, both **unsigned** and built for
`https://repertoire.pedroboudoux.com`:

- `repertoire-extension-0.2.0-firefox.xpi` — load it through `about:debugging` as a *temporary*
  add-on. Firefox forgets it when it restarts.
- `repertoire-extension-0.2.0-chrome.zip` — unzip it and load the folder through
  `chrome://extensions` with Developer mode on. Chrome keeps it across restarts.

`latest.json` lists both with their checksums, the site they talk to and the browser versions they
need. `SHA256SUMS` checks both: `sha256sum -c SHA256SUMS` from this directory.

Published at
<https://github.com/pedro-boudoux/repertoire-extension/releases>; the same files are committed here
so the repository is usable on its own.

## Hand this to an agent

> Install the Repertoire browser extension so I can test it.
>
> **Firefox** — package
> `/home/pedro/Projects/repertoire-extension/releases/repertoire-extension-0.2.0-firefox.xpi`. It is
> unsigned, so load it as a temporary add-on: `about:debugging#/runtime/this-firefox` →
> **Load Temporary Add-on…** → pick the `.xpi`. With Selenium,
> `driver.install_addon(path, temporary=True)`; the gecko id is
> `repertoire-extension@pedroboudoux.com`.
>
> **Chrome** — package
> `/home/pedro/Projects/repertoire-extension/releases/repertoire-extension-0.2.0-chrome.zip`. Unzip it
> somewhere permanent, then `chrome://extensions` → Developer mode → **Load unpacked** → the
> unzipped folder. With Selenium, launch Chrome with
> `--load-extension=<dir> --disable-extensions-except=<dir>`.
>
> On another machine, download from
> `https://github.com/pedro-boudoux/repertoire-extension/releases/tag/v0.2.0` (private repository,
> so `gh release download v0.2.0 -R pedro-boudoux/repertoire-extension` needs your `gh` login).
> Verify with `sha256sum -c SHA256SUMS`.
>
> Check the extension appears in the browser's extension list with its background running, and that
> the viewfinder is in the toolbar. Tell me when it is loaded.

## By hand

**Firefox.** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → the `.xpi`. If
the picker only offers `manifest.json`, run `npm run build` and choose
`.output/firefox-mv3/manifest.json` instead.

**Chrome.** Unzip the `.zip`, open `chrome://extensions`, turn on **Developer mode**, **Load
unpacked**, pick the unzipped folder. Keep the folder where it is: Chrome reads from it on every
start.

## Why the Firefox package is temporary

Firefox Release and Beta refuse unsigned add-ons permanently, whatever the preferences say. Two
ways out:

- **Testing (this file):** temporary install, as above. Gone on restart; nothing to clean up.
- **A permanent install:** sign the build as *unlisted* on addons.mozilla.org, which needs the
  owner's AMO API key. The steps are in the main [README](../README.md#a-permanent-install-firefox).

Firefox **Developer Edition, Nightly and ESR** can be told to accept unsigned add-ons permanently:
set `xpinstall.signatures.required` to `false` and `extensions.autoDisableScopes` to `0` in
`about:config`, then install the `.xpi`. Handy for a dedicated testing profile.

Chrome has no signing step for unpacked extensions, so the zip is enough; the cost is the
"disable developer-mode extensions" warning at launch.

## What these builds are

Built by `npm run release` from this repository, for the real site, with no test hooks and no
all-sites permission. The manifest asks only for `contextMenus`, `activeTab`, `scripting` and
`storage`, plus host access to Repertoire itself. To build against a local copy of the site
instead:

```sh
WXT_SITE=http://localhost:5274 npm run build          # Firefox
WXT_SITE=http://localhost:5274 npm run build:chrome   # Chrome
```
