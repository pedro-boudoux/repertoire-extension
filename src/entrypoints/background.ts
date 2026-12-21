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
const MENU_TITLE = 'Search on Repertoire'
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
  // Menus outlive the background, so this only has to happen when the extension starts.
  setupMenu()
  browser.runtime.onInstalled.addListener(() => setupMenu())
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

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Chrome's listener cannot return a promise, so the answer goes through sendResponse and
    // `true` holds the channel open. Firefox accepts the same shape.
    handleMessage(message, sender).then(
      (result) => sendResponse(result),
      () => sendResponse(undefined),
    )
    return true
  })

  void sweepPending()
})

/**
 * Create the right-click item, once. Menus live in the browser, not the background: Firefox keeps
 * them while its background page unloads, and Chrome keeps them while its service worker sleeps, so
 * a second create is normal. Chrome also drops them when the browser closes, which is why this runs
 * on every start rather than only on install.
 */
function setupMenu(): void {
  const create = () =>
    browser.contextMenus.create({ id: MENU_ID, title: MENU_TITLE, contexts: ['image'] }, () => {
      if (!browser.runtime.lastError) return
      // Already there: the title is the only thing that could have changed since.
      browser.contextMenus.update(MENU_ID, { title: MENU_TITLE }, () => void browser.runtime.lastError)
    })
  try {
    create()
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
      searchImageCrop: (srcUrl: string | undefined, tab: { id?: number; windowId?: number } | undefined) =>
        searchImageByCrop(srcUrl, null, tab),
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
  await clearBadge(tab.id)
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

/** The screenshot half of the same path: measure the picture on the page, then crop the capture. */
async function searchImageByCrop(
  srcUrl: string | undefined,
  targetElementId: number | null,
  tab: { id?: number; windowId?: number } | undefined,
): Promise<void> {
  if (tab?.id == null) return
  await clearBadge(tab.id)
  try {
    const photo = await photoFromScreenElement(srcUrl, targetElementId, tab)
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
  return photoFromScreenElement(srcUrl, targetElementId, tab)
}

/** Measure the picture on the page, capture the tab, and cut the picture out of it. */
async function photoFromScreenElement(
  srcUrl: string | undefined,
  targetElementId: number | null,
  tab: { id?: number; windowId?: number },
): Promise<Photo | null> {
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
  await clearBadge(tabId)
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
    setTimeout(() => void clearBadge(tabId), BADGE_MS)
  } catch {
    // The tab is gone; nothing to show and nothing to do.
  }
}

/**
 * Back to the plain button. Called when the timeout fires and again when the user tries again:
 * Chrome stops a service worker whenever it likes, taking a pending timeout with it.
 */
async function clearBadge(tabId: number): Promise<void> {
  try {
    await browser.action.setBadgeText({ tabId, text: '' })
    await browser.action.setTitle({ tabId, title: DEFAULT_TITLE })
  } catch {
    // The tab is gone; nothing to clear.
  }
}
