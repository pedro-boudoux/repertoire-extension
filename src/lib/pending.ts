/**
 * A photo waiting for the Repertoire tab to pick it up. Held in browser.storage.session (never on
 * disk, gone when the browser closes) and dropped ten minutes after it was taken, so a forgotten
 * snip cannot turn up much later. Pure helpers: the storage half lives in pending-store.ts.
 */

export const PENDING_TTL_MS = 10 * 60 * 1000

export interface PendingPhoto {
  /** The photo itself, base64 encoded: storage.session is happier with strings than buffers. */
  base64: string
  mime: string
  /** When it was taken, in ms since the epoch. */
  createdAt: number
}

export function pendingKey(tabId: number): string {
  return `photo:${tabId}`
}

/**
 * Old enough to forget. A timestamp from the future means the clock moved, and the photo could sit
 * there for as long as the jump, so that counts as expired too.
 */
export function isExpired(photo: PendingPhoto, now: number, ttl = PENDING_TTL_MS): boolean {
  const age = now - photo.createdAt
  return age >= ttl || age < -ttl
}

/** Split stored photos into the ones still worth keeping and the keys that should go. */
export function pruneExpired(
  entries: Record<string, PendingPhoto>,
  now: number,
  ttl = PENDING_TTL_MS,
): { live: Record<string, PendingPhoto>; expired: string[] } {
  const live: Record<string, PendingPhoto> = {}
  const expired: string[] = []
  for (const [key, photo] of Object.entries(entries)) {
    if (isExpired(photo, now, ttl)) expired.push(key)
    else live[key] = photo
  }
  return { live, expired }
}

/** A stored value is only usable if it looks like a photo this extension wrote. */
export function isPendingPhoto(value: unknown): value is PendingPhoto {
  if (typeof value !== 'object' || value === null) return false
  const photo = value as Partial<PendingPhoto>
  return typeof photo.base64 === 'string' && typeof photo.mime === 'string' && typeof photo.createdAt === 'number'
}
