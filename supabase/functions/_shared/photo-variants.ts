/**
 * Photo variants: the sizes the app shows, stored once instead of being
 * resized on a member's first look (migration 20261202100000).
 *
 * The render parameters MUST stay identical to the client's presets in
 * client/src/lib/imageUrl.ts ('gallery' and its 1x half, 'immersive'), so a
 * stored variant has the same pixels as the render it replaces. The client
 * mirror is client/src/lib/photoVariant.ts.
 */

export const VARIANT_BUCKET = 'photo-variants'
export const SOURCE_BUCKETS = ['avatars', 'gallery', 'club-media'] as const
export type SourceBucket = typeof SOURCE_BUCKETS[number]

export interface VariantSpec {
  key: 'w200' | 'w400' | 'full'
  width: number
  height?: number
  quality: number
}

/** `full` is last on purpose: its presence marks the set as complete. */
export const VARIANTS: VariantSpec[] = [
  { key: 'w200', width: 200, quality: 70 },
  { key: 'w400', width: 400, quality: 70 },
  { key: 'full', width: 1440, height: 2500, quality: 85 },
]

export function isSourceBucket(bucket: unknown): bucket is SourceBucket {
  return typeof bucket === 'string' && (SOURCE_BUCKETS as readonly string[]).includes(bucket)
}

/** Only real image files; anything else is left to the render endpoint. */
export function isPhotoName(name: string): boolean {
  return /\.(jpe?g|png|webp)$/i.test(name) && !name.includes('..') && !name.startsWith('/')
}

function encodePath(name: string): string {
  return name.split('/').map(encodeURIComponent).join('/')
}

/** The render URL the client would ask for; PNG sources keep their alpha (no webp). */
export function renderUrl(baseUrl: string, bucket: string, name: string, v: VariantSpec): string {
  const isPng = name.toLowerCase().endsWith('.png')
  const height = v.height ? `&height=${v.height}` : ''
  const format = isPng ? '' : '&format=webp'
  return `${baseUrl.replace(/\/$/, '')}/storage/v1/render/image/public/${bucket}/${encodePath(name)}?width=${v.width}${height}&resize=contain&quality=${v.quality}${format}`
}

/** Where a variant lives inside the variants bucket. */
export function variantPath(bucket: string, name: string, key: VariantSpec['key']): string {
  return `${bucket}/${name}/${key}`
}

/** A member may only ask for variants of files in their own folder. */
export function ownsObject(userId: string | null | undefined, name: string): boolean {
  return !!userId && name.startsWith(`${userId}/`)
}
