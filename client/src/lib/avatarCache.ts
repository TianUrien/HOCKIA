import { getImageUrl, AVATAR_SIZE_MAP } from '@/lib/imageUrl'

/** Avatar URLs already shown in this session (capped so it stays small). */
export const shownAvatars = new Set<string>()
export function rememberShownAvatar(url: string) {
  if (shownAvatars.size >= 500) shownAvatars.clear()
  shownAvatars.add(url)
}

const warmed = new Map<string, HTMLImageElement>()

/**
 * Load an avatar ahead of the screen that shows it, so it paints on that
 * screen's first frame with no grey pulse (UX polish J: Edit profile).
 */
export function warmAvatar(src: string | null | undefined, size: keyof typeof AVATAR_SIZE_MAP): void {
  const url = getImageUrl(src, AVATAR_SIZE_MAP[size] ?? 'avatar-sm')
  if (!url || shownAvatars.has(url) || typeof Image === 'undefined') return
  const img = new Image()
  img.decoding = 'async'
  // Held so the decoded image stays in memory until the screen shows it.
  warmed.set(url, img)
  if (warmed.size > 20) warmed.delete(warmed.keys().next().value as string)
  img.onload = () => {
    const done = () => rememberShownAvatar(url)
    if (img.decode) img.decode().then(done, done)
    else done()
  }
  img.src = url
}
