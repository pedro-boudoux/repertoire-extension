import { describe, expect, it } from 'vitest'
import { base64ToArrayBuffer, base64ToBytes, bytesToBase64 } from './base64'

describe('base64', () => {
  it('survives a round trip, including every byte value', () => {
    const bytes = new Uint8Array(1024)
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = index % 256
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes))
  })

  it('handles an empty photo and one longer than the encoding chunk', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('')
    const big = new Uint8Array(0x8000 * 2 + 7).fill(0xff)
    expect(base64ToBytes(bytesToBase64(big))).toHaveLength(big.length)
  })

  it('hands the page an ArrayBuffer that is exactly the photo', () => {
    const buffer = base64ToArrayBuffer(bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff])))
    expect(buffer).toBeInstanceOf(ArrayBuffer)
    expect(Array.from(new Uint8Array(buffer))).toEqual([0xff, 0xd8, 0xff])
    expect(buffer.byteLength).toBe(3)
  })
})
