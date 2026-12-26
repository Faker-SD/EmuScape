"""Packs the Ludusavi Manifest (MIT, https://github.com/mtkennerly/ludusavi-manifest; data from PCGamingWiki)
into main/savedb.json: for each game with Windows save files, its name, Steam ids, install folder names and save paths.
EmuScape uses it for Details -> Save folder -> Find it for me, and Settings -> Cloud saves -> Find my PC games' saves.

  python build/savedb.py manifest.yaml main/savedb.json
"""
import json, sys, yaml

try:
    Loader = yaml.CSafeLoader
except AttributeError:
    Loader = yaml.SafeLoader

NOT_WINDOWS = ('<xdgData>', '<xdgConfig>', '<regHkcu>', '<regHklm>')


def windows_ok(when):
    if not when:
        return True
    return any((w or {}).get('os') in (None, 'windows') for w in when)


def main(src, dst):
    data = yaml.load(open(src, encoding='utf-8'), Loader=Loader)
    games = []
    for name, g in data.items():
        if not isinstance(g, dict):
            continue
        paths = []
        for p, info in (g.get('files') or {}).items():
            info = info or {}
            tags = info.get('tags') or []
            if tags and 'save' not in tags:
                continue  # settings only: not a save
            if not windows_ok(info.get('when')):
                continue
            if any(p.startswith(x) for x in NOT_WINDOWS) or p.startswith('~') or p.startswith('/'):
                continue
            if '<home>/Library' in p or '<home>/.' in p:
                continue  # macOS / Linux folders
            paths.append(p)
        if not paths:
            continue
        steam = []
        st = (g.get('steam') or {}).get('id')
        if st:
            steam.append(int(st))
        for x in ((g.get('id') or {}).get('steamExtra') or []):
            try:
                steam.append(int(x))
            except (TypeError, ValueError):
                pass
        dirs = [d for d in (g.get('installDir') or {}).keys()]
        e = {'n': name, 'p': paths}
        if steam:
            e['s'] = steam
        if dirs and dirs != [name]:
            e['d'] = dirs
        games.append(e)
    out = {'source': 'Ludusavi Manifest (MIT) - data from PCGamingWiki', 'games': games}
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('save database:', len(games), 'games')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
