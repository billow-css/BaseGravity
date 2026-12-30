const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = read('index.html');
let html = '';
vm.runInNewContext(read('src/ui/components/shell.js'), {
  document: { body: { insertAdjacentHTML(_position, markup) { html = markup; } } },
});
const buttonIds = [...html.matchAll(/<button\b[^>]*\bid="([^"]+)"/g)].map(m => m[1]);

function appWithout(removed) {
  const nodes = new Map(), listeners = new Map();
  for (const match of html.matchAll(/<([\w-]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const [, tag, attrs, id] = match;
    if (removed.has(id)) continue;
    const attributes = new Map();
    const node = {
      tagName: tag.toUpperCase(), children: [], options: [], files: [],
      value: attrs.match(/\bvalue="([^"]*)"/)?.[1] ?? '50',
      checked: /\bchecked\b/.test(attrs), hidden: /\bhidden\b/.test(attrs),
      style: {}, dataset: {}, textContent: '',
      setAttribute(key, value) { attributes.set(key, value); },
      getAttribute(key) { return attributes.get(key); },
      addEventListener() {}, getContext() { return {}; },
      querySelector() { return null; }, replaceChildren() {}, focus() {},
      click() { this.clicks = (this.clicks || 0) + 1; this.onclick?.(); },
    };
    nodes.set(id, node);
  }
  const rig = {
    ball: true, statue: false, pose: { locks: new Set() },
    surface: { settings: {}, reset() {} },
    wake() { this.wakes = (this.wakes || 0) + 1; },
    tune() {}, reset() {}, push() {},
  };
  const {joints:jointCalibration,neck:neckLimits}=require('../../engine/animation/motion/calibration.cjs');
  const env = {jointCalibration,neckLimits,
    document: {
      getElementById: id => nodes.get(id) || null,
      querySelector: () => ({ textContent: '' }), addEventListener() {},
    },
    window: {
      pmxPlay: true,
      addEventListener(type, callback) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(callback);
      },
    },
    localStorage: { getItem: () => null }, setTimeout: () => 0, clearTimeout() {},
    ResizeObserver: class { observe() {} },
    requestAnimationFrame() {}, renderer: () => ({}), tick() {},
    activeGripResponse: () => ({}), viewportFPS: () => ({}),
    makeRightTouch: () => ({ stop() {} }), fixtureRig: rig,
    console: { error() {} },
  };
  vm.createContext(env);
  for (const file of ['engine/renderer/webgl/math.js', 'engine/animation/motion/motion.js',
    'src/app/events/actions.js', 'src/explore/interaction/carry.js', 'src/app/events/controls.js',
    'src/app/state/parameters.js', 'src/explore/interaction/grab.js', 'src/app/state/inspection.js',
    'src/scene/library/import.js', 'src/app/bootstrap/app.js', 'src/app/events/input.js']) {
    vm.runInContext(read(file), env, { filename: file });
  }
  // Replace rendering/model construction only; use real initialization and UI updates.
  vm.runInContext(`showBall = () => {
    sim = fixtureRig; mode(false); playerUI();
    describe({name: 'fixture', nv: 0}, sim, [], 0, null); driveUI();
  };`, env);
  vm.runInContext(read('src/app/bootstrap/start.js'), env, { filename: 'src/app/bootstrap/start.js' });
  return { env, nodes, rig, listeners, run: code => vm.runInContext(code, env) };
}

test('Mac viewport consumes printable repeats once per press without taking editor or system keys', () => {
  const { env, nodes, listeners, run } = appWithout(new Set());
  env.window.BGBundle = { platform: 'macos' };
  run('let flights=0; player=true; cam={}; beginFlight=()=>flights++; canLead=()=>false');
  function key(code, options={}) {
    const e = { code, target:nodes.get('stage'), defaultPrevented:false,
      preventDefault(){this.defaultPrevented=true}, ...options };
    for (const fn of listeners.get('keydown')) fn(e);
    return e.defaultPrevented;
  }
  for (const code of ['KeyW','KeyA','KeyS','KeyD','Space','KeyE','KeyF','KeyG','KeyH','KeyX']) {
    assert.ok(key(code), code);
    assert.ok(key(code, {repeat:true}), code);
  }
  assert.equal(run('flights'), 4);
  assert.equal(run('held.has("KeyW")'), true);
  for (const fn of listeners.get('keyup')) fn({code:'KeyW'});
  assert.equal(run('held.has("KeyW")'), false);
  for (const options of [{target:{tagName:'TEXTAREA'}}, {target:{isContentEditable:true}},
    {metaKey:true},{ctrlKey:true},{altKey:true},{isComposing:true},{keyCode:229}])
    assert.equal(key('KeyW', options), false);
  assert.equal(run('flights'), 4);
  assert.equal(key('Tab'), false);
  assert.equal(key('KeyX', {key:'Dead'}), false);
  run('player=false');
  assert.ok(key('KeyX'));
  delete env.window.BGBundle;
  assert.equal(key('KeyX'), false);
});

test('each runtime shell action button can be removed without breaking initialization', () => {
  for (const id of buttonIds) {
    const { nodes } = appWithout(new Set([id]));
    assert.match(nodes.get('state').textContent, /就绪/, id);
  }
});

test('retired desktop keys stay inert while menu playback and file input still work', async () => {
  const { nodes, rig, listeners, run } = appWithout(new Set(buttonIds));
  assert.equal(nodes.get('state').textContent.includes('就绪'), true);
  const press = (code, target = nodes.get('stage')) => {
    const key = { code, target, preventDefault() {} };
    for (const callback of listeners.get('keydown')) callback(key);
  };
  rig.pose.locks.add('hand');
  for (const key of ['KeyK', 'KeyR', 'KeyV', 'KeyZ', 'KeyP', 'Slash']) press(key);
  assert.equal(run('running || player'), false);
  assert.equal(rig.pose.locks.size, 1);
  for (const id of ['height', 'activeRag', 'direction']) {
    press('KeyE', nodes.get(id));
    press('Space', nodes.get(id));
  }
  assert.equal(run('held.size'), 0);
  press('KeyE');
  assert.equal(run('held.has("KeyE")'), true);
  run('runAppAction("play")');
  assert.equal(run('running'), true);
  assert.equal(rig.wakes, 1);
  run('runAppAction("play")');
  assert.equal(run('running'), false);
  run('runAppAction("single"); runAppAction("folder")');
  assert.equal(nodes.get('files').clicks, 1);
  assert.equal(nodes.get('dir').clicks, 1);
  // Failed imports must also clear loading without requiring the deleted status button.
  await run('loadModel({name:"invalid.pmx", arrayBuffer:async()=>{throw Error("invalid fixture")}})');
  assert.equal(run('loading'), false);
  assert.match(nodes.get('msg').textContent, /载入失败/);
});

test('buttons still dispatch and VMD synchronization tolerates missing action buttons', () => {
  const { nodes, rig, run } = appWithout(new Set());
  assert.equal(nodes.has('play'), false);
  run('runAppAction("play")');
  assert.equal(run('running'), true);
  run('runAppAction("play")');
  assert.equal(run('running'), false);
  for (const id of ['vmdLoad', 'vmdPlay', 'vmdClear']) nodes.delete(id);
  rig.action = { gaze: true, response: true, clip: {
    duration: 2, time: .5, loop: true, weight: .8, name: 'fixture.vmd', playing: true,
  } };
  run('const refreshMotion = mountMotionPanel(); refreshMotion()');
  assert.equal(nodes.get('vmdOptions').hidden, false);
  assert.equal(nodes.get('vmdTitle').textContent, 'fixture.vmd');
  nodes.get('gaze').onchange({ target: { checked: false } });
  assert.equal(rig.action.gaze, false);
});

test('motion panel can override a pending start and step on VMD and physics clocks', () => {
  const { nodes, rig, run } = appWithout(new Set());
  const clip = { duration: 14.5, time: 0, playing: true, loop: false, weight: .8, layer: { waiting: true } };
  rig.action = { clip };
  run('mountMotionPanel()');
  const slider = nodes.get('vmdTime');
  slider.oninput({ target: { value: '5.705' } });
  assert.equal(clip.time, 5.705);
  assert.ok(!clip.playing && !clip.layer.waiting);
  assert.equal(run('running'), false);
  const step = (key, shiftKey) => slider.onkeydown({ key, shiftKey, preventDefault() {}, stopPropagation() {} });
  step('ArrowRight', true);
  assert.equal(clip.time, 686 / 120);
  step('ArrowLeft', false);
  assert.equal(clip.time, 171 / 30);
  clip.time = 0;
  step('ArrowLeft', true);
  assert.equal(clip.time, 0);
  rig.drive = {enabled:false};
  nodes.get('vmdPlay').click();
  assert.equal(clip.playing, true);
  assert.equal(run('running'), false);
  run('mode(true)');
  nodes.get('vmdPlay').click();
  assert.equal(clip.playing, false);
  assert.equal(run('running'), true);
});

test('index contains no legacy layout and mounts the shell before application initialization', () => {
  assert.doesNotMatch(index, /<(?:button|main|aside|canvas|style)\b/);
  assert.ok(index.indexOf('src/ui/components/shell.js') < index.indexOf('src/app/bootstrap/app.js'));
  for (const id of ['stage', 'world', 'overlay', 'files', 'dir', 'grav'])
    assert.match(html, new RegExp('id="' + id + '"'));
  for (const id of ['ball', 'single', 'folder', 'play', 'push', 'reset', 'playerToggle', 'home'])
    assert.doesNotMatch(html, new RegExp('<button[^>]*id="' + id + '"'));
});
