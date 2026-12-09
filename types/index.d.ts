export type ThemeColors = {
  bg: string
  fg: string
  accent: string
  muted: string
  subtle: string
  selection: string
  widget: string
  cursor: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  error: string
  interface: string
  purple: string
  func: string
  constant: string
  cls: string
  bool: string
  /** Optional solid panel colors used by Herdr. */
  sidebar?: string
  frame?: string
  popup?: string
  button?: string
  hover?: string
  border?: string
  input?: string
}

/** The 16 terminal colors of a theme that ships its own palette: the picker uses them as they are. */
export type Ansi16 = Record<
  'black' | 'red' | 'green' | 'yellow' | 'blue' | 'purple' | 'cyan' | 'white' | 'brightBlack' | 'brightRed' | 'brightGreen' | 'brightYellow' | 'brightBlue' | 'brightPurple' | 'brightCyan' | 'brightWhite',
  string
>

/** The shared accent file (~/.claude/mods/theme-accent.json) that other mods can read. */
export type Accent = {
  name: string
  dark: boolean
  accent: string
  accent2: string
  muted: string
  text: string
  subtle: string
}

export type ThemeOs = 'windows' | 'mac' | 'linux'

export type Theme = {
  name: string
  label: string
  slug: string
  dark: boolean
  /** Platform classification for the picker's OS tab ('windows' | 'mac' | 'linux'). */
  os?: ThemeOs
  /** Preserved for backward compatibility on all classic Windows themes. */
  windows?: boolean
  colors: ThemeColors
  ansi?: Ansi16
}

declare module 'claude-code' {
  interface PluginState {
    /**
     * highlight: the highlighted card's slug; current: the slug last applied;
     * followed: the slug whose Windows Terminal scheme and accent were last written;
     * live: the theme preference Claude Code draws with now; seen: the preference settings.json last held;
     * asked: this session opened /theme for the person and has not read the preference again;
     * outside: the slug whose colors the terminals show now;
     * pending: the slug whose terminal colors wait until Claude Code draws the live file.
     */
    'themmey': { highlight: string; tab: 'dark' | 'light' | 'os' | 'favorites'; query: string; searching: boolean; current: string; appliedFont: boolean; followed: string; live: string; seen: string; asked: boolean; pending: string; outside: string }
  }
}
