"use strict";
const $ = (id) => document.getElementById(id),
  stage = $("stage"),
  world = $("world"),
  ov = $("overlay"),
  ctx = ov.getContext("2d");
let sim,
  gpu,
  now = 0,
  running = false,
  drag = null,
  orbit = null,
  dirty = true,
  cam,
  debt = 0;
let yaw = 0.32,
  pitch = 0.16,
  zoom = 1,
  focus = [0, 1, 0],
  pan = [0, 0, 0],
  last = 0,
  serial = 0;
const desktopMode = !!window.pmxPlay,
  turnCode = desktopMode ? "KeyE" : "KeyZ";
const held = new Set(),
  flightKeys = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    ...(desktopMode ? ["Space", "ShiftLeft", "ShiftRight"] : ["KeyQ", "KeyE"]),
  ]);
let jumpHeight = 0,
  jumpSpeed = 0,
  crouch = 0;
let flightEye = null,
  restoreFollow = false;
let player = false,
  carry = null,
  handAt = null,
  cursor = null,
  seeking = false;

// Palm contacts live in camera coordinates. They outlast the grip, but
// never turn the hand into an immovable world-space pose lock.
const palmPins = new Map();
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
  stage.dataset.player = player ? "yes" : "no";
  $("playerMove").textContent = carry?.lying
    ? "A / D 侧身 · 再按回正"
    : "WASD 移动";
  $("playerToggle").textContent = player ? "退出视角 V" : "第一人称 V";
  $("playerToggle").setAttribute("aria-pressed", String(player));
  $("push").hidden = player && !sim.ball && !experimentsOn();
  $("push").textContent =
    player && !sim.ball && experimentsOn()
      ? carry
        ? !carry.attached
          ? "取消 H"
          : carry.lowering
            ? "放下中"
            : "放下 H"
        : "角色托举 H"
      : "↗　施加推力";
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
    msg(window.pad ? "请先解除部位锁定" : "按 R 解除锁定后再托举", 1800);
    return;
  }
  if (len(sub(center(), flightEye)) > 2.45) {
    msg("超出托举距离，请靠近角色", 1400);
    return;
  }
  release();
  $("holdMenu").hidden = false;
  $("cradle").focus({ preventScroll: true });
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
// Move the player to the body first. Physics continues at its prior
// playback state until the arms actually reach the waist.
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
function targetPart(x, y, hit, s) {
  if (s.head) return sim.top;
  const near = pick(x, y);
  if (near && len(sub(near.p, hit.p)) < near.radius + 0.08) return near;
  return s.weights.reduce((best, item) => (item[1] > best[1] ? item : best))[0];
}
function canLead() {
  return (
    player &&
    !sim.ball &&
    !sim.statue &&
    (!carry || (carry.attached && !carry.lowering)) &&
    !drag &&
    !pointer &&
    !orbit &&
    !fingerDrag &&
    !jawDrag &&
    $("holdMenu").hidden
  );
}
// Project the hand bones directly. An intervening mesh must not steal
// the click, and two overlapping hands still yield only one selection.
function handUnderCursor(view, x, y) {
  let best = null;
  for (const arm of sim.limits) {
    if (
      arm.isLeg ||
      drag?.arms?.includes(arm) ||
      sim.pose.fixed.has(arm.c) ||
      sim.pose.fixed.has(arm.d)
    )
      continue;
    function segment(a, b, ra, rb) {
      const A = view.project(a),
        B = view.project(b);
      if (Math.min(A[2], B[2]) < 0.03) return;
      const dx = B[0] - A[0],
        dy = B[1] - A[1];
      const t = clamp(
        ((x - A[0]) * dx + (y - A[1]) * dy) / (dx * dx + dy * dy || 1),
        0,
        1,
      );
      const radius = Math.max(5, ra * A[3] * (1 - t) + rb * B[3] * t);
      const score = Math.hypot(x - A[0] - dx * t, y - A[1] - dy * t) / radius;
      const depth = A[2] * (1 - t) + B[2] * t;
      if (
        score <= 1 &&
        (!best ||
          score < best.score ||
          (score === best.score && depth < best.depth))
      )
        best = { arm, score, depth };
    }
    segment(arm.c.p, arm.d.p, arm.c.radius, arm.d.radius);
    for (const f of sim.hands?.digits || [])
      if (f.hand === arm.d) {
        for (const part of f.parts) segment(part.p, part.q, 0.022, 0.017);
      }
  }
  return best?.arm;
}
function nearHands() {
  if (!seeking || pointer || fingerDrag || drag?.pair || (!drag && !canLead()))
    return false;
  const view = camera(),
    [x, y] = cursor || [stage.clientWidth / 2, stage.clientHeight / 2];
  const arm = handUnderCursor(view, x, y);
  if (!arm) return false;
  if (!drag) {
    const other = sim.limits.find((t) => !t.isLeg && t !== arm);
    const sign = dot(sub(arm.a.p, other.a.p), view.rightV) < 0 ? -1 : 1;
    drag = {
      a: arm.d,
      depth: window.pad?.handDepth ?? 0.33,
      spacing: window.pad?.spacing ?? 0.26,
      arms: [arm],
      other,
      sign,
      since: now,
      aim: [x, y],
    };
    mouthHover = null;
  } else {
    drag.arms.push(arm);
    drag.pair = { a: arm.d, since: now };
    drag.overHand = false;
  }
  drag.eye = view.eye;
  updateGrip();
  if (!running) mode(true);
  else updateState();
  return true;
}
function leadHands() {
  handAt = null;
  if (!canLead()) return;
  seeking = true;
  dirty = true;
  updateState();
}
$("playerToggle").onclick = togglePlayer;
$("cradle").onclick = () => lift("cradle");
$("upright").onclick = () => lift("upright");
$("lying").onclick = () => lift("lying");
$("prone").onclick = () => lift("prone");
$("closeHold").onclick = closeHolds;
closeHolds();
function beginFlight() {
  if (flightEye || !cam) return;
  flightEye = cam.eye.slice();
  restoreFollow = $("follow").checked;
  $("follow").checked = false;
  dirty = true;
}
function endFlight() {
  jumpHeight = jumpSpeed = crouch = 0;
  palmPins.clear();
  if (player) {
    release();
    closeHolds();
    carry = null;
    player = false;
    playerUI();
  }
  held.clear();
  if (!flightEye) return;
  flightEye = null;
  $("follow").checked = restoreFollow;
  orbit = null;
  stage.style.cursor = "grab";
}
function translateEye(delta) {
  if (carry && !carry.attached) cancelApproach();
  const next = add(flightEye, delta);
  if (carry && delta[1]) carry.eyeTarget = null;
  next[1] = player
    ? clamp(
        next[1],
        carry ? Math.min(flightEye[1], 1.45) : 0.42,
        desktopMode ? 2.1 + jumpHeight : 2.1,
      )
    : Math.max(0.05, next[1]);
  flightEye =
    player && sim.blockEye && !carry?.view
      ? sim.blockEye(next, !running)
      : next;
  if (pointer && !drag?.arms) pointer.moved = true;
  dirty = true;
}
function heldSide(s, digit, palm) {
  const hand = digit?.hand || palm?.weights.keys().next().value?.hand;
  const i = drag.arms.findIndex((l) =>
    hand
      ? l.d === hand
      : s.weights.some(([q, w]) => w > 0.01 && (l.d === q || l.c === q)),
  );
  return i < 0 ? null : i === 0 ? drag : drag.pair;
}
function overHands(x, y) {
  const hit = sim.surface.pick(cam.eye, ray(x, y));
  if (hit && heldSide(sim.surface.support(hit), sim.hands.pick(hit)))
    return true;
  // Bridge small gaps in the silhouette (glove seams or between fingers).
  // A slightly wider exit boundary avoids switching on/off at an edge.
  return drag.arms.some(({ c, d }) => {
    const [u, v, z, f] = cam.project(mid(c.p, d.p));
    return (
      z > 0.05 &&
      Math.hypot(x - u, y - v) < d.radius * f * (drag.overHand ? 1.14 : 0.85)
    );
  });
}
function moveHeldHand(p, dx, dy, dead) {
  const distance = Math.hypot(dx, dy);
  if (distance <= dead && !p.pulling) return;
  p.pulling = true;
  const handle = p.handle,
    scale = Math.max(0, 1 - dead / (distance || 1));
  handle.shift = [p.shift[0] + dx * scale, p.shift[1] + dy * scale];
  if (!p.digit && !p.contact.grip)
    sim.surface.bindGrab(handle, p.contact, handle.target);
  updateGrip();
  dirty = true;
}
function updateGrip(dt = 0) {
  if (drag.arms) {
    if (!stage.clientWidth || !stage.clientHeight) return;
    const view = camera(),
      depth = drag.depth,
      w = stage.clientWidth,
      h = stage.clientHeight;
    // Ease the cursor in screen space. The grip velocity in the solver adds
    // a short coast on direction changes without dragging the camera behind.
    drag.aim ??= cursor || [w / 2, h / 2];
    const free = cursor && !pointer && !fingerDrag;
    if (free && drag.checkHand) {
      drag.checkHand = false;
      const over = overHands(...cursor);
      if (over && (!drag.overHand || last - drag.lastMove > 240))
        drag.entry = { at: cursor, aim: drag.aim };
      drag.lastMove = last;
      drag.overHand = over;
    }
    // A stationary hover leaves the hand easy to press. Continuing across
    // the palm moves the grip relative to the entry point, even if the
    // hand silhouette covers the whole mouse path.
    let goal = cursor;
    if (free && drag.overHand) {
      const entry = (drag.entry ??= { at: cursor, aim: drag.aim });
      const dx = cursor[0] - entry.at[0],
        dy = cursor[1] - entry.at[1];
      const travel = Math.hypot(dx, dy);
      const weight = 0.94 * Math.max(0, 1 - 10 / (travel || 1));
      goal = [entry.aim[0] + dx * weight, entry.aim[1] + dy * weight];
    }
    const follow = free && !drag.overHand;
    if (free) drag.aim = mix(drag.aim, goal, 1 - Math.exp(-dt * 10));
    const [x, y] = drag.aim;
    const shift = view.move(
      clamp(x, 0, w) - w / 2,
      clamp(y, 0, h) - h / 2,
      depth,
    );
    drag.eye = view.eye;
    const width = drag.pair ? drag.spacing * 0.5 : 0;
    const center = add(add(view.eye, mul(view.forwardV, depth)), shift);
    for (const d of drag.pair ? [drag, drag.pair] : [drag]) {
      d.target = add(
        center,
        mul(view.rightV, d === drag ? width * drag.sign : -width * drag.sign),
      );
      if (d.shift) {
        if (follow) d.shift = mul(d.shift, Math.exp(-dt * 6));
        d.target = add(d.target, view.move(d.shift[0], d.shift[1], depth));
      }
      if (carry && !carry.lying) {
        // Bring dangling hands around the ribs before drawing them inward.
        const cradle = carry.style === "cradle";
        const arm = drag.arms[d === drag ? 0 : 1],
          shoulder = arm.a.p;
        const side = unit(
          sub(shoulder, (d === drag ? drag.other : drag.arms[0]).a.p),
        );
        const outside = add(
          add(shoulder, mul(side, cradle ? 0.32 : 0.24)),
          mul(view.forwardV, -0.36),
        );
        d.target = mix(
          outside,
          d.target,
          carryBlend(cradle ? 0.35 : 0.27, cradle ? 0.9 : 0.72, now - d.since),
        );
      }
      d.target[1] = Math.max(d.target[1], d.a.radius);
    }
    return;
  }
  updateTouchTarget(drag);
  if (drag.pair) updateTouchTarget(drag.pair);
}
function updateTouchTarget(d) {
  const eye = carry?.view?.eye || flightEye || d.cam.eye;
  const scale = d.depthScale || 1;
  if (d.crosshair) {
    // Keep the picked point on the live view ray. Preserve the initial
    // offset to the bone centre so taking a grip does not snap the limb.
    const view = camera(),
      distance = d.crosshair.distance;
    d.target = add(
      add(view.eye, mul(view.forwardV, distance * scale)),
      d.crosshair.bias,
    );
    d.offset = sub(sub(d.target, d.start), sub(view.eye, d.cam.eye));
  } else {
    const rayToGrip = sub(add(d.start, d.offset), d.cam.eye);
    d.target = add(eye, mul(rayToGrip, scale));
  }
  if (player && sim.outsideEye) d.target = sim.outsideEye(d.a, d.target, eye);
  d.target[1] = Math.max(d.target[1], d.a.radius);
}
function fly(dt) {
  if (!flightEye || !stage.clientWidth || !stage.clientHeight) return;
  const shift = held.has("ShiftLeft") || held.has("ShiftRight");
  if (desktopMode && player) {
    if (carry) {
      jumpHeight = jumpSpeed = crouch = 0;
    } else if (
      (shift || crouch || jumpHeight || jumpSpeed) &&
      !(window.petHand?.held && shift && !jumpHeight)
    ) {
      const previous = jumpHeight - crouch;
      crouch += clamp((shift ? 0.58 : 0) - crouch, -dt * 2.8, dt * 2.8);
      jumpHeight = Math.max(0, jumpHeight + jumpSpeed * dt - 4.905 * dt * dt);
      jumpSpeed = jumpHeight > 0 ? jumpSpeed - 9.81 * dt : 0;
      const dy = jumpHeight - crouch - previous;
      if (dy) translateEye([0, dy, 0]);
    }
  }
  if (!held.size) return;
  const axis = (a, b) => Number(held.has(a)) - Number(held.has(b));
  const f = axis("KeyW", "KeyS"),
    r = carry?.lying ? 0 : axis("KeyD", "KeyA"),
    u = carry?.lying
      ? 0
      : desktopMode
        ? player
          ? 0
          : Number(held.has("Space")) - Number(shift)
        : axis("KeyE", "KeyQ");
  if (!f && !r && !u) return;
  const view = camera();
  const forward = carry?.lying
    ? [-Math.sin(yaw), 0, -Math.cos(yaw)]
    : player
      ? cross(axes[1], view.rightV)
      : view.forwardV;
  const direction = add(add(mul(forward, f), mul(view.rightV, r)), [0, u, 0]);
  const fast = !desktopMode && shift;
  const speed =
    desktopMode && player && shift
      ? 0.64
      : carry
        ? fast
          ? 1.7
          : 1.05
        : fast
          ? 4.5
          : 1.5;
  translateEye(mul(unit(direction), speed * dt));
}
function msg(text = "", timeout = 0) {
  clearTimeout(msg.timer);
  $("msg").hidden = !text;
  $("msg").textContent = text;
  if (timeout) msg.timer = setTimeout(() => msg(), timeout);
}
const experimentalPlay = $("experimentalPlay");
function experimentsOn() {
  return experimentalPlay?.checked === true;
}
if (experimentalPlay) {
  const key = "pmx-studio-experimental-play";
  experimentalPlay.checked = false;
  try {
    experimentalPlay.checked = localStorage.getItem(key) === "1";
  } catch {}
  experimentalPlay.onchange = () => {
    try {
      localStorage.setItem(key, experimentsOn() ? "1" : "0");
    } catch {}
    if (!experimentsOn()) {
      closeHolds();
      if (carry) {
        carry.allowWrap = false;
        if (!carry.attached) cancelApproach();
        else if (!carry.lowering) {
          release();
          carry.lowering = true;
          carry.pitch = pitch;
          mode(true);
        }
      }
    }
    if (sim) playerUI();
  };
}
const motionUI =
  typeof mountMotionPanel === "function" ? mountMotionPanel() : () => {};
const driveToggle = $("activeRag"),
  drivePower = $("musclePower"),
  riseToggle = $("autoRise");
function driveUI() {
  if (!driveToggle) return;
  const d = sim?.drive;
  driveToggle.disabled = !d || sim.statue;
  const shortcut = $("do-activeRag");
  if (shortcut) {
    if (shortcut.disabled !== driveToggle.disabled)
      shortcut.disabled = driveToggle.disabled;
    const pressed = String(!!d?.enabled);
    if (shortcut.getAttribute("aria-pressed") !== pressed)
      shortcut.setAttribute("aria-pressed", pressed);
  }
  driveToggle.checked = !!d?.enabled;
  drivePower.disabled = !d?.enabled || sim.statue;
  if (riseToggle) {
    riseToggle.disabled = drivePower.disabled;
    riseToggle.checked = !!d?.autoRise;
  }
  const value = Math.round((d?.strength ?? 1) * 100);
  if (+drivePower.value !== value) drivePower.value = value;
  const status = !d
    ? "仅限角色"
    : sim.statue
      ? "姿态固定"
      : !d.enabled
        ? "已关闭"
        : {
            reachPlayer: "伸手借力",
            assisted: "辅助起身",
            seat: "坐稳",
            follow: "跟随拉力",
            step: "迈步稳身",
            stand: "站立",
            recover: "回正中",
            brace: "伸手支撑",
            fallen: "已倒地",
            plant: "手掌落地",
            support: "撑起上身",
            gather: "收腿",
            rising: "起身中",
            air: "腾空",
            free: "放松",
          }[d.phase] || "准备";
  if ($("balanceState").textContent !== status)
    $("balanceState").textContent = status;
  if ($("muscleValue").textContent !== value + "%")
    $("muscleValue").textContent = value + "%";
}
if (driveToggle) {
  if (riseToggle)
    riseToggle.onchange = () => {
      if (sim?.drive) sim.drive.autoRise = riseToggle.checked;
    };
  driveToggle.onchange = () => {
    if (!sim?.drive || sim.statue) return;
    sim.drive.enabled = driveToggle.checked;
    sim.drive.gain = 0;
    sim.drive.plan = null;
    sim.drive.rise = null;
    sim.drive.clock = 0;
    if (sim.drive.enabled && !running) mode(true);
    driveUI();
  };
  drivePower.oninput = () => {
    if (sim?.drive) sim.drive.strength = Number(drivePower.value) / 100;
    driveUI();
  };
}
function updateState() {
  const count = sim?.pose.locks.size || 0;
  const label = running
    ? drag?.turning
      ? "旋转中"
      : drag
        ? "抓取中"
        : "模拟中"
    : now
      ? "已暂停"
      : "就绪";
  const action = drag?.arms
    ? drag.pair
      ? "双手联动"
      : drag.a.label + "已连接"
    : seeking
      ? "选择手部"
      : carry && !carry.attached
        ? "靠近中"
        : carry?.lowering
          ? "放下中"
          : carry?.lying
            ? carry.tilt < 0
              ? "左侧身"
              : carry.tilt > 0
                ? "右侧身"
                : carry.prone
                  ? "俯身支撑"
                  : "后仰支撑"
            : carry?.style === "cradle"
              ? "横向托举"
              : carry
                ? "直立支撑"
                : "第一人称";
  $("state").textContent =
    (player ? action + " · " : "") +
    label +
    (count ? " · 已锁定 " + count : "");
}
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
  else if (sim.pose.fixed.has(d.a)) sim.pose.thaw(d.a);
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
  if (!drag || drag.arms || drag.turning) return;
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
  $("play").textContent = on ? "Ⅱ　暂停" : now ? "▶　继续" : "▶　播放";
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
$("reset").onclick = reset;
$("play").onclick = play;
$("home").onclick = () => sim && resetCamera();
$("push").onclick = () => (player && !sim.ball ? chooseHold() : push());
for (let [id, suffix] of [
  ["grav", " m/s²"],
  ["speed", " ×"],
  ["height", " m"],
]) {
  const update = () =>
    ($(id + "Out").textContent = (+$(id).value).toFixed(1) + suffix);
  $(id).oninput = () => {
    update();
    if (id === "height") reset();
  };
  update();
}
const jointValues = { ...jointPresets.natural };
function updateControls(values) {
  Object.assign(jointValues, values);
  for (const [id, val] of Object.entries(jointValues)) {
    $(id).value = val;
    $(id + "Out").textContent = val + "%";
    $(id).setAttribute("aria-valuetext", val + "%");
  }
  $("profileName").textContent = "自定义";
  for (const btn of $("profiles").children) {
    const set = jointPresets[btn.dataset.preset];
    const selected = Object.keys(set).every((k) => set[k] === jointValues[k]);
    btn.setAttribute("aria-pressed", String(selected));
    if (selected) $("profileName").textContent = btn.textContent;
  }
  const deg = (x) => Math.round((x * jointValues.range) / 100) + "°";
  $("angles").textContent =
    "目标角度 · 手肘 " +
    deg((2.48 * 180) / Math.PI) +
    " · 膝盖 " +
    deg((2.36 * 180) / Math.PI) +
    "\n手腕 " +
    deg(57) +
    " · 脚踝 " +
    deg(34) +
    "\n转头 " +
    deg(neckLimits.turn) +
    " · 侧倾 " +
    deg(neckLimits.side);
  if (sim) {
    sim.tune(jointValues);

    dirty = true;
  }
}
for (const button of $("profiles").children)
  button.onclick = () => updateControls(jointPresets[button.dataset.preset]);
for (const id of Object.keys(jointValues))
  $(id).oninput = () => updateControls({ [id]: +$(id).value });
updateControls(jointValues);
function updateSoft() {
  const softness = +$("softness").value;
  $("softnessOut").textContent = softness + "%";
  if (sim) sim.tune({ softness });
}
$("softness").oninput = updateSoft;
updateSoft();
for (let id of ["grid", "skeleton", "colliders"])
  $(id).onchange = () => (dirty = true);
$("follow").onchange = () => {
  if (flightEye && $("follow").checked) {
    if (desktopMode && player) {
      $("follow").checked = false;
      return;
    }
    restoreFollow = true;
    home();
  }
  dirty = true;
};
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  if (e.code === "Escape" && ((!window.pmxPlay && !sim?.ball) || loading)) {
    showBall();
    return;
  }
  if (e.code === "Escape" && player) {
    if (desktopMode) {
      release();
      window.povMouse?.leave();
    } else home();
    return;
  }
  if (
    e.target.isContentEditable ||
    ["SELECT", "TEXTAREA"].includes(e.target.tagName) ||
    (e.target.tagName === "INPUT" &&
      !["range", "checkbox"].includes(e.target.type))
  )
    return;
  if (e.code === "KeyV") {
    e.preventDefault();
    togglePlayer();
    return;
  }
  if (e.code === "KeyH" && experimentsOn()) {
    e.preventDefault();
    chooseHold();
    return;
  }
  if (e.code === "KeyG" && player) {
    e.preventDefault();
    if (canLead()) handAt = (e.timeStamp ?? last) + 350;
    return;
  }
  if (!desktopMode && (e.code === "ShiftLeft" || e.code === "ShiftRight")) {
    held.add(e.code);
    return;
  }
  if (desktopMode && e.code === "Space" && player) {
    e.preventDefault();
    if (!carry && !jumpHeight && !jumpSpeed) jumpSpeed = 2.85;
    return;
  }
  if (carry?.lying && (e.code === "KeyA" || e.code === "KeyD")) {
    e.preventDefault();
    if (!carry.lowering) {
      const side = e.code === "KeyA" ? -1 : 1;
      carry.tilt = carry.tilt === side ? 0 : side;
      updateState();
      dirty = true;
    }
    return;
  }
  if (flightKeys.has(e.code) && cam) {
    e.preventDefault();
    beginFlight();
    held.add(e.code);
    return;
  }
  if (e.code === (desktopMode ? "Home" : "KeyF") && sim) {
    e.preventDefault();
    resetCamera();
    return;
  }
  if (e.code === (desktopMode ? "KeyK" : "Space")) {
    e.preventDefault();
    play();
  }
  if (e.code === turnCode) {
    held.add(e.code);
    if (pointer?.contact?.s.head && !drag) {
      const p = pointer;
      pointer = null;
      settling = 0.85;
      grabContact(p, p.x, p.y);
    }
    if (drag) {
      e.preventDefault();
      rotateGrab();
    }
  }
  if (e.code === (desktopMode ? "KeyF" : "KeyX") && drag) {
    e.preventDefault();
    lockParts(drag.a, drag.pair?.a);
  }
  if (e.code === "KeyR" && (sim?.pose.locks.size || window.castScene?.multi)) {
    window.castScene?.actors.forEach((a) => a.r.pose.thaw());
    e.preventDefault();
    sim.pose.thaw();
    updateState();
    dirty = true;
    msg("已全部解锁", 1000);
  }
});
if (desktopMode)
  window.addEventListener(
    "mousedown",
    (e) => {
      // Additional buttons while left is held generate mouse events, not pointerdown.
      if (e.button === 1 && ((drag && !drag.arms) || (!drag && pointer?.a))) {
        e.preventDefault();
        if (!drag) {
          const p = pointer;
          pointer = null;
          settling = 0.85;
          grabContact(p, p.x, p.y);
        }
        drag.middleTurn = true;
        rotateGrab();
        return;
      }
      if (e.button === 2 && (drag || pointer?.a)) {
        e.preventDefault();
        lockParts(drag?.a || pointer.a, drag?.pair?.a);
      }
    },
    true,
  );
if (desktopMode)
  window.addEventListener(
    "mouseup",
    (e) => {
      if (!drag?.middleTurn) return;
      if (e.button === 1) {
        drag.middleTurn = false;
        if (!held.has(turnCode)) stopRotation();
      } else if (e.button === 0 && document.pointerLockElement !== stage) {
        // Pointerup waits for the last button. Drop immediately on left release.
        stage.onpointerup(e);
      }
    },
    true,
  );
window.addEventListener("keyup", (e) => {
  held.delete(e.code);
  if (e.code === "KeyG") {
    handAt = null;
    seeking = false;
    if (drag?.arms) {
      attachPalms();
      release();
    } else if (player) {
      updateState();
      dirty = true;
    }
  }
  if (e.code === turnCode && !drag?.middleTurn) stopRotation();
});
window.addEventListener("blur", () => {
  held.clear();
  release();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    held.clear();
    release();
  }
});
let loading = false,
  pointer = null,
  settling = 0,
  storedModel = null,
  jawDrag = null;
let fingerDrag = null,
  mouthHover = null;
function setupParameters() {
  for (const [key, id, unit, scale] of [
    ["pressure", "power", "%", 0.01],
    ["radius", "radius", " cm", 0.01],
    ["stiffness", "spring", " N/m", 1],
    ["friction", "dragF", "%", 0.01],
    ["cloth", "cloth", "%", 0.01],
  ]) {
    $(id).oninput = () => {
      $(id + "Out").textContent = $(id).value + unit;
      if (sim) sim.surface.settings[key] = Number($(id).value) * scale;
      dirty = true;
    };
    $(id).oninput();
  }
  $("heat").onchange = () => {
    if (sim) sim.surface.settings.heat = $("heat").checked;
    dirty = true;
  };
  $("heat").onchange();
  $("support").onchange = () => (dirty = true);
}
setupParameters();
function ray(x, y) {
  return unit(
    add(
      cam.forwardV,
      cam.move(x - stage.clientWidth / 2, y - stage.clientHeight / 2, 1),
    ),
  );
}
function sample() {
  if (!pointer || pointer.contact?.faceControl) return;
  const { x, y } = pointer,
    s = sim.surface,
    hit = s.pick(cam.eye, ray(x, y));
  if (!hit) {
    s.end();
    return;
  }
  if (s.hook && running && Math.abs(hit.d - s.hook.hit.d) > 0.23) {
    release();
    return;
  }
  if (s.hook) s.slide(hit);
  else s.start(hit);
  pointer.contact = s.hook;
  pointer.sampleX = x;
  pointer.sampleY = y;
}
function meter() {
  const c = sim.surface.hook;
  $("meter").hidden = !!(
    player &&
    !c &&
    !drag &&
    !jawDrag &&
    !fingerDrag &&
    !mouthHover
  );
  $("contactArea").textContent = c
    ? c.s.label
    : sim.surface.active
      ? "表面恢复中"
      : "等待接触";
  $("mm").textContent = (1000 * sim.surface.compression).toFixed(1);
  $("load").textContent = (c?.force || 0).toFixed(1) + " N";
  $("bar").style.width = (c ? Math.min(100, (c.x / c.s.limit) * 100) : 0) + "%";
  $("depthInfo").textContent = c
    ? "支撑边界 " +
      (c.s.limit * 1000).toFixed(1) +
      " mm · " +
      (c.x >= c.s.limit ? "已触底" : "接触中")
    : "局部压缩量 · 模拟反力";
  $("pressureRow").style.display =
    jawDrag || fingerDrag || (drag && !pointer) ? "none" : "";
  if (drag && !drag.arms) {
    const degrees = (a) => Math.round((a * 180) / Math.PI) + "°";
    $("contactArea").textContent =
      drag.a.label +
      (drag.pair ? " ＋ " + drag.pair.a.label : "") +
      (drag.turning ? " · 双轴旋转" : "");
    $("depthInfo").textContent = drag.turning
      ? "左右 " +
        degrees(drag.rotation.yaw) +
        "　上下 " +
        degrees(drag.rotation.pitch)
      : drag.pair
        ? "双点拖拽 · 单独松开任一侧"
        : window.pad
          ? "按住旋转 · 点按锁定"
          : desktopMode
            ? "按住 E 或中键旋转 · 右键或 F 锁定"
            : "按住 Z 旋转 · X 锁定";
  }
  if (drag?.arms && !pointer && !fingerDrag) {
    $("contactArea").textContent = drag.pair
      ? "双手联动 · 间距 " + Math.round(drag.spacing * 100) + " cm"
      : drag.a.label + " · 已连接";
    $("depthInfo").textContent = window.pad
      ? "拖动手部 · 点击释放"
      : drag.pair
        ? "左键按压或拉动 · 滚轮调间距"
        : "左键选择另一侧手部 · 松开 G 解除连接";
  }
  if (fingerDrag) {
    const { digit } = fingerDrag;
    const width = Math.round(digit.curl * 100) + "%";
    $("contactArea").textContent = digit.label + " · " + width;
    $("depthInfo").textContent = drag?.arms
      ? "轻拨手指 · 拖远带动手掌"
      : "上下屈伸 · 左右拨动 · 继续拖动以抓取";
    $("bar").style.width = digit.curl < 0 ? "0%" : width;
  }
  if (jawDrag?.second) {
    const label = (d) => d.corner?.label || "下颌";
    $("contactArea").textContent =
      label(jawDrag) + " ＋ " + label(jawDrag.second);
    $("depthInfo").textContent = "双指调表情 · 松开一侧可继续拖另一侧";
  } else if (jawDrag?.both) {
    $("contactArea").textContent = "双侧微笑";
    $("depthInfo").textContent = "上提唇部中心 · 释放后复位";
    $("bar").style.width =
      Math.round(jawDrag.both[0].shapes.smile.x * 100) + "%";
  } else if (jawDrag?.corner) {
    const { corner } = jawDrag;
    const value = Math.min(
      1,
      Object.values(corner.shapes).reduce((sum, v) => sum + v.x, 0),
    );
    const width = Math.round(value * 100) + "%";
    const [kind] = Object.entries(corner.shapes).sort(
      (a, b) => b[1].x - a[1].x,
    )[0];
    const action = {
      smile: "微笑",
      frown: "下撇",
      stretch: "外拉",
      raise: "上提",
      lower: "下拉",
      outerUp: "抬眉",
      out: "外拉",
      inward: "内收",
    }[kind];
    $("contactArea").textContent = corner.label + " · " + action + " " + width;
    $("depthInfo").textContent = corner.kind
      ? "垂直或水平拖动"
      : "上提或下压嘴角 · 水平拉伸";
    $("bar").style.width = width;
  } else if (jawDrag) {
    const width = Math.round(sim.surface.jaw.x * 100) + "%";
    $("contactArea").textContent = "下颌开合 · " + width;
    $("depthInfo").textContent = "下拉调整开口幅度 · 释放后复位";
    $("bar").style.width = width;
  } else if (pointer?.corner || mouthHover?.corner) {
    $("contactArea").textContent = (pointer?.corner || mouthHover.corner).label;
    $("depthInfo").textContent = (pointer?.corner || mouthHover.corner).kind
      ? "垂直或水平拖动"
      : "上提或下压嘴角 · 水平拉伸";
  } else if (pointer?.centerLip || mouthHover?.centerLip) {
    $("contactArea").textContent = "下唇中心";
    $("depthInfo").textContent = "上提嘴角 · 下拉下颌";
  }
}
function install(model, r, images, missing = 0, file = false, append = false) {
  release();
  r.surface = hybridSurface(model, r, images);
  const scene = window.castScene,
    args = [model, r, images, missing, file];
  append = !!(append && scene?.actors.length && !r.ball);
  if (scene?.props?.length && sim?.ball) gpu.remove(sim);
  gpu.upload(model, r, images, append || !!scene?.props?.length);
  r.environment = null;
  const keepView = desktopMode && !!cam;
  if (keepView) {
    detachActorView();
    if (!flightEye) beginFlight();
  }
  if (append) {
    if (!desktopMode) endFlight();
    scene.register(args, true);
    draw();
    return;
  }
  sim = r;
  scene?.register(args, false);
  sim.tune(jointValues);
  setupParameters();
  updateSoft();
  reset();
  if (!keepView) home();
  draw();
  describe(...args);
}
function describe(model, r, images, missing, file) {
  $("name").textContent = model.name || file?.name || "PMX";
  $("privacy").hidden = !!r.ball;
  $("help").textContent = "按住左键施力，拖动可抓取。暂停时仅按压表面。";
  $("stats").textContent = r.ball
    ? "单刚体 · 外层厚度 115 mm"
    : model.nv.toLocaleString() +
      " 顶点 · " +
      r.capsules.length +
      " 个支撑体 · " +
      r.surface.clothCount +
      " 个布料节点";
  $("ball").textContent = r.ball
    ? storedModel
      ? "返回角色"
      : "载入角色"
    : "返回空场景";
  $("joints").hidden = !!r.ball;
  $("variants").hidden =
    $("variants").options.length < 2 ||
    (!window.readAsset && (r.ball || !file));
  for (const el of [$("cloth"), $("softness")]) el.disabled = !!r.ball;
  document.querySelector(".badge").textContent = r.ball
    ? "P1"
    : file?.name?.split(".").pop().toUpperCase() || "PMX";
  msg(
    missing ? "缺少 " + missing + " 张贴图，请导入包含贴图的文件夹。" : "",
    6500,
  );
}
function showBall() {
  serial++;
  loading = false;
  const initial = !cam;
  const b = makeBall();
  install(b.model, b.sim, []);
  if (window.pmxPlay) {
    gpu.remove(sim);
    sim.surface.pick = () => null;
    storedModel = null;
    $("name").textContent = "空场景";
    $("stats").textContent = "Q · 打开资产库";
    if (initial) enterPlayer();
    dirty = true;
  }
}
$("ball").onclick = () => {
  if (loading || !sim?.ball) {
    showBall();
    return;
  }
  if (storedModel) {
    install(...storedModel);
  } else $("files").click();
};
function camera() {
  const w = stage.clientWidth,
    h = stage.clientHeight,
    aspect = w / h;
  const s = Math.max(1, sim.height / 2),
    dist = 3.67 * s * zoom * Math.max(1, 0.89 / aspect);
  const heading = yaw - (carry?.look || 0);
  let ray = [
    Math.sin(heading) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(heading) * Math.cos(pitch),
  ];
  let eye = flightEye || add(add(focus, pan), mul(ray, dist)),
    forwardV = mul(ray, -1),
    rightV = unit(cross(forwardV, axes[1])),
    upV = cross(rightV, forwardV);
  if (carry?.view) {
    // At full recline the gaze can point straight up. Use the transported
    // camera axes for projection, pointer picking and screen-space dragging.
    const v = carry.view,
      a = carry.look || 0;
    const face = add(mul(v.forward, Math.cos(a)), mul(v.right, Math.sin(a)));
    eye = v.eye;
    rightV = sub(mul(v.right, Math.cos(a)), mul(v.forward, Math.sin(a)));
    forwardV = sub(mul(face, Math.cos(pitch)), mul(v.up, Math.sin(pitch)));
    upV = cross(rightV, forwardV);
  }
  const fov = player ? 1.22 : 2.66;
  let scaleV = [fov / aspect, fov];
  function project(p) {
    let v = sub(p, eye),
      d = dot(v, forwardV),
      f = (h * scaleV[1]) / (2 * Math.max(0.01, d));
    return [w / 2 + dot(v, rightV) * f, h / 2 - dot(v, upV) * f, d, f];
  }
  function move(x, y, d) {
    return mul(add(mul(rightV, x), mul(upV, -y)), (2 * d) / (h * scaleV[1]));
  }
  return { eye, forwardV, rightV, upV, scaleV, project, move, dist };
}
function xy(e) {
  let b = stage.getBoundingClientRect();
  return [e.clientX - b.left, e.clientY - b.top];
}
// Score visible controls in CSS pixels. A muzzle is curved: a tiny screen
// offset can put the ray many centimetres away from the lip in 3D.
function mouthTarget(x, y, hit, touch = false, exclude = null) {
  const s = sim.surface;
  if (!hit || !s.onHead(hit)) return null;
  const depth = cam.project(hit.p)[2];
  const targets = [];
  for (const corner of s.handles) {
    if (corner === exclude) continue;
    const [u, v, z, f] = cam.project(corner.point());
    if (z < 0.05 || Math.abs(depth - z) > 0.092) continue;
    const d = Math.hypot(x - u, y - v);
    // At a distance the lower lid sits only a few pixels above a smile.
    const radius =
      corner.kind === "rim"
        ? Math.max(
            touch ? 8 : 2.2,
            Math.min(0.018 * f, 2.2 + Math.max(f - 300, 0) * 0.03),
          )
        : Math.max(touch ? 14 : 9, 0.029 * f);
    if (corner.kind && d > radius) continue;
    targets.push({ corner, u, v, f, d });
  }
  targets.sort((a, b) => a.d - b.d);
  const best = targets[0];
  // At wide POV angles the upper lip can land outside the lower jaw
  // morph. Use the projected width and preserve the actual corner handles.
  if (player && !touch && !exclude && s.jaw && !best?.corner.kind) {
    const [u, v, z, f] = cam.project(s.jaw.point());
    const ends = s.corners.map((c) => cam.project(c.point()));
    const half =
      ends.length === 2
        ? Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1]) / 2
        : 0.05 * f;
    const radius = Math.max(7, Math.min(0.046 * f, half * 0.78));
    const above = Math.max(8, 0.044 * f),
      below = Math.max(7, 0.03 * f);
    const atCorner =
      best && best.d < Math.min(half * 0.23, Math.max(3, 0.012 * f));
    if (
      !atCorner &&
      z > 0.05 &&
      Math.abs(depth - z) < 0.09 &&
      Math.abs(x - u) < radius &&
      v - y < above &&
      y - v < below
    )
      return {
        centerLip: true,
        u,
        v,
        alternate: best?.d < 0.042 * f ? best.corner : null,
      };
  }
  if (
    !exclude &&
    s.jaw &&
    s.corners.length === 2 &&
    s.corners.every((c) => c.shapes.smile)
  ) {
    const [u, v, z, f] = cam.project(s.jaw.point());
    const d = Math.hypot(x - u, y - v);
    if (
      z > 0.05 &&
      Math.abs(depth - z) < 0.075 &&
      d < (best?.d ?? Infinity) &&
      d < Math.max(12, 0.032 * f)
    )
      return { centerLip: true, u, v };
  }
  if (!best || best.d > Math.max(touch ? 19 : 14, 0.041 * best.f)) return null;
  return best;
}
function hoverMouth(x, y) {
  const s = sim.surface;
  if (!s.handles.length) return;
  const nearby = [...s.handles, s.jaw].some((c) => {
    if (!c) return false;
    const [u, v, z, f] = cam.project(c.point());
    return z > 0.05 && Math.hypot(x - u, y - v) < Math.max(34, 0.07 * f);
  });
  const hit = nearby ? s.pick(cam.eye, ray(x, y)) : null;
  const target = mouthTarget(x, y, hit);
  const preview =
    hit &&
    s.onHead(hit) &&
    s.handles.some((c) => len(sub(hit.p, c.point())) < 0.09);
  if (target || preview || mouthHover) {
    mouthHover = target || (preview ? {} : null);
    stage.style.cursor = target ? "move" : "grab";
    dirty = true;
  }
}
function pick(x, y) {
  let best = 1,
    result = null;
  for (let a of sim.P) {
    if (!a.w || (a.soft && !["尾巴", "耳朵"].includes(a.label))) continue;
    let [u, v, z, k] = cam.project(a.p);
    let cost =
      Math.hypot(x - u, y - v) /
      Math.max(12, (a.radius + (a.soft ? 0.012 : 0.049)) * k);
    if (z > 0 && cost < best) {
      best = cost;
      result = a;
    }
  }
  return result;
}
// The reclined camera already has a local right/up frame. Changing
// view angles must not turn the support pads or move the player's body.
function lookAround(o, x, y) {
  const lying = carry?.lying && carry.view;
  const gain = lying
    ? clamp(3.5 / Math.min(stage.clientWidth, stage.clientHeight), 0.004, 0.007)
    : 0.004;
  if (carry && (lying || o.free) && !carry.lowering) carry.pitch = null;
  if (carry?.view || (o.free && carry))
    carry.look = clamp(o.look + (x - o.x) * gain, -1.55, 1.55);
  else yaw = o.yaw - (x - o.x) * gain;
  pitch = clamp(o.pitch + (y - o.y) * gain, -1.55, 1.55);
  dirty = true;
}
function faceHandle(corner, x, y, view) {
  const point = corner.point(),
    [u, v, , f] = view.project(point);
  const [out, up] = corner.axes().map((axis) => {
    const [a, b] = view.project(add(point, mul(axis, 0.025)));
    return unit([a - u, b - v, 0]);
  });
  return { corner, out, up, x, y, view, span: clamp(0.032 * f, 16, 78) };
}
function tension(d, x, y) {
  if (!d.view) return;
  const dx = x - d.x,
    dy = y - d.y;
  const distance = Math.hypot(dx, dy);
  // Reserve the normal morph travel for expression editing. The pressure
  // control changes how far past it a pull must go before loading the neck.
  const pressure = sim.surface.settings.pressure;
  const excess = distance / d.span - (1.45 - 0.6 * pressure);
  const t = clamp(excess, 0, 1);
  d.force = t
    ? mul(unit(d.view.move(dx, dy, 1)), t * t * (3 - 2 * t) * pressure * 5)
    : null;
}
function driveFace(d, dt) {
  if (!d?.force) return;
  const anchor = d.corner || sim.surface.jaw;
  if (anchor) sim.pullFace(anchor.point(), d.force, dt);
}
function moveFace(d, x, y) {
  tension(d, x, y);
  const delta = [(x - d.x) / d.span, (y - d.y) / d.span, 0];
  const c = dot(d.out, d.up),
    denom = 1 - c * c;
  const a = dot(delta, d.out),
    b = dot(delta, d.up);
  if (denom > 0.12) d.corner.set((a - b * c) / denom, (b - a * c) / denom);
  else d.corner.set(a, b);
  dirty = true;
}
// Delay the push until release so a stroke never starts with an impulse.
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
const rightTouch = makeRightTouch();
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
stage.onpointerdown = (e) => {
  if (e.button === 0) rightTouch.stop();
  if (e.button === 2 && rightTouch.start(e, ...xy(e))) return;
  if (player && e.button === 4) {
    e.preventDefault();
    if (!window.povMouse) nudgeAtReticle();
    return;
  }
  if (
    !cam ||
    e.target.closest("button") ||
    orbit ||
    (drag && !drag.arms) ||
    pointer ||
    jawDrag ||
    fingerDrag
  )
    return;
  if (!$("holdMenu").hidden) {
    closeHolds();
    return;
  }
  handAt = null;
  if (seeking && e.button === 0) {
    cursor = xy(e);
    dirty = true;
    if (nearHands() || !drag) return;
  }
  if (seeking && !drag) return;
  if (carry && !carry.attached) cancelApproach();
  stage.focus({ preventScroll: true });
  let [x, y] = xy(e),
    left = e.button === 0 && (desktopMode || !e.shiftKey);
  cursor = [x, y];
  const scene = window.castScene;
  const hit =
    left &&
    ((scene?.actors.length || scene?.props?.length) &&
    !carry &&
    !drag &&
    !seeking
      ? scene.pick(cam.eye, ray(x, y))
      : sim.surface.pick(cam.eye, ray(x, y)));
  if (drag?.arms && !hit) return;
  mouthHover = null;
  if (e.pointerId != null) stage.setPointerCapture(e.pointerId);
  if (hit) {
    const s = sim.surface;
    if (sim.statue) {
      const a = targetPart(x, y, hit, s.support(hit));
      startGrab(
        {
          a,
          x,
          y,
          z: cam.project(a.p)[2],
          start: a.p.slice(),
          cam,
          hitDepth: hit.d,
        },
        x,
        y,
      );
      stage.style.cursor = "grabbing";
      return;
    }
    const c = s.start(hit);
    const digit = c.palm ? null : sim.hands?.pick(hit);
    const handle = drag?.arms && heldSide(c.s, digit, c.palm);
    if (drag?.arms) {
      if (!handle) {
        s.end();
        return;
      }
      drag.overHand = true;
      drag.checkHand = false;
      drag.entry = null;
      sim.hands.tap(digit, c.palm, s.settings.pressure);
    }
    // Keep the original contact for the entire gesture, even if the body moves.
    const a = targetPart(x, y, hit, c.s);
    const jaw = s.jaw;
    const rotating = held.has(turnCode);
    const selected =
      !rotating && mouthTarget(x, y, hit, e.pointerType === "touch");
    const centerLip = !!selected?.centerLip;
    const lip =
      !rotating &&
      !selected?.corner &&
      jaw &&
      c.s.head &&
      (centerLip || jaw.hits(hit) || len(sub(jaw.point(), hit.p)) < 0.027);
    c.faceControl = !!(selected || lip);
    pointer = {
      x,
      y,
      x0: x,
      y0: y,
      handle,
      shift: handle?.shift || [0, 0],
      sampleX: x,
      sampleY: y,
      contact: c,
      a,
      lip,
      centerLip,
      cam,
      digit,
      alternate: selected?.alternate,
      corner: selected?.corner,
      lever: c.s.head ? sub(hit.p, a.p) : null,
    };
    stage.style.cursor = "grabbing";
    dirty = true;
    return;
  }
  if (e.button === 2) {
    beginFlight();
    if (carry) carry.pitch = null;
  }
  orbit = {
    x,
    y,
    yaw,
    pitch,
    pan,
    look: carry?.look || 0,
    move: e.button === 1 || (!desktopMode && e.button === 0 && e.shiftKey),
    cam,
  };
  stage.style.cursor = "grabbing";
  dirty = true;
};
stage.onpointermove = (e) => {
  if (rightTouch.held) {
    rightTouch.move(...xy(e));
    return;
  }
  if (!cam) return;
  let [x, y] = xy(e);
  cursor = [x, y];
  if (seeking && !drag) {
    dirty = true;
    return;
  }
  if (pointer) {
    const p = pointer,
      dx = x - p.x0,
      dy = y - p.y0;
    // Keep the pressed triangle on the moving hand until mouse-up.
    if (p.handle && !p.digit) {
      p.x = x;
      p.y = y;
      moveHeldHand(p, dx, dy, 5);
      return;
    }
    const open =
      !p.corner && p.lip && dy > 5 && dy > Math.abs(dx) * (player ? 0.72 : 1);
    if (p.alternate && !open && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy))
      p.corner = p.alternate;
    const smile =
      p.centerLip &&
      dy < -4 &&
      -dy > Math.abs(dx) &&
      sim.surface.corners.length === 2 &&
      sim.surface.corners.every((c) => c.shapes.smile);
    // A small slide applies friction. Larger pulls keep that contact
    // attached while the skeletal grip takes over the external force.
    if (
      !open &&
      !smile &&
      Math.hypot(dx, dy) < (p.corner ? 3 : p.digit ? 5 : 12)
    ) {
      p.x = x;
      p.y = y;
      p.moved = true;
      dirty = true;
      return;
    }
    if (p.corner || smile || open || p.digit) sim.surface.end();
    pointer = null;
    settling = 0.85;
    if (p.corner) {
      jawDrag = faceHandle(p.corner, p.x0, p.y0, p.cam);
      stage.style.cursor = "move";
    } else if (smile) {
      jawDrag = {
        both: sim.surface.corners,
        x: p.x0,
        y: p.y0,
        view: p.cam,
        span: clamp(0.032 * p.cam.project(sim.surface.jaw.point())[3], 16, 78),
      };
      stage.style.cursor = "ns-resize";
    } else if (open) {
      const jaw = sim.surface.jaw,
        f = p.cam.project(jaw.point())[3];
      jawDrag = {
        x: p.x0,
        y: p.y0,
        view: p.cam,
        start: jaw.x,
        span: player ? clamp(0.06 * f, 34, 110) : clamp(0.065 * f, 46, 130),
      };
      stage.style.cursor = "ns-resize";
    } else if (p.digit) {
      const digit = p.digit,
        f = p.cam.project(digit.parts[0].p)[3];
      const side = cross(
        applyR(digit.wrist.rotation, digit.palm),
        sub(digit.parts.at(-1).q, digit.parts[0].p),
      );
      fingerDrag = {
        digit,
        touch: p.handle ? p : null,
        x: p.x0,
        y: p.y0,
        cam: p.cam,
        start: digit.curl,
        side: dot(side, p.cam.rightV) < 0 ? -1 : 1,
        span: clamp(digit.length * f, 36, 94),
      };
    } else {
      grabContact(p, x, y);
    }
  }
  if (jawDrag) {
    const d = jawDrag;
    if (!d.corner) tension(d, x, y);
    if (d.both) {
      for (const c of d.both) c.set(0, clamp((d.y - y) / d.span, 0, 1));
    } else if (d.corner) {
      moveFace(d, x, y);
    } else sim.surface.jaw.target = clamp(d.start + (y - d.y) / d.span, 0, 1);
    dirty = true;
    return;
  }
  if (fingerDrag) {
    const d = fingerDrag,
      dx = x - d.x,
      dy = y - d.y;
    if (d.touch) moveHeldHand(d.touch, dx, dy, Math.min(24, d.span * 0.36));
    if (d.touch || Math.hypot(dx, dy) < d.span * 1.8) {
      d.curl = clamp(d.start + (dy * 1.25) / d.span, -0.2, 1);
      d.spread = clamp((dx * 1.3) / d.span, -1, 1) * 0.22 * d.side;
      dirty = true;
      return;
    }
    // Start the larger grab at the current hand position, without replaying
    // the initial finger motion as a sudden displacement of the whole arm.
    const a = d.digit.hand;
    fingerDrag = null;
    startGrab(
      { a, x, y, z: cam.project(a.p)[2], start: a.p.slice(), cam },
      x,
      y,
    );
  }
  if (drag) {
    const d = drag;
    if (d.arms) {
      d.checkHand = true;
      return;
    }
    d.px = x;
    d.py = y;
    if (d.turning) {
      d.rotation.yaw = ((x - d.turnX) * Math.PI) / 240;
      d.rotation.pitch = ((y - d.turnY) * Math.PI) / 240;
    } else {
      d.offset = d.cam.move(x - d.x, y - d.y, d.z);
      updateGrip();
    }
  } else if (orbit) {
    let o = orbit;
    if (o.move && flightEye) {
      translateEye(o.cam.move(o.x - x, o.y - y, o.cam.dist));
      o.x = x;
      o.y = y;
    } else if (o.move)
      pan = sub(o.pan, o.cam.move(x - o.x, y - o.y, o.cam.dist));
    else if (flightEye) lookAround(o, x, y);
    else {
      yaw = o.yaw - (x - o.x) * 0.009;
      pitch = clamp(o.pitch + (y - o.y) * 0.007, 0.035, 1.5);
    }
  } else {
    return hoverMouth(x, y);
  }
  dirty = true;
};
function releaseTouch() {
  fingerDrag = null;
  if (jawDrag?.second?.corner) jawDrag.second.corner.set(0, 0);
  else if (jawDrag?.second) sim.surface.jaw.target = 0;
  if (jawDrag?.both) for (const c of jawDrag.both) c.set(0, 0);
  else if (jawDrag?.corner) jawDrag.corner.set(0, 0);
  else if (jawDrag) sim.surface.jaw.target = 0;
  jawDrag = null;
  if (pointer) {
    sim.surface.end();
    pointer = null;
    settling = 0.85;
  }
  mouthHover = orbit = null;
  dirty = true;
  stage.style.cursor = "grab";
}
function release() {
  rightTouch.stop();
  window.petHand?.stop();
  handAt = null;
  seeking = false;
  releaseTouch();
  if (drag) {
    if (sim.surface.hook?.grip) {
      sim.surface.end();
      settling = 0.85;
    }
    drag = null;
    mode(running);
  }
}
stage.onpointerleave = () => {
  if (!rightTouch.relative) rightTouch.stop();
  cursor = null;
  if (drag?.arms) drag.overHand = false;
  if (mouthHover) {
    mouthHover = null;
    dirty = true;
    stage.style.cursor = "grab";
  }
};
function finishTouch(commit) {
  if (seeking) {
    releaseTouch();
    return;
  }
  if (commit) attachPalms();
  release();
}
stage.onpointercancel = stage.onlostpointercapture = () => finishTouch(false);
stage.onpointerup = (e) => {
  if (e?.button !== 4) finishTouch(true);
};
stage.oncontextmenu = (e) => e.preventDefault();
function spaceHands(distance) {
  if (!Number.isFinite(distance)) return;
  drag.spacing = clamp(distance, 0.16, 0.64);
  updateGrip();
  dirty = true;
}
// Safari emits an absolute pinch scale. Other trackpads can send
// Ctrl+wheel deltas instead. Consume each gesture through one path.
stage.addEventListener(
  "gesturestart",
  (e) => {
    if (handAt === null && !seeking) return;
    e.preventDefault();
    if (drag?.arms) drag.pinch = drag.spacing / (e.scale || 1);
  },
  { passive: false },
);
stage.addEventListener(
  "gesturechange",
  (e) => {
    if (handAt === null && !seeking) return;
    e.preventDefault();
    if (drag?.arms) spaceHands((drag.pinch ??= drag.spacing) * e.scale);
  },
  { passive: false },
);
stage.addEventListener(
  "gestureend",
  (e) => {
    if (handAt === null && !seeking) return;
    e.preventDefault();
    if (drag?.arms) drag.pinch = null;
  },
  { passive: false },
);
stage.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (handAt !== null || (seeking && !drag)) return;
    if (desktopMode && pointer && !drag && e.deltaY) {
      const p = pointer;
      pointer = null;
      settling = 0.85;
      grabContact(p, p.x, p.y);
    }
    if (drag?.arms) {
      if (window.pad || drag.pinch != null) return;
      const dy =
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1);
      spaceHands(drag.spacing * Math.exp(-dy * (e.ctrlKey ? 0.009 : 0.0025)));
    } else if (desktopMode && drag) {
      const depth = Math.max(0.05, drag.crosshair?.distance || drag.z);
      const direction = $("invertGrabWheel")?.checked ? -1 : 1;
      const dy =
        direction *
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1);
      const min = player ? sim.cameraRadius || 0.18 : 0.12;
      drag.depthScale = clamp(
        (drag.depthScale || 1) * Math.exp(clamp(dy * 0.002, -0.65, 0.65)),
        Math.min(1, min / depth),
        Math.max(2, 12 / depth),
      );
      updateGrip();
    } else if (
      player &&
      drag &&
      sim.outsideEye &&
      (drag.a === sim.top ||
        sim.limits.some((l) => !l.isLeg && (drag.a === l.c || drag.a === l.d)))
    ) {
      const start = Math.max(0.05, len(sub(drag.start, drag.cam.eye)));
      drag.depthScale = clamp(
        (drag.depthScale || 1) * Math.exp(clamp(e.deltaY * 0.002, -1, 1)),
        (sim.cameraRadius + drag.a.radius) / start,
        Math.max(1, 2.6 / start),
      );
      updateGrip();
    } else if (carry && !carry.attached) cancelApproach();
    else if (carry) {
      carry.reachGoal = null;
      carry.reach = clamp(
        carry.reach + e.deltaY * 0.001,
        carry.style === "cradle" ? 0.66 : 0.7,
        1.35,
      );
    } else if (flightEye)
      translateEye(mul(cam.forwardV, -clamp(e.deltaY * 0.0015, -0.35, 0.35)));
    else zoom = clamp(zoom * Math.exp(e.deltaY * 0.001), 0.38, 3.6);
    dirty = true;
  },
  { passive: false },
);
new ResizeObserver(() => (dirty = true)).observe(stage);
let overlayDirty = true;
function overlay() {
  const visible =
    !(window.pmxPlay && sim.ball) &&
    !!(
      $("colliders").checked ||
      $("support").checked ||
      $("skeleton").checked ||
      mouthHover ||
      pointer ||
      jawDrag?.second ||
      sim.pose.locks.size ||
      seeking ||
      drag ||
      fingerDrag
    );
  if (!visible && !overlayDirty) return;
  overlayDirty = visible;
  ctx.clearRect(0, 0, ov.width, ov.height);
  if (!visible) return;
  function spot(a, r, fill, edge) {
    let [x, y, z] = cam.project(a.p);
    if (z < 0.05) return;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  if ($("colliders").checked || $("support").checked) {
    ctx.save();
    ctx.lineCap = "round";
    for (const { a, b, r, group } of sim.capsules) {
      const [x, y, z, f] = cam.project(a.p),
        [u, v, w, h] = cam.project(b.p);
      if (Math.min(z, w) < 0.05) continue;
      const diameter = r * (f + h);
      const col =
        group === "thorax"
          ? "#2563eb"
          : group === "pelvis"
            ? "#8b5cf6"
            : group === "head"
              ? "#f59e0b"
              : "#089880";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(u + 0.01, v);
      ctx.lineWidth = diameter + 3;
      ctx.strokeStyle = col + "70";
      ctx.stroke();
      ctx.lineWidth = diameter;
      ctx.strokeStyle = "#c2f3ff44";
      ctx.stroke();
    }
    ctx.restore();
  }
  if ($("skeleton").checked) {
    ctx.beginPath();
    for (let [a, b] of sim.visible) {
      let [x, y, z] = cam.project(a.p),
        [u, v, w] = cam.project(b.p);
      if (Math.min(z, w) < 0.05) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(u, v);
    }
    for (const part of sim.hands?.visible || []) {
      const [x, y, z] = cam.project(part.p),
        [u, v, w] = cam.project(part.q);
      if (Math.min(z, w) > 0.05) {
        ctx.moveTo(x, y);
        ctx.lineTo(u, v);
      }
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#16295fa6";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#7affec";
    ctx.stroke();
    for (let a of sim.P) spot(a, 3.5, "white", "#3254de");
  }
  if ($("support").checked)
    for (const limb of sim.limits) {
      const a = limb.b;
      spot(
        a,
        Math.max(3, a.radius * cam.project(a.p)[3] * 0.84),
        "#ff96554a",
        "#ee7930",
      );
    }
  if (mouthHover || pointer?.corner || pointer?.centerLip || jawDrag?.second) {
    for (const corner of sim.surface.handles) {
      const active =
        corner === (pointer?.corner || mouthHover?.corner) ||
        corner === jawDrag?.corner ||
        corner === jawDrag?.second?.corner;
      spot(
        { p: corner.point() },
        active ? 4 : 2.5,
        active ? "#0fa980" : "#385df1",
        "white",
      );
    }
    if (sim.surface.jaw)
      spot({ p: sim.surface.jaw.point() }, 2.5, "#385df1", "white");
  } else if (pointer) {
    const { x, y } = pointer,
      d = sim.surface.hook?.hit.d || cam.dist;
    const rad =
      (sim.surface.settings.radius * stage.clientHeight * cam.scaleV[1]) /
      (2 * d);
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.strokeStyle = "#11b996";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  for (const a of sim.pose.locks.keys()) spot(a, 6, "#e19721", "white");
  if (seeking && !drag?.pair && !pointer && !fingerDrag) {
    const [x, y] = cursor || [stage.clientWidth / 2, stage.clientHeight / 2];
    const target = handUnderCursor(cam, x, y);
    for (const arm of sim.limits) {
      if (
        arm.isLeg ||
        drag?.arms?.includes(arm) ||
        sim.pose.fixed.has(arm.c) ||
        sim.pose.fixed.has(arm.d)
      )
        continue;
      const [u, v, z] = cam.project(mid(arm.c.p, arm.d.p));
      if (z < 0.03) continue;
      ctx.beginPath();
      ctx.arc(u, v, arm === target ? 10 : 6, 0, Math.PI * 2);
      ctx.fillStyle = arm === target ? "#00c69bba" : "#18335372";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "white";
      ctx.stroke();
    }
  }
  if (drag) {
    if (!drag.arms) {
      spot(drag.a, 7, "#4267ff88", "white");
      if (drag.pair) spot(drag.pair.a, 8, "#0eaf91cc", "white");
    }
    if (drag.turning) {
      const [x, y, z] = cam.project(drag.a.p);
      if (z > 0.05) {
        const { yaw, pitch } = drag.rotation;
        ctx.lineWidth = 2;
        for (const vertical of [false, true]) {
          const dx = vertical ? 9 : 32,
            dy = vertical ? 32 : 9,
            a = vertical ? pitch : yaw;
          ctx.beginPath();
          ctx.ellipse(x, y, dx, dy, 0, 0, 2 * Math.PI);
          ctx.strokeStyle = vertical ? "#0a9b81" : "#385df1";
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(
            x + dx * (vertical ? Math.cos(a) : Math.sin(a)),
            y + dy * (vertical ? Math.sin(a) : Math.cos(a)),
            3.5,
            0,
            2 * Math.PI,
          );
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fill();
        }
      }
    }
  }
  if (fingerDrag)
    spot({ p: fingerDrag.digit.parts.at(-1).q }, 4, "#11b996aa", "white");
}
const liveGrip = activeGripResponse();
const worldFPS = viewportFPS(stage);
function draw() {
  let w = stage.clientWidth,
    h = stage.clientHeight;
  if (!w || !h) return;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  for (let el of [world, ov])
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cam = camera();
  if (!window.pmxPlay || document.body.classList.contains("details")) meter();
  gpu.draw(cam, $("grid").checked);
  overlay();
  window.petHand?.draw();
  $("time").textContent = now.toFixed(2) + " s";
  return true;
}
async function tick(t) {
  if (window.studio?.editing) {
    worldFPS.sample(false);
    last = t;
    requestAnimationFrame(tick);
    return;
  }
  rightTouch.tick();
  driveUI();
  motionUI();
  let dt = clamp((t - last) / 1000, 0, 0.1);
  last = t;
  fly(dt);
  window.pad?.dolly(dt);
  window.petHand?.tick(t);
  if (handAt !== null && t >= handAt) leadHands();

  if (carry && !carry.attached) approach(dt);
  const posing =
    !!fingerDrag ||
    !!sim?.surface.hook?.palm ||
    sim?.hands?.digits.some((f) => f.paused);
  if (
    sim &&
    (running ||
      dirty ||
      pointer ||
      posing ||
      sim.surface.active ||
      sim.surface.posing ||
      settling > 0)
  ) {
    dirty = false;
    if (flightEye && drag) updateGrip(dt);
    if (flightEye && pointer && stage.clientHeight && stage.clientWidth)
      cam = camera();
    const surf = sim.surface;
    if (pointer && !drag?.arms && (pointer.moved || running)) {
      // Sampling can release the pointer when the hit jumps to a different surface.
      pointer.moved = false;
      sample();
    }
    surf.settings.g = sim.noGravity ? 0 : +$("grav").value;
    let updating =
      running || posing || surf.active || surf.posing || settling > 0;
    if (updating) {
      debt += dt * (running ? Number($("speed").value) : 1);
      if (running) window.castScene?.prepare();
      const owner = sim;
      let steps = 0;
      while (debt >= 1 / 120) {
        debt -= 1 / 120;
        steps++;
      }
      const batch =
        running && window.castScene?.dispatch?.(steps, +$("grav").value, dt);
      for (let step = 0; step < steps; step++) {
        surf.advance(1 / 120, running);
        const fingers = fingerDrag || (surf.hook?.palm ? surf.hook : null);
        if (running) {
          const support = stepCarry(1 / 120);
          if (sim.action) {
            sim.action.viewer = cam?.eye;
            if (surf.hook)
              sim.action.touch(
                surf.hook.hit.p,
                !!(
                  surf.hook.s?.head &&
                  !surf.hook.faceControl &&
                  (pointer || surf.hook.stroke) &&
                  !jawDrag &&
                  !drag
                ),
              );
            if (jawDrag)
              sim.action.touch(
                jawDrag.corner?.point?.() || surf.jaw?.point?.(),
              );
          }
          if (jawDrag) {
            driveFace(jawDrag, 1 / 120);
            driveFace(jawDrag.second, 1 / 120);
          }
          liveGrip.step(
            sim,
            1 / 120,
            surf.settings.g,
            drag,
            false,
            fingers,
            support,
            player ? support?.view?.eye || flightEye : null,
            palmTargets(1 / 120),
            sim.environment,
          );
          window.castScene?.others(1 / 120, +$("grav").value, batch);
          now += 1 / 120;
        } else if (posing) sim.poseFingers(1 / 120, fingers);
      }
      if (running || posing) surf.sync();
      if (running) surf.floorContacts(dt);
      if (batch) {
        surf.display(true);
        await batch.done;
        if (owner !== sim) {
          // A selection change can arrive while workers are finishing the frame.
          window.castScene?.finish(dt, batch);
          dirty = true;
          requestAnimationFrame(tick);
          return;
        }
      }
      if (running || batch) window.castScene?.finish(dt, batch);
      if (batch) updating = false;
      settling = Math.max(0, settling - dt);
    }
    const live = running || now > 0;
    if (updating || surf.needsDisplay(live)) surf.display(live);
    if (
      !drag &&
      !orbit &&
      !pointer &&
      !jawDrag &&
      !fingerDrag &&
      $("follow").checked
    ) {
      const to = center();
      focus = mix(focus, to, 1 - Math.exp(-dt * 5));
      if (len(sub(focus, to)) > 0.002) dirty = true;
    }
    worldFPS.sample(draw());
  } else worldFPS.sample(false);
  requestAnimationFrame(tick);
}
const pathKey = (s) =>
  s.replaceAll("\\", "/").normalize("NFC").toLowerCase().replace(/^\.\//, "");
async function loadModel(file, files = [], options = {}) {
  if (window.studio?.busy && !options.restore) {
    msg("请先完成当前编辑或读取", 2000);
    return;
  }
  const append = options.append ?? window.castScene?.append;
  const wasPOV = player;
  let ticket = ++serial;
  loading = true;
  $("ball").textContent = "取消加载";
  msg("正在载入模型和贴图…");
  try {
    const saved = typeof file === "string",
      sourceId = saved ? file : null;
    if (saved) {
      [file, ...files] = await window.modelLibrary.retrieve(file);
      if (ticket !== serial) return;
    }
    async function remember(r, dependencies) {
      if (!window.modelLibrary) return;
      if (saved) window.modelLibrary.updatePreview(sourceId, r);
      const card = saved
        ? await window.modelLibrary.card(sourceId)
        : await window.modelLibrary.remember(file, dependencies, r);
      if (ticket !== serial) return;
      r.assetId = card.id;
      if (r.drive) window.studio.place(r, card, options, wasPOV);
      return r;
    }
    async function character(args, deps) {
      if (window.studio) {
        let [model, r, images] = args;
        if (!saved) r.surface = hybridSurface(model, r, images);
        const card = saved
          ? await window.modelLibrary.card(sourceId)
          : await window.modelLibrary.remember(file, deps, r);
        if (ticket !== serial) return;
        const profile =
          (options.restore ? options.profile : card.profile) || {};
        if (profile.manualParts?.length) {
          ({ model, r } = rebuildBinding(
            model,
            r,
            profile.manualParts,
            images,
          ));
          args[0] = model;
          args[1] = r;
        }
        r.assetId = card.id;
        if (options.edit || card.draft) {
          window.studio.edit({
            model,
            r,
            args,
            title: card.title,
            profile,
            draft: !!card.draft,
            detached: true,
          });
          return r;
        }
        install(...args, append);
        storedModel = args;
        window.studio.place(r, { ...card, profile }, options, wasPOV);
        if (saved) window.modelLibrary.updatePreview(sourceId, r);
        return r;
      }
      install(...args, append);
      storedModel = args;
      return await remember(args[1], deps);
    }
    if (file && /\.(vrm|glb|fbx)$/i.test(file.name)) {
      if (!window.readAsset) throw Error("导入器尚未加载");
      const asset = await window.readAsset(file, files);
      if (ticket !== serial) return;
      const { model, images, missing, avatar } = asset;
      if (!avatar) {
        const prop = window.castScene.addProp(asset);
        await remember(prop, asset.dependencies);
        msg(
          (/\.glb$/i.test(file.name)
            ? "未识别人形骨骼，已作为物件放入"
            : "已放入静态网格") +
            " · 按 Q 编辑或删除" +
            (missing ? " · 部分贴图缺失" : ""),
          3600,
        );
        return prop;
      }
      const args = [model, rig(model), images, missing, file];
      return await character(args, asset.dependencies);
    }
    const model = parsePMX(await file.arrayBuffer(), true);
    const r = rig(model);
    const dependencies = new Set();
    let keys = files.map((f) =>
        pathKey(f.libraryPath || f.webkitRelativePath || f.name),
      ),
      dir = pathKey(file.libraryPath || file.webkitRelativePath || file.name)
        .split("/")
        .slice(0, -1);
    let use = new Set(
        model.mats
          .filter((m) => (m.color[3] > 0.01 || m.expressionLayer) && m.tex >= 0)
          .map((m) => m.tex),
      ),
      missing = 0;
    let images = [];
    for (let i of use) {
      if (ticket !== serial) return;
      let key = pathKey(model.textures[i] || ""),
        path = dir.slice();
      for (let s of key.split("/"))
        if (s === "..") path.pop();
        else if (s && s !== ".") path.push(s);
      let j = keys.indexOf(path.join("/"));
      if (j < 0) j = keys.findIndex((s) => s === key || s.endsWith("/" + key));
      if (j < 0)
        j = keys.findIndex((s) => s.split("/").pop() === key.split("/").pop());
      let url = j >= 0 ? URL.createObjectURL(files[j]) : null;
      if (!url) {
        missing++;
        continue;
      }
      if (file) dependencies.add(files[j]);
      try {
        let img = new Image();
        img.src = url;
        await img.decode();
        const scale = 2048 / Math.max(img.width, img.height);
        if (scale < 1) {
          const map = document.createElement("canvas");
          map.width = Math.max(1, Math.round(img.width * scale));
          map.height = Math.max(1, Math.round(img.height * scale));
          map.getContext("2d").drawImage(img, 0, 0, map.width, map.height);
          images[i] = map;
        } else images[i] = img;
      } catch {
        missing++;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (ticket !== serial) return;
    return await character([model, r, images, missing, file], dependencies);
  } catch (e) {
    if (ticket === serial) {
      msg("载入失败 · " + e.message, sim ? 7000 : 0);
      console.error(e);
    }
  } finally {
    if (ticket === serial) {
      loading = false;
      $("ball").textContent = sim?.ball
        ? storedModel
          ? "返回角色"
          : "载入角色"
        : "返回空场景";
    }
  }
}
function choose(list) {
  let files = Array.from(list),
    models = files.filter((f) =>
      (window.readAsset ? /\.(pmx|vrm|glb|fbx)$/i : /\.pmx$/i).test(f.name),
    );
  if (!models.length) {
    msg(
      window.readAsset
        ? "请选择 PMX、VRM、GLB 或 FBX 文件。"
        : "没有找到 PMX，请先解压模型文件。",
      4200,
    );
    return;
  }
  let sel = $("variants");
  sel.hidden = models.length < 2;
  sel.replaceChildren(...models.map((f, i) => new Option(f.name, i)));
  sel.onchange = () => loadModel(models[+sel.value], files);
  if (models.length > 1 && window.readAsset) {
    sel.prepend(new Option("选择模型…", ""));
    sel.value = "";
    sel.onchange = () => {
      if (sel.value !== "") loadModel(models[+sel.value], files);
    };
    if ($("roster")?.getAttribute("aria-expanded") === "false")
      $("roster").click();
    return;
  }
  loadModel(models[0], files);
}
for (let [button, input] of [
  ["single", "files"],
  ["folder", "dir"],
]) {
  $(button).onclick = () => $(input).click();
  $(input).onchange = () => {
    if ($(input).files.length) choose($(input).files);
    $(input).value = "";
  };
}
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (!window.studio?.drop(e)) choose(e.dataTransfer.files);
};
window.onerror = (s, _, l) => msg("运行错误 · " + s + " (" + l + ")");
try {
  gpu = renderer(world);
  requestAnimationFrame(tick);
  showBall();
} catch (e) {
  msg(e.message);
}
