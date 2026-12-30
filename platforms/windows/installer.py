"""Build a per-user installer from the verified Windows application ZIP."""
from pathlib import Path
import hashlib, json, re, shutil, subprocess, sys, tempfile, zipfile

here = Path(__file__).resolve().parent
root = here.parents[1]
dist = root / 'dist'
version = json.loads((root / 'runtime/manifest.json').read_bytes())['desktop']
stem = f'BaseGravity-Desktop-{version}-Windows-x64'
app_zip = dist / (stem + '.zip')
output = dist / (stem + '-Setup.exe')
bootstrapper = Path(sys.argv[1])
# Re-check this pin when refreshing Microsoft's Evergreen bootstrapper.
expected = '8d44f412d5e751fa5b8c894c4454897f575a9be2872d6a50a50df41bf9639309'
if hashlib.sha256(bootstrapper.read_bytes()).hexdigest() != expected:
    raise ValueError('Verify the Microsoft bootstrapper and refresh its SHA-256 pin')
if hashlib.sha256(app_zip.read_bytes()).hexdigest() != app_zip.with_suffix('.zip.sha256').read_text().split()[0]:
    raise ValueError('Windows app archive changed')
with tempfile.TemporaryDirectory(dir=dist) as temp:
    stage = Path(temp)
    notices = []
    with zipfile.ZipFile(app_zip) as archive:
        for entry in archive.namelist():
            name = entry.removeprefix(stem + '/')
            if re.fullmatch(r'licenses/[a-zA-Z0-9][a-zA-Z0-9._-]*', name):
                notices.append(name.split('/')[1])
            elif name not in {'BaseGravity.exe', 'WebView2Loader.dll', '使用说明.txt'}:
                raise ValueError('Unexpected installer file: ' + name)
            dest = stage / name
            dest.parent.mkdir(exist_ok=True)
            dest.write_bytes(archive.read(entry))
    if b'/Users/' in (stage / 'BaseGravity.exe').read_bytes():
        raise ValueError('Rebuild with --remap-path-prefix to remove local paths')
    (stage/'remove-notices.nsh').write_text(''.join(f'Delete "$INSTDIR\\licenses\\{n}"\n' for n in notices))
    shutil.copyfile(dist/'icons/icon.ico', stage/'icon.ico')
    shutil.copyfile(bootstrapper, stage/'MicrosoftEdgeWebview2Setup.exe')
    shutil.copyfile(here/'installer.nsi', stage/'installer.nsi')
    flag = '/' if sys.platform == 'win32' else '-'
    subprocess.run(['makensis',flag+'INPUTCHARSET','UTF8',flag+'V3',flag+'DVERSION='+version,'installer.nsi'],
                   check=True, cwd=stage)
    (stage/output.name).replace(output)
digest = hashlib.sha256(output.read_bytes()).hexdigest()
output.with_suffix('.exe.sha256').write_bytes(f'{digest}  {output.name}\n'.encode())
print(output.name, digest)
