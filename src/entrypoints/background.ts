/**
 * The background page: the one place that touches a photo. It takes the photo (fetched, or cut
 * out of a screenshot), parks it in storage.session under the id of a new tab, and opens the
 * catalog. It never talks to the Repertoire API: the site does that, signed in, from its own page.
 */

import { browser } from 'wxt/browser'
import { bytesToBase64 } from '@/lib/base64'
import type { Rect, Size } from '@/lib/crop'
import { MESSAGE } from '@/lib/messages'
import { measureImage, type Measurement } from '@/lib/measure'
import { photoFromScreen, photoFromUrl, type Photo } from '@/lib/photo'
import { clearPending, getPending, putPending, sweepPending } from '@/lib/pending-store'
import { catalogUrl } from '@/lib/site'
import { handleTestRequest } from '@/lib/test-hooks'

const MENU_ID = 'repertoire-search-image'
/** WXT puts unlisted scripts at the root of the extension. */
const SNIP_SCRIPT = '/snip.js'
const DEFAULT_TITLE = 'Snip something to search on Repertoire'
const BADGE_MS = 4000
/** Stops a double click on the button from injecting the overlay twice; the overlay also checks. */
const SNIP_GUARD_MS = 5000

const snipsInFlight = new Set<number>()

interface SnipRequest {
  rect: Rect
  viewport: Size
}

export default defineBackground(() => {
  // Menus outlive the background page, so this only has to happen when the extension starts.
  void setupMenu()
  browser.runtime.onInstalled.addListener(() => void setupMenu())
  browser.runtime.onStartup.addListener(() => void sweepPending())
  browser.tabs.onRemoved.addListener((tabId) => {
    snipsInFlight.delete(tabId)
    void clearPending(tabId)
  })

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU_ID) return
    // Firefox-only, and only when the click was on an image.
    const targetElementId = (info as { targetElementId?: number }).targetElementId ?? null
    void searchImage(info.srcUrl, targetElementId, tab)
  })

  // Also what Alt+Shift+S does: _execute_action presses the button.
  browser.action.onClicked.addListener((tab) => void startSnip(tab))

  browser.runtime.onMessage.addListener((message, sender) => handleMessage(message, sender))

  void sweepPending()
})

async function setupMenu(): Promise<void> {
  try {
    // Idempotent across background reloads without leaving a duplicate id behind.
    await browser.contextMenus.removeAll()
    browser.contextMenus.create({ id: MENU_ID, title: 'Search on Repertoire', contexts: ['image'] })
  } catch {
    // A menu that cannot be created is not worth an error the user cannot act on.
  }
}

async function handleMessage(message: unknown, sender: { tab?: { id?: number } }): Promise<unknown> {
  if (typeof message !== 'object' || message === null) return undefined
  const request = message as { type?: unknown }
  const tab = sender.tab

  switch (request.type) {
    case MESSAGE.pending:
      return tab?.id != null ? await getPending(tab.id) : null

    case MESSAGE.cleared:
      if (tab?.id != null) await clearPending(tab.id)
      return { ok: true }

    case MESSAGE.snip: {
      if (tab?.id == null) return { ok: false }
      const { rect, viewport } = request as Partial<SnipRequest>
      if (!rect || !viewport) return { ok: false }
      return await finishSnip(tab.id, { rect, viewport })
    }

    case MESSAGE.snipCancelled:
      if (tab?.id != null) snipsInFlight.delete(tab.id)
      return { ok: true }
  }

  // Test builds only: the same code paths, driven without a real menu or toolbar click. The whole
  // module behind this is dropped from a normal build, since `__TEST__` is false there.
  if (__TEST__) {
    const actions = {
      searchImage: (srcUrl: string | undefined, tab: { id?: number; windowId?: number } | undefined) =>
        searchImage(srcUrl, null, tab),
      startSnip,
    }
    const handled = await handleTestRequest(request, tab, actions)
    if (handled) return { ok: true }
  }

  return undefined
}

/** Right-click on an image, or the test hook standing in for it. */
async function searchImage(
  srcUrl: string | undefined,
  targetElementId: number | null,
  tab: { id?: number; windowId?: number } | undefined,
): Promise<void> {
  if (tab?.id == null) return
  try {
    const photo = await photoFor(srcUrl, targetElementId, tab)
    if (!photo) {
      await flash(tab.id, 'No photo to search there')
      return
    }
    await handOver(photo, tab)
  } catch {
    await flash(tab.id, 'That photo could not be read')
  }
}

async function photoFor(
  srcUrl: string | undefined,
  targetElementId: number | null,
  tab: { id?: number; windowId?: number },
): Promise<Photo | null> {
  if (srcUrl) {
    const fetched = await photoFromUrl(srcUrl)
    if (fetched) return fetched
  }

  const measurement = await measure(tab, targetElementId, srcUrl ?? '')
  if (!measurement) return null
  return photoFromScreen(
    measurement,
    { width: measurement.viewportWidth, height: measurement.viewportHeight },
    () => capture(tab),
  )
}

async function measure(
  tab: { id?: number },
  targetElementId: number | null,
  srcUrl: string,
): Promise<Measurement | null> {
  if (tab.id == null) return null
  try {
    const [injection] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: measureImage,
      args: [targetElementId, srcUrl],
    })
    return (injection?.result as Measurement | null | undefined) ?? null
  } catch {
    // The page cannot be scripted (about:, addons.mozilla.org, the PDF viewer).
    return null
  }
}

function capture(tab: { windowId?: number }): Promise<string> {
  return browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
}

/** Toolbar button or Alt+Shift+S: dim the page and let the user drag a box. */
async function startSnip(tab: { id?: number } | undefined): Promise<void> {
  if (tab?.id == null) return
  const tabId = tab.id
  if (snipsInFlight.has(tabId)) return
  snipsInFlight.add(tabId)
  setTimeout(() => snipsInFlight.delete(tabId), SNIP_GUARD_MS)
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: [SNIP_SCRIPT] })
  } catch {
    snipsInFlight.delete(tabId)
    await flash(tabId, 'Repertoire cannot snip this page')
  }
}

async function finishSnip(tabId: number, box: SnipRequest): Promise<{ ok: boolean }> {
  snipsInFlight.delete(tabId)
  const tab = await browser.tabs.get(tabId).catch(() => null)
  if (!tab) return { ok: false }
  const photo = await photoFromScreen(box.rect, box.viewport, () => capture(tab))
  if (!photo) {
    await flash(tabId, 'Nothing to search there')
    return { ok: false }
  }
  await handOver(photo, tab)
  return { ok: true }
}

/** Park the photo for the new tab, then open the catalog right after the tab it came from. */
async function handOver(photo: Photo, from: { id?: number; index?: number }): Promise<void> {
  const tab = await browser.tabs.create({
    url: catalogUrl(__SITE__),
    index: (from.index ?? 0) + 1,
    active: true,
    openerTabId: from.id,
  })
  if (tab.id == null) return
  await putPending(tab.id, { base64: bytesToBase64(photo.bytes), mime: photo.mime })
}

/** A short "not here" on the toolbar button: no notification permission, nothing to dismiss. */
async function flash(tabId: number, title: string): Promise<void> {
  try {
    await browser.action.setBadgeBackgroundColor({ tabId, color: '#000000' })
    await browser.action.setBadgeText({ tabId, text: '!' })
    await browser.action.setTitle({ tabId, title })
    setTimeout(() => {
      void browser.action.setBadgeText({ tabId, text: '' }).catch(() => undefined)
      void browser.action.setTitle({ tabId, title: DEFAULT_TITLE }).catch(() => undefined)
    }, BADGE_MS)
  } catch {
    // The tab is gone; nothing to show and nothing to do.
  }
}
