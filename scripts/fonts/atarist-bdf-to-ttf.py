"""Build docs/fonts/AtariST8x16.ttf from ntwk's atarist-normal.bdf (BSD-3-Clause).

Usage: python -I scripts/fonts/atarist-bdf-to-ttf.py <atarist-normal.bdf> <out.ttf>
Each bitmap pixel becomes a 100-unit square on a 1600-unit em, so the font draws its native
8x16 cell at 16 px (and exact multiples). Output is deterministic: fixed timestamps, sorted glyphs.
"""
import sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

PX = 100
EM = 1600
EPOCH = 3600 * 24 * (365 * 66 + 17)  # 2015-01-01 in seconds since 1904-01-01, matching the BDF's 2015 copyright

LICENSE = (
    'Copyright 2015 ntwk. Redistribution and use in source and binary forms, with or without modification, '
    'are permitted provided that the conditions of the BSD 3-Clause License are met; see AtariST8x16.LICENSE.txt.'
)


def read_bdf(path):
    glyphs, cur, bitmap = {}, None, None
    ascent = descent = None
    for raw in open(path, encoding='latin-1'):
        line = raw.strip()
        key, _, rest = line.partition(' ')
        if key == 'FONT_ASCENT':
            ascent = int(rest)
        elif key == 'FONT_DESCENT':
            descent = int(rest)
        elif key == 'STARTCHAR':
            cur = {'name': rest}
        elif key == 'ENCODING':
            cur['code'] = int(rest.split()[0])
        elif key == 'DWIDTH':
            cur['dwidth'] = int(rest.split()[0])
        elif key == 'BBX':
            w, h, x, y = map(int, rest.split())
            cur['bbx'] = (w, h, x, y)
        elif key == 'BITMAP':
            bitmap = []
        elif key == 'ENDCHAR':
            cur['rows'] = bitmap
            if cur.get('code', -1) >= 0:
                glyphs[cur['code']] = cur
            cur, bitmap = None, None
        elif bitmap is not None:
            bitmap.append(int(line, 16))
    return glyphs, ascent, descent


def rects(g):
    """Merge each row's pixel runs, then stack identical runs from adjacent rows into one rectangle."""
    w, h, x0, y0 = g['bbx']
    nbits = ((w + 7) // 8) * 8
    open_runs, out = {}, []
    for r, bits in enumerate(g['rows']):
        y = y0 + h - 1 - r  # pixel row's bottom edge, in pixels from the baseline
        runs, c = [], 0
        while c < w:
            if bits >> (nbits - 1 - c) & 1:
                s = c
                while c < w and bits >> (nbits - 1 - c) & 1:
                    c += 1
                runs.append((s, c))
            else:
                c += 1
        nxt = {}
        for run in runs:
            top = open_runs.pop(run, y + 1)
            nxt[run] = top
        for (s, e), top in open_runs.items():
            out.append((x0 + s, y + 1, x0 + e, top))
        open_runs = nxt
    bottom = y0
    for (s, e), top in open_runs.items():
        out.append((x0 + s, bottom, x0 + e, top))
    return out


def main(src, dst):
    glyphs, ascent, descent = read_bdf(src)
    order = ['.notdef'] + [f'uni{c:04X}' for c in sorted(glyphs)]
    fb = FontBuilder(EM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({c: f'uni{c:04X}' for c in glyphs})
    outlines, metrics = {}, {}
    pen = TTGlyphPen(None)
    outlines['.notdef'] = pen.glyph()
    metrics['.notdef'] = (8 * PX, 0)
    for c, g in sorted(glyphs.items()):
        pen = TTGlyphPen(None)
        for x1, y1, x2, y2 in rects(g):
            pen.moveTo((x1 * PX, y1 * PX))
            pen.lineTo((x1 * PX, y2 * PX))
            pen.lineTo((x2 * PX, y2 * PX))
            pen.lineTo((x2 * PX, y1 * PX))
            pen.closePath()
        name = f'uni{c:04X}'
        outlines[name] = pen.glyph()
        metrics[name] = (g['dwidth'] * PX, 0)
    fb.setupGlyf(outlines)
    for name, glyph in outlines.items():
        glyph.recalcBounds(fb.font['glyf'])
        metrics[name] = (metrics[name][0], getattr(glyph, 'xMin', 0))
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ascent * PX, descent=-descent * PX)
    fb.setupNameTable({
        'copyright': 'Copyright 2015 ntwk',
        'familyName': 'Atari ST 8x16',
        'styleName': 'Regular',
        'uniqueFontIdentifier': 'Themmey: Atari ST 8x16 from ntwk atarist-font',
        'fullName': 'Atari ST 8x16',
        'psName': 'AtariST8x16',
        'version': 'Version 1.000',
        'licenseDescription': LICENSE,
        'licenseInfoURL': 'https://github.com/ntwk/atarist-font/blob/master/LICENSE',
    })
    fb.setupOS2(
        sTypoAscender=ascent * PX, sTypoDescender=-descent * PX, sTypoLineGap=0,
        usWinAscent=ascent * PX, usWinDescent=descent * PX, xAvgCharWidth=8 * PX,
        achVendID='NONE', fsType=0,
    )
    panose = fb.font['OS/2'].panose
    panose.bFamilyType, panose.bWeight, panose.bProportion = 2, 5, 9
    fb.setupPost(isFixedPitch=1, underlinePosition=-PX, underlineThickness=PX)
    head = fb.font['head']
    head.created = head.modified = EPOCH
    fb.font.recalcTimestamp = False
    fb.save(dst)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
