"use strict";
// frame: functions share the classic-script application scope.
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
  window.worldKernel?.refresh?.();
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
    if (!running && window.worldKernel?.config.version === 2)
      window.castScene?.prepare();
    const surf = sim.surface;
    if (pointer && !drag?.arms && (pointer.moved || running)) {
      // Sampling can release the pointer when the hit jumps to a different surface.
      pointer.moved = false;
      sample();
    }
    const gravity = sim.noGravity ? 0 : +$("grav").value;
    surf.settings.g = window.worldKernel?.using(sim) ? 0 : gravity;
    let updating =
      running || posing || surf.active || surf.posing || settling > 0;
    if (updating) {
      debt += dt * (running ? Number($("speed").value) : 1);
      const kernel = window.worldKernel;
      if (running && kernel?.config.version === 2 && window.castScene?.actors.length) {
        // Bound catch-up. While a batch is in flight the camera and
        // pointer still render, with no second batch queued behind it.
        debt = Math.min(debt, 4 / 120);
        updating = kernel.schedule(window.castScene.actors, Math.floor(debt * 120));
      }
    }
    if (updating) {
      if (running) window.castScene?.prepare();
      const owner = sim;
      const steps = Math.floor(debt * 120);
      debt -= steps / 120;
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
            gravity,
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
