/**
 * Photos cross from the background to the site as base64 text: runtime messaging and
 * storage.session both handle strings everywhere, and the page is handed real bytes at the end.
 */

/** Big enough to be quick, small enough that String.fromCharCode is not called with too many args. */
const CHUNK = 0x8000

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK))
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * A real ArrayBuffer, owned by the page's realm once posted: the site checks
 * `bytes instanceof ArrayBuffer`, and a view would not pass.
 */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  return base64ToBytes(base64).buffer
}
