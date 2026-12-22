/** A plain device frame around real app screens. */
export default function Phone({ children, className = '', flat = false }: { children: React.ReactNode; className?: string; /** Without the drop shadow: next to another one it would fall on it. */ flat?: boolean }) {
  return (
    <div className={`w-full rounded-[13%/6%] bg-black p-[2.4%] ${flat ? 'shadow-[0_0_0_1.5px_rgba(255,255,255,0.22)]' : 'shadow-[0_0_0_1.5px_rgba(255,255,255,0.2),0_40px_80px_-20px_rgba(0,0,0,0.65)]'} ${className}`}>
      <div className="relative aspect-[720/1561] overflow-hidden rounded-[11.5%/5.3%] bg-white">{children}</div>
    </div>
  )
}

/** One screen of the app, filling the frame. */
export function Screen({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  return <img src={src} alt={alt} width={720} height={1561} loading="lazy" decoding="async" className={`absolute inset-0 h-full w-full object-cover ${className}`} />
}
