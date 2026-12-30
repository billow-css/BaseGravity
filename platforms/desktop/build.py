"""Share an allowlisted workspace between WKWebView, Tauri and signed updates."""
from pathlib import Path
from importlib.util import spec_from_file_location, module_from_spec
import json, re, sys, shutil

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DIST = ROOT / 'dist'
sys.dont_write_bytecode = True
spec = spec_from_file_location('portable', HERE.parent / 'web/build.py')
portable = module_from_spec(spec)
spec.loader.exec_module(portable)
NOTICES = portable.NOTICES


def workspace(write=True):
    versions = json.loads((ROOT / portable.MANIFEST).read_bytes())
    portable.verify(versions, lambda name: (ROOT / name).read_bytes())
    page = (ROOT / 'index.html').read_bytes()
    paths = re.findall(r'(?:href|src)="([^"]+)"', page.decode())
    if not all(re.fullmatch(r'(?:src|engine|runtime)/[\w/-]+\.(?:css|js)', p) for p in paths):
        raise ValueError('Unexpected web dependency')
    paths += [f'{portable.MEDIA}/pet{i}.gif' for i in range(10)]
    paths += [f'{portable.MEDIA}/tap{i}.ogg' for i in range(3)]
    files = {p: (ROOT / p).read_bytes() for p in paths}
    files['index.html'] = page
    html = portable.standalone(files)
    if write:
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
    config['workspace'] = json.loads((ROOT / 'package.json').read_bytes())['version']
    config.update(html=html, platform=platform, publicKey=json.loads((HERE / 'public-key.json').read_bytes()))
    (target / 'bundle.js').write_text('window.BGBundle=' + json.dumps(config, ensure_ascii=True) + ';', encoding='utf8')
    for name in ('index.html','update.js','boot.js','controls.js','desktop.css'):
        shutil.copyfile(HERE / name, target / name)
    credits = target / 'licenses'
    credits.mkdir(exist_ok=True)
    if any(p.name not in {Path(name).name for name in NOTICES} or p.is_symlink() for p in credits.iterdir()):
        raise ValueError('Unexpected license directory entry')
    for name in NOTICES:
        shutil.copyfile(ROOT / name, credits / Path(name).name)
    return versions


if __name__ == '__main__':
    if sys.argv[1:] in (['windows'], ['fedora']):
        platform = sys.argv[1]
        from PIL import Image
        sys.path.insert(0, str(HERE.parent / 'macos'))
        from icon import build_icon
        icons = DIST / 'icons'
        icons.mkdir(parents=True, exist_ok=True)
        build_icon(ROOT, icons)
        with Image.open(icons/'Gravity.icns') as icon:
            if platform == 'fedora':
                icon.convert('RGBA').resize((512, 512), Image.Resampling.NEAREST).save(icons/'Gravity.png')
            else:
                icon.save(icons/'icon.ico', sizes=[(n,n) for n in (16,32,48,64,128,256)])
        versions = build(platform, DIST/platform.capitalize())
        cargo = (HERE.parent/'windows/Cargo.toml').read_text()
        if f'version = "{versions["desktop"]}"' not in cargo:
            raise ValueError(f'{platform.capitalize()} shell version mismatch')
    elif sys.argv[1:] == ['workspace']:
        workspace()
    else:
        sys.exit('Expected windows, fedora or workspace')
