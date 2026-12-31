const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read, kernel } = require('../fixtures/kernel.cjs');
const fixture = require('../fixtures/pmx-fixture.cjs');

// Install the browser dispatcher without a WebSocket. The transport is tested
// separately in packages/mcp, including schema defaults and authentication.
function workspace() {
  function actor(title, x) {
    return { title, model: { presets: new Map([['jawOpen', []], ['wink', []]]) },
      r: { extensions: {}, limits: [], pose: { fixed: new Set() }, trunk: {}, origin: () => [x, 0, 0] } };
  }
  const main = actor('main', 1), temp = actor('preview', 2);
  const work = {
    scene: { actors: [main, actor('other', 3)], props: [{}] }, live: () => main,
    actorName: a => a.title, file: 'draft.js', scripts: new Map([['draft.js', 'private']]),
    host: {}, library: { select: { value: 'live' }, names: () => ['work.vmd'] }
  };
  const studio = { preview: {
    actor: temp, time: 2 / 120, running: false, tab: '表情', expression: { id: 1, intensity: 40 },
    canvas: { width: 320, height: 480 }, draw() { this.painted = true },
    setExpression(id, intensity) { return { id, intensity } }
  } };
  const env = vm.createContext({
    player: false, loading: false, now: 42, running: true, sim: main.r, window: { studio },
    nerveArms: { arms: () => [] }, nerveMotion: { available: () => ['jaw'] },
    document: { createElement: () => ({
      getContext: () => ({ drawImage(source) { assert.equal(source, studio.preview.canvas) } }),
      toDataURL: () => 'data:image/jpeg;base64,abc'
    }) }
  });
  vm.runInContext(read('engine/animation/expression/expressions') + '\n' + read('src/app/mcp/mcp'), env);
  let dispatch;
  env.mountMCP = fn => { dispatch = fn };
  const mcp = env.installWorkMCP(work);
  const grants = {};
  return { env, studio, grants, main, mcp, call: (name, args = {}) => dispatch(name, args, grants) };
}

test('MCP cancels a pending Work step if Explore opens before the last frame arrives', async () => {
  const { env, grants, mcp, call } = workspace();
  grants.control = grants.shared = true;
  Object.assign(env, { drag: null, pointer: null, fingerDrag: null, jawDrag: null, carry: null,
    performance, setInterval, clearInterval, mode(on) { env.running = on } });
  const pending = call('simulation', { action: 'step', steps: 1 });
  env.player = true;
  mcp.stepRequest.advance(1);
  await assert.rejects(pending, /中断/);
  assert.equal(mcp.stepRequest, null);
  assert.equal(env.running, false);
});

test('MCP keeps Work controls and scripts out of Explore and revokes access without reconnecting', async () => {
  const { env, studio, grants, call, main } = workspace();
  const work = await call('scene_read');
  assert.equal(work.workspace, 'work');
  assert.equal((await call('script_read')).source, 'private');
  assert(!work.tools.includes('simulation'));
  await assert.rejects(call('simulation'), /仅允许读取/);
  grants.control = true;
  env.player = true;
  await assert.rejects(call('scene_read'), /允许读取/);
  grants.shared = true;
  const pov = await call('scene_read');
  assert.equal(pov.workspace, 'explore');
  assert.deepEqual([...pov.tools].sort(), ['actor_read', 'expression_list', 'scene_read', 'viewport_capture']);
  assert(!('file' in pov || 'files' in pov || 'motions' in pov || 'environment' in pov));
  assert.equal((await call('actor_read', { actor: 1 })).name, 'other');
  main.shapes = ['wink'];
  const page = await call('expression_list', { offset: 1, limit: 1 });
  assert.equal(page.total, 2);
  assert.equal(page.items[0].selected, true);
  assert.equal(page.items[0].id, 1);
  for (const tool of ['script_read', 'event_log', 'nerve_api', 'actor_select', 'script_run', 'simulation']) {
    await assert.rejects(call(tool), /仅适用于 Work/);
  }
  await assert.rejects(call('expression_preview'), /打开 Liver/);
  grants.shared = false;
  await assert.rejects(call('actor_read'), /允许读取/);
  env.player = false;
  assert((await call('scene_read')).tools.includes('simulation'));
  studio.busy = true;
  await assert.rejects(call('scene_read'), /载入/);
});

test('MCP uses the independent Liver clock, actor and canvas, even when entered from Explore', async () => {
  const { env, studio, grants, call } = workspace();
  env.player = studio.busy = studio.editing = true;
  grants.control = true;
  await assert.rejects(call('scene_read'), /允许读取/);
  grants.shared = true;
  const scene = await call('scene_read');
  assert.equal(scene.workspace, 'liver');
  assert.equal(scene.actors.length, 1);
  assert.equal(scene.actors[0].name, 'preview');
  assert(!('files' in scene || 'props' in scene));
  assert(!scene.tools.includes('expression_preview'));
  const actor = await call('actor_read');
  assert.equal(actor.actor, 0);
  assert.equal(actor.position[0], 2);
  assert.equal(actor.time, 2 / 120);
  await assert.rejects(call('actor_read', { actor: 1 }), /0 号/);
  const { frame } = await call('viewport_capture', { width: 160 });
  assert(studio.preview.painted);
  assert.equal(frame.height, 240);
  assert.equal(frame.time, actor.time);
  assert.equal(frame.preview.intensity, 40);
  assert(!('file' in frame));
  await assert.rejects(call('expression_preview'), /允许 Liver/);
  grants.control = false;
  grants.expressions = true;
  assert((await call('scene_read')).tools.includes('expression_preview'));
  assert.equal((await call('expression_preview', { id: 1, intensity: 0 })).intensity, 0);
  await assert.rejects(call('script_write'), /仅适用于 Work/);
  grants.shared = false;
  await assert.rejects(call('expression_preview'), /允许读取/);
  grants.shared = true;
  studio.preview = null;
  await assert.rejects(call('viewport_capture'), /尚未准备好/);
  env.loading = true;
  await assert.rejects(call('scene_read'), /载入/);
});

function previewTree() {
  const element = () => ({
    children: [], dataset: {}, classList: { remove() {} },
    append(...items) { this.children.push(...items) },
    setAttribute(key, value) { this[key] = String(value) },
    closest() { return null }, scrollIntoView() {}
  });
  const api = new Function('document', '$', [
    kernel(), read('engine/formats/pmx/pmx'), read('engine/animation/expression/expressions'),
    read('src/liver/tree'), read('src/liver/preview'),
    'return {parsePMX,rig,hybridSurface,createLiverTree,inspectExpression,liverExpressionList,liverInspection}'
  ].join('\n'))({ createElement: element }, () => ({ disabled: false, value: 'fixture' }));
  const model = api.parsePMX(fixture(1, 1, 0, 2, [
    ['jawOpen', 3, 1, 1, [0, -.02, 0]], ['tooFar', 3, 1, 1, [0, 2, 0]]
  ]), true);
  const r = api.rig(model), surface = r.surface = api.hybridSurface(model, r, []);
  r.reset(0); surface.reset();
  const session = { model, r, favorites: [], faceBindings: [] };
  const state = {
    session, tab: 0, panel: {}, search: {}, rows: model.expressionCatalog.map(expression => ({ expression })),
    tabButtons: { 4: { click() { state.tab = 4 } } },
    inspect() { state.settings = element(); api.inspectExpression(state, state.inspect) }
  };
  const tree = api.createLiverTree(state);
  state.button = tree.button;
  function search(query) {
    state.rows = [];
    state.list = element();
    api.liverExpressionList(state, tree.button, query);
  }
  const win = { open: true, classList: { contains: () => false }, querySelector: () => null };
  const inspect = () => api.liverInspection({ win, session, tab: state.tab, previewExpression: tree.previewExpression });
  return { tree, state, session, surface, search, inspect, entry: name => model.expressionCatalog.find(m => m.name === name) };
}

test('Liver previews use the inspector and original PMX ids without changing favorites or bindings', () => {
  const { tree, state, surface, session, entry: find } = previewTree();
  const entry = find('jawOpen');
  assert.throws(() => tree.previewExpression(-1, 10), /没有此表情/);
  assert.throws(() => tree.previewExpression(entry.id, 101), /预览强度/);
  assert.equal(state.tab, 0);
  tree.previewExpression(entry.id, 75);
  assert.equal(state.tab, 4);
  assert.equal(surface.presetName, entry.key);
  assert.equal(session.intensity, 75);
  const peak = () => Math.max(...surface.out.map(Math.abs));
  const full = peak();
  assert(full > 0);
  tree.previewExpression(entry.id, 25);
  assert(Math.abs(peak() * 3 - full) < 1e-5);
  tree.previewExpression(entry.id, 0);
  assert.equal(surface.presetName, '');
  assert.deepEqual(session.favorites, []);
  assert.deepEqual(session.faceBindings, []);
});

test('A rejected PMX preset resets the slider, percentage, session and deformation together', () => {
  const { tree, state, surface, session, entry, inspect } = previewTree();
  tree.previewExpression(entry('jawOpen').id, 40);
  assert.throws(() => inspect().setExpression(entry('tooFar').id, 75), /位移/);
  const [output, slider] = state.settings.children.find(el => el.textContent === '预览强度').children;
  function cleared() {
    assert.equal(Number(slider.value), 0);
    assert.equal(output.textContent, '0%');
    assert.equal(session.intensity, 0);
    assert.equal(surface.presetName, '');
    assert.deepEqual(inspect().expression, { id: entry('tooFar').id, intensity: 0 });
  }
  cleared();
  slider.value = '100';
  slider.oninput();
  cleared();
  tree.previewExpression(entry('jawOpen').id, 25);
  assert.equal(session.intensity, 25);
  assert.equal(surface.presetName, entry('jawOpen').key);
});

test('GLB-style presets stay selected by id across search, clear and inspector refresh', () => {
  const { tree, state, session, search, entry } = previewTree();
  const jaw = entry('jawOpen');
  // GLB/VRM have a preset map but no persistent PMX catalog.
  session.model = { presets: new Map([['jawOpen', session.model.presets.get(jaw.key)], ['other', []]]) };
  search('');
  tree.previewExpression(0, 75);
  for (const query of ['jaw', '']) {
    search(query);
    assert.notEqual(state.rows[0].expression, session.expression);
    assert.equal(state.rows[0].row['aria-selected'], 'true');
    assert.equal(state.list.children[0].open, true);
    tree.reflect();
    assert.deepEqual(state.rows.filter(item => item.row['aria-selected'] === 'true').map(item => item.expression.id), [0]);
  }
});
