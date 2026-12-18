from pathlib import Path
import subprocess as sp, plistlib, re, shutil, tempfile, json, hashlib
from icon import build_icon
here=Path(__file__).resolve().parent
root=here.parent.parent
dist=here.parent/'dist'
dist.mkdir(exist_ok=True)
versions=json.loads((here.parent/'versions.json').read_text())
for name,digest in versions['sha256'].items():
    if hashlib.sha256((root/'desktop'/name).read_bytes()).hexdigest()!=digest:
        raise ValueError(f"{name} does not match kernel {versions['kernel']}")
app=dist/'BaseGravity Preview.app'
with tempfile.TemporaryDirectory(dir=dist) as tmp:
    stage=Path(tmp)/app.name
    contents=stage/'Contents'
    exe=contents/'MacOS/BaseGravityPreview'
    exe.parent.mkdir(parents=True)
    sp.run(['swiftc','-parse-as-library','-target','arm64-apple-macosx14.0','-O',here/'main.swift','-o',exe],check=True)
    res=contents/'Resources'
    files=['index.html','desktop/solver.wasm','desktop/physics.wasm','desktop/loaders.js.LEGAL.txt']
    files+=re.findall('(?:src|href)="([^"]+)"',(root/'index.html').read_text())
    files+=[f'desktop/petpet/pet{i}.gif' for i in range(10)]
    files+=[f'desktop/petpet/tap{i}.ogg' for i in range(3)]
    for f in files:
        if Path(f).suffix not in {'.js','.css','.wasm','.html','.txt','.gif','.ogg'} or not (root/f).resolve().is_relative_to(root):
            raise ValueError(f)
        dest=res/'Web'/f
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(root/f,dest)
    shutil.copyfile(root/'LICENSE',res/'LICENSE')
    for license in ['earcut.txt','fflate.txt','three.txt','world-runtime.txt']:
        shutil.copyfile(root/'licenses'/license,res/license)
    shutil.copyfile(root/'desktop/petpet/README.md',res/'credits.md')
    build_icon(root,res)
    info=dict(CFBundleName='BaseGravity Preview',CFBundleExecutable=exe.name,CFBundleIdentifier='studio.basegravity.preview',
        CFBundleVersion=str(versions['build']),CFBundleShortVersionString=versions['desktop'],
        BaseGravityKernelVersion=versions['kernel'],LSMinimumSystemVersion='14.0',CFBundlePackageType='APPL',CFBundleIconFile='Gravity.icns',
        NSPrincipalClass='NSApplication',NSHighResolutionCapable=True)
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    sp.run(['codesign','--force','--sign','-',stage],check=True)
    sp.run(['codesign','--verify','--strict',stage],check=True)
    if app.exists(): app.rename(Path(tmp)/'previous.app')
    stage.rename(app)
print(app)

archive=dist/f"BaseGravity-Desktop-{versions['desktop']}-macOS-arm64.zip"
sp.run(['ditto','-c','-k','--norsrc','--keepParent',app,archive],check=True)
digest=hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix('.zip.sha256').write_text(f'{digest}  {archive.name}\n')
print(archive,digest)
