# Credits

Some palettes in `hooks/themes.ts` are adapted from these projects; themmey gives them its own names. The upstream copyright lines and license texts are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

- **Doki Theme** by Unthrottled: https://github.com/doki-theme/doki-theme-vscode (MIT)
- **termcn** by shadcn-labs: https://github.com/shadcn-labs/termcn
  Theme registry: https://termcn.dev (MIT).

- **Cute Pink Light** by WebFreak001: https://gitlab.com/WebFreak001/cute-vscode (CC0-1.0)
- **Catppuccin Latte** by Catppuccin: https://github.com/catppuccin/palette (MIT)
- **GitHub Light** by GitHub (Primer): https://github.com/primer/primitives (MIT)
- **Solarized Light** by Ethan Schoonover: https://github.com/altercation/solarized (MIT)
- **Rosé Pine Dawn** by Rosé Pine: https://github.com/rose-pine/palette (MIT)
- **Flexoki Light** by Steph Ango: https://github.com/kepano/flexoki (MIT)
- **Ayu Light** by Konstantin Pschera: https://github.com/ayu-theme/ayu-colors (MIT)
- **Everforest Light** by sainnhe: https://github.com/sainnhe/everforest (MIT)
- **Gruvbox Light** by morhetz: https://github.com/morhetz/gruvbox (MIT/X11 per its README; the repo has no LICENSE file)

- **Andromeda** by Eliver Lara: https://github.com/EliverLara/Andromeda (MIT)
- **Anti-Gravity Pink** by hap4114: https://github.com/hap4114/antigravity-pink (MIT), from version 0.1.0 of its [VS Code extension](https://marketplace.visualstudio.com/items?itemName=hap4114.antigravity-pink). All 16 terminal colors are the upstream values; see-through colors are blended onto the surface they sit on.
- **Bluloco Dark and Light** by Umberto Sonnino: https://github.com/uloco/bluloco.nvim (LGPL-3.0)
- **Cyberdream** (dark, light, muted) by Scott McKendry: https://github.com/scottmckendry/cyberdream.nvim (MIT)
- **Everblush** by the Everblush project: https://github.com/Everblush/everblush (MIT)
- **Melange Dark and Light** by savq: https://github.com/savq/melange-nvim (MIT)
- **Moonfly** by Bluz71: https://github.com/bluz71/vim-moonfly-colors (MIT)
- **Moonlight and Moonlight II** by atomiks: https://github.com/atomiks/moonlight-vscode-theme (MIT)
- **Noctis** and its 10 variants by Liviu Schera: https://github.com/liviuschera/noctis (MIT)
- **Oxocarbon** by nyoom-engineering: https://github.com/nyoom-engineering/oxocarbon.nvim (MIT)
- **Poimandres** (dark, darker, storm, white) by Paul Henschel: https://github.com/drcmda/poimandres-theme (MIT)
- **Sonokai** by sainnhe: https://github.com/sainnhe/sonokai (MIT)
- **Dark Pastel** is a classic terminal scheme with no single maintainer; it comes from the collection below.
- **Classic Windows & DOS Terminal Palettes** (`Campbell`, `Command Prompt` / `Vintage`, `PowerShell`, `Command Silver`, `Windows 3.1`, `MS-DOS` / `IBM 5153`, `QBasic`, `Phosphor Amber`, `Windows 95`, `Windows 98`, `Windows XP`, `Windows Vista`, and `Windows 7`) are adapted from Microsoft Windows Console / Windows Terminal defaults, classic desktop chrome eras, and IBM CGA/VGA BIOS & P3 CRT phosphor palettes.
- **Vintage Mac & Linux Terminal Palettes** (`Apple II`, `Classic Mac OS`, `System 7`, `Mac OS X Aqua`, `Mac OS X Pro`, `Linux TTY`, `XTerm`, `CDE`, `Ubuntu Human`, and `GNOME Tango`) are original adaptations inspired by Apple II P31 phosphor hardware, classic Macintosh System 1–7 / OS X Aqua & Terminal.app Pro eras, Linux virtual console VGA colors, MIT X11 XTerm, Motif CDE, Ubuntu Human, and the Tango Desktop Project palette.
- **Upstream ANSI values** for `Campbell` (Windows Terminal `defaults.json`, https://github.com/microsoft/terminal), `Command Prompt` (ColorTool `cmd-legacy.ini`), `MS-DOS`, `QBasic` and `Linux TTY` (IBM VGA RGBI text palette, as in Linux `drivers/tty/vt/vt.c`), `GNOME Tango` (gnome-terminal Tango palette, `src/profile-editor.cc`), `Mac OS X Pro` (Terminal.app Pro, via iTerm2-Color-Schemes `Pro`) and `IBM 3270` (x3270 3.3 default 3279 `colorScheme`, called `old-default` in newer x3270): ANSI black always takes the upstream value; every other slot keeps the upstream value unless it falls below 3.5:1 (bright black 3:1) on the theme background, where the slot keeps Themmey's earlier lighter value so text stays readable.
- **Retro Machine & Unix Terminal Palettes** (`Phosphor Green`, `IBM 3270`, `Mac OS X Homebrew`, `Amiga Workbench`, `Commodore 64`, `BBC Micro`, `Atari ST`, `DEC VT220`, `KDE Breeze`, and `Haiku`) use each era's documented defaults: the IBM 5151's "High-persistence, green phosphor (P39)" (IBM Monochrome Display technical reference, https://www.minuszerodegrees.net/oa/OA%20-%20IBM%20Monochrome%20Display%20(5151).pdf), a Zn2SiO4:Mn,As silicate with the same Mn emitter as P1 (CIE x 0.218, y 0.712 in RCA TPM-1508A, 1961, http://bitsavers.trailing-edge.com/components/rca/crt/TPM-1508A_RCA_Phosphors_Oct61.pdf), mapped into sRGB by holding its OKLab hue (`#00FF7C`); the x3270 3.3 default 3279 `colorScheme`, named `old-default` in newer x3270 (X11 `rgb.txt` values; https://x3270.miraheze.org/wiki/ColorScheme_resource); Terminal.app's built-in Homebrew profile (via iTerm2-Color-Schemes `Homebrew`); the Workbench 1.x/2.x pens (`wb.os1`/`wb.os2` in the AmigaFFH R package, https://github.com/cran/AmigaFFH); Philip "Pepto" Timmermann's VIC-II palette (https://www.pepto.de/projects/colorvic/2001/); the BBC Micro MODE 7 / Mullard SAA5050 teletext colors (the BBC Microcomputer User Guide says the default keyboard links start the machine in MODE 7 and its lines "normally consist of white letters and numbers (text) on a black background", https://rk.nvg.ntnu.no/bbc/doc/BBCUserGuide-1.00.pdf); the Atari ST TOS default palette registers (as reproduced in EmuTOS `bios/screen.c`) and the SM124 monochrome desktop (colour 0 is `$777`, which the Hatari emulator's `src/conv_st.c` draws as a white background with black pixels); the DEC VT220 white phosphor option (DEC sold white, green and amber "to suit your preference", https://www.vt100.net/docs/tp83/chapter3.html; the December 1987 Digital US Price List orders the monitors white, green, amber; the Owner's Manual (EK-VT220-UG-003) Display Set-Up figure shows light text on a dark screen and a block cursor); Konsole's `Breeze.colorscheme` (https://invent.kde.org/utilities/konsole); and Haiku Terminal's `kTermDefaults` (`src/apps/terminal/PrefHandler.cpp`, MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)).

- **Terminal colors of well-known palettes** (Everforest, Catppuccin, Dracula, Flexoki, GitHub, Gruvbox, Kanagawa, Material, Monokai, Night Owl, Nord, One Dark, OpenCode, Rosé Pine, Tokyo Night, Vercel, Vesper, Zenburn, Ayu, Cursor, Solarized) follow their own projects, mostly as collected in iTerm2-Color-Schemes. Everforest comes from sainnhe/everforest, Cobalt2 from wesbos/cobalt2-vscode, SynthWave '84 from robb0wen/synthwave-vscode, Shades of Purple from ahmadawais/shades-of-purple-vscode, Palenight from whizkydee/vscode-palenight-theme and Osaka Jade from basecamp/omarchy (its yellow uses the upstream bright yellow). Solarized's four grey bright slots keep the normal accent, and Monokai's blue is its cyan.

- **Terminal colors of the remaining palettes:** the Doki palettes use the six terminal colors of doki-theme-vscode plus the per-theme overrides in https://github.com/doki-theme/doki-master-theme, with its red and magenta exchanged (upstream stores a pink as red); the four palettes whose overrides have two pinks take their error color as red. AMOLED, Aura, Carbonfox, Matrix, Mercury, OC-2, Orng and Lucent Orng use colors from https://github.com/anomalyco/opencode theme files (the green and purple of both Orng palettes come from OpenCode's own opencode.json; Aura checked against https://github.com/daltonmenezes/aura-theme, Mercury's magenta is ours). Mint Fizz keeps Oxocarbon's colors but puts them in the slots they look like, with IBM Carbon's yellow. Default and the High Contrast pair are ours. Bright slots without an upstream value are a lighter tint of the normal color in dark themes and the same color in light ones.

Terminal palettes for all of these except Cyberdream, Moonlight and the OS-era palettes (sourced on their own lines above) are read from **iTerm2-Color-Schemes** by Mark Badolato and contributors: https://github.com/mbadolato/iTerm2-Color-Schemes (its LICENSE file; each scheme belongs to its creator). Cyberdream comes from its own repo's Windows Terminal files, and Moonlight from its VS Code extension (https://open-vsx.org/extension/atomiks/moonlight).

---

## Bundled Retro OS Font Pack (`docs/fonts/`)

Themmey bundles 19 period-accurate monospace TrueType and OpenType fonts in `docs/fonts/` to power both offline user-level OS font installation and live `@font-face` rendering on the web showcase. 18 files are unmodified upstream releases; `AtariST8x16.ttf` is built by Themmey from an upstream BDF bitmap (see section 14). In particular, `PrintChar21.ttf` is distributed strictly **byte-for-byte unmodified** alongside its verbatim license notice in [`docs/fonts/PrintChar21.LICENSE.txt`](./docs/fonts/PrintChar21.LICENSE.txt).

| File (`docs/fonts/`) | Font Family (SFNT Name ID 1) | PostScript (ID 6) | Size (bytes) | SHA-256 | Upstream Source | License |
|---|---|---|---|---|---|---|
| `FSEX302.ttf` | `Fixedsys Excelsior` | `FixedsysExcelsiorIIIb` | 580,724 | `842f8fbf80f57d867aeb1d2988140d3ea8b4718e5f687035b0a3b66756df3899` | https://github.com/kika/fixedsys/releases/tag/v3.09.10 | Public Domain / CC0-1.0 |
| `PxPlus_IBM_VGA_9x16.ttf` | `PxPlus IBM VGA 9x16` | `PxPlus_IBM_VGA_9x16` | 71,144 | `632f4409b32af37e5bbd5adc683c0f4a53d4a7b4707943c9f52a1eb3bfab14e3` | https://int10h.org/oldschool-pc-fonts/ (`oldschool_pc_font_pack_v2.2_win.zip`) | CC BY-SA 4.0 |
| `PxPlus_IBM_VGA8.ttf` | `PxPlus IBM VGA8` | `PxPlus_IBM_VGA8` | 70,956 | `4498eff500552b092bf08fc31633fbe5fe92d690c89cd12847ecffee1dc79307` | https://int10h.org/oldschool-pc-fonts/ (`oldschool_pc_font_pack_v1.01.zip`) | CC BY-SA 4.0 |
| `PxPlus_IBM_MDA.ttf` | `PxPlus IBM MDA` | `PxPlus_IBM_MDA` | 71,896 | `a4cb67dc08ecae8984dc9fde089c36be9654b1a44f53ef795688c292f8f71787` | https://int10h.org/oldschool-pc-fonts/ (`oldschool_pc_font_pack_v2.2_win.zip`) | CC BY-SA 4.0 |
| `LiberationMono-Regular.ttf` | `Liberation Mono` | `LiberationMono` | 319,508 | `f2b83c763e8afd21709333370bed4774337fae82267937e2b5aea7e2fbd922c1` | https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5 | SIL OFL 1.1 |
| `Inconsolata-Regular.ttf` | `Inconsolata` | `Inconsolata-Regular` | 105,284 | `ab56ea18c5c24d2b909261f0c63a14f9576dfabaf2e9ebd353062aa4149cefc7` | https://github.com/googlefonts/Inconsolata (`v3.100`) | SIL OFL 1.1 |
| `CascadiaMono.ttf` | `Cascadia Mono` | `CascadiaMono-Regular` | 714,804 | `08026f617eea315caca59898784e999f6cdb2d0c34d2040deeb042bcdc359fa2` | https://github.com/microsoft/cascadia-code/releases/tag/v2407.24 | SIL OFL 1.1 |
| `PrintChar21.ttf` | `Print Char 21` | `PrintChar21` | 501,992 | `c199b39eeae2a817c4f44bd1bdbcbead974e87dc4c7401193db831be2f2470e1` | https://www.kreativekorp.com/software/fonts/apple2/ (`pr.zip`) | Kreative Software Relay Fonts Free Use License v1.2f |
| `ProFontWindows.ttf` | `ProFontWindows` | `ProFontWindows` | 56,376 | `41e6896ec873f3ecacee8482c01bf7f8a365860588a7d855a65c748458a5f21d` | https://tobiasjung.name/profont/ (`ProFontWinTweaked.zip`) | MIT License |
| `AnonymousPro-Regular.ttf` | `Anonymous Pro` | `AnonymousPro-Regular` | 158,100 | `46d8b9a5f4b38fc9d30f3cdd676d4c6f78a9bef949bb1a8304216cc731eb87f8` | https://github.com/google/fonts/tree/main/ofl/anonymouspro (`v1.003`) | SIL OFL 1.1 |
| `MesloLGS-Regular.ttf` | `Meslo LG S` | `MesloLGS-Regular` | 636,152 | `9f142c57ab4fd32f0af16b750e42fe3421013ac83d384439aff9eed0f89b884a` | https://github.com/andreberg/Meslo-Font (`v1.2.1`) | Apache License 2.0 |
| `Fixed6x13-Regular.ttf` | `Fixed 6x13` | `Fixed6x13-Regular` | 385,988 | `aeaaddb8b058e2fad0dff134aaa724c4068bfad116036aaaad4f91a7753eec66` | https://github.com/jeebuscrossaint/misc-fixed-ttf/blob/89bdc83898eaac21d5c162c36348e7be78bb6903/ttf/Fixed6x13-Regular.ttf (from Markus Kuhn's X11 `ucs-fonts`) | Public Domain / CC0-1.0 |
| `DejaVuSansMono.ttf` | `DejaVu Sans Mono` | `DejaVuSansMono` | 340,712 | `b4a6c3e4faab8773f4ff761d56451646409f29abedd68f05d38c2df667d3c582` | https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37 | Bitstream Vera / Arev / Public Domain |
| `Glass_TTY_VT220.ttf` | `Glass TTY VT220` | `Glass_TTY_VT220` | 88,404 | `cc4d515abd736808f429f2df2fe950b6c13468c7a889a7032d074aa05f246958` | https://github.com/svofski/glasstty/blob/2bed112c6844db70fbd857ab138d3fc283439102/Glass_TTY_VT220.ttf | Public Domain (Unlicense) |
| `3270-Regular.ttf` | `IBM 3270` | `3270-Regular` | 255,248 | `81aa369c1f580253d3bc082de725039d0d95c5b7ccdc98107f3dabd0c76c561f` | https://github.com/rbanffy/3270font/releases/tag/v3.0.1 (`3270_fonts_d916271.zip`) | BSD 3-Clause |
| `topaz_unicode_ks13_regular.ttf` | `Topaz Unicode KS13` | `TopazUnicodeKS13` | 123,660 | `c343fe1acc4abfc19bcfcc4eb473edae6fa9f02f81c5c57af6121a65058633d9` | https://gitlab.com/Screwtapello/topaz-unicode (CI `build` artifact at `cd250227581720b52233292763ef5d7379196e11`) | ISC License |
| `PetMe64.ttf` | `Pet Me 64` | `PetMe64` | 389,392 | `1a5a4bf4af2076345480b1a99490a16503f0f5c167e200c8e7644fd40b72d9fd` | https://www.kreativekorp.com/software/fonts/c64/ (`petme.zip`) | Kreative Software Relay Fonts Free Use License v1.2f |
| `bedstead.otf` | `Bedstead` | `Bedstead` | 218,300 | `9473c5671c703d26e728a8187f8d30ca7a19497ee17cc5b076bd0fb6e2986007` | https://bjh21.me.uk/bedstead/ (`bedstead-3.261.zip`) | CC0 1.0 Universal |
| `AtariST8x16.ttf` | `Atari ST 8x16` | `AtariST8x16` | 40,428 | `ef0de38d3a3990cbb00179d12a6f2b076500a692ac2323a0b202746c02140649` | Built from https://github.com/ntwk/atarist-font (`atarist-normal.bdf`) by `scripts/fonts/atarist-bdf-to-ttf.py` | BSD 3-Clause |

### Font Attributions & Full License Notices

#### 1. Fixedsys Excelsior (`FSEX302.ttf`)
- **Author & Maintainer**: Originally authored by Darien Gavin Valentine (`@bathos`, fixedsysexcelsior.com); ligature release v3.09.10 maintained by Kirill Pertsev at https://github.com/kika/fixedsys.
- **License**: Public Domain / Creative Commons Zero Dedication (CC0-1.0): *"The creator(s) of this content have released it to the public domain. For jurisdictions where this is not permitted, it is released under the terms of the Creative Commons Zero Dedication."*

#### 2. The Ultimate Oldschool PC Font Pack (`PxPlus_IBM_VGA_9x16.ttf`, `PxPlus_IBM_VGA8.ttf`, `PxPlus_IBM_MDA.ttf`)
- **Author**: VileR (`int10h.org`), *The Ultimate Oldschool PC Font Pack* (v1.01 and v2.2, `(c) 2015-2020 VileR`).
- **Source**: https://int10h.org/oldschool-pc-fonts/
- **License**: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0) — https://creativecommons.org/licenses/by-sa/4.0/

#### 3. Print Char 21 (`PrintChar21.ttf`)
- **Author & Attribution**: Rebecca Bettencourt / Kreative Software (Kreative Korporation).
- **Source & Upstream Documentation**: https://www.kreativekorp.com/software/fonts/apple2/ (`pr.zip`). TrueType conversion of the Apple II 40-column/80-column text character ROM font, bundled strictly **byte-for-byte unmodified** alongside [`docs/fonts/PrintChar21.LICENSE.txt`](./docs/fonts/PrintChar21.LICENSE.txt).
- **Verbatim License (`FreeLicense.txt`)**:

```text
KREATIVE SOFTWARE RELAY FONTS FREE USE LICENSE
version 1.2f

Permission is hereby granted, free of charge, to any person or entity (the "User") obtaining a copy of the included font files (the "Software") produced by Kreative Software, to utilize, display, embed, or redistribute the Software, subject to the following conditions:

1. The User may sell copies of the Software for a fee.

1a. The User may give away copies of the Software free of charge provided this license and any documentation is included verbatim and credit is given to Kreative Korporation or Kreative Software.

2. The User may not modify, reverse-engineer, or create any derivative works of the Software.

3. Any Software carrying the following font names or variations thereof is not covered by this license and may be used under the terms of this license: Jewel Hill, Miss Diode n Friends, This is Beckie's font!

3a. Any Software carrying a font name ending with the string "Pro CE" is not covered by this license and may be used under the terms of this license.

4. This license becomes null and void if any of the above conditions are not met.

5. Kreative Software reserves the right to change this license at any time without notice.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NONINFRINGEMENT OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE SOFTWARE OR FROM OTHER DEALINGS IN THE SOFTWARE.
```

#### 4. ProFont (`ProFontWindows.ttf`)
- **Authors**: Andrew Welch, Carl Osterwald, Stephen C. Gilardi; Windows TrueType conversion by Mike Smith and "ardu", distributed by Tobias Jung at https://tobiasjung.name/profont/.
- **License**: MIT License:

```text
ProFont
MIT License

Copyright (c) 2014 Carl Osterwald, Stephen C. Gilardi, Andrew Welch

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF THE USE OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

#### 5. Meslo LG S (`MesloLGS-Regular.ttf`)
- **Author**: André Berg (https://github.com/andreberg/Meslo-Font, v1.2.1). Customized from Apple's Menlo-Regular (`Copyright © 2009 Apple Inc. Copyright © 2006 by Tavmjong Bah. Copyright © 2003 by Bitstream, Inc. All Rights Reserved.`).
- **License**: Apache License, Version 2.0:

```text
Copyright 2009, 2010, 2013 André Berg

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim) alleging that the Work or a Contribution
      incorporated within the Work constitutes direct or contributory
      patent infringement, then any patent licenses granted to You under
      this License for that Work shall terminate as of the date such
      litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices appear. The contents of the
          NOTICE file are for informational purposes only and do not
          modify the License. You may add Your own attribution notices
          within Derivative Works that You distribute, alongside or as an
          additional element to the Derivative Works, provided that such
          additional attribution notices cannot be construed as modifying
          the License.

      You may add Your own copyright notice to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided that Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including without limitation any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercising permissions granted by this
      License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for any damages, including any direct, indirect,
      special, incidental, or consequential damages of any character arising
      as a result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Liability. While redistributing the Work or
      Derivative Works thereof, You may choose to accept in support of,
      and/or offer warranty, indemnity, or liability obligations and/or
      rights consistent with this License. However, in accepting such
      obligations, You may act only on Your own behalf and on Your own
      responsibility, and not on behalf of any other Contributor, and only
      if You agree to indemnify, defend, and hold each Contributor
      harmless for any liability incurred by, or claims asserted against,
      such Contributor by reason of your accepting any such warranty
      or liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

#### 6. Fixed 6x13 (`Fixed6x13-Regular.ttf`)
- **Authors**: Original X11 `misc-fixed` 6×13 bitmap font (MIT/DEC) with Unicode extensions by Markus Kuhn (`ucs-fonts`, https://www.cl.cam.ac.uk/~mgk25/ucs-fonts.html); pixel-exact TrueType outline conversion from https://github.com/jeebuscrossaint/misc-fixed-ttf/tree/89bdc83898eaac21d5c162c36348e7be78bb6903.
- **License**: Public Domain / Creative Commons Zero Dedication (CC0-1.0): *"Public domain font. Share and enjoy. The converted fonts in ttf/ and the scripts in this repository are released into the public domain as well. Where that is not possible, they are licensed under CC0 1.0 Universal."*

#### 7. SIL Open Font License 1.1 Fonts (`LiberationMono-Regular.ttf`, `Inconsolata-Regular.ttf`, `CascadiaMono.ttf`, `AnonymousPro-Regular.ttf`)
- **Liberation Mono** (`LiberationMono-Regular.ttf`, v2.1.5):
  `Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine. Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.`
- **Inconsolata** (`Inconsolata-Regular.ttf`, v3.100):
  `Copyright 2006 The Inconsolata Project Authors (https://github.com/cyrealtype/Inconsolata)`
- **Cascadia Mono** (`CascadiaMono.ttf`, v2407.24):
  `Copyright (c) 2019 - Present, Microsoft Corporation, with Reserved Font Name Cascadia Code.`
- **Anonymous Pro** (`AnonymousPro-Regular.ttf`, v1.003):
  `Copyright (c) 2009, Mark Simonson (http://www.ms-studio.com, mark@marksimonson.com), with Reserved Font Name Anonymous Pro.`

```text
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components
as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to
a new environment.

"Author" refers to any designer, engineer, programmer, technical writer
or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining a
copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in
   Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
   redistributed and/or sold with any software, provided that each copy
   contains the above copyright notice and this license. These can be
   included either as stand-alone text files, human-readable headers or
   in the appropriate machine-readable metadata fields within text or
   binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
   Name(s) unless explicit written permission is granted by the
   corresponding Copyright Holder. This restriction only applies to the
   primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
   Software shall not be used to promote, endorse or advertise any
   Modified Version, except to acknowledge the contribution(s) of the
   Copyright Holder(s) and the Author(s) or with their explicit written
   permission.

5) The Font Software, modified or unmodified, in part or in whole, must
   be distributed entirely under this license, and must not be distributed
   under any other license. The requirement for fonts to remain under
   this license does not apply to any document created using the Font
   Software.

TERMINATION
This license becomes null and void if any of the above conditions are not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS
IN THE FONT SOFTWARE.
```

#### 8. DejaVu Sans Mono (`DejaVuSansMono.ttf`, v2.37)
- **Source**: https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37
- **License**:

```text
Fonts are (c) Bitstream (see below). DejaVu changes are in public domain.
Glyphs imported from Arev fonts are (c) Tavmjong Bah (see below)

Bitstream Vera Fonts Copyright
------------------------------

Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved. Bitstream Vera is
a trademark of Bitstream, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of the fonts accompanying this license ("Fonts") and associated
documentation files (the "Font Software"), to reproduce and distribute the
Font Software, including without limitation the rights to use, copy, merge,
publish, distribute, and/or sell copies of the Font Software, and to permit
persons to whom the Font Software is furnished to do so, subject to the
following conditions:

The above copyright and trademark notices and this permission notice shall
be included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular
the designs of glyphs or characters in the Fonts may be modified and
additional glyphs or characters may be added to the Fonts, only if the fonts
are renamed to names not containing either the words "Bitstream" or the word
"Vera".

This License becomes null and void to the extent applicable to Fonts or Font
Software that has been modified and is distributed under the "Bitstream
Vera" names.

The Font Software may be sold as part of a larger software package but no
copy of one or more of the Font Software typefaces may be sold by itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME
FOUNDATION BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING
ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF
THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN
THE FONT SOFTWARE.

Except as contained in this notice, the names of Gnome, the Gnome
Foundation, and Bitstream Inc., shall not be used in advertising or
otherwise to promote the sale, use or other dealings in this Font Software
without prior written authorization from the Gnome Foundation or Bitstream
Inc., respectively. For further information, contact: fonts at gnome dot
org.

Arev Fonts Copyright
------------------------------

Copyright (c) 2006 by Tavmjong Bah. All Rights Reserved.

Permission is hereby granted, free of charge, to any person obtaining
a copy of the fonts accompanying this license ("Fonts") and
associated documentation files (the "Font Software"), to reproduce
and distribute the modifications to the Bitstream Vera Font Software,
including without limitation the rights to use, copy, merge, publish,
distribute, and/or sell copies of the Font Software, and to permit
persons to whom the Font Software is furnished to do so, subject to
the following conditions:

The above copyright and trademark notices and this permission notice
shall be included in all copies of one or more of the Font Software
typefaces.

The Font Software may be modified, altered, or added to, and in
particular the designs of glyphs or characters in the Fonts may be
modified and additional glyphs or characters may be added to the
Fonts, only if the fonts are renamed to names not containing either
the words "Tavmjong Bah" or the word "Arev".

This License becomes null and void to the extent applicable to Fonts
or Font Software that has been modified and is distributed under the
"Tavmjong Bah Arev" names.

The Font Software may be sold as part of a larger software package but
no copy of one or more of the Font Software typefaces may be sold by
itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL
TAVMJONG BAH BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

Except as contained in this notice, the name of Tavmjong Bah shall not
be used in advertising or otherwise to promote the sale, use or other
dealings in this Font Software without prior written authorization
from Tavmjong Bah. For further information, contact: tavmjong @ free
. fr.
```

#### 9. Glass TTY VT220 (`Glass_TTY_VT220.ttf`)
- **Author**: Viacheslav Slavinsky (svofski), with contributors: https://github.com/svofski/glasstty (official page http://sensi.org/~svo/glasstty/).
- **License**: "GlassTTY VT220 is free and unencumbered software released into the public domain" (The Unlicense, https://unlicense.org/).

#### 10. IBM 3270 (`3270-Regular.ttf`, v3.0.1)
- **Source**: https://github.com/rbanffy/3270font. Derived from the x3270 font.
- **License**: BSD 3-Clause (the font) and SIL OFL 1.1 (the FontForge source, not bundled):

```text
Copyright 2022 The 3270font Authors (https://github.com/rbanffy/3270font)

Copyright (c) 2011-2022, Ricardo Banffy.
Copyright (c) 1993-2011, Paul Mattes.
Copyright (c) 2004-2005, Don Russell.
Copyright (c) 2004, Dick Altenbern.
Copyright (c) 1990, Jeff Sparkes.
Copyright (c) 1989, Georgia Tech Research Corporation (GTRC), Atlanta, GA 30332.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

    * Redistributions of source code must retain the above copyright notice,
      this list of conditions and the following disclaimer.

    * Redistributions in binary form must reproduce the above copyright notice,
      this list of conditions and the following disclaimer in the documentation
      and/or other materials provided with the distribution.

    * Neither the name of Ricardo Banffy, Paul Mattes, Don Russell,
      Dick Altenbern, Jeff Sparkes, GTRC nor the names of their contributors
      may be used to endorse or promote products derived from this software
      without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL RICARDO BANFFY, PAUL MATTES, DON RUSSELL, DICK ALTENBERN, JEFF
SPARKES OR GTRC BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT
OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT,
STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY
OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The Debian Logo glyph is based on the Debian Open Use Logo and is
Copyright (c) 1999 Software in the Public Interest, Inc., and it is
incorporated here under the terms of the Creative Commons
Attribution-ShareAlike 3.0 Unported License. The logo is released
under the terms of the GNU Lesser General Public License, version 3 or
any later version, or, at your option, of the Creative Commons
Attribution-ShareAlike 3.0 Unported License.

Ubuntu, the Ubuntu logo and the Circle of Friends symbol are
registered trademarks of Canonical Ltd.

The Fontforge SFD font description file is optionally licensed under
the SIL Open Font License v1.1 with no Reserved Font Name. This
license is available with a FAQ at http://scripts.sil.org/OFL.
```

#### 11. Topaz Unicode KS13 (`topaz_unicode_ks13_regular.ttf`)
- **Author**: Screwtapello, from the Amiga Kickstart 1.3 Topaz 8 ROM font: https://gitlab.com/Screwtapello/topaz-unicode
- **License**:

```text
It is my understanding that bitmap fonts cannot practically be copyrighted,
so you do not need any kind of licence to use this font. However, if you would
like to be safe, and to cover the non-font contents of this repository (such
as the README and build scripts), you can consider it under the ISC licence:

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

#### 12. Pet Me 64 (`PetMe64.ttf`)
- **Author & Attribution**: Rebecca Bettencourt / Kreative Software (Kreative Korporation).
- **Source**: https://www.kreativekorp.com/software/fonts/c64/ (`petme.zip`, sha256 `5479b901ef7b5f87bbd1a24ca13afe116f56450f97025ac6e28776f5a77edf6e`). TrueType recreation of the Commodore 64 character ROM, bundled byte-for-byte unmodified alongside [`docs/fonts/PetMe64.LICENSE.txt`](./docs/fonts/PetMe64.LICENSE.txt), the verbatim `FreeLicense.txt` from the archive.
- **License**: Kreative Software Relay Fonts Free Use License v1.2f (verbatim text in section 3 and in `docs/fonts/PetMe64.LICENSE.txt`). Themmey gives the font away free of charge and does not modify it.

#### 13. Bedstead (`bedstead.otf`, v3.261)
- **Author**: Ben Harris, https://bjh21.me.uk/bedstead/ . An outline font of the Mullard SAA5050 teletext character generator used by the BBC Micro's Mode 7, including its character-rounding diagonals.
- **License**: CC0 1.0 Universal; the full text ships as [`docs/fonts/Bedstead.LICENSE.txt`](./docs/fonts/Bedstead.LICENSE.txt) (`COPYING` from the archive). The author: "The program that generates Bedstead and all of the newly-designed glyphs have been released into the public domain."

#### 14. Atari ST 8x16 (`AtariST8x16.ttf`)
- **Author**: ntwk, *Atarist* bitmap font: https://github.com/ntwk/atarist-font , a rebranding of the Atari ST high-resolution 8x16 system font, itself based on a font from http://www.modelb.bbcmicro.com/retro-fonts.html .
- **Build**: `python -I scripts/fonts/atarist-bdf-to-ttf.py atarist-normal.bdf docs/fonts/AtariST8x16.ttf` turns each bitmap pixel into a 100-unit square on a 1600-unit em, so the font draws its native 8x16 cell at 16 px. The output is deterministic and matches the SHA-256 above.
- **License**: BSD 3-Clause; the full text ships as [`docs/fonts/AtariST8x16.LICENSE.txt`](./docs/fonts/AtariST8x16.LICENSE.txt):

```text
Copyright 2015 ntwk

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

1. Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
“AS IS” AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
