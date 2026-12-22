import { webButtonClassName } from '@/components/ui/buttonClasses'

/** The look shared by the public pages ("Night", founder 2026-12-20). */
export const CONTAINER = 'mx-auto w-full max-w-[1440px] px-5 lg:px-14'
export const PRIMARY = webButtonClassName({ variant: 'primary', size: 'large' })
export const PRIMARY_ON_DARK = webButtonClassName({ variant: 'primary', size: 'large', className: 'focus-visible:ring-white focus-visible:ring-offset-night' })
export const OUTLINE = webButtonClassName({ variant: 'onDarkSecondary', size: 'large' })
export const CARD = 'overflow-hidden rounded-[32px] border border-line bg-white shadow-[0_24px_64px_-24px_rgba(15,15,20,0.16)] lg:rounded-[48px]'
export const H2 = 'font-display text-[clamp(36px,11.6vw,52px)] font-bold leading-[0.98] tracking-[-0.04em] [text-wrap:balance] lg:text-[clamp(60px,6vw,88px)]'
/** The title over a row of cards on the home page. */
export const ROW_TITLE = 'font-display text-[clamp(30px,8.6vw,38px)] font-bold leading-[1.04] tracking-[-0.035em] text-ink-1 [text-wrap:balance] lg:text-[clamp(40px,3.5vw,52px)]'
export const LEAD = 'mt-5 max-w-[30em] [text-wrap:pretty] text-[17px] leading-[26px] text-ink-2 lg:mt-7 lg:text-[20px] lg:leading-[30px]'
/** The page title of About, Questions and Developers. */
export const H1 = 'font-display text-[clamp(44px,13.4vw,84px)] font-bold leading-[0.96] tracking-[-0.045em] [text-wrap:balance] lg:text-[clamp(72px,7.4vw,116px)]'
/** The white half: a sheet that comes up over the dark one. */
export const SHEET = 'rounded-t-[32px] bg-surface-subtle px-3 pb-3 pt-3 text-ink-1 lg:rounded-t-[56px] lg:px-6 lg:pb-6 lg:pt-6'
