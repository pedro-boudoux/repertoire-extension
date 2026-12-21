/**
 * Runs on Repertoire itself, and only there. It asks the background whether a photo is waiting for
 * this tab, hands it to the page through window messages, and tells the background to forget it
 * once the page says it has it.
 */

import { browser } from 'wxt/browser'
import { base64ToArrayBuffer } from '@/lib/base64'
import { createHandshake } from '@/lib/handshake'
import { MESSAGE, TEST_SOURCE } from '@/lib/messages'
import type { PendingPhoto } from '@/lib/pending'
import { siteMatchPattern } from '@/lib/site'

export default defineContentScript({
  matches: [siteMatchPattern(__SITE__)],
  runAt: 'document_idle',
  allFrames: false,
  main() {
    const handshake = createHandshake({
      post: (message) => window.postMessage(message, window.location.origin),
      load: async () => {
        const pending = (await browser.runtime.sendMessage({ type: MESSAGE.pending })) as PendingPhoto | null
        if (!pending) return null
        // A real ArrayBuffer: the site checks `bytes instanceof ArrayBuffer` on its side.
        return { bytes: base64ToArrayBuffer(pending.base64), mime: pending.mime }
      },
      clear: async () => {
        await browser.runtime.sendMessage({ type: MESSAGE.cleared })
      },
      later: (ms, run) => {
        const id = setTimeout(run, ms)
        return () => clearTimeout(id)
      },
    })

    window.addEventListener('message', (event) => {
      // Same page, same origin, same window: the site's own postMessage, not a frame's.
      if (event.source !== window) return
      if (event.origin !== window.location.origin) return
      handshake.onMessage(event.data)
    })

    handshake.start()

    if (__TEST__) installTestHook()
  },
})

/** Test builds only: lets the end-to-end harness drive the menu and button paths. */
function installTestHook(): void {
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data as { source?: unknown; type?: unknown; srcUrl?: unknown } | null
    if (!data || data.source !== TEST_SOURCE) return
    if (data.type === 'search-image' && typeof data.srcUrl === 'string') {
      void browser.runtime.sendMessage({ type: MESSAGE.testSearchImage, srcUrl: data.srcUrl })
    }
    if (data.type === 'snip') {
      void browser.runtime.sendMessage({ type: MESSAGE.testSnip })
    }
  })
}
