"""Makes look/cards.bin and look/cards.json: what photo mode knows about every card picture in TCGdex.
Run it when new sets are out:  pip install numpy opencv-python-headless && python3 look/build.py
Pictures are fetched once and kept in look/.pictures (about 250 MB, not in git)."""
import collections, concurrent.futures as cf, json, os, time, urllib.request
import cv2, numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); KEEP = os.environ.get('LOOK_PICTURES', os.path.join(HERE, '.pictures'))
GX, GY, D = 12, 16, 64
rng = np.random.default_rng(3)

def get(url):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'card-index/1.0'}), timeout=30) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except Exception: pass
        time.sleep(2 ** k)
    raise SystemExit('No answer from ' + url)

def picture(c):
    f = os.path.join(KEEP, c['image'].split('.net/')[1].replace('/', '~') + '.jpg')
    if not os.path.exists(f):
        d = get(c['image'] + '/low.webp'); i = None if d is None else cv2.imdecode(np.frombuffer(d, np.uint8), cv2.IMREAD_COLOR)
        if i is None: return None
        cv2.imwrite(f, cv2.resize(i, (189, 264), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 90])
    return cv2.resize(cv2.imread(f), (96, 128), interpolation=cv2.INTER_AREA)[:, :, ::-1]

def raw(x):
    x = x.reshape(len(x), GY, 8, GX, 8, 3).astype(np.float32).mean((2, 4)).reshape(len(x), -1, 3)
    x = x - x.mean(1, keepdims=True); x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-3
    return x.reshape(len(x), -1)

def spoil(im):
    """The same picture as a bad photo: off by a few percent, tilted, dim, coloured light, glare."""
    h, w = im.shape[:2]; src = np.float32([[0, 0], [w, 0], [w, h], [0, h]]); a = np.deg2rad(rng.uniform(-3, 3)); c = np.array([w / 2, h / 2])
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    d = (src - c) @ R.T * rng.uniform(.965, 1.035) + c + rng.uniform(-.035, .035, 2) * [w, h] + rng.uniform(-.012, .012, (4, 2)) * [w, h]
    o = cv2.warpPerspective(im, cv2.getPerspectiveTransform(src, np.float32(d)), (w, h), borderValue=rng.uniform(0, 255, 3).tolist()).astype(np.float32) / 255
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); x /= w; y /= h
    o = o ** rng.uniform(.7, 1.6) * (np.exp(rng.normal(0, .5) * (x - .5) + rng.normal(0, .5) * (y - .5) + rng.normal(-.4, .4)))[..., None] * np.exp(rng.normal(0, .12, 3))
    for _ in range(rng.integers(0, 3)):
        u, v, s, q = rng.uniform(0, 1), rng.uniform(0, 1), rng.uniform(.06, .25), rng.uniform(.3, 2)
        o += (np.exp(-(((x - u) * q) ** 2 + ((y - v) / q) ** 2) / 2 / s / s) * rng.uniform(.1, .6))[..., None] * rng.uniform(.5, 1, 3)
    return (np.clip(o + rng.uniform(0, .08), 0, 1) * 255).astype(np.uint8)

def main():
    os.makedirs(KEEP, exist_ok=True); cards = []
    for lang in ('en', 'ja', 'th'):
        names = {s['id']: s['name'] for s in json.loads(get(f'https://api.tcgdex.net/v2/{lang}/sets'))}
        for c in json.loads(get(f'https://api.tcgdex.net/v2/{lang}/cards')):
            # TCG Pocket cards are not real cards. The picture address must follow from set and number.
            if 'image' in c and '/tcgp/' not in c['image'] and c['image'].endswith('/' + c['localId']) and c['id'].endswith('-' + c['localId']):
                s = c['id'][:-len(c['localId']) - 1]; cards.append(dict(c, lang=lang, set=s, setName=names.get(s, s)))
    with cf.ThreadPoolExecutor(12) as pool: pics = list(pool.map(picture, cards))
    groups = collections.OrderedDict()
    for c, p in zip(cards, pics):
        if p is not None: groups.setdefault((c['lang'], c['image'][:-len(c['localId']) - 1], c['set'], c['setName']), []).append((c, p))
    small = np.stack([p for g in groups.values() for _, p in g]); X = raw(small); print(len(X), 'cards,', len(pics) - len(X), 'without a picture')

    # Keep the directions in which cards differ and bad photos of one card do not.
    ids = rng.choice(len(X), min(6000, len(X)), replace=False); noise = raw(np.stack([spoil(small[i]) for i in ids for _ in range(3)])) - np.repeat(X[ids], 3, 0)
    Sw = noise.T @ noise / len(noise); Sw += np.eye(len(Sw)) * np.trace(Sw) / len(Sw) * .05
    m = X.mean(0); e, V = np.linalg.eigh(Sw); W = V / np.sqrt(e); _, U = np.linalg.eigh(W.T @ ((X - m).T @ (X - m) / len(X)) @ W)
    P = W @ U[:, ::-1][:, :D]; E = (X - m) @ P; E /= np.linalg.norm(E, axis=1, keepdims=True); scale = 127 / np.abs(E).max()
    with open(os.path.join(HERE, 'cards.bin'), 'wb') as f:
        f.write(np.uint32([len(E), D]).tobytes() + np.float32([scale]).tobytes() + np.float32(m).tobytes() + np.float32(P).tobytes() + np.int8(np.round(E * scale)).tobytes())
    with open(os.path.join(HERE, 'cards.json'), 'w', encoding='utf-8') as f:
        json.dump([dict(lang=k[0], base=k[1], set=k[2], name=k[3], cards=[[c['localId'], c['name']] for c, _ in g]) for k, g in groups.items()], f, ensure_ascii=False, separators=(',', ':'))

if __name__ == '__main__': main()
