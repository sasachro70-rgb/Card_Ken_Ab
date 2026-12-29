"""Makes look/reprints.json: cards that reuse the picture of an older card but have no picture of their own in TCGdex
(McDonald's, Celebrations and 30th Classic Collection), and Japanese cards whose picture is only known from the English set. The original is the card with the same name, artist and HP.
Uses look/cards.json, so run build.py first.  { sets: { id: name }, of: { original card: [reprint card, …] }, twin: { English card: [Japanese card, …] }, art: { card: picture }, names: { Japanese card: name } }"""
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

# The 30 cards of the 30th Classic Collection, checked by hand (same attacks and artist; the ordinary printing, not the gold ones).
CLASSIC = dict(zip(range(1, 31), 'base1-4 ex1-5 ex11-11 bw10-11 gym1-18 ex7-19 neo1-25 sm9-33 xy9-41 dp6-43 pl1-47 swsh4-50 sm4-57 base1-58 gym2-69 bw6-85 sm1-89 hgss4-94 hgss4-99 hgss4-100 bw3-101 dp4-106 xy5-106 neo4-106 ex10-108 swsh8-114 swsh9-123 swsh1-138 ecard2-149 sv02-203'.split()))
base = {s['set']: s['base'].split('/en/')[1] for s in json.load(open(os.path.join(HERE, 'cards.json'), encoding='utf-8')) if s['lang'] == 'en'}
def picture(i): s, n = i.rsplit('-', 1); return base[s] + '/' + n
art = {}
for n, i in CLASSIC.items():
    c = f'30th-c-{n:03}'; art[c] = picture(i)
    if c not in of.get(i, []): of.setdefault(i, []).append(c)

# Japanese sets of the MEGA series have no pictures. The same card in the English set has the same artist, HP and Pokémon;
# where several share those, they stand in the same order in both sets.
TWINS = {'M1L': ['me01'], 'M1S': ['me01'], 'M2': ['me02'], 'M2a': ['me02.5'], 'M3': ['me03'], 'M4': ['me04'], 'M5': ['me05'], 'M6': ['me06'], 'M6a': ['30th', '30th-c']}
def full(lang, sid):
    global API; API = f'https://api.tcgdex.net/v2/{lang}/'; s = get('sets/' + sid)
    with cf.ThreadPoolExecutor(12) as pool: return s, list(pool.map(card, [c['id'] for c in s['cards']]))
same = lambda c: (c.get('illustrator'), c.get('hp'), tuple(c.get('dexId') or ()), c.get('category'), (c.get('rarity') or '') if c.get('category') != 'Pokemon' else '')
dex = {}
def dexed(c):
    # Some English sets have no Pokédex numbers yet: take the one from an older card of that name.
    if c.get('category') != 'Pokemon' or c.get('dexId'): return c
    n = re.sub(r'^Mega (?=.* ex$)| ex$', '', c['name'])
    if n not in dex:
        older = [i for i in known.get(n, []) if not i.startswith('me')] or known.get(n, []); dex[n] = next((d for i in older[:4] for d in [card(i).get('dexId')] if d), None)
    return dict(c, dexId=dex[n])
# Trainers whose rarity is written differently in the two languages.
BY_HAND = {'M6a-101': '30th-128', 'M6a-102': '30th-126', 'M6a-103': '30th-127', 'M6a-138': '30th-c-005', 'M6a-153': '30th-c-021'}
twin = {}; names = {}; seen = {}
for ja, ens in TWINS.items():
    s, mine = full('ja', ja); groups = {}; done = 0
    for e in ens:
        if e not in seen:
            seen[e] = full('en', e)[1]; API = 'https://api.tcgdex.net/v2/en/'; seen[e] = [dexed(c) for c in seen[e]]
        for c in seen[e]:
            if c.get('illustrator'): groups.setdefault(same(c), []).append(c)
    own = {}
    for c in mine: own.setdefault(same(c), []).append(c)
    for k, l in own.items():
        other = groups.get(k, [])
        # Trainers have too little to go by: only taken where every pair was compared with the official picture.
        if len(other) != len(l) or (k[3] != 'Pokemon' and ja not in ('M6', 'M6a')): continue
        for a, b in zip(l, other):
            p = art.get(b['id']) or (b.get('image') or '').partition('/en/')[2]
            if not p: continue
            art[a['id']] = p; names[a['id']] = a['name']; twin.setdefault(b['id'], []).append(a['id']); done += 1
    for a in mine:
        b = next((c for e in ens for c in seen[e] if c['id'] == BY_HAND.get(a['id'])), None)
        if b and a['id'] not in art: art[a['id']] = art.get(b['id']) or b['image'].partition('/en/')[2]; names[a['id']] = a['name']; twin.setdefault(b['id'], []).append(a['id']); done += 1
    print(ja, s['name'], done, 'of', len(mine), 'with a picture; without:', [c['localId'] + c['name'] for c in mine if c['id'] not in art][:400 if ja in ('M6a', 'M6') else 0])
    sets[ja] = s
for n, i in CLASSIC.items():
    for j in twin.pop(f'30th-c-{n:03}', []): of[i].append(j)
json.dump({'art': art, 'names': names, 'twin': twin, 'sets': {i: s['name'] for i, s in sets.items()}, 'of': of}, open(os.path.join(HERE, 'reprints.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(new), 'reprints, no original found for', len(lost), lost)
