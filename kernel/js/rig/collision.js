 // Per-segment capsule collision. Adjacent segments share an anchor and
 // must be excluded or the solver would pry their joint apart.
 const capsules=[],contacts=[];
 function cap(a,b,r,group){
  capsules.push({a,b,r,group})
 }
 cap(top,top,top.radius,'head');
 cap(L.h,R.h,.112,'pelvis');cap(pelvis,waist,waist.radius,'pelvis');
 // Optional offline calibration, applied before pair filtering and packing.
 const radius=geometry?.chestRadius??.16;
 if(!Number.isFinite(radius)||radius<=0)throw Error('Invalid chest radius');
 cap(L.a,R.a,.091,'thorax');cap(chest,chest,radius,'thorax');
 cap(chest,n,.09,'thorax');cap(waist,n,waist.radius,'thorax');
 cap(waist,chest,waist.radius,'thorax');
 for(const t of sides){
  // Taper the flank toward the neck so a hanging forearm can slide
  // past the ribs without losing contact with the waist and pelvis.
  cap(t.h,waist,.092,'pelvis');cap(waist,t.a,.077,'thorax');
  cap(t.a,t.e,.068,t.s+'臂');cap(t.e,t.w,.066,t.s+'臂');
  cap(t.w,t.palm,.077,t.s+'掌');cap(t.h,t.k,.09,t.s+'腿');
  cap(t.k,t.f,.087,t.s+'腿');cap(t.f,t.toe,.078,t.s+'脚')
 }
 // Separate compressible wrist and forearm contacts from the rigid trunk.
 const tailHands=capsules.filter(c=>sides.some(t=>c.a===t.e||c.a===t.w));
 const tailBody=capsules.filter(c=>!tailHands.includes(c));
 function closest(A,B,rest=false,points=null,margin=0){
  const key=rest?'r':'p',p=points?.get(A.a)||A.a[key],q=points?.get(B.a)||B.a[key],v=points?.get(A.b)||A.b[key],w=points?.get(B.b)||B.b[key];
  const ax=v[0]-p[0],ay=v[1]-p[1],az=v[2]-p[2];
  const bx=w[0]-q[0],by=w[1]-q[1],bz=w[2]-q[2];
  const dx=p[0]-q[0],dy=p[1]-q[1],dz=p[2]-q[2];
  const aa=ax*ax+ay*ay+az*az,bb=bx*bx+by*by+bz*bz,ab=ax*bx+ay*by+az*bz;
  const ad=ax*dx+ay*dy+az*dz,bd=bx*dx+by*dy+bz*dz,den=aa*bb-ab*ab;
  let u=den>1e-10?clamp((ab*bd-bb*ad)/den,0,1):0;
  let v2=bb>1e-10?clamp((ab*u+bd)/bb,0,1):0;
  if(aa>1e-10)u=clamp((ab*v2-ad)/aa,0,1);
  const x=dx+ax*u-bx*v2,y=dy+ay*u-by*v2,z=dz+az*u-bz*v2;
  const d2=x*x+y*y+z*z,rad=A.r+B.r-margin;
  if(points)return d2<rad*rad?{depth:rad-Math.sqrt(d2),delta:[x,y,z],u,v:v2}:null;
  if(rest)return d2>rad*rad*.99;
  if(d2>=rad*rad||d2<1e-14)return;
  const d=Math.sqrt(d2);
  const a=A.a.inv*(1-u),b=A.b.inv*u,c=B.a.inv*(1-v2),e=B.b.inv*v2;
  // Let shallow contacts compress, then stiffen as overlap grows.
  const depth=rad-d;
  const lift=Math.min(.012,depth*(.18+.50*Math.min(1,depth/(rad*.07))));
  const effective=a*(1-u)+b*u+c*(1-v2)+e*v2;
  // A touch very near a fixed endpoint has almost no movable lever arm.
  if(effective<1e-8)return;
  const s=1/Math.max(effective,.12);
  // Friction is based on relative slip of the same material points
  // across a step, so translating the whole body creates no drag.
  function delta(i){
   return (1-u)*(p[i]-A.a.old[i])+u*(v[i]-A.b.old[i])
    -(1-v2)*(q[i]-B.a.old[i])-v2*(w[i]-B.b.old[i])
  }
  const dx0=delta(0),dy0=delta(1),dz0=delta(2);
  const along=(dx0*x+dy0*y+dz0*z)/d2;
  const tx=dx0-along*x,ty=dy0-along*y,tz=dz0-along*z;
  const friction=Math.min(.32,.38*lift/(Math.sqrt(tx*tx+ty*ty+tz*tz)||1));
  const X=x*lift/d-tx*friction,Y=y*lift/d-ty*friction,Z=z*lift/d-tz*friction;
  function shift(p,k){p[0]+=X*k;p[1]+=Y*k;p[2]+=Z*k}
  shift(p,s*a);shift(v,s*b);shift(q,-s*c);shift(w,-s*e)
 }
 for(let i=0;i<capsules.length;i++)for(let j=0;j<i;j++){
  const a=capsules[i],b=capsules[j];
  if(a.group==='thorax'&&b.group==='pelvis'||a.group==='pelvis'&&b.group==='thorax')continue;
  if(a.group===b.group||a.a===b.a||a.b===b.b||a.a===b.b||a.b===b.a)continue;
  if(closest(a,b,true))contacts.push([a,b])
 }
 function collide(){
  for(const pair of contacts)closest(pair[0],pair[1],false,null,pair[2]||0)
 }
 function solve({a,b,l,k,tensionOnly},collision=false){
  let x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2],r=x*x+y*y+z*z;
  if(!(a.inv+b.inv)||r<1e-12||collision&&r>=l*l||tensionOnly&&r<=l*l)return;
  let s=(1-l/Math.sqrt(r))*k/(a.inv+b.inv),u=a.inv*s,v=b.inv*s;
  a.p[0]+=x*u;a.p[1]+=y*u;a.p[2]+=z*u;
  b.p[0]-=x*v;b.p[1]-=y*v;b.p[2]-=z*v
 }

 // A distance across a joint bounds flexion without picking a new
 // bending plane when a limb is parallel to the torso's forward axis.
 const stops=[],springs=[];
 for(const {a,b,c,d,l1,l2,isLeg} of limits){
  stops.push({a,b:c,l:0,k:.72,l1,l2,angle:isLeg?jointCalibration.knee[1]:jointCalibration.elbow[1]});
  springs.push({a,b:c,stop:stops.at(-1),l:(l1+l2)*(isLeg?.97:.91),k:isLeg?.002:.001});
  // Keep the tip's orientation weakly coupled to the upper segment.
  springs.push({a,b:d,l:len(sub(a.r,d.r))*.95,k:.0006});
 }
 // These cross-joint spans can change length. Structural bone links,
 // torso rigidity and collision radii remain independent of the sliders.
 const elastic=[...springs,...links.filter(l=>l.k<1&&!tails.includes(l.a)&&!tails.includes(l.b))];
 for(const l of elastic)l.restK=l.k;
 const dampers=[...elastic];
 // Axial velocity damping connects the halves without fixing their distances.
 for(const a of lower)for(const b of [L.a,R.a,chest])dampers.push({a,b});
 for(const t of sides){
  for(const [a,b] of [[t.e,chest],[t.k,chest],[t.w,t.h],[t.f,t.h],[t.palm,t.h],[t.toe,chest]])
   dampers.push({a,b})
 }
 for(const t of limits){
  for(const l of dampers){
   if(l.a===t.d||l.b===t.d)l.part=t.endPart;
   else if(l.a===t.b||l.b===t.b||l.a===t.c||l.b===t.c)l.part=t.part
  }
 }
 for(const l of dampers)if(!l.part)l.part=l.a===top||l.b===top?'头颈':'躯干';
