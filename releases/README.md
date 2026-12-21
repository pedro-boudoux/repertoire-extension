# Releases

`repertoire-extension-0.1.0-firefox.xpi` is the whole extension, ready to load. It is **unsigned**:
Firefox installs it as a *temporary* add-on, which is what testing wants, and forgets it when
Firefox restarts.

Published at
<https://github.com/pedro-boudoux/repertoire-extension/releases/tag/v0.1.0>; the same files are
committed here so the repository is usable on its own.

- `latest.json` — version, file, checksum, the site it talks to, the Firefox it needs. An agent can
  read this instead of the prose.
- `SHA256SUMS` — `sha256sum -c SHA256SUMS` from this directory checks the file.

## Hand this to an agent

> Install the Repertoire Firefox extension so I can test it.
>
> - Package: `/home/pedro/Projects/repertoire-extension/releases/repertoire-extension-0.1.0-firefox.xpi`
>   (see `latest.json` next to it; verify with `sha256sum -c SHA256SUMS` in that directory).
> - On another machine, download it instead from
>   `https://github.com/pedro-boudoux/repertoire-extension/releases/download/v0.1.0/repertoire-extension-0.1.0-firefox.xpi`
>   (private repository, so `gh release download v0.1.0 -R pedro-boudoux/repertoire-extension` needs
>   your `gh` login).
> - It is unsigned, so load it as a temporary add-on: `about:debugging#/runtime/this-firefox` →
>   **Load Temporary Add-on…** → pick the `.xpi`.
> - If you drive Firefox with Selenium, `driver.install_addon(path, temporary=True)` does the same
>   thing; the gecko id is `repertoire-extension@pedroboudoux.com`.
> - Check it appears in `about:debugging` with its background script running, and that the viewfinder
>   icon is in the toolbar.
> - Tell me when it is loaded. It disappears when Firefox restarts, so load it again for each
>   testing session.

## By hand

1. `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…**
3. Pick `repertoire-extension-0.1.0-firefox.xpi` (or, if you have built the repo,
   `.output/firefox-mv3/manifest.json`).
4. The viewfinder icon appears in the toolbar. Right-click an image → **Search on Repertoire**, or
   click the icon / press `Alt+Shift+S` and drag a box.

Loading the `.xpi` needs the add-on to be installed from a file; if the picker only offers
`manifest.json`, run `npm run build` and choose `.output/firefox-mv3/manifest.json` instead.

## Why not a permanent install

Firefox Release and Beta refuse unsigned add-ons permanently, whatever the preferences say. Two
ways out:

- **Testing (this file):** temporary install, as above. Gone on restart; nothing to clean up.
- **A permanent install:** sign the build as *unlisted* on addons.mozilla.org, which needs the
  owner's AMO API key. The steps are in the main [README](../README.md#a-permanent-install). The
  result is a signed `.xpi` that installs like any other add-on and survives restarts.

Firefox **Developer Edition, Nightly and ESR** can be told to accept unsigned add-ons permanently:
set `xpinstall.signatures.required` to `false` and `extensions.autoDisableScopes` to `0` in
`about:config`, then install the `.xpi`. Handy for a dedicated testing profile; not the way to run
it on a normal browser.

## What this build is

Built by `npm run release` from this repository, for the real site
(`https://repertoire.pedroboudoux.com`), with no test hooks and no all-sites permission. The
manifest asks only for `contextMenus`, `activeTab`, `scripting` and `storage`, plus host access to
Repertoire itself. To build against a local copy of the site instead:

```sh
WXT_SITE=http://localhost:5274 npm run build   # then load .output/firefox-mv3/manifest.json
```
