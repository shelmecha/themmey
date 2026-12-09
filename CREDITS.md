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

Terminal palettes for all of these except Cyberdream and Moonlight are read from **iTerm2-Color-Schemes** by Mark Badolato and contributors: https://github.com/mbadolato/iTerm2-Color-Schemes (its LICENSE file; each scheme belongs to its creator). Cyberdream comes from its own repo's Windows Terminal files, and Moonlight from its VS Code extension (https://open-vsx.org/extension/atomiks/moonlight).

---

## Bundled Retro OS Font Pack (`docs/fonts/`)

Themmey bundles 12 period-accurate monospace TrueType fonts in `docs/fonts/` to power both offline user-level OS font installation and live `@font-face` rendering on the web showcase. All 12 files are unmodified upstream `.ttf` releases (except filename normalization for `TerminusTTF.ttf` from `TerminusTTF-4.49.3.ttf`). In particular, `PrintChar21.ttf` is distributed strictly **byte-for-byte unmodified** alongside its verbatim license notice in [`docs/fonts/PrintChar21.LICENSE.txt`](./docs/fonts/PrintChar21.LICENSE.txt).

| File (`docs/fonts/`) | Font Family (SFNT Name ID 1) | PostScript (ID 6) | Size (bytes) | SHA-256 | Upstream Source | License |
|---|---|---|---|---|---|---|
| `FSEX302.ttf` | `Fixedsys Excelsior` | `FixedsysExcelsiorIIIb` | 580,724 | `842f8fbf80f57d867aeb1d2988140d3ea8b4718e5f687035b0a3b66756df3899` | https://github.com/kika/fixedsys/releases/tag/v3.09.10 | Public Domain / CC0-1.0 |
| `PxPlus_IBM_VGA8.ttf` | `PxPlus IBM VGA8` | `PxPlus_IBM_VGA8` | 70,956 | `4498eff500552b092bf08fc31633fbe5fe92d690c89cd12847ecffee1dc79307` | https://int10h.org/oldschool-pc-fonts/ (`oldschool_pc_font_pack_v1.01.zip`) | CC BY-SA 4.0 |
| `PxPlus_IBM_MDA.ttf` | `PxPlus IBM MDA` | `PxPlus_IBM_MDA` | 71,896 | `a4cb67dc08ecae8984dc9fde089c36be9654b1a44f53ef795688c292f8f71787` | https://int10h.org/oldschool-pc-fonts/ (`oldschool_pc_font_pack_v2.2_win.zip`) | CC BY-SA 4.0 |
| `LiberationMono-Regular.ttf` | `Liberation Mono` | `LiberationMono` | 319,508 | `f2b83c763e8afd21709333370bed4774337fae82267937e2b5aea7e2fbd922c1` | https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5 | SIL OFL 1.1 |
| `CascadiaMono.ttf` | `Cascadia Mono` | `CascadiaMono-Regular` | 714,804 | `08026f617eea315caca59898784e999f6cdb2d0c34d2040deeb042bcdc359fa2` | https://github.com/microsoft/cascadia-code/releases/tag/v2407.24 | SIL OFL 1.1 |
| `PrintChar21.ttf` | `Print Char 21` | `PrintChar21` | 501,992 | `c199b39eeae2a817c4f44bd1bdbcbead974e87dc4c7401193db831be2f2470e1` | https://www.kreativekorp.com/software/fonts/apple2/ (`pr.zip`) | Kreative Software Relay Fonts Free Use License v1.2f |
| `ProFontWindows.ttf` | `ProFontWindows` | `ProFontWindows` | 56,376 | `41e6896ec873f3ecacee8482c01bf7f8a365860588a7d855a65c748458a5f21d` | https://tobiasjung.name/profont/ (`ProFontWinTweaked.zip`) | MIT License |
| `MesloLGS-Regular.ttf` | `Meslo LG S` | `MesloLGS-Regular` | 636,152 | `9f142c57ab4fd32f0af16b750e42fe3421013ac83d384439aff9eed0f89b884a` | https://github.com/andreberg/Meslo-Font (`v1.2.1`) | Apache License 2.0 |
| `TerminusTTF.ttf` | `Terminus (TTF)` | `TerminusTTF` | 500,668 | `f668ad7884635e112bcfa2ced6ccb9550128f643bf539cb049bd90bd8afbf4b3` | https://files.ax86.net/terminus-ttf/ (`4.49.3`) | SIL OFL 1.1 |
| `gohufont-14.ttf` | `GohuFont` | `GohuFont-14` | 31,264 | `57f08a671de5bf90ceafcd8f8a7d76fdc23b513e6de1537e8a589f47ddee4568` | https://github.com/koemaeda/gohufont-ttf / https://font.gohu.org/ | WTFPL v2 |
| `DejaVuSansMono.ttf` | `DejaVu Sans Mono` | `DejaVuSansMono` | 340,712 | `b4a6c3e4faab8773f4ff761d56451646409f29abedd68f05d38c2df667d3c582` | https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37 | Bitstream Vera / Arev / Public Domain |
| `UbuntuMono-R.ttf` | `Ubuntu Mono` | `UbuntuMono-Regular` | 205,748 | `b35dd9d2131d5d83a9b87fe9ad22c6288fa3d17688d43302c14da29812417d63` | https://design.ubuntu.com/font (`ubuntu-font-family-0.83.zip`) | Ubuntu Font Licence 1.0 |

### Font Attributions & Full License Notices

#### 1. Fixedsys Excelsior (`FSEX302.ttf`)
- **Author & Maintainer**: Originally authored by Darien Gavin Valentine (`@bathos`, fixedsysexcelsior.com); ligature release v3.09.10 maintained by Kirill Pertsev at https://github.com/kika/fixedsys.
- **License**: Public Domain / Creative Commons Zero Dedication (CC0-1.0): *"The creator(s) of this content have released it to the public domain. For jurisdictions where this is not permitted, it is released under the terms of the Creative Commons Zero Dedication."*

#### 2. The Ultimate Oldschool PC Font Pack (`PxPlus_IBM_VGA8.ttf`, `PxPlus_IBM_MDA.ttf`)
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

#### 6. GohuFont 14 (`gohufont-14.ttf`)
- **Authors**: Hugo Chargois (https://font.gohu.org/, https://github.com/hchargois/gohufont); TrueType conversion by Guilherme Maeda (https://github.com/koemaeda/gohufont-ttf).
- **License**: WTFPL Version 2:

```text
            DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
                    Version 2, December 2004

 Copyright (C) 2004 Sam Hocevar
  14 rue de Plaisance, 75014 Paris, France
 Everyone is permitted to copy and distribute verbatim or modified
 copies of this license document, and changing it is allowed as long
 as the name is changed.

            DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
   TERMS AND CONDITIONS FOR COPYING, DISTRIBUTION AND MODIFICATION

  0. You just DO WHAT THE FUCK YOU WANT TO.
```

#### 7. SIL Open Font License 1.1 Fonts (`LiberationMono-Regular.ttf`, `CascadiaMono.ttf`, `TerminusTTF.ttf`)
- **Liberation Mono** (`LiberationMono-Regular.ttf`, v2.1.5):
  `Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine. Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.`
- **Cascadia Mono** (`CascadiaMono.ttf`, v2407.24):
  `Copyright (c) 2019 - Present, Microsoft Corporation, with Reserved Font Name Cascadia Code.`
- **Terminus (TTF)** (`TerminusTTF.ttf`, v4.49.3):
  `Copyright (c) 2010 Dimitar Toshkov Zhekov, with Reserved Font Name "Terminus Font". Copyright (c) 2011-2023 Tilman Blumenbach, with Reserved Font Name "Terminus (TTF)".`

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

#### 9. Ubuntu Mono (`UbuntuMono-R.ttf`, v0.83)
- **Author**: Canonical Ltd. (`Copyright 2010, 2011 Canonical Ltd.`), https://design.ubuntu.com/font.
- **License**: Ubuntu Font Licence Version 1.0 (https://launchpad.net/ubuntu-font-licence):

```text
-------------------------------
UBUNTU FONT LICENCE Version 1.0
-------------------------------

PREAMBLE
This licence allows the licensed fonts to be used, studied, modified and
redistributed freely. The fonts, including any derivative works, can be
bundled, embedded, and redistributed provided the terms of this licence
are met. The fonts and derivatives, however, cannot be released under
any other licence. The requirement for fonts to remain under this
licence does not require any document created using the fonts or their
derivatives to be published under this licence, as long as the primary
purpose of the document is not to be a vehicle for the distribution of
the fonts.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this licence and clearly marked as such. This may
include source files, build scripts and documentation.

"Original Version" refers to the collection of Font Software components
as received under this licence.

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to
a new environment.

"Copyright Holder(s)" refers to all individuals and companies who have a
copyright ownership of the Font Software.

"Substantially Changed" refers to Modified Versions which can be easily
identified as dissimilar to the Font Software by users of the Font
Software comparing the Original Version with the Modified Version.

To "Propagate" a work means to do anything with it that, without
permission, would make you directly or secondarily liable for
infringement under applicable copyright law, except executing it on a
computer or modifying a private copy. Propagation includes copying,
distribution (with or without modification and with or without charging
a redistribution fee), making available to the public, and in some
countries other activities as well.

PERMISSION & CONDITIONS
This licence does not grant any rights under trademark law and all such
rights are reserved.

Permission is hereby granted, free of charge, to any person obtaining a
copy of the Font Software, to propagate the Font Software, subject to
the below conditions:

1) Each copy of the Font Software must contain the above copyright
notice and this licence. These can be included either as stand-alone
text files, human-readable headers or in the appropriate machine-
readable metadata fields within text or binary files as long as those
fields can be easily viewed by the user.

2) The font name complies with the following:
(a) The Original Version must retain its name, unmodified.
(b) Modified Versions which are Substantially Changed must be renamed to
avoid use of the name of the Original Version or similar names entirely.
(c) Modified Versions which are not Substantially Changed must be
renamed to both (i) retain the name of the Original Version and (ii) add
additional naming elements to distinguish the Modified Version from the
Original Version. The name of such Modified Versions must be the name of
the Original Version, with "derivative X" where X represents the name of
the new work, appended to that name.

3) The name(s) of the Copyright Holder(s) and any contributor to the
Font Software shall not be used to promote, endorse or advertise any
Modified Version, except (i) as required by this licence, (ii) to
acknowledge the contribution(s) of the Copyright Holder(s) or (iii) with
their explicit written permission.

4) The Font Software, modified or unmodified, in part or in whole, must
be distributed entirely under this licence, and must not be distributed
under any other licence. The requirement for fonts to remain under this
licence does not affect any document created using the fonts or their
derivatives, except any version of the Font Software extracted from a document
created using the Font Software may only be distributed under this
licence.

TERMINATION
This licence becomes null and void if any of the above conditions are not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER
DEALINGS IN THE FONT SOFTWARE.
```
