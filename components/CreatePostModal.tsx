'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  GitBranch, ImagePlus, Link as LinkIcon, Loader2, MessageSquare, Sparkles, X,
} from 'lucide-react'
import { useCommunity } from '@/contexts/CommunityContext'
import Modal, { ModalCloseButton } from '@/components/Modal'
import { compressAndTokenize } from '@/lib/imageProcessing'
import { uploadDiscussionImage } from '@/lib/r2Upload'
import { POST_MAX_IMAGES, validatePostImage } from '@/lib/logic/postImages'

interface PendingImage {
  id: string
  file: File
  preview: string
}

/**
 * The discussion image picker.
 *
 * Its own memoised component on purpose: the modal re-renders on every
 * keystroke in the title, details and tags, and redrawing the picker subtree
 * each time is wasted work. Its props change only when the selection does.
 */
const PostImagePicker = React.memo(function PostImagePicker({
  images,
  isUploading,
  error,
  onAdd,
  onRemove,
}: {
  images: PendingImage[]
  isUploading: boolean
  error: string
  onAdd: (files: FileList | null) => void
  onRemove: (id: string) => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  return (
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="label mb-0">Images (optional)</span>
          <span className="text-[10px] text-dim">
            {images.length}/{POST_MAX_IMAGES}
          </span>
        </div>

        <input
          ref={fileInputRef}
          id="post-images"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="sr-only"
          onChange={e => onAdd(e.target.files)}
        />

        {images.length > 0 && (
          <ul className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {images.map((image, index) => (
              <li
                key={image.id}
                className="group relative aspect-square overflow-hidden rounded-md border border-line bg-elevated"
              >
                <img
                  src={image.preview}
                  alt={`Selected image ${index + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => onRemove(image.id)}
                  aria-label={`Remove image ${index + 1}`}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-canvas/90 text-muted transition-colors hover:text-danger"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={images.length >= POST_MAX_IMAGES || isUploading}
          className="btn btn-outline btn-sm"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          {images.length === 0 ? 'Add images' : 'Add more'}
        </button>
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
          PNG, JPEG, WebP or GIF · up to 5 MB each · {POST_MAX_IMAGES} images maximum.
          They are stored with your post.
        </p>
        {error && (
          <p role="alert" className="mt-1.5 text-[11.5px] text-danger">
            {error}
          </p>
        )}
      </div>
  )
})

export default function CreatePostModal() {
  const { isCreatePostOpen, setIsCreatePostOpen, createPost } = useCommunity()

  const [type, setType] = useState<'discussion' | 'showcase'>('discussion')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [tagsStr, setTagsStr] = useState('')
  const [githubUrl, setGithubUrl] = useState('')
  const [demoUrl, setDemoUrl] = useState('')
  const [techStackStr, setTechStackStr] = useState('')
  const [images, setImages] = useState<PendingImage[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')

  // Object URLs are revoked when an image is removed and on close, so a
  // discarded draft never leaks blob memory.
  const imagesRef = useRef<PendingImage[]>([])
  useEffect(() => {
    imagesRef.current = images
  }, [images])

  // Every close path (Cancel, close button, Escape, overlay click, submit)
  // funnels through `close`, so the draft returns to its initial state and
  // reopening the modal starts a clean composition.
  const resetForm = () => {
    imagesRef.current.forEach(image => URL.revokeObjectURL(image.preview))
    imagesRef.current = []
    setImages([])
    setUploadError('')
    setIsUploading(false)
    setType('discussion')
    setTitle('')
    setBody('')
    setTagsStr('')
    setGithubUrl('')
    setDemoUrl('')
    setTechStackStr('')
  }

  const close = () => {
    resetForm()
    setIsCreatePostOpen(false)
  }

  const addImages = useCallback((files: FileList | null) => {
    if (!files) return
    const next: PendingImage[] = []
    let error = ''

    for (const file of Array.from(files)) {
      if (images.length + next.length >= POST_MAX_IMAGES) {
        error = `You can attach up to ${POST_MAX_IMAGES} images.`
        break
      }
      const validationError = validatePostImage(file)
      if (validationError) {
        error = validationError
        continue
      }
      next.push({
        id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        preview: URL.createObjectURL(file),
      })
    }

    if (next.length > 0) setImages(prev => [...prev, ...next])
    setUploadError(error)
  }, [images])

  const removeImage = useCallback((id: string) => {
    setImages(prev => {
      const target = prev.find(image => image.id === id)
      if (target) URL.revokeObjectURL(target.preview)
      return prev.filter(image => image.id !== id)
    })
  }, [])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!title.trim() || !body.trim() || isUploading) return

    const tags = tagsStr.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean)
    const techStack = techStackStr.split(',').map(t => t.trim()).filter(Boolean)

    setUploadError('')
    setIsUploading(true)
    try {
      // Compress in the browser, then store the bytes in R2 through the
      // member-gated route; the post row keeps only the public URLs.
      const imageUrls: string[] = []
      for (const image of images) {
        const { blob } = await compressAndTokenize(image.file)
        imageUrls.push(await uploadDiscussionImage(blob, `${image.id}.webp`))
      }

      await createPost({
        type,
        title: title.trim(),
        body: body.trim(),
        tags: tags.length ? tags : ['General', 'CSE'],
        image_url: null,
        image_urls: imageUrls,
        github_url: githubUrl.trim() || null,
        demo_url: demoUrl.trim() || null,
        tech_stack: techStack,
        target_years: [1, 2, 3, 4],
        author_id: '',
      })

      close()
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : 'The images could not be uploaded. Try again.'
      )
    } finally {
      setIsUploading(false)
    }
  }

  return (
    <Modal open={isCreatePostOpen} onClose={close} labelledBy="create-post-title">
      <div className="modal-head">
        <div className="flex items-start gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
              type === 'showcase'
                ? 'border-warn/30 bg-warn/10 text-warn'
                : 'border-line bg-elevated text-muted'
            }`}
          >
            {type === 'showcase' ? <Sparkles className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
          </span>
          <div>
            <h2 id="create-post-title" className="text-[16px] font-semibold text-ink">
              New post
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Share a question, an insight or a project with the department.
            </p>
          </div>
        </div>
        <ModalCloseButton onClick={close} />
      </div>

      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="modal-body space-y-4">
          <div
            className="inline-flex w-full rounded-md border border-line bg-elevated p-1"
            role="tablist"
            aria-label="Post type"
          >
            {[
              { id: 'discussion' as const, label: 'Discussion', icon: MessageSquare },
              { id: 'showcase' as const, label: 'Project showcase', icon: Sparkles },
            ].map(option => {
              const active = type === option.id
              const Icon = option.icon
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setType(option.id)}
                  className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded text-[12.5px] font-medium transition-colors ${
                    active ? 'bg-peach-soft text-peach-text' : 'text-muted hover:bg-surface hover:text-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {option.label}
                </button>
              )
            })}
          </div>

          <div>
            <label className="label" htmlFor="post-title">Title</label>
            <input
              id="post-title"
              type="text"
              required
              placeholder={
                type === 'showcase'
                  ? 'e.g. SmartAtt — QR attendance for CSE labs'
                  : 'e.g. How should we prepare for placement DSA rounds?'
              }
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="field"
            />
          </div>

          <div>
            <label className="label" htmlFor="post-body">
              {type === 'showcase' ? 'What did you build?' : 'Details'}
            </label>
            <textarea
              id="post-body"
              required
              rows={4}
              placeholder={
                type === 'showcase'
                  ? 'Describe the problem, the architecture and what you learned…'
                  : 'Add context so people can give you a useful answer…'
              }
              value={body}
              onChange={e => setBody(e.target.value)}
              className="field-area"
            />
          </div>

          {type === 'discussion' && (
            <PostImagePicker
              images={images}
              isUploading={isUploading}
              error={uploadError}
              onAdd={addImages}
              onRemove={removeImage}
            />
          )}

          {type === 'showcase' && (
            <div className="space-y-3 rounded-md border border-line bg-elevated/50 p-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label flex items-center gap-1.5" htmlFor="post-github">
                    <GitBranch className="h-3 w-3" /> GitHub repository
                  </label>
                  <input
                    id="post-github"
                    type="url"
                    placeholder="https://github.com/…"
                    value={githubUrl}
                    onChange={e => setGithubUrl(e.target.value)}
                    className="field"
                  />
                </div>
                <div>
                  <label className="label flex items-center gap-1.5" htmlFor="post-demo">
                    <LinkIcon className="h-3 w-3" /> Live demo
                  </label>
                  <input
                    id="post-demo"
                    type="url"
                    placeholder="https://project.vercel.app"
                    value={demoUrl}
                    onChange={e => setDemoUrl(e.target.value)}
                    className="field"
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="post-stack">Tech stack, comma separated</label>
                <input
                  id="post-stack"
                  type="text"
                  placeholder="Next.js, Supabase, TypeScript"
                  value={techStackStr}
                  onChange={e => setTechStackStr(e.target.value)}
                  className="field"
                />
              </div>
            </div>
          )}

          <div>
            <label className="label" htmlFor="post-tags">Tags, comma separated</label>
            <input
              id="post-tags"
              type="text"
              placeholder="DSA, Placements, WebDev"
              value={tagsStr}
              onChange={e => setTagsStr(e.target.value)}
              className="field"
            />
            <p className="mt-1.5 text-[11px] text-dim">
              Tags help classmates find this post later.
            </p>
          </div>
        </div>

        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!title.trim() || !body.trim() || isUploading}
            className="btn btn-accent"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Uploading…
              </>
            ) : (
              <>Publish {type === 'showcase' ? 'showcase' : 'post'}</>
            )}
          </button>
        </div>
      </form>
    </Modal>
  )
}
