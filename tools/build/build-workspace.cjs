const { spawnSync } = require('node:child_process');
const path = require('node:path');

const args = ['-B', path.resolve(__dirname, '../../platforms/desktop/build.py'), 'workspace'];

function buildWorkspace(platform, python, run = spawnSync) {
  const candidates = python ? [python] : platform === 'win32' ? ['python', 'python3'] : ['python3'];
  for (const command of candidates) {
    const probe = run(command, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (probe.error && probe.error.code !== 'ENOENT') throw probe.error;
    if (probe.status !== 0) continue;
    // Python 2 prints its version on stderr. The portable builder uses f-strings.
    const version = /^Python (\d+)\.(\d+)/m.exec(`${probe.stdout}\n${probe.stderr}`);
    if (!version || Number(version[1]) !== 3 || Number(version[2]) < 6) continue;

    // Once the interpreter is known to work, report the actual build result.
    const result = run(command, args, { stdio: 'inherit', windowsHide: true });
    if (result.error) throw result.error;
    return result.status ?? 1;
  }
  throw Error(`需要 Python 3.6 或更高版本。请检查 ${candidates.join('、')} 或设置 PYTHON。`);
}

if (require.main === module) process.exitCode = buildWorkspace(process.platform, process.env.PYTHON);
module.exports = { buildWorkspace };
