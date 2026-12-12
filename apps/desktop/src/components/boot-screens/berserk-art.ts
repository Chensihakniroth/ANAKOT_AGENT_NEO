/**
 * The Berserk wordmark as block characters, for the boot screen that wears it
 * (`./index.tsx`).
 *
 * Traced from Wikimedia Commons' `Berserk manga logo.svg` (public domain as a
 * text logo: "simple geometric shapes or text"), rasterised at 1056×258 with
 * resvg, sampled through the image's alpha as ink coverage, and reduced to 96 ×
 * 11 cells on a ` ░▒▓█` ramp. Regenerate by re-running that pipeline rather than
 * hand-editing — the cells are a sampled image, and a stray keystroke is
 * visible.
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
