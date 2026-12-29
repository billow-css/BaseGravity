"""Build an offline iPad workspace. Private presets are strictly opt-in."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE.parent/'desktop'), str(HERE.parent/'macos')]
from build import workspace
from icon import build_icon


def presets(source, web):
    if not source:
        return []
    modules = ('<script data-module="src/assets.js">const assets=',
               '<script data-module="src/dragon.js">const dragonAssets=')
    data = {}
    with source.open(encoding='utf-8') as f:
        for line in f:
            for i, marker in enumerate(modules):
                if line.startswith(marker):
                    data[i] = json.loads(line[len(marker):line.index(';</script>')])
    result = []
    for i in range(len(modules)):
        item = data[i]
        binary = base64.b64decode(item['pmx'], validate=True)
        if binary[:4] != b'PMX ':
            raise ValueError('Invalid PMX')
        pos = 9 + binary[8]
        size = int.from_bytes(binary[pos:pos+4], 'little')
        title = binary[pos+4:pos+4+size].decode('utf-8' if binary[9] else 'utf-16-le')
        content = json.dumps(item, ensure_ascii=True, separators=(',', ':'))
        result.append(dict(title=title, key=hashlib.sha256(content.encode()).hexdigest()))
        (web / f'preset{i}.js').write_text('window.padSource=JSON.parse(' + json.dumps(content) + ');')
    return result


def icon(tmp, output):
    icons = output/'Assets.xcassets/AppIcon.appiconset'
    icons.mkdir(parents=True)
    build_icon(ROOT, tmp)
    with Image.open(tmp/'Gravity.icns') as source:
        logo = source.convert('RGBA').resize((812,812), Image.Resampling.LANCZOS)
        result = Image.new('RGB',(1024,1024),'#172135')
        result.paste(logo,(106,106),logo)
        result.save(icons/'Icon.png')
    info = dict(author='xcode',version=1)
    entry = dict(filename='Icon.png',idiom='universal',platform='ios',size='1024x1024')
    (icons/'Contents.json').write_text(json.dumps(dict(images=[entry],info=info)))
    (icons.parent/'Contents.json').write_text(json.dumps(dict(info=info)))


def prepare(source):
    versions, html = workspace(write=False)
    target = HERE/'Generated'
    if target.is_symlink() or (target.exists() and any(
            p.name not in {'Assets.xcassets','Web','.DS_Store'} for p in target.iterdir())):
        raise RuntimeError('Unexpected Generated directory')
    with tempfile.TemporaryDirectory(dir=HERE) as output:
        tmp = Path(output)
        web = tmp/'Generated/Web'
        web.mkdir(parents=True)
        icon(tmp,tmp/'Generated')
        cards = presets(source,web)
        title = json.dumps(cards, ensure_ascii=True).replace('<',r'\u003c')
        html = html.replace('initial-scale=1"', 'initial-scale=1,maximum-scale=1,viewport-fit=cover"')
        html = html.replace('</head>', f'''<link rel="stylesheet" href="pad.css">
<script>
window.pad={{direct:true, maxDpr:1.5, dolly(){{}}, interrupt(){{}}, presets:{title}}};
window.padErrors=[];
if (window.verifyPad) {{
  addEventListener('error', e=>padErrors.push(String(e.message)+' @'+e.lineno));
  addEventListener('unhandledrejection', e=>padErrors.push(String(e.reason)));
}}
</script></head>''',1)
        scripts = ['files.js','controls.js','gestures.js','verification.js']
        for filename in ['pad.css',*scripts]:
            shutil.copyfile(HERE/filename, web/filename)
        includes = '\n'.join(f'<script src="{s}"></script>' for s in scripts)
        html = html.replace('</body>',includes+'\n</body>')
        (web/'index.html').write_text(html,encoding='utf-8')
        (web/'licenses').mkdir()
        for path in ('LICENSE','desktop/loaders.js.LEGAL.txt','licenses/three.txt','licenses/earcut.txt',
                     'licenses/world-runtime.txt','licenses/fflate.txt','desktop/petpet/README.md'):
            shutil.copyfile(ROOT/path,web/'licenses'/Path(path).name)
        if target.exists():
            target.rename(tmp/'previous')
        try:
            (tmp/'Generated').rename(target)
        except OSError:
            if (tmp/'previous').exists():
                (tmp/'previous').rename(target)
            raise
    print('Offline workspace ready, kernel', versions['kernel'], 'presets', len(cards))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--personal',type=Path,help='Read the two local packs from your previous Studio.html')
    prepare(parser.parse_args().personal)
