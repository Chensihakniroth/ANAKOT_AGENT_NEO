import { cn } from '@/lib/utils'

/** The Brand of Sacrifice rune — the Berserk mark worn by the composer's Talk button.
 *
 *  Traced from hand-inked artwork: the source bitmap is downsampled to a 15 × 34 grid and
 *  emitted as merged rectangles, which is why the tile grid is 15 by 34 while the path
 *  itself stays a compact silhouette. It needs no stroke and no fill attribute beyond
 *  `currentColor` — the button ink is the whole palette. */
const BRAND_RUNE_PATH =
  'M7 0h1v1h-1zM10 2h2v1h-2zM3 2h2v1h-2zM11 3h2v1h-2zM2 3h2v1h-2zM12 4h2v1h-2zM1 4h3v2h-3z' +
  'M12 5h3v2h-3zM0 6h3v1h-3zM11 7h4v1h-4zM1 7h3v1h-3zM6 1h3v8h-3zM14 8h1v1h-1zM10 8h3v1h-3z' +
  'M1 8h4v1h-4zM3 9h10v1h-10zM4 10h8v1h-8zM5 11h5v1h-5zM6 12h3v1h-3zM5 13h5v1h-5zM4 14h7v1h-7z' +
  'M3 15h9v1h-9zM2 16h7v1h-7zM10 16h3v1h-3zM7 17h2v1h-2zM11 17h3v1h-3zM1 17h3v1h-3zM0 18h3v2h-3z' +
  'M12 18h3v2h-3zM11 20h3v1h-3zM1 20h3v1h-3zM6 18h3v4h-3zM2 21h3v1h-3zM10 21h3v1h-3zM3 22h9v1h-9z' +
  'M4 23h7v1h-7zM5 24h5v1h-5zM6 25h3v2h-3zM7 27h1v4h-1z'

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
