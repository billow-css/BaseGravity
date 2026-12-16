"use strict";
// inspection: functions share the classic-script application scope.
function ray(x, y) {
  return unit(
    add(
      cam.forwardV,
      cam.move(x - stage.clientWidth / 2, y - stage.clientHeight / 2, 1),
    ),
  );
}

function sample() {
  if (!pointer || pointer.contact?.faceControl) return;
  const { x, y } = pointer,
    s = sim.surface,
    hit = s.pick(cam.eye, ray(x, y));
  if (!hit) {
    s.end();
    return;
  }
  if (s.hook && running && Math.abs(hit.d - s.hook.hit.d) > 0.23) {
    release();
    return;
  }
  if (s.hook) s.slide(hit);
  else s.start(hit);
  pointer.contact = s.hook;
  pointer.sampleX = x;
  pointer.sampleY = y;
}

function meter() {
  const c = sim.surface.hook;
  $("meter").hidden = !!(
    player &&
    !c &&
    !drag &&
    !jawDrag &&
    !fingerDrag &&
    !mouthHover
  );
  $("contactArea").textContent = c
    ? c.s.label
    : sim.surface.active
      ? "表面恢复中"
      : "等待接触";
  $("mm").textContent = (1000 * sim.surface.compression).toFixed(1);
  $("load").textContent = (c?.force || 0).toFixed(1) + " N";
  $("bar").style.width = (c ? Math.min(100, (c.x / c.s.limit) * 100) : 0) + "%";
  $("depthInfo").textContent = c
    ? "支撑边界 " +
      (c.s.limit * 1000).toFixed(1) +
      " mm · " +
      (c.x >= c.s.limit ? "已触底" : "接触中")
    : "局部压缩量 · 模拟反力";
  $("pressureRow").style.display =
    jawDrag || fingerDrag || (drag && !pointer) ? "none" : "";
  if (drag && !drag.arms) {
    const degrees = (a) => Math.round((a * 180) / Math.PI) + "°";
    $("contactArea").textContent =
      drag.a.label +
      (drag.pair ? " ＋ " + drag.pair.a.label : "") +
      (drag.turning ? " · 双轴旋转" : "");
    $("depthInfo").textContent = drag.turning
      ? "左右 " +
        degrees(drag.rotation.yaw) +
        "　上下 " +
        degrees(drag.rotation.pitch)
      : drag.pair
        ? "双点拖拽 · 单独松开任一侧"
        : window.pad
          ? "按住旋转 · 点按锁定"
          : desktopMode
            ? "按住 E 或中键旋转 · 右键或 F 锁定"
            : "按住 Z 旋转 · X 锁定";
  }
  if (drag?.cloth) {
    const { taut, extension } = drag.cloth;
    $("contactArea").textContent = taut ? "布料绷紧 · " + drag.a.label : "布料形变";
    $("depthInfo").textContent = "牵引行程 " + Math.round(extension * 1000) + " mm";
  }
  if (drag?.arms && !pointer && !fingerDrag) {
    $("contactArea").textContent = drag.pair
      ? "双手联动 · 间距 " + Math.round(drag.spacing * 100) + " cm"
      : drag.a.label + " · 已连接";
    $("depthInfo").textContent = window.pad
      ? "拖动手部 · 点击释放"
      : drag.pair
        ? "左键按压或拉动 · 滚轮调间距"
        : "左键选择另一侧手部 · 松开 G 解除连接";
  }
  if (fingerDrag) {
    const { digit } = fingerDrag;
    const width = Math.round(digit.curl * 100) + "%";
    $("contactArea").textContent = digit.label + " · " + width;
    $("depthInfo").textContent = drag?.arms
      ? "轻拨手指 · 拖远带动手掌"
      : "上下屈伸 · 左右拨动 · 继续拖动以抓取";
    $("bar").style.width = digit.curl < 0 ? "0%" : width;
  }
  if (jawDrag?.second) {
    const label = (d) => d.corner?.label || "下颌";
    $("contactArea").textContent =
      label(jawDrag) + " ＋ " + label(jawDrag.second);
    $("depthInfo").textContent = "双指调表情 · 松开一侧可继续拖另一侧";
  } else if (jawDrag?.both) {
    $("contactArea").textContent = "双侧微笑";
    $("depthInfo").textContent = "上提唇部中心 · 释放后复位";
    $("bar").style.width =
      Math.round(jawDrag.both[0].shapes.smile.x * 100) + "%";
  } else if (jawDrag?.corner) {
    const { corner } = jawDrag;
    const value = Math.min(
      1,
      Object.values(corner.shapes).reduce((sum, v) => sum + v.x, 0),
    );
    const width = Math.round(value * 100) + "%";
    const [kind] = Object.entries(corner.shapes).sort(
      (a, b) => b[1].x - a[1].x,
    )[0];
    const action = {
      smile: "微笑",
      frown: "下撇",
      stretch: "外拉",
      raise: "上提",
      lower: "下拉",
      outerUp: "抬眉",
      out: "外拉",
      inward: "内收",
    }[kind];
    $("contactArea").textContent = corner.label + " · " + action + " " + width;
    $("depthInfo").textContent = corner.kind
      ? "垂直或水平拖动"
      : "上提或下压嘴角 · 水平拉伸";
    $("bar").style.width = width;
  } else if (jawDrag) {
    const width = Math.round(sim.surface.jaw.x * 100) + "%";
    $("contactArea").textContent = "下颌开合 · " + width;
    $("depthInfo").textContent = "下拉调整开口幅度 · 释放后复位";
    $("bar").style.width = width;
  } else if (pointer?.corner || mouthHover?.corner) {
    $("contactArea").textContent = (pointer?.corner || mouthHover.corner).label;
    $("depthInfo").textContent = (pointer?.corner || mouthHover.corner).kind
      ? "垂直或水平拖动"
      : "上提或下压嘴角 · 水平拉伸";
  } else if (pointer?.centerLip || mouthHover?.centerLip) {
    $("contactArea").textContent = "下唇中心";
    $("depthInfo").textContent = "上提嘴角 · 下拉下颌";
  }
}

function install(model, r, images, missing = 0, file = false, append = false) {
  release();
  r.surface = hybridSurface(model, r, images);
  const scene = window.castScene,
    args = [model, r, images, missing, file];
  append = !!(append && scene?.actors.length && !r.ball);
  if (scene?.props?.length && sim?.ball) gpu.remove(sim);
  gpu.upload(model, r, images, append || !!scene?.props?.length);
  r.environment = null;
  const keepView = desktopMode && !!cam;
  if (keepView) {
    detachActorView();
    if (!flightEye) beginFlight();
  }
  if (append) {
    if (!desktopMode) endFlight();
    scene.register(args, true);
    draw();
    return;
  }
  sim = r;
  scene?.register(args, false);
  sim.tune(jointValues);
  setupParameters();
  updateSoft();
  reset();
  if (!keepView) home();
  draw();
  describe(...args);
}

function describe(model, r, images, missing, file) {
  $("name").textContent = model.name || file?.name || "PMX";
  $("privacy").hidden = !!r.ball;
  $("help").textContent = "按住左键施力，拖动可抓取。暂停时仅按压表面。";
  $("stats").textContent = r.ball
    ? "单刚体 · 外层厚度 115 mm"
    : model.nv.toLocaleString() +
      " 顶点 · " +
      r.capsules.length +
      " 个支撑体 · " +
      r.surface.clothCount +
      " 个布料节点";
  if ($("ball")) $("ball").textContent = r.ball
    ? storedModel
      ? "返回角色"
      : "载入角色"
    : "返回空场景";
  $("joints").hidden = !!r.ball;
  $("variants").hidden =
    $("variants").options.length < 2 ||
    (!window.readAsset && (r.ball || !file));
  for (const el of [$("cloth"), $("softness")]) el.disabled = !!r.ball;
  document.querySelector(".badge").textContent = r.ball
    ? "P1"
    : file?.name?.split(".").pop().toUpperCase() || "PMX";
  msg(
    missing ? "缺少 " + missing + " 张贴图，请导入包含贴图的文件夹。" : "",
    6500,
  );
}

function showBall() {
  serial++;
  loading = false;
  const initial = !cam;
  const b = makeBall();
  install(b.model, b.sim, []);
  if (window.pmxPlay) {
    gpu.remove(sim);
    sim.surface.pick = () => null;
    storedModel = null;
    $("name").textContent = "空场景";
    $("stats").textContent = "Q · 打开资产库";
    if (initial) enterPlayer();
    dirty = true;
  }
}
