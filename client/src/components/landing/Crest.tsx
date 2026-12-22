import { Shield } from 'lucide-react'
import { getImageUrl } from '@/lib/imageUrl'

/** A crest or a logo on white. Its own corners are rounded too, so one that arrives on a coloured square sits well. */
export default function Crest({ url, className }: { url: string | null; className: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[26%] border border-line bg-white ${className}`}>
      {url
        ? <img src={getImageUrl(url, 'avatar-lg') ?? undefined} alt="" width={128} height={128} loading="lazy" decoding="async" className="h-[86%] w-[86%] rounded-[18%] object-contain" />
        : <Shield aria-hidden="true" className="h-1/2 w-1/2 text-ink-3" />}
    </span>
  )
}
