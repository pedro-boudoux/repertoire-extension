/**
 * The maths behind turning a box on the page into a box in a screenshot. Kept pure so it can be
 * tested without a browser: the background asks for a visible-tab capture and then crops it.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

/** Anything smaller than this in either direction is a click or a slip, not a selection. */
export const MIN_SELECTION = 10

/**
 * The part of `rect` that is on screen. A picture scrolled half out of view is searched as the
 * half that can be seen, because that is all a screenshot holds.
 */
export function clipToViewport(rect: Rect, viewport: Size): Rect | null {
  const left = clamp(rect.x, 0, viewport.width)
  const top = clamp(rect.y, 0, viewport.height)
  const right = clamp(rect.x + rect.width, 0, viewport.width)
  const bottom = clamp(rect.y + rect.height, 0, viewport.height)
  const width = right - left
  const height = bottom - top
  if (width < 1 || height < 1) return null
  return { x: left, y: top, width, height }
}

/**
 * Where `rect` (in CSS pixels on a page `viewportWidth` wide) sits in the screenshot. The capture
 * is as wide as the page in device pixels, so the scale folds in devicePixelRatio and zoom. Rounded
 * outwards: a sliver of a neighbour is better than cutting the piece.
 */
export function cropPixels(rect: Rect, viewportWidth: number, bitmap: Size): Rect | null {
  if (!(viewportWidth > 0) || !(bitmap.width > 0) || !(bitmap.height > 0)) return null
  const scale = bitmap.width / viewportWidth
  const left = clamp(Math.floor(rect.x * scale), 0, bitmap.width)
  const top = clamp(Math.floor(rect.y * scale), 0, bitmap.height)
  const right = clamp(Math.ceil((rect.x + rect.width) * scale), 0, bitmap.width)
  const bottom = clamp(Math.ceil((rect.y + rect.height) * scale), 0, bitmap.height)
  const width = right - left
  const height = bottom - top
  if (width < 1 || height < 1) return null
  return { x: left, y: top, width, height }
}

/** A selection small enough to be a stray click rather than a deliberate box. */
export function isTooSmall(rect: Rect): boolean {
  return rect.width < MIN_SELECTION || rect.height < MIN_SELECTION
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high)
}
