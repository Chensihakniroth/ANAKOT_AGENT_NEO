#!/usr/bin/env python3
"""Re-apply the Anakot rebrand to a Hermes tree, without breaking Hermes services.

The rebrand is a case-preserving ``hermes`` -> ``anakot`` substitution across
file contents and paths. What makes that safe is *masking*: every string in
``brand/protected-strings.txt`` is swapped for an opaque token first, restored
last, so a live wire (docs/API URLs, the upstream repo, on-disk markers, plugin
protocol globals) is never rewritten.

Brand-owned images keep their upstream filenames, so an upstream sync would
silently replace them with upstream art. ``brand/assets/`` holds the sources and
``brand/assets.manifest.json`` the hashes; ``--verify`` fails when a brand file
no longer matches, and ``--apply`` restores it.

    python scripts/rebrand.py --check      # dry run: report, write nothing
    python scripts/rebrand.py --apply      # rewrite tree + restore brand assets
    python scripts/rebrand.py --verify     # gate: protected strings + asset hashes

ponytail: text rewrite is byte-level substitution, not AST. It cannot tell a
docstring from a format string -- that is why the protected list exists and why
--verify runs the whole tree twice. Ceiling: a protected string that upstream
invents *after* the list was written. Upgrade path: --verify fails, add a rule.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRAND = os.path.join(REPO, "brand")

# ─── install-path repoint ───────────────────────────────────────────────────
# These four files decide where a NEW machine installs from. Upstream's defaults
# point at Hermes, so without this a fresh install clones and runs upstream —
# the rebrand never gets a chance to apply. Applied before the protect mask,
# because the URLs being replaced are themselves protected upstream strings.
#
# File-scoped and surgical on purpose. The fork guards (install.sh's
# `nousresearch/hermes-agent` grep, install.ps1's `$Origin -notmatch ...` regex)
# MUST keep saying hermes-agent: they are how the scripts recognise "this is not
# the official repo, so publish no release and follow the branch". Repoint one
# and a fresh install goes looking for a release on a repo that has none, then
# stops. The docs/catalog/plugin URLs also stay upstream: those are live services
# this fork still uses.
FORK = "Chensihakniroth/ANAKOT_AGENT_NEO"
INSTALL_REPO_EDITS: dict[str, tuple[tuple[str, str], ...]] = {
    "scripts/install.sh": (
        ("https://github.com/NousResearch/hermes-agent.git", f"https://github.com/{FORK}.git"),
        ("https://api.github.com/repos/NousResearch/hermes-agent/releases/latest",
         f"https://api.github.com/repos/{FORK}/releases/latest"),
        ("https://github.com/NousResearch/hermes-agent/releases/latest",
         f"https://github.com/{FORK}/releases/latest"),
    ),
    "scripts/install.ps1": (
        ('else { "https://github.com/NousResearch/hermes-agent.git" }', f'else {{ "https://github.com/{FORK}.git" }}'),
        ("https://api.github.com/repos/NousResearch/hermes-agent/releases/latest",
         f"https://api.github.com/repos/{FORK}/releases/latest"),
        ("https://github.com/NousResearch/hermes-agent/releases/latest",
         f"https://github.com/{FORK}/releases/latest"),
    ),
    "scripts/install.cmd": (
        ("https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.cmd",
         f"https://raw.githubusercontent.com/{FORK}/main/scripts/install.cmd"),
    ),
    "apps/bootstrap-installer/src-tauri/src/install_script.rs": (
        ("https://raw.githubusercontent.com/NousResearch/hermes-agent/{}/scripts/{}",
         f"https://raw.githubusercontent.com/{FORK}/{{}}/scripts/{{}}"),
    ),
    # Project identity: package metadata (repository/issues/homepage). A sync restores
    # upstream's own URLs, which would advertise a project that is not this one.
    "package.json": (
        ("github.com/NousResearch/Hermes-Agent", f"github.com/{FORK}"),
        ("github.com/NousResearch/hermes-agent", f"github.com/{FORK}"),
        ("github.com/NousResearch/Anakot-Agent", f"github.com/{FORK}"),
    ),
    "apps/desktop/package.json": (
        ("github.com/NousResearch/hermes-agent", f"github.com/{FORK}"),
    ),
}

# ─── fork-local treatment edits ─────────────────────────────────────────────
# Upstream does not only overwrite brand FILES. It can REIMPLEMENT a branded
# treatment — swap the rendered element for its own graphic and delete the
# display face with it — so no asset changes name and ``restore_assets()`` (and
# any asset diff) misses it entirely. The lettering then silently falls back to
# body text while every check stays green.
#
# These are the surgical replacements that put the treatment back. Each needle is
# upstream's text and each replacement is the fork's. They are IDEMPOTENT: on a
# tree that already carries the fork's version the needle is simply absent, so a
# second pass is a no-op. Keep every needle exact — a needle that fails to match
# is a silent no-op, which is why tests replay upstream -> fork and diff.
FORK_TREE_EDITS: dict[str, tuple[tuple[str, str], ...]] = {
    # The empty-chat wordmark: upstream renders a decorative graphic instead of
    # the app's own name.
    "apps/desktop/src/components/chat/intro.tsx": (
        ("import { Wing } from './wing'", "import { Wordmark } from './wordmark'"),
        (
            "function pickCopy(copies: IntroCopy[], seed = 0): IntroCopy {\n"
            "  return copies[Math.abs(seed) % copies.length] || FALLBACK_COPY[0]\n"
            "}\n"
            "\n"
            "function resolveCopy(",
            "function pickCopy(copies: IntroCopy[], seed = 0): IntroCopy {\n"
            "  return copies[Math.abs(seed) % copies.length] || FALLBACK_COPY[0]\n"
            "}\n"
            "\n"
            "const WORDMARK = 'ANAKOT AGENT'\n"
            "\n"
            "function resolveCopy(",
        ),
        ('        <Wing className="mb-3" />',
         '        <Wordmark className="mb-1" text={WORDMARK} />'),
    ),
    # Desktop plugin-SDK globals + the dual-alias import map. Upstream names its browser
    # globals __HERMES_*, and `brand/protected-strings.txt` protects the bare `__HERMES_`
    # prefix (launcher placeholders), so the rewrite pass can never rename them. Without
    # this entry a regenerate restores upstream's globals and drops the `@anakot/plugin-sdk`
    # alias, and every runtime-loaded desktop plugin then fails to resolve its SDK import.
    # The block replacement runs first: its old text still carries the protected names.
    "apps/desktop/src/sdk/runtime.ts": (
        (
            "  cached ??= {\n"
            "    '@hermes/plugin-sdk': shimUrl('__HERMES_PLUGIN_SDK__'),\n"
            "    'react/jsx-dev-runtime': shimUrl('__HERMES_REACT_JSX_DEV__'),\n"
            "    'react/jsx-runtime': shimUrl('__HERMES_REACT_JSX__'),\n"
            "    react: shimUrl('__HERMES_REACT__')\n"
            "  }\n",
            "  cached ??= (() => {\n"
            "    // The official plugin catalogue predates the rename, so plugins from an older\n"
            "    // catalogue (and plugins installed from an older source) still import the old\n"
            "    // name. Map it to the SAME live shim: this map is both the loader's\n"
            "    // allowlist and its rewrite table, so one entry lets those plugins load\n"
            "    // unmodified — every future install included, with no hand-editing.\n"
            "    const sdk = shimUrl('__ANAKOT_PLUGIN_SDK__')\n"
            "\n"
            "    return {\n"
            "      '@anakot/plugin-sdk': sdk,\n"
            "      '@hermes/plugin-sdk': sdk,\n"
            "      'react/jsx-dev-runtime': shimUrl('__ANAKOT_REACT_JSX_DEV__'),\n"
            "      'react/jsx-runtime': shimUrl('__ANAKOT_REACT_JSX__'),\n"
            "      react: shimUrl('__ANAKOT_REACT__')\n"
            "    }\n"
            "  })()\n",
        ),
        ("__HERMES_PLUGIN_SDK__", "__ANAKOT_PLUGIN_SDK__"),
        ("__HERMES_REACT_JSX_DEV__", "__ANAKOT_REACT_JSX_DEV__"),
        ("__HERMES_REACT_JSX__", "__ANAKOT_REACT_JSX__"),
        ("__HERMES_REACT__", "__ANAKOT_REACT__"),
    ),
    # The face those two font-faces name. Collapse is bundled into src/fonts/
    # rather than imported from the upstream UI package the fork does not depend
    # on; brand/assets/ restores the file, this restores the declaration.
    "apps/desktop/src/styles.css": (
        (
            "@font-face {\n"
            "  font-family: 'JetBrains Mono';\n"
            "  font-style: italic;\n"
            "  font-weight: 400;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/JetBrainsMono-Italic.woff2') format('woff2');\n"
            "}\n"
            "\n"
            "@theme inline {",
            "@font-face {\n"
            "  font-family: 'JetBrains Mono';\n"
            "  font-style: italic;\n"
            "  font-weight: 400;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/JetBrainsMono-Italic.woff2') format('woff2');\n"
            "}\n"
            "\n"
            "/* Collapse — the display face. Bundled here rather than imported from the\n"
            "   upstream UI package so the fork carries no dependency for one font file. */\n"
            "@font-face {\n"
            "  font-family: 'Collapse';\n"
            "  font-style: normal;\n"
            "  font-weight: 700;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/Collapse-Bold.woff2') format('woff2');\n"
            "}\n"
            "\n"
            "/* Rostex — the Anakot display face for the empty-chat wordmark (`.wordmark`). */\n"
            "@font-face {\n"
            "  font-family: 'Rostex';\n"
            "  font-style: normal;\n"
            "  font-weight: 400;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/Rostex-Regular.ttf') format('truetype');\n"
            "}\n"
            "\n"
            "@theme inline {",
        ),
        (
            "/* The display lettering a bot's empty chat is titled with: its name, in the\n"
            "   app's own face. Kept here beside `.fit-text` rather than as utilities on the\n"
            "   element: the two always travel together. */\n"
            ".wordmark {\n"
            "  font-weight: 700;",
            "/* The display lettering an empty chat is titled with. Kept here beside\n"
            "   `.fit-text` rather than as utilities on the element: the two always travel\n"
            "   together, and the face is the whole point of the treatment — it must not be\n"
            "   something a class-merge or a missed scan can quietly drop, leaving the\n"
            "   wordmark rendered in body text. */\n"
            ".wordmark {\n"
            "  font-family: 'Rostex', 'Collapse', var(--font-sans);\n"
            "  font-weight: 400;",
        ),
    ),
    # EVA-01 is the fork's own skin: purple armor, neon-green accent, the shipped
    # default (DEFAULT_SKIN_NAME). Upstream's presets.ts has no EVA at all and defaults
    # to 'nous', so without these swaps a regenerate silently drops the fork's identity
    # skin and the Appearance picker opens on the upstream Portal palette instead.
    "apps/desktop/src/themes/presets.ts": (
        (
            'export const BUILTIN_THEMES: Record<string, DesktopTheme> = {\n'
            '  portal: portalTheme,\n'
            '  nous: nousTheme,\n',
            '/**\n'
            ' * EVA-01 — Evangelion Unit-01: purple armor, neon-green highlights, warm cream\n'
            ' * light. Two palettes, one identity.\n'
            ' *\n'
            ' * The app keeps following the OS (`system` is the mode default), but each\n'
            " * appearance is EVA rather than upstream's white/blue: the dark end is the\n"
            " * installer's measured canvas, the light end is the same armor lit — pale\n"
            ' * lavender surfaces and deep purple ink, never a white sheet. Both are supplied\n'
            ' * explicitly, because `paletteFor` synthesises a pale variant from the dark\n'
            ' * palette when `darkColors` is absent, which would drift off-brand.\n'
            ' *\n'
            ' * Palette source: purple2 `#523874` (armor), purple1 `#711f8c` (armor\n'
            ' * highlight), green0 `#33ff00` (neon), black0 `#1f1d1c` (joints). The neon is\n'
            ' * darkened to `#1f7000` in light, where #33ff00 cannot clear AA on a pale\n'
            ' * surface. Measured: dark body 10.0:1 / secondary 6.6:1 / neon 8.9:1; light body\n'
            ' * 15.0:1 / secondary 5.7:1 / green 5.5:1.\n'
            ' */\n'
            'const EVA_DARK_COLORS = {\n'
            "  background: '#402d59',\n"
            "  foreground: '#ffe6cb',\n"
            "  card: '#4a3170',\n"
            "  cardForeground: '#ffe6cb',\n"
            "  muted: '#523874',\n"
            "  mutedForeground: '#c9badb',\n"
            "  popover: '#4a3170',\n"
            "  popoverForeground: '#ffe6cb',\n"
            "  primary: '#ffe6cb',\n"
            "  primaryForeground: '#402d59',\n"
            "  secondary: '#711f8c',\n"
            "  secondaryForeground: '#ffe6cb',\n"
            "  accent: '#711f8c',\n"
            "  accentForeground: '#ffe6cb',\n"
            "  border: '#5d3f80',\n"
            "  input: '#5d3f80',\n"
            "  ring: '#33ff00',\n"
            "  midground: '#33ff00',\n"
            "  destructive: '#c0473a',\n"
            "  destructiveForeground: '#fef2f2',\n"
            "  sidebarBackground: '#35244a',\n"
            "  sidebarBorder: '#5d3f80',\n"
            "  userBubble: '#54387c',\n"
            "  userBubbleBorder: '#711f8c'\n"
            '}\n'
            '\n'
            'const EVA_LIGHT_COLORS = {\n'
            "  background: '#f5eef8',\n"
            "  foreground: '#241533',\n"
            "  card: '#fbf7fd',\n"
            "  cardForeground: '#241533',\n"
            "  muted: '#e9dff2',\n"
            "  mutedForeground: '#6b5580',\n"
            "  popover: '#fbf7fd',\n"
            "  popoverForeground: '#241533',\n"
            "  primary: '#711f8c',\n"
            "  primaryForeground: '#fdf7ff',\n"
            "  secondary: '#e9dff2',\n"
            "  secondaryForeground: '#241533',\n"
            "  accent: '#efe3f6',\n"
            "  accentForeground: '#241533',\n"
            "  border: '#d6c5e4',\n"
            "  input: '#d6c5e4',\n"
            "  ring: '#711f8c',\n"
            "  midground: '#1f7000',\n"
            "  destructive: '#b3352c',\n"
            "  destructiveForeground: '#fff5f5',\n"
            "  sidebarBackground: '#ece1f4',\n"
            "  sidebarBorder: '#d6c5e4',\n"
            "  userBubble: '#e2d2ee',\n"
            "  userBubbleBorder: '#cbb6dd'\n"
            '}\n'
            '\n'
            'export const evaTheme: DesktopTheme = {\n'
            "  name: 'eva',\n"
            "  label: 'EVA-01',\n"
            "  description: 'Evangelion Unit-01 — purple armor, neon green',\n"
            '  colors: EVA_LIGHT_COLORS,\n'
            '  darkColors: EVA_DARK_COLORS\n'
            '}\n'
            '\n'
            'export const BUILTIN_THEMES: Record<string, DesktopTheme> = {\n'
            '  eva: evaTheme,\n'
            '  portal: portalTheme,\n'
            '  nous: nousTheme,\n',
        ),
        (
            '/** Skin used when nothing is persisted or the persisted name is retired. */\n'
            "export const DEFAULT_SKIN_NAME = 'nous'\n",
            '/** Skin used when nothing is persisted or the persisted name is retired.\n'
            " *  EVA-01: the fork's own palette, so a stock install never opens on the\n"
            ' *  upstream Nous white/blue. */\n'
            "export const DEFAULT_SKIN_NAME = 'eva'\n",
        ),
    ),
    # EVA-01's accent is neon green, so upstream's "nous swatch == reset to theme"
    # shortcut would paint the blue swatch green. On the fork every swatch resolves to
    # itself and `theme` alone is the reset (see presets.ts DEFAULT_SKIN_NAME).
    "apps/desktop/src/themes/accents.ts": (
        (
            ' * Resolve `theme`, a swatch id, `#rrggbb` or `custom:#rrggbb` to what gets painted. Nous blue is the default\n'
            " * skin's accent, so it resolves to the theme's own (`null`), the same as `theme`. Unknown input → `undefined`.\n"
            ' */\n'
            'export function resolveAccentPick(value: string, dark: boolean): ResolvedAccent | undefined {\n'
            "  if (value === 'theme' || value === 'nous') {\n",
            ' * Resolve `theme`, a swatch id, `#rrggbb` or `custom:#rrggbb` to what gets painted.\n'
            ' *\n'
            " * `theme` means the live theme's own accent. A swatch always paints the colour it\n"
            ' * shows: `nous` used to double as this reset because Nous blue WAS the default\n'
            " * skin's accent. EVA-01 is the default now and its accent is neon green, so that\n"
            ' * shortcut made a blue swatch paint green — every swatch resolves to itself, and\n'
            ' * the reset is `theme` alone. Unknown input → `undefined`.\n'
            ' */\n'
            'export function resolveAccentPick(value: string, dark: boolean): ResolvedAccent | undefined {\n'
            "  if (value === 'theme') {\n",
        ),
        (
            '  return hex === NOUS_ACCENT ? { hex: null, id: null } : { hex, id: `${CUSTOM_ACCENT_PREFIX}${hex}` }\n',
            '  return { hex, id: `${CUSTOM_ACCENT_PREFIX}${hex}` }\n',
        ),
    ),
    # The fork's artwork set replaces upstream's Figma Brand rows wholesale: six
    # generated Japanese character-art eclipse landscapes (src/assets/artwork-*.webp,
    # brand-asset snapshots) and pale-paper light versions of Eclipse and Corona.
    # Without these swaps a regenerate restores the stock Ascend/Cathedral/... art.
    "apps/desktop/src/app/redesign/artwork.ts": (
        (
            '// The redesign\'s artwork (Figma "Prod - Desktop" › Brand, frame 16292:10764): every app launch\n'
            '// paints the next artwork of the theme\'s set behind the shell, until the person chooses one in "Make\n'
            '// it yours" (Onboarding 18695:18059), which it then paints for good. The art itself is CSS\n'
            '// (portal-artwork.css); this module only decides which one and mirrors it onto <html>.\n',
            "// The fork's artwork set: generated Berserk-flavoured eclipse landscapes (manga ink,\n"
            '// bundled images in src/assets). Every app launch paints the next artwork of the set\n'
            '// behind the shell, until the person chooses one in "Make it yours" (Onboarding\n'
            '// 18695:18059), which it then paints for good. The art itself is images\n'
            '// (portal-artwork.css); this module only decides which one and mirrors it onto <html>.\n',
        ),
        (
            '/** The cycle every theme walks, and the order "Make it yours" offers them: the picker\'s own order\n'
            ' *  (Onboarding 18695:18059, 18695:18219: Ascend, Cathedral, Forest, Angel, Sword, Throne, Lattice),\n'
            ' *  then the Brand rows it does not show, with Vanilla (a faint watermark, close to no artwork) last so\n'
            ' *  a first launch opens on a picture. */\n'
            'export const ARTWORKS = [\n'
            "  'ascend',\n"
            "  'cathedral',\n"
            "  'forest',\n"
            "  'angel',\n"
            "  'sword',\n"
            "  'throne',\n"
            "  'lattice',\n"
            "  'wing',\n"
            "  'karborn',\n"
            "  'vanilla'\n"
            '] as const\n',
            '/** The cycle every theme walks, and the order "Make it yours" offers them: Eclipse first so a\n'
            " *  first launch opens on the hero picture, then the rest of the fork's eclipse set. */\n"
            'export const ARTWORKS = [\n'
            "  'eclipse',\n"
            "  'gravefield',\n"
            "  'blackspire',\n"
            "  'corona',\n"
            "  'ashen',\n"
            "  'watchtower'\n"
            '] as const\n',
        ),
        (
            '/** Light draws two of them (Brand rows "Light/Ascend" and "Light/Wing", the latter Vanilla\'s hatch);\n'
            ' *  the Brand page draws no light version of the others. */\n'
            'const MODE_ARTWORKS: Record<ArtworkMode, ReadonlySet<Artwork>> = {\n'
            '  dark: new Set(ARTWORKS),\n'
            "  light: new Set(['vanilla', 'ascend'])\n"
            '}\n',
            '/** Light draws the pale-paper versions of two of them (Eclipse and Corona); the set has no\n'
            ' *  light version of the others. */\n'
            'const MODE_ARTWORKS: Record<ArtworkMode, ReadonlySet<Artwork>> = {\n'
            '  dark: new Set(ARTWORKS),\n'
            "  light: new Set(['eclipse', 'corona'])\n"
            '}\n',
        ),
    ),
    # Picker labels for the fork set, one identical block per locale (the names are
    # proper nouns upstream too, so one replace-all swap covers all nine).
    "apps/desktop/src/app/discovery/first-time-copy.ts": (
        (
            '        names: {\n'
            "          ascend: 'Ascend',\n"
            "          cathedral: 'Cathedral',\n"
            "          forest: 'Forest',\n"
            "          angel: 'Angel',\n"
            "          sword: 'Sword',\n"
            "          throne: 'Throne',\n"
            "          lattice: 'Lattice',\n"
            "          wing: 'Wing',\n"
            "          karborn: 'Karborn',\n"
            "          vanilla: 'Vanilla'\n"
            '        }\n',
            '        names: {\n'
            "          eclipse: 'Eclipse',\n"
            "          gravefield: 'Gravefield',\n"
            "          blackspire: 'Blackspire',\n"
            "          corona: 'Corona',\n"
            "          ashen: 'Ashen',\n"
            "          watchtower: 'Watchtower'\n"
            '        }\n',
        ),
    ),
    # The fork's Portal skin is matte monochrome: pure black-and-white neutrals
    # (matte gray dark canvas #171717, soft-white primary in dark / near-black in
    # light), no hue anywhere, including the shell window vars. Without these swaps
    # a regenerate restores upstream's blue-primary navy palette.
    "apps/desktop/src/themes/portal.ts": (
        (
            '// Portal /ds primitives and Figma Brand rev, adapted to readable desktop pairs.\n'
            "// Dark mode's primary is the lighter blue that reads as text on the navy canvas.\n"
            'export const portalTheme: DesktopTheme = {\n'
            "  name: 'portal',\n"
            "  label: 'Hermes Portal',\n"
            "  description: 'Portal typography and the new Hermes desktop surfaces',\n"
            '  colors: {\n'
            "    background: '#f2f2f2',\n"
            "    foreground: '#171719',\n"
            "    card: '#fafafa',\n"
            "    cardForeground: '#171719',\n"
            "    muted: '#e8e8e8',\n"
            "    mutedForeground: '#62626b',\n"
            "    popover: '#fafafa',\n"
            "    popoverForeground: '#171719',\n"
            "    primary: '#0000f2',\n"
            "    primaryForeground: '#f2f2f2',\n"
            "    secondary: '#e5e5e5',\n"
            "    secondaryForeground: '#303037',\n"
            "    accent: '#e8e8e8',\n"
            "    accentForeground: '#171719',\n"
            "    border: '#d8d8d8',\n"
            "    input: '#c5c5c5',\n"
            "    ring: '#0000f2',\n"
            "    destructive: '#b3293d',\n"
            "    destructiveForeground: '#ffffff',\n"
            "    sidebarBackground: '#eeeeee',\n"
            "    sidebarBorder: '#d8d8d8',\n"
            "    userBubble: '#e5e5e5',\n"
            "    userBubbleBorder: '#d8d8d8'\n"
            '  },\n'
            '  darkColors: {\n'
            "    background: '#07071a',\n"
            "    foreground: '#f2f2f2',\n"
            "    card: '#131325',\n"
            "    cardForeground: '#f2f2f2',\n"
            "    muted: '#1c1c20',\n"
            "    mutedForeground: '#a1a1ab',\n"
            "    popover: '#0d0d1e',\n"
            "    popoverForeground: '#f2f2f2',\n"
            "    primary: '#8585ff',\n"
            "    primaryForeground: '#0e0e10',\n"
            "    secondary: '#202024',\n"
            "    secondaryForeground: '#f2f2f2',\n"
            "    accent: '#242429',\n"
            "    accentForeground: '#f2f2f2',\n"
            "    border: '#29292f',\n"
            "    input: '#383840',\n"
            "    ring: '#8585ff',\n"
            "    destructive: '#f0949e',\n"
            "    destructiveForeground: '#0e0e10',\n"
            "    sidebarBackground: '#0a0a1a',\n"
            "    sidebarBorder: '#171727',\n"
            "    userBubble: '#131325',\n"
            "    userBubbleBorder: '#131325'\n"
            '  },\n'
            '  typography: {',
            '// Portal /ds primitives and Figma Brand rev, adapted to readable desktop pairs.\n'
            "// The fork's Portal is matte monochrome: pure black-and-white neutrals, no hue anywhere —\n"
            '// primary is near-black in light mode and soft white on the matte gray dark canvas.\n'
            'export const portalTheme: DesktopTheme = {\n'
            "  name: 'portal',\n"
            "  label: 'Anakot Portal',\n"
            "  description: 'Portal typography and the new Anakot desktop surfaces',\n"
            '  colors: {\n'
            "    background: '#ffffff',\n"
            "    foreground: '#0a0a0a',\n"
            "    card: '#fafafa',\n"
            "    cardForeground: '#0a0a0a',\n"
            "    muted: '#ededed',\n"
            "    mutedForeground: '#6b6b6b',\n"
            "    popover: '#fafafa',\n"
            "    popoverForeground: '#0a0a0a',\n"
            "    primary: '#0a0a0a',\n"
            "    primaryForeground: '#ffffff',\n"
            "    secondary: '#ededed',\n"
            "    secondaryForeground: '#262626',\n"
            "    accent: '#ededed',\n"
            "    accentForeground: '#0a0a0a',\n"
            "    border: '#d9d9d9',\n"
            "    input: '#bfbfbf',\n"
            "    ring: '#0a0a0a',\n"
            "    destructive: '#262626',\n"
            "    destructiveForeground: '#ffffff',\n"
            "    sidebarBackground: '#f5f5f5',\n"
            "    sidebarBorder: '#d9d9d9',\n"
            "    userBubble: '#ededed',\n"
            "    userBubbleBorder: '#d9d9d9'\n"
            '  },\n'
            '  darkColors: {\n'
            "    background: '#171717',\n"
            "    foreground: '#e8e8e8',\n"
            "    card: '#212121',\n"
            "    cardForeground: '#e8e8e8',\n"
            "    muted: '#262626',\n"
            "    mutedForeground: '#a8a8a8',\n"
            "    popover: '#1f1f1f',\n"
            "    popoverForeground: '#e8e8e8',\n"
            "    primary: '#e8e8e8',\n"
            "    primaryForeground: '#171717',\n"
            "    secondary: '#2b2b2b',\n"
            "    secondaryForeground: '#e8e8e8',\n"
            "    accent: '#303030',\n"
            "    accentForeground: '#e8e8e8',\n"
            "    border: '#333333',\n"
            "    input: '#404040',\n"
            "    ring: '#e8e8e8',\n"
            "    destructive: '#d9d9d9',\n"
            "    destructiveForeground: '#171717',\n"
            "    sidebarBackground: '#141414',\n"
            "    sidebarBorder: '#262626',\n"
            "    userBubble: '#212121',\n"
            "    userBubbleBorder: '#212121'\n"
            '  },\n'
            '  typography: {',
        ),
        (
            '  // Palette surfaces only; brand marks and the flat-overlay look belong to the redesigned shell\n'
            '  // (app/redesign/tokens/color.css), so they follow the shell rather than this skin.\n'
            "  // `--portal-skin-window` is the redesigned shell's window canvas (rails and band): dark is the pages'\n"
            "  // and Variation 1's navy #0a0a1a (895/856, 147:7470), light Brand rev's #ededed. The panels are\n"
            '  // derived from it and from the background above (#07071a, the stage). Nothing outside the\n'
            '  // redesign reads it.\n'
            '  customCSS: `\n'
            '    :root {\n'
            '      --ui-bg-chrome: var(--theme-background-seed);\n'
            '      --ui-bg-elevated: var(--theme-elevated-seed);\n'
            '      --portal-skin-window: #ededed;\n'
            '    }\n'
            '    :root.dark {\n'
            '      --portal-skin-window: #0a0a1a;\n'
            '    }\n'
            '  `\n'
            '}',
            '  // Palette surfaces only; brand marks and the flat-overlay look belong to the redesigned shell\n'
            '  // (app/redesign/tokens/color.css), so they follow the shell rather than this skin.\n'
            "  // `--portal-skin-window` is the redesigned shell's window canvas (rails and band): matte gray\n"
            "  // #141414 in dark (the sidebar's gray, stage #171717 above), near-white #f5f5f5 in light. The\n"
            '  // panels are derived from it and from the background above. Nothing outside the redesign reads it.\n'
            '  customCSS: `\n'
            '    :root {\n'
            '      --ui-bg-chrome: var(--theme-background-seed);\n'
            '      --ui-bg-elevated: var(--theme-elevated-seed);\n'
            '      --portal-skin-window: #f5f5f5;\n'
            '    }\n'
            '    :root.dark {\n'
            '      --portal-skin-window: #141414;\n'
            '    }\n'
            '  `\n'
            '}',
        ),
    ),
    # The fork's Portal shell tokens go matte monochrome with the palette: the
    # surface tint mixed into every dark surface becomes black (neutral mixes),
    # the brand role and the raw accent itself become the theme ink, and the
    # eight orb masks collapse to a gray ramp. Scoped to the Portal skin via
    # :not([data-custom-skin]), so custom skins/EVA keep their own colors.
    "apps/desktop/src/app/redesign/tokens/color.css": (
        (
            "/* A page's band is canvas like every other screen's: under Glass it shows the material (a route\n"
            "   overlay's covered chat is unpainted, contrib/route-cover.tsx), so the band never changes material\n"
            '   between Chats and a page. */\n'
            ":root[data-shell='portal'][data-hermes-glass]\n"
            "  :is([data-slot='page-toolbar'], [data-tree-group][data-zone-page] > [data-panel-header]) {\n"
            '  background-color: transparent;\n'
            '}\n',
            "/* A page's band is canvas like every other screen's: under Glass it shows the material (a route\n"
            "   overlay's covered chat is unpainted, contrib/route-cover.tsx), so the band never changes material\n"
            '   between Chats and a page. */\n'
            ":root[data-shell='portal'][data-anakot-glass]\n"
            "  :is([data-slot='page-toolbar'], [data-tree-group][data-zone-page] > [data-panel-header]) {\n"
            '  background-color: transparent;\n'
            '}\n'
            '\n'
            "/* The fork's Portal is matte monochrome (themes/portal.ts): no hue in the shell either. The tint\n"
            "   mixed into every dark surface goes black, so the palette's matte grays stay neutral, and the\n"
            '   brand role becomes the theme ink itself — ink-filled buttons with canvas ink, ink links, neutral\n'
            '   selection. The raw accent itself goes ink so every derivation (brand washes, brand text) is\n'
            '   neutral at the source, and the eight orb masks collapse to a gray ramp — agents stay\n'
            '   distinguishable by lightness, hue-free like the rest of Portal. Floating surfaces (menus,\n'
            '   popovers, dialogs) take the matte gray elevated tone instead of the navy raw. Scoped to the Portal skin;\n'
            '   custom skins keep their own seeds and the brand accent. */\n'
            ":root[data-shell='portal']:not([data-custom-skin]) {\n"
            '  --portal-surface-brand: var(--ui-base);\n'
            '  --portal-text-on-brand: var(--portal-surface-canvas);\n'
            '  --portal-text-brand: var(--portal-text-primary);\n'
            '  --portal-hud-ink-user: var(--portal-text-primary);\n'
            '  --portal-surface-brand-selected: var(--portal-raw-ink-10);\n'
            '  --portal-surface-brand-card: var(--portal-raw-ink-10);\n'
            '  --msg-chip-brand-fill: var(--portal-raw-ink-10);\n'
            '  --msg-chip-brand-ink: var(--portal-text-primary);\n'
            '  --portal-raw-accent: var(--portal-text-primary);\n'
            '  --portal-raw-accent-on: var(--portal-surface-canvas);\n'
            '  --portal-raw-accent-ink-light: var(--portal-text-primary);\n'
            '  --portal-raw-accent-ink-dark: var(--portal-text-primary);\n'
            '  --portal-orb-mask-blue: #606060;\n'
            '  --portal-orb-mask-violet: #6a6a6a;\n'
            '  --portal-orb-mask-pink: #747474;\n'
            '  --portal-orb-mask-red: #7f7f7f;\n'
            '  --portal-orb-mask-orange: #8a8a8a;\n'
            '  --portal-orb-mask-yellow: #989898;\n'
            '  --portal-orb-mask-green: #a6a6a6;\n'
            '  --portal-orb-mask-cyan: #b4b4b4;\n'
            '  --portal-raw-floating-dark: #1f1f1f;\n'
            '  --portal-raw-elevated-dark: #202020;\n'
            '}\n'
            '\n'
            ":root.dark[data-shell='portal']:not([data-custom-skin]) {\n"
            '  --portal-surface-tint: var(--portal-raw-black);\n'
            '}\n',
        ),
    ),
    # The hermes->anakot rename re-sorts this __all__ (anakot_lsp_bin_dir now
    # precedes detect_status); keep ruff's unsorted-dunder-all green.
    "agent/lsp/install.py": (
        (
            '__all__ = ["INSTALL_RECIPES", "detect_status", "hermes_lsp_bin_dir", "try_install"]\n',
            '__all__ = ["INSTALL_RECIPES", "anakot_lsp_bin_dir", "detect_status", "try_install"]\n',
        ),
    ),
    # Matte agent cards: upstream mixes raw blue into the sidebar agent-card
    # fills/rules and count fills; Portal takes the custom-skin neutral
    # treatment (card fill, 8% ink open fill, stroke rules) in both modes.
    "apps/desktop/src/app/redesign/tokens/sidebar.css": (
        (
            '  /* Agent cards (16292:15592): radius 9, 6px leading pad (12 to the name past the 32px tile), 16px\n'
            '     trailing, 12px over and under, a soft drop shadow. The open agent is the brand slab, white .10 /\n'
            '     black .40 / blue (#2E2EA8); the others white .10 / black .60 / blue .30 (16292:15630). Both carry\n'
            '     the CRT texture at 5% colour-dodge. Light draws both as blue .10 on white .80 under a 1px brand\n'
            '     rule, the open one solid brand, the others brand .10 (16292:25188, 16292:25226), the texture at 90%. */\n',
            '  /* Agent cards (16292:15592): radius 9, 6px leading pad (12 to the name past the 32px tile), 16px\n'
            "     trailing, 12px over and under, a soft drop shadow. The fork's Portal is matte monochrome, so\n"
            '     the open agent is a neutral ink-tinted card with a control rule (the custom-skin treatment\n'
            '     below) instead of the brand slab; the others sit on the plain card fill. Both carry the CRT\n'
            '     texture at 5% colour-dodge; light draws both the same neutral way, the texture at 90%. */\n',
        ),
        (
            '  --portal-sidebar-agent-fill: color-mix(\n'
            '    in srgb,\n'
            '    var(--portal-raw-pure-white) 10%,\n'
            '    color-mix(in srgb, var(--portal-raw-black) 60%, color-mix(in srgb, var(--portal-raw-blue) 30%, transparent))\n'
            '  );\n'
            '  --portal-sidebar-agent-fill-open: color-mix(\n'
            '    in srgb,\n'
            '    var(--portal-raw-pure-white) 10%,\n'
            '    color-mix(in srgb, var(--portal-raw-black) 40%, var(--portal-raw-blue))\n'
            '  );\n'
            '  --portal-sidebar-agent-rule: transparent;\n'
            '  --portal-sidebar-agent-rule-open: transparent;\n',
            '  --portal-sidebar-agent-fill: var(--ui-bg-card);\n'
            '  --portal-sidebar-agent-fill-open: color-mix(in srgb, var(--ui-base) 8%, var(--ui-bg-card));\n'
            '  --portal-sidebar-agent-rule: transparent;\n'
            '  --portal-sidebar-agent-rule-open: var(--portal-stroke-control);\n',
        ),
        (
            '  --portal-sidebar-popover-radius: 10px;\n'
            '  --portal-sidebar-count-fill: var(--portal-raw-brand-25);\n',
            '  --portal-sidebar-popover-radius: 10px;\n'
            '  --portal-sidebar-count-fill: var(--portal-raw-ink-10);\n',
        ),
        (
            '  --portal-sidebar-agent-fill: color-mix(\n'
            '    in srgb,\n'
            '    var(--portal-raw-blue) 10%,\n'
            '    color-mix(in srgb, var(--portal-raw-pure-white) 80%, transparent)\n'
            '  );\n'
            '  --portal-sidebar-agent-fill-open: var(--portal-sidebar-agent-fill);\n'
            '  --portal-sidebar-agent-rule: color-mix(in srgb, var(--portal-raw-blue) 10%, transparent);\n'
            '  --portal-sidebar-agent-rule-open: var(--portal-raw-blue);\n',
            '  --portal-sidebar-agent-fill: var(--ui-bg-card);\n'
            '  --portal-sidebar-agent-fill-open: color-mix(in srgb, var(--ui-base) 8%, var(--ui-bg-card));\n'
            '  --portal-sidebar-agent-rule: var(--portal-stroke-hairline);\n'
            '  --portal-sidebar-agent-rule-open: var(--portal-stroke-control);\n',
        ),
        (
            '  --portal-sidebar-agent-subtitle-open: var(--ui-text-quaternary);\n'
            '  --portal-sidebar-count-fill: var(--portal-raw-brand-10);\n',
            '  --portal-sidebar-agent-subtitle-open: var(--ui-text-quaternary);\n'
            '  --portal-sidebar-count-fill: var(--portal-raw-ink-10);\n',
        ),
    ),
    # Upstream's artwork test names one of ITS pictures. The fork replaces the union with its own
    # eclipse set, so the literal stops typechecking; swap it for a fork picture, keeping the row's
    # intent (a valid non-null choice round-trips through the metrics bucket).
    "apps/desktop/src/app/contrib/hooks/use-desktop-metrics.test.ts": (
        ("        artwork: 'ascend',", "        artwork: 'eclipse',"),
    ),
}

SKIP_DIRS = {
    ".git", "node_modules", ".venv", "venv", ".cache",
    "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
    ".next", ".turbo", "coverage", "test-results", "playwright-report",
    ".pnpm", ".pnpm-store", "site-packages", ".idea", ".vscode",
}
# Build OUTPUT trees only. ``scripts/build/`` is SOURCE and must be rewritten:
# web.mjs, tui.mjs and node-deps.mjs all carried rebrand bugs.
SKIP_PATHS = (
    "brand/",                      # the rebrand's own inputs (protect list, manifest, masters)
    "scripts/rebrand.py",          # this script rewrites text; never itself
    "plugins/anakot-achievements/dashboard/dist/",
    "plugins/kanban/dashboard/dist/",
    "apps/desktop/release/",
    "apps/desktop/build/",
    "ui-tui/dist/",
    "web/dist/",
    "website/build/",
    "website/.docusaurus/",
    # Gitignored build output that still sits in a working copy: the PM/uv cache and the Rust
    # target tree are ~10.3k files of vendored sources (numpy's Hermite polynomials, Google's
    # ``dhermes`` TODOs, the Hermes Paketklasse shipping service). Scanning them is pure cost —
    # they were 42% of a 34,970-file walk and the reason a full --apply felt slow — and a
    # rewrite there is discarded the moment they regenerate.
    ".build/",
    "apps/bootstrap-installer/src-tauri/target/",
    # The porting ledger quotes upstream's own paths and identifiers (``hermes_cli/`` ->
    # ``anakot_cli/``, ``scripts/hermes_sync.py``) as history. Rewriting it would falsify the
    # record it exists to keep, so it is source-of-truth text, not a rename target.
    "UPSTREAM_PORTING.md",
)
# Never rewritten even if they contain "hermes": binary-ish sources, locks.
SKIP_FILES = {"pnpm-lock.yaml", "uv.lock", "package-lock.json", "yarn.lock"}
# On-disk compatibility markers: existing installs and built dists use these
# exact names (frontend-common.mjs productOwners, freshness.mjs receipts).
SKIP_NAMES = {".hermes-product", "hermes-build.json", ".hermes-stale", ".hermes-node-deps", "hermes-ink"}

SUBSTITUTIONS = (("Hermes", "Anakot"), ("HERMES", "ANAKOT"), ("hermes", "anakot"))


def load_protected(path: str | None = None) -> list[tuple[str, re.Pattern, str]]:
    """Load protection rules. A rule may be scoped: ``path/prefix::pattern``.

    Scope is not optional decoration. A protection list that can only be global is
    how a bare ``HERMES_PYTHON`` rule froze the name in all 110 files instead of the
    7 files under ``scripts/build/`` that actually consume the build contract — the
    regenerate then shipped ``HERMES_PYTHON`` where the product says ``ANAKOT_PYTHON``.
    """
    path = path or os.path.join(BRAND, "protected-strings.txt")
    rules = []
    with open(path, encoding="utf-8-sig") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            pattern = line.split("#")[0].strip()
            if not pattern:
                continue
            scope = ""
            if "::" in pattern:
                scope, pattern = (part.strip() for part in pattern.split("::", 1))
            if pattern:
                rules.append((pattern, re.compile(pattern, re.IGNORECASE), scope))
    return rules


def _scoped(rules, rel: str):
    for pattern, rx, scope in rules:
        if not scope or rel.startswith(scope):
            yield pattern, rx


def _skip_path(rel: str) -> bool:
    """Path-prefix skip only — the part of ``_skip`` that applies to directories.

    ``SKIP_NAMES`` holds file *and* directory basenames, but ``hermes-ink`` is the vendored ink
    folder: its NAME must survive while its CONTENTS are still rewritten (the rule protecting the
    folder says the package name is ``@anakot/ink``). Pruning it as a directory skipped the text
    pass over the whole subtree, leaving ``"name": "@hermes/ink"`` beside a rebranded
    ``@anakot/ink`` dependency — a workspace that cannot resolve. ``rename_paths`` still refuses to
    rename the segment, so the folder itself is untouched.
    """
    return rel.startswith(SKIP_PATHS)


def _skip(rel: str, name: str) -> bool:
    if name in SKIP_FILES or name in SKIP_NAMES:
        return True
    return _skip_path(rel)


def rewrite_text(text: str, rules, rel: str = "") -> tuple[str, list[str]]:
    """Mask protected spans, substitute, restore. Returns (new_text, protected_hits)."""
    hits: list[str] = []
    masked: list[str] = []

    def stash(match: re.Match) -> str:
        hits.append(match.group(0))
        masked.append(match.group(0))
        return f"\x00{len(masked) - 1}\x00"

    for _, rx in _scoped(rules, rel):
        text = rx.sub(stash, text)

    for src, dst in SUBSTITUTIONS:
        text = text.replace(src, dst)

    for idx, original in enumerate(masked):
        text = text.replace(f"\x00{idx}\x00", original)
    return text, hits


def count_protected(text: str, rules, rel: str = "") -> int:
    return sum(len(rx.findall(text)) for _, rx in _scoped(rules, rel))


def walk_files() -> list[str]:
    out = []
    for dirpath, dirnames, filenames in os.walk(REPO):
        rel_dir = os.path.relpath(dirpath, REPO).replace("\\", "/")
        if rel_dir == ".":
            rel_dir = ""
        dirnames[:] = [
            d for d in dirnames
            if d not in SKIP_DIRS and not _skip_path(f"{rel_dir}/{d}/".lstrip("/"))
        ]
        for name in filenames:
            rel = f"{rel_dir}/{name}".lstrip("/")
            if _skip(rel, name):
                continue
            out.append(rel)
    return out


def rename_paths(apply: bool) -> list[tuple[str, str]]:
    """Rename any path segment containing 'hermes', deepest first."""
    changes: list[tuple[str, str]] = []
    for dirpath, dirnames, filenames in os.walk(REPO, topdown=False):
        rel_dir = os.path.relpath(dirpath, REPO).replace("\\", "/")
        if rel_dir == ".":
            rel_dir = ""
        parts = rel_dir.split("/") if rel_dir else []
        if any(p in SKIP_DIRS for p in parts):
            continue
        if any(_skip(f"{rel_dir}/", p) for p in parts):
            continue
        for name in filenames + dirnames:
            lower = name.lower()
            if "hermes" not in lower or name in SKIP_FILES or name in SKIP_NAMES:
                continue
            new = name.replace("Hermes", "Anakot").replace("HERMES", "ANAKOT").replace("hermes", "anakot")
            if new == name:
                continue
            src = os.path.join(dirpath, name)
            dst = os.path.join(dirpath, new)
            changes.append((os.path.relpath(src, REPO), os.path.relpath(dst, REPO)))
            if apply:
                if os.path.exists(dst):
                    print(f"  ! skip rename, target exists: {dst}")
                    continue
                os.rename(src, dst)
    return changes


def restore_assets(apply: bool) -> list[str]:
    """Copy brand/assets/** over the tree; report files that differ beforehand."""
    _refuse_unknown_generated()
    src_root = os.path.join(BRAND, "assets")
    drifted = []
    if not os.path.isdir(src_root):
        return drifted
    for dirpath, _, filenames in os.walk(src_root):
        for name in filenames:
            src = os.path.join(dirpath, name)
            rel = os.path.relpath(src, src_root)
            if rel.replace("\\", "/") in GENERATED:
                continue
            dst = os.path.join(REPO, rel)
            same = os.path.isfile(dst) and _sha(src) == _sha(dst)
            if not same:
                drifted.append(rel.replace("\\", "/"))
                if apply:
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    with open(src, "rb") as fh, open(dst, "wb") as out:
                        out.write(fh.read())
    return drifted


def _sha(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _generated_targets() -> set[str]:
    """Paths owned by the icon generator (``scripts/generate_icons.py`` TARGETS).

    Those files are rendered from the masters, so guarding their bytes would flag
    every regeneration as drift — and ``--apply`` would then revert the brand to a
    stale render, undoing the generator. The generator owns them, not this
    snapshot. Loaded from the module rather than parsed: half the list comes from
    ``appx_targets()``, which a static read would silently miss.

    A module that cannot load (no resvg-py / Pillow / defusedxml — e.g. run from a
    venv that predates the regenerated lock) MUST NOT degrade to an empty set: an
    empty set means "nothing is generator-owned", so ``restore_assets`` copies the
    stale snapshot over the freshly generated icons and ``verify_assets`` flags them
    all. That silently reverts the app's logo and icon set. Raise instead, and let
    the caller refuse.
    """
    path = os.path.join(REPO, "scripts", "generate_icons.py")
    if not os.path.isfile(path):
        return set()
    spec = importlib.util.spec_from_file_location("_generate_icons", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("cannot build an import spec for scripts/generate_icons.py")
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception as exc:
        raise RuntimeError(
            "scripts/generate_icons.py did not import, so the generator-owned asset set is unknown. "
            "Refusing to guess: an empty set would let --apply overwrite generated brand art with the "
            "stale snapshot in brand/assets/. Re-run with the tree's own environment "
            "(never a venv that predates its lock)."
        ) from exc
    return {entry[0] for entry in module.TARGETS}


try:
    GENERATED: set[str] = _generated_targets()
    GENERATED_ERROR: str | None = None
except RuntimeError as _exc:  # generator-owned set unknown: callers must refuse, never guess
    GENERATED, GENERATED_ERROR = set(), str(_exc)


def _refuse_unknown_generated() -> None:
    """Stop when the generator-owned asset set is unknown.

    Restoring or verifying brand art against a guessed set silently reverts the app's generated
    logo/icon files to whatever the snapshot happens to hold, so refuse instead of proceeding.
    """
    if GENERATED_ERROR is not None:
        raise SystemExit(f"rebrand: {GENERATED_ERROR}")


def _snapshot_rels() -> list[str]:
    """Brand-art paths the snapshot keeps (relative, posix), minus generator-owned
    targets. The snapshot tree is the brand set: dropping a copy drops it."""
    root = os.path.join(BRAND, "assets")
    rels = []
    for dirpath, _, filenames in os.walk(root):
        for name in filenames:
            rel = os.path.relpath(os.path.join(dirpath, name), root).replace("\\", "/")
            if rel not in GENERATED:
                rels.append(rel)
    return sorted(rels)


def rebaseline() -> tuple[int, int]:
    """Re-snapshot the brand art from the tree and refresh the manifest hashes.

    Run after deliberately changing brand art. The snapshot is the rebrand's
    memory of what the brand looks like, so a stale one makes ``--apply`` revert
    the tree to the previous art. A file whose copy was removed from the snapshot
    is dropped from the manifest (that is how brand art is retired)."""
    manifest_path = os.path.join(BRAND, "assets.manifest.json")
    with open(manifest_path, encoding="utf-8-sig") as fh:
        manifest = json.load(fh)
    files = manifest["files"]
    root = os.path.join(BRAND, "assets")
    kept, dropped = 0, 0
    for rel in _snapshot_rels():
        src = os.path.join(REPO, rel.replace("/", os.sep))
        snap = os.path.join(root, rel.replace("/", os.sep))
        if os.path.isfile(src):
            shutil.copyfile(src, snap)
            files[rel] = {"bytes": os.path.getsize(src), "sha256": _sha(src)[:16]}
            kept += 1
        else:
            os.remove(snap)
            files.pop(rel, None)
            dropped += 1
    manifest["count"] = len(files)
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2, sort_keys=True)
        fh.write("\n")
    return kept, dropped


def verify_assets() -> list[str]:
    _refuse_unknown_generated()
    manifest_path = os.path.join(BRAND, "assets.manifest.json")
    if not os.path.isfile(manifest_path):
        return []
    with open(manifest_path, encoding="utf-8-sig") as fh:
        manifest = json.load(fh)["files"]
    bad = []
    for rel, meta in manifest.items():
        if rel in GENERATED:
            continue
        full = os.path.join(REPO, rel.replace("/", os.sep))
        if not os.path.isfile(full):
            bad.append(f"missing  {rel}")
        elif _sha(full)[:16] != meta["sha256"]:
            bad.append(f"CHANGED  {rel}")
    return bad


_LOCK_IDENTITY = re.compile(r'"hermes-(agent|pm-runtime)"')

# The pnpm workspace lock is skip-listed too, so it keeps the upstream scope on
# every dependency entry while each workspace `package.json` declares `@anakot/*`;
# `--frozen-lockfile` then refuses the install. Rewrite the SCOPE only: the
# `link:packages/hermes-ink` target is a directory NAME (name-exempt on purpose)
# and must keep its spelling.
_PNPM_SCOPE = re.compile(r"(['\"])@hermes/")


def _lock_files() -> list[str]:
    out = []
    for dirpath, dirnames, filenames in os.walk(REPO):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        if "uv.lock" in filenames:
            out.append(os.path.relpath(os.path.join(dirpath, "uv.lock"), REPO).replace("\\", "/"))
        if "pnpm-lock.yaml" in filenames:
            out.append(os.path.relpath(os.path.join(dirpath, "pnpm-lock.yaml"), REPO).replace("\\", "/"))
    return out


def fix_lock_identity(apply: bool) -> list[str]:
    """Rename the root package inside uv.locks, and the scope inside pnpm-lock.

    Lockfiles are skip-listed from the text walk, so the hermes->anakot rename
    never reaches the root package name (`hermes-agent`, `hermes-pm-runtime`);
    a stale root name makes `uv sync --locked` refuse the lock (the isolated
    runtime behind `anakot update`). Quoted exact names only: third-party
    `hermes-*` packages (hermes-parser, hermes-estree) are untouched.

    The same skip-listing leaves `pnpm-lock.yaml` naming `@hermes/shared` and
    `@hermes/ink` while those workspaces declare `@anakot/*`, so
    `--frozen-lockfile` refuses. Rewrite the quoted scope only.
    """
    fixed = []
    for rel in _lock_files():
        full = os.path.join(REPO, rel.replace("/", os.sep))
        with open(full, encoding="utf-8-sig") as fh:
            text = fh.read()
        new_text = _LOCK_IDENTITY.sub(r'"anakot-\1"', text)
        if os.path.basename(rel) == "pnpm-lock.yaml":
            new_text = _PNPM_SCOPE.sub(r"\1@anakot/", new_text)
        if new_text != text:
            fixed.append(rel)
            if apply:
                with open(full, "w", encoding="utf-8", newline="") as fh:
                    fh.write(new_text)
    return fixed


def main() -> int:
    ap = argparse.ArgumentParser(description="Re-apply the Anakot rebrand to a Hermes tree.")
    ap.add_argument("--apply", action="store_true", help="write changes (default: dry run)")
    ap.add_argument("--check", action="store_true", help="report only (default)")
    ap.add_argument("--verify", action="store_true", help="gate on protected strings + asset hashes")
    ap.add_argument("--rebaseline", action="store_true", help="re-snapshot brand art + refresh manifest hashes")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()

    if args.rebaseline:
        kept, dropped = rebaseline()
        print(f"[REBASELINE] {kept} brand files re-snapshotted, {dropped} dropped")
        return 0

    rules = load_protected()
    files = walk_files()
    rewritten, protected_total, path_changes = [], 0, []

    for rel in files:
        full = os.path.join(REPO, rel.replace("/", os.sep))
        try:
            with open(full, "rb") as fh:
                raw = fh.read()
        except OSError:
            continue
        if b"\x00" in raw[:8192]:
            continue
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        original = text
        for table in (INSTALL_REPO_EDITS, FORK_TREE_EDITS):
            for old, new in table.get(rel, ()):
                text = text.replace(old, new)
        if "hermes" not in text.lower() and text == original:
            continue
        protected_total += count_protected(text, rules, rel)
        new_text, _ = rewrite_text(text, rules, rel)
        if new_text != original:
            rewritten.append(rel)
            if args.apply:
                with open(full, "w", encoding="utf-8", newline="") as fh:
                    fh.write(new_text)

    lock_fixes = fix_lock_identity(apply=args.apply)
    path_changes = rename_paths(apply=args.apply)
    drifted = restore_assets(apply=args.apply)
    asset_bad = verify_assets()

    if not args.quiet:
        mode = "APPLY" if args.apply else "CHECK (dry run)"
        print(f"[{mode}] {len(files)} files scanned")
        print(f"  protected occurrences : {protected_total}")
        print(f"  content rewrites      : {len(rewritten)}")
        print(f"  lock identity fixes   : {len(lock_fixes)}")
        print(f"  path renames          : {len(path_changes)}")
        print(f"  brand files drifted   : {len(drifted)}  ({'restored' if args.apply else 'would restore'})")
        for d in drifted[:8]:
            print(f"      {d}")
        if asset_bad:
            print(f"  asset manifest MISMATCH: {len(asset_bad)}")
            for b in asset_bad[:8]:
                print(f"      {b}")

    if args.verify:
        lock_bad = fix_lock_identity(apply=False)
        if lock_bad:
            print(f"  lock identity stale   : {lock_bad}")
        ok = not asset_bad and not lock_bad
        print("VERIFY:", "PASS" if ok else "FAIL")
        return 0 if ok else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())