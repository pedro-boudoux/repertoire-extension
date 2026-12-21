/**
 * Finds the picture the user right-clicked and reports where it sits on screen.
 *
 * This function is handed to scripting.executeScript, so it is serialised and run in the page: it
 * must not refer to anything outside its own body. Clipping happens back in the background, where
 * the maths is tested.
 */

export interface Measurement {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}

/** Firefox-only surface: menus.getTargetElement, and the targetElementId it is keyed by. */
interface FirefoxMenus {
  getTargetElement?: (targetElementId: number) => Element | null
}

export function measureImage(targetElementId: number | null, srcUrl: string): Measurement | null {
  const menus = (globalThis as unknown as { browser?: { menus?: FirefoxMenus } }).browser?.menus
  let element: Element | null = null

  if (targetElementId != null && menus?.getTargetElement) {
    try {
      // Only works in the document that holds the element, which is exactly where this runs.
      element = menus.getTargetElement(targetElementId)
    } catch {
      element = null
    }
  }

  if (!element && srcUrl) {
    // Chrome has no getTargetElement, and Firefox may have lost the element since the click.
    element = Array.from(document.images).find((image) => image.currentSrc === srcUrl || image.src === srcUrl) ?? null
  }
  if (!element) return null

  const box = element.getBoundingClientRect()
  return {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  }
}
