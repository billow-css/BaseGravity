"use strict";
// grab: functions share the classic-script application scope.
function lockParts(a, b) {
  for (const arm of palmPins.keys())
    if ([a, b].some((q) => q === arm.c || q === arm.d)) palmPins.delete(arm);
  if (carry) {
    carry = null;
    playerUI();
  }
  sim.pose.freeze(a);
  if (b) sim.pose.freeze(b);
  release();
  updateState();
  dirty = true;
  msg("已锁定 · 再次拖动可单独解锁", 1300);
}

function grabContact(p, x, y) {
  const a = p.a;
  startGrab(
    {
      a,
      x: p.x0,
      y: p.y0,
      z: p.cam.project(a.p)[2],
      start: a.p.slice(),
      cam: p.cam,
      lever: p.lever,
      hitDepth: p.contact.hit.d,
    },
    x,
    y,
  );
  const previous = p.cam.move(p.sampleX - p.x0, p.sampleY - p.y0, drag.z);
  sim.surface.bindGrab(drag, p.contact, add(drag.start, previous));
}

function startGrab(d, x, y) {
  if (sim.statue) sim.pose.thaw();
  else if (!d.cloth && sim.pose.fixed.has(d.a)) sim.pose.thaw(d.a);
  drag = d;
  d.px = x;
  d.py = y;
  if (player && !carry && window.povMouse?.active) {
    const distance = Math.max(0.05, d.hitDepth || d.z);
    d.crosshair = {
      distance,
      bias: sub(d.start, add(d.cam.eye, mul(d.cam.forwardV, distance))),
    };
  }
  d.offset = d.cam.move(x - d.x, y - d.y, d.z);
  updateGrip();
  mode(true);
  if (held.has(turnCode)) rotateGrab();
}

function rotateGrab() {
  if (!drag || drag.arms || drag.cloth || drag.turning) return;
  sim.pose.begin(drag, cam);
  drag.turning = true;
  drag.turnX = drag.px;
  drag.turnY = drag.py;
  stage.style.cursor = "move";
  updateState();
  dirty = true;
}

function stopRotation() {
  if (!drag?.turning) return;
  // Rebase translation without replaying mouse travel used for rotation.
  drag.x += drag.px - drag.turnX;
  drag.y += drag.py - drag.turnY;
  drag.turning = false;
  stage.style.cursor = "grabbing";
  updateState();
  dirty = true;
}

function mode(on) {
  running = on;
  if (on) sim.wake();
  dirty = true;
  debt = 0;
  updateState();
  $("dot").style.background = on ? "#18b289" : "#385df1";
  if ($("play")) $("play").textContent = on ? "Ⅱ　暂停" : now ? "▶　继续" : "▶　播放";
}

function center() {
  if (sim.ball) return sim.top.p.slice();
  let root = sim.origin(),
    pt = mid(root, sim.top.p);
  return [pt[0], Math.max(0.44, root[1] + 0.1), pt[2]];
}

function resetCamera() {
  const pov = player;
  home();
  cam = camera();
  if (pov && desktopMode) enterPlayer();
}

function home() {
  endFlight();
  yaw = 0.27;
  pitch = 0.145;
  zoom = 1;
  focus = center();
  pan = [0, 0, 0];
  dirty = true;
  if (window.castScene?.multi) window.castScene.frame();
}

function reset() {
  if (!sim) return;
  rightTouch.stop();
  window.petHand?.stop();
  palmPins.clear();
  if (desktopMode) detachActorView();
  else if (flightEye) home();
  now = 0;
  drag = orbit = pointer = jawDrag = fingerDrag = mouthHover = null;
  settling = 0;
  mode(false);
  if (window.castScene?.multi) window.castScene.reset();
  else {
    sim.reset(+$("height").value);
    sim.surface.reset();
    if (!desktopMode) {
      focus = center();
      pan = [0, 0, 0];
    }
  }
}

function play() {
  if (!sim) return;

  if (!running && !now && !sim.ball && !sim.drive?.enabled)
    sim.push([0.21, 0, 0.83]);
  mode(!running);
}

function push() {
  if (!sim) return;
  let a = Math.random() * Math.PI * 2;
  sim.push(
    [
      [Math.cos(a) * 2, 1.35, Math.sin(a) * 2],
      [0, 1, 2.4],
      [0, 1, -2.4],
      [-2.4, 1, 0],
      [2.4, 1, 0],
      [0.35, 4.6, 0.2],
    ][$("direction").selectedIndex],
  );
  mode(true);
}
