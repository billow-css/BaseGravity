 // Reference path for environments without the native batch module.
 function panelNear(p,a,b){
  const axis=sub(b,a),t=clamp(dot(sub(p,a),axis)/Math.max(1e-12,dot(axis,axis)),0,1);
  return add(a,mul(axis,t))
 }
 function bindPanelRadii(){
  const caps=rig.capsules,radii=new Float64Array(panel.count*caps.length);
  for(let i=0;i<panel.count;i++){
   const p=rest(panel.ids[i]);
   for(let j=0;j<caps.length;j++){
    const {a,b,r}=caps[j],near=panelNear(p,a.r||a.p,b.r||b.p);
    radii[i*caps.length+j]=Math.min(r+.004,Math.max(0,len(sub(p,near))-.0001))
   }
  }
  return radii
 }
 function portablePanel(dt,gravity,live,grip,target){
  const radii=panel.radii??=bindPanelRadii();
  const {ids,count,mode,info,edges,state}=panel,p=[];
  const anchor=grip<0?null:rest(ids[grip]);
  const ref=i=>{const j=3*ids[i];return [base[j],base[j+1],base[j+2]]};
  for(let i=0;i<count;i++){
   const j=9*i,r=ref(i);
   if(!panel.ready||!mode[i]){state.set(r,j);state.fill(0,j+3,j+6)}
   state.set(state.subarray(j,j+3),j+6);
   let a=[state[j],state[j+1],state[j+2]];
   if(mode[i]){
    let step=mul(state.subarray(j+3,j+6),dt/(1+dt*3.2));step[1]-=gravity*dt*dt;
    if(info[4*count+i]){
     const d=sub(r,a),away=anchor?sub(rest(ids[i]),anchor):null;
     const hold=anchor&&info[4*count+grip]===info[4*count+i]?Math.min(1,dot(away,away)/.0324):1;
     const rate=74*hold/Math.min(4,Math.max(1,len(d)/.022)),h=dt*rate;
     step=mul(add(step,mul(d,h*h)),1/((1+h)*(1+h)))
    }
    a=add(a,step);
    if(mode[i]<1)a=add(a,mul(sub(r,a),.16))
   }
   p.push(a)
  }
  for(const e of edges)e[4]=0;
  for(let pass=0;pass<8;pass++){
   if(grip>=0){
    const d=sub(target,p[grip]);
    p[grip]=add(p[grip],mul(d,Math.min(.74,.007/Math.max(.000001,len(d)))))
   }
   for(let k=0;k<edges.length;k++){
    const e=edges[pass%2?edges.length-1-k:k],[i,j,length,compliance,lambda]=e;
    const a=mode[i],b=mode[j],alpha=compliance/(dt*dt);
    const d=sub(p[i],p[j]),l=len(d);
    if(l<1e-9||!(a+b))continue;
    const dl=(length-l-alpha*lambda)/(a+b+alpha);
    e[4]+=dl;const v=mul(d,dl/l);
    p[i]=add(p[i],mul(v,a));p[j]=sub(p[j],mul(v,b))
   }
   if(pass===3||pass===7)panelContacts(p);
   if(pass%2===0)continue;
   for(let i=0;i<count;i++)if(mode[i]){
    const origin=p[info[i*4+2]],d=sub(p[i],origin),reach=info[i*4+3]*1.035+.004;
    if(dot(d,d)>reach*reach)p[i]=add(origin,mul(d,reach/len(d)));
    for(let j=0;j<rig.capsules.length;j++){
     const {a,b}=rig.capsules[j];
     const near=panelNear(p[i],a.p,b.p),radius=radii[i*rig.capsules.length+j];
     let normal=sub(p[i],near);
     if(dot(normal,normal)>=radius*radius)continue;
     if(dot(normal,normal)<1e-14)normal=sub(state.subarray(9*i+6,9*i+9),near);
     if(dot(normal,normal)<1e-14)normal=[0,0,1];
     p[i]=add(near,mul(normal,radius/len(normal)))
    }
    if(live)p[i][1]=Math.max(.004,p[i][1])
   }
  }
  for(let i=0;i<count;i++)if(mode[i]){
   const j=9*i,d=sub(p[i],state.subarray(j+6,j+9));
   state.set(p[i],j);state.set(mul(d,Math.min(1/dt,4/Math.max(.000001,len(d)))),j+3)
  }
 }
 function panelContacts(p){
  const {ids,mode}=panel,hash=new Map();
  const key=(x,y,z)=>x+','+y+','+z;
  for(let i=0;i<p.length;i++){
   const point=p[i],x=Math.floor(point[0]*64),y=Math.floor(point[1]*64),z=Math.floor(point[2]*64);
   const dx=point[0]*64-x<.5?-1:1,dy=point[1]*64-y<.5?-1:1,dz=point[2]*64-z<.5?-1:1;
   for(let k=0;k<8;k++){
    const list=hash.get(key(x+((k&1)?dx:0),y+((k&2)?dy:0),z+((k&4)?dz:0)));
    if(!list)continue;
    for(let h=list.length-1;h>=0;h--){
     const j=list[h],d=sub(p[i],p[j]),sq=dot(d,d),w=mode[i]+mode[j];
     if(sq>=.000049||sq<1e-16||!w)continue;
     const delta=sub(rest(ids[i]),rest(ids[j]));
     if(dot(delta,delta)<.000081)continue;
     const correction=mul(d,(.007/Math.sqrt(sq)-1)/w);
     p[i]=add(p[i],mul(correction,mode[i]));p[j]=sub(p[j],mul(correction,mode[j]))
    }
   }
   const bin=key(x,y,z);
   if(!hash.has(bin))hash.set(bin,[]);
   hash.get(bin).push(i)
  }
 }
