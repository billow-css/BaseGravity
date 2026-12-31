const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildWorkspace } = require('../../tools/build/build-workspace.cjs');

function interpreter(versions, buildStatus = 0) {
  const probes = [], builds = [];
  function run(command, args) {
    if (args[0] === '--version') {
      probes.push(command);
      return versions[command] ?? { status: null, error: { code: 'ENOENT' } };
    }
    assert.equal(args[0], '-B');
    assert.match(args[1], /platforms[\\/]desktop[\\/]build\.py$/);
    assert.equal(args[2], 'workspace');
    builds.push(command);
    return { status: buildStatus };
  }
  return { probes, builds, run };
}

const current = { status: 0, stdout: 'Python 3.12.10\r\n' };
const old = { status: 0, stderr: 'Python 2.7.18\n' };

test('Windows skips missing, placeholder and outdated python commands before building', () => {
  for (const python of [undefined, { status: 9009 }, old, { status: 0, stdout: 'Python 3.5.10' }]) {
    const { run, probes, builds } = interpreter({ python, python3: current });
    assert.equal(buildWorkspace('win32', '', run), 0);
    assert.deepEqual(probes, ['python', 'python3']);
    assert.deepEqual(builds, ['python3']);
  }
});

test('A real workspace build failure is not retried with another interpreter', () => {
  const { run, probes, builds } = interpreter({ python: current, python3: current }, 7);
  assert.equal(buildWorkspace('win32', '', run), 7);
  assert.deepEqual(probes, ['python']);
  assert.deepEqual(builds, ['python']);
});

test('PYTHON is authoritative and a missing compatible interpreter stops the build', () => {
  const custom = 'C:\\Program Files\\Python\\python.exe';
  const { run, probes, builds } = interpreter({ [custom]: old, python: current, python3: current });
  assert.throws(() => buildWorkspace('win32', custom, run), /Python 3\.6/);
  assert.deepEqual(probes, [custom]);
  assert.deepEqual(builds, []);
  assert.throws(() => buildWorkspace('win32', '', interpreter({ python: old }).run), /PYTHON/);
});

test('Other platforms use python3 unless an explicit interpreter is configured', () => {
  const { run, builds } = interpreter({ python3: current, '/opt/python': current });
  assert.equal(buildWorkspace('linux', '', run), 0);
  assert.equal(buildWorkspace('darwin', '/opt/python', run), 0);
  assert.deepEqual(builds, ['python3', '/opt/python']);
});
