"""Build a Fedora RPM from the release Tauri executable and public assets."""
from hashlib import sha256
from pathlib import Path
import json
import re
import shutil
import subprocess
import sys
import tempfile

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DIST = ROOT / 'dist'
sys.path.insert(0, str(HERE.parent / 'desktop'))
from build import NOTICES


def stage(source, binary):
    with binary.open('rb') as f:
        header = f.read(64)
    if (header[:7] != b'\x7fELF\x02\x01\x01' or header[16:18] not in (b'\x02\0', b'\x03\0')
            or header[18:20] != b'\x3e\0'):
        raise ValueError('Expected a Linux x86_64 executable')
    icon = DIST / 'icons/Gravity.png'
    with Image.open(icon) as image:
        if image.format != 'PNG' or image.size != (512, 512):
            raise ValueError('Expected a 512px PNG launcher icon')
        image.verify()
    credits = source / 'licenses'
    credits.mkdir(parents=True)
    for relative in NOTICES:
        notice = DIST / 'Fedora/licenses' / Path(relative).name
        if notice.is_symlink() or notice.read_bytes() != (ROOT / relative).read_bytes():
            raise ValueError(f'Unexpected license notice: {notice.name}')
        shutil.copyfile(notice, credits / notice.name)
    shutil.copyfile(binary, source / 'BaseGravity')
    shutil.copyfile(icon, source / icon.name)
    launcher = HERE / 'studio.basegravity.desktop.desktop'
    shutil.copyfile(launcher, source / launcher.name)


def package(binary):
    version = json.loads((ROOT / 'runtime/manifest.json').read_bytes())['desktop']
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError('Invalid desktop version')
    output = DIST / f'BaseGravity-Desktop-{version}-Fedora-x86_64.rpm'
    with tempfile.TemporaryDirectory() as temp:
        top = Path(temp)
        stage(top / 'SOURCES', binary)
        subprocess.run(['rpmbuild', '-bb', '--define', f'_topdir {top}',
                        '--define', f'desktop_version {version}', HERE / 'basegravity.spec'], check=True)
        rpm, = (top / 'RPMS/x86_64').glob('*.rpm')
        subprocess.run(['rpm', '-K', '--nosignature', rpm], check=True)
        info = subprocess.check_output(['rpm', '-qp', '--qf', '%{NAME} %{VERSION} %{ARCH}', rpm], text=True)
        if info != f'basegravity {version} x86_64':
            raise ValueError(f'Unexpected RPM metadata: {info}')
        deps = subprocess.check_output(['rpm', '-qp', '--requires', rpm], text=True)
        if 'libwebkit2gtk-4.1.so' not in deps:
            raise ValueError('Missing WebKitGTK runtime dependency')
        shutil.copyfile(rpm, output)
    digest = sha256(output.read_bytes()).hexdigest()
    output.with_suffix('.rpm.sha256').write_bytes(f'{digest}  {output.name}\n'.encode())
    print(output.name, digest)


if __name__ == '__main__':
    if len(sys.argv) > 2:
        sys.exit('Usage: python3 -B platforms/fedora/package.py [path/to/BaseGravity]')
    package(Path(sys.argv[1]) if len(sys.argv) == 2 else HERE.parent / 'windows/target/release/BaseGravity')
