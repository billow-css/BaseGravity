const { spawnSync } = require('node:child_process');
const path = require('node:path');

// Match the desktop signing tool. Some Windows installs only provide python3.
const windows = process.platform === 'win32';
const python = process.env.PYTHON || (windows ? 'python' : 'python3');
const args = ['-B', path.resolve(__dirname, '../../platforms/desktop/build.py'), 'workspace'];
const build = command => spawnSync(command, args, { stdio: 'inherit' });
let result = build(python);
if (windows && !process.env.PYTHON && (result.error?.code === 'ENOENT' || result.status === 9009)) {
  result = build('python3');
}
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
