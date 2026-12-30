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
DIST = ROOT / 'dist'
MANIFEST = 'runtime/manifest.json'
MEDIA = 'src/assets/interaction'
LOADERS_NOTICE = 'runtime/loaders/loaders.js.LEGAL.txt'
NOTICES = ('LICENSE', LOADERS_NOTICE, 'licenses/three.txt', 'licenses/earcut.txt',
           'licenses/world-runtime.txt', 'licenses/fflate.txt', MEDIA + '/README.md')
MEDIA_SOURCES = {'src/scene/character/petpet.js': MEDIA, 'desktop/petpet.js': 'desktop/petpet'}


def verify(manifest, read, legacy=False):
    for name, expected in manifest['sha256'].items():
        path = 'desktop/' + name if legacy else manifest['files'][name]
        if not re.fullmatch(r'(?:desktop|engine|runtime)/[\w/-]+\.(?:js|wasm)', path):
            raise ValueError(f'Unexpected kernel file: {path}')
        if sha256(read(path)).hexdigest() != expected:
            raise ValueError(f'Kernel checksum failed: {name}')


def release_files(tag):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', tag):
        raise ValueError('Expected a release tag')
    ref = 'refs/tags/' + tag
    # Select paths in the tag itself. Older releases predate runtime/manifest.json.
    legacy = not subprocess.check_output(['git', 'ls-tree', ref, '--', MANIFEST], cwd=ROOT)
    paths = (['desktop', 'hybrid', 'src/pmx.js', 'platforms/versions.json'] if legacy
             else ['src', 'engine', 'runtime', 'package.json'])
    archive = subprocess.check_output(['git', 'archive', '--format=tar', ref, '--',
                                       'index.html', 'LICENSE', 'licenses', *paths], cwd=ROOT)
    with tarfile.open(fileobj=BytesIO(archive)) as tar:
        timestamp = datetime.fromtimestamp(tar.getmember("index.html").mtime, timezone.utc)
        files = {f.name: tar.extractfile(f).read() for f in tar if f.isfile()}
    manifest = json.loads(files['platforms/versions.json' if legacy else MANIFEST])
    version = manifest['kernel']
    if not legacy and tag == f"workspace-b{manifest['build']}":
        app = json.loads(files['package.json'])['version']
        if not re.fullmatch(r'\d+\.\d+\.\d+', app):
            raise ValueError('Expected a stable workspace version')
        version = f"{app} · 构建 {manifest['build']} · 内核 {version}"
    elif not legacy and tag == 'v' + json.loads(files['package.json'])['version']:
        version = f"{tag} · {version}"
    elif tag != version.split()[0]:
        raise ValueError('Tag does not match application or kernel version')
    verify(manifest, files.__getitem__, legacy)
    return files, version, timestamp.timetuple()[:6]


def standalone(files):
    page = files['index.html'].decode()
    # Preserve each classic script's execution boundary, including the inline boot flag.
    def embed(match):
        name = match[1] or match[2]
        kind = 'style' if match[1] else 'script'
        code = files[name].decode()
        if re.search(r'</' + kind, code, re.I):
            raise ValueError(f'Cannot safely inline {name}')
        if name in MEDIA_SOURCES:
            for stem, count, ext, mime in [('pet', 10, 'gif', 'image/gif'), ('tap', 3, 'ogg', 'audio/ogg')]:
                base = MEDIA_SOURCES[name] + '/' + stem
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
    return result.encode()


def build(tag):
    files, version, timestamp = release_files(tag)
    legacy = MANIFEST not in files
    guide = Path(__file__).with_name('guide.txt').read_text(encoding='utf-8').replace('{version}', version)
    if not legacy:
        guide = guide.replace('点「保存」回到主世界', '点「保存资产」回到 Work')
    entries = {
        'BaseGravity.html': standalone(files),
        '使用说明.txt': guide.replace('\n', '\r\n').encode('utf-8-sig'),
        'licenses/LICENSE.txt': files['LICENSE'],
        'licenses/loaders.js.LEGAL.txt': files['desktop/loaders.js.LEGAL.txt' if legacy else LOADERS_NOTICE],
    }
    for name in ('earcut', 'fflate', 'three', 'world-runtime'):
        path = f'licenses/{name}.txt'
        entries[path] = files[path]
    credits = files['desktop/petpet/README.md' if legacy else MEDIA + '/README.md'].decode()
    notes = [re.sub(r'\((?:\.\./)+LICENSE\)', '(LICENSE.txt)', line)
             for line in credits.splitlines() if line.startswith('- ')]
    if len(notes) < 3 or 'Vendicated' not in notes[0] or 'Kenney' not in notes[1]:
        raise ValueError('Check media credits')
    entries['licenses/media.txt'] = '\n'.join(notes[:3]).encode()
    DIST.mkdir(exist_ok=True)
    label = json.loads(files['package.json'])['version'] if tag.startswith('workspace-b') else tag
    base = f'BaseGravity-{label}'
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
        sys.exit('Usage: python3 platforms/web/build.py TAG')
    build(sys.argv[1])
