"use strict";
// face: functions share the classic-script application scope.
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
