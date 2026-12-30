const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,t)=>a.map(x=>x*t),
 dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],len=a=>Math.sqrt(dot(a,a)),
 unit=a=>mul(a,1/(len(a)||1)),cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x],
 mix=(a,b,t)=>add(a,mul(sub(b,a),t)),mid=(a,b)=>mix(a,b,.5),clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const axes=[[1,0,0],[0,1,0],[0,0,1]];
function frame(x,y){x=unit(x);let z=unit(cross(x,y));return [x,cross(z,x),z]}
const applyR=(m,v)=>add(add(mul(m[0],v[0]),mul(m[1],v[1])),mul(m[2],v[2]));
