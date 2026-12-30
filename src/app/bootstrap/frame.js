"use strict";
// frame: functions share the classic-script application scope.
function draw() {
  let w = stage.clientWidth,
    h = stage.clientHeight;
  if (!w || !h) return;
  let dpr = Math.min(window.devicePixelRatio || 1, window.pad?.maxDpr ?? 2);
  const video = window.viewVideo;
  for (const el of [world, ov]) {
    const view = el === world && video?.recording;
    const width = Math.max(Math.round(w * dpr), view ? video.width : 0);
    const height = Math.max(Math.round(h * dpr), view ? video.height : 0);
    if (el.width !== width) el.width = width;
    if (el.height !== height) el.height = height;
  }
  ctx.setTransform(ov.width / w, 0, 0, ov.height / h, 0, 0);
  cam = camera(w, h);
  const editor = window.anchorEditor;
  if (editor?.active) cam = editor.nav.project(cam);
  if (!window.pmxPlay || document.body.classList.contains("details")) meter();
  const grid = $("grid").checked;
  window.explore?.pose(cam);
  video?.frame(grid);
  if (editor?.active) editor.detail.render();
  gpu.draw(cam, grid);
  window.workbench?.paint(cam);
  if (window.anchorEditor?.active) window.anchorEditor.draw();
  else {
    overlay();
    window.petHand?.draw();
  }
  $("time").textContent = window.workbench ? deskClock(now) : now.toFixed(2) + " s";
  return true;
}

async function tick(t) {
  if (window.anchorEditor?.active) {
    const elapsed = clamp((t - last) / 1000, 0, 0.1);
    last = t;
    window.anchorEditor.tick(elapsed);
    requestAnimationFrame(tick);
    return;
  }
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
  window.bakerPanel?.refresh();
  let dt = clamp((t - last) / 1000, 0, 0.1);
  last = t;
  fly(dt);
  window.workbench?.tick(t);
  window.explore?.tick(t);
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
    if (!running && window.worldKernel)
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
      const budget = window.workbench?.mcp?.budget;
      if (running && budget) debt = Math.min(4, budget) / 120;
      const kernel = window.worldKernel;
      if (running && kernel && window.castScene?.actors.length) {
        // Bound catch-up. While a batch is in flight the camera and
        // pointer still render, with no second batch queued behind it.
        debt = Math.min(debt, 4 / 120);
        updating = kernel.schedule(window.castScene.actors, Math.floor(debt * 120));
      }
    }
    if (updating) {
      if (running) window.castScene?.prepare();
      const owner = sim, stepRequest = window.workbench?.mcp?.stepRequest;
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
            // Looking at the moving lip would feed its own motion back
            // into the neck. Keep grab priority without a self-gaze target.
            if (jawDrag && sim.drive.enabled) sim.drive.touched = true;
          }
          liveGrip.step(
            sim,
            1 / 120,
            gravity,
            drag && window.pad?.touchGrip ? window.pad.touchGrip(drag) : drag || faceGrip(jawDrag),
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
      if (stepRequest && running) stepRequest.advance(steps);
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
