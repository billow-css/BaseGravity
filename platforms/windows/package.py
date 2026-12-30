"""Package an already compiled x64 app and its WebView2 loader, without local assets."""
from pathlib import Path
import hashlib, json, struct, sys, zipfile

here = Path(__file__).resolve().parent
root = here.parents[1]
dist = root / 'dist'
src = Path(sys.argv[1]) if len(sys.argv) > 1 else here / 'target/release'
version = json.loads((root / 'runtime/manifest.json').read_bytes())['desktop']
binary = src / 'BaseGravity.exe'
dll = src / 'WebView2Loader.dll'
program = binary.read_bytes()
for image in (program, dll.read_bytes()) if b'webview2loader.dll' in program.lower() else (program,):
    pe = struct.unpack_from('<I', image, 60)[0]
    if image[:2] != b'MZ' or image[pe:pe+6] != b'PE\0\0\x64\x86':
        raise ValueError('Expected Windows x64 binary')
name = f'BaseGravity-Desktop-{version}-Windows-x64'
archive = dist / (name + '.zip')
with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    z.write(binary, name + '/BaseGravity.exe')
    if b'webview2loader.dll' in program.lower():
        z.write(dll, name + '/WebView2Loader.dll')
    for item in sorted((dist / 'Windows/licenses').iterdir()):
        if item.is_symlink() or item.suffix not in ('','.md','.txt'):
            raise ValueError('Unexpected notice')
        z.write(item, name + '/licenses/' + item.name)
    guide = (here / 'guide.txt').read_text(encoding='utf-8').replace('\n', '\r\n')
    z.writestr(name + '/使用说明.txt', guide.encode('utf-8-sig'))
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix('.zip.sha256').write_bytes(f'{digest}  {archive.name}\n'.encode())
print(archive, digest)
