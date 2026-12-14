/**
 * The Berserk wordmark as block characters, for the boot screen that wears it
 * (`./index.tsx`).
 *
 * Traced from Wikimedia Commons' `Berserk manga logo.svg` (public domain as a
 * text logo: "simple geometric shapes or text"), rasterised at 1056×258 with
 * resvg, sampled through the image's alpha as ink coverage, and reduced to 96 ×
 * 11 cells on a ` ░▒▓█` ramp.
 *
 * It is a plain string array, so hand-edit it freely: change a cell, add or drop
 * a row, and the boot screen takes it up on the next hot reload. Keep every row
 * the same length — the mark is centred as a block, so a short row shifts the
 * rows under it — and remember the cells are the ink, not a font: `░` reads
 * lighter than `▓` which reads lighter than `█`. Re-run the tracing pipeline only
 * to re-derive the artwork from scratch.
 *
 * The mark is Miura / Studio Gaga / Hakusensha property: fine as a personal boot
 * screen, not as this app's identity.
 */
export const BERSERK_ART: readonly string[] = [
  '   ▒████████▓░          ▒████▓▓████▒      ░████▓            ▒████▓▓████▒       ████████████████ ',
  '   ░██████████░          ████▒▒████░ ░    ░████▒          ░ ░████░▒████░       ▓██████████████▓ ',
  '   ░████▓▒███████████░  ░████▒▒████░ ▓████████████████████▓ ░████▒▒████░       █████░░░░░▒████▓ ',
  '   ░████░ ░██████████   ░████▒▒████░ ▒████████████████████░ ░████▒▒████░ ▒▓▓▓▓█████▒     ░████▓ ',
  ' ░░▓████░  ▒█████▓▓▓▓   ░████▒░████░ ▒████░████▓     ▓████░ ░████▒▒████▒ ▓███████▓░      ░████▓ ',
  ' ██████▒    ▒████▒      ░████▒░████░ ▒████░████▒ ▒▒▒█████▓  ░████░░████▒ ▒████▓░         ░████▓ ',
  ' ▓█▓▓▒       ▓████▒     ░████░░████░ ▒████░████▓ ▒██████▒   ░████▒░████▒ ▒████░          ▒████▓ ',
  '              ▓████░    ▓████░░████░ █████░████▒ ░▒▒▒░      ▒████░░████░ █████         ░▓█████  ',
  '               ▓████▓▒▒█████▓ ▒████▓█████  ████▓░░░░░░░░░░▒█████▓ ▒██████████▒░░░░░░▒▓██████▓   ',
  '                ▒█████████▓▒  ▒████████▒   ████████████████████▒  ▒████████▓░ ▓███████████▓░    ',
  '                  ▒▓███▓▒░    ░█████▓▒     ░████████████████▓░    ░█████▓▒    ░███████▓▒░       '
]
