"use strict";
// face: functions share the classic-script application scope.
function mouthTarget(x, y, hit, touch = false, exclude = null) {
  const s = sim.surface;
  const corner = hit && s.faceRegion(hit, exclude);
  return corner ? { corner, u: x, v: y } : null;
}

function hoverMouth(x, y) {
  const s = sim.surface;
  if (sim.ball || !s.faceRegion) return;
  // Only a broad phase. The actual decision uses the visible triangle.
  const [u, v, z, f] = cam.project(sim.top.p);
  const near = z > 0 && Math.hypot(x - u, y - v) < f * Math.max(.38, 2 * sim.top.radius);
  const hit = near ? s.pick(cam.eye, ray(x, y)) : null;
  const target = mouthTarget(x, y, hit);
  if (target || mouthHover) {
    mouthHover = target;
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
  return { corner, out, up, x, y, view, pixelsPerMeter: f, span: clamp(0.032 * f, 16, 78) };
}

function tension(d, x, y) {
  if (!d.view) return;
  const handle = d.corner || sim.surface.jaw;
  if (!handle) return;
  // Keep the initial contact in head space. Reusing the deformed mesh
  // here would feed the mouth's own animation back into the spring.
  if (!d.pull) {
    const start = handle.point().slice();
    const arm = sub(start, sim.top.p);
    const depth = d.view.project(start)[2];
    const span = clamp(len(d.view.move(d.span, 0, depth)), 0.024, 0.065);
    d.pull = {
      a: sim.top, start, span, normal: d.view.forwardV,
      faceLocal: sim.cranium.rotation.map(axis => dot(axis, arm)),
    };
  }
  const p = d.pull;
  const units = p.span / d.span;
  const delta = add(mul(d.view.rightV, (x - d.x) * units),
                    mul(d.view.upV, (d.y - y) * units));
  p.target = add(p.start, delta);
  if (handle.dragMeters) {
    handle.dragMeters((x - d.x) / d.pixelsPerMeter, (d.y - y) / d.pixelsPerMeter,
      d.view.rightV, d.view.upV);
  } else if (!d.both && handle.fit)
    handle.fit((x - d.x) / d.span, (d.y - y) / d.span, d.view.rightV, d.view.upV);
}

function faceGrip(d) {
  if (!d) return null;
  const pressure = sim.surface.settings.pressure;
  if (!pressure) return null;
  const left = d.pull, right = d.second?.pull;
  if (!left || !right) {
    const pull = left || right;
    if (pull) pull.pressure = pressure;
    return pull || null;
  }
  // Opposing pinch gestures stay local. Shared travel leads the head.
  return {
    a: sim.top, start: left.start, pressure, normal: left.normal,
    span: (left.span + right.span) / 2,
    target: mid(left.target, right.target),
    faceLocal: mid(left.faceLocal, right.faceLocal),
  };
}

function moveFace(d, x, y) {
  tension(d, x, y);
  if (d.corner.dragMeters) { dirty = true; return; }
  const delta = [(x - d.x) / d.span, (y - d.y) / d.span, 0];
  const c = dot(d.out, d.up),
    denom = 1 - c * c;
  const a = dot(delta, d.out),
    b = dot(delta, d.up);
  if (denom > 0.12) d.corner.set((a - b * c) / denom, (b - a * c) / denom);
  else d.corner.set(a, b);
  dirty = true;
}
