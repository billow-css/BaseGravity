"use strict";
// parameters: functions share the classic-script application scope.
function updateControls(values) {
  Object.assign(jointValues, values);
  for (const [id, val] of Object.entries(jointValues)) {
    $(id).value = val;
    $(id + "Out").textContent = val + "%";
    $(id).setAttribute("aria-valuetext", val + "%");
  }
  $("profileName").textContent = "自定义";
  for (const btn of $("profiles").children) {
    const set = jointPresets[btn.dataset.preset];
    const selected = Object.keys(set).every((k) => set[k] === jointValues[k]);
    btn.setAttribute("aria-pressed", String(selected));
    if (selected) $("profileName").textContent = btn.textContent;
  }
  const deg = (x) => {
    const end = x * jointValues.range / 100;
    return Math.round(end * jointValues.freeRange / 100) + "°→" + Math.round(end) + "°";
  };
  $("angles").textContent =
    "自然 → 极限 · 手肘 " +
    deg((jointCalibration.elbow[1] * 180) / Math.PI) +
    " · 膝盖 " +
    deg((jointCalibration.knee[1] * 180) / Math.PI) +
    "\n手腕 " +
    deg(jointCalibration.wrist[1]*180/Math.PI) +
    " · 脚踝 " +
    deg(jointCalibration.ankle[1]*180/Math.PI) +
    "\n转头 " +
    deg(neckLimits.turn) +
    " · 侧倾 " +
    deg(neckLimits.side);
  if (sim) {
    sim.tune(jointValues);

    dirty = true;
  }
}

function updateSoft() {
  const softness = +$("softness").value;
  $("softnessOut").textContent = softness + "%";
  if (sim) sim.tune({ softness });
}

function setupParameters() {
  for (const [key, id, unit, scale] of [
    ["pressure", "power", "%", 0.01],
    ["radius", "radius", " cm", 0.01],
    ["stiffness", "spring", " N/m", 1],
    ["friction", "dragF", "%", 0.01],
    ["cloth", "cloth", "%", 0.01],
  ]) {
    $(id).oninput = () => {
      $(id + "Out").textContent = $(id).value + unit;
      if (sim) sim.surface.settings[key] = Number($(id).value) * scale;
      dirty = true;
    };
    $(id).oninput();
  }
  $("heat").onchange = () => {
    if (sim) sim.surface.settings.heat = $("heat").checked;
    dirty = true;
  };
  $("heat").onchange();
  $("support").onchange = () => (dirty = true);
}
