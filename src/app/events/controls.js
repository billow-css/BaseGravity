"use strict";
// controls: functions share the classic-script application scope.
function msg(text = "", timeout = 0) {
  clearTimeout(msg.timer);
  $("msg").hidden = !text;
  $("msg").textContent = text;
  if (timeout) msg.timer = setTimeout(() => msg(), timeout);
}

function experimentsOn() {
  return experimentalPlay?.checked === true;
}

function driveUI() {
  if (!driveToggle) return;
  const d = sim?.drive;
  driveToggle.disabled = !d || sim.statue;
  const shortcut = $("do-activeRag");
  if (shortcut) {
    if (shortcut.disabled !== driveToggle.disabled)
      shortcut.disabled = driveToggle.disabled;
    const title = !d?.enabled ? "主动驱动 · 已关闭" :
      window.worldKernel?.using(sim) ? "主动驱动 · 已开启" :
      d.adaptive ? "主动驱动 · 连续步态" : "主动驱动 · 未开启连续步态";
    if (shortcut.title !== title) {
      shortcut.title = title;
      shortcut.setAttribute("aria-label", title);
    }
    const pressed = String(!!d?.enabled);
    if (shortcut.getAttribute("aria-pressed") !== pressed)
      shortcut.setAttribute("aria-pressed", pressed);
  }
  driveToggle.checked = !!d?.enabled;
  drivePower.disabled = !d?.enabled || sim.statue;
  if (riseToggle) {
    riseToggle.disabled = drivePower.disabled;
    riseToggle.checked = !!d?.autoRise;
  }
  const value = Math.round((d?.strength ?? 1) * 100);
  if (+drivePower.value !== value) drivePower.value = value;
  const status = !d
    ? "仅限角色"
    : sim.statue
      ? "姿态固定"
      : !d.enabled
        ? "已关闭"
        : {
            reachPlayer: "伸手借力",
            assisted: "辅助起身",
            seat: "坐稳",
            kneel: "跪姿",
            follow: "跟随拉力",
            step: "迈步稳身",
            stand: "站立",
            recover: "回正中",
            brace: "伸手支撑",
            fallen: "已倒地",
            plant: "手掌落地",
            support: "撑起上身",
            gather: "收腿",
            rising: "起身中",
            motion: "跟随动作",
            air: "腾空",
            free: "放松",
          }[d.phase] || "准备";
  if ($("balanceState").textContent !== status)
    $("balanceState").textContent = status;
  if ($("muscleValue").textContent !== value + "%")
    $("muscleValue").textContent = value + "%";
}

function updateState() {
  const count = sim?.pose.locks.size || 0;
  const label = running
    ? drag?.turning
      ? "旋转中"
      : drag
        ? "抓取中"
        : "模拟中"
    : now
      ? "已暂停"
      : "就绪";
  const action = drag?.arms
    ? drag.pair
      ? "双手联动"
      : drag.a.label + "已连接"
    : seeking
      ? "选择手部"
      : carry && !carry.attached
        ? "靠近中"
        : carry?.lowering
          ? "放下中"
          : carry?.lying
            ? carry.tilt < 0
              ? "左侧身"
              : carry.tilt > 0
                ? "右侧身"
                : carry.prone
                  ? "俯身支撑"
                  : "后仰支撑"
            : carry?.style === "cradle"
              ? "横向托举"
              : carry
                ? "直立支撑"
                : "第一人称";
  $("state").textContent =
    (player ? action + " · " : "") +
    label +
    (count ? " · 已锁定 " + count : "");
}


function pushLabel() {
  if (!player || sim.ball || !experimentsOn()) return "↗　施加推力";
  if (!carry) return "角色托举 H";
  if (!carry.attached) return "取消 H";
  return carry.lowering ? "放下中" : "放下 H";
}
