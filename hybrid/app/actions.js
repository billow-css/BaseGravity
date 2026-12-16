"use strict";
// Actions belong to the application, not to the presence of a DOM button.
function runAppAction(id) {
  switch (id) {
    case "play": return play();
    case "reset": return reset();
    case "home": return sim && resetCamera();
    case "playerToggle": return togglePlayer();
    case "push": return player && !sim.ball ? chooseHold() : push();
    case "cradle": case "upright": case "lying": case "prone": return lift(id);
    case "closeHold": return closeHolds();
    case "single": return $("files").click();
    case "folder": return $("dir").click();
    case "ball":
      if (loading || !sim?.ball) return showBall();
      if (storedModel) return install(...storedModel);
      return $("files").click();
    case "activeRag":
      if (!driveToggle || driveToggle.disabled) return;
      driveToggle.checked = !driveToggle.checked;
      return driveToggle.onchange?.();
    default: throw new Error("Unknown application action: " + id);
  }
}

function bindAppButton(id) {
  const button = $(id);
  if (button) button.onclick = () => runAppAction(id);
}
