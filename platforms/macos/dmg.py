"""Build a read-only drag-to-install DMG from the signed BaseGravity app."""
from pathlib import Path
from ds_store import DSStore
import hashlib, json, plistlib, shutil, subprocess, tempfile

dist = Path(__file__).resolve().parents[2] / 'dist'
app = dist / 'BaseGravity.app'
version = json.loads((dist.parent / 'runtime/manifest.json').read_bytes())['desktop']
info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
if version != info['CFBundleShortVersionString']:
    raise RuntimeError('Rebuild the app before creating the disk image')
output = dist / f'BaseGravity-Desktop-{version}-macOS-arm64.dmg'


def run(*args):
    subprocess.run(args, check=True)


run('codesign', '--verify', '--deep', '--strict', app)
with tempfile.TemporaryDirectory(dir=dist) as tmp:
    root = Path(tmp) / 'volume'
    root.mkdir()
    run('ditto', '--norsrc', app, root / app.name)
    (root / 'Applications').symlink_to('/Applications')
    shutil.copyfile(app / 'Contents/Resources/Gravity.icns', root / '.VolumeIcon.icns')
    run('SetFile', '-a', 'C', root)
    with DSStore.open(str(root / '.DS_Store'), 'w+') as store:
        store['.']['vSrn'] = ('long', 1)
        store['.']['icvl'] = ('type', b'icnv')
        store['.']['bwsp'] = dict(ShowStatusBar=False, ShowPathbar=False, ShowSidebar=False,
                                   ShowToolbar=False, ShowTabView=False, WindowBounds='{{240, 160}, {540, 290}}')
        store['.']['icvp'] = dict(viewOptionsVersion=1, backgroundType=0, iconSize=104., textSize=13.,
                                   arrangeBy='none', showIconPreview=True, showItemInfo=False,
                                   labelOnBottom=True, gridSpacing=98., gridOffsetX=0., gridOffsetY=0.,
                                   scrollPositionX=0., scrollPositionY=0.)
        store[app.name]['Iloc'] = (142, 129)
        store['Applications']['Iloc'] = (398, 129)
    image = Path(tmp) / 'BaseGravity.dmg'
    run('hdiutil', 'create', '-fs', 'HFS+', '-format', 'UDZO', '-volname', 'BaseGravity',
        '-srcfolder', root, '-imagekey', 'zlib-level=9', image)
    run('hdiutil', 'verify', image)
    image.replace(output)
digest = hashlib.sha256(output.read_bytes()).hexdigest()
output.with_suffix('.dmg.sha256').write_bytes(f'{digest}  {output.name}\n'.encode())
print(output.name, digest)
