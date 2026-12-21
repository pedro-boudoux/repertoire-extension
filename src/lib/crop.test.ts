import { describe, expect, it } from 'vitest'
import { MIN_SELECTION, clipToViewport, cropPixels, isTooSmall } from './crop'

const viewport = { width: 800, height: 600 }

describe('clipToViewport', () => {
  it('leaves a box that is fully on screen alone', () => {
    expect(clipToViewport({ x: 10, y: 20, width: 100, height: 50 }, viewport)).toEqual({ x: 10, y: 20, width: 100, height: 50 })
  })

  it('cuts a picture that hangs off the right and bottom edges down to the visible part', () => {
    expect(clipToViewport({ x: 700, y: 500, width: 300, height: 300 }, viewport)).toEqual({ x: 700, y: 500, width: 100, height: 100 })
  })

  it('cuts a picture that starts above and left of the viewport', () => {
    expect(clipToViewport({ x: -50, y: -40, width: 200, height: 120 }, viewport)).toEqual({ x: 0, y: 0, width: 150, height: 80 })
  })

  it('gives up when nothing of the box is on screen', () => {
    expect(clipToViewport({ x: 900, y: 100, width: 100, height: 100 }, viewport)).toBeNull()
    expect(clipToViewport({ x: -200, y: -200, width: 100, height: 100 }, viewport)).toBeNull()
  })

  it('gives up on a box with no area', () => {
    expect(clipToViewport({ x: 10, y: 10, width: 0, height: 40 }, viewport)).toBeNull()
  })
})

describe('cropPixels', () => {
  it('scales a CSS box into screenshot pixels', () => {
    const bitmap = { width: 1600, height: 1200 } // devicePixelRatio 2
    expect(cropPixels({ x: 100, y: 50, width: 200, height: 100 }, 800, bitmap)).toEqual({ x: 200, y: 100, width: 400, height: 200 })
  })

  it('handles zoom as well as devicePixelRatio, since both only change the ratio', () => {
    const bitmap = { width: 1200, height: 900 } // 150%
    expect(cropPixels({ x: 0, y: 0, width: 800, height: 600 }, 800, bitmap)).toEqual({ x: 0, y: 0, width: 1200, height: 900 })
  })

  it('rounds outwards, so a fractional box does not lose its edge', () => {
    expect(cropPixels({ x: 10.4, y: 20.6, width: 30.2, height: 10.1 }, 800, { width: 800, height: 600 })).toEqual({
      x: 10,
      y: 20,
      width: 31,
      height: 11,
    })
  })

  it('never leaves the screenshot', () => {
    expect(cropPixels({ x: 790, y: 590, width: 100, height: 100 }, 800, { width: 800, height: 600 })).toEqual({
      x: 790,
      y: 590,
      width: 10,
      height: 10,
    })
  })

  it('gives up when there is nothing to crop', () => {
    expect(cropPixels({ x: 10, y: 10, width: 10, height: 10 }, 0, { width: 800, height: 600 })).toBeNull()
    expect(cropPixels({ x: 10, y: 10, width: 10, height: 10 }, 800, { width: 0, height: 0 })).toBeNull()
    expect(cropPixels({ x: 900, y: 10, width: 10, height: 10 }, 800, { width: 800, height: 600 })).toBeNull()
  })
})

describe('isTooSmall', () => {
  it('treats a stray click as nothing', () => {
    expect(isTooSmall({ x: 0, y: 0, width: MIN_SELECTION - 1, height: 40 })).toBe(true)
    expect(isTooSmall({ x: 0, y: 0, width: 40, height: MIN_SELECTION - 1 })).toBe(true)
  })

  it('accepts a deliberate box', () => {
    expect(isTooSmall({ x: 0, y: 0, width: MIN_SELECTION, height: MIN_SELECTION })).toBe(false)
  })
})
