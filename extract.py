"""Extract the Torn Racing A-Class Upgrade Guide spreadsheet into data.js.

Standard library only. Usage:  python extract.py ["path/to/guide.xlsx"]
"""
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
REL_NS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
SRC = sys.argv[1] if len(sys.argv) > 1 else 'Torn Racing - A Class Upgrade Guide.xlsx'

# Spreadsheet car names that differ from Torn's in-game names (car_item_name).
CAR_FIXES = {'Volt GT40': 'Volt GT'}
fix_car = lambda name: CAR_FIXES.get(name.strip(), name.strip())


def load_sheets(path):
    z = zipfile.ZipFile(path)
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS):
            shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rmap = {r.get('Id'): r.get('Target') for r in rels}
    sheets = {}
    for s in wb.find('m:sheets', NS):
        target = rmap[s.get(REL_NS)].lstrip('/')
        path_in_zip = target if target.startswith('xl/') else 'xl/' + target
        cells = {}
        for c in ET.fromstring(z.read(path_in_zip)).iter('{%s}c' % NS['m']):
            v = c.find('m:v', NS)
            t = c.get('t')
            if t == 'inlineStr':
                val = ''.join(x.text or '' for x in c.iter('{%s}t' % NS['m']))
            elif v is None:
                continue
            else:
                val = shared[int(v.text)] if t == 's' else v.text
            val = (val or '').strip()
            if val:
                cells[c.get('r')] = val
        sheets[s.get('name')] = cells
    return sheets


def num(v):
    try:
        f = float(v)
        return int(f) if f.is_integer() else f
    except (TypeError, ValueError):
        return None


def setup_to_code(setup):
    """'Track, SR, T3' -> 'TS3'"""
    parts = [p.strip() for p in setup.split(',')]
    surface = 'T' if parts[0].lower().startswith('track') else 'D'
    return surface + parts[1][0] + parts[2][-1]


def parse_ref(text):
    """'Edomondo NSX - TS2' -> {'car':..., 'code':...}"""
    m = re.match(r'(.+?)\s*-\s*([TDR][LS][23])$', text.strip())
    return {'car': fix_car(m.group(1)), 'code': m.group(2)} if m else {'car': fix_car(text), 'code': None}


def parse_alt(text):
    """'(T) Mercia SLR (LR) (T3)' -> ref dict"""
    m = re.match(r'\((\w)\)\s*(.+?)\s*\((\w)R\)\s*\(T(\d)\)', text.strip())
    if not m:
        return {'car': fix_car(text), 'code': None}
    return {'car': fix_car(m.group(2)), 'code': m.group(1) + m.group(3) + m.group(4)}


def rows(cells, col, start=1, end=200):
    return [(r, cells.get(f'{col}{r}')) for r in range(start, end)]


def main():
    sheets = load_sheets(SRC)
    names = list(sheets)
    overview = sheets[names[0]]
    master = sheets['Master Upgrade List']

    upgrades = []
    for r in range(3, 200):
        name = master.get(f'B{r}')
        if not name:
            continue
        upgrades.append({'category': master.get(f'A{r}'), 'name': name, 'points': num(master.get(f'C{r}'))})

    tracks = []
    for r in range(2, 19):
        name = overview.get(f'B{r}')
        if not name:
            continue
        best = overview.get(f'C{r}')
        overall = overview.get(f'D{r}')
        tracks.append({
            'name': name,
            'marker': overview.get(f'A{r}', ''),
            'best': parse_ref(best) if best else None,
            'overall': parse_ref(overall) if overall else None,
        })

    notes = {}
    for r in range(30, 60):
        if overview.get(f'A{r}', '').startswith('*') and overview.get(f'C{r}'):
            notes[overview[f'A{r}']] = {'subject': overview.get(f'B{r}'), 'text': overview[f'C{r}']}

    legend = []
    for r in range(20, 24):
        if overview.get(f'B{r}'):
            legend.append({'label': overview[f'B{r}'], 'text': overview.get(f'C{r}', '')})

    flexible, single = [], []
    bucket = None
    for r in range(2, 30):
        f = overview.get(f'F{r}', '')
        if 'Most Flexible' in f:
            bucket = flexible
            continue
        if 'Single Track' in f:
            bucket = single
            continue
        g = overview.get(f'G{r}')
        if bucket is not None and g:
            ref = parse_ref(g)
            ref['marker'] = overview.get(f'H{r}', '')
            bucket.append(ref)

    def upgrades_for_code(code):
        surf = 'Track' if code[0] == 'T' else 'Rally'
        ratio = 'LR' if code[1] == 'L' else 'SR'
        turbo = f'T{code[2]}'
        allowed = {f'({turbo})', f'({surf})', f'({surf}, {ratio})'}
        return [u['name'] for u in upgrades if not u['name'].startswith('(') or u['name'].split(' - ')[0] in allowed]

    builds = []
    for name in names[2:]:
        cells = sheets[name]
        setup = cells.get('F2', '')
        b = {
            'id': re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-'),
            'group': 'five',
            'car': fix_car(cells.get('E2', '')),
            'setup': setup,
            'code': setup_to_code(setup),
            'points': num(cells.get('G2')),
            'upgrades': [],
            'tracks': [],
            'alternatives': [],
        }
        for r in range(3, 200):
            if cells.get(f'B{r}'):
                b['upgrades'].append(cells[f'B{r}'])
        for r in range(6, 40):
            t = cells.get(f'E{r}')
            if not t:
                continue
            b['tracks'].append(t)
            alt = cells.get(f'G{r}') or cells.get(f'J{r}')
            if alt:
                marker = cells.get(f'F{r}', '')
                if alt.startswith('*'):
                    marker, alt = re.match(r'(\**)\s*(.*)', alt).groups()
                a = parse_alt(alt)
                a.update(track=t, marker=marker)
                b['alternatives'].append(a)
        builds.append(b)

    # Generate full builds for Single-Track Cars using the same A-Class upgrade template.
    for ref in single:
        code = ref['code']
        if not code or any(b['car'] == ref['car'] and b['code'] == code for b in builds):
            continue
        setup = f"{'Track' if code[0] == 'T' else 'Dirt'}, {'LR' if code[1] == 'L' else 'SR'}, T{code[2]}"
        upgs = upgrades_for_code(code)
        pts = sum(next((u['points'] for u in upgrades if u['name'] == n), 0) for n in upgs)
        tr = [t['name'] for t in tracks if t['overall'] and t['overall']['car'] == ref['car'] and t['overall']['code'] == code]
        for b5 in builds:
            for a in b5['alternatives']:
                if a['car'] == ref['car'] and a['code'] == code and a['track'] not in tr:
                    tr.append(a['track'])
        builds.append({
            'id': re.sub(r'[^a-z0-9]+', '-', f"{ref['car']} {setup}".lower()).strip('-'),
            'group': 'single',
            'car': ref['car'],
            'setup': setup,
            'code': code,
            'marker': ref.get('marker', ''),
            'points': pts,
            'upgrades': upgs,
            'tracks': tr,
            'alternatives': [],
        })

    data = {
        'source': SRC,
        'tracks': tracks,
        'upgrades': upgrades,
        'builds': builds,
        'legend': legend,
        'notes': notes,
        'flexible': flexible,
        'single': single,
    }
    with open('data.js', 'w', encoding='utf-8') as fh:
        fh.write('// Generated by extract.py - do not edit by hand.\n')
        fh.write('window.GUIDE_DATA = ' + json.dumps(data, indent=2, ensure_ascii=False) + ';\n')
    print(f"tracks={len(tracks)} upgrades={len(upgrades)} "
          f"(total {sum(u['points'] or 0 for u in upgrades)} pts) builds={len(builds)}")
    for b in builds:
        pts = sum(next((u['points'] for u in upgrades if u['name'] == n), 0) for n in b['upgrades'])
        print(f"  {b['car']} {b['code']}: {len(b['upgrades'])} upgrades, {pts}/{b['points']} pts, tracks={b['tracks']}")


if __name__ == '__main__':
    main()
