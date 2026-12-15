// Authentic title-bar colors for the OS themes, one entry per theme: the active and the inactive bar, then the
// scheme chips the pane color popup offers. A chip is [key, label, from, to, text, inactiveFrom, inactiveTo, inactiveText];
// the fill runs from `from` (left) to `to` (right), flat when they match. A null inactive part is derived by header-colors.js.
// Inactive text of an authentic scheme is often low contrast on purpose; it is kept as the era had it.
// The note after each slug names the source; UNVERIFIED marks values that are approximate or from memory.
export const OS_CHIPS = {
  "windows-3-1": { // Windows 3.1/3.11 (1992-95), Windows Default scheme. Win 3.x WIN.INI [colors] defaults ActiveTitle 0 0 128, InactiveTitle 255 255 255 (from...
    active: ["#000080","#000080","#FFFFFF"], inactive: ["#FFFFFF","#FFFFFF","#000000"],
    chips: [
      ["win31-default","Windows Default","#000080","#000080","#FFFFFF","#FFFFFF","#FFFFFF","#000000"],
      ["win311-sky","Sky (3.11 screenshot)","#A4C8F0","#A4C8F0","#000000",null,null,null],
    ],
  },
  "windows-95": { // Windows 95/NT 4 (1995-98), Windows Standard, flat no gradient. Wine wine-0.9.47 dlls/user32/sysparams.c classic colors (primary, minus gradient)
    active: ["#000080","#000080","#FFFFFF"], inactive: ["#808080","#808080","#C0C0C0"],
    chips: [
      ["standard","Windows Standard","#000080","#000080","#FFFFFF","#808080","#808080","#C0C0C0"],
      ["rainy-day","Rainy Day","#4F657D","#4F657D","#FFFFFF","#808080","#808080","#C1CCD9"],
      ["spruce","Spruce","#599764","#599764","#000000","#808080","#808080","#D0E3D3"],
      ["rose","Rose","#9F6070","#9F6070","#FFFFFF","#A0A0A4","#A0A0A4","#7D7D7D"],
      ["plum","Plum","#484060","#484060","#FFFFFF","#786058","#786058","#A89890"],
      ["maple","Maple","#800000","#800000","#F2ECD7","#C6A646","#C6A646","#F2ECD7"],
    ],
  },
  "windows-98": { // Windows 98 (1998-2000), Windows Classic/Standard with gradient. Wine wine-0.9.47 sysparams.c default colors: 0 0 128 to 16 132 208 active, 128 128 128...
    active: ["#000080","#1084D0","#FFFFFF"], inactive: ["#808080","#C0C0C0","#C0C0C0"],
    chips: [
      ["standard","Windows Standard","#000080","#1084D0","#FFFFFF","#808080","#C0C0C0","#C0C0C0"],
      ["rainy-day","Rainy Day","#4F657D","#80B4D0","#FFFFFF","#808080","#B0BCD0","#C1CCD9"],
      ["eggplant","Eggplant","#588078","#834B83","#000000","#90B0A8","#CBBDD2","#588078"],
      ["spruce","Spruce","#599764","#98C8E8","#000000","#808080","#A8CCB0","#D0E3D3"],
      ["teal","Teal","#008080","#00CC98","#FFFBF0","#808080","#98C8B8","#FFFBF0"],
      ["maple","Maple","#800000","#C09C38","#F2ECD7","#C6A646","#E0C888","#F2ECD7"],
    ],
  },
  "windows-xp": { // Windows XP (2001-07), Luna Blue theme file registry values. zaxbux gist windows-colors.json (Luna/Silver/Olive/Royale), Wine current sysparams.c +...
    active: ["#0054E3","#3D95FF","#FFFFFF"], inactive: ["#7A96DF","#9DB9EB","#D8E4F8"],
    chips: [
      ["luna","Luna Blue","#0054E3","#3D95FF","#FFFFFF","#7A96DF","#9DB9EB","#D8E4F8"],
      ["silver","Luna Silver","#C0C0C0","#C8C8C8","#0E1010","#FFFFFF","#EEEFF7","#A2A1A1"],
      ["olive","Luna Olive Green","#8BA169","#C6D2A2","#000000","#D4D6BA","#D4D6BA","#FFFFFF"],
      ["royale","Royale","#335EA8","#70B1EB","#FFFFFF","#6FA1D9","#83B7E3",null],
      ["classic","Windows Classic","#0A246A","#A6CAF0","#FFFFFF","#808080","#C0C0C0","#D4D0C8"],
    ],
  },
  "windows-vista": { // Windows Vista (2007-09), Aero glass default colorization, alpha-composited over #8C8C8C. DWMBlurGlass community pack of Vista registry presets (AARRGGBB), composite is my appro... [UNVERIFIED]
    active: ["#7891AB","#7891AB","#000000"], inactive: ["#828E9B","#828E9B","#4C4C4C"],
    chips: [
      ["vista-default","Vista Default","#7791AB","#7791AB","#000000","#828E9B","#828E9B","#4C4C4C"],
      ["vista-graphite","Vista Graphite","#323232","#323232","#FFFFFF","#5F5F5F","#5F5F5F","#4C4C4C"],
      ["vista-blue","Vista Blue","#3060C2","#3060C2","#FFFFFF","#5E76A7","#5E76A7","#4C4C4C"],
      ["vista-teal","Vista Teal","#458C99","#458C99","#000000","#688C92","#688C92","#4C4C4C"],
      ["vista-red","Vista Red","#B43E40","#B43E40","#FFFFFF","#A06566","#A06566","#4C4C4C"],
      ["vista-orange","Vista Orange","#D77E31","#D77E31","#000000","#B1855E","#B1855E","#4C4C4C"],
    ],
  },
  "windows-7": { // Windows 7 (2009-12), Aero glass default Sky. Aero_Example screenshot pixel sample of the default glass, API fallback colors from zax...
    active: ["#A5C7EB","#8EAFD5","#000000"], inactive: ["#BFCDDB","#D7E4F2","#434E54"],
    chips: [
      ["aero-sky","Aero Sky","#A6CCF3","#90B1D3","#000000",null,null,null],
      ["aero-sea","Aero Sea","#85D6DC","#74BABF","#000000",null,null,null],
      ["aero-leaf","Aero Leaf","#76C375","#67AA66","#000000",null,null,null],
      ["aero-pumpkin","Aero Pumpkin","#ECBE75","#CDA566","#000000",null,null,null],
      ["aero-ruby","Aero Ruby","#D3787C","#B8686C","#000000",null,null,null],
      ["aero-violet","Aero Violet","#A38EC6","#8E7CAC","#000000",null,null,null],
    ],
  },
  "command-prompt": { // Windows 2000/XP console, Windows Classic title (era choice). Wine current sysparams.c, AnandTech registry dump, zaxbux gist
    active: ["#0A246A","#A6CAF0","#FFFFFF"], inactive: ["#808080","#C0C0C0","#D4D0C8"],
    chips: [
      ["win2000","Windows 2000/XP Classic","#0A246A","#A6CAF0","#FFFFFF","#808080","#C0C0C0","#D4D0C8"],
      ["nt4","NT 4 Standard","#000080","#000080","#FFFFFF","#808080","#808080","#C0C0C0"],
      ["rainy-day","Rainy Day","#4F657D","#80B4D0","#FFFFFF","#808080","#B0BCD0","#C1CCD9"],
      ["marine","Marine","#000080","#18B4C0","#FFFFFF","#489088","#78CCD8","#C0C0C0"],
      ["teal","Teal","#008080","#00CC98","#FFFBF0","#808080","#98C8B8","#FFFBF0"],
      ["maple","Maple","#800000","#C09C38","#F2ECD7","#C6A646","#E0C888","#F2ECD7"],
    ],
  },
  "powershell": { // Windows 10 conhost (2015-21), default white title, accent chips optional. Windows 10 accent palette from memory, unverified [UNVERIFIED]
    active: ["#FFFFFF","#FFFFFF","#000000"], inactive: ["#FFFFFF","#FFFFFF","#999999"],
    chips: [
      // Windows 10's default accent was #0078D7, but its white caption measures 4.499:1 there (just under AA), so this
      // uses the Fluent default accent #0078D4 (4.53:1), which keeps the white caption.
      ["win10-blue","Win10 Blue","#0078D4","#0078D4","#FFFFFF",null,null,null],
      ["win10-purple","Win10 Purple","#744DA9","#744DA9","#FFFFFF",null,null,null],
      ["win10-teal","Win10 Teal","#038387","#038387","#FFFFFF",null,null,null],
      ["win10-green","Win10 Green","#107C10","#107C10","#FFFFFF",null,null,null],
      ["win10-red","Win10 Red","#E81123","#E81123","#FFFFFF",null,null,null],
      ["win10-slate","Win10 Slate","#515C6B","#515C6B","#FFFFFF",null,null,null],
    ],
  },
  "campbell": { // Windows 11 dark / Windows Terminal (2021+), Mica; chips after Mica dark are the Windows 10/11 Personalization accent colors (#0078D4 is the Fluent default SystemAccentColor; the other accent hexes and names from the Windows 10 accent grid, from memory) [UNVERIFIED accents]. microsoft-ui-xaml Common_themeresources_any.xaml (SolidBackgroundFillColorBase/BaseAlt/...
    active: ["#202020","#202020","#FFFFFF"], inactive: ["#202020","#202020","#969696"],
    chips: [
      ["mica","Mica dark","#202020","#202020","#FFFFFF",null,null,null],
      ["win11-blue","Windows 11 blue","#0078D4","#0078D4","#FFFFFF",null,null,null],
      ["navy","Navy blue","#0063B1","#0063B1","#FFFFFF",null,null,null],
      ["seafoam-teal","Seafoam teal","#038387","#038387","#FFFFFF",null,null,null],
      ["iris","Iris spring","#744DA9","#744DA9","#FFFFFF",null,null,null],
      ["brick","Brick red","#D13438","#D13438","#FFFFFF",null,null,null],
    ],
  },
  "command-silver": { // Windows 9x/NT 4 console (1995-2001), flat Windows Standard. Wine sysparams.c, zaxbux gist
    active: ["#000080","#000080","#FFFFFF"], inactive: ["#808080","#808080","#C0C0C0"],
    chips: [
      ["standard","Windows Standard","#000080","#000080","#FFFFFF","#808080","#808080","#C0C0C0"],
      ["rainy-day","Rainy Day","#4F657D","#4F657D","#FFFFFF","#808080","#808080","#C1CCD9"],
      ["slate","Slate","#558097","#558097","#000000","#808080","#808080","#C0C0C0"],
      ["storm","Storm","#800080","#800080","#FFFFFF","#808080","#808080","#C0C0C0"],
      ["spruce","Spruce","#599764","#599764","#000000","#808080","#808080","#D0E3D3"],
      ["teal","Teal","#008080","#008080","#FFFBF0","#808080","#808080","#FFFBF0"],
    ],
  },
  "ms-dos": { // MS-DOS 5/6 text mode, reverse video (no real title bar). CGA/VGA 16-color palette (ShareX Palettes.cs, verified) [UNVERIFIED]
    active: ["#AAAAAA","#AAAAAA","#000000"], inactive: ["#414141","#414141","#FFFFFF"],
    chips: [
      ["gray","Gray reverse","#AAAAAA","#AAAAAA","#000000","#555555","#555555","#AAAAAA"],
      ["blue","CGA blue","#0000AA","#0000AA","#FFFFFF","#555555","#555555","#AAAAAA"],
      ["cyan","CGA cyan","#00AAAA","#00AAAA","#000000","#555555","#555555","#AAAAAA"],
      ["green","CGA green","#00AA00","#00AA00","#000000","#555555","#555555","#AAAAAA"],
      ["magenta","CGA magenta","#AA00AA","#AA00AA","#FFFFFF","#555555","#555555","#AAAAAA"],
      ["red","CGA red","#AA0000","#AA0000","#FFFFFF","#555555","#555555","#AAAAAA"],
    ],
  },
  "qbasic": { // QBasic/EDIT IDE (1991-95), text mode. CGA/VGA 16-color palette (verified) [UNVERIFIED]
    active: ["#AAAAAA","#AAAAAA","#000000"], inactive: ["#0000AA","#0000AA","#AAAAAA"],
    chips: [
      ["gray","Gray bar","#AAAAAA","#AAAAAA","#000000","#0000AA","#0000AA","#AAAAAA"],
      ["cyan","Status cyan","#00AAAA","#00AAAA","#000000","#0000AA","#0000AA","#AAAAAA"],
      ["white","High white","#FFFFFF","#FFFFFF","#0000AA","#0000AA","#0000AA","#FFFFFF"],
      ["red","CGA red","#AA0000","#AA0000","#FFFFFF","#0000AA","#0000AA","#AAAAAA"],
      ["green","CGA green","#00AA00","#00AA00","#000000","#0000AA","#0000AA","#AAAAAA"],
      ["magenta","CGA magenta","#AA00AA","#AA00AA","#FFFFFF","#0000AA","#0000AA","#AAAAAA"],
    ],
  },
  "linux-tty": { // Linux virtual console. Linux kernel drivers/tty/vt/vt.c default palette (verified)
    active: ["#AAAAAA","#AAAAAA","#000000"], inactive: ["#414141","#414141","#FFFFFF"],
    chips: [
      ["gray","Gray reverse","#AAAAAA","#AAAAAA","#000000","#555555","#555555","#AAAAAA"],
      ["red","VT red","#AA0000","#AA0000","#FFFFFF","#555555","#555555","#AAAAAA"],
      ["green","VT green","#00AA00","#00AA00","#000000","#555555","#555555","#AAAAAA"],
      ["brown","VT brown","#AA5500","#AA5500","#FFFFFF","#555555","#555555","#AAAAAA"],
      ["blue","VT blue","#0000AA","#0000AA","#FFFFFF","#555555","#555555","#AAAAAA"],
      ["cyan","VT cyan","#00AAAA","#00AAAA","#000000","#555555","#555555","#AAAAAA"],
    ],
  },
  "phosphor-amber": { // P3 amber monochrome CRT. catalog palette, P3 amber from memory [UNVERIFIED]
    active: ["#FFB000","#FFB000","#000000"], inactive: ["#614300","#614300","#FFB000"],
    chips: [
      ["amber","P3 amber","#FFB000","#FFB000","#000000","#805800","#805800","#FFB000"],
      ["dark-amber","Dim amber","#CC8800","#CC8800","#000000","#664400","#664400","#FFB000"],
      ["gold","Pale amber","#FFD166","#FFD166","#000000","#806833","#806833","#FFD166"],
    ],
  },
  "phosphor-green": { // P1/P39 green monochrome CRT. catalog palette, P1 #33FF33 from memory [UNVERIFIED]
    active: ["#00FF7C","#00FF7C","#001806"], inactive: ["#007033","#007033","#00FF7C"],
    chips: [
      ["green","Theme green","#00FF7C","#00FF7C","#001806","#007F3E","#007F3E","#00FF7C"],
      ["p1","P1 green","#33FF33","#33FF33","#001806","#1A801A","#1A801A","#33FF33"],
      ["dim","Dim green","#00CB61","#00CB61","#001806","#006630","#006630","#00FF7C"],
    ],
  },
  "apple-ii": { // Apple II green monitor (1977-85). catalog palette [UNVERIFIED]
    active: ["#38FF6E","#38FF6E","#051208"], inactive: ["#186C2F","#186C2F","#38FF6E"],
    chips: [
      ["green","Monitor green","#38FF6E","#38FF6E","#051208","#1C7F37","#1C7F37","#38FF6E"],
      ["lgreen","Lo-res light green","#14F53C","#14F53C","#000000","#0A7A1E","#0A7A1E","#14F53C"],
      ["white","Lo-res white","#FFFFFF","#FFFFFF","#000000","#808080","#808080","#FFFFFF"],
      ["aqua","Lo-res aqua","#72FFD0","#72FFD0","#000000","#39806A","#39806A","#72FFD0"],
      ["orange","Lo-res orange","#FF6A3C","#FF6A3C","#000000","#7F351E","#7F351E","#FF6A3C"],
      ["mblue","Lo-res medium blue","#14CFFD","#14CFFD","#000000","#0A677E","#0A677E","#14CFFD"],
    ],
  },
  "ibm-3270": { // IBM 3270 terminal. 3270 color attribute set from memory, saturated primaries assumed [UNVERIFIED]
    active: ["#00FF00","#00FF00","#000000"], inactive: ["#006100","#006100","#00FF00"],
    chips: [
      ["green","Green","#00FF00","#00FF00","#000000","#008000","#008000","#00FF00"],
      ["turquoise","Turquoise","#00FFFF","#00FFFF","#000000","#008080","#008080","#00FFFF"],
      ["white","White","#FFFFFF","#FFFFFF","#000000","#808080","#808080","#FFFFFF"],
      ["yellow","Yellow","#FFFF00","#FFFF00","#000000","#808000","#808000","#FFFF00"],
      ["pink","Pink","#FF00FF","#FF00FF","#000000","#800080","#800080","#FF00FF"],
      ["blue","Blue","#0000FF","#0000FF","#FFFFFF","#00007F","#00007F","#FFFFFF"],
    ],
  },
  "dec-vt220": { // DEC VT220 (1983), P4 white default. catalog palette, phosphor variants from memory [UNVERIFIED]
    active: ["#D6DCE4","#D6DCE4","#050607"], inactive: ["#54575B","#54575B","#D6DCE4"],
    chips: [
      ["white","P4 white","#D6DCE4","#D6DCE4","#050607","#6B6E72","#6B6E72","#D6DCE4"],
      ["green","Green phosphor","#33FF33","#33FF33","#001806","#1A801A","#1A801A","#33FF33"],
      ["amber","Amber phosphor","#FFB000","#FFB000","#000000","#805800","#805800","#FFB000"],
    ],
  },
  "bbc-micro": { // BBC Micro Mode 7 teletext (1981). teletext 7-color set from memory, unverified [UNVERIFIED]
    active: ["#FFFFFF","#FFFFFF","#000000"], inactive: ["#616161","#616161","#FFFFFF"],
    chips: [
      ["red","Teletext red","#FF0000","#FF0000","#000000","#7F0000","#7F0000","#FFFFFF"],
      ["green","Teletext green","#00FF00","#00FF00","#000000","#007F00","#007F00","#FFFFFF"],
      ["yellow","Teletext yellow","#FFFF00","#FFFF00","#000000","#7F7F00","#7F7F00","#FFFFFF"],
      ["blue","Teletext blue","#0000FF","#0000FF","#FFFFFF","#00007F","#00007F","#FFFFFF"],
      ["magenta","Teletext magenta","#FF00FF","#FF00FF","#000000","#7F007F","#7F007F","#FFFFFF"],
      ["cyan","Teletext cyan","#00FFFF","#00FFFF","#000000","#007F7F","#007F7F","#FFFFFF"],
    ],
  },
  "commodore-64": { // Commodore 64 power-on screen (1982), Pepto palette. Pepto C64 palette (ShareX Palettes.cs, verified)
    active: ["#6C5EB5","#6C5EB5","#FFFFFF"], inactive: ["#352879","#352879","#959595"],
    chips: [
      ["lblue","Light blue","#6C5EB5","#6C5EB5","#FFFFFF","#352879","#352879","#959595"],
      ["lred","Light red","#9A6759","#9A6759","#FFFFFF","#352879","#352879","#959595"],
      ["cyan","Cyan","#70A4B2","#70A4B2","#000000","#352879","#352879","#959595"],
      ["lgreen","Light green","#9AD284","#9AD284","#000000","#352879","#352879","#959595"],
      ["yellow","Yellow","#B8C76F","#B8C76F","#000000","#352879","#352879","#959595"],
      ["purple","Purple","#6F3D86","#6F3D86","#FFFFFF","#352879","#352879","#6C5EB5"],
    ],
  },
  "amiga-workbench": { // Amiga Workbench 1.x (1985-90). WB1.0 screenshot histogram: #0055AA #FFFFFF #000022 #FF8800 (sampled) [UNVERIFIED]
    active: ["#FFFFFF","#FFFFFF","#0055AA"], inactive: ["#0055AA","#0055AA","#FFFFFF"],
    chips: [
      ["wb1","Workbench 1.x white","#FFFFFF","#FFFFFF","#0055AA","#0055AA","#0055AA","#FFFFFF"],
      ["wb1-orange","WB 1.x orange","#FF8800","#FF8800","#000022","#0055AA","#0055AA","#FF8800"],
      ["wb3-blue","Workbench 2/3 blue","#6688BB","#6688BB","#000000","#AAAAAA","#AAAAAA","#000000"],
      ["wb3-grey","Workbench 2/3 grey","#AAAAAA","#AAAAAA","#000000","#6688BB","#6688BB","#FFFFFF"],
      ["wb1-navy","WB 1.x dark","#000022","#000022","#FFFFFF","#0055AA","#0055AA","#FFFFFF"],
    ],
  },
  "atari-st": { // Atari ST GEM/TOS 1.04 (1985-89). TOS 1.04 colour screenshot pixel sample: desktop #03EE4B, window #EEEEEE, black #030303... [UNVERIFIED]
    active: ["#030303","#030303","#EEEEEE"], inactive: ["#EEEEEE","#EEEEEE","#030303"],
    chips: [
      ["inverse","GEM inverse","#030303","#030303","#EEEEEE","#EEEEEE","#EEEEEE","#030303"],
      ["green","TOS desktop green","#03EE4B","#03EE4B","#030303","#EEEEEE","#EEEEEE","#030303"],
      ["white","ST white","#EEEEEE","#EEEEEE","#030303","#030303","#030303","#EEEEEE"],
    ],
  },
  "classic-mac-os": { // Mac OS 8/9 Platinum (1997-2001). Mac OS 9.2 screenshot pixel sample: stripes #FFFFFF/#777777 over #CCCCCC (flat average...
    active: ["#BBBBBB","#BBBBBB","#000000"], inactive: ["#DDDDDD","#DDDDDD","#777777"],
    chips: [
      ["platinum","Platinum active","#BBBBBB","#BBBBBB","#000000","#DDDDDD","#DDDDDD","#777777"],
      ["platinum-light","Platinum light","#DDDDDD","#DDDDDD","#000000","#EEEEEE","#EEEEEE","#777777"],
      ["blue-3","Appearance blue 3","#333399","#333399","#FFFFFF",null,null,null],
      ["blue-2","Appearance blue 2","#6666CC","#6666CC","#FFFFFF",null,null,null],
      ["blue-1","Appearance blue 1","#9999FF","#9999FF","#000000",null,null,null],
      ["blue-0","Appearance blue 0","#CCCCFF","#CCCCFF","#000000",null,null,null],
    ],
  },
  "system-7": { // Mac System 7.5/7.6 (1991-97), pinstripe title. Mac 16-color system palette (Wikipedia List of software palettes, verified) [UNVERIFIED]
    active: ["#808080","#808080","#000000"], inactive: ["#FFFFFF","#FFFFFF","#808080"],
    chips: [
      ["stripe","Pinstripe avg","#808080","#808080","#000000","#FFFFFF","#FFFFFF","#808080"],
      ["blue","Mac blue","#0000D4","#0000D4","#FFFFFF","#FFFFFF","#FFFFFF","#808080"],
      ["green","Mac green","#006412","#006412","#FFFFFF","#FFFFFF","#FFFFFF","#808080"],
      ["purple","Mac purple","#4600A5","#4600A5","#FFFFFF","#FFFFFF","#FFFFFF","#808080"],
      ["brown","Mac brown","#562C05","#562C05","#FFFFFF","#FFFFFF","#FFFFFF","#808080"],
      ["red","Mac red","#DD0806","#DD0806","#FFFFFF","#FFFFFF","#FFFFFF","#808080"],
    ],
  },
  "mac-os-x-aqua": { // Mac OS X 10.0-10.4 Aqua (2000-2005). Public Beta and Panther screenshots pixel sampled (fair use, analysis only): title colu...
    active: ["#F1F1F1","#EAEAEA","#000000"], inactive: ["#F6F6F6","#F3F3F3","#808080"],
    chips: [
      ["aqua","Aqua pinstripe","#F1F1F1","#EAEAEA","#000000","#F6F6F6","#F3F3F3","#808080"],
      ["leopard","Leopard unified","#DADBDA","#C7C7C7","#000000","#ECECEC","#DADADA","#808080"],
      ["metal","Brushed metal","#B0B1B1","#B9B9B9","#000000",null,null,null],
      ["selection","Panther selection","#0A80DA","#005ACA","#000000",null,null,null],
      ["desktop","Panther desktop","#2B73B1","#082358","#FFFFFF",null,null,null],
    ],
  },
  "mac-os-x-homebrew": { // Mac OS X 10.5-10.9 Terminal.app (Homebrew profile). Leopard Desktop screenshot pixel sample: unified title #DADBDA to #C7C7C7
    active: ["#DADBDA","#C7C7C7","#000000"], inactive: ["#ECECEC","#DADADA","#808080"],
    chips: [
      ["leopard","Leopard unified","#DADBDA","#C7C7C7","#000000","#ECECEC","#DADADA","#808080"],
      ["aqua","Aqua pinstripe","#F1F1F1","#EAEAEA","#000000","#F6F6F6","#F3F3F3","#808080"],
      ["metal","Brushed metal","#B0B1B1","#B9B9B9","#000000",null,null,null],
      ["graphite","Graphite title","#9A9DA1","#7D8084","#000000",null,null,null],
      ["selection","Panther selection","#0A80DA","#005ACA","#000000",null,null,null],
    ],
  },
  "mac-os-x-pro": { // Mac OS X 10.5-10.9 Terminal.app (Pro profile). Leopard Desktop screenshot pixel sample: unified title #DADBDA to #C7C7C7
    active: ["#DADBDA","#C7C7C7","#000000"], inactive: ["#ECECEC","#DADADA","#808080"],
    chips: [
      ["leopard","Leopard unified","#DADBDA","#C7C7C7","#000000","#ECECEC","#DADADA","#808080"],
      ["aqua","Aqua pinstripe","#F1F1F1","#EAEAEA","#000000","#F6F6F6","#F3F3F3","#808080"],
      ["metal","Brushed metal","#B0B1B1","#B9B9B9","#000000",null,null,null],
      ["graphite","Graphite title","#9A9DA1","#7D8084","#000000",null,null,null],
      ["selection","Panther selection","#0A80DA","#005ACA","#000000",null,null,null],
    ],
  },
  "kde-breeze": { // KDE Plasma 5/6 Breeze Dark (2015+). KDE/breeze colors/BreezeDark.colors and BreezeLight.colors [WM] section (verified)
    active: ["#272C31","#272C31","#FCFCFC"], inactive: ["#202428","#202428","#A1A9B1"],
    chips: [
      ["dark","Breeze Dark","#272C31","#272C31","#FCFCFC","#202428","#202428","#A1A9B1"],
      ["light","Breeze Light","#E3E5E7","#E3E5E7","#232629","#EFF0F1","#EFF0F1","#707D8A"],
      ["old-dark","Breeze 5.4-5.20 dark","#31363B","#31363B","#EFF0F1","#31363B","#31363B","#7F8C8D"],
      ["old-light","Breeze 5.4-5.20 light","#475057","#475057","#EFF0F1","#EFF0F1","#EFF0F1","#BDC3C7"],
      ["selection","Breeze selection","#3DAEE9","#3DAEE9","#232629",null,null,null],
      ["positive","Breeze positive","#27AE60","#27AE60","#232629",null,null,null],
    ],
  },
  "gnome-tango": { // GNOME 2.x Clearlooks with Tango palette (2004-2010). Tango terminal palette confirmed via code search (2E3436 CC0000 4E9A06 C4A000 3465A4 75... [UNVERIFIED]
    active: ["#D3D7CF","#BABDB6","#2E3436"], inactive: ["#EEEEEE","#D3D7CF","#888A85"],
    chips: [
      ["skyblue","Sky Blue","#3465A4","#3465A4","#FFFFFF","#D3D7CF","#D3D7CF","#555753"],
      ["chameleon","Chameleon","#4E9A06","#4E9A06","#000000","#D3D7CF","#D3D7CF","#555753"],
      ["orange","Orange","#CE5C00","#CE5C00","#000000","#D3D7CF","#D3D7CF","#555753"],
      ["plum","Plum","#75507B","#75507B","#FFFFFF","#D3D7CF","#D3D7CF","#555753"],
      ["scarlet","Scarlet Red","#A40000","#A40000","#FFFFFF","#D3D7CF","#D3D7CF","#555753"],
      ["aluminium","Aluminium","#555753","#555753","#FFFFFF","#D3D7CF","#D3D7CF","#555753"],
    ],
  },
  "ubuntu-human": { // Ubuntu Ambiance (10.04-11.10 era) dark title. Flattiance gtk-main.css (an Ambiance fork): dark_bg #3C3B37 dark_fg #DFDBD2 unity_bg #3... [UNVERIFIED]
    active: ["#3C3B37","#3C3B37","#DFDBD2"], inactive: ["#3F3E3A","#3F3E3A","#B6B3AB"],
    chips: [
      ["ambiance","Ambiance dark","#3C3B37","#3C3B37","#DFDBD2","#3F3E3A","#3F3E3A","#B6B3AB"],
      ["aubergine","Aubergine","#77216F","#77216F","#FFFFFF",null,null,null],
      ["aubergine-mid","Aubergine mid","#5E2750","#5E2750","#FFFFFF",null,null,null],
      ["aubergine-dark","Aubergine dark","#2C001E","#2C001E","#FFFFFF",null,null,null],
      ["orange","Ubuntu orange","#E95420","#E95420","#000000",null,null,null],
      ["warm-grey","Warm grey","#AEA79F","#AEA79F","#000000",null,null,null],
    ],
  },
  "haiku": { // Haiku/BeOS R5 (BeOS 1996, Haiku R1 2012+). Haiku InterfaceDefs.cpp _kDefaultColors (verified)
    active: ["#FFCB00","#FFCB00","#000000"], inactive: ["#E8E8E8","#E8E8E8","#505050"],
    chips: [
      ["tab","Yellow tab","#FFCB00","#FFCB00","#000000","#E8E8E8","#E8E8E8","#505050"],
      ["dark-tab","Dark variant tab","#E34911","#E34911","#000000","#CB2009","#CB2009","#FFFFFF"],
      ["highlight","Control highlight","#6698CB","#6698CB","#000000",null,null,null],
      ["desktop","Desktop blue","#336698","#336698","#FFFFFF",null,null,null],
      ["status","Status bar","#3296FF","#3296FF","#000000",null,null,null],
      ["panel","Panel grey","#D8D8D8","#D8D8D8","#000000",null,null,null],
    ],
  },
  "cde": { // CDE 1.x (1995-), Default/Broica palette. cdesktopenv cde/programs/palettes/*.dp (first line active frame, second inactive, per d...
    active: ["#EDA870","#EDA870","#000000"], inactive: ["#999999","#999999","#000000"],
    chips: [
      ["broica","Broica/Default","#EDA870","#EDA870","#000000","#999999","#999999","#000000"],
      ["delphinium","Delphinium","#85C4ED","#85C4ED","#000000","#C8C8C8","#C8C8C8","#000000"],
      ["nutmeg","Nutmeg","#CEC2BB","#CEC2BB","#000000","#256593","#256593","#FFFFFF"],
      ["neptune","Neptune","#A2E5C6","#A2E5C6","#000000","#3F938D","#3F938D","#000000"],
      ["golden","Golden","#FAAD49","#FAAD49","#000000","#4D648D","#4D648D","#FFFFFF"],
      ["northernsky","NorthernSky","#A47591","#A47591","#000000","#1B5D6C","#1B5D6C","#FFFFFF"],
    ],
  },
  "xterm": { // X11R6 twm (1990s), default color scheme. xorg/app/twm src/system.twmrc: TitleBackground rgb:2/a/9, TitleForeground gray85, Borde...
    active: ["#22AA99","#22AA99","#000000"], inactive: ["#708090","#708090","#000000"],
    chips: [
      ["twm","twm title","#22AA99","#22AA99","#000000","#708090","#708090","#000000"],
      ["slate","twm BorderColor","#708090","#708090","#000000",null,null,null],
      ["menu-title","twm menu title","#B3B3B3","#B3B3B3","#000000",null,null,null],
      ["gray85","gray85","#D9D9D9","#D9D9D9","#000000",null,null,null],
    ],
  },
};
