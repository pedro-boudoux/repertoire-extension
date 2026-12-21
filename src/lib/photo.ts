/**
 * Turning whatever the user pointed at into the one thing the site accepts: a JPEG.
 *
 * Two sources, one output. Either the picture's own bytes can be fetched (data: URLs, servers that
 * allow cross-origin reads), or the visible tab is screenshotted and cropped. Both are decoded and
 * re-encoded here, which drops EXIF (location, camera) and keeps the photo small. The site shrinks
 * to 1024 px before it uploads, so 2048 is generous and still cheap.
 */

import { clipToViewport, cropPixels, type Rect, type Size } from './crop'
import { base64ToBytes } from './base64'

/** Refuse anything bigger than this, before or after downloading it. */
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024
/** Longest side of the JPEG handed over. */
export const MAX_SIDE = 2048
export const JPEG_QUALITY = 0.92

export interface Photo {
  bytes: Uint8Array
  mime: string
}

/** `image/png; charset=binary` → `image/png`; anything that is not an image → null. */
export function imageMime(type: string): string | null {
  const mime = type.split(';')[0]?.trim().toLowerCase() ?? ''
  return mime.startsWith('image/') ? mime : null
}

/**
 * The picture behind a URL, read straight from the background. Works for data: URLs and for
 * servers that let the extension read them; null otherwise, so the caller can fall back to a
 * screenshot.
 */
export async function photoFromUrl(url: string): Promise<Photo | null> {
  // Chrome's service worker refuses to fetch data: URLs at all, so they are decoded here, which
  // also avoids a pointless copy in Firefox.
  if (url.startsWith('data:')) return photoFromDataUrl(url)

  let response: Response
  try {
    response = await fetch(url, { credentials: 'omit' })
  } catch {
    return null
  }
  if (!response.ok) return null
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return null

  let blob: Blob
  try {
    blob = await response.blob()
  } catch {
    return null
  }
  if (blob.size === 0 || blob.size > MAX_IMAGE_BYTES) return null
  if (!imageMime(blob.type)) return null
  return jpegFrom(blob, null)
}

/** `data:image/png;base64,…` decoded in place, without a fetch. */
async function photoFromDataUrl(url: string): Promise<Photo | null> {
  const blob = blobFromDataUrl(url)
  if (!blob || blob.size === 0 || blob.size > MAX_IMAGE_BYTES) return null
  return jpegFrom(blob, null)
}

/**
 * The part of the visible tab inside `rect`, cropped out of a screenshot. `capture` returns the
 * screenshot as a data URL; `viewport` is the page's inner size, which is how the screenshot's
 * device pixels are mapped back to CSS pixels.
 */
export async function photoFromScreen(
  rect: Rect,
  viewport: Size,
  capture: () => Promise<string>,
): Promise<Photo | null> {
  const visible = clipToViewport(rect, viewport)
  if (!visible) return null

  let screenshot: string
  try {
    screenshot = await capture()
  } catch {
    return null
  }
  const blob = blobFromDataUrl(screenshot)
  if (!blob) return null
  return jpegFrom(blob, { rect: visible, viewport })
}

/** Decode, optionally crop, scale down, and encode as JPEG. */
async function jpegFrom(blob: Blob, crop: { rect: Rect; viewport: Size } | null): Promise<Photo | null> {
  const bitmap = await decode(blob)
  if (!bitmap) return null
  try {
    const box = crop
      ? cropPixels(crop.rect, crop.viewport.width, { width: bitmap.width, height: bitmap.height })
      : { x: 0, y: 0, width: bitmap.width, height: bitmap.height }
    if (!box) return null
    return await encode(bitmap, box)
  } finally {
    bitmap.close()
  }
}

async function decode(blob: Blob): Promise<ImageBitmap | null> {
  try {
    // Honours EXIF orientation, so a phone photo is not handed over sideways.
    return await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    try {
      return await createImageBitmap(blob)
    } catch {
      return null
    }
  }
}

async function encode(bitmap: ImageBitmap, box: Rect): Promise<Photo | null> {
  const scale = Math.min(1, MAX_SIDE / Math.max(box.width, box.height))
  const width = Math.max(1, Math.round(box.width * scale))
  const height = Math.max(1, Math.round(box.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(bitmap, box.x, box.y, box.width, box.height, 0, 0, width, height)
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
  return { bytes: new Uint8Array(await jpeg.arrayBuffer()), mime: 'image/jpeg' }
}

/** The blob inside a data: URL, base64 or percent-encoded, or null if it is not an image. */
export function blobFromDataUrl(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return null
  const header = dataUrl.slice(0, comma)
  const mime = imageMime(/^data:([^;,]+)/.exec(header)?.[1] ?? '')
  if (!mime) return null
  const body = dataUrl.slice(comma + 1)
  try {
    // Base64 is the usual form; a percent-encoded payload is rarer but legal.
    if (header.endsWith(';base64')) return new Blob([base64ToBytes(body)], { type: mime })
    return new Blob([decodeURIComponent(body)], { type: mime })
  } catch {
    return null
  }
}
