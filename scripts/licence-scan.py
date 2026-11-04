"""Counts the licences of every installed npm package and lists ones that need a look.

Usage: python3 scripts/licence-scan.py   (from the repo root, after npm ci)
See docs/legal/14-open-source-licences.md.
"""
import collections
import glob
import json

OK = ['MIT', 'Apache', 'BSD', 'ISC', '0BSD', 'CC0', 'Unlicense', 'BlueOak', 'Python-2.0', 'CC-BY', 'WTFPL', 'Zlib']
direct = set(json.load(open('package.json')).get('dependencies', {}))


def licence_of(d):
    lic = d.get('license')
    if lic is None and isinstance(d.get('licenses'), list) and d['licenses']:
        first = d['licenses'][0]
        lic = first.get('type') if isinstance(first, dict) else first
    if isinstance(lic, dict):
        lic = lic.get('type')
    return lic or 'UNKNOWN'


counts, review, seen = collections.Counter(), [], set()
for path in glob.glob('node_modules/**/package.json', recursive=True):
    try:
        d = json.load(open(path))
    except Exception:
        continue
    name, version = d.get('name'), d.get('version')
    if not name or not version or not path.endswith(f'node_modules/{name}/package.json') or (name, version) in seen:
        continue
    seen.add((name, version))
    lic = licence_of(d)
    counts[lic] += 1
    if not any(x in lic for x in OK):
        review.append((name, version, lic, 'direct' if name in direct else 'transitive'))

print('packages:', len(seen))
for lic, n in counts.most_common():
    print(f'{n:5d}  {lic}')
print('needs a look:')
for row in sorted(review):
    print('  ', *row)
