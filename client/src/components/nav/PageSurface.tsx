import { usePageSurface, type PageSurfaceTone } from '@/lib/navChrome'

/** Put it inside a grey page (bg-surface-subtle or bg-surface-grouped): the area behind the tab bar takes the same colour. */
export function PageSurface({ tone }: { tone: PageSurfaceTone }) {
  usePageSurface(tone)
  return null
}
