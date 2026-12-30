"use strict";
// Initialization order is significant; see index.html.
setupParameters();
bindAppButton("ball");
const rightTouch = makeRightTouch();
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
    beginSidePress(hit, c, digit);
    const selected = !held.has(turnCode) && mouthTarget(x, y, hit);
    c.faceControl = !!selected;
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
      cam,
      digit,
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
    // A small slide applies friction. Larger pulls keep that contact
    // attached while the skeletal grip takes over the external force.
    if (
      Math.hypot(dx, dy) < (p.corner ? 3 : p.digit ? 5 : 12)
    ) {
      p.x = x;
      p.y = y;
      p.moved = true;
      dirty = true;
      return;
    }
    if (p.corner || p.digit) sim.surface.end();
    pointer = null;
    settling = 0.85;
    if (p.corner) {
      jawDrag = faceHandle(p.corner, p.x0, p.y0, p.cam);
      stage.style.cursor = "move";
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
        spreadStart: digit.spread,
        curl: digit.curl,
        spread: digit.spread,
        side: dot(side, p.cam.rightV) < 0 ? -1 : 1,
        span: clamp(digit.length * f, 36, 94),
      };
    } else {
      grabContact(p, x, y);
    }
  }
  if (jawDrag) {
    moveFace(jawDrag, x, y);
    return;
  }
  if (fingerDrag) {
    const d = fingerDrag,
      dx = x - d.x,
      dy = y - d.y;
    if (d.touch) moveHeldHand(d.touch, dx, dy, Math.min(24, d.span * 0.36));
    if (d.touch || Math.hypot(dx, dy) < d.span * 1.8) {
      d.curl = clamp(d.start + (dy * 1.56) / d.span, -0.2, 1);
      d.spread = clamp(d.spreadStart + (dx * 0.36 * d.side) / d.span, -0.22, 0.22);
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
stage.onpointercancel = stage.onlostpointercapture = () => finishTouch(false);
stage.onpointerup = (e) => {
  if (e?.button !== 4) finishTouch(true);
};
stage.oncontextmenu = (e) => e.preventDefault();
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
// ResizeObserver runs before paint. Do not present a stretched old frame
// while the simulation is paused or waiting for a worker.
new ResizeObserver(() => {
  dirty = true;
  if (!desktopMode || !gpu || !cam || window.studio?.editing) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, window.pad?.maxDpr ?? 2);
  if (w && h && (cam.w !== w || cam.h !== h ||
      ov.width !== Math.round(w*dpr) || ov.height !== Math.round(h*dpr))) {
    draw();
    window.povMouse?.resize();
  }
}).observe(stage);
