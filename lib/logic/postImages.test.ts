import { describe, it, expect } from 'vitest'
import { ANNOUNCEMENT_MAX_IMAGES, validateAnnouncementImage } from './announcements'
import { POST_MAX_IMAGES, normalizePostImageUrls, validatePostImage } from './postImages'

describe('post image rules', () => {
  it('are the announcement rules themselves, not a second copy of them', () => {
    // The MIME and size cases are covered by lib/logic/announcements.test.ts.
    // What matters here is that a post cannot accept a file an announcement
    // rejects (or the reverse), because nothing else keeps the two in step.
    expect(validatePostImage).toBe(validateAnnouncementImage)
    expect(POST_MAX_IMAGES).toBe(ANNOUNCEMENT_MAX_IMAGES)
  })

  it('caps a post at the four images the posts table allows', () => {
    expect(POST_MAX_IMAGES).toBe(4)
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
    const urls = Array.from({ length: 7 }, (_, index) => `https://cdn.test/${index + 1}.webp`)
    expect(normalizePostImageUrls(urls)).toEqual(urls.slice(0, 4))
  })

  it('returns an empty list when the value is not an array', () => {
    expect(normalizePostImageUrls(undefined)).toEqual([])
    expect(normalizePostImageUrls(null)).toEqual([])
    expect(normalizePostImageUrls('https://cdn.test/a.webp')).toEqual([])
  })
})
