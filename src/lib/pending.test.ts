import { describe, expect, it } from 'vitest'
import { PENDING_TTL_MS, isExpired, isPendingPhoto, pendingKey, pruneExpired, type PendingPhoto } from './pending'

const photo = (createdAt: number): PendingPhoto => ({ base64: 'aGk=', mime: 'image/jpeg', createdAt })

describe('pending photos', () => {
  it('are keyed by tab', () => {
    expect(pendingKey(7)).toBe('photo:7')
  })

  it('last ten minutes', () => {
    const taken = 1_700_000_000_000
    expect(isExpired(photo(taken), taken + PENDING_TTL_MS - 1)).toBe(false)
    expect(isExpired(photo(taken), taken + PENDING_TTL_MS)).toBe(true)
    expect(isExpired(photo(taken), taken + 60 * 60 * 1000)).toBe(true)
  })

  it('expire rather than linger when the clock jumps backwards', () => {
    const taken = 1_700_000_000_000
    expect(isExpired(photo(taken), taken - PENDING_TTL_MS - 1)).toBe(true)
    expect(isExpired(photo(taken), taken - 1000)).toBe(false)
  })

  it('are swept away by pruneExpired, keeping the rest', () => {
    const now = 1_700_000_000_000
    const { live, expired } = pruneExpired(
      {
        'photo:1': photo(now - 1000),
        'photo:2': photo(now - PENDING_TTL_MS - 1),
        'photo:3': photo(now - PENDING_TTL_MS),
        'photo:4': photo(now),
      },
      now,
    )
    expect(Object.keys(live)).toEqual(['photo:1', 'photo:4'])
    expect(expired).toEqual(['photo:2', 'photo:3'])
  })

  it('only trust stored values that look like a photo', () => {
    expect(isPendingPhoto(photo(Date.now()))).toBe(true)
    expect(isPendingPhoto({ base64: 'aGk=', mime: 'image/jpeg' })).toBe(false)
    expect(isPendingPhoto({ base64: 1, mime: 'image/jpeg', createdAt: 0 })).toBe(false)
    expect(isPendingPhoto(null)).toBe(false)
    expect(isPendingPhoto('photo:1')).toBe(false)
  })
})
