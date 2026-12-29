'use strict';
// A view model, never a scene actor. The renderer skins these sections
// through its normal bone texture. Only the existing grip applies forces.
function exploreHands(){
 let model,view,owner,halves;
 function create(){
  const vertices=[],indices=[],bones=[],materials=[];
  // Local z runs from the proximal joint to the distal joint.
  function section(rows,color,flat=1){
   const index=bones.length,base=vertices.length/16,start=indices.length;
   bones.push({});
   for(const [j,[z,radius]] of rows.entries()){
    const a=rows[Math.max(0,j-1)],b=rows[Math.min(rows.length-1,j+1)];
    for(let i=0;i<12;i++){
     const x=Math.cos(i*Math.PI/6),y=Math.sin(i*Math.PI/6);
     const n=unit([x,y/flat,-(b[1]-a[1])/(b[0]-a[0])]);
     vertices.push(x*radius,y*radius*flat,z,...n,0,0,index,0,0,0,1,0,0,0);
     if(j){
      const p=base+(j-1)*12+i,q=base+(j-1)*12+(i+1)%12;
      indices.push(p,q,p+12,q,q+12,p+12)
     }
    }
   }
   const prev=materials.at(-1);
   if(prev?.color===color)prev.size=indices.length-prev.start;
   else materials.push({start,size:indices.length-start,tex:-1,color});
   return (from,to,across)=>{
    const z=sub(to,from),y=unit(cross(z,across)),x=unit(cross(y,z));
    view.surface.matrices.set([...x,0,...y,0,...z,0,...from,1],16*index)
   }
  }
  const fabric=[.177,.205,.265,1],trim=[.32,.50,.84,1],rubber=[.09,.105,.135,1];
  halves=[-1,1].map(sign=>{
   const start=materials.length;
   const sleeve=section([[0,.078],[.51,.069],[.85,.054],[1,.05]],fabric);
   const stripe=section([[.79,.059],[.86,.056]],trim);
   const cuff=section([[.88,.056],[1,.054],[1.04,.033]],rubber);
   const palm=section([[-.18,.01],[0,.036],[.43,.048],[.85,.046],[1.08,.031],[1.1,0]],fabric,.59);
   const digits=[0,1,2,3,4].map(i=>{
    const r=i===0?.016:i===4?.0105:.012;
    return [0,1,2].map(j=>section([[-.23,0],[-.12,r*.8],[.13,r],[.84,r*.9],[1.1,r*.65],[1.21,0]],j===2?rubber:fabric))
   });
   return {sign,sleeve,stripe,cuff,palm,digits,parts:materials.slice(start)}
  });
  model={nv:vertices.length/16,data:new Float32Array(vertices),faces:new Uint32Array(indices),bones,mats:materials};
  view={P:[],surface:{settings:{},matrices:new Float32Array(bones.length*16),
   poseVersion:0,outputVersion:0,out:new Float32Array(model.nv*4)}}
 }
 function pose(hand,c,point,axis,across,bend){
  const {sign}=hand;
  const offset=(x,y,z)=>add(c.eye,applyR([c.rightV,c.upV,c.forwardV],[x,y,z]));
  const wrist=sub(point,mul(axis,.097));
  const elbow=offset(sign*.235,-.295,.135);
  for(const piece of [hand.sleeve,hand.stripe,hand.cuff])piece(elbow,wrist,across);
  hand.palm(wrist,point,across);
  const normal=unit(cross(across,axis));
  const curl=dot(normal,c.forwardV)>0?normal:mul(normal,-1);
  for(const [i,bones] of hand.digits.entries()){
   const thumb=i===0;
   const spread=thumb?-.038:(i-2.45)*.022;
   let pos=add(thumb?mix(wrist,point,.36):point,mul(across,sign*spread));
   const finger=unit(add(axis,mul(across,sign*spread*(thumb?24:4.7))));
   const size=[.076,.083,.091,.084,.069][i];
   for(const [j,segment] of bones.entries()){
    const a=(thumb?.3:.04)+bend*[.51,1.58,2.52][j];
    const direction=add(mul(finger,Math.cos(a)),mul(curl,Math.sin(a)));
    const end=add(pos,mul(direction,size*[.43,.32,.25][j]));
    segment(pos,end,across);pos=end
   }
  }
 }
 function hide(){
  if(owner){owner.remove(view);owner=null}
 }
 function update(c,grip,m){
  const gesture=m&&m.kind!=='nod'?m:null;
  if(!grip&&!gesture){hide();return}
  if(!model)create();
  if(owner!==gpu){hide();owner=gpu;gpu.upload(model,view,[],true)}
  for(const hand of halves){
   const {sign}=hand;
   const i=grip?(grip.sign===sign?0:1):-1;
   const held=grip?.arms[i],free=gesture&&(gesture.side===sign||gesture.kind==='hug');
   for(const mat of hand.parts)mat.hidden=!held&&!free;
   if(held){
    const v=sub(mid(held.c.p,held.d.p),c.eye);
    const z=dot(v,c.forwardV);
    if(z<.13){for(const mat of hand.parts)mat.hidden=true;continue}
    const forward=unit(add(c.forwardV,add(mul(c.rightV,-sign*.48),mul(c.upV,.87))));
    // Wrap around the near face of the palm, including oversized gloves.
    const radius=clamp(held.d.radius,.032,.075);
    const point=add(c.eye,add(mul(v,Math.min(.59,z-radius)/z),mul(c.rightV,sign*radius*.52)));
    pose(hand,c,point,forward,c.rightV,.18+.74*nerveArms.ease((.95-z)/.43))
   }else if(free){
    const age=now-gesture.start;
    const k=nerveArms.ease(age/.32)*nerveArms.ease((1.55-age)/.39);
    const wave=gesture.kind==='wave';
    const sway=wave?Math.sin(Math.max(0,age-.3)*10)*.28:0;
    const width=wave?.30:gesture.kind==='hug'?.42:.16;
    const point=add(c.eye,applyR([c.rightV,c.upV,c.forwardV],
     [sign*width+sway*.12,-.51+(wave?.49:.405)*k,wave?.43:.49]));
    pose(hand,c,point,unit(add(mul(c.upV,wave?1:.55),add(mul(c.forwardV,wave?.08:1),mul(c.rightV,sway)))),c.rightV,wave?.04:.19)
   }
  }
  view.surface.poseVersion++
 }
 return {update,hide}
}
