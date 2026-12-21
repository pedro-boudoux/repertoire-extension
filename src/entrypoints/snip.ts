/**
 * The snipping overlay. Injected by the background when the toolbar button is pressed (or
 * Alt+Shift+S), it dims the page, lets the user drag a box around a piece, and then hands the box
 * to the background, which takes the screenshot. Removed before the screenshot is taken, so the
 * dimming and the border never end up in the photo.
 */

import { browser } from 'wxt/browser'
import { clipToViewport, isTooSmall, type Rect } from '@/lib/crop'
import { MESSAGE } from '@/lib/messages'

const HOST_ID = 'repertoire-snip'
const HINT = 'drag around the piece · esc to cancel'

export default defineUnlistedScript(() => {
  // Clicked twice: the overlay is already up.
  if (document.getElementById(HOST_ID)) return

  const host = document.createElement('div')
  host.id = HOST_ID
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;pointer-events:auto;'
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = `
    <style>
      * { box-sizing: border-box; }
      .dim { position: fixed; background: rgba(0, 0, 0, 0.45); }
      .box { position: fixed; border: 1px solid #fff; display: none; }
      .hint {
        position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%);
        background: #000; color: #fff; padding: 1px 6px; white-space: nowrap;
        font: 11px/16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        letter-spacing: 0.01em;
      }
    </style>
    <div class="dim top"></div>
    <div class="dim bottom"></div>
    <div class="dim left"></div>
    <div class="dim right"></div>
    <div class="box"></div>
    <div class="hint">${HINT}</div>
  `

  const panels = {
    top: part('.top'),
    bottom: part('.bottom'),
    left: part('.left'),
    right: part('.right'),
  }
  const box = part('.box')

  let origin: { x: number; y: number } | null = null
  let selection: Rect | null = null
  let finished = false

  paint(null)
  document.documentElement.appendChild(host)

  const listeners: Array<[string, EventListener, boolean]> = [
    ['mousedown', (event) => onMouseDown(event as MouseEvent), true],
    ['mousemove', (event) => onMouseMove(event as MouseEvent), true],
    ['mouseup', (event) => onMouseUp(event as MouseEvent), true],
    ['click', swallow, true],
    ['contextmenu', swallow, true],
    ['keydown', (event) => onKeyDown(event as KeyboardEvent), true],
  ]
  for (const [type, listener, capture] of listeners) window.addEventListener(type, listener, capture)

  function part(selector: string): HTMLElement {
    const element = shadow.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`snip overlay is missing ${selector}`)
    return element
  }

  function place(element: HTMLElement, rect: Rect): void {
    element.style.left = `${rect.x}px`
    element.style.top = `${rect.y}px`
    element.style.width = `${rect.width}px`
    element.style.height = `${rect.height}px`
    element.style.display = 'block'
  }

  /** Four dim panels around the selection, so the selected part shows the page untouched. */
  function paint(rect: Rect | null): void {
    const width = window.innerWidth
    const height = window.innerHeight
    if (!rect) {
      place(panels.top, { x: 0, y: 0, width, height })
      place(panels.bottom, { x: 0, y: 0, width: 0, height: 0 })
      place(panels.left, { x: 0, y: 0, width: 0, height: 0 })
      place(panels.right, { x: 0, y: 0, width: 0, height: 0 })
      box.style.display = 'none'
      return
    }
    place(panels.top, { x: 0, y: 0, width, height: rect.y })
    place(panels.bottom, { x: 0, y: rect.y + rect.height, width, height: height - (rect.y + rect.height) })
    place(panels.left, { x: 0, y: rect.y, width: rect.x, height: rect.height })
    place(panels.right, { x: rect.x + rect.width, y: rect.y, width: width - (rect.x + rect.width), height: rect.height })
    place(box, rect)
  }

  function selectionBetween(from: { x: number; y: number }, to: { x: number; y: number }): Rect | null {
    const raw: Rect = {
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y),
      width: Math.abs(to.x - from.x),
      height: Math.abs(to.y - from.y),
    }
    return clipToViewport(raw, { width: window.innerWidth, height: window.innerHeight })
  }

  function onMouseDown(event: MouseEvent): void {
    event.preventDefault()
    event.stopPropagation()
    if (event.button !== 0) return
    origin = { x: event.clientX, y: event.clientY }
    selection = null
    paint(null)
  }

  function onMouseMove(event: MouseEvent): void {
    if (!origin) return
    event.preventDefault()
    event.stopPropagation()
    selection = selectionBetween(origin, { x: event.clientX, y: event.clientY })
    paint(selection)
  }

  function onMouseUp(event: MouseEvent): void {
    if (!origin) return
    event.preventDefault()
    event.stopPropagation()
    const rect = selectionBetween(origin, { x: event.clientX, y: event.clientY })
    origin = null
    selection = null
    if (!rect || isTooSmall(rect)) {
      // A click, or a slip: stay up and let the user try again.
      paint(null)
      return
    }
    finish(rect)
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }

  /** Clicks and the context menu belong to the overlay while it is up. */
  function swallow(event: Event): void {
    event.preventDefault()
    event.stopPropagation()
  }

  function finish(rect: Rect): void {
    if (finished) return
    const viewport = { width: window.innerWidth, height: window.innerHeight }
    cleanup()
    // Two frames so the dimming and the border are painted out before the screenshot is taken.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void browser.runtime.sendMessage({ type: MESSAGE.snip, rect, viewport }).catch(() => undefined)
      })
    })
  }

  function cancel(): void {
    if (finished) return
    cleanup()
    void browser.runtime.sendMessage({ type: MESSAGE.snipCancelled }).catch(() => undefined)
  }

  function cleanup(): void {
    finished = true
    for (const [type, listener, capture] of listeners) window.removeEventListener(type, listener, capture)
    host.remove()
  }
})
