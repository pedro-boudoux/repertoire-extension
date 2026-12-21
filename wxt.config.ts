import { defineConfig } from 'wxt'
import { siteMatchPattern } from './src/lib/site'

// The config runs in Node; the extension itself never sees `process`.
declare const process: { env: Record<string, string | undefined> }

// The Repertoire site the extension hands photos to. Override for local testing:
//   WXT_SITE=http://localhost:5274 npm run build
const site = process.env.WXT_SITE ?? 'https://repertoire.pedroboudoux.com'

/**
 * Test builds get hooks that let an automated harness drive the menu and the button, and — unless
 * WXT_NO_ALL_URLS is set — access to every site, so a test page can stand in for the real one.
 * WXT_NO_ALL_URLS=1 keeps the hooks but the real permission model, which is how the end-to-end run
 * checks that a local copy of the site is reached on its own host permission alone.
 */
const testMode = process.env.WXT_NO_ALL_URLS !== '1'

/** The toolbar icon: a viewfinder, white on a black square. Firefox takes the SVG as it is. */
const svgIcon = 'icon/icon.svg'
const pngIcons = {
  16: 'icon/16.png',
  32: 'icon/32.png',
  48: 'icon/48.png',
  128: 'icon/128.png',
}

export default defineConfig({
  srcDir: 'src',
  vite: (env) => ({
    define: {
      __SITE__: JSON.stringify(site),
      // Test builds get a few extra hooks so automated tests can drive the menu and the button.
      __TEST__: JSON.stringify(env.mode === 'test'),
    },
  }),
  manifest: ({ mode, browser }) => ({
    name: 'Repertoire',
    description: 'Search Repertoire with any image on the web: right-click an image, or snip part of the page.',
    permissions: ['contextMenus', 'activeTab', 'scripting', 'storage'],
    // Only Repertoire itself: that's where the photo is handed over. Images elsewhere are reached
    // through the click that asked for them (activeTab), never a standing "all websites" grant.
    // Test builds (mode=test) also get every site, so automated tests can drive it without clicks.
    host_permissions: [siteMatchPattern(site), ...(mode === 'test' && testMode ? ['<all_urls>'] : [])],
    action: {
      default_title: 'Snip something to search on Repertoire',
      default_icon: browser === 'firefox' ? svgIcon : pngIcons,
    },
    icons: pngIcons,
    // storage.session, which holds the pending photo, arrived in Chrome 102.
    ...(browser === 'chrome' ? { minimum_chrome_version: '102' } : {}),
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+S' }, description: 'Snip something to search on Repertoire' },
    },
    browser_specific_settings:
      browser === 'firefox'
        ? {
            gecko: {
              id: 'repertoire-extension@pedroboudoux.com',
              strict_min_version: '128.0',
              // Firefox asks new extensions to say what leaves the device. What does: the photo,
              // and only to repertoire.pedroboudoux.com, where the user is already signed in.
              data_collection_permissions: { required: ['websiteContent'] },
            },
          }
        : undefined,
  }),
})
