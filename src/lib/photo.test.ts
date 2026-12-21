import { describe, expect, it } from 'vitest'
import { MAX_IMAGE_BYTES, imageMime } from './photo'
import { blobFromDataUrl } from './photo'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const base64 = btoa(String.fromCharCode(...png))

describe('imageMime', () => {
  it('takes the type out of a header that carries parameters', () => {
    expect(imageMime('image/png; charset=binary')).toBe('image/png')
    expect(imageMime('IMAGE/JPEG')).toBe('image/jpeg')
  })

  it('refuses anything that is not an image', () => {
    expect(imageMime('text/html')).toBeNull()
    expect(imageMime('')).toBeNull()
  })
})

describe('blobFromDataUrl', () => {
  it('reads a base64 data URL', async () => {
    const blob = blobFromDataUrl(`data:image/png;base64,${base64}`)
    expect(blob?.type).toBe('image/png')
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(png)
  })

  it('reads a percent-encoded one', async () => {
    const blob = blobFromDataUrl('data:image/svg+xml,%3Csvg%20width%3D%221%22/%3E')
    expect(blob?.type).toBe('image/svg+xml')
    expect(await blob!.text()).toBe('<svg width="1"/>')
  })

  it('refuses anything that is not an image, or not a data URL', () => {
    expect(blobFromDataUrl('data:text/html;base64,PGgxPg==')).toBeNull()
    expect(blobFromDataUrl('https://example.com/a.png')).toBeNull()
    expect(blobFromDataUrl('data:image/png;base64')).toBeNull()
    expect(blobFromDataUrl('data:image/png;base64,%%%')).toBeNull()
  })

  it('knows the size limit it is up against', () => {
    expect(MAX_IMAGE_BYTES).toBe(15 * 1024 * 1024)
  })
})
