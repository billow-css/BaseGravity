// Expand solver source fragments inside their owning lexical scope.
const fs = require('node:fs');
const path = require('node:path');

function readSource(file, ancestors = []) {
  const resolved = path.resolve(file);
  if (ancestors.includes(resolved)) {
    throw new Error('Circular source include: ' + [...ancestors, resolved].join(' -> '));
  }
  return fs.readFileSync(resolved, 'utf8').replace(
    /^[ \t]*\/\/ #include "([^"]+)"\r?\n/gm,
    (_, name) => readSource(path.resolve(path.dirname(resolved), name), [...ancestors, resolved]),
  );
}

module.exports = { readSource };
