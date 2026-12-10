// Shared retro OS font catalog, Nerd Font twin detection, inventory cache, and user-level installer/manifest.
// Pure ESM using only EngineInterface ($): zero node:* imports, zero DOM, zero PUA glyphs.
import type { EngineInterface } from 'claude-code'
import type { Theme, ThemeOs } from '../types'
import {
  RETRO_FONT_FILES,
  THEMES,
  isOsTheme,
  retroFontOf,
  themeOs,
} from './theme'
import type { RetroFontSpec, RetroPlatform } from './theme'

export type BundledFontSpec = {
  id: string
  family: string
  displayName: string
  aliases: readonly string[]
  fileName: string
  postScriptName: string
  registryName: string
  license: string
  sourceUrl: string
  bytesApprox: number
  nfTwins: readonly string[]
  themeSlugs: readonly string[]
}

export type ThemeFontRequirement = {
  slug: string
  os: ThemeOs
  nativeFaces?: readonly string[]
  bundledId: string
  exactNfTwins: readonly string[]
  looseLookalikes?: readonly string[]
}

export type ThemeFontStatusKind = 'native' | 'bundled' | 'nf-twin' | 'missing'

export type ThemeFontStatus = {
  status: ThemeFontStatusKind
  targetFontId: string
  targetFont: string
  installedFace?: string
  activeFallback: RetroFontSpec
}

export type FontDirs = {
  root: string
  local: string
  appData: string
  xdgData: string
  appSupport: string
}

export type FontInventory = {
  platform: RetroPlatform
  installed: Set<string>
  hasSystemCascadia?: boolean
}

export type FontManifestEntry = {
  id: string
  family: string
  fileName: string
  dstPath: string
  platform: RetroPlatform
  ownedFile: boolean
  ownedRegistry: boolean
  registryName?: string
  loadedCount: number
  loadedResource?: boolean
  herdrPaths?: string[]
  installedAt: string
}

export type FontManifest = {
  version: 1
  manifestRev: number
  fonts: Record<string, FontManifestEntry>
}

export type FontInstallReport = {
  ok: boolean
  platform: RetroPlatform
  installed: string[]
  skippedExisting: string[]
  failed: Array<{ id: string; error: string }>
  warnings: string[]
  manifest: FontManifest
}

export type FontUninstallReport = {
  ok: boolean
  platform: RetroPlatform
  removed: string[]
  retained: Array<{ id: string; reason: string }>
  warnings: string[]
  manifest: FontManifest
}

export type FontCliStatus = {
  platform: RetroPlatform
  windowsFont: boolean
  fontPromptDontAsk: boolean
  manifestCount: number
  themes: Array<{
    slug: string
    label: string
    os: ThemeOs
    status: ThemeFontStatusKind
    targetFontId: string
    targetFont: string
    installedFace?: string
    activeFallback: RetroFontSpec
  }>
  bundled: Array<{
    id: string
    family: string
    displayName: string
    fileName: string
    license: string
    status: ThemeFontStatusKind
    installedFace?: string
    themmeyManaged: boolean
    themeSlugs: readonly string[]
  }>
}

export const BUNDLED_FONTS: readonly BundledFontSpec[] = [
  {
    id: 'fixedsys-excelsior',
    family: 'Fixedsys Excelsior',
    displayName: 'Fixedsys Excelsior',
    aliases: ['Fixedsys Excelsior', 'Fixedsys Excelsior 3.01'],
    fileName: 'FSEX302.ttf',
    postScriptName: 'FixedsysExcelsiorIIIb',
    registryName: 'Fixedsys Excelsior (TrueType)',
    license: 'Public Domain / CC0-1.0',
    sourceUrl: 'https://github.com/kika/fixedsys/releases/tag/v3.09.10',
    bytesApprox: 580724,
    nfTwins: [],
    themeSlugs: ['windows-3-1', 'windows-95', 'windows-98'],
  },
  {
    id: 'pxplus-ibm-vga9',
    family: 'PxPlus IBM VGA 9x16',
    displayName: 'PxPlus IBM VGA 9x16',
    aliases: ['PxPlus IBM VGA 9x16', 'PxPlus IBM VGA9'],
    fileName: 'PxPlus_IBM_VGA_9x16.ttf',
    postScriptName: 'PxPlus_IBM_VGA_9x16',
    registryName: 'PxPlus IBM VGA 9x16 (TrueType)',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://int10h.org/oldschool-pc-fonts/',
    bytesApprox: 71144,
    nfTwins: [],
    themeSlugs: ['ms-dos', 'qbasic'],
  },
  {
    id: 'pxplus-ibm-vga8',
    family: 'PxPlus IBM VGA8',
    displayName: 'PxPlus IBM VGA8',
    aliases: ['PxPlus IBM VGA8', 'PxPlus IBM VGA 8x16'],
    fileName: 'PxPlus_IBM_VGA8.ttf',
    postScriptName: 'PxPlus_IBM_VGA8',
    registryName: 'PxPlus IBM VGA8 (TrueType)',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://int10h.org/oldschool-pc-fonts/',
    bytesApprox: 70956,
    nfTwins: [],
    themeSlugs: ['linux-tty'],
  },
  {
    id: 'pxplus-ibm-mda',
    family: 'PxPlus IBM MDA',
    displayName: 'PxPlus IBM MDA',
    aliases: ['PxPlus IBM MDA'],
    fileName: 'PxPlus_IBM_MDA.ttf',
    postScriptName: 'PxPlus_IBM_MDA',
    registryName: 'PxPlus IBM MDA (TrueType)',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://int10h.org/oldschool-pc-fonts/',
    bytesApprox: 71896,
    nfTwins: [],
    themeSlugs: ['phosphor-amber', 'phosphor-green'],
  },
  {
    id: 'glass-tty-vt220',
    family: 'Glass TTY VT220',
    displayName: 'Glass TTY VT220',
    aliases: ['Glass TTY VT220'],
    fileName: 'Glass_TTY_VT220.ttf',
    postScriptName: 'Glass_TTY_VT220',
    registryName: 'Glass TTY VT220 (TrueType)',
    license: 'Public Domain (Unlicense)',
    sourceUrl: 'https://github.com/svofski/glasstty/tree/2bed112c6844db70fbd857ab138d3fc283439102',
    bytesApprox: 88404,
    nfTwins: [],
    themeSlugs: ['dec-vt220'],
  },
  {
    id: 'topaz-unicode-ks13',
    family: 'Topaz Unicode KS13',
    displayName: 'Topaz Unicode KS13',
    aliases: ['Topaz Unicode KS13'],
    fileName: 'topaz_unicode_ks13_regular.ttf',
    postScriptName: 'TopazUnicodeKS13',
    registryName: 'Topaz Unicode KS13 (TrueType)',
    license: 'ISC License',
    sourceUrl: 'https://gitlab.com/Screwtapello/topaz-unicode/-/tree/cd250227581720b52233292763ef5d7379196e11',
    bytesApprox: 123660,
    nfTwins: [],
    themeSlugs: ['amiga-workbench'],
  },
  {
    id: 'pet-me-64',
    family: 'Pet Me 64',
    displayName: 'Pet Me 64',
    aliases: ['Pet Me 64'],
    fileName: 'PetMe64.ttf',
    postScriptName: 'PetMe64',
    registryName: 'Pet Me 64 (TrueType)',
    license: 'Kreative Software Relay Fonts Free Use License v1.2f',
    sourceUrl: 'https://www.kreativekorp.com/software/fonts/c64/',
    bytesApprox: 389392,
    nfTwins: [],
    themeSlugs: ['commodore-64'],
  },
  {
    id: 'bedstead',
    family: 'Bedstead',
    displayName: 'Bedstead',
    aliases: ['Bedstead'],
    fileName: 'bedstead.otf',
    postScriptName: 'Bedstead',
    registryName: 'Bedstead (OpenType)',
    license: 'CC0 1.0 Universal',
    sourceUrl: 'https://bjh21.me.uk/bedstead/',
    bytesApprox: 218300,
    nfTwins: [],
    themeSlugs: ['bbc-micro'],
  },
  {
    id: 'atari-st-8x16',
    family: 'Atari ST 8x16',
    displayName: 'Atari ST 8x16',
    aliases: ['Atari ST 8x16'],
    fileName: 'AtariST8x16.ttf',
    postScriptName: 'AtariST8x16',
    registryName: 'Atari ST 8x16 (TrueType)',
    license: 'BSD 3-Clause',
    sourceUrl: 'https://github.com/ntwk/atarist-font',
    bytesApprox: 40428,
    nfTwins: [],
    themeSlugs: ['atari-st'],
  },
  {
    id: 'ibm-3270',
    family: 'IBM 3270',
    displayName: 'IBM 3270',
    aliases: ['IBM 3270'],
    fileName: '3270-Regular.ttf',
    postScriptName: '3270-Regular',
    registryName: 'IBM 3270 (TrueType)',
    license: 'BSD 3-Clause',
    sourceUrl: 'https://github.com/rbanffy/3270font/releases/tag/v3.0.1',
    bytesApprox: 255248,
    nfTwins: ['3270 Nerd Font Mono'],
    themeSlugs: ['ibm-3270'],
  },
  {
    id: 'liberation-mono',
    family: 'Liberation Mono',
    displayName: 'Liberation Mono',
    aliases: ['Liberation Mono'],
    fileName: 'LiberationMono-Regular.ttf',
    postScriptName: 'LiberationMono',
    registryName: 'Liberation Mono (TrueType)',
    license: 'SIL OFL 1.1',
    sourceUrl: 'https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5',
    bytesApprox: 319508,
    nfTwins: [],
    themeSlugs: ['cde'],
  },
  {
    id: 'inconsolata',
    family: 'Inconsolata',
    displayName: 'Inconsolata',
    aliases: ['Inconsolata'],
    fileName: 'Inconsolata-Regular.ttf',
    postScriptName: 'Inconsolata-Regular',
    registryName: 'Inconsolata (TrueType)',
    license: 'SIL OFL 1.1',
    sourceUrl: 'https://github.com/googlefonts/Inconsolata',
    bytesApprox: 105284,
    nfTwins: ['Inconsolata NF', 'Inconsolata Nerd Font', 'Inconsolata Nerd Font Mono'],
    themeSlugs: ['powershell', 'windows-vista', 'windows-7'],
  },
  {
    id: 'cascadia-mono',
    family: 'Cascadia Mono',
    displayName: 'Cascadia Mono',
    aliases: ['Cascadia Mono'],
    fileName: 'CascadiaMono.ttf',
    postScriptName: 'CascadiaMono-Regular',
    registryName: 'Cascadia Mono (TrueType)',
    license: 'SIL OFL 1.1',
    sourceUrl: 'https://github.com/microsoft/cascadia-code/releases/tag/v2407.24',
    bytesApprox: 714804,
    nfTwins: ['CaskaydiaMono NF', 'CaskaydiaMono Nerd Font', 'CaskaydiaMono Nerd Font Mono', 'Cascadia Mono PL'],
    themeSlugs: ['campbell'],
  },
  {
    id: 'print-char-21',
    family: 'Print Char 21',
    displayName: 'Print Char 21',
    aliases: ['Print Char 21'],
    fileName: 'PrintChar21.ttf',
    postScriptName: 'PrintChar21',
    registryName: 'Print Char 21 (TrueType)',
    license: 'Kreative Software Relay Fonts Free Use License v1.2f',
    sourceUrl: 'https://www.kreativekorp.com/software/fonts/apple2/',
    bytesApprox: 501992,
    nfTwins: [],
    themeSlugs: ['apple-ii'],
  },
  {
    id: 'profont',
    family: 'ProFontWindows',
    displayName: 'ProFont',
    aliases: ['ProFontWindows', 'ProFont', 'ProFontIIx'],
    fileName: 'ProFontWindows.ttf',
    postScriptName: 'ProFontWindows',
    registryName: 'ProFontWindows (TrueType)',
    license: 'MIT License',
    sourceUrl: 'https://tobiasjung.name/profont/',
    bytesApprox: 56376,
    nfTwins: [
      'ProFont IIx NF',
      'ProFont IIx Nerd Font',
      'ProFont IIx Nerd Font Mono',
      'ProFontIIx NF',
      'ProFontIIx Nerd Font',
      'ProFontIIx Nerd Font Mono',
    ],
    themeSlugs: ['classic-mac-os', 'system-7'],
  },
  {
    id: 'anonymous-pro',
    family: 'Anonymous Pro',
    displayName: 'Anonymous Pro',
    aliases: ['Anonymous Pro'],
    fileName: 'AnonymousPro-Regular.ttf',
    postScriptName: 'AnonymousPro-Regular',
    registryName: 'Anonymous Pro (TrueType)',
    license: 'SIL OFL 1.1',
    sourceUrl: 'https://github.com/google/fonts/tree/main/ofl/anonymouspro',
    bytesApprox: 158100,
    nfTwins: ['AnonymicePro NF', 'AnonymicePro Nerd Font', 'AnonymicePro Nerd Font Mono'],
    themeSlugs: ['mac-os-x-aqua'],
  },
  {
    id: 'meslo-lg-s',
    family: 'Meslo LG S',
    displayName: 'Meslo LG S',
    aliases: ['Meslo LG S'],
    fileName: 'MesloLGS-Regular.ttf',
    postScriptName: 'MesloLGS-Regular',
    registryName: 'Meslo LG S (TrueType)',
    license: 'Apache License 2.0',
    sourceUrl: 'https://github.com/andreberg/Meslo-Font',
    bytesApprox: 636152,
    nfTwins: ['MesloLGS NF', 'MesloLGS Nerd Font', 'MesloLGS Nerd Font Mono'],
    themeSlugs: ['mac-os-x-pro', 'mac-os-x-homebrew'],
  },
  {
    id: 'fixed-6x13',
    family: 'Fixed 6x13',
    displayName: 'Fixed 6x13',
    aliases: ['Fixed 6x13', 'Fixed6x13'],
    fileName: 'Fixed6x13-Regular.ttf',
    postScriptName: 'Fixed6x13-Regular',
    registryName: 'Fixed 6x13 (TrueType)',
    license: 'Public Domain / CC0-1.0',
    sourceUrl: 'https://github.com/jeebuscrossaint/misc-fixed-ttf/tree/89bdc83898eaac21d5c162c36348e7be78bb6903',
    bytesApprox: 385988,
    nfTwins: [],
    themeSlugs: ['xterm'],
  },
  {
    id: 'dejavu-sans-mono',
    family: 'DejaVu Sans Mono',
    displayName: 'DejaVu Sans Mono',
    aliases: ['DejaVu Sans Mono'],
    fileName: 'DejaVuSansMono.ttf',
    postScriptName: 'DejaVuSansMono',
    registryName: 'DejaVu Sans Mono (TrueType)',
    license: 'Bitstream Vera / Arev / Public Domain',
    sourceUrl: 'https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37',
    bytesApprox: 340712,
    nfTwins: ['DejaVuSansM NF', 'DejaVuSansM Nerd Font', 'DejaVuSansM Nerd Font Mono'],
    themeSlugs: ['command-prompt', 'command-silver', 'windows-xp', 'gnome-tango', 'ubuntu-human', 'kde-breeze', 'haiku'],
  },
] as const

const BUNDLED_FONT_BY_ID: Readonly<Record<string, BundledFontSpec>> = Object.fromEntries(
  BUNDLED_FONTS.map(font => [font.id, font]),
)

const CASCADIA_TWINS = [
  'CaskaydiaMono NF',
  'CaskaydiaMono Nerd Font',
  'CaskaydiaMono Nerd Font Mono',
  'Cascadia Mono PL',
] as const

const INCONSOLATA_TWINS = [
  'Inconsolata NF',
  'Inconsolata Nerd Font',
  'Inconsolata Nerd Font Mono',
] as const

const ANONYMOUS_PRO_TWINS = [
  'AnonymicePro NF',
  'AnonymicePro Nerd Font',
  'AnonymicePro Nerd Font Mono',
] as const

const PROFONT_TWINS = [
  'ProFont IIx NF',
  'ProFont IIx Nerd Font',
  'ProFont IIx Nerd Font Mono',
  'ProFontIIx NF',
  'ProFontIIx Nerd Font',
  'ProFontIIx Nerd Font Mono',
] as const

const MESLO_TWINS = ['MesloLGS NF', 'MesloLGS Nerd Font', 'MesloLGS Nerd Font Mono'] as const

const DEJAVU_TWINS = ['DejaVuSansM NF', 'DejaVuSansM Nerd Font', 'DejaVuSansM Nerd Font Mono'] as const

const VGA_LOOSE_LOOKALIKES = [
  'BigBlueTerm NF',
  'BigBlueTermPlus NF',
  'BigBlueTerm437 NF',
  'BigBlueTermPlus Nerd Font Mono',
  'BigBlueTerm437 Nerd Font Mono',
  'More Perfect DOS VGA',
  'Perfect DOS VGA 437 Win',
  'Perfect DOS VGA 437',
  'VT323',
] as const

export const THEME_FONT_TARGETS: Readonly<Record<string, ThemeFontRequirement>> = {
  'windows-3-1': {
    slug: 'windows-3-1',
    os: 'windows',
    bundledId: 'fixedsys-excelsior',
    exactNfTwins: [],
    looseLookalikes: ['Courier New', 'Liberation Mono'],
  },
  'windows-95': {
    slug: 'windows-95',
    os: 'windows',
    bundledId: 'fixedsys-excelsior',
    exactNfTwins: [],
    looseLookalikes: ['Liberation Mono'],
  },
  'windows-98': {
    slug: 'windows-98',
    os: 'windows',
    bundledId: 'fixedsys-excelsior',
    exactNfTwins: [],
    looseLookalikes: ['Liberation Mono'],
  },
  'ms-dos': {
    slug: 'ms-dos',
    os: 'windows',
    bundledId: 'pxplus-ibm-vga9',
    exactNfTwins: [],
    looseLookalikes: ['PxPlus IBM VGA8', ...VGA_LOOSE_LOOKALIKES],
  },
  'qbasic': {
    slug: 'qbasic',
    os: 'windows',
    bundledId: 'pxplus-ibm-vga9',
    exactNfTwins: [],
    looseLookalikes: ['PxPlus IBM VGA8', ...VGA_LOOSE_LOOKALIKES],
  },
  'phosphor-amber': {
    slug: 'phosphor-amber',
    os: 'windows',
    bundledId: 'pxplus-ibm-mda',
    exactNfTwins: [],
    looseLookalikes: ['Glass TTY VT220', '3270 Nerd Font Mono', 'IBM 3270', 'VT323'],
  },
  'command-prompt': {
    slug: 'command-prompt',
    os: 'windows',
    nativeFaces: ['Lucida Console'],
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Liberation Mono'],
  },
  'command-silver': {
    slug: 'command-silver',
    os: 'windows',
    nativeFaces: ['Lucida Console'],
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Liberation Mono'],
  },
  'windows-xp': {
    slug: 'windows-xp',
    os: 'windows',
    nativeFaces: ['Lucida Console'],
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Liberation Mono'],
  },
  'powershell': {
    slug: 'powershell',
    os: 'windows',
    nativeFaces: ['Consolas'],
    bundledId: 'inconsolata',
    exactNfTwins: INCONSOLATA_TWINS,
    looseLookalikes: ['Cascadia Mono', ...CASCADIA_TWINS],
  },
  'windows-vista': {
    slug: 'windows-vista',
    os: 'windows',
    nativeFaces: ['Consolas'],
    bundledId: 'inconsolata',
    exactNfTwins: INCONSOLATA_TWINS,
    looseLookalikes: ['Cascadia Mono', ...CASCADIA_TWINS],
  },
  'windows-7': {
    slug: 'windows-7',
    os: 'windows',
    nativeFaces: ['Consolas'],
    bundledId: 'inconsolata',
    exactNfTwins: INCONSOLATA_TWINS,
    looseLookalikes: ['Cascadia Mono', ...CASCADIA_TWINS],
  },
  'campbell': {
    slug: 'campbell',
    os: 'windows',
    bundledId: 'cascadia-mono',
    exactNfTwins: CASCADIA_TWINS,
    looseLookalikes: ['Consolas'],
  },
  'apple-ii': {
    slug: 'apple-ii',
    os: 'mac',
    bundledId: 'print-char-21',
    exactNfTwins: [],
    looseLookalikes: ['PxPlus IBM VGA8', 'PxPlus IBM VGA 9x16', ...VGA_LOOSE_LOOKALIKES],
  },
  'classic-mac-os': {
    slug: 'classic-mac-os',
    os: 'mac',
    nativeFaces: ['Monaco'],
    bundledId: 'profont',
    exactNfTwins: PROFONT_TWINS,
    looseLookalikes: ['Courier New', 'Liberation Mono'],
  },
  'system-7': {
    slug: 'system-7',
    os: 'mac',
    nativeFaces: ['Monaco'],
    bundledId: 'profont',
    exactNfTwins: PROFONT_TWINS,
    looseLookalikes: ['Courier New', 'Liberation Mono'],
  },
  'mac-os-x-aqua': {
    slug: 'mac-os-x-aqua',
    os: 'mac',
    nativeFaces: ['Monaco'],
    bundledId: 'anonymous-pro',
    exactNfTwins: ANONYMOUS_PRO_TWINS,
    looseLookalikes: ['Menlo', 'Meslo LG S', 'DejaVu Sans Mono'],
  },
  'mac-os-x-pro': {
    slug: 'mac-os-x-pro',
    os: 'mac',
    nativeFaces: ['Menlo'],
    bundledId: 'meslo-lg-s',
    exactNfTwins: MESLO_TWINS,
    looseLookalikes: ['Monaco', 'Liberation Mono'],
  },
  'linux-tty': {
    slug: 'linux-tty',
    os: 'linux',
    bundledId: 'pxplus-ibm-vga8',
    exactNfTwins: [],
    looseLookalikes: ['Terminus (TTF)', 'Terminus', 'Terminus TTF', 'PxPlus IBM VGA 9x16', ...VGA_LOOSE_LOOKALIKES],
  },
  'xterm': {
    slug: 'xterm',
    os: 'linux',
    bundledId: 'fixed-6x13',
    exactNfTwins: [],
    looseLookalikes: ['GohuFont', 'GohuFont 14', 'DejaVu Sans Mono', 'Liberation Mono'],
  },
  'cde': {
    slug: 'cde',
    os: 'linux',
    nativeFaces: ['Lucida Sans Typewriter'],
    bundledId: 'liberation-mono',
    exactNfTwins: [],
    looseLookalikes: ['DejaVu Sans Mono', 'Courier New'],
  },
  'gnome-tango': {
    slug: 'gnome-tango',
    os: 'linux',
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Liberation Mono'],
  },
  'ubuntu-human': {
    slug: 'ubuntu-human',
    os: 'linux',
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Ubuntu Mono', 'Ubuntu Sans Mono', 'Liberation Mono'],
  },
  'phosphor-green': {
    slug: 'phosphor-green',
    os: 'windows',
    bundledId: 'pxplus-ibm-mda',
    exactNfTwins: [],
    looseLookalikes: ['Glass TTY VT220', '3270 Nerd Font Mono', 'IBM 3270', 'VT323'],
  },
  'ibm-3270': {
    slug: 'ibm-3270',
    os: 'windows',
    bundledId: 'ibm-3270',
    exactNfTwins: ['3270 Nerd Font Mono'],
    looseLookalikes: ['PxPlus IBM MDA', 'Glass TTY VT220', 'VT323'],
  },
  'mac-os-x-homebrew': {
    slug: 'mac-os-x-homebrew',
    os: 'mac',
    nativeFaces: ['Andale Mono', 'Monaco'],
    bundledId: 'meslo-lg-s',
    exactNfTwins: MESLO_TWINS,
    looseLookalikes: ['Menlo', 'Liberation Mono'],
  },
  'amiga-workbench': {
    slug: 'amiga-workbench',
    os: 'mac',
    bundledId: 'topaz-unicode-ks13',
    exactNfTwins: [],
    looseLookalikes: ['PxPlus IBM VGA8', ...VGA_LOOSE_LOOKALIKES],
  },
  'commodore-64': {
    slug: 'commodore-64',
    os: 'mac',
    nativeFaces: ['C64 Pro Mono'],
    bundledId: 'pet-me-64',
    exactNfTwins: [],
    looseLookalikes: VGA_LOOSE_LOOKALIKES,
  },
  'bbc-micro': {
    slug: 'bbc-micro',
    os: 'mac',
    bundledId: 'bedstead',
    exactNfTwins: [],
    looseLookalikes: VGA_LOOSE_LOOKALIKES,
  },
  'atari-st': {
    slug: 'atari-st',
    os: 'mac',
    bundledId: 'atari-st-8x16',
    exactNfTwins: [],
    looseLookalikes: VGA_LOOSE_LOOKALIKES,
  },
  'dec-vt220': {
    slug: 'dec-vt220',
    os: 'linux',
    bundledId: 'glass-tty-vt220',
    exactNfTwins: [],
    looseLookalikes: ['VT323', 'PxPlus IBM VGA8'],
  },
  'kde-breeze': {
    slug: 'kde-breeze',
    os: 'linux',
    nativeFaces: ['Hack'],
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Hack Nerd Font Mono', 'Liberation Mono'],
  },
  'haiku': {
    slug: 'haiku',
    os: 'linux',
    nativeFaces: ['Noto Sans Mono'],
    bundledId: 'dejavu-sans-mono',
    exactNfTwins: DEJAVU_TWINS,
    looseLookalikes: ['Noto Mono', 'Liberation Mono'],
  },
}

export const FONT_PROMPT_OPTIONS = (
  fontName: string,
  themeLabel: string,
): readonly [string, string, string, string] => [
  `Install ${fontName} for ${themeLabel}`,
  'Install all vintage OS fonts',
  'Skip this time (use fallback)',
  "Don't ask again",
] as const

export function findBundledFont(query: string): BundledFontSpec | undefined {
  const key = query.trim().toLowerCase()
  if (!key) return undefined
  const byId = BUNDLED_FONTS.find(f => f.id === key)
  if (byId) return byId
  const byTheme = THEME_FONT_TARGETS[key]
  if (byTheme) return BUNDLED_FONT_BY_ID[byTheme.bundledId]
  return BUNDLED_FONTS.find(
    f =>
      f.family.toLowerCase() === key ||
      f.displayName.toLowerCase() === key ||
      f.fileName.toLowerCase() === key ||
      f.aliases.some(a => a.toLowerCase() === key),
  )
}

function normalizeNfKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\bnerd font mono\b/g, 'nf')
    .replace(/\bnerd font\b/g, 'nf')
    .replace(/\s+/g, '')
}

function findMatchingFace(
  candidates: readonly string[] | undefined,
  installed: ReadonlySet<string>,
  allowNormalizedNf = false,
): string | undefined {
  if (!candidates?.length) return undefined
  const exact = candidates.find(face => installed.has(face))
  if (exact) return exact
  if (!allowNormalizedNf) return undefined
  const wanted = new Map<string, string>()
  for (const c of candidates) wanted.set(normalizeNfKey(c), c)
  for (const inst of installed) {
    if (wanted.has(normalizeNfKey(inst))) return inst
  }
  return undefined
}

export function resolveThemeFontStatus(
  theme: Theme,
  opts: { platform: RetroPlatform; installed: ReadonlySet<string>; hasSystemCascadia?: boolean },
): ThemeFontStatus {
  const req = THEME_FONT_TARGETS[theme.slug]
  const activeFallback = retroFontOf(theme, {
    platform: opts.platform,
    installed: opts.installed,
    hasSystemCascadia: opts.hasSystemCascadia,
  })
  if (!req) {
    return {
      status: 'native',
      targetFontId: '',
      targetFont: activeFallback.face,
      installedFace: activeFallback.face,
      activeFallback,
    }
  }
  const bundled = BUNDLED_FONT_BY_ID[req.bundledId]!
  const bundledFace = findMatchingFace([bundled.family, ...bundled.aliases], opts.installed)
  // Report the face the theme applies: an installed bundled face that retroFontOf picks wins over a native one.
  if (bundledFace && bundledFace.toLowerCase() === activeFallback.face.toLowerCase()) {
    return {
      status: 'bundled',
      targetFontId: bundled.id,
      targetFont: bundled.displayName,
      installedFace: bundledFace,
      activeFallback,
    }
  }
  const nativeFace = findMatchingFace(req.nativeFaces, opts.installed)
  if (nativeFace) {
    return {
      status: 'native',
      targetFontId: bundled.id,
      targetFont: bundled.displayName,
      installedFace: nativeFace,
      activeFallback,
    }
  }
  if (bundledFace) {
    return {
      status: 'bundled',
      targetFontId: bundled.id,
      targetFont: bundled.displayName,
      installedFace: bundledFace,
      activeFallback,
    }
  }
  const nfTwin = findMatchingFace(req.exactNfTwins, opts.installed, true)
  if (nfTwin) {
    return {
      status: 'nf-twin',
      targetFontId: bundled.id,
      targetFont: bundled.displayName,
      installedFace: nfTwin,
      activeFallback,
    }
  }
  return {
    status: 'missing',
    targetFontId: bundled.id,
    targetFont: bundled.displayName,
    activeFallback,
  }
}

const INVENTORY_TTL_MS = 10_000
const inventoryCache = new Map<string, { value: FontInventory; at: number }>()
const linuxFcCache = new Map<string, { families: Set<string>; at: number }>()
let linuxFcSeq = 0
let inventorySeq = 0

export function invalidateFontInventoryCache(): void {
  inventorySeq++
  linuxFcSeq++
  inventoryCache.clear()
  linuxFcCache.clear()
}

function fsPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/\/+$/, '')
}

async function safeExists($: EngineInterface, path: string): Promise<boolean> {
  try {
    return await $.fs.exists(path)
  } catch {
    return false
  }
}

async function safeStat($: EngineInterface, path: string): Promise<{ version?: number } | undefined> {
  try {
    const st = await $.fs.stat(path)
    return st && typeof st === 'object' ? st : undefined
  } catch {
    return undefined
  }
}

async function safeStatVersion($: EngineInterface, path: string): Promise<number | undefined> {
  try {
    const st = await $.fs.stat(path)
    return st && typeof st.version === 'number' ? st.version : undefined
  } catch (err) {
    if (err instanceof TypeError) return undefined
    if (/ENOENT|not found|no such/i.test(String(err))) return 0
    return undefined
  }
}

export async function resolveFontDirs($: EngineInterface, root: string): Promise<FontDirs> {
  const cleanRoot = fsPath(root)
  const [local, appData, xdgData] = await Promise.all([
    $.env.get('LOCALAPPDATA').then(v => fsPath(v || '')),
    $.env.get('APPDATA').then(v => fsPath(v || '')),
    $.env.get('XDG_DATA_HOME').then(v => fsPath(v || `${cleanRoot}/.local/share`)),
  ])
  return {
    root: cleanRoot,
    local,
    appData,
    xdgData,
    appSupport: `${cleanRoot}/Library/Application Support`,
  }
}

async function queryLinuxFontFamilies($: EngineInterface, cacheKey: string, fresh = false): Promise<Set<string>> {
  const cached = linuxFcCache.get(cacheKey)
  if (!fresh && cached && Date.now() - cached.at < INVENTORY_TTL_MS) return new Set(cached.families)
  const seq = ++linuxFcSeq
  const families = new Set<string>()
  try {
    const ran = await $.process.run(['fc-list', '--format=%{family}\n'], { timeoutMs: 600 })
    if (ran.exitCode === 0 && !ran.isStdoutTruncated && !ran.isStderrTruncated && ran.stdout) {
      for (const line of ran.stdout.split(/\r?\n/)) {
        for (const part of line.split(',')) {
          const trimmed = part.trim()
          if (trimmed) families.add(trimmed)
        }
      }
      if (seq === linuxFcSeq) {
        if (linuxFcCache.size >= 8) linuxFcCache.clear()
        linuxFcCache.set(cacheKey, { families: new Set(families), at: Date.now() })
      }
    }
  } catch {
    // fc-list is optional; fall back to direct file probes without caching failures.
  }
  return families
}

function buildFileToFacesMap(): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  const add = (fileName: string, face: string) => {
    let set = map.get(fileName)
    if (!set) {
      set = new Set<string>()
      map.set(fileName, set)
    }
    set.add(face)
  }
  for (const [face, files] of Object.entries(RETRO_FONT_FILES)) {
    for (const file of files) add(file, face)
  }
  for (const font of BUNDLED_FONTS) {
    add(font.fileName, font.family)
    for (const alias of font.aliases) add(font.fileName, alias)
  }
  return map
}

const FILE_TO_FACES = buildFileToFacesMap()

export async function detectFontInventory(
  $: EngineInterface,
  dirs: FontDirs,
  fresh = false,
): Promise<FontInventory> {
  const platform: RetroPlatform = dirs.appData || dirs.local
    ? 'windows'
    : (await safeExists($, dirs.appSupport))
      ? 'macos'
      : 'linux'

  const cacheKey = `${platform}|${dirs.root}|${dirs.local}|${dirs.xdgData}`
  const cached = inventoryCache.get(cacheKey)
  if (!fresh && cached && Date.now() - cached.at < INVENTORY_TTL_MS) {
    return {
      platform: cached.value.platform,
      installed: new Set(cached.value.installed),
      ...(cached.value.hasSystemCascadia !== undefined ? { hasSystemCascadia: cached.value.hasSystemCascadia } : {}),
    }
  }
  const seq = inventorySeq

  let fontDirs: string[]
  if (platform === 'windows') {
    const sysRoot = fsPath((await $.env.get('SystemRoot')) || (await $.env.get('SYSTEMROOT')) || (await $.env.get('WINDIR')) || '')
    const drive = /^[a-zA-Z]:/.exec(dirs.local || dirs.appData || dirs.root)?.[0] ?? 'C:'
    const winRoot = sysRoot || `${drive}/Windows`
    fontDirs = [`${winRoot}/Fonts`, ...(dirs.local ? [`${dirs.local}/Microsoft/Windows/Fonts`] : [])]
  } else if (platform === 'macos') {
    fontDirs = [`${dirs.root}/Library/Fonts`, '/Library/Fonts', '/System/Library/Fonts', '/System/Library/Fonts/Supplemental']
  } else {
    fontDirs = [
      `${dirs.xdgData}/fonts/themmey`,
      `${dirs.xdgData}/fonts`,
      `${dirs.xdgData}/fonts/truetype`,
      `${dirs.xdgData}/fonts/TTF`,
      `${dirs.xdgData}/fonts/NerdFonts`,
      `${dirs.root}/.fonts`,
      `${dirs.root}/.fonts/truetype`,
      `${dirs.root}/.fonts/NerdFonts`,
      '/usr/local/share/fonts',
      '/usr/share/fonts',
      '/usr/share/fonts/truetype',
      '/usr/share/fonts/TTF',
      '/usr/share/fonts/truetype/cascadia-code',
      '/usr/share/fonts/CascadiaCode',
      '/usr/share/fonts/truetype/msttcorefonts',
      '/usr/share/fonts/truetype/liberation',
      '/usr/share/fonts/truetype/liberation2',
      '/usr/share/fonts/liberation-mono-fonts',
      '/usr/share/fonts/truetype/dejavu',
      '/usr/share/fonts/truetype/ubuntu',
      '/usr/share/fonts/truetype/terminus',
      '/usr/share/fonts/truetype/inconsolata',
      '/usr/share/fonts/truetype/anonymous-pro',
    ]
  }

  const installed = new Set<string>()
  const uniqueFiles = [...FILE_TO_FACES.keys()]
  let listSupported = true
  const probeDirWithExists = async (dir: string) => {
    await Promise.all(
      uniqueFiles.map(async fileName => {
        if (await safeExists($, `${dir}/${fileName}`)) {
          for (const face of FILE_TO_FACES.get(fileName)!) installed.add(face)
        }
      }),
    )
  }

  const fallbackDirs: string[] = []
  await Promise.all(
    fontDirs.map(async dir => {
      try {
        const entries = await $.fs.list(dir)
        for (const entry of entries) {
          const faces = FILE_TO_FACES.get(entry.name)
          if (faces) {
            for (const face of faces) installed.add(face)
          }
        }
      } catch (err) {
        if (!/ENOENT|not found|no such/i.test(String(err))) {
          listSupported = false
          fallbackDirs.push(dir)
        }
      }
    }),
  )

  if (!listSupported && fallbackDirs.length > 0) {
    if (platform === 'linux') {
      const specificDirFiles: Array<readonly [string, readonly string[]]> = [
        [`${dirs.xdgData}/fonts/themmey`, BUNDLED_FONTS.map(f => f.fileName)],
        ['/usr/share/fonts/truetype/cascadia-code', ['CascadiaMono.ttf', 'CascadiaMonoPL.ttf']],
        ['/usr/share/fonts/CascadiaCode', ['CascadiaMono.ttf', 'CascadiaMonoPL.ttf']],
        ['/usr/share/fonts/truetype/msttcorefonts', ['cour.ttf', 'Courier_New.ttf', 'Courier New.ttf']],
        ['/usr/share/fonts/truetype/liberation', ['LiberationMono-Regular.ttf']],
        ['/usr/share/fonts/truetype/liberation2', ['LiberationMono-Regular.ttf']],
        ['/usr/share/fonts/liberation-mono-fonts', ['LiberationMono-Regular.ttf']],
        ['/usr/share/fonts/truetype/dejavu', ['DejaVuSansMono.ttf']],
        ['/usr/share/fonts/truetype/ubuntu', ['UbuntuMono-R.ttf', 'UbuntuMono-Regular.ttf', 'UbuntuSansMono-Regular.ttf', 'UbuntuSansMono[wght].ttf']],
        ['/usr/share/fonts/truetype/terminus', ['Terminus.ttf', 'TerminusTTF.ttf']],
        ['/usr/share/fonts/truetype/inconsolata', ['Inconsolata-Regular.ttf', 'Inconsolata.otf']],
        ['/usr/share/fonts/truetype/anonymous-pro', ['AnonymousPro-Regular.ttf']],
      ]
      const specificDirs = new Set(specificDirFiles.map(([d]) => d))
      const generalDirs = fallbackDirs.filter(d => !specificDirs.has(d))
      const generalFlags = await Promise.all(generalDirs.map(dir => safeExists($, dir)))
      const activeGeneralDirs = generalDirs.filter((_, i) => generalFlags[i])
      await Promise.all([
        ...specificDirFiles
          .filter(([d]) => fallbackDirs.includes(d))
          .flatMap(([dir, files]) =>
            files.map(async fileName => {
              if (await safeExists($, `${dir}/${fileName}`)) {
                for (const face of FILE_TO_FACES.get(fileName) ?? []) installed.add(face)
              }
            }),
          ),
        ...activeGeneralDirs.map(probeDirWithExists),
      ])
    } else {
      await Promise.all(fallbackDirs.map(probeDirWithExists))
    }
  }

  if (platform === 'linux') {
    const fcFamilies = await queryLinuxFontFamilies($, `${dirs.root}|${dirs.xdgData}`, fresh)
    for (const fam of fcFamilies) {
      installed.add(fam)
      if (fam === 'GohuFont') installed.add('GohuFont 14')
      if (fam === 'Terminus (TTF)') installed.add('Terminus')
      if (fam === 'ProFontWindows') installed.add('ProFont')
    }
  }

  let hasSystemCascadia: boolean | undefined
  if (platform === 'windows') {
    const winFonts = fontDirs[0]!
    if (await safeExists($, `${winFonts}/consola.ttf`)) {
      hasSystemCascadia = installed.has('Cascadia Mono')
    }
  }

  const result: FontInventory = {
    platform,
    installed,
    ...(hasSystemCascadia !== undefined ? { hasSystemCascadia } : {}),
  }
  if (seq === inventorySeq) {
    if (inventoryCache.size >= 8) inventoryCache.clear()
    inventoryCache.set(cacheKey, {
      value: {
        platform,
        installed: new Set(installed),
        ...(hasSystemCascadia !== undefined ? { hasSystemCascadia } : {}),
      },
      at: Date.now(),
    })
  }
  return result
}

export function fontManifestPath(root: string): string {
  return `${fsPath(root)}/.claude/themmey/font-manifest.json`
}

function emptyManifest(): FontManifest {
  return { version: 1, manifestRev: 0, fonts: {} }
}

function normalizeManifest(raw: unknown): FontManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyManifest()
  const obj = raw as { version?: unknown; manifestRev?: unknown; fonts?: unknown }
  const manifestRev = typeof obj.manifestRev === 'number' && Number.isFinite(obj.manifestRev) && obj.manifestRev >= 0
    ? Math.floor(obj.manifestRev)
    : 0
  const fonts: Record<string, FontManifestEntry> = {}
  if (obj.fonts && typeof obj.fonts === 'object' && !Array.isArray(obj.fonts)) {
    for (const [id, entryRaw] of Object.entries(obj.fonts as Record<string, unknown>)) {
      if (!entryRaw || typeof entryRaw !== 'object' || Array.isArray(entryRaw)) continue
      const e = entryRaw as Partial<FontManifestEntry>
      if (typeof e.dstPath !== 'string' || !e.dstPath) continue
      const loadedCount = typeof e.loadedCount === 'number' && Number.isFinite(e.loadedCount) && e.loadedCount >= 0
        ? Math.floor(e.loadedCount)
        : (e.loadedResource ? 1 : 0)
      const herdrPaths = Array.isArray(e.herdrPaths)
        ? [...new Set(e.herdrPaths.filter((p): p is string => typeof p === 'string' && p.length > 0))]
        : []
      fonts[id] = {
        id: typeof e.id === 'string' && e.id ? e.id : id,
        family: typeof e.family === 'string' ? e.family : '',
        fileName: typeof e.fileName === 'string' ? e.fileName : '',
        dstPath: e.dstPath,
        platform: e.platform === 'macos' || e.platform === 'linux' ? e.platform : 'windows',
        ownedFile: Boolean(e.ownedFile),
        ownedRegistry: Boolean(e.ownedRegistry),
        ...(typeof e.registryName === 'string' && e.registryName ? { registryName: e.registryName } : {}),
        loadedCount,
        ...(loadedCount > 0 ? { loadedResource: true } : {}),
        ...(herdrPaths.length > 0 ? { herdrPaths } : {}),
        installedAt: typeof e.installedAt === 'string' ? e.installedAt : '',
      }
    }
  }
  return { version: 1, manifestRev, fonts }
}

export async function readFontManifest($: EngineInterface, root: string): Promise<FontManifest> {
  const path = fontManifestPath(root)
  if (!(await safeExists($, path))) return emptyManifest()
  try {
    const raw = await $.fs.read(path)
    return normalizeManifest(JSON.parse(raw))
  } catch {
    return emptyManifest()
  }
}

const LOCK_STALE_MS = 120_000
const LOCK_TIMEOUT_MS = 15_000
const LOCK_POLL_MS = 25
let lockSeq = 0

type LockOwnerRecord = {
  owner: string
  at: number
  pid?: number
}

function toNativeWinPath(p: string): string {
  return p.replace(/\//g, '\\')
}

function currentPid(): number | undefined {
  const g = globalThis as { process?: { pid?: unknown } }
  return typeof g.process?.pid === 'number' && g.process.pid > 0 ? g.process.pid : undefined
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin)
}

function isWindowsPathOrPlatform(root: string, platform?: RetroPlatform): boolean {
  if (platform === 'windows') return true
  if (platform === 'macos' || platform === 'linux') return false
  return /^[a-zA-Z]:[\\/]/.test(root)
}

async function isPidAlive($: EngineInterface, pid: number, isWindows: boolean): Promise<boolean | undefined> {
  try {
    if (isWindows) {
      const ran = await $.process.run(
        ['powershell', '-NoProfile', '-NonInteractive', '-Command', `if (Get-Process -Id ${Math.floor(pid)} -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }`],
        { timeoutMs: 5000 },
      )
      return ran.exitCode === 0
    }
    const ran = await $.process.run(['kill', '-0', String(Math.floor(pid))], { timeoutMs: 3000 })
    if (ran.exitCode === 0) return true
    if (/operation not permitted|eperm/i.test(ran.stderr)) return true
    return false
  } catch {
    const g = globalThis as { process?: { kill?: (p: number, sig: number) => void } }
    if (typeof g.process?.kill === 'function') {
      try {
        g.process.kill(pid, 0)
        return true
      } catch (err) {
        const code = (err as { code?: string } | undefined)?.code
        return code === 'EPERM'
      }
    }
    return undefined
  }
}

async function readOwnerRecord($: EngineInterface, ownerPath: string): Promise<{ record?: LockOwnerRecord; version?: number }> {
  if (!(await safeExists($, ownerPath))) return {}
  const st = await safeStat($, ownerPath)
  try {
    const raw = await $.fs.read(ownerPath)
    const parsed = JSON.parse(raw) as Partial<LockOwnerRecord>
    if (parsed && typeof parsed.owner === 'string' && typeof parsed.at === 'number') {
      return {
        record: {
          owner: parsed.owner,
          at: parsed.at,
          ...(typeof parsed.pid === 'number' ? { pid: parsed.pid } : {}),
        },
        version: st?.version,
      }
    }
  } catch {
    // malformed or racing read
  }
  return { version: st?.version }
}

type FontManifestLockCtx = {
  manifest: FontManifest
  renew: () => Promise<void>
  commit: (next: FontManifest) => Promise<FontManifest>
  clearManifest: () => Promise<void>
}

async function withFontManifestLock<T>(
  $: EngineInterface,
  root: string,
  isWindows: boolean,
  fn: (ctx: FontManifestLockCtx) => Promise<T>,
): Promise<T> {
  const cleanRoot = fsPath(root)
  const themmeyDir = `${cleanRoot}/.claude/themmey`
  const lockDir = `${themmeyDir}/font-manifest.lock.d`
  const ownerPath = `${lockDir}/owner.json`
  const manifestPath = fontManifestPath(cleanRoot)
  const token = `${Date.now()}-${++lockSeq}-${Math.random().toString(36).slice(2, 10)}`
  const pid = currentPid()
  const deadline = Date.now() + LOCK_TIMEOUT_MS

  let mode: 'os-mkdir' | 'fs-fallback' = 'os-mkdir'
  let ownerVer: number | undefined
  let mkdirUnsupportedCount = 0

  const tryOsMkdir = async (): Promise<'acquired' | 'exists' | 'unsupported'> => {
    try {
      if (isWindows) {
        const ran = await $.process.run(['cmd', '/c', 'mkdir', toNativeWinPath(lockDir)], { timeoutMs: 5000 })
        if (ran.exitCode === 0) return 'acquired'
        if ((await safeExists($, lockDir)) || (await safeExists($, ownerPath))) return 'exists'
        if (/exist/i.test(ran.stderr)) return 'exists'
        return 'unsupported'
      }
      await $.process.run(['mkdir', '-p', themmeyDir], { timeoutMs: 5000 })
      const ran = await $.process.run(['mkdir', lockDir], { timeoutMs: 5000 })
      if (ran.exitCode === 0) return 'acquired'
      if ((await safeExists($, lockDir)) || (await safeExists($, ownerPath))) return 'exists'
      if (/exist/i.test(ran.stderr)) return 'exists'
      return 'unsupported'
    } catch {
      return 'unsupported'
    }
  }

  const removeDir = async () => {
    if (mode === 'os-mkdir') {
      try {
        await $.process.run(
          isWindows ? ['cmd', '/c', 'rmdir', toNativeWinPath(lockDir)] : ['rmdir', lockDir],
          { timeoutMs: 5000 },
        )
        return
      } catch {
        // fall through
      }
    }
    try {
      await $.fs.remove(lockDir)
    } catch {
      // ignore
    }
  }

  for (;;) {
    const mkdirRes = await tryOsMkdir()
    if (mkdirRes === 'acquired') {
      mode = 'os-mkdir'
      const payload = JSON.stringify({ owner: token, at: Date.now(), ...(pid !== undefined ? { pid } : {}) })
      await $.fs.write(ownerPath, payload)
      ownerVer = (await safeStat($, ownerPath))?.version
      break
    }

    if (mkdirRes === 'unsupported') {
      mkdirUnsupportedCount++
      if (mkdirUnsupportedCount >= 1) {
        mode = 'fs-fallback'
        const payload = JSON.stringify({ owner: token, at: Date.now(), ...(pid !== undefined ? { pid } : {}) })
        const wr = await $.fs.write(ownerPath, payload, { ifVersion: 0 })
        if (wr === undefined || !('isSet' in wr) || wr.isSet) {
          ownerVer = (wr && typeof wr === 'object' && 'version' in wr && typeof wr.version === 'number')
            ? wr.version
            : (await safeStat($, ownerPath))?.version ?? 1
          break
        }
      }
    }

    // Lock is held: inspect owner.json for staleness
    const { record, version } = await readOwnerRecord($, ownerPath)
    if (record && Date.now() - record.at > LOCK_STALE_MS) {
      let canReclaim = true
      if (typeof record.pid === 'number' && record.pid > 0) {
        const alive = await isPidAlive($, record.pid, isWindows)
        if (alive !== false) canReclaim = false
      }
      if (canReclaim) {
        let removedOwner = false
        try {
          if (typeof version === 'number' && version > 0) {
            const dr = await $.fs.remove(ownerPath, { ifVersion: version })
            removedOwner = dr === undefined || !('isDeleted' in dr) || dr.isDeleted
          } else {
            await $.fs.remove(ownerPath)
            removedOwner = true
          }
        } catch {
          removedOwner = false
        }
        if (removedOwner) {
          await removeDir()
          continue
        }
      }
    }

    if (Date.now() >= deadline) {
      throw new Error('font-manifest lock timed out')
    }
    await $.clock.sleep(LOCK_POLL_MS)
  }

  let released = false
  const assertOwner = async (): Promise<{ version?: number }> => {
    const cur = await readOwnerRecord($, ownerPath)
    if (!cur.record || cur.record.owner !== token) {
      throw new Error('font-manifest lock lost')
    }
    return { version: cur.version }
  }

  const renew = async () => {
    const cur = await assertOwner()
    const payload = JSON.stringify({ owner: token, at: Date.now(), ...(pid !== undefined ? { pid } : {}) })
    const ver = cur.version ?? ownerVer
    if (typeof ver === 'number' && ver > 0) {
      const wr = await $.fs.write(ownerPath, payload, { ifVersion: ver })
      if (wr && typeof wr === 'object' && 'isSet' in wr && !wr.isSet) {
        throw new Error('font-manifest lock lost')
      }
      if (wr && typeof wr === 'object' && 'version' in wr && typeof wr.version === 'number') {
        ownerVer = wr.version
      } else {
        ownerVer = ver + 1
      }
    } else {
      await $.fs.write(ownerPath, payload)
    }
  }

  let currentVer: number | undefined = await safeStatVersion($, manifestPath)
  const initialManifest = await readFontManifest($, cleanRoot)
  let currentRev = initialManifest.manifestRev

  const verifyManifestUnchanged = async () => {
    await assertOwner()
    const onDisk = await readFontManifest($, cleanRoot)
    if (onDisk.manifestRev !== currentRev) {
      throw new Error('font-manifest revision conflict')
    }
  }

  const commit = async (next: FontManifest): Promise<FontManifest> => {
    await verifyManifestUnchanged()
    const nextManifest: FontManifest = {
      version: 1,
      manifestRev: currentRev + 1,
      fonts: { ...next.fonts },
    }
    const serialized = JSON.stringify(nextManifest, null, 2) + '\n'
    const wr = typeof currentVer === 'number'
      ? await $.fs.write(manifestPath, serialized, { ifVersion: currentVer })
      : await $.fs.write(manifestPath, serialized)
    if (wr && typeof wr === 'object' && 'isSet' in wr && wr.isSet === false) {
      throw new Error('font-manifest version conflict')
    }
    currentRev = nextManifest.manifestRev
    currentVer = wr && typeof wr === 'object' && 'version' in wr && typeof wr.version === 'number'
      ? wr.version
      : (typeof currentVer === 'number' ? currentVer + 1 : undefined)
    return nextManifest
  }

  const clearManifest = async () => {
    await verifyManifestUnchanged()
    if (!(await safeExists($, manifestPath))) return
    try {
      if (typeof currentVer === 'number' && currentVer > 0) {
        const dr = await $.fs.remove(manifestPath, { ifVersion: currentVer })
        if (dr && typeof dr === 'object' && 'isDeleted' in dr && !dr.isDeleted) {
          throw new Error('font-manifest version conflict on remove')
        }
      } else {
        await $.fs.remove(manifestPath)
      }
      currentVer = typeof currentVer === 'number' ? 0 : undefined
    } catch (err) {
      if (!/ENOENT|not found|no such/i.test(String(err))) throw err
    }
  }

  try {
    return await fn({ manifest: initialManifest, renew, commit, clearManifest })
  } finally {
    if (!released) {
      released = true
      try {
        const cur = await readOwnerRecord($, ownerPath)
        if (cur.record?.owner === token) {
          try {
            if (typeof cur.version === 'number' && cur.version > 0) {
              await $.fs.remove(ownerPath, { ifVersion: cur.version })
            } else {
              await $.fs.remove(ownerPath)
            }
          } catch {
            // ignore
          }
          await removeDir()
        }
      } catch {
        // ignore cleanup error
      }
    }
  }
}

const WINDOWS_FONT_PS_SCRIPT = [
  '& {',
  "$ErrorActionPreference = 'Stop'",
  '$raw = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($args[0]))',
  '$req = $raw | ConvertFrom-Json',
  '$code = @"',
  'using System;',
  'using System.Runtime.InteropServices;',
  'public static class ThemmeyFontNative {',
  '  [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]',
  '  public static extern int AddFontResourceW(string lpszFilename);',
  '  [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]',
  '  public static extern bool RemoveFontResourceW(string lpFileName);',
  '  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]',
  '  public static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint Msg, UIntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);',
  '}',
  '"@',
  'Add-Type -TypeDefinition $code -Language CSharp | Out-Null',
  "$regPath = 'HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'",
  'if ($req.action -eq "install-batch") {',
  '  if (-not (Test-Path -LiteralPath $regPath)) { New-Item -Path $regPath -Force | Out-Null }',
  '  $existingProps = Get-ItemProperty -LiteralPath $regPath -ErrorAction SilentlyContinue',
  '  $existingNames = @{}',
  '  if ($null -ne $existingProps) { foreach ($p in $existingProps.PSObject.Properties) { $existingNames[$p.Name] = $true } }',
  '  $results = @()',
  '  $anyOk = $false',
  '  foreach ($item in $req.items) {',
  '    $hasExisting = $existingNames.ContainsKey($item.registryName)',
  '    $ownedRegistry = [bool]$item.existingOwnedRegistry',
  '    $regCreatedHere = $false',
  '    try {',
  '      if (-not $hasExisting) {',
  '        Set-ItemProperty -LiteralPath $regPath -Name $item.registryName -Value $item.dstPath -Type String',
  '        $existingNames[$item.registryName] = $true',
  '        $ownedRegistry = $true',
  '        $regCreatedHere = $true',
  '      }',
  '      $added = 0',
  '      if (-not [bool]$item.skipAddFontResource) {',
  '        $added = [ThemmeyFontNative]::AddFontResourceW($item.dstPath)',
  '        if ($added -le 0) {',
  '          if ($regCreatedHere) {',
  '            Remove-ItemProperty -LiteralPath $regPath -Name $item.registryName -ErrorAction SilentlyContinue',
  '            $existingNames.Remove($item.registryName)',
  '          }',
  '          $results += @{ id = $item.id; ok = $false; ownedRegistry = $false; added = 0; error = "AddFontResourceW returned 0" }',
  '          continue',
  '        }',
  '      }',
  '      $anyOk = $true',
  '      $results += @{ id = $item.id; ok = $true; ownedRegistry = $ownedRegistry; added = $added }',
  '    } catch {',
  '      if ($regCreatedHere) {',
  '        Remove-ItemProperty -LiteralPath $regPath -Name $item.registryName -ErrorAction SilentlyContinue',
  '        $existingNames.Remove($item.registryName)',
  '      }',
  '      $results += @{ id = $item.id; ok = $false; ownedRegistry = $false; added = 0; error = $_.Exception.Message }',
  '    }',
  '  }',
  '  if ($anyOk) {',
  '    $res = [UIntPtr]::Zero',
  '    [void][ThemmeyFontNative]::SendMessageTimeoutW([IntPtr]0xFFFF, 0x001D, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$res)',
  '  }',
  '  @{ ok = $true; results = $results } | ConvertTo-Json -Compress -Depth 4',
  '  exit 0',
  '}',
  'if ($req.action -eq "install") {',
  '  if (-not (Test-Path -LiteralPath $regPath)) { New-Item -Path $regPath -Force | Out-Null }',
  '  $existingProps = Get-ItemProperty -LiteralPath $regPath -ErrorAction SilentlyContinue',
  '  $hasExisting = $false',
  '  if ($null -ne $existingProps -and $existingProps.PSObject.Properties.Name -contains $req.registryName) { $hasExisting = $true }',
  '  $ownedRegistry = [bool]$req.existingOwnedRegistry',
  '  $regCreatedHere = $false',
  '  if (-not $hasExisting) {',
  '    Set-ItemProperty -LiteralPath $regPath -Name $req.registryName -Value $req.dstPath -Type String',
  '    $ownedRegistry = $true',
  '    $regCreatedHere = $true',
  '  }',
  '  $added = 0',
  '  if (-not [bool]$req.skipAddFontResource) {',
  '    $added = [ThemmeyFontNative]::AddFontResourceW($req.dstPath)',
  '    if ($added -le 0) {',
  '      if ($regCreatedHere) {',
  '        Remove-ItemProperty -LiteralPath $regPath -Name $req.registryName -ErrorAction SilentlyContinue',
  '      }',
  '      @{ ok = $false; ownedRegistry = $false; added = 0; error = "AddFontResourceW returned 0" } | ConvertTo-Json -Compress',
  '      exit 1',
  '    }',
  '  }',
  '  $res = [UIntPtr]::Zero',
  '  [void][ThemmeyFontNative]::SendMessageTimeoutW([IntPtr]0xFFFF, 0x001D, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$res)',
  '  @{ ok = $true; ownedRegistry = $ownedRegistry; added = $added } | ConvertTo-Json -Compress',
  '  exit 0',
  '}',
  'if ($req.action -eq "uninstall") {',
  '  $rem = [int]$req.loadedCount',
  '  for ($i = 0; $i -lt [int]$req.loadedCount; $i++) {',
  '    $ok = [ThemmeyFontNative]::RemoveFontResourceW($req.dstPath)',
  '    if ($ok) { $rem-- } else { break }',
  '  }',
  '  $regRemoved = $true',
  '  if ([bool]$req.ownedRegistry -and $req.registryName) {',
  '    if (Test-Path -LiteralPath $regPath) {',
  '      Remove-ItemProperty -LiteralPath $regPath -Name $req.registryName -ErrorAction SilentlyContinue',
  '      $afterProps = Get-ItemProperty -LiteralPath $regPath -ErrorAction SilentlyContinue',
  '      if ($null -ne $afterProps -and $afterProps.PSObject.Properties.Name -contains $req.registryName) { $regRemoved = $false }',
  '    }',
  '  }',
  '  $res = [UIntPtr]::Zero',
  '  [void][ThemmeyFontNative]::SendMessageTimeoutW([IntPtr]0xFFFF, 0x001D, [IntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$res)',
  '  @{ ok = $true; remainingLoadedCount = $rem; regRemoved = $regRemoved } | ConvertTo-Json -Compress',
  '  exit 0',
  '}',
  '}',
].join('\n')

function parsePsJson(stdout: string): Record<string, unknown> | undefined {
  const lines = stdout.trim().split(/\r?\n/).filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i]!) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      // ignore non-json line
    }
  }
  return undefined
}

async function readFontBase64($: EngineInterface, srcPath: string): Promise<string> {
  const raw = await $.fs.read(srcPath, { as: 'bytes' })
  if (raw && typeof raw === 'object' && 'base64' in raw && typeof raw.base64 === 'string') {
    return raw.base64
  }
  if (typeof raw === 'string') {
    return encodeBase64Utf8(raw)
  }
  throw new Error(`Unable to read font bytes from ${srcPath}`)
}

async function resolveHerdrConfigDirs($: EngineInterface, root: string): Promise<string[]> {
  const cleanRoot = fsPath(root)
  const [herdrAppHome, xdgConfig, userProfile, homeEnv] = await Promise.all([
    $.env.get('HERDR_APP_HOME').then(v => fsPath(v || '')),
    $.env.get('XDG_CONFIG_HOME').then(v => fsPath(v || '')),
    $.env.get('USERPROFILE').then(v => fsPath(v || '')),
    $.env.get('HOME').then(v => fsPath(v || '')),
  ])
  const candidates = [...new Set([
    ...(herdrAppHome ? [herdrAppHome] : []),
    ...(xdgConfig ? [`${xdgConfig}/herdr-app`] : []),
    `${cleanRoot}/.config/herdr-app`,
    ...(userProfile ? [`${userProfile}/.config/herdr-app`] : []),
    ...(homeEnv ? [`${homeEnv}/.config/herdr-app`] : []),
  ])]
  const out: string[] = []
  for (const dir of candidates) {
    if (await safeExists($, `${dir}/settings.json`)) out.push(dir)
  }
  return out
}

// Herdr caches system fonts at startup for its terminal font validator, but reloads .ttf/.otf
// files in herdr-app/fonts/ and mods/*/fonts/ live on every look change.
async function mirrorFontToHerdr(
  $: EngineInterface,
  font: BundledFontSpec,
  herdrDirs: readonly string[],
  existingPaths?: readonly string[],
  forceUpdate = false,
): Promise<string[]> {
  const owned = new Set(existingPaths ?? [])
  if (herdrDirs.length === 0) return [...owned]
  let cachedBase64: string | undefined
  const getBase64 = async () => {
    if (cachedBase64 === undefined) {
      cachedBase64 = await readFontBase64($, `${fsPath($.plugin.root)}/docs/fonts/${font.fileName}`)
    }
    return cachedBase64
  }
  for (const dir of herdrDirs) {
    if (await safeExists($, `${dir}/mods/themmey/fonts/${font.fileName}`)) continue
    const target = `${dir}/fonts/${font.fileName}`
    try {
      if (owned.has(target)) {
        if (forceUpdate || !(await safeExists($, target))) {
          await $.fs.write(target, { base64: await getBase64() })
        }
      } else if (!(await safeExists($, target))) {
        const wr = await $.fs.write(target, { base64: await getBase64() }, { ifVersion: 0 })
        if (wr === undefined || !('isSet' in wr) || wr.isSet === true) {
          owned.add(target)
        }
      }
    } catch {
      // Best-effort live Herdr mirror; never fail OS font install if Herdr dir is unwritable.
    }
  }
  return [...owned]
}

export async function installFonts(
  $: EngineInterface,
  root: string,
  fontIds: readonly string[],
  opts?: { platform?: RetroPlatform },
): Promise<FontInstallReport> {
  const dirs = await resolveFontDirs($, root)
  const detectedPlatform: RetroPlatform = opts?.platform ?? (
    dirs.appData || dirs.local
      ? 'windows'
      : (await safeExists($, dirs.appSupport))
        ? 'macos'
        : 'linux'
  )
  const isWindows = isWindowsPathOrPlatform(root, detectedPlatform)
  const herdrDirs = await resolveHerdrConfigDirs($, root)
  const requestedIds = [...new Set(fontIds.map(id => findBundledFont(id)?.id ?? id))]
  const installed: string[] = []
  const skippedExisting: string[] = []
  const failed: Array<{ id: string; error: string }> = []
  const warnings: string[] = []

  const manifest = await withFontManifestLock($, root, isWindows, async ({ manifest: curManifest, renew, commit }) => {
    const working: FontManifest = {
      version: 1,
      manifestRev: curManifest.manifestRev,
      fonts: { ...curManifest.fonts },
    }
    let lastCommitted: FontManifest = curManifest
    let dirty = false
    let linuxInstalledAny = false
    const linuxTargetDir = `${dirs.xdgData}/fonts/themmey`
    type PendingWinFont = {
      font: BundledFontSpec
      dstPath: string
      prevEntry: FontManifestEntry | undefined
      ownedFile: boolean
      createdFileHere: boolean
      prevLoaded: number
      skipAddFontResource: boolean
    }
    const pendingWinFonts: PendingWinFont[] = []

    for (const reqId of requestedIds) {
      await renew()
      const font = BUNDLED_FONT_BY_ID[reqId]
      if (!font) {
        failed.push({ id: reqId, error: `Unknown bundled font "${reqId}"` })
        continue
      }

      if (detectedPlatform === 'windows' && !dirs.local) {
        failed.push({ id: font.id, error: 'LOCALAPPDATA is not set for user-level Windows font install' })
        continue
      }

      const dstPath = detectedPlatform === 'windows'
        ? `${dirs.local}/Microsoft/Windows/Fonts/${font.fileName}`
        : detectedPlatform === 'macos'
          ? `${dirs.root}/Library/Fonts/${font.fileName}`
          : `${linuxTargetDir}/${font.fileName}`

      const prevEntry = working.fonts[font.id]
      let ownedFile = prevEntry?.ownedFile === true && prevEntry.dstPath === dstPath
      let createdFileHere = false

      const srcPath = `${fsPath($.plugin.root)}/docs/fonts/${font.fileName}`
      const dstExists = await safeExists($, dstPath)

      if (!ownedFile) {
        if (dstExists) {
          ownedFile = false
        } else {
          let base64: string
          try {
            base64 = await readFontBase64($, srcPath)
          } catch (err) {
            failed.push({ id: font.id, error: String(err) })
            if (dirty) {
              lastCommitted = await commit(working)
              dirty = false
            }
            continue
          }
          try {
            const wr = await $.fs.write(dstPath, { base64 }, { ifVersion: 0 })
            if (wr === undefined || !('isSet' in wr) || wr.isSet === true) {
              ownedFile = true
              createdFileHere = true
            } else {
              ownedFile = false
            }
          } catch (err) {
            failed.push({ id: font.id, error: String(err) })
            if (dirty) {
              lastCommitted = await commit(working)
              dirty = false
            }
            continue
          }
        }
      } else if (!dstExists) {
        let base64: string
        try {
          base64 = await readFontBase64($, srcPath)
          const wr = await $.fs.write(dstPath, { base64 }, { ifVersion: 0 })
          if (wr === undefined || !('isSet' in wr) || wr.isSet === true) {
            ownedFile = true
            createdFileHere = true
          } else {
            ownedFile = false
          }
        } catch (err) {
          failed.push({ id: font.id, error: String(err) })
          if (dirty) {
            lastCommitted = await commit(working)
            dirty = false
          }
          continue
        }
      }

      if (detectedPlatform === 'windows') {
        const prevLoaded = prevEntry && prevEntry.dstPath === dstPath
          ? (prevEntry.loadedCount ?? (prevEntry.loadedResource ? 1 : 0))
          : 0
        pendingWinFonts.push({
          font,
          dstPath,
          prevEntry,
          ownedFile,
          createdFileHere,
          prevLoaded,
          skipAddFontResource: prevLoaded >= 1,
        })
      } else {
        if (detectedPlatform === 'linux') linuxInstalledAny = true
        const herdrPaths = await mirrorFontToHerdr($, font, herdrDirs, prevEntry?.herdrPaths)
        if (ownedFile) {
          working.fonts[font.id] = {
            id: font.id,
            family: font.family,
            fileName: font.fileName,
            dstPath,
            platform: detectedPlatform,
            ownedFile: true,
            ownedRegistry: false,
            loadedCount: 0,
            ...(herdrPaths.length > 0 ? { herdrPaths } : {}),
            installedAt: prevEntry?.installedAt || new Date().toISOString(),
          }
          dirty = true
          if (createdFileHere) installed.push(font.id)
          else skippedExisting.push(font.id)
        } else {
          if (!prevEntry || herdrPaths.length !== (prevEntry.herdrPaths?.length ?? 0)) {
            working.fonts[font.id] = {
              id: font.id,
              family: font.family,
              fileName: font.fileName,
              dstPath,
              platform: detectedPlatform,
              ownedFile: false,
              ownedRegistry: false,
              loadedCount: 0,
              ...(herdrPaths.length > 0 ? { herdrPaths } : {}),
              installedAt: prevEntry?.installedAt || new Date().toISOString(),
            }
            dirty = true
          }
          skippedExisting.push(font.id)
        }
      }
    }

    if (detectedPlatform === 'windows' && pendingWinFonts.length > 0) {
      await renew()
      const recordWinResult = async (
        item: PendingWinFont,
        regOk: boolean,
        ownedRegistry: boolean,
        nextLoaded: number,
        regError: string,
      ) => {
        if (!regOk) {
          if (item.createdFileHere) {
            try {
              await $.fs.remove(item.dstPath)
            } catch {
              // best-effort rollback
            }
          }
          failed.push({ id: item.font.id, error: regError || 'Windows font registration failed' })
          return
        }
        const herdrPaths = await mirrorFontToHerdr($, item.font, herdrDirs, item.prevEntry?.herdrPaths)
        working.fonts[item.font.id] = {
          id: item.font.id,
          family: item.font.family,
          fileName: item.font.fileName,
          dstPath: item.dstPath,
          platform: 'windows',
          ownedFile: item.ownedFile,
          ownedRegistry,
          registryName: item.font.registryName,
          loadedCount: nextLoaded,
          ...(nextLoaded > 0 ? { loadedResource: true } : {}),
          ...(herdrPaths.length > 0 ? { herdrPaths } : {}),
          installedAt: item.prevEntry?.installedAt || new Date().toISOString(),
        }
        dirty = true
        if (item.createdFileHere || !item.skipAddFontResource || ownedRegistry) installed.push(item.font.id)
        else skippedExisting.push(item.font.id)
      }

      if (pendingWinFonts.length === 1) {
        const item = pendingWinFonts[0]!
        const payload = JSON.stringify({
          action: 'install',
          dstPath: toNativeWinPath(item.dstPath),
          registryName: item.font.registryName,
          existingOwnedRegistry: item.prevEntry?.ownedRegistry === true,
          skipAddFontResource: item.skipAddFontResource,
        })
        let regOk = false
        let ownedRegistry = item.prevEntry?.ownedRegistry === true
        let nextLoaded = item.prevLoaded
        let regError = ''
        try {
          const ran = await $.process.run(
            ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_FONT_PS_SCRIPT, encodeBase64Utf8(payload)],
            { timeoutMs: 15_000 },
          )
          const parsed = parsePsJson(ran.stdout)
          if (ran.exitCode === 0 && (parsed?.ok !== false)) {
            regOk = true
            if (typeof parsed?.ownedRegistry === 'boolean') ownedRegistry = parsed.ownedRegistry
            if (!item.skipAddFontResource) {
              const added = typeof parsed?.added === 'number' ? parsed.added : 1
              if (added <= 0) {
                regOk = false
                regError = 'AddFontResourceW returned 0'
              } else {
                nextLoaded = 1
              }
            }
          } else {
            regError = typeof parsed?.error === 'string'
              ? parsed.error
              : (ran.stderr || ran.stdout || `PowerShell exited with code ${ran.exitCode}`).trim()
          }
        } catch (err) {
          regError = String(err)
        }
        await recordWinResult(item, regOk, ownedRegistry, nextLoaded, regError)
      } else {
        const batchPayload = JSON.stringify({
          action: 'install-batch',
          items: pendingWinFonts.map(item => ({
            id: item.font.id,
            dstPath: toNativeWinPath(item.dstPath),
            registryName: item.font.registryName,
            existingOwnedRegistry: item.prevEntry?.ownedRegistry === true,
            skipAddFontResource: item.skipAddFontResource,
          })),
        })
        let batchResults: Map<string, Record<string, unknown>> | undefined
        let batchError = ''
        try {
          const ran = await $.process.run(
            ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_FONT_PS_SCRIPT, encodeBase64Utf8(batchPayload)],
            { timeoutMs: Math.max(20_000, pendingWinFonts.length * 4_000) },
          )
          const parsed = parsePsJson(ran.stdout)
          const rawResults = parsed?.results
          const list = Array.isArray(rawResults)
            ? rawResults
            : (rawResults && typeof rawResults === 'object' ? [rawResults] : undefined)
          if (ran.exitCode === 0 && parsed?.ok !== false && list) {
            batchResults = new Map()
            for (const entry of list) {
              if (entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string') {
                batchResults.set((entry as { id: string }).id, entry as Record<string, unknown>)
              }
            }
          } else {
            batchError = typeof parsed?.error === 'string'
              ? parsed.error
              : (ran.stderr || ran.stdout || `PowerShell exited with code ${ran.exitCode}`).trim()
          }
        } catch (err) {
          batchError = String(err)
        }

        for (const item of pendingWinFonts) {
          const entry = batchResults?.get(item.font.id)
          if (!entry) {
            await recordWinResult(item, false, item.prevEntry?.ownedRegistry === true, item.prevLoaded, batchError || 'Missing batch registration result')
            continue
          }
          let regOk = entry.ok !== false
          let ownedRegistry = typeof entry.ownedRegistry === 'boolean' ? entry.ownedRegistry : item.prevEntry?.ownedRegistry === true
          let nextLoaded = item.prevLoaded
          let regError = typeof entry.error === 'string' ? entry.error : ''
          if (regOk && !item.skipAddFontResource) {
            const added = typeof entry.added === 'number' ? entry.added : 1
            if (added <= 0) {
              regOk = false
              regError = 'AddFontResourceW returned 0'
            } else {
              nextLoaded = 1
            }
          }
          await recordWinResult(item, regOk, ownedRegistry, nextLoaded, regError)
        }
      }
    }

    if (detectedPlatform === 'linux' && linuxInstalledAny) {
      try {
        const fc = await $.process.run(['fc-cache', '-f', linuxTargetDir], { timeoutMs: 15_000 })
        if (fc.exitCode !== 0) {
          warnings.push(`fc-cache exited with code ${fc.exitCode}${fc.stderr ? `: ${fc.stderr.trim()}` : ''}`)
        }
      } catch (err) {
        warnings.push(`fc-cache skipped (${String(err)})`)
      }
    }

    if (dirty) {
      lastCommitted = await commit(working)
    }
    return lastCommitted
  })

  invalidateFontInventoryCache()
  return {
    ok: failed.length === 0,
    platform: detectedPlatform,
    installed,
    skippedExisting,
    failed,
    warnings,
    manifest,
  }
}

/** Bundled font ids shipped before font sync existed (0.8.4); the baseline for a store with no record. */
export const FONT_IDS_BEFORE_SYNC: readonly string[] = [
  'fixedsys-excelsior', 'pxplus-ibm-vga9', 'pxplus-ibm-vga8', 'pxplus-ibm-mda', 'liberation-mono',
  'inconsolata', 'cascadia-mono', 'print-char-21', 'profont', 'anonymous-pro', 'meslo-lg-s',
  'fixed-6x13', 'dejavu-sans-mono',
]

/** Store key that records which bundled font ids this install has already offered. */
export const FONT_CATALOG_STORE_KEY = 'fontCatalogIds'

export type FontSyncReport = {
  ok: boolean
  optedIn: boolean
  installed: string[]
  updated: string[]
  failed: Array<{ id: string; error: string }>
}

/**
 * Keeps Themmey's fonts in step with a Themmey update, for users who installed Themmey fonts before.
 * Installs bundled fonts added since the last sync and rewrites owned font files whose size differs
 * from the bundled file. Users with no Themmey-owned font keep the per-theme install prompt.
 */
export async function syncBundledFonts(
  $: EngineInterface,
  root: string,
  opts?: { platform?: RetroPlatform },
): Promise<FontSyncReport> {
  const currentIds = BUNDLED_FONTS.map(f => f.id)
  const stored = await $.store.get(FONT_CATALOG_STORE_KEY)
  const known = new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : FONT_IDS_BEFORE_SYNC)
  const manifest = await readFontManifest($, root)
  const owned = Object.values(manifest.fonts).filter(e => e.ownedFile)
  const report: FontSyncReport = { ok: true, optedIn: owned.length > 0, installed: [], updated: [], failed: [] }

  if (report.optedIn) {
    for (const entry of owned) {
      const font = BUNDLED_FONT_BY_ID[entry.id]
      if (!font || entry.fileName !== font.fileName) continue
      let size: unknown
      try {
        size = (await $.fs.stat(entry.dstPath) as { size?: unknown } | undefined)?.size
      } catch {
        continue
      }
      if (typeof size !== 'number' || size === font.bytesApprox) continue
      try {
        const base64 = await readFontBase64($, `${fsPath($.plugin.root)}/docs/fonts/${font.fileName}`)
        await $.fs.write(entry.dstPath, { base64 })
        for (const hp of entry.herdrPaths ?? []) {
          try {
            await $.fs.write(hp, { base64 })
          } catch {
            // best-effort refresh of Herdr live font mirror
          }
        }
        report.updated.push(font.id)
      } catch (err) {
        report.failed.push({ id: font.id, error: String(err) })
      }
    }

    const dirs = await resolveFontDirs($, root)
    const inv = await detectFontInventory($, dirs, true)
    const added = BUNDLED_FONTS.filter(f =>
      !known.has(f.id) &&
      !manifest.fonts[f.id] &&
      !findMatchingFace([f.family, ...f.aliases], inv.installed))
    if (added.length) {
      const res = await installFonts($, root, added.map(f => f.id), opts)
      report.installed.push(...res.installed)
      report.failed.push(...res.failed)
    }
    if (report.updated.length) invalidateFontInventoryCache()
  }

  report.ok = report.failed.length === 0
  // A font that failed to install stays unrecorded, so the next session retries it.
  const failedIds = new Set(report.failed.map(f => f.id))
  await $.store.set(FONT_CATALOG_STORE_KEY, currentIds.filter(id => !failedIds.has(id) || known.has(id)))
  return report
}

export async function uninstallFonts(
  $: EngineInterface,
  root: string,
): Promise<FontUninstallReport> {
  const dirs = await resolveFontDirs($, root)
  const detectedPlatform: RetroPlatform = dirs.appData || dirs.local
    ? 'windows'
    : (await safeExists($, dirs.appSupport))
      ? 'macos'
      : 'linux'
  const isWindows = isWindowsPathOrPlatform(root, detectedPlatform)
  const removed: string[] = []
  const retained: Array<{ id: string; reason: string }> = []
  const warnings: string[] = []

  const manifest = await withFontManifestLock<FontManifest>($, root, isWindows, async ({ manifest: curManifest, renew, commit, clearManifest }) => {
    const entries = Object.values(curManifest.fonts)
    if (entries.length === 0) return curManifest

    const nextFonts: Record<string, FontManifestEntry> = {}
    let linuxTouched = false
    let linuxDir = `${dirs.xdgData}/fonts/themmey`

    for (const entry of entries) {
      await renew()
      let remainingLoadedCount = entry.loadedCount ?? (entry.loadedResource ? 1 : 0)
      let regRemoved = !entry.ownedRegistry
      let fileRemoved = !entry.ownedFile
      const reasons: string[] = []

      if (entry.platform === 'windows' && (entry.ownedRegistry || remainingLoadedCount > 0)) {
        const payload = JSON.stringify({
          action: 'uninstall',
          dstPath: toNativeWinPath(entry.dstPath),
          registryName: entry.registryName || BUNDLED_FONT_BY_ID[entry.id]?.registryName || '',
          ownedRegistry: entry.ownedRegistry,
          loadedCount: remainingLoadedCount,
        })
        try {
          const ran = await $.process.run(
            ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_FONT_PS_SCRIPT, encodeBase64Utf8(payload)],
            { timeoutMs: 15_000 },
          )
          const parsed = parsePsJson(ran.stdout)
          if (ran.exitCode === 0 && parsed?.ok !== false) {
            if (typeof parsed?.remainingLoadedCount === 'number') {
              remainingLoadedCount = Math.max(0, Math.floor(parsed.remainingLoadedCount))
            } else {
              remainingLoadedCount = 0
            }
            if (typeof parsed?.regRemoved === 'boolean') {
              regRemoved = parsed.regRemoved
            } else {
              regRemoved = true
            }
          } else {
            regRemoved = !entry.ownedRegistry
            const msg = typeof parsed?.error === 'string'
              ? parsed.error
              : (ran.stderr || ran.stdout || `PowerShell exited with code ${ran.exitCode}`).trim()
            reasons.push(msg)
            warnings.push(`${entry.id}: ${msg}`)
          }
        } catch (err) {
          regRemoved = !entry.ownedRegistry
          const msg = String(err)
          reasons.push(msg)
          warnings.push(`${entry.id}: ${msg}`)
        }
      }

      if (entry.ownedFile) {
        if (entry.platform === 'linux') {
          linuxTouched = true
          const idx = entry.dstPath.lastIndexOf('/')
          if (idx > 0) linuxDir = entry.dstPath.slice(0, idx)
        }
        try {
          await $.fs.remove(entry.dstPath)
          fileRemoved = true
        } catch (err) {
          const msg = String(err)
          if (/ENOENT|not found|no such/i.test(msg)) {
            fileRemoved = true
          } else {
            fileRemoved = false
            reasons.push(msg)
            warnings.push(`${entry.id}: ${msg}`)
          }
        }
      }

      const remainingHerdrPaths: string[] = []
      for (const hp of entry.herdrPaths ?? []) {
        try {
          await $.fs.remove(hp)
        } catch (err) {
          const msg = String(err)
          if (!/ENOENT|not found|no such/i.test(msg)) {
            remainingHerdrPaths.push(hp)
            reasons.push(msg)
            warnings.push(`${entry.id}: ${msg}`)
          }
        }
      }

      const stillOwnedFile = entry.ownedFile && !fileRemoved
      const stillOwnedReg = entry.ownedRegistry && !regRemoved
      if (stillOwnedFile || stillOwnedReg || remainingLoadedCount > 0 || remainingHerdrPaths.length > 0) {
        nextFonts[entry.id] = {
          ...entry,
          ownedFile: stillOwnedFile,
          ownedRegistry: stillOwnedReg,
          loadedCount: remainingLoadedCount,
          ...(remainingLoadedCount > 0 ? { loadedResource: true } : { loadedResource: undefined }),
          ...(remainingHerdrPaths.length > 0 ? { herdrPaths: remainingHerdrPaths } : { herdrPaths: undefined }),
        }
        if (nextFonts[entry.id]!.loadedResource === undefined) delete nextFonts[entry.id]!.loadedResource
        if (nextFonts[entry.id]!.herdrPaths === undefined) delete nextFonts[entry.id]!.herdrPaths
        retained.push({
          id: entry.id,
          reason: reasons.join('; ') || 'font resource or file still locked',
        })
      } else {
        removed.push(entry.id)
      }
    }

    if (linuxTouched) {
      try {
        const fc = await $.process.run(['fc-cache', '-f', linuxDir], { timeoutMs: 15_000 })
        if (fc.exitCode !== 0) {
          warnings.push(`fc-cache exited with code ${fc.exitCode}${fc.stderr ? `: ${fc.stderr.trim()}` : ''}`)
        }
      } catch (err) {
        warnings.push(`fc-cache skipped (${String(err)})`)
      }
    }

    if (Object.keys(nextFonts).length === 0) {
      await clearManifest()
      return { version: 1 as const, manifestRev: curManifest.manifestRev + 1, fonts: {} }
    }
    const nextManifest: FontManifest = {
      version: 1,
      manifestRev: curManifest.manifestRev,
      fonts: nextFonts,
    }
    return await commit(nextManifest)
  })

  invalidateFontInventoryCache()
  return {
    ok: retained.length === 0,
    platform: detectedPlatform,
    removed,
    retained,
    warnings,
    manifest,
  }
}

export async function getFontStatusSummary(
  $: EngineInterface,
  root: string,
  fresh = false,
): Promise<FontCliStatus> {
  const dirs = await resolveFontDirs($, root)
  const [inventory, manifest, windowsFontVal, dontAskVal] = await Promise.all([
    detectFontInventory($, dirs, fresh),
    readFontManifest($, root),
    $.store.get('windowsFont'),
    $.store.get('fontPromptDontAsk'),
  ])
  const windowsFont = windowsFontVal !== false
  const fontPromptDontAsk = dontAskVal === true
  const osThemes = THEMES.filter(isOsTheme)
  const themes = osThemes.map(theme => {
    const resolved = resolveThemeFontStatus(theme, inventory)
    return {
      slug: theme.slug,
      label: theme.label,
      os: themeOs(theme)!,
      ...resolved,
    }
  })

  const bundled = BUNDLED_FONTS.map(font => {
    const entry = manifest.fonts[font.id]
    const themmeyManaged = Boolean(
      entry && (entry.ownedFile || entry.ownedRegistry || (entry.loadedCount ?? 0) > 0),
    )
    const nativeFaces = font.themeSlugs.flatMap(slug => THEME_FONT_TARGETS[slug]?.nativeFaces ?? [])
    const nativeMatch = findMatchingFace(nativeFaces, inventory.installed)
    const bundledMatch = findMatchingFace([font.family, ...font.aliases], inventory.installed)
    const nfMatch = findMatchingFace(font.nfTwins, inventory.installed, true)
    let status: ThemeFontStatusKind = 'missing'
    let installedFace: string | undefined
    // An installed bundled face that one of its themes applies counts as bundled, matching resolveThemeFontStatus.
    const applied = bundledMatch && themes.some(t => font.themeSlugs.includes(t.slug) && t.status === 'bundled' && t.installedFace === bundledMatch)
    if (applied) {
      status = 'bundled'
      installedFace = bundledMatch
    } else if (nativeMatch) {
      status = 'native'
      installedFace = nativeMatch
    } else if (bundledMatch) {
      status = 'bundled'
      installedFace = bundledMatch
    } else if (nfMatch) {
      status = 'nf-twin'
      installedFace = nfMatch
    }
    return {
      id: font.id,
      family: font.family,
      displayName: font.displayName,
      fileName: font.fileName,
      license: font.license,
      status,
      ...(installedFace ? { installedFace } : {}),
      themmeyManaged,
      themeSlugs: font.themeSlugs,
    }
  })

  return {
    platform: inventory.platform,
    windowsFont,
    fontPromptDontAsk,
    manifestCount: Object.keys(manifest.fonts).length,
    themes,
    bundled,
  }
}
