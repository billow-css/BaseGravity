"""Build a self-contained browser release from a tagged Git tree, never the working copy."""
from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / 'platforms' / 'dist'


def release_files(tag):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', tag):
        raise ValueError('Expected a release tag')
    archive = subprocess.check_output([
        'git', 'archive', '--format=tar', 'refs/tags/' + tag, '--',
        'index.html', 'desktop', 'hybrid', 'src/pmx.js',
        'platforms/versions.json', 'LICENSE', 'licenses',
    ], cwd=ROOT)
    with tarfile.open(fileobj=BytesIO(archive)) as tar:
        timestamp = datetime.fromtimestamp(tar.getmember("index.html").mtime, timezone.utc)
        files = {f.name: tar.extractfile(f).read() for f in tar if f.isfile()}
    manifest = json.loads(files['platforms/versions.json'])
    if manifest['kernel'].split()[0] != tag:
        raise ValueError('Tag does not match kernel manifest')
    for name, expected in manifest['sha256'].items():
        if sha256(files['desktop/' + name]).hexdigest() != expected:
            raise ValueError(f'Kernel checksum failed: {name}')
    return files, manifest['kernel'], timestamp.timetuple()[:6]


def standalone(files):
    page = files['index.html'].decode()
    # Preserve each classic script's execution boundary, including the inline boot flag.
    def embed(match):
        name = match[1] or match[2]
        kind = 'style' if match[1] else 'script'
        code = files[name].decode()
        if re.search(r'</' + kind, code, re.I):
            raise ValueError(f'Cannot safely inline {name}')
        if name == 'desktop/petpet.js':
            for stem, count, ext, mime in [('pet', 10, 'gif', 'image/gif'), ('tap', 3, 'ogg', 'audio/ogg')]:
                base = 'desktop/petpet/' + stem
                expression = f"'{base}'+i+'.{ext}'"
                if code.count(expression) != 1:
                    raise ValueError(f'Check media path: {base}')
                urls = [f'data:{mime};base64,' + b64encode(files[f'{base}{i}.{ext}']).decode()
                        for i in range(count)]
                code = code.replace(expression, json.dumps(urls) + '[i]')
            code = '// Portable build: media paths replaced with embedded data URLs.\n' + code
        return f'<{kind}>\n{code}\n</{kind}>'

    pattern = r'<link rel="stylesheet" href="([\w./-]+\.css)">|<script src="([\w./-]+\.js)"></script>'
    if re.search(r'<(?:script|link)\b[^>]*(?:src|href)=', re.sub(pattern, '', page)):
        raise ValueError('Unrecognized external dependency in index.html')
    result = re.sub(pattern, embed, page)
    if result.count('<script>') != page.count('<script') or result.count('<style>') != page.count('<link'):
        raise ValueError('Incomplete page')
    # Workspace updates travel as a single page. Keep the full notice with the code.
    # Rebuilding an older Apache-licensed tag must still reproduce its original page.
    if b'LicenseRef-MITNC-1.0' in files['LICENSE']:
        notice = files['LICENSE'].decode('utf-8')
        if '--' in notice or '</head>' not in result:
            raise ValueError('Cannot safely embed the license')
        result = result.replace('</head>', '<!--\n' + notice + '-->\n</head>', 1)
    return result.encode()


def build(tag):
    files, version, timestamp = release_files(tag)
    guide = Path(__file__).with_name('guide.txt').read_text(encoding='utf-8').replace('{version}', version)
    entries = {
        'BaseGravity.html': standalone(files),
        '使用说明.txt': guide.replace('\n', '\r\n').encode('utf-8-sig'),
        'licenses/LICENSE.txt': files['LICENSE'],
        'licenses/loaders.js.LEGAL.txt': files['desktop/loaders.js.LEGAL.txt'],
    }
    for name in ('earcut', 'fflate', 'three', 'world-runtime'):
        path = f'licenses/{name}.txt'
        entries[path] = files[path]
    credits = files['desktop/petpet/README.md'].decode()
    if '(../../licenses/apache-2.0.txt)' in credits:
        entries['licenses/apache-2.0.txt'] = files['licenses/apache-2.0.txt']
        credits = credits.replace('(../../licenses/apache-2.0.txt)', '(apache-2.0.txt)')
    notes = [line.replace('(../../LICENSE)', '(LICENSE.txt)') for line in credits.splitlines() if line.startswith('- ')]
    if len(notes) < 3 or 'Vendicated' not in notes[0] or 'Kenney' not in notes[1]:
        raise ValueError('Check media credits')
    entries['licenses/media.txt'] = '\n'.join(notes[:3]).encode()
    DIST.mkdir(exist_ok=True)
    base = f'BaseGravity-{tag}'
    output = DIST / (base + '.zip')
    # Fixed metadata makes repeated builds byte-identical with the same zlib.
    with zipfile.ZipFile(output, 'w') as z:
        for name, data in entries.items():
            entry = zipfile.ZipInfo(base + '/' + name, timestamp)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    digest = sha256(output.read_bytes()).hexdigest()
    output.with_suffix('.zip.sha256').write_bytes(f'{digest}  {output.name}\n'.encode())
    print(output, digest)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 platforms/portable/build.py TAG')
    build(sys.argv[1])
