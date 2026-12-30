"use strict";
// The scene owns requests. The solver receives partial references for free
// joints only, via the same channel as a local arm track.
function exploreCanAnswer(r, grip) {
  return !!(r.drive?.enabled && r.drive.strength > 0 && r.action?.response &&
    !r.statue && !r.pose.fixed.size && !r.action.clip && !r.extensions.anchorMotion &&
    !r.extensions.bake && ["stand", "step", "follow"].includes(r.drive.phase) &&
    (!grip || grip.arms && !grip.pair));
}

function exploreGesture(r, kind, grip, eye, options={}) {
  const { arms, reference, local, ease } = nerveArms;
  const limbs = arms(r);
  if (limbs.length !== 2 || !exploreCanAnswer(r, grip)) return null;
  const side = grip ? limbs.indexOf(grip.other) :
    options.arm==="left" ? 0 : options.arm==="right" ? 1 : kind === "wave" ? 0 : 1;
  if (grip && options.arm === (side===0 ? "right" : "left") && kind==="wave") return null;
  if (side < 0 || grip && kind !== "wave" && kind !== "nod") return null;
  const seconds = { reach: 5.6, wave: 2.45, nod: 1.18, hug: 3.4 }[kind];
  if (!seconds) return null;
  const duration = options.duration ?? seconds;
  const order = kind === "hug" ? [0, 1] : kind === "nod" ? [] : [side];
  const targets = order.map(i => {
    const l = limbs[i];
    const length = l.l1 + l.l2 + len(sub(l.d.r, l.c.r));
    return { i, l, length, sign: i ? -1 : 1 };
  });
  let age = 0;
  const cue = { kind, arm: limbs[side], grip, duration, get age() { return age }, sample };
  function sample(dt, held) {
    if (age >= duration || (held ?? null) !== (grip ?? null) || !exploreCanAnswer(r, held)) return null;
    age += dt;
    const weight = ease(age / .42) * ease((duration - age) / .48);
    const goals = targets.map(({ i, l, sign, length }) => {
      const at = (x, y, z) => add(l.a.p, mul(local(r, sign*x, y, z), length));
      if (kind === "wave") {
        const phase = Math.sin(Math.max(0, age - .48) * 8) * ease((age - .32) / .42);
        return [i, at(.36 + .17*phase, .32, .48), {pitch:1.32, weight:.85}];
      }
      if (kind === "hug") {
        // Open first, then reach towards shoulder height without pulling
        // the camera or the other body into contact.
        const close = ease((age - .62) / .8);
        return [i, at(.68 - .58*close, -.14, .38 + .45*close)];
      }
      const toward = unit(sub(eye, l.a.p));
      const front = mix(local(r, .08*sign, -.33, .92), toward, .34);
      return [i, add(l.a.p, mul(unit(front), length*.89)), {pitch: .16, weight: .86}];
    });
    const frame = reference(r, goals, kind === "hug" ? .26 : kind === "reach" ? .10 : .04, weight);
    if (kind === "nod") {
      // Head only. Packet slots 9..11 and 12..14 are neck and skull.
      const neck = r.trunk.upper[3];
      const h = len(sub(r.top.r, neck.r));
      const goal = local(r, 0, .91, .12 + .56*Math.sin(Math.PI*age/duration)**2);
      frame.packet[0] = 32;
      for (let j=0;j<3;j++) frame.packet[12+j] = frame.packet[9+j] + goal[j]*h;
    }
    return frame;
  }
  return cue;
}
