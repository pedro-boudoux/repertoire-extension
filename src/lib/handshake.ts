/**
 * The content script's half of the handshake with the Repertoire page.
 *
 *   1. extension → { source: 'repertoire-extension', type: 'hello' }
 *   2. site      → { source: 'repertoire', type: 'ready' }   (also sent when the site's listener mounts)
 *   3. extension → { source: 'repertoire-extension', type: 'photo', bytes, mime }
 *   4. site      → { source: 'repertoire', type: 'received' }
 *
 * The photo is only forgotten after step 4, so a page that reloads first (to sign in, say) gets it
 * again on the next load. Everything the browser would otherwise hide — the window, the timers, the
 * pending store — is passed in, so the whole conversation can be tested with a fake page.
 */

export const EXTENSION_SOURCE = 'repertoire-extension'
export const SITE_SOURCE = 'repertoire'

/** A photo on its way to the page. */
export interface PhotoBytes {
  bytes: ArrayBuffer
  mime: string
}

export interface HandshakeHost {
  /** Post a message to the page, with the page's own origin as the target. */
  post: (message: unknown) => void
  /** The photo waiting for this tab, if any. */
  load: () => Promise<PhotoBytes | null>
  /** Forget the waiting photo; only called once the page has confirmed it. */
  clear: () => Promise<void>
  /** setTimeout, returning its cancel function. */
  later: (ms: number, run: () => void) => () => void
}

export interface HandshakeOptions {
  /** How long to wait for the site's `ready` before giving up quietly. */
  readyTimeoutMs?: number
  /** How long to wait between asking for the pending photo. */
  retryDelayMs?: number
  /** How many times to ask; the tab may have loaded before the background stored the photo. */
  loadAttempts?: number
}

export type HandshakeStatus = 'waiting' | 'ready' | 'sent' | 'received' | 'gave-up'

export const READY_TIMEOUT_MS = 20_000
export const RETRY_DELAY_MS = 300
export const LOAD_ATTEMPTS = 20

export interface Handshake {
  status: () => HandshakeStatus
  /** Say hello and start the clock. */
  start: () => void
  /** Feed the `data` of every message event on the page's window. */
  onMessage: (data: unknown) => void
  /** Stop for good. */
  dispose: () => void
}

export function createHandshake(host: HandshakeHost, options: HandshakeOptions = {}): Handshake {
  const readyTimeoutMs = options.readyTimeoutMs ?? READY_TIMEOUT_MS
  const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS
  const loadAttempts = options.loadAttempts ?? LOAD_ATTEMPTS

  let status: HandshakeStatus = 'waiting'
  let started = false
  let disposed = false
  let delivering = false
  let readyTimer: (() => void) | null = null
  let retryTimer: (() => void) | null = null
  let retryResolve: (() => void) | null = null

  function post(message: unknown): void {
    if (!disposed) host.post(message)
  }

  function stopTimers(): void {
    readyTimer?.()
    readyTimer = null
    retryTimer?.()
    retryTimer = null
    const resolve = retryResolve
    retryResolve = null
    resolve?.()
  }

  function settle(next: HandshakeStatus): void {
    status = next
    stopTimers()
  }

  function wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      retryResolve = resolve
      retryTimer = host.later(ms, () => {
        retryTimer = null
        retryResolve = null
        resolve()
      })
    })
  }

  async function deliver(): Promise<void> {
    if (disposed || delivering || status === 'sent' || status === 'received') return
    delivering = true
    try {
      for (let attempt = 0; attempt < loadAttempts; attempt += 1) {
        if (disposed) return
        const photo = await host.load()
        if (disposed) return
        if (photo) {
          post({ source: EXTENSION_SOURCE, type: 'photo', bytes: photo.bytes, mime: photo.mime })
          settle('sent')
          return
        }
        if (attempt + 1 < loadAttempts) await wait(retryDelayMs)
      }
      // Nothing waiting for this tab: stay quiet and leave the page alone.
    } finally {
      delivering = false
    }
  }

  return {
    status: () => status,

    start() {
      if (started || disposed) return
      started = true
      readyTimer = host.later(readyTimeoutMs, () => {
        readyTimer = null
        // No site listening: leave the photo pending so a reload or sign-in can pick it up.
        if (status === 'waiting') status = 'gave-up'
      })
      post({ source: EXTENSION_SOURCE, type: 'hello' })
    },

    onMessage(data: unknown) {
      if (disposed) return
      if (typeof data !== 'object' || data === null) return
      const message = data as { source?: unknown; type?: unknown }
      if (message.source !== SITE_SOURCE) return

      if (message.type === 'ready') {
        // The site says ready when its listener mounts and again in answer to our hello; either
        // order is fine, and a second one while the photo is already on its way changes nothing.
        if (status === 'sent' || status === 'received') return
        readyTimer?.()
        readyTimer = null
        status = 'ready'
        void deliver()
        return
      }

      if (message.type === 'received' && status === 'sent') {
        settle('received')
        void host.clear().catch(() => undefined)
      }
    },

    dispose() {
      disposed = true
      stopTimers()
    },
  }
}
