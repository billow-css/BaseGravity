"use strict";
// release: functions share the classic-script application scope.
function releaseTouch() {
  if (carry?.sidePress) carry.sidePress = carry.sideTap = null;
  fingerDrag = null;
  if (jawDrag?.second?.corner) jawDrag.second.corner.set(0, 0);
  else if (jawDrag?.second) sim.surface.jaw.target = 0;
  if (jawDrag?.both) for (const c of jawDrag.both) c.set(0, 0);
  else if (jawDrag?.corner) jawDrag.corner.set(0, 0);
  else if (jawDrag) sim.surface.jaw.target = 0;
  if (jawDrag) sim.surface.jaw?.release?.();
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

function finishTouch(commit) {
  if (seeking) {
    releaseTouch();
    return;
  }
  if (commit) {
    attachPalms();
    finishSidePress(drag);
  }
  release();
}

function spaceHands(distance) {
  if (!Number.isFinite(distance)) return;
  drag.spacing = clamp(distance, 0.16, 0.64);
  updateGrip();
  dirty = true;
}
