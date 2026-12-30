"use strict";
// Initialization order is significant; see index.html.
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
const palmPins = new Map();
for (const id of ["playerToggle", "cradle", "upright", "lying", "prone", "closeHold"])
  bindAppButton(id);
closeHolds();
const experimentalPlay = $("experimentalPlay");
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
for (const id of ["reset", "play", "home", "push"]) bindAppButton(id);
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
for (const button of $("profiles").children)
  button.onclick = () => updateControls(jointPresets[button.dataset.preset]);
for (const id of Object.keys(jointValues))
  $(id).oninput = () => updateControls({ [id]: +$(id).value });
updateControls(jointValues);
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
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.keyCode === 229) return;
  if (desktopMode && e.target !== stage) return;
  // Treat the focused Mac viewport as a game surface. WKWebView otherwise
  // sends printable keys (including autorepeat) back to the responder chain.
  if (e.target === stage && window.BGBundle?.platform === "macos" &&
      e.key !== "Dead" && (e.key?.length === 1 || /^Key[A-Z]$/.test(e.code) || e.code === "Space"))
    e.preventDefault();
  if (e.repeat) return;
  if (!desktopMode && e.code === "Escape" && (!sim?.ball || loading)) {
    showBall();
    return;
  }
  if (e.code === "Escape" && player) {
    if (!desktopMode) home();
    return;
  }
  if (
    e.target.isContentEditable ||
    ["SELECT", "TEXTAREA"].includes(e.target.tagName) ||
    (e.target.tagName === "INPUT" &&
      !["range", "checkbox"].includes(e.target.type))
  )
    return;
  if (!desktopMode && e.code === "KeyV") {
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
    if (!e.repeat && canLead()) handAt = (e.timeStamp ?? last) + 350;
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
  if (e.code === (desktopMode ? "Home" : "KeyF") && sim && (!desktopMode || !player)) {
    e.preventDefault();
    resetCamera();
    return;
  }
  if (!desktopMode && e.code === "Space") {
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
  if (!desktopMode && e.code === "KeyR" && (sim?.pose.locks.size || window.castScene?.multi)) {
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
      if (e.button === 2 && !e.altKey && (drag || pointer?.a)) {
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
      if (!drag.sideTilt && (!window.explore || carry)) attachPalms();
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
