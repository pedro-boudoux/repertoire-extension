/**
 * Test builds only. Two small hooks that let an automated harness drive the paths a headless
 * browser cannot click: the context menu item, and the toolbar button.
 *
 * Nothing here is reachable in a normal build: the only code that imports it sits behind
 * `if (__TEST__)`, which is `false` at build time, so the whole module is dropped.
 */

import { browser } from 'wxt/browser'

/**
 * Two different namespaces, kept apart on purpose: what a test page says on the page, and what the
 * content script then sends to the background.
 */
export const TEST_SOURCE = 'repertoire-test'

/** Message types a test page posts to the window. */
export const TEST_PAGE = {
  searchImage: 'search-image',
  searchImageCrop: 'search-image-crop',
  snip: 'snip',
} as const

/** The runtime messages the content script sends to the background. */
export const TEST_RUNTIME = {
  searchImage: 'repertoire-test:search-image',
  searchImageCrop: 'repertoire-test:search-image-crop',
  snip: 'repertoire-test:snip',
} as const

/** Content script: listen on the page for a test page asking for the menu or the button. */
export function installTestHook(): void {
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const data = event.data as { source?: unknown; type?: unknown; srcUrl?: unknown } | null
    if (!data || data.source !== TEST_SOURCE) return
    const srcUrl = typeof data.srcUrl === 'string' ? data.srcUrl : undefined
    if (data.type === TEST_PAGE.searchImage && srcUrl) {
      void browser.runtime.sendMessage({ type: TEST_RUNTIME.searchImage, srcUrl })
    }
    // The screenshot-and-crop half on its own, without the fetch that usually comes first.
    if (data.type === TEST_PAGE.searchImageCrop && srcUrl) {
      void browser.runtime.sendMessage({ type: TEST_RUNTIME.searchImageCrop, srcUrl })
    }
    if (data.type === TEST_PAGE.snip) {
      void browser.runtime.sendMessage({ type: TEST_RUNTIME.snip })
    }
  })
}

export interface TestTab {
  id?: number
  windowId?: number
}

export interface TestActions {
  /** What a right-click on an image does. */
  searchImage: (srcUrl: string | undefined, tab: TestTab | undefined) => Promise<void>
  /** The same, but straight to the screenshot and crop, skipping the fetch. */
  searchImageCrop: (srcUrl: string | undefined, tab: TestTab | undefined) => Promise<void>
  /** What the toolbar button does. */
  startSnip: (tab: TestTab | undefined) => Promise<void>
}

/** Background: run the real handler for a test message. False when the message was not ours. */
export async function handleTestRequest(
  request: { type?: unknown; srcUrl?: unknown },
  tab: TestTab | undefined,
  actions: TestActions,
): Promise<boolean> {
  const srcUrl = typeof request.srcUrl === 'string' ? request.srcUrl : undefined
  if (request.type === TEST_RUNTIME.searchImage) {
    await actions.searchImage(srcUrl, tab)
    return true
  }
  if (request.type === TEST_RUNTIME.searchImageCrop) {
    await actions.searchImageCrop(srcUrl, tab)
    return true
  }
  if (request.type === TEST_RUNTIME.snip) {
    await actions.startSnip(tab)
    return true
  }
  return false
}
