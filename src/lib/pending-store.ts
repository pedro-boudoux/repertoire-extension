/**
 * Where a photo waits for its tab: browser.storage.session, keyed by tab id.
 *
 * Session storage is memory-backed, invisible to content scripts and gone when the browser closes,
 * which is what the photo's promise needs. It also survives the background page being unloaded,
 * which Firefox MV3 does whenever it feels like it.
 */

import { browser } from 'wxt/browser'
import { PENDING_TTL_MS, isExpired, isPendingPhoto, pendingKey, pruneExpired, type PendingPhoto } from './pending'

async function readAll(): Promise<Record<string, PendingPhoto>> {
  const stored = (await browser.storage.session.get(null)) as Record<string, unknown>
  const photos: Record<string, PendingPhoto> = {}
  for (const [key, value] of Object.entries(stored)) {
    if (isPendingPhoto(value)) photos[key] = value
  }
  return photos
}

/** Drop everything past its ten minutes. Called before writing, so stale photos cannot pile up. */
export async function sweepPending(now = Date.now()): Promise<void> {
  const { expired } = pruneExpired(await readAll(), now)
  if (expired.length > 0) await browser.storage.session.remove(expired)
}

export async function putPending(tabId: number, photo: { base64: string; mime: string }): Promise<void> {
  const now = Date.now()
  await sweepPending(now)
  const pending: PendingPhoto = { base64: photo.base64, mime: photo.mime, createdAt: now }
  await browser.storage.session.set({ [pendingKey(tabId)]: pending })
}

export async function getPending(tabId: number, now = Date.now()): Promise<PendingPhoto | null> {
  const key = pendingKey(tabId)
  const photo = (await readAll())[key]
  if (!photo) return null
  if (isExpired(photo, now, PENDING_TTL_MS)) {
    await browser.storage.session.remove(key)
    return null
  }
  return photo
}

export async function clearPending(tabId: number): Promise<void> {
  await browser.storage.session.remove(pendingKey(tabId))
}
