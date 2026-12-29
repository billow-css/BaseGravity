from pathlib import Path
import subprocess as sp, plistlib, tempfile, hashlib, importlib.util, sys
from icon import build_icon
here=Path(__file__).resolve().parent
root=here.parent.parent
mcp='--mcp' in sys.argv[1:]
dist=root/'local/mcp-macos' if mcp else here.parent/'dist'
dist.mkdir(parents=True,exist_ok=True)
spec=importlib.util.spec_from_file_location('desktop_build',here.parent/'desktop/build.py')
desktop=importlib.util.module_from_spec(spec)
spec.loader.exec_module(desktop)
app=dist/'BaseGravity.app'
with tempfile.TemporaryDirectory(dir=dist) as tmp:
    stage=Path(tmp)/app.name
    contents=stage/'Contents'
    exe=contents/'MacOS/BaseGravity'
    exe.parent.mkdir(parents=True)
    sp.run(['swiftc','-parse-as-library','-target','arm64-apple-macosx14.0','-O',here/'main.swift',here/'Toolbar.swift',here/'Bridge.swift',here/'ExploreWindow.swift',here/'MCP.swift','-o',exe],check=True)
    res=contents/'Resources'
    versions=desktop.build('macos',res/'Web')
    build_icon(root,res)
    if mcp:
        sp.run([root/'node_modules/.bin/esbuild',root/'tools/mcp/server.mjs','--platform=node',
                '--bundle','--format=cjs','--target=node22','--legal-comments=eof',
                '--outfile='+str(res/'mcp.cjs')],check=True)
    info=dict(CFBundleName='BaseGravity',CFBundleExecutable=exe.name,CFBundleIdentifier='studio.basegravity.preview',
        CFBundleVersion=str(versions['build']),CFBundleShortVersionString=versions['desktop'],
        BaseGravityKernelVersion=versions['kernel'],LSMinimumSystemVersion='14.0',CFBundlePackageType='APPL',CFBundleIconFile='Gravity.icns',
        NSPrincipalClass='NSApplication',NSHighResolutionCapable=True)
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    sp.run(['codesign','--force','--sign','-',stage],check=True)
    sp.run(['codesign','--verify','--strict',stage],check=True)
    if app.exists(): app.rename(Path(tmp)/'previous.app')
    stage.rename(app)
print(app)
if mcp: sys.exit(0)

archive=dist/f"BaseGravity-Desktop-{versions['desktop']}-macOS-arm64.zip"
sp.run(['ditto','-c','-k','--norsrc','--keepParent',app,archive],check=True)
digest=hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix('.zip.sha256').write_text(f'{digest}  {archive.name}\n')
print(archive,digest)
