/**
 * What the extension's own parts say to each other. Strings rather than numbers, so a stray
 * message from another extension (or a page) never matches by accident.
 */
export const MESSAGE = {
  /** Content script → background: the photo waiting for this tab, if any. */
  pending: 'repertoire:pending',
  /** Content script → background: the site has the photo, forget it. */
  cleared: 'repertoire:cleared',
  /** Snip overlay → background: here is the box that was dragged. */
  snip: 'repertoire:snip',
  /** Snip overlay → background: nothing was dragged. */
  snipCancelled: 'repertoire:snip-cancelled',
  /** Test builds only: drive the right-click path without a real context menu. */
  testSearchImage: 'repertoire-test:search-image',
  /** Test builds only: start snipping without a real toolbar click. */
  testSnip: 'repertoire-test:snip',
} as const

/** The window-message source test pages use to reach the test-only hooks. */
export const TEST_SOURCE = 'repertoire-test'
