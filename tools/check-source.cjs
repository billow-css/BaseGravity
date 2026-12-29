// Keep first-party source modules small; dependencies and binary assets are excluded.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const extensions = new Set(['.js', '.cjs', '.mjs', '.cpp', '.cc', '.h', '.hpp', '.css', '.html', '.swift', '.py', '.rs']);

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name === 'node_modules') return [];
    if (entry.isDirectory() && file === path.join(root, 'sdk', 'dist')) return [];
    if (entry.isDirectory() && file === path.join(root, 'platforms', 'ipad', 'Generated')) return [];
    if (entry.isDirectory()) return ['target', 'gen'].includes(entry.name) && dir === path.join(root, 'platforms', 'windows') ? [] : sourceFiles(file);
    return entry.isFile() && extensions.has(path.extname(file)) ? [file] : [];
  });
}

function check() {
  const files = ['sdk', 'platforms/macos', 'platforms/ipad', 'platforms/desktop', 'platforms/portable', 'platforms/windows', 'desktop', 'hybrid', 'kernel', 'tools', 'src', 'tests']
    .flatMap(dir => sourceFiles(path.join(root, dir)));
  files.push(path.join(root, 'index.html'));
  const failures = files.flatMap(file => {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n').length - Number(text.endsWith('\n'));
    return lines > 500 ? [`${path.relative(root, file)}: ${lines} lines`] : [];
  });
  if (failures.length) throw new Error('Source files exceed 500 lines:\n' + failures.join('\n'));
  return files.length;
}

if (require.main === module) console.log(`Source size check passed (${check()} files, limit 500 lines).`);
module.exports = { check, sourceFiles };
