#!/usr/bin/env python3
"""
Stock Slots zero-editor build + dev server.

Turns the Cocos Creator 1.x project in CocosCreator/StockSlots/assets/ into a
runnable web-desktop build, without Cocos Creator, by emulating what the
Creator 1.5.2 builder produced in 2017:

  build/web-desktop/
    index.html, main.js, cocos2d-js-min.js, style-*.css, splash.png   (copied from web-runtime/)
    src/settings.js   asset uuid -> path map, scene list, packed-asset list (generated)
    src/project.js    Machine.js + Reel.js wrapped in Creator's module bundle (generated)
    (every file is cache-busted by content hash: index.html's links get ?v=<hash>,
     and main.js adds ?v=<hash> to everything the engine downloads, from
     settings.fileHashes, so a deploy never mixes in stale browser-cached files)
    res/import/...    scene (.fire), animation (.anim) and SpriteFrames (generated from .meta files)
    res/raw-assets/   textures and resources/ files (copied from assets/)
    res/raw-internal/ engine built-in button/panel images (copied from web-runtime/)

Usage (from the repo root):
  python3 tools/devbuild.py                 # build once into build/web-desktop/
  python3 tools/devbuild.py --serve         # build, serve on http://localhost:8000, rebuild on change
  python3 tools/devbuild.py --serve --open  # ...and open it in the default browser
  python3 tools/devbuild.py --serve --port 8080

Only the Python 3 standard library is needed (3.7+). No npm install, no Cocos Creator.
"""
import argparse
import glob
import hashlib
import http.server
import json
import os
import re
import shutil
import socketserver
import sys
import threading
import time
import webbrowser
from functools import partial

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROJECT = os.path.join(REPO, 'CocosCreator', 'StockSlots')
ASSETS = os.path.join(PROJECT, 'assets')
RUNTIME = os.path.join(REPO, 'web-runtime')
DEFAULT_OUT = os.path.join(REPO, 'build', 'web-desktop')

# Creator 1.x keeps every non-raw asset (scene, anim, sprite frames) in one
# "packed" JSON. Its id is arbitrary; we keep the one the 2017 build used.
PACK_ID = '0218680ef'
# Index into settings.assetTypes used by main.js to restore raw-asset types.
TEXTURE, SPRITE_FRAME, RAW_ASSET = 0, 1, 2

BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'


def compress_uuid(uuid):
    """Creator 1.x 'compressed uuid' used as a script's class id (__cid__).

    The first 5 hex digits are kept and each following 3 hex digits become
    2 base64 characters, e.g. 6387a1b2-49a8-... -> 6387aGySahA4okxyH9Nj85L.
    Scenes reference script components by this id, so it must match the .meta uuid.
    """
    h = uuid.replace('-', '')
    out = h[:5]
    for i in range(5, 32, 3):
        v = int(h[i:i + 3], 16)
        out += BASE64[v >> 6] + BASE64[v & 63]
    return out


def read_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, separators=(',', ':'))


def copy(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy2(src, dst)


def sprite_frame(name, texture_uuid, sub):
    """Build a cc.SpriteFrame import record from a texture .meta subMeta."""
    content = {
        'name': name,
        'texture': texture_uuid,
        'rect': [sub['trimX'], sub['trimY'], sub['width'], sub['height']],
        'offset': [sub['offsetX'], sub['offsetY']],
        'originalSize': [sub['rawWidth'], sub['rawHeight']],
    }
    insets = [sub.get('borderLeft', 0), sub.get('borderTop', 0),
              sub.get('borderRight', 0), sub.get('borderBottom', 0)]
    if any(insets):
        content['capInsets'] = insets
    return {'__type__': 'cc.SpriteFrame', 'content': content}


def bundle_scripts(script_dir):
    """Wrap each component script in the browserify-style bundle the 1.5.2 runtime loads.

    Each module registers itself with cc._RF.push(module, <compressed uuid>, <name>)
    so the engine can match scene components to scripts. require('Name') between
    scripts resolves by file name, as in Creator.
    """
    modules = []
    for path in sorted(glob.glob(os.path.join(script_dir, '*.js'))):
        name = os.path.splitext(os.path.basename(path))[0]
        with open(path, encoding='utf-8') as f:
            src = f.read()
        uuid = read_json(path + '.meta')['uuid']
        deps = {d: d for d in re.findall(r'require\(\s*["\']([^"\']+)["\']\s*\)', src)}
        modules.append((name, compress_uuid(uuid), src, deps))

    loader = (
        'require=function e(r,t,n){function i(l,a){if(!t[l]){if(!r[l]){var c=typeof require=="function"&&require;'
        'if(!a&&c)return c(l,!0);if(o)return o(l,!0);var s=new Error("Cannot find module \'"+l+"\'");'
        'throw s.code="MODULE_NOT_FOUND",s}var p=t[l]={exports:{}};r[l][0].call(p.exports,function(e){'
        'var t=r[l][1][e];return i(t?t:e)},p,p.exports,e,r,t,n)}return t[l].exports}'
        'for(var o=typeof require=="function"&&require,l=0;l<n.length;l++)i(n[l]);return i}'
    )
    parts = []
    for name, cid, src, deps in modules:
        parts.append(
            '%s:[function(require,module,exports){\n"use strict";\ncc._RF.push(module,%s,%s);\n'
            '// ---- %s.js ----\n%s\ncc._RF.pop();\n},%s]'
            % (json.dumps(name), json.dumps(cid), json.dumps(name), name, src, json.dumps(deps)))
    names = [m[0] for m in modules]
    return loader + '({\n' + ',\n'.join(parts) + '\n},{},' + json.dumps(names) + ');\n', modules


def file_hashes(root):
    """{'path/rel/to/root': first 10 hex digits of the file's sha1} for every file."""
    out = {}
    for path in sorted(glob.glob(os.path.join(root, '**', '*'), recursive=True)):
        if os.path.isfile(path):
            with open(path, 'rb') as f:
                out[os.path.relpath(path, root).replace(os.sep, '/')] = hashlib.sha1(f.read()).hexdigest()[:10]
    return out


def stamp_css_urls(root):
    """Append ?v=<content hash> to local url(...) references in the top-level stylesheets."""
    for css in glob.glob(os.path.join(root, '*.css')):
        with open(css, encoding='utf-8') as f:
            text = f.read()

        def stamp(m):
            url = m.group(2)
            target = os.path.join(root, url)
            if not os.path.isfile(target):
                return m.group(0)
            with open(target, 'rb') as f:
                digest = hashlib.sha1(f.read()).hexdigest()[:10]
            return 'url(%s%s?v=%s%s)' % (m.group(1), url, digest, m.group(1))

        text = re.sub(r'url\((["\']?)(?![a-z]+:|//|#)([^"\')?#]+)\1\)', stamp, text)
        with open(css, 'w', encoding='utf-8') as f:
            f.write(text)


def stamp_index_html(root):
    """Append ?v=<content hash> to index.html's local href/src links (css, settings.js, main.js)."""
    path = os.path.join(root, 'index.html')
    with open(path, encoding='utf-8') as f:
        html = f.read()

    def stamp(m):
        attr, url = m.group(1), m.group(2)
        target = os.path.join(root, url)
        if not os.path.isfile(target):
            return m.group(0)
        with open(target, 'rb') as f:
            digest = hashlib.sha1(f.read()).hexdigest()[:10]
        return '%s="%s?v=%s"' % (attr, url, digest)

    html = re.sub(r'\b(href|src)="(?![a-z]+:|//|#)([^"?#]+\.(?:css|js))"', stamp, html)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(html)


def build(out_dir=DEFAULT_OUT, quiet=False):
    t0 = time.time()
    tmp = out_dir + '.tmp'
    if os.path.exists(tmp):
        shutil.rmtree(tmp)

    # 1. static runtime shell (engine, index.html, boot script, css, engine built-in images)
    internal = read_json(os.path.join(RUNTIME, 'internal-assets.json'))
    for path in glob.glob(os.path.join(RUNTIME, '**', '*'), recursive=True):
        rel = os.path.relpath(path, RUNTIME)
        if os.path.isfile(path) and rel != 'internal-assets.json' and not rel.endswith('.md') \
                and os.path.basename(path) != '.DS_Store':
            copy(path, os.path.join(tmp, rel))

    # 2. project assets, driven by their .meta files
    raw_assets = {}   # uuid -> [path, type] (or [path, SPRITE_FRAME, 1] for loadable sub-assets)
    packed = {}       # uuid -> import JSON
    scenes = []
    for meta_path in sorted(glob.glob(os.path.join(ASSETS, '**', '*.meta'), recursive=True)):
        path = meta_path[:-len('.meta')]
        rel = os.path.relpath(path, ASSETS).replace(os.sep, '/')
        if os.path.isdir(path) or rel.endswith('.js'):
            continue  # folders; scripts are bundled separately
        meta = read_json(meta_path)
        uuid, ext = meta['uuid'], os.path.splitext(path)[1].lower()
        if ext in ('.png', '.jpg', '.jpeg'):
            copy(path, os.path.join(tmp, 'res', 'raw-assets', rel))
            raw_assets[uuid] = [rel, TEXTURE]
            for name, sub in meta.get('subMetas', {}).items():
                packed[sub['uuid']] = sprite_frame(name, uuid, sub)
                if rel.startswith('resources/'):
                    # resources/ sprite frames are loadable by path (cc.loader.loadRes)
                    raw_assets[sub['uuid']] = [os.path.splitext(rel)[0], SPRITE_FRAME, 1]
        elif ext == '.fire':
            packed[uuid] = read_json(path)
            scenes.append({'url': 'db://assets/' + rel, 'uuid': uuid})
        elif ext == '.anim':
            packed[uuid] = read_json(path)
        else:  # e.g. resources/companylist.json, loaded at runtime via cc.url.raw()
            copy(path, os.path.join(tmp, 'res', 'raw-assets', rel))
            raw_assets[uuid] = [rel, RAW_ASSET]
    if not scenes:
        sys.exit('devbuild: no .fire scene found under ' + ASSETS)

    packed.update(internal['spriteFrames'])
    pack_ids = sorted(packed)
    write_json(os.path.join(tmp, 'res', 'import', PACK_ID[:2], PACK_ID + '.json'),
               [packed[u] for u in pack_ids])
    # loadable sub-assets also need their own import file
    for uuid, entry in raw_assets.items():
        if len(entry) == 3:
            write_json(os.path.join(tmp, 'res', 'import', uuid[:2], uuid + '.json'), packed[uuid])

    # 3. settings.js (same shape as the 2017 build's)
    builder = read_json(os.path.join(PROJECT, 'settings', 'builder.json'))
    project = read_json(os.path.join(PROJECT, 'settings', 'project.json'))
    start = next((s for s in scenes if s['uuid'] == builder.get('startScene')), scenes[0])
    settings = {
        'platform': 'web-desktop',
        'groupList': project.get('group-list', ['default']),
        'collisionMatrix': project.get('collision-matrix', [[True]]),
        'rawAssets': {'assets': raw_assets, 'internal': internal['rawAssets']},
        'assetTypes': ['cc.Texture2D', 'cc.SpriteFrame', 'cc.RawAsset'],
        'launchScene': start['url'],
        'scenes': scenes,
        'packedAssets': {PACK_ID: pack_ids},
        'orientation': '',
    }

    # 4. project.js
    os.makedirs(os.path.join(tmp, 'src'), exist_ok=True)
    js, modules = bundle_scripts(os.path.join(ASSETS, 'Script'))
    with open(os.path.join(tmp, 'src', 'project.js'), 'w', encoding='utf-8') as f:
        f.write(js)

    # 5. cache busting. The server sends no Cache-Control, so browsers (Safari
    # especially) may reuse old copies for a long time. Every URL carries its
    # file's content hash instead: unchanged files stay cached, changed ones
    # are fetched fresh.
    stamp_css_urls(tmp)
    hashes = {rel: h for rel, h in file_hashes(tmp).items()
                if rel not in ('index.html', 'src/settings.js')}
    settings['fileHashes'] = hashes
    settings['buildId'] = hashlib.sha1(json.dumps(hashes, sort_keys=True).encode()).hexdigest()[:10]
    with open(os.path.join(tmp, 'src', 'settings.js'), 'w', encoding='utf-8') as f:
        f.write('_CCSettings=' + json.dumps(settings, separators=(',', ':')) + ';\n')
    stamp_index_html(tmp)

    # swap into place so a running server never sees a half-written build
    old = out_dir + '.old'
    if os.path.exists(old):
        shutil.rmtree(old)
    if os.path.exists(out_dir):
        os.rename(out_dir, old)
    os.rename(tmp, out_dir)
    if os.path.exists(old):
        shutil.rmtree(old)

    if not quiet:
        print('devbuild: %s  (scene %s, scripts %s, %d packed / %d raw assets) in %.2fs'
              % (os.path.relpath(out_dir, REPO), start['url'], ', '.join(m[0] for m in modules),
                 len(pack_ids), len(raw_assets), time.time() - t0))


def snapshot():
    """mtimes of everything that feeds the build, for change detection."""
    stamps = {}
    for root in (ASSETS, RUNTIME, os.path.join(PROJECT, 'settings')):
        for path in glob.glob(os.path.join(root, '**', '*'), recursive=True):
            if os.path.isfile(path):
                stamps[path] = os.path.getmtime(path)
    return stamps


def watch(out_dir):
    last = snapshot()
    while True:
        time.sleep(1)
        now = snapshot()
        if now != last:
            last = now
            try:
                build(out_dir)
                print('devbuild: rebuilt; refresh the browser')
            except Exception as exc:  # keep serving the previous build
                print('devbuild: rebuild failed: %s' % exc)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/favicon.ico':  # the 2017 build has none; avoid a console 404
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')  # always load the latest build
        super().end_headers()

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1])[:1] in '45':
            super().log_message(fmt, *args)


def serve(out_dir, port, open_browser, host='127.0.0.1'):
    handler = partial(QuietHandler, directory=out_dir)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer((host, port), handler) as httpd:
        url = 'http://localhost:%d/' % port
        print('devbuild: serving %s at %s (watching for changes, Ctrl-C to stop)'
              % (os.path.relpath(out_dir, REPO), url))
        if host not in ('127.0.0.1', 'localhost'):
            print('devbuild: also reachable from other devices on this network '
                  '(e.g. http://<this-machine-ip>:%d/ on a phone)' % port)
        threading.Thread(target=watch, args=(out_dir,), daemon=True).start()
        if open_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\ndevbuild: stopped')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(line_buffering=True)  # show progress promptly even when piped
    ap = argparse.ArgumentParser(description='Build (and optionally serve) Stock Slots without Cocos Creator.')
    ap.add_argument('--serve', action='store_true', help='serve the build and rebuild when files change')
    ap.add_argument('--port', type=int, default=8000, help='port for --serve (default 8000)')
    ap.add_argument('--host', default='127.0.0.1',
                    help='address for --serve (default 127.0.0.1; use 0.0.0.0 to test on a phone over Wi-Fi)')
    ap.add_argument('--open', action='store_true', help='open the game in the default browser (with --serve)')
    ap.add_argument('--out', default=DEFAULT_OUT, help='output directory (default build/web-desktop)')
    args = ap.parse_args()
    out_dir = os.path.abspath(args.out)
    build(out_dir)
    if args.serve:
        serve(out_dir, args.port, args.open, args.host)


if __name__ == '__main__':
    main()
