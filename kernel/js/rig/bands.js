// Natural range is a fraction of the structural cap, including on an
// elliptical section. The free region adds no spring. Integrate a cubic
// spring implicitly once per physics tick. Existing joint damping remains.
function bandReturn(angle,cap,p,dt,travel=0){
 const start=cap*(p.freeRange??.94);
 if(angle<=start||cap<=start)return 0;
 const excess=Math.min(angle,cap)-start,u=excess/(cap-start);
 const k=120+2100*(1-(p.compliance??.6))**2;
 const scale=dt*dt*k*(1+4*u*u),loss=1.2*Math.sqrt(scale)*u;
 return clamp((excess*scale+(loss+scale)*travel)/(1+loss+scale),0,excess)
}
