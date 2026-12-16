"use strict";
// overlay: functions share the classic-script application scope.
function overlay() {
  const visible =
    !(window.pmxPlay && sim.ball) &&
    !!(
      $("colliders").checked ||
      $("support").checked ||
      $("skeleton").checked ||
      mouthHover ||
      pointer ||
      jawDrag?.second ||
      sim.pose.locks.size ||
      seeking ||
      drag ||
      fingerDrag
    );
  if (!visible && !overlayDirty) return;
  overlayDirty = visible;
  ctx.clearRect(0, 0, ov.width, ov.height);
  if (!visible) return;
  function spot(a, r, fill, edge) {
    let [x, y, z] = cam.project(a.p);
    if (z < 0.05) return;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  if ($("colliders").checked || $("support").checked) {
    ctx.save();
    ctx.lineCap = "round";
    for (const { a, b, r, group } of sim.capsules) {
      const [x, y, z, f] = cam.project(a.p),
        [u, v, w, h] = cam.project(b.p);
      if (Math.min(z, w) < 0.05) continue;
      const diameter = r * (f + h);
      const col =
        group === "thorax"
          ? "#2563eb"
          : group === "pelvis"
            ? "#8b5cf6"
            : group === "head"
              ? "#f59e0b"
              : "#089880";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(u + 0.01, v);
      ctx.lineWidth = diameter + 3;
      ctx.strokeStyle = col + "70";
      ctx.stroke();
      ctx.lineWidth = diameter;
      ctx.strokeStyle = "#c2f3ff44";
      ctx.stroke();
    }
    ctx.restore();
  }
  if ($("skeleton").checked) {
    ctx.beginPath();
    for (let [a, b] of sim.visible) {
      let [x, y, z] = cam.project(a.p),
        [u, v, w] = cam.project(b.p);
      if (Math.min(z, w) < 0.05) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(u, v);
    }
    for (const part of sim.hands?.visible || []) {
      const [x, y, z] = cam.project(part.p),
        [u, v, w] = cam.project(part.q);
      if (Math.min(z, w) > 0.05) {
        ctx.moveTo(x, y);
        ctx.lineTo(u, v);
      }
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#16295fa6";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#7affec";
    ctx.stroke();
    for (let a of sim.P) spot(a, 3.5, "white", "#3254de");
  }
  if ($("support").checked)
    for (const limb of sim.limits) {
      const a = limb.b;
      spot(
        a,
        Math.max(3, a.radius * cam.project(a.p)[3] * 0.84),
        "#ff96554a",
        "#ee7930",
      );
    }
  if (mouthHover || pointer?.corner || pointer?.centerLip || jawDrag?.second) {
    for (const corner of sim.surface.handles) {
      const active =
        corner === (pointer?.corner || mouthHover?.corner) ||
        corner === jawDrag?.corner ||
        corner === jawDrag?.second?.corner;
      spot(
        { p: corner.point() },
        active ? 4 : 2.5,
        active ? "#0fa980" : "#385df1",
        "white",
      );
    }
    if (sim.surface.jaw)
      spot({ p: sim.surface.jaw.point() }, 2.5, "#385df1", "white");
  } else if (pointer) {
    const { x, y } = pointer,
      d = sim.surface.hook?.hit.d || cam.dist;
    const rad =
      (sim.surface.settings.radius * stage.clientHeight * cam.scaleV[1]) /
      (2 * d);
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.strokeStyle = "#11b996";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  for (const a of sim.pose.locks.keys()) spot(a, 6, "#e19721", "white");
  if (seeking && !drag?.pair && !pointer && !fingerDrag) {
    const [x, y] = cursor || [stage.clientWidth / 2, stage.clientHeight / 2];
    const target = handUnderCursor(cam, x, y);
    for (const arm of sim.limits) {
      if (
        arm.isLeg ||
        drag?.arms?.includes(arm) ||
        sim.pose.fixed.has(arm.c) ||
        sim.pose.fixed.has(arm.d)
      )
        continue;
      const [u, v, z] = cam.project(mid(arm.c.p, arm.d.p));
      if (z < 0.03) continue;
      ctx.beginPath();
      ctx.arc(u, v, arm === target ? 10 : 6, 0, Math.PI * 2);
      ctx.fillStyle = arm === target ? "#00c69bba" : "#18335372";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "white";
      ctx.stroke();
    }
  }
  if (drag) {
    if (drag.cloth) {
      const { hit, taut } = drag.cloth;
      const p = hit.ids.reduce((sum, id, k) =>
        add(sum, mul(sim.surface.pt(id), hit.w[k])), [0, 0, 0]);
      spot({ p }, 5, taut ? "#ed9233" : "#289e93", "white");
    } else if (!drag.arms) {
      spot(drag.a, 7, "#4267ff88", "white");
      if (drag.pair) spot(drag.pair.a, 8, "#0eaf91cc", "white");
    }
    if (drag.turning) {
      const [x, y, z] = cam.project(drag.a.p);
      if (z > 0.05) {
        const { yaw, pitch } = drag.rotation;
        ctx.lineWidth = 2;
        for (const vertical of [false, true]) {
          const dx = vertical ? 9 : 32,
            dy = vertical ? 32 : 9,
            a = vertical ? pitch : yaw;
          ctx.beginPath();
          ctx.ellipse(x, y, dx, dy, 0, 0, 2 * Math.PI);
          ctx.strokeStyle = vertical ? "#0a9b81" : "#385df1";
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(
            x + dx * (vertical ? Math.cos(a) : Math.sin(a)),
            y + dy * (vertical ? Math.sin(a) : Math.cos(a)),
            3.5,
            0,
            2 * Math.PI,
          );
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fill();
        }
      }
    }
  }
  if (fingerDrag)
    spot({ p: fingerDrag.digit.parts.at(-1).q }, 4, "#11b996aa", "white");
}
