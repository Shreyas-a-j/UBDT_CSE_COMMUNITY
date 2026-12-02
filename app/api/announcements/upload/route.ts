import { NextRequest, NextResponse } from 'next/server'
import { AwsClient } from 'aws4fetch'
import { createClient } from '@/lib/supabase/server'
import { canPublishAnnouncements, validateAnnouncementImage } from '@/lib/logic/announcements'
import { r2Config, r2ObjectEndpoint, r2PublicUrl } from '@/lib/r2'

/** File extensions for the accepted image types. */
const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/**
 * Key prefix per upload kind. Announcements and discussion posts share this
 * route and its validation but never the same prefix, so an announcement's
 * cleanup path can never reach a discussion image.
 */
const PREFIXES = {
  announcement: 'announcements/',
  discussion: 'discussion-images/',
} as const

type UploadKind = keyof typeof PREFIXES

/** The `kind` form field, defaulting to announcements (the original caller). */
function resolveKind(value: FormDataEntryValue | null): UploadKind {
  return value === 'discussion' ? 'discussion' : 'announcement'
}

/**
 * Uploads one image to Cloudflare R2.
 *
 * The project has no Supabase Storage bucket, so images use the existing R2
 * architecture. One route serves both image-owning surfaces: the `kind` form
 * field selects the key prefix and the rule that applies — verified faculty
 * for `announcements/`, any signed-in member for `discussion-images/`. Both
 * kinds pass the same MIME type and 5 MB validation.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Sign in to upload an image.' }, { status: 401 })
  }

  let formData: FormData
  try {
    formData = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Invalid upload request.' }, { status: 400 })
  }

  const kind = resolveKind(formData.get('kind'))

  if (kind === 'announcement') {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, faculty_status')
      .eq('id', user.id)
      .maybeSingle()

    if (profileError) {
      return NextResponse.json({ error: 'Could not verify your account.' }, { status: 500 })
    }

    if (!canPublishAnnouncements(profile)) {
      return NextResponse.json(
        { error: 'Only approved faculty can upload announcement images.' },
        { status: 403 }
      )
    }
  }

  const file = formData.get('file')
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: 'No image provided.' }, { status: 400 })
  }

  const validationError = validateAnnouncementImage(file)
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 })
  }

  const config = r2Config()
  if (!config) {
    return NextResponse.json({ error: 'Server storage configuration is missing.' }, { status: 500 })
  }

  const extension = EXTENSIONS[file.type.toLowerCase()] ?? 'webp'
  const key = `${PREFIXES[kind]}${crypto.randomUUID()}.${extension}`

  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: 'auto',
  })

  const endpoint = r2ObjectEndpoint(config, key)

  try {
    const bytes = await file.arrayBuffer()
    const upload = await aws.fetch(endpoint, {
      method: 'PUT',
      headers: {
        'Content-Type': file.type,
        // R2 rejects chunked PutObject requests with 411 MissingContentLength.
        // Next's patched fetch sends an ArrayBuffer body chunked unless this is
        // explicit (aws4fetch excludes content-length from the signature).
        'Content-Length': String(bytes.byteLength),
      },
      body: bytes,
    })

    if (!upload.ok) {
      const detail = await upload.text()
      return NextResponse.json(
        { error: `Image upload failed (${upload.status}): ${detail}` },
        { status: 502 }
      )
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: `Image upload failed: ${message}` }, { status: 502 })
  }

  return NextResponse.json({ publicUrl: r2PublicUrl(config, key), key })
}
