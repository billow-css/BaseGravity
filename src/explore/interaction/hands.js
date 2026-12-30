"use strict";
// hands: functions share the classic-script application scope.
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

function handUnderCursor(view, x, y, rig = sim) {
  let best = null;
  for (const arm of rig.limits) {
    if (
      arm.isLeg ||
      drag?.arms?.includes(arm) ||
      rig.pose.fixed.has(arm.c) ||
      rig.pose.fixed.has(arm.d)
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
    for (const f of rig.hands?.digits || [])
      if (f.hand === arm.d) {
        for (const part of f.parts) segment(part.p, part.q, 0.022, 0.017);
      }
  }
  return best?.arm;
}

// While reaching through clothing, keep the nearest projected hand. Only a
// click can change the active character. A second hand belongs to that rig.
function aimedHand(view, x, y) {
  let result, depth = Infinity;
  const cast = window.castScene;
  if (!drag && !carry && cast?.actors.length > 1 && window.povMouse?.active) {
    for (const actor of cast.actors) {
      if (actor.r.statue) continue;
      const arm = handUnderCursor(view, x, y, actor.r);
      if (!arm) continue;
      const z = view.project(arm.d.p)[2];
      if (z > 0 && z < depth) {
        result = { actor, arm, r: actor.r };
        depth = z;
      }
    }
    return result;
  }
  const arm = handUnderCursor(view, x, y);
  if (arm) return { arm, r: sim };
}

function nearHands() {
  if (!seeking || pointer || fingerDrag || drag?.pair || (!drag && !canLead()))
    return false;
  const view = camera(),
    [x, y] = cursor || [stage.clientWidth / 2, stage.clientHeight / 2];
  const hit = aimedHand(view, x, y);
  if (!hit) return false;
  const { arm } = hit;
  if (hit.r !== sim) {
    window.castScene.activate(hit.actor);
    seeking = true;
    cursor = [x, y];
  }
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
      sideTilt: sideTouchReady() ? carry.tilt : 0,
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
