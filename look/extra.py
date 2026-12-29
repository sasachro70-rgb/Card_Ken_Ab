"""Makes look/extra.json: Japanese card lists that TCGdex lacks, from the card search of the official site (www.pokemon-card.com), and which
sets are still incomplete.  { sets: { ja: { id: { name, serie, first, cards: [[number, name], …] } } }, short: { language: { set: [known, total] } } }
Run it when new sets are out. The answers are kept in look/.official (not in git), so only new cards are asked for.
Only number and name are taken. The official search leaves out most hyper and ultra rares, so a list from there is never called complete."""
import collections, concurrent.futures as cf, html, json, os, re, threading, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); KEEP = os.environ.get('LOOK_OFFICIAL', os.path.join(HERE, '.official')); os.makedirs(KEEP, exist_ok=True)
SITE = 'https://www.pokemon-card.com/card-search/'
LIST = SITE + 'resultAPI.php?keyword=&se_ta=&regulation_sidebar_form=all&pg=&illust=&sm_and_keyword=true&page='
def get(url):
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'card-index/1.0'}), timeout=30) as r: return r.read().decode()
        except Exception: time.sleep(2 ** k)
    raise SystemExit('No answer from ' + url)
dex = lambda p: json.loads(get('https://api.tcgdex.net/v2/' + p))

# TCGdex set id: folder on the official site, where they differ.
FOLDER = {'BW1a': 'BW1-Bb', 'BW1b': 'BW1-Bw', 'BW2': 'BW2-B', 'BW3a': 'BW3-Bp', 'BW3b': 'BW3-Bh', 'BW4': 'BW4-B', 'BW5a': 'BW5-Brz', 'BW5b': 'BW5-Brn', 'BW6a': 'BW6-Bf', 'BW6b': 'BW6-Bc', 'BW7': 'BW7-B', 'BW8a': 'BW8-Brf', 'BW8b': 'BW8-Brn', 'BW9': 'BW9-B', 'L1a': 'L1-Bhg', 'L1b': 'L1-Bss', 'L2': 'L2-B', 'L3': 'L3-B', 'XY1a': 'XY1-Bx', 'XY1b': 'XY1-By', 'XY5a': 'XY5-Bg', 'XY5b': 'XY5-Bt', 'XY6': 'XY6-B', 'XY7': 'XY7-B', 'XY8a': 'XY8-Bb', 'XY8b': 'XY8-Br', 'XY9': 'XY9-B', 'XY10': 'XY10-B', 'XY11a': 'XY11-Bb', 'XY11b': 'XY11-Br', 'EBB': 'BW10-B', 'PCG10': 'WCP'}
def folder(i): return FOLDER.get(i) or i.replace('sm', 'SM').replace('+', 'p')

def sets(lang):
    ids = [s['id'] for s in dex(lang + '/sets')]
    with cf.ThreadPoolExecutor(12) as p: return [s for s in p.map(lambda i: dex(f'{lang}/sets/' + urllib.parse.quote(i)), ids) if s.get('serie', {}).get('id') != 'tcgp']

def official():
    f = os.path.join(KEEP, 'list.json')
    if not os.path.exists(f) or time.time() - os.path.getmtime(f) > 86400:
        n = json.loads(get(LIST + '1'))['maxPage']
        with cf.ThreadPoolExecutor(3) as p: rows = [[c['cardID'], c['cardThumbFile'].split('/')[-2], c['cardNameAltText']] for r in p.map(lambda i: json.loads(get(LIST + str(i))), range(1, n + 1)) for c in r['cardList']]
        json.dump(rows, open(f, 'w'), ensure_ascii=False)
    out = collections.OrderedDict()
    for i, d, name in json.load(open(f)): out.setdefault(d, []).append((i, html.unescape(name)))
    return out

def details(want):
    f = os.path.join(KEEP, 'cards.jsonl'); done = {}
    if os.path.exists(f):
        for l in open(f): r = json.loads(l); done[r[1]] = r
    lock = threading.Lock()
    def one(x):
        d, i, name = x; s = get(f'{SITE}details.php/card/{i}/regu/all'); m = re.search(r'class="subtext[^"]*">(.*?)</div>', s, re.S)
        num = re.sub(r'\s+', '', html.unescape(re.sub('<[^>]+>', '', m.group(1)))) if m else ''
        made = [html.unescape(re.sub(r'<[^>]+>|\s+', ' ', p)).strip() for p in re.findall(r'<li class="List_item">(.*?)</li>', s, re.S)][:3]
        with lock:
            with open(f, 'a') as o: o.write(json.dumps([d, i, name, None, num, None, None, None, made], ensure_ascii=False) + '\n')
            done[i] = [d, i, name, None, num, None, None, None, made]
    with cf.ThreadPoolExecutor(5) as p: list(p.map(one, [x for x in want if x[1] not in done]))
    return done

def main():
    en, ja, th = sets('en'), sets('ja'), sets('th'); F = official()
    known = {folder(s['id']): s for s in ja}; full = {k for k, s in known.items() if s['cards'] and len(s['cards']) >= s['cardCount']['total']}
    want = [(d, i, n) for d, l in F.items() if d not in full or d in ('M-P', 'SV-P') for i, n in l if d not in ('', 'noimage')]
    info = details(want); out = {}
    groups = collections.OrderedDict()
    for d, i, n in want: groups.setdefault(d, []).append(info[i])
    norm = lambda n: n.lstrip('0').upper()
    for d, l in groups.items():
        s = known.get(d); have = {norm(c['localId']) for c in s['cards']} if s else set(); cards = {}
        for r in l:
            n = r[4].split('/')[0]
            if re.fullmatch(r'[0-9A-Za-z]{1,6}', n) and norm(n) not in have: cards.setdefault(n, r[2])
        if not cards: continue
        made = collections.Counter(p.strip() for r in l for p in r[8] if 'こちら' not in p).most_common(1); title = re.search(r'「(.+)」', made[0][0]) if made else None
        name = s['name'] if s else {'S-P': 'ソード&シールド プロモカード', 'SMP': 'サン&ムーン プロモカード', 'XYP': 'XY プロモカード', 'BWP': 'BW プロモカード'}.get(d) or (title.group(1) if title else made[0][0] if made else d)
        booster = bool(made) and '拡張パック' in made[0][0] and d.startswith('M')
        out[s['id'] if s else d] = dict(name=name, serie='ポケモンカードゲーム MEGA' if booster else 'Decks & Promos', **({'first': True} if booster and not s else {}), cards=sorted(map(list, cards.items())))
    # Listed by mistake: Chinese sets under another name, and empty doubles of SM1p, SM2p, SM4p and SM5p. The app leaves them out too.
    ghost = re.compile(r'CS\d|CSA$|SM\d\+$', re.I)
    short = {'en': {}, 'ja': {}, 'th': {}}
    for lang, all_ in (('en', en), ('ja', ja), ('th', th)):
        for s in all_:
            if lang != 'en' and ghost.match(s['id']): continue
            have, total = len(s['cards']), s['cardCount']['total']; own = out.get(s['id'], {}).get('cards', []) if lang == 'ja' else []
            nums = {int(c['localId']) for c in s['cards'] if c['localId'].isdigit()}; gaps = set(range(1, s['cardCount']['official'] + 1)) - nums if nums else set()
            if own: short[lang][s['id']] = [have + len(own), 0]
            elif have < total or (lang != 'en' and gaps and have <= total): short[lang][s['id']] = [have, total + (len(gaps) if have >= total else 0)]
            elif not have: short[lang][s['id']] = [0, total]
    for i, s in out.items():
        if i not in short['ja']: short['ja'][i] = [len(s['cards']), 0]
    json.dump({'sets': {'ja': out}, 'short': short}, open(os.path.join(HERE, 'extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'sets,', sum(len(s['cards']) for s in out.values()), 'cards added; incomplete:', {l: len(v) for l, v in short.items()}, 'without any card:', {l: sum(not x[0] for x in v.values()) for l, v in short.items()})
if __name__ == '__main__': main()
