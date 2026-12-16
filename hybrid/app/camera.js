"use strict";
// camera: functions share the classic-script application scope.
function camera() {
  const w = stage.clientWidth,
    h = stage.clientHeight,
    aspect = w / h;
  const s = Math.max(1, sim.height / 2),
    dist = 3.67 * s * zoom * Math.max(1, 0.89 / aspect);
  const heading = yaw - (carry?.look || 0);
  let ray = [
    Math.sin(heading) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(heading) * Math.cos(pitch),
  ];
  let eye = flightEye || add(add(focus, pan), mul(ray, dist)),
    forwardV = mul(ray, -1),
    rightV = unit(cross(forwardV, axes[1])),
    upV = cross(rightV, forwardV);
  if (carry?.view) {
    // At full recline the gaze can point straight up. Use the transported
    // camera axes for projection, pointer picking and screen-space dragging.
    const v = carry.view,
      a = carry.look || 0;
    const face = add(mul(v.forward, Math.cos(a)), mul(v.right, Math.sin(a)));
    eye = v.eye;
    rightV = sub(mul(v.right, Math.cos(a)), mul(v.forward, Math.sin(a)));
    forwardV = sub(mul(face, Math.cos(pitch)), mul(v.up, Math.sin(pitch)));
    upV = cross(rightV, forwardV);
  }
  const fov = player ? 1.22 : 2.66;
  let scaleV = [fov / aspect, fov];
  function project(p) {
    let v = sub(p, eye),
      d = dot(v, forwardV),
      f = (h * scaleV[1]) / (2 * Math.max(0.01, d));
    return [w / 2 + dot(v, rightV) * f, h / 2 - dot(v, upV) * f, d, f];
  }
  function move(x, y, d) {
    return mul(add(mul(rightV, x), mul(upV, -y)), (2 * d) / (h * scaleV[1]));
  }
  return { eye, forwardV, rightV, upV, scaleV, project, move, dist };
}

function xy(e) {
  let b = stage.getBoundingClientRect();
  return [e.clientX - b.left, e.clientY - b.top];
}
