// Modify the incoming reference packet only. All rendered points, loads,
// and grip failures come back from the same physical body after the step.
const clamp=x=>Math.min(1,Math.max(0,x));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
const sin=Math.sin,cos=Math.cos;
function put(q,n,x,y,z,w){
 const i=3+n*3;
 q[i]+=w*(x-q[i]);q[i+1]+=w*(y-q[i+1]);q[i+2]+=w*(z-q[i+2])
}
function lift(q,dy,dx=0){
 for(let j=3;j<63;j+=3){q[j]+=dx;q[j+1]+=dy}
}
function flight(q,i,hip,knee,w){
 const a=i?16:8,j=3+a*3;
 const x=q[j],y=q[j+1],z=q[j+2];
 const b=y-.36*cos(hip),c=z+.36*sin(hip);
 const h=b-.38*cos(hip-knee),d=c+.38*sin(hip-knee);
 put(q,a+1,x,b,c,w);
 put(q,a+2,x,h,d,w);
 put(q,a+3,x,h-.1,d+.14,w)
}
function torso(q,pitch,w){
 const x=q[3],y=q[4],z=q[5],s=sin(pitch),c=cos(pitch);
 put(q,1,x,y+.17*c,z+.17*s,w);
 put(q,2,x,y+.54*c,z+.54*s,w);
 put(q,3,x,y+.54*c+.21*cos(pitch*.5),z+.54*s+.21*sin(pitch*.5),w);
 for(const i of [0,1])put(q,i?12:4,x+(i?-.165:.165),y+.44*c,z+.44*s,w)
}
function arm(q,i,angle,bend,spread,w){
 const a=i?12:4,j=3+a*3,s=i?-1:1;
 let x=q[j],y=q[j+1],z=q[j+2];
 for(const [n,l] of [[1,.225],[2,.18],[3,.16]]){
  const phi=angle+(n===1?0:bend);
  x+=s*spread*l;y-=cos(phi)*l;z+=sin(phi)*l;
  put(q,a+n,x,y,z,w)
 }
}
function vault(q,k){
 const pop=ease((k+12)/9)*ease((12-k)/7);
 const w=ease((22-Math.abs(k))/10),fold=ease((k+16)/12)*ease((16-k)/12);
 lift(q,(.25+.15*fold+.284*pop-q[4])*w,-q[3]*w);
 torso(q,.83+.16*fold+.67*pop,w);
 for(const i of [0,1]){
  const reach=.09-.102*(k+7);
  arm(q,i,Math.min(1.45,Math.max(-.96,reach)),.115,.22,w);
  flight(q,i,.24+1.09*ease((k+12)/14)+(i?-.17:.1),1.48+.87*fold,w)
 }
}
function hang(q,s,k,curl){
 const ladder=s.type==='ladder',edge=ladder?42:0;
 const w=ease((edge+26-Math.abs(k))/16);
 const swing=ladder?sin(k/14*Math.PI):Math.max(-1,Math.min(1,k/10));
 lift(q,(.224+.038*swing*swing-q[4])*w,-q[3]*w);
 torso(q,-.10*swing,w);
 for(let i=0;i<2;i++){
  let dy=0,rel=k;
  if(ladder){
   const first=i-3,n=Math.max(first,Math.min(3-i,first+2*Math.round(((k+3)/14-first)/2)));
   rel=k+3-14*n;
   const u=ease((rel-6)/12);
   dy=.49*n-.035*(k+3)+.98*u
  }else dy=-.052*k;
  const arc=ladder?ease((Math.abs(rel)-6)/7):0;
  const bend=.12+.97*arc;
  // Grip changes are offered to the native constraint only within reach.
  const phi=Math.min(3.06,Math.PI+Math.atan2(-dy,.52)+.1*swing);
  arm(q,i,phi-bend*.6,bend,.08,w);
  curl[i]=.88*w*(1-arc);
  const pump=ladder?(i?-1:1)*swing*.45:swing*.82;
  flight(q,i,.74+pump,1.03-.32*pump,w)
 }
}
function zigzag(q,k){
 const beat=k/18.181818+2.5,u=beat-Math.floor(beat);
 const side=Math.floor(beat)%2?-1:1;
 const w=ease((3.5-Math.abs(beat-2.5))/.94);
 // A support beat is followed by a ballistic lateral transfer.
 const x=side*.47*(1-2*ease((u-.08)/.84));
 const dy=.18*sin(Math.PI*u)**2-.044;
 lift(q,dy*w,x*w)
}
export function guide(frame,state,s,k){
 const q=frame.packet,curl=[.37,.37];
 if(s.type==='zigzag')zigzag(q,k);
 if(s.type==='vault'&&Math.abs(k)<22){
  vault(q,k);curl.fill(.025)
 }
 if((s.type==='ladder'||s.type==='bar')&&Math.abs(k)<(s.type==='bar'?26:68))hang(q,s,k,curl);
 if(s.type==='roll'&&Math.abs(k)<14)curl.fill(.08);
 const arms=state.g.arms;
 state.r.hands.digits.forEach((f,i)=>{
  const j=Number(f.hand===arms[1].d);
  if(frame.digits[i])frame.digits[i].bend=curl[j]*(f.thumb?.52:1)
 })
}
