import { describe, it, expect } from 'vitest'
import { POST_MAX_IMAGES, normalizePostImageUrls, validatePostImage } from './postImages'

const MB = 1024 * 1024

describe('validatePostImage', () => {
  it('accepts the supported image types at or below 5 MB', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) {
      expect(validatePostImage({ type, size: 5 * MB })).toBeNull()
    }
  })

  it('rejects other types, an empty file and an oversized image, naming its size', () => {
    expect(validatePostImage({ type: 'application/pdf', size: 1024 })).toMatch(/PNG/)
    expect(validatePostImage({ type: 'image/svg+xml', size: 1024 })).toMatch(/PNG/)

    expect(validatePostImage({ type: 'image/png', size: 0 })).toMatch(/empty/)
    expect(validatePostImage({ type: 'image/png', size: 5 * MB + 1 })).toMatch(/5 MB/)
    expect(validatePostImage({ type: 'image/png', size: 6 * MB })).toContain('6.0 MB')
  })

  it('treats a missing type or size as invalid instead of accepting it', () => {
    expect(validatePostImage({})).toMatch(/PNG/)
    expect(validatePostImage({ type: 'image/png' })).toMatch(/empty/)
  })
})

describe('normalizePostImageUrls', () => {
  it('keeps http(s) URLs, trims them and drops anything else', () => {
    expect(normalizePostImageUrls(['https://cdn.test/a.webp', ' http://cdn.test/b.jpg '])).toEqual([
      'https://cdn.test/a.webp',
      'http://cdn.test/b.jpg',
    ])
    expect(normalizePostImageUrls(['javascript:alert(1)', 'not a url', 42, null])).toEqual([])
  })

  it('caps a post at the four images the posts table allows', () => {
    expect(POST_MAX_IMAGES).toBe(4)

    const urls = Array.from({ length: 7 }, (_, index) => `https://cdn.test/${index + 1}.webp`)
    expect(normalizePostImageUrls(urls)).toEqual(urls.slice(0, 4))
  })

  it('returns an empty list when the value is not an array', () => {
    expect(normalizePostImageUrls(undefined)).toEqual([])
    expect(normalizePostImageUrls(null)).toEqual([])
    expect(normalizePostImageUrls('https://cdn.test/a.webp')).toEqual([])
  })
})
