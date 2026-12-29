"use strict";
// touch: functions share the classic-script application scope.
function makeRightTouch() {
  const slider = $("rightPower"),
    key = "pmx-studio-right-power";
  let strength = 1;
  if (slider) {
    try {
      const saved = Number(localStorage.getItem(key));
      if (saved >= 20 && saved <= 200) slider.value = saved;
    } catch {}
    const readPower = () => {
      strength = clamp(Number(slider.value), 20, 200) / 100;
      $("rightPowerOut").textContent = slider.value + "%";
    };
    readPower();
    slider.oninput = () => {
      readPower();
      try {
        localStorage.setItem(key, slider.value);
      } catch {}
    };
  }
  let p = null;
  const delay = 220;
  function stop() {
    if (!p) return;
    const old = p;
    p = null;
    if (old.carry?.sidePress) old.carry.sidePress = old.carry.sideTap = null;
    if (old.surface.hook?.stroke) {
      old.surface.end();
      settling = 0.85;
    }
    if (old.relative) old.reset();
    dirty = true;
  }
  function trace(x, y) {
    const dir = ray(x, y),
      scene = window.castScene;
    const { hit, owner } = scene
      ? scene.trace(cam.eye, dir)
      : { hit: sim.surface.pick(cam.eye, dir) };
    return { hit, owner, dir };
  }
  function start(e, x, y, reset) {
    if (
      e.button !== 2 ||
      e.altKey ||
      e.defaultPrevented ||
      !cam ||
      !sim ||
      drag ||
      pointer ||
      jawDrag ||
      fingerDrag ||
      seeking ||
      orbit ||
      !$("holdMenu").hidden ||
      e.target?.closest?.("button") ||
      (carry && (!carry.attached || carry.lowering))
    )
      return false;
    cam = camera();
    const { hit, owner, dir } = trace(x, y);
    if (!hit || (carry && owner && owner.r !== sim)) return false;
    if (owner && !carry) window.castScene.activate(owner);
    if (sim.statue) return false;
    stop();
    handAt = null;
    mouthHover = null;
    if (sideTouchReady()) beginSidePress(hit, null, sim.hands?.pick(hit));
    p = {
      surface: sim.surface,
      carry,
      player,
      hit,
      dir,
      x,
      y,
      relative: !!reset,
      reset,
      depth: hit.d,
      eye: cam.eye.slice(),
      last: dir,
      shear: [0, 0, 0],
      swipe: false,
      began: Date.now(),
      sample: 0,
      moved: false,
    };
    e.preventDefault();
    dirty = true;
    return true;
  }
  function move(x, y) {
    if (!p) return;
    p.x = x;
    p.y = y;
    p.moved = true;
    dirty = true;
  }
  function valid() {
    return (
      p &&
      p.surface === sim?.surface &&
      carry === p.carry &&
      player === p.player &&
      !drag &&
      !pointer &&
      !jawDrag &&
      !fingerDrag &&
      !seeking &&
      $("holdMenu").hidden
    );
  }
  function tick() {
    if (!p) return;
    if (!valid()) return stop();
    const time = Date.now();
    if (!p.moved && time - p.sample < 32) return;
    cam = camera();
    if (p.relative) {
      p.x = stage.clientWidth / 2;
      p.y = stage.clientHeight / 2;
    }
    const dir = ray(p.x, p.y);
    // Sample on a constant-depth plane to exclude motion of the model itself.
    const delta = add(sub(cam.eye, p.eye), mul(sub(dir, p.last), p.depth));
    if (len(delta) > 0.035) p.swipe = true;
    if (!p.swipe && time - p.began < delay) return;
    p.eye = cam.eye.slice();
    p.last = dir;
    const { hit, owner } = trace(p.x, p.y),
      s = p.surface;
    const same = hit && (!owner || owner.r === sim);
    const connected =
      same && p.depth !== null && Math.abs(hit.d - p.depth) < 0.18;
    // A slow stroke may travel across several regions in small increments
    // without tripping the single-sample swipe threshold.
    if (p.carry?.sidePress) {
      p.travel = (p.travel || 0) + len(delta);
      if (!connected || p.travel > 0.04) p.carry.sidePress = p.carry.sideTap = null;
    }
    if (!connected) {
      if (s.hook?.stroke) {
        s.end();
        settling = 0.85;
      }
      p.shear = [0, 0, 0];
      p.depth = null;
    }
    if (same) {
      if (s.hook) s.slide(hit);
      else s.start(hit);
      s.hook.stroke = true;
      s.hook.pressureScale = strength * (len(delta) > 0.0005 ? 0.52 : 0.32);
      if (connected && len(delta) > 0.00001) {
        const result = s.stroke(hit, p.shear, delta, strength);
        p.shear = result.stored;
        if (result.pushed && !running) mode(true);
      }
      p.depth = hit.d;
    }
    p.moved = false;
    p.sample = time;
    dirty = true;
  }
  function finish(e) {
    if (!p || e.button !== 2) return;
    if (valid() && p.moved) tick();
    const tap = valid() && !p.swipe && Date.now() - p.began < delay;
    const old = p;
    if (valid() && !p.swipe) finishSidePress();
    stop();
    if (tap) sim.action?.touch(old.hit.p);
    if (tap && old.surface.nudge(old.hit, old.dir, strength) && !running)
      mode(true);
  }
  window.addEventListener("pointerup", finish, true);
  window.addEventListener("mouseup", finish, true);
  window.addEventListener("pointercancel", stop, true);
  return {
    start,
    move,
    finish,
    stop,
    tick,
    get held() {
      return !!p;
    },
    get relative() {
      return !!p?.relative;
    },
  };
}

function nudgeAtReticle() {
  if (
    !player ||
    !cam ||
    !sim ||
    carry ||
    drag ||
    orbit ||
    pointer ||
    jawDrag ||
    fingerDrag ||
    seeking ||
    !$("holdMenu").hidden ||
    rightTouch.held
  )
    return;
  cam = camera();
  const dir = cam.forwardV,
    scene = window.castScene;
  const hit = scene ? scene.pick(cam.eye, dir) : sim.surface.pick(cam.eye, dir);
  if (!hit || sim.statue || !sim.surface.nudge(hit, dir)) return;
  sim.action?.touch(hit.p);
  if (!running) mode(true);
  dirty = true;
}
