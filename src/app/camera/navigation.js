"use strict";
// navigation: functions share the classic-script application scope.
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
      // Answer a single offered hand through the existing grip. Do not
      // add another constraint, move the viewer or fight a manual offset.
      if (drag.sideTilt && !drag.pair && !pointer && !fingerDrag && !d.shift &&
          sideTouchReady() && carry.tilt === drag.sideTilt) {
        const age = now - d.since;
        const pulse = carryBlend(.28, .94, age) * (1 - carryBlend(1.25, 2.15, age));
        const delta = sub(sim.trunk.chest.p, d.target);
        const gain = Math.min(.42, .10 / (len(delta) || 1));
        d.target = add(d.target, mul(delta, pulse * gain * clamp(sim.drive.strength, 0, 1)));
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
