"use strict";
// Initialization order is significant; see index.html.
let overlayDirty = true;
const liveGrip = activeGripResponse();
const worldFPS = viewportFPS(stage);
const pathKey = (s) =>
  s.replaceAll("\\", "/").normalize("NFC").toLowerCase().replace(/^\.\//, "");
for (let [button, input] of [
  ["single", "files"],
  ["folder", "dir"],
]) {
  $(button).onclick = () => $(input).click();
  $(input).onchange = () => {
    if ($(input).files.length) choose($(input).files);
    $(input).value = "";
  };
}
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (!window.studio?.drop(e)) choose(e.dataTransfer.files);
};
window.onerror = (s, _, l) => msg("运行错误 · " + s + " (" + l + ")");
try {
  gpu = renderer(world);
  requestAnimationFrame(tick);
  showBall();
} catch (e) {
  msg(e.message);
}
