/**
 * Runs on Repertoire itself, and only there. It asks the background whether a photo is waiting for
 * this tab, hands it to the page through window messages, and tells the background to forget it
 * once the page says it has it.
 */

import { browser } from 'wxt/browser'
import { base64ToArrayBuffer } from '@/lib/base64'
import { createHandshake } from '@/lib/handshake'
import { MESSAGE } from '@/lib/messages'
import type { PendingPhoto } from '@/lib/pending'
import { siteMatchPattern } from '@/lib/site'
import { installTestHook } from '@/lib/test-hooks'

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

    // `__TEST__` is false in a normal build, so this and the module behind it are dropped.
    if (__TEST__) installTestHook()
  },
})
