#!/usr/bin/env python3
"""
Bump (or set) the Stock Slots version.

The version is kept in three places, all updated together:
  VERSION                                   plain text, e.g. "0.4" (the source of truth)
  CocosCreator/StockSlots/assets/StockSlots.fire
                                            the in-game label: the cc.Label on the node named
                                            "versionLabel", field "_N$string" (e.g. "v0.4")
  README.md                                 the line under "* Version" ("0.4 -- ...") and the
                                            "_Last Updated on <date>_" line

Usage (from anywhere in the repo):
  python3 tools/bump_version.py                  # next version: 0.4 -> 0.5, 0.4.1 -> 0.4.2
  python3 tools/bump_version.py --version 1.0    # set an explicit version
  python3 tools/bump_version.py --dry-run        # show what would change, write nothing
  python3 tools/bump_version.py --keep-date      # don't touch the README's Last Updated date

Prints the new version as the last line of output (handy in CI).
Only the Python 3 standard library is needed (3.7+).
"""
import argparse
import datetime
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION_FILE = os.path.join(REPO, 'VERSION')
SCENE = os.path.join(REPO, 'CocosCreator', 'StockSlots', 'assets', 'StockSlots.fire')
README = os.path.join(REPO, 'README.md')
LABEL_NODE = 'versionLabel'
VERSION_RE = re.compile(r'^\d+(\.\d+){1,2}$')


def fail(msg):
    sys.exit('bump_version: ' + msg)


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def write(path, text):
    # newline='' keeps the file's existing line endings exactly as they were
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(text)


def next_version(current):
    """0.4 -> 0.5 (X.Y bumps the minor); 0.4.1 -> 0.4.2 (X.Y.Z bumps the patch)."""
    parts = current.split('.')
    parts[-1] = str(int(parts[-1]) + 1)
    return '.'.join(parts)


def update_scene(text, version):
    """Rewrite the version label's "_N$string" in the .fire scene, touching nothing else.

    The scene is a JSON array of objects that reference each other by index
    ({"__id__": n}). We find the node named versionLabel, then the cc.Label whose
    "node" points at it, read its current string, and replace that one exact
    `"_N$string": "<old>"` occurrence in the raw text, so the file's formatting
    stays byte-for-byte the same apart from the version.
    """
    objects = json.loads(text)
    node_ids = [i for i, o in enumerate(objects)
                if o.get('__type__') == 'cc.Node' and o.get('_name') == LABEL_NODE]
    if len(node_ids) != 1:
        fail('expected one node named %r in the scene, found %d' % (LABEL_NODE, len(node_ids)))
    labels = [o for o in objects
              if o.get('__type__') == 'cc.Label' and o.get('node', {}).get('__id__') == node_ids[0]]
    if len(labels) != 1:
        fail('expected one cc.Label on %r, found %d' % (LABEL_NODE, len(labels)))
    old_string = labels[0].get('_N$string')
    new_string = 'v' + version

    pattern = re.compile(r'("_N\$string"\s*:\s*)' + re.escape(json.dumps(old_string)))
    if len(pattern.findall(text)) != 1:
        fail('the label text %r is not unique in the scene; edit it by hand' % old_string)
    new_text = pattern.sub(lambda m: m.group(1) + json.dumps(new_string), text)

    # sanity check: only that one value changed
    updated = json.loads(new_text)
    for i, (a, b) in enumerate(zip(objects, updated)):
        if a != b and not (a is labels[0] and b.get('_N$string') == new_string
                           and {k: v for k, v in a.items() if k != '_N$string'}
                           == {k: v for k, v in b.items() if k != '_N$string'}):
            fail('unexpected change in scene object %d' % i)
    return new_text, old_string, new_string


def update_readme(text, version, today):
    lines = text.split('\n')
    changes = []
    for i, line in enumerate(lines):
        if line.strip() == '* Version':
            # the version line is the next non-blank line, e.g. "0.4 -- initial release ..."
            for j in range(i + 1, min(i + 4, len(lines))):
                m = re.match(r'^(\d+(?:\.\d+){1,2})(\b.*)$', lines[j])
                if m:
                    if m.group(1) != version:
                        changes.append('README version line: %s -> %s' % (m.group(1), version))
                        lines[j] = version + m.group(2)
                    break
            else:
                fail('README has "* Version" but no version line below it')
    text = '\n'.join(lines)
    if today is not None:
        stamp = '_Last Updated on %s %d, %d_' % (today.strftime('%B'), today.day, today.year)
        text, n = re.subn(r'_Last Updated on [^_\n]+_', stamp, text, count=1)
        if n:
            changes.append('README date: %s' % stamp)
    return text, changes


def main():
    ap = argparse.ArgumentParser(description='Bump or set the Stock Slots version.')
    ap.add_argument('--version', help='set this version (X.Y or X.Y.Z) instead of bumping')
    ap.add_argument('--dry-run', action='store_true', help='show the changes without writing them')
    ap.add_argument('--keep-date', action='store_true', help="don't update the README's Last Updated date")
    args = ap.parse_args()

    current = read(VERSION_FILE).strip()
    if not VERSION_RE.match(current):
        fail('VERSION contains %r, expected X.Y or X.Y.Z' % current)
    if args.version:
        new = args.version.strip().lstrip('vV')
        if not VERSION_RE.match(new):
            fail('--version %r is not X.Y or X.Y.Z' % args.version)
    else:
        new = next_version(current)

    scene_text, old_label, new_label = update_scene(read(SCENE), new)
    readme_text, readme_changes = update_readme(
        read(README), new, None if args.keep_date else datetime.date.today())

    print('VERSION: %s -> %s' % (current, new))
    print('StockSlots.fire versionLabel: %s -> %s' % (old_label, new_label))
    for change in readme_changes:
        print(change)
    if args.dry_run:
        print('(dry run, nothing written)')
    else:
        write(VERSION_FILE, new + '\n')
        write(SCENE, scene_text)
        write(README, readme_text)
    print(new)


if __name__ == '__main__':
    main()
