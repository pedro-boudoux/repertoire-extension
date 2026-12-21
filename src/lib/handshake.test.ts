import { describe, expect, it } from 'vitest'
import {
  EXTENSION_SOURCE,
  READY_TIMEOUT_MS,
  RETRY_DELAY_MS,
  SITE_SOURCE,
  createHandshake,
  type HandshakeHost,
  type PhotoBytes,
} from './handshake'

interface Posted {
  source?: unknown
  type?: unknown
  bytes?: unknown
  mime?: unknown
}

const photo = (): PhotoBytes => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer, mime: 'image/jpeg' })

/** Enough of a page to hold a conversation: what the content script posted, and a clock for timers. */
class FakeWindow implements HandshakeHost {
  readonly posted: Posted[] = []
  pending: PhotoBytes | null = null
  cleared = 0
  clock = 0
  /** Called after every post, so a test can be the site answering. */
  onPost: ((message: Posted) => void) | null = null

  private timers = new Map<number, { at: number; run: () => void }>()
  private nextTimer = 1

  post = (message: unknown): void => {
    const posted = message as Posted
    this.posted.push(posted)
    this.onPost?.(posted)
  }

  load = async (): Promise<PhotoBytes | null> => this.pending

  clear = async (): Promise<void> => {
    this.cleared += 1
    this.pending = null
  }

  later = (ms: number, run: () => void): (() => void) => {
    const id = this.nextTimer
    this.nextTimer += 1
    this.timers.set(id, { at: this.clock + ms, run })
    return () => this.timers.delete(id)
  }

  advance(ms: number): void {
    this.clock += ms
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.clock) {
        this.timers.delete(id)
        timer.run()
      }
    }
  }

  get pendingTimers(): number {
    return this.timers.size
  }

  messages(type: string): Posted[] {
    return this.posted.filter((message) => message.type === type)
  }
}

/** Let promises queued by the handshake settle. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** The site announcing itself. */
function ready(handshake: ReturnType<typeof createHandshake>): void {
  handshake.onMessage({ source: SITE_SOURCE, type: 'ready' })
}

describe('handshake', () => {
  it('says hello, hands the photo over, and forgets it only once the site confirms', async () => {
    const window = new FakeWindow()
    const photoBytes = photo()
    window.pending = photoBytes
    const handshake = createHandshake(window)

    handshake.start()
    expect(window.posted).toEqual([{ source: EXTENSION_SOURCE, type: 'hello' }])
    expect(window.pendingTimers).toBe(1) // the 20 s wait for a site

    ready(handshake)
    await settle()

    const photos = window.messages('photo')
    expect(photos).toHaveLength(1)
    expect(photos[0]?.source).toBe(EXTENSION_SOURCE)
    expect(photos[0]?.mime).toBe('image/jpeg')
    expect(photos[0]?.bytes).toBe(photoBytes.bytes) // the very same ArrayBuffer, not a copy
    expect(handshake.status()).toBe('sent')
    expect(window.cleared).toBe(0)

    handshake.onMessage({ source: SITE_SOURCE, type: 'received' })
    await settle()
    expect(window.cleared).toBe(1)
    expect(window.pending).toBeNull()
    expect(handshake.status()).toBe('received')
    expect(window.pendingTimers).toBe(0)
  })

  it('works when the site says ready before the hello has been answered', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    // The site announces itself on mount; the extension's hello may cross it.
    ready(handshake)
    ready(handshake)
    await settle()

    expect(window.messages('hello')).toHaveLength(1)
    expect(window.messages('photo')).toHaveLength(1)
  })

  it('waits for a photo that has not been stored yet', async () => {
    const window = new FakeWindow()
    const handshake = createHandshake(window)

    handshake.start()
    ready(handshake)
    await settle()
    expect(window.messages('photo')).toHaveLength(0)

    window.pending = photo()
    window.advance(RETRY_DELAY_MS)
    await settle()
    expect(window.messages('photo')).toHaveLength(1)
  })

  it('gives up after twenty seconds without a site, leaving the photo pending', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    window.advance(READY_TIMEOUT_MS - 1)
    expect(handshake.status()).toBe('waiting')

    window.advance(1)
    expect(handshake.status()).toBe('gave-up')
    await settle()
    expect(window.messages('photo')).toHaveLength(0)
    expect(window.cleared).toBe(0)
    expect(window.pending).not.toBeNull()
  })

  it('still takes a photo if the site turns up late (a slow sign-in)', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    window.advance(READY_TIMEOUT_MS)
    expect(handshake.status()).toBe('gave-up')

    ready(handshake)
    await settle()
    expect(window.messages('photo')).toHaveLength(1)
  })

  it('ignores messages from anyone but the site', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    handshake.onMessage({ source: 'someone-else', type: 'ready' })
    handshake.onMessage({ source: EXTENSION_SOURCE, type: 'ready' })
    handshake.onMessage({ type: 'ready' })
    handshake.onMessage('ready')
    handshake.onMessage(null)
    await settle()

    expect(window.messages('photo')).toHaveLength(0)
    expect(handshake.status()).toBe('waiting')
  })

  it('does not forget the photo on a received that arrives before one was sent', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    handshake.onMessage({ source: SITE_SOURCE, type: 'received' })
    await settle()

    expect(window.cleared).toBe(0)
    expect(handshake.status()).toBe('waiting')
  })

  it('sends one photo even if the site keeps saying ready', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    ready(handshake)
    ready(handshake)
    await settle()
    window.advance(RETRY_DELAY_MS)
    ready(handshake)
    await settle()

    expect(window.messages('photo')).toHaveLength(1)
  })

  it('does not hand the same photo over twice after the site has it', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    ready(handshake)
    await settle()
    handshake.onMessage({ source: SITE_SOURCE, type: 'received' })
    await settle()

    ready(handshake)
    await settle()
    expect(window.messages('photo')).toHaveLength(1)
    expect(window.cleared).toBe(1)
  })

  it('stops for good when disposed', async () => {
    const window = new FakeWindow()
    window.pending = photo()
    const handshake = createHandshake(window)

    handshake.start()
    handshake.dispose()
    ready(handshake)
    await settle()

    expect(window.messages('photo')).toHaveLength(0)
    expect(window.pendingTimers).toBe(0)
  })
})
