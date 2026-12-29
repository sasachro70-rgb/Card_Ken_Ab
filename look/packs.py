"""Makes look/packs.json: a picture for each card set, for the pack chooser. Uses look/cards.json, so run build.py first.
{ language: { set: [series name, logo address or "", card picture address or ""] } }"""
import concurrent.futures as cf, json, os, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); AGENT = {'User-Agent': 'card-index/1.0'}
def get(url): return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=30))
def there(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method='HEAD', headers=AGENT), timeout=20) as r: return r.status == 200
    except Exception: return False

cards = {(s['lang'], s['set']): s for s in json.load(open(os.path.join(HERE, 'cards.json'), encoding='utf-8'))}
def one(job):
    lang, serie, s = job
    base = s.get('logo') or f"https://assets.tcgdex.net/{lang}/{serie['id']}/{s['id']}/logo"
    logo = next((base + e for e in ('.webp', '.png') if there(base + e)), ''); g = cards.get((lang, s['id'])); card = ''
    if g:
        # The first card after the ordinary ones is usually a full picture card.
        n = s['cardCount']['official']; card = g['base'] + '/' + g['cards'][n if n < len(g['cards']) else 0][0] + '/low.webp'
    return lang, s['id'], [serie['name'], logo, card]

jobs = [(l, full, s) for l in ('en', 'ja', 'th') for x in get(f'https://api.tcgdex.net/v2/{l}/series') if x['id'] != 'tcgp' for full in [get(f"https://api.tcgdex.net/v2/{l}/series/{x['id']}")] for s in full.get('sets', [])]
out = {'en': {}, 'ja': {}, 'th': {}}
with cf.ThreadPoolExecutor(12) as pool:
    for lang, i, v in pool.map(one, jobs): out[lang][i] = v
# The set that only the app knows (EXTRA in core.js).
out['en']['mcd26'] = ["McDonald's Collection", '', 'https://assets.tcgdex.net/en/sv/sv05/051/low.webp']
with open(os.path.join(HERE, 'packs.json'), 'w', encoding='utf-8') as f: json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
for l, v in out.items(): print(l, len(v), 'logo', sum(bool(x[1]) for x in v.values()), 'card only', sum(not x[1] and bool(x[2]) for x in v.values()), 'none', sum(not x[1] and not x[2] for x in v.values()))
