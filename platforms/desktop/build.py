"""Share an allowlisted workspace between WKWebView, Tauri and signed updates."""
from pathlib import Path
from hashlib import sha256
from importlib.util import spec_from_file_location, module_from_spec
import json, re, sys, shutil

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DIST = HERE.parent / 'dist'
sys.dont_write_bytecode = True
spec = spec_from_file_location('portable', HERE.parent / 'portable/build.py')
portable = module_from_spec(spec)
spec.loader.exec_module(portable)


def workspace():
    versions = json.loads((HERE.parent / 'versions.json').read_bytes())
    for name, digest in versions['sha256'].items():
        if sha256((ROOT / 'desktop' / name).read_bytes()).hexdigest() != digest:
            raise ValueError(f'Kernel checksum failed: {name}')
    page = (ROOT / 'index.html').read_bytes()
    paths = re.findall(r'(?:href|src)="([^"]+)"', page.decode())
    if not all(re.fullmatch(r'(?:desktop|hybrid|src)/[\w/-]+\.(?:css|js)', p) for p in paths):
        raise ValueError('Unexpected web dependency')
    paths += [f'desktop/petpet/pet{i}.gif' for i in range(10)]
    paths += [f'desktop/petpet/tap{i}.ogg' for i in range(3)]
    files = {p: (ROOT / p).read_bytes() for p in paths}
    files['index.html'] = page
    files['LICENSE'] = (ROOT / 'LICENSE').read_bytes()
    html = portable.standalone(files)
    DIST.mkdir(exist_ok=True)
    (DIST / 'workspace.html').write_bytes(html)
    return versions, html.decode()


def build(platform, target):
    versions, html = workspace()
    target.mkdir(parents=True, exist_ok=True)
    allowed = {'index.html','bundle.js','update.js','boot.js','controls.js','desktop.css','licenses'}
    if any(p.name not in allowed or p.is_symlink() for p in target.iterdir()):
        raise ValueError('Unexpected file in desktop distribution directory')
    config = {key: versions[key] for key in ('desktop','build','kernel')}
    config.update(html=html, platform=platform, publicKey=json.loads((HERE / 'public-key.json').read_bytes()))
    (target / 'bundle.js').write_text('window.BGBundle=' + json.dumps(config, ensure_ascii=True) + ';', encoding='utf8')
    for name in ('index.html','update.js','boot.js','controls.js','desktop.css'):
        shutil.copyfile(HERE / name, target / name)
    copy_licenses(target / 'licenses')
    return versions


def copy_licenses(credits):
    credits.mkdir(exist_ok=True)
    notices = ('LICENSE','licenses/apache-2.0.txt','desktop/loaders.js.LEGAL.txt','licenses/three.txt','licenses/earcut.txt',
               'licenses/world-runtime.txt','licenses/fflate.txt','desktop/petpet/README.md')
    if any(p.name not in {Path(name).name for name in notices} or p.is_symlink() for p in credits.iterdir()):
        raise ValueError('Unexpected license directory entry')
    for name in notices:
        dest = credits / Path(name).name
        if name == 'desktop/petpet/README.md':
            text = (ROOT / name).read_text(encoding='utf-8')
            dest.write_text(text.replace('(../../licenses/apache-2.0.txt)', '(apache-2.0.txt)'), encoding='utf-8')
        else:
            shutil.copyfile(ROOT / name, dest)


if __name__ == '__main__':
    if sys.argv[1:] == ['windows']:
        from PIL import Image
        sys.path.insert(0, str(HERE.parent / 'macos'))
        from icon import build_icon
        icons = DIST / 'icons'
        icons.mkdir(parents=True, exist_ok=True)
        build_icon(ROOT, icons)
        with Image.open(icons/'Gravity.icns') as icon:
            icon.save(icons/'icon.ico', sizes=[(n,n) for n in (16,32,48,64,128,256)])
        versions = build('windows', DIST/'Windows')
        cargo = (HERE.parent/'windows/Cargo.toml').read_text()
        if f'version = "{versions["desktop"]}"' not in cargo:
            raise ValueError('Windows shell version mismatch')
    elif sys.argv[1:] == ['workspace']:
        workspace()
    else:
        sys.exit('Expected windows or workspace')
