import { BRAND_RUNE_PATH } from '@/lib/brand-rune-path'
import { cn } from '@/lib/utils'

/** The Brand of Sacrifice rune — the Berserk mark worn by the composer's Talk button.
 *  It needs no stroke and no fill attribute beyond `currentColor` — the button ink is the
 *  whole palette. */
type BrandRuneProps = React.ComponentProps<'svg'>

/** Decorative glyph: the surrounding button carries the accessible name. */
export function BrandRune({ className, ...props }: BrandRuneProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn('shrink-0', className)}
      fill="currentColor"
      focusable="false"
      viewBox="0 0 15 34"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={BRAND_RUNE_PATH} />
    </svg>
  )
}
