"""Makes look/reprints.json: cards that reuse the picture of an older card but have no picture of their own in TCGdex
(McDonald's, Celebrations and 30th Classic Collection). The original is the card with the same name, artist and HP.
Uses look/cards.json, so run build.py first.  { sets: { id: name }, of: { original card: [reprint card, …] } }"""
import concurrent.futures as cf, json, os, re, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); API = 'https://api.tcgdex.net/v2/en/'
def get(path):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(API + path, headers={'User-Agent': 'card-index/1.0'}), timeout=30) as r: return json.load(r)
        except Exception: time.sleep(2 ** k)
    raise SystemExit('No answer for ' + path)
card = lambda i: get('cards/' + urllib.parse.quote(i))

known = {}
for s in json.load(open(os.path.join(HERE, 'cards.json'), encoding='utf-8')):
    if s['lang'] == 'en':
        for n, name in s['cards']: known.setdefault(name, []).append(s['set'] + '-' + n)
sets = {s['id']: s for s in get('sets') if re.match(r'^(20\d\d[a-z]+|cel25cc|30th-c)$', s['id'])}
with cf.ThreadPoolExecutor(12) as pool:
    new = [c for s in pool.map(lambda i: get('sets/' + i), sets) for c in s['cards'] if 'image' not in c]
    ids = sorted({i for c in new for i in known.get(c['name'], [])} | {c['id'] for c in new}); info = dict(zip(ids, pool.map(card, ids)))
key = lambda c: (c.get('illustrator'), c.get('hp')); of = {}; lost = []
for c in new:
    if not info[c['id']].get('illustrator'): lost.append(c['id']); continue
    hits = [i for i in known.get(c['name'], []) if key(info[i]) == key(info[c['id']])]
    if not hits: lost.append(c['id'])
    for i in hits: of.setdefault(i, []).append(c['id'])
json.dump({'sets': {i: s['name'] for i, s in sets.items()}, 'of': of}, open(os.path.join(HERE, 'reprints.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(new), 'reprints, no original found for', len(lost), lost)
