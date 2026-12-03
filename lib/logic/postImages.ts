/**
 * Post image rules
 *
 * A post attaches images under exactly the rules an announcement uses — the
 * same types, the same 5 MB ceiling and the same four-image cap — so these
 * wrappers delegate to the one implementation in lib/logic/announcements.ts
 * instead of keeping a second copy that could drift from it.
 */
import {
  ANNOUNCEMENT_MAX_IMAGES,
  normalizeImageUrls,
  validateAnnouncementImage,
} from './announcements'

/** Mirrors the CHECK constraint on public.posts.image_urls. */
export const POST_MAX_IMAGES = ANNOUNCEMENT_MAX_IMAGES

/** Human-readable reason a file cannot be attached, or null when it can. */
export const validatePostImage = validateAnnouncementImage

/** Keeps only well-formed public URLs, at most POST_MAX_IMAGES. */
export function normalizePostImageUrls(value: unknown): string[] {
  return normalizeImageUrls(value)
}
