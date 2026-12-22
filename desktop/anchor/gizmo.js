"use strict";
const AnchorGizmo=(()=>{
 const tint='#c5a1ff',axisColors=['#fa7872','#79dba0','#6baaff'];
 function draw(c,ctx,b,selected,mark,line){
  const [u,v,n]=AnchorPhysics.planeBasis(b),origin=c.project(b.p);
  const corners=[[-1,-1],[-1,1],[1,1],[1,-1]];
  const scale=1/Math.max(1,origin[3]);
  function fill(points,color){
   const screen=points.map(c.project);
   if(screen.some(p=>p[2]<=.01))return;
   ctx.beginPath();for(const [x,y] of screen)ctx.lineTo(x,y);ctx.closePath();
   ctx.fillStyle=color;ctx.fill()
  }
  function rect(at){
   const edges=corners.map(([x,y])=>add(add(at,mul(u,x*b.width*.5)),mul(v,y*b.height*.5)));
   fill(edges,b.depth?'#ba91ff23':'#b48bff17');
   edges.forEach((x,i)=>line(x,edges[(i+1)%4],tint,selected?1.8:1));
   return edges
  }
  const edges=rect(b.p),back=sub(b.p,mul(n,b.depth));
  if(b.depth)rect(back).forEach((point,i,other)=>{
   line(point,edges[i],tint,1,[4,3]);fill([point,edges[i],edges[(i+1)%4],other[(i+1)%4]],'#bf89ff1d')
  });
  if(!selected){mark(b.p,b,tint,b.depth?'阻力':'屏障',6);return}
  edges.forEach((pt,i)=>mark(pt,b,'#e1cbff','',5,{mode:'corner',sign:corners[i]}));
  if(origin[2]<.01)return;
  for(const [i,axis] of axes.entries()){
   const end=add(b.p,mul(axis,66*scale)),xy=c.project(end);
   if(Math.hypot(xy[0]-origin[0],xy[1]-origin[1])>16){
    line(b.p,end,axisColors[i],2.5);
    mark(end,b,axisColors[i],'XYZ'[i],5,{mode:'axis',axis})
   }
   const a=axes[(i+1)%3],d=axes[(i+2)%3];
   const at=t=>add(b.p,mul(add(mul(a,Math.cos(t)),mul(d,Math.sin(t))),41*scale));
   const start=i*1.9+.37;
   for(let j=1;j<=12;j++)line(at(start+(j-1)/10),at(start+j/10),axisColors[i],1.8);
   mark(at(start+.6),b,axisColors[i],'',4.5,{mode:'turn',axis})
  }
  const projected=Math.hypot(dot(n,c.rightV),dot(n,c.upV));
  const handle=projected>.24?sub(back,mul(n,29*scale/projected)):add(back,mul(c.upV,-76*scale));
  line(b.p,handle,tint,1.6,[3,3]);mark(handle,b,tint,'厚 '+b.depth.toFixed(2),6,{mode:'depth'});
  mark(b.p,b,'#f7e5ff','',6,{mode:'center'})
 }
 // Constant pixel size keeps all view axes usable, including when the
 // selected part faces directly into the camera. The centre stays movable.
 function rotation(c,ctx,t,pt,q,targets,hot,goalFrame){
  const [x,y,z]=c.project(pt);
  if(z<=.01)return;
  ctx.save();ctx.translate(x,y);ctx.lineJoin=ctx.lineCap='round';
  const R=39,angle=.54;
  for(const [mode,base] of [['yaw',-Math.PI/2],['pitch',-Math.PI],['roll',Math.PI/2]]){
   const color=hot===mode||hot===true?'#fff1c4':{yaw:'#77dda5',pitch:'#ff8c76',roll:'#83bcff'}[mode];
   const polar=a=>[R*Math.cos(a),R*Math.sin(a)];
   for(let i=-6;i<=6;i++){
    const [dx,dy]=polar(base+angle*i/6);
    targets.push({t,pt,part:mode,x:x+dx,y:y+dy})
   }
   ctx.beginPath();ctx.arc(0,0,R,base-angle,base+angle);
   for(const sign of [-1,1]){
    const a=base+sign*angle,[px,py]=polar(a);
    const u=sign*Math.sin(a),v=-sign*Math.cos(a);
    ctx.moveTo(px+u*7+v*5,py+v*7-u*5);ctx.lineTo(px,py);
    ctx.lineTo(px+u*7-v*5,py+v*7+u*5)
   }
   ctx.strokeStyle='#1b2132e6';ctx.lineWidth=6;ctx.stroke();
   ctx.strokeStyle=color;ctx.lineWidth=2.8;ctx.stroke()
  }
  if(q||hot){
   const frame=goalFrame||(q?AnchorPhysics.rotationFrame(q):axes);
   for(const [i,v] of frame.entries()){
    const dx=23*dot(v,c.rightV),dy=-23*dot(v,c.upV);
    if(Math.hypot(dx,dy)<9)continue;
    ctx.strokeStyle=axisColors[i];ctx.lineWidth=2.3;
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(dx,dy);ctx.stroke();
    ctx.beginPath();ctx.arc(dx,dy,2.8,0,Math.PI*2);ctx.fillStyle=axisColors[i];ctx.fill()
   }
  }
  ctx.restore()
 }
 function begin(t){
  const [u,v,n]=AnchorPhysics.planeBasis(t);
  return {u,v,n,origin:t.p.slice(),width:t.width,height:t.height,depth:t.depth}
 }
 function move(g,d,dx,dy,rotating,rig){
  const {t,plane:o,part,cam:c}=g;
  const px=c.project(o.origin)[3];
  const along=axis=>{
   const m=dot(axis,c.rightV),n=-dot(axis,c.upV),s=m*m+n*n;
   return s<.06?dy/px:(dx*m+dy*n)/(s*px)
  };
  if(part?.mode==='depth')t.depth=clamp(o.depth+along(mul(o.n,-1)),0,10);
  else if(part?.mode==='corner'){
   const [i,j]=part.sign;
   const width=clamp(o.width+dot(d,o.u)*i,.01,100);
   const height=clamp(o.height+dot(d,o.v)*j,.01,100);
   t.p=add(o.origin,add(mul(o.u,(width-o.width)*i/2),mul(o.v,(height-o.height)*j/2)));
   t.width=width;t.height=height
  }else if(part?.mode==='turn'||rotating){
   const axis=part?.axis;
   const rotate=q=>axis?rig.pose.rotate(q,axis,(dx-dy)*.012):
    rig.pose.rotate(rig.pose.rotate(q,c.upV,dx*.01),c.rightV,dy*.01);
   t.n=unit(rotate(o.n));t.u=unit(rotate(o.u))
  }else if(part?.mode==='axis')t.p=add(o.origin,mul(part.axis,along(part.axis)));
  else t.p=add(o.origin,d)
 }
 return {draw,rotation,begin,move}
})();
