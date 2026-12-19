const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { readSource } = require('../tools/source-files.cjs');
const { parse, rig, surface } = require('../kernel/tools/source.cjs');
const root = path.resolve(__dirname, '..');

test('classic-script entry loads definitions before application initialization', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(files).size, files.length);
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
  // Parse one shared lexical scope to catch duplicate const/let declarations.
  const programs = files.map(file => fs.readFileSync(path.join(root, file), 'utf8'));
  assert.doesNotThrow(() => parse(programs.join('\n')));
  const start = files.indexOf('hybrid/app.js');
  const functions = new Set();
  for (const file of files.filter(file => file.startsWith('hybrid/app/') && files.indexOf(file) < start)) {
    for (const statement of parse(fs.readFileSync(path.join(root, file), 'utf8')).body) {
      if (statement.type === 'ExpressionStatement' && statement.directive === 'use strict') continue;
      assert.equal(statement.type, 'FunctionDeclaration', file);
      assert.ok(!functions.has(statement.id.name), statement.id.name);
      functions.add(statement.id.name);
    }
  }
  for (const name of ['camera', 'loadModel', 'tick', 'makeRightTouch', 'updateControls']) {
    assert.ok(functions.has(name), name);
  }
  assert.ok(start < files.indexOf('hybrid/app/input.js'));
  assert.ok(files.indexOf('hybrid/app/input.js') < files.indexOf('hybrid/app/start.js'));
  for (const file of ['desktop/park/pov.js', 'desktop/park/context.js', 'desktop/park/timeline.js', 'desktop/park/workspace.js']) {
    assert.ok(files.indexOf(file) < files.indexOf('desktop/park.js'));
  }
  for (const file of ['desktop/liver/parts.js', 'desktop/liver/tree.js', 'desktop/liver/inspector.js']) {
    assert.ok(files.indexOf(file) < files.indexOf('desktop/liver.js'));
  }
});

test('solver includes preserve closure state and reject cycles', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmx-includes-'));
  try {
    const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
    write('entry.js', 'function counter(){let value=0;\n// #include "step.js"\nreturn step}\nreturn counter;');
    write('step.js', 'function step(){return ++value}\n');
    const factory = new Function(readSource(path.join(dir, 'entry.js')))();
    const a = factory(), b = factory();
    assert.equal(a(), 1); assert.equal(a(), 2); assert.equal(b(), 1);
    write('step.js', '// #include "entry.js"\n');
    assert.throws(() => readSource(path.join(dir, 'entry.js')), /Circular source include/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  for (const source of [rig, surface]) {
    assert.ok(!source.includes('// #include'));
    assert.doesNotThrow(() => parse(source));
  }
});

function liverModules() {
  const nodes = new Map();
  const element = () => ({
    children: [], hidden: false, scrollTop: 0,
    append(...items) { this.children.push(...items); },
    prepend(...items) { this.children.unshift(...items); },
    replaceChildren(...items) { this.children = items; },
    querySelector() { return null; }, querySelectorAll() { return []; },
  });
  const env = {
    document: { createElement: element },
    $: id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); },
    lvIcon: () => element(),
  };
  const source = ['parts', 'tree', 'inspector'].map(name =>
    fs.readFileSync(path.join(root, 'desktop/liver', name + '.js'), 'utf8')).join('\n');
  vm.createContext(env);
  vm.runInContext(source, env);
  let inspected = 0, recorded = 0;
  const state = {
    draft: null, selected: new Set([1]), meshSelection: new Set(), tab: 0, meshTab: 3,
    session: { namedParts: [], accessories: [], hiddenAccessories: new Set(), model: { mats: [] } },
    search: { value: '' }, scope: null, playing: false, redraw: false,
    panel: element(), list: element(), settings: element(), params: element(),
    createBar: element(), tabs: element(), play: element(), step: element(),
    showHint() {}, renderParts() {}, updateCaption() {}, reflect() {}, historyUI() {},
    inspect() { inspected++; }, record() { recorded++; },
  };
  Object.assign(state, env.createLiverParts(state), env.createLiverTree(state));
  // Part navigation is tested separately from DOM tree rendering.
  state.renderParts = () => {};
  return { state, env, element, inspections: () => inspected, records: () => recorded };
}

test('Liver modules share current selection, drafts and replacements without losing edits', () => {
  const { state, records } = liverModules();
  state.selected = new Set([3, 4]);
  state.startPart();
  assert.ok(state.draft.part);
  assert.deepEqual([...state.selected], [3, 4]);
  state.draft.name = '双耳';
  assert.equal(state.finishDraft(), true);
  assert.equal(state.draft, null);
  assert.equal(records(), 1);
  assert.equal(state.session.namedParts[0].name, '双耳');
  assert.deepEqual([...state.session.namedParts[0].ids], [3, 4]);
  const part = state.session.namedParts[0];
  state.startPart(part);
  assert.equal(state.draftChanged(), false);
  state.choose([4], true);
  assert.deepEqual([...state.selected], [3]);
  assert.equal(state.draftChanged(), true);
  state.draft.name = '左耳';
  assert.equal(state.finishPart(), true);
  assert.equal(state.session.namedParts.length, 1);
  assert.deepEqual([...state.session.namedParts[0].ids], [3]);
});

test('Liver inspector reads a replaced selection and dispatches part or mesh editing', () => {
  const { state, env } = liverModules();
  state.reflect = () => {};
  const { inspect } = env.createLiverInspector(state);
  let partEdits = 0, meshEdits = 0;
  state.win = { classList: { remove() {} }, querySelector() {} };
  state.partEditor = () => partEdits++;
  state.inspectMesh = () => meshEdits++;
  state.selected = new Set();
  state.draft = { part: true };
  inspect();
  assert.equal(partEdits, 1);
  assert.equal(state.play.disabled, true);
  state.draft = null;
  state.tab = state.meshTab;
  inspect();
  assert.equal(meshEdits, 1);
  assert.equal(state.params.hidden, true);
  state.tab = 0;
  state.session.r = { limits: [] };
  inspect();
  assert.equal(state.params.hidden, false);
  assert.equal(state.settings.children[0].textContent, '角色默认值');
});
