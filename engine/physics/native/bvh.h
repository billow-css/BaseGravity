// Preorder nodes store the first index after each subtree. This lets
// nearest-point queries skip a complete branch without a recursion stack.
struct Box {float lo[3],hi[3];int begin,end,skip,right;};
static_assert(sizeof(Box)==40);
static inline double smaller(double a,double b){return a<b?a:b;}
static inline double larger(double a,double b){return a>b?a:b;}
static inline double bound(double a,double l,double h){return smaller(h,larger(l,a));}
EXPORT(refit) void refit(Box* nodes,int count,const unsigned* faces,const float* pos){
 for(int i=count-1;i>=0;--i){
  Box& t=nodes[i];
  for(int d=0;d<3;++d){
   if(t.right){
    t.lo[d]=smaller(nodes[i+1].lo[d],nodes[t.right].lo[d]);
    t.hi[d]=larger(nodes[i+1].hi[d],nodes[t.right].hi[d]);
   }else{
    float low=__builtin_inff(),high=-low;
    for(int j=t.begin;j<t.end;++j){
     float x=pos[3*faces[j]+d];
     low=smaller(low,x);high=larger(high,x);
    }
    t.lo[d]=low;t.hi[d]=high;
   }
  }
 }
}
EXPORT(nearest) int nearest(const Box* nodes,int count,const unsigned* faces,const float* pos,
                            double px,double py,double pz,double best,double* hit){
 int found=0;
 for(int i=0;i<count;){
  const Box& t=nodes[i++];
  const double X=larger(0,larger(t.lo[0]-px,px-t.hi[0]));
  const double Y=larger(0,larger(t.lo[1]-py,py-t.hi[1]));
  const double Z=larger(0,larger(t.lo[2]-pz,pz-t.hi[2]));
  if(X*X+Y*Y+Z*Z>=best){i=t.skip;continue;}
  if(t.right)continue;
  for(int j=t.begin;j<t.end;j+=3){
   const float *a=pos+3*faces[j],*b=pos+3*faces[j+1],*c=pos+3*faces[j+2];
   const double x=a[0],y=a[1],z=a[2];
   const double ux=b[0]-x,uy=b[1]-y,uz=b[2]-z,vx=c[0]-x,vy=c[1]-y,vz=c[2]-z;
   const double dx=px-x,dy=py-y,dz=pz-z;
   const double d1=ux*dx+uy*dy+uz*dz,d2=vx*dx+vy*dy+vz*dz;
   const double d3=d1-ux*ux-uy*uy-uz*uz,d6=d2-vx*vx-vy*vy-vz*vz;
   const double uv=ux*vx+uy*vy+uz*vz,d4=d2-uv,d5=d1-uv;
   const double va=d3*d6-d5*d4,vb=d5*d2-d1*d6,vc=d1*d4-d3*d2;
   double u=0,v=0;
   if(d1<=0&&d2<=0){}
   else if(d3>=0&&d4<=d3)u=1;
   else if(d6>=0&&d5<=d6)v=1;
   else if(vc<=0&&d1>=0&&d3<=0)u=d1/(d1-d3?d1-d3:1);
   else if(vb<=0&&d2>=0&&d6<=0)v=d2/(d2-d6?d2-d6:1);
   else if(va<=0&&d4>=d3&&d5>=d6){
    const double den=d4-d3+d5-d6;v=(d4-d3)/(den?den:1);u=1-v;
   }else{const double den=va+vb+vc;u=vb/(den?den:1);v=vc/(den?den:1);}
   const double qx=x+ux*u+vx*v,qy=y+uy*u+vy*v,qz=z+uz*u+vz*v;
   const double dist=(px-qx)*(px-qx)+(py-qy)*(py-qy)+(pz-qz)*(pz-qz);
   if(dist<best){best=dist;found=1;hit[0]=qx;hit[1]=qy;hit[2]=qz;}
  }
 }
 return found;
}
