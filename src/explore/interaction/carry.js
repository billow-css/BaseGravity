"use strict";
// carry: functions share the classic-script application scope.
function sideTouchReady() {
  const v = carry?.view;
  return player && running && carry?.attached && carry.lying && !carry.lowering &&
    carry.allowWrap && sim.drive?.enabled && sim.drive.strength > 0 &&
    sim.action?.response && !sim.pose.fixed.size &&
    v && v.turn * carry.tilt >= 1.36 && Math.abs(v.rollSpeed) <= 0.16;
}

// Keep a press local to this roll. Use the original surface attachment:
// another limb may cross the cursor while the player is holding still.
function beginSidePress(hit, contact, digit) {
  if (!sideTouchReady() || seeking || drag) return;
  const s = contact?.s || sim.surface.support(hit);
  const hand = digit?.hand || contact?.palm?.weights.keys().next().value?.hand;
  const point = hand || s.weights.reduce((a, b) => a[1] > b[1] ? a : b)[0];
  const arms = sim.limits.filter(l => !l.isLeg);
  const owns = l => [l.a, l.b, l.c, l.d].includes(point);
  const arm = arms.findIndex(owns);
  let kind;
  if (s.head || point === sim.top) kind = "head";
  else if (arm >= 0) {
    const l = arms[arm];
    // A glove or a model without finger bones can have only a wrist
    // binding. Include the distal part of that segment on either face.
    if (digit) kind = "finger";
    else if (point === l.d || (point === l.c &&
      dot(sub(hit.p, l.c.p), unit(sub(l.d.p, l.c.p))) > 0.012)) kind = "palm";
    else kind = point === l.a ? "shoulder" : "arm";
  } else if (sim.limits.some(l => l.isLeg && owns(l))) kind = "leg";
  if (!kind) {
    carry.sideTap = null;
    return;
  }
  if (digit || contact?.palm)
    sim.hands?.tap?.(digit, contact?.palm, sim.surface.settings?.pressure ?? 1);
  carry.sidePress = { kind, arm: arm < 0 ? undefined : arm, tilt: carry.tilt, began: Date.now() };
}

function finishSidePress(grab) {
  const press = carry?.sidePress;
  if (!press) return;
  const lastTap = carry.sideTap;
  carry.sidePress = carry.sideTap = null;
  if (!sideTouchReady() || press.tilt !== carry.tilt || seeking || fingerDrag || jawDrag ||
      (pointer && !sim.surface.hook)) return;
  let { kind, arm, tilt } = press;
  if (grab) {
    if (grab.pair || grab.arms || grab.rotation) return;
    const arms = sim.limits.filter(l => !l.isLeg);
    arm = arms.findIndex(l => grab.a === l.c || grab.a === l.d);
    if (arm < 0 || palmPins.has(arms[arm])) return;
    // The shoulder is relative to the reclining player, independent of
    // where they are looking. Never convert a face pin into a placement.
    const v = carry.view;
    const shoulder = add(sub(v.eye, mul(v.up, 0.29)), mul(v.right, v.right[1] > 0 ? 0.16 : -0.16));
    if (len(sub(arms[arm].d.p, shoulder)) > 0.16 ||
        len(sub(grab.a.p, grab.start)) < 0.055) return;
    kind = "place";
  }
  const ended = Date.now(), held = ended - press.began >= 350;
  const repeat = !held && kind !== "place" && lastTap?.kind === kind &&
    lastTap.arm === arm && lastTap.tilt === tilt && ended - lastTap.ended <= 550;
  if (!held && kind !== "place") carry.sideTap = { kind, arm, tilt, ended };
  carry.sideCue = { kind, arm, time: carry.age, tilt, held, repeat };
}

function attachPalms() {
  if (!player || !drag || !sim.outsideEye) return;
  const view = camera();
  for (const d of [drag, drag.pair]) {
    if (!d || d.detached) continue;
    const arm = sim.limits.find(
      (l) => !l.isLeg && (l.d === d.a || l.c === d.a),
    );
    if (!arm || palmPins.has(arm) || sim.pose.fixed.has(arm.d)) continue;
    const v = sub(arm.d.p, view.eye),
      r = sim.cameraRadius + arm.d.radius;
    if (dot(v, view.forwardV) < 0.15 || len(v) > r + (drag.arms ? 0.065 : 0.03))
      continue;
    const n = mul(unit(v), r);
    const local = [view.rightV, view.upV, view.forwardV].map((axis) =>
      dot(n, axis),
    );
    palmPins.set(arm, { a: arm.d, local, strain: 0 });
    msg("手掌已连接 · 拖离可解除", 1250);
  }
}

function palmTargets(dt) {
  if (!palmPins.size) return;
  const view = camera();
  for (const [arm, pin] of palmPins) {
    if (
      !player ||
      sim.pose.fixed.has(arm.c) ||
      sim.pose.fixed.has(arm.d) ||
      drag?.arms?.includes(arm)
    ) {
      palmPins.delete(arm);
      continue;
    }
    const [x, y, z] = pin.local;
    const p = add(
      view.eye,
      add(mul(view.forwardV, z), add(mul(view.rightV, x), mul(view.upV, y))),
    );
    const reach = arm.l1 + arm.l2 + arm.tip.end.length;
    const pull = [drag, drag?.pair].find(
      (d) => d && (d.a === arm.d || d.a === arm.c),
    );
    const away = pull && len(sub(pull.target, pull.start)) > 0.108;
    const beyond =
      len(sub(arm.a.p, p)) > reach + 0.055 || len(sub(arm.d.p, p)) > 0.105;
    pin.strain = beyond ? pin.strain + dt : 0;
    if (away || pin.strain > 0.11) {
      if (pull) pull.detached = true;
      palmPins.delete(arm);
      continue;
    }
    pin.p = sub(p, mul(unit(sub(p, view.eye)), 0.009));
    pin.pull = [0, 0, 0];
  }
  return palmPins.size ? palmPins : null;
}

function playerUI() {
  // Stop Work's temporary playback before the next frame can schedule a batch.
  if (player) window.workbench?.mcp?.stepRequest?.cancel();
  stage.dataset.player = player ? "yes" : "no";
  $("playerMove").textContent = carry?.lying
    ? "A / D 侧身 · 再按回正"
    : "WASD 移动";
  const viewButton = $("playerToggle"), pushButton = $("push");
  if (viewButton) {
    viewButton.textContent = player ? "退出视角 V" : "第一人称 V";
    viewButton.setAttribute("aria-pressed", String(player));
  }
  if (pushButton) {
    pushButton.hidden = player && !sim.ball && !experimentsOn();
    pushButton.textContent = pushLabel();
  }
  updateState();
  dirty = true;
}

function closeHolds() {
  $("holdMenu").hidden = true;
}

function enterPlayer() {
  if (!sim || !cam || player) return;
  release();
  beginFlight();
  player = true;
  const at = center(),
    distance = 1.48;
  flightEye = [
    at[0] + distance * Math.sin(yaw),
    Math.max(1.64, at[1] + 0.34),
    at[2] + distance * Math.cos(yaw),
  ];
  pitch = Math.atan2(flightEye[1] - at[1], distance);
  stage.focus({ preventScroll: true });
  playerUI();
  cam = camera();
  window.povMouse?.enter();
}

function detachActorView() {
  if (!desktopMode || !cam) return;
  if (carry) {
    const c = camera();
    flightEye = c.eye.slice();
    yaw = Math.atan2(-c.forwardV[0], -c.forwardV[2]);
    pitch = Math.asin(clamp(-c.forwardV[1], -1, 1));
    carry = null;
  }
  closeHolds();
  palmPins.clear();
  orbit = null;
  playerUI();
  dirty = true;
}

function togglePlayer() {
  if (!desktopMode) {
    if (player) home();
    else enterPlayer();
    return;
  }
  release();
  detachActorView();
  beginFlight();
  held.clear();
  player = !player;
  jumpHeight = jumpSpeed = crouch = 0;
  playerUI();
  cam = camera();
  if (player) window.povMouse?.enter();
  else window.povMouse?.leave();
}

function chooseHold() {
  if (!experimentsOn()) return;
  if (!sim || sim.ball) {
    msg("请先载入角色", 1300);
    return;
  }
  if (sim.statue) {
    msg("请先解除姿态固定", 1400);
    return;
  }
  if (!player) enterPlayer();
  if (!$("holdMenu").hidden) {
    closeHolds();
    return;
  }
  if (carry) {
    if (!carry.attached) {
      cancelApproach();
      return;
    }
    if (!carry.lowering) {
      release();
      carry.lowering = true;
      carry.pitch = pitch;
      playerUI();
      mode(true);
    }
    return;
  }
  if (sim.pose.locks.size) {
    msg(window.pad ? "请先解除部位锁定" : "请先在场景树中解除锁定", 1800);
    return;
  }
  if (len(sub(center(), flightEye)) > 2.45) {
    msg("超出托举距离，请靠近角色", 1400);
    return;
  }
  release();
  $("holdMenu").hidden = false;
  $("holdMenu").querySelector(".row:last-child button:not([disabled])")?.focus({ preventScroll: true });
}

function lift(style) {
  if (!experimentsOn() || !player || sim.ball || $("holdMenu").hidden) return;
  closeHolds();
  stage.focus({ preventScroll: true });
  if (sim.pose.locks.size || len(sub(center(), flightEye)) > 2.6) {
    msg("请靠近未锁定的角色", 1600);
    return;
  }
  const delta = sub(sim.origin(), flightEye);
  if (
    dot(delta, cam.forwardV) < 0.12 ||
    Math.hypot(delta[0], delta[2]) > 1.95
  ) {
    msg("请靠近并面向角色", 1800);
    return;
  }
  release();
  if (desktopMode) {
    flightEye[1] += crouch - jumpHeight;
    jumpHeight = jumpSpeed = crouch = 0;
  }
  carry = makeCarry(sim, style);
  carry.allowWrap = true;
  carry.eyeTarget = clamp(flightEye[1], 1.62, 1.8);
  carry.pitch = style === "cradle" ? 0.48 : -0.035;
  carry.approach = { eye: flightEye.slice(), pitch, elapsed: 0 };
  playerUI();
}

function cancelApproach() {
  carry = null;
  playerUI();
}

function approach(dt) {
  const path = carry.approach;
  path.elapsed += dt;
  const root = sim.origin(),
    forward = [-Math.sin(yaw), 0, -Math.cos(yaw)];
  const dest = sub(root, mul(forward, 1.01));
  dest[1] = clamp(root[1] + 0.58, 0.85, carry.eyeTarget);
  const distance = len(sub(dest, path.eye));
  const t = carryBlend(0, clamp(distance * 0.64, 0.32, 1.12), path.elapsed);
  const delta = sub(mix(path.eye, dest, t), flightEye);
  flightEye = add(
    flightEye,
    mul(delta, Math.min(1, (dt * 2.1) / (len(delta) || 1))),
  );
  const look = Math.atan2(dest[1] - root[1] - 0.19, 1.01);
  pitch +=
    (path.pitch + (look - path.pitch) * t - pitch) * (1 - Math.exp(-dt * 14));
  dirty = true;
  if (t === 1 && len(sub(dest, flightEye)) < 0.055) {
    carry.stoop = flightEye[1];
    carry.attach();
    playerUI();
    mode(true);
  } else if (
    path.elapsed > 1.55 ||
    Math.hypot(dest[0] - path.eye[0], dest[2] - path.eye[2]) > 1.75
  ) {
    cancelApproach();
    msg("角色已超出范围，请靠近后重试", 1500);
  }
}

function stepCarry(dt) {
  if (!carry?.attached) return;
  const aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
  if (carry.eyeTarget !== null) {
    const rise = carryBlend(0.06, 1.06, carry.age);
    flightEye[1] = carry.stoop + (carry.eyeTarget - carry.stoop) * rise;
    if (rise === 1) carry.eyeTarget = null;
  }
  if (carry.lying) {
    if (carry.lowering) carry.look = (carry.look || 0) * Math.exp(-dt * 4);
  }
  carry.step(
    dt,
    flightEye,
    [Math.cos(yaw), 0, -Math.sin(yaw)],
    Math.max(0.35, aspect),
  );
  if (carry.lying && !sideTouchReady()) {
    carry.sidePress = carry.sideTap = carry.sideCue = null;
  }
  if (carry.pitch != null) {
    const base = carry.lowering
      ? carry.pitch + (0.83 - carry.pitch) * carry.lower
      : carry.pitch;
    const target =
      base +
      (carry.lowering
        ? 0
        : (carry.prone ? -0.08 : 0.24) * (carry.view?.q || 0));
    pitch += (target - pitch) * (1 - Math.exp(-dt * 5));
  }
  if (carry.lower >= 1) {
    carry = null;
    playerUI();
    return;
  }
  return carry;
}
