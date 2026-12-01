import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { isPhotoName, isSourceBucket, ownsObject, renderUrl, variantPath, VARIANTS } from './photo-variants.ts'

Deno.test('render URLs match the client presets', () => {
  const [w200, w400, full] = VARIANTS
  assertEquals(
    renderUrl('https://x.supabase.co/', 'gallery', 'uid/1_a.jpg', w200),
    'https://x.supabase.co/storage/v1/render/image/public/gallery/uid/1_a.jpg?width=200&resize=contain&quality=70&format=webp',
  )
  assertEquals(
    renderUrl('https://x.supabase.co', 'gallery', 'uid/1_a.jpg', w400),
    'https://x.supabase.co/storage/v1/render/image/public/gallery/uid/1_a.jpg?width=400&resize=contain&quality=70&format=webp',
  )
  assertEquals(
    renderUrl('https://x.supabase.co', 'avatars', 'uid/avatar_full_1.jpg', full),
    'https://x.supabase.co/storage/v1/render/image/public/avatars/uid/avatar_full_1.jpg?width=1440&height=2500&resize=contain&quality=85&format=webp',
  )
})

Deno.test('PNG sources keep their alpha: no webp', () => {
  assert(!renderUrl('https://x.supabase.co', 'avatars', 'uid/logo.PNG', VARIANTS[1]).includes('format='))
})

Deno.test('the complete marker is written last', () => {
  assertEquals(VARIANTS[VARIANTS.length - 1].key, 'full')
  assertEquals(variantPath('gallery', 'uid/1_a.jpg', 'full'), 'gallery/uid/1_a.jpg/full')
})

Deno.test('only photos in known buckets, only in the caller\'s folder', () => {
  assert(isSourceBucket('gallery') && isSourceBucket('avatars') && isSourceBucket('club-media'))
  assert(!isSourceBucket('photo-variants') && !isSourceBucket('journey') && !isSourceBucket(null))
  assert(isPhotoName('uid/a.jpeg') && isPhotoName('uid/a.WEBP'))
  assert(!isPhotoName('uid/a.gif') && !isPhotoName('uid/../other/a.jpg') && !isPhotoName('/uid/a.jpg'))
  assert(ownsObject('uid', 'uid/a.jpg'))
  assert(!ownsObject('uid', 'uid2/a.jpg') && !ownsObject(null, 'uid/a.jpg'))
})
