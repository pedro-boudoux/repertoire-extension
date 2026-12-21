/**
 * Draws the toolbar icon: a viewfinder (four corner brackets around a small circle), white on a
 * black square. Writes public/icon/icon.svg, which Firefox uses as it is, and the PNG sizes Chrome
 * will want later. No image libraries: the shapes are strokes, so each pixel is a distance test.
 *
 *   node scripts/make-icons.mjs
 */

import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SIZE = 16
const STROKE = 1.2
const HALF = STROKE / 2
const CIRCLE = { x: 8, y: 8, radius: 2.5 }
const BRACKETS = [
  [[1.5, 5.5], [1.5, 1.5], [5.5, 1.5]],
  [[10.5, 1.5], [14.5, 1.5], [14.5, 5.5]],
  [[14.5, 10.5], [14.5, 14.5], [10.5, 14.5]],
  [[5.5, 14.5], [1.5, 14.5], [1.5, 10.5]],
]
const PATH = 'M1.5 5.5v-4h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4'
const PNG_SIZES = [16, 32, 48, 128]

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'icon')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="#000"/>
  <path d="${PATH}" fill="none" stroke="#fff" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="${CIRCLE.x}" cy="${CIRCLE.y}" r="${CIRCLE.radius}" fill="none" stroke="#fff" stroke-width="${STROKE}"/>
</svg>
`

/** Distance from a point to a line segment, with the round caps the SVG asks for. */
function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** 1 where the point is painted white, 0 where it stays black. */
function ink(x, y) {
  for (const bracket of BRACKETS) {
    for (let index = 0; index + 1 < bracket.length; index += 1) {
      if (distanceToSegment(x, y, bracket[index], bracket[index + 1]) <= HALF) return 1
    }
  }
  const fromCentre = Math.hypot(x - CIRCLE.x, y - CIRCLE.y)
  return Math.abs(fromCentre - CIRCLE.radius) <= HALF ? 1 : 0
}

/** One PNG, truecolour, no alpha, 8 bits per channel, supersampled for smooth edges. */
function png(size) {
  const samples = 4
  const rows = []
  for (let py = 0; py < size; py += 1) {
    const row = Buffer.alloc(1 + size * 3) // leading filter byte: none
    for (let px = 0; px < size; px += 1) {
      let covered = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = ((px + (sx + 0.5) / samples) / size) * SIZE
          const y = ((py + (sy + 0.5) / samples) / size) * SIZE
          covered += ink(x, y)
        }
      }
      const value = Math.round((covered / (samples * samples)) * 255)
      row[1 + px * 3] = value
      row[2 + px * 3] = value
      row[3 + px * 3] = value
    }
    rows.push(row)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

const TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'icon.svg'), svg)
for (const size of PNG_SIZES) writeFileSync(join(outDir, `${size}.png`), png(size))
console.log(`wrote public/icon/icon.svg and ${PNG_SIZES.join(', ')}.png`)
