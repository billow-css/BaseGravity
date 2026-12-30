// All dynamic quantities use f64, including intermediate constraint corrections.
#define IMPORT(name) extern "C" __attribute__((import_module("env"),import_name(#name)))
IMPORT(phase) void phase(int,int);
IMPORT(hypot) double hyp(double,double);
IMPORT(atan2) double angleOf(double,double);
IMPORT(sin) double sine(double);
IMPORT(cos) double cosine(double);
#define INLINE inline __attribute__((always_inline))
struct V {
 double x,y,z;
 INLINE V operator+(V v)const{return {x+v.x,y+v.y,z+v.z};}
 INLINE V operator-(V v)const{return {x-v.x,y-v.y,z-v.z};}
 INLINE V operator*(double k)const{return {x*k,y*k,z*k};}
 INLINE double dot(V v)const{return x*v.x+y*v.y+z*v.z;}
 INLINE V cross(V v)const{return {y*v.z-z*v.y,z*v.x-x*v.z,x*v.y-y*v.x};}
 INLINE double length()const{return __builtin_sqrt(dot(*this));}
 INLINE V unit()const{double d=length();return *this*(1/(d?d:1));}
};
struct Basis {
 V x,y,z;
 INLINE V apply(V p)const{return x*p.x+y*p.y+z*p.z;}
 INLINE Basis swing(V rest,V aim)const{
  V a=apply(rest).unit(),b=aim.unit(),v=a.cross(b);
  double c=a.dot(b);
  if(c<-.99999){
   V n=a.cross(__builtin_fabs(a.x)<.8?V{1,0,0}:V{0,1,0}).unit();
   return {n*(2*n.dot(x))-x,n*(2*n.dot(y))-y,n*(2*n.dot(z))-z};
  }
  auto rotate=[&](V p){V t=v.cross(p);return p+t+v.cross(t)*(1/(1+c));};
  return {rotate(x),rotate(y),rotate(z)};
 }
};
struct Point{V p,old;double w,floor,friction;};
struct Link{double a,b,l,k,tension;};
struct Contact{double a,b,c,d,r;};
namespace calibration {
#include "../world/joint-calibration.h"
}
struct Limb{
 double a,b,c,d,l1,l2,leg;
 V u,fold,lower,axis,side,flex;
 double length,bend,lateral;
 Basis upper;
 double facing;
 V eye,palm;
 double jointRange,tipRange;
};
static_assert(sizeof(Point)==9*8&&sizeof(Limb)==46*8);
INLINE void links(Point* p,const Link* list,int n,bool stop=false){
 for(int i=0;i<n;i++){
  const Link& t=list[i];
  Point &a=p[int(t.a)],&b=p[int(t.b)];
  V v=b.p-a.p;
  double d=v.dot(v);
  if(!(a.w+b.w)||d<1e-12||(stop&&d>=t.l*t.l)||(t.tension&&d<=t.l*t.l))continue;
  double k=(1-t.l/__builtin_sqrt(d))*t.k/(a.w+b.w);
  a.p=a.p+v*(a.w*k);b.p=b.p-v*(b.w*k);
 }
}
INLINE void collide(Point* p,const Contact& pair){
 Point &a=p[int(pair.a)],&b=p[int(pair.b)],&c=p[int(pair.c)],&d=p[int(pair.d)];
 V x=b.p-a.p,y=d.p-c.p,z=a.p-c.p;
 double aa=x.dot(x),bb=y.dot(y),ab=x.dot(y),ad=x.dot(z),bd=y.dot(z),den=aa*bb-ab*ab;
 double u=den>1e-10?bound((ab*bd-bb*ad)/den,0,1):0;
 double v=bb>1e-10?bound((ab*u+bd)/bb,0,1):0;
 if(aa>1e-10)u=bound((ab*v-ad)/aa,0,1);
 V r=z+x*u-y*v;
 double rr=r.dot(r);
 if(rr>=pair.r*pair.r||rr<1e-14)return;
 double len=__builtin_sqrt(rr),depth=pair.r-len;
 double A=a.w*(1-u),B=b.w*u,C=c.w*(1-v),D=d.w*v;
 double eff=A*(1-u)+B*u+C*(1-v)+D*v;
 if(eff<1e-8)return;
 double lift=smaller(.012,depth*(.18+.50*smaller(1,depth/(pair.r*.07)))),k=1/larger(eff,.12);
 V delta=(a.p-a.old)*(1-u)+(b.p-b.old)*u-(c.p-c.old)*(1-v)-(d.p-d.old)*v;
 V slip=delta-r*(delta.dot(r)/rr);
 double speed=slip.length(),friction=smaller(.32,.38*lift/(speed?speed:1));
 V push=V{r.x*lift/len,r.y*lift/len,r.z*lift/len}-slip*friction;
 a.p=a.p+push*(k*A);b.p=b.p+push*(k*B);
 c.p=c.p+push*(-k*C);d.p=d.p+push*(-k*D);
}
INLINE void hinge(Point* p,const Limb& t,double range){
 Point &a=p[int(t.a)],&b=p[int(t.b)],&c=p[int(t.c)];
 if(!a.w&&!b.w&&!c.w)return;
 V x=(b.p-a.p).unit(),y=(c.p-b.p).unit();
 V f=t.upper.swing(t.u,x).apply(t.fold),side=x.cross(f);
 double cos=bound(x.dot(y),-1,1),angle=angleOf(y.dot(f),cos);
 double lateral=side.dot(y),limit=t.leg?.045:.11;
 if(__builtin_fabs(lateral)>limit){
  double ratio=cos*t.l2/t.l1;
  double k=.52/larger(.05,c.w+a.w*ratio*ratio+b.w*((1+ratio)*(1+ratio)));
  V shift=side*bound((lateral-bound(lateral,-limit,limit))*t.l2*k,-.008,.008);
  a.p=a.p-shift*(a.w*ratio);b.p=b.p+shift*(b.w*(1+ratio));c.p=c.p-shift*c.w;
 }
 double excess=angle-bound(angle,-.018,(t.leg?calibration::hi[2]:calibration::hi[6])*range);
 if(!excess)return;
 V ga=f*(t.l2/t.l1),gc=side.cross(y).unit(),sum=ga+gc;
 double k=.52/larger(.05,a.w*ga.dot(ga)+b.w*sum.dot(sum)+c.w);
 double corr=bound(excess*t.l2*k,-.008,.008);
 a.p=a.p-ga*(a.w*corr);b.p=b.p+sum*(b.w*corr);c.p=c.p-gc*(c.w*corr);
}
INLINE void tip(Point* p,const Limb& t,double range,double dt){
 Point &a=p[int(t.a)],&b=p[int(t.b)],&c=p[int(t.c)],&d=p[int(t.d)];
 if(!c.w&&!d.w)return;
 Basis ref=t.upper.swing(t.u,b.p-a.p).swing(t.lower,c.p-b.p);
 if(c.w&&d.w&&t.facing){
  V dir=(d.p-c.p).unit();double cos=dir.dot(t.eye);
  V turn=(t.eye-dir*cos)*bound((cos-t.axis.dot(t.palm))*.003,-.0017,.0017);
  c.p=c.p+turn;d.p=d.p-turn;
 }
 V v=(d.p-c.p).unit(),neutral=ref.apply(t.axis),f=ref.apply(t.flex),s=ref.apply(t.side);
 double x=v.dot(f),y=v.dot(s),r=hyp(x,y);
 V target=neutral;
 if(r>=1e-8){
  double limit=range*r/hyp(x/t.bend,y/t.lateral);
  target=angleOf(r,v.dot(neutral))<=limit?v:neutral*cosine(limit)+(f*x+s*y)*(sine(limit)/r);
 }
 V diff=target*t.length-(d.p-c.p);
 double k=.89/(c.w+d.w);
 d.p=d.p+diff*(k*d.w);c.p=c.p-diff*(k*c.w);
 diff=(d.p-c.p)-(d.old-c.old);
 double l=diff.length(),max=t.length*dt*27;
 if(l>max){
  k=(l-max)/(l*(c.w+d.w));
  c.p=c.p+diff*(c.w*k);d.p=d.p-diff*(d.w*k);
 }
}
// JS hooks handle player input, moving supports, neck frame and scene contacts.
EXPORT(project) void project(Point* p,int n,const Link* springs,int ns,const Link* stops,int nt,
 const Link* bones,int nb,const Contact* pairs,int nc,const Limb* limbs,int nl,double range,double dt,int hooks,double* depths){
 for(int j=0;j<12;j++){
  if(j%3==0){phase(j,-1);links(p,springs,ns);}
  if(hooks&1)phase(j,0);
  links(p,stops,nt,true);
  if(j%2==0)for(int i=0;i<nc;i++)collide(p,pairs[i]);
  for(int i=0;i<nl;i++)hinge(p,limbs[i],limbs[i].jointRange);
  links(p,bones,nb);
  phase(j,1);
  for(int i=0;i<nl;i++)tip(p,limbs[i],limbs[i].tipRange,dt);
  if(hooks&2)phase(j,2);
  for(int i=0;i<n;i++){
   Point& q=p[i];
   double depth=q.floor-q.p.y;
   if(!q.w||depth<=0)continue;
   if(depths)depths[i]+=depth;
   q.p.y=q.floor;q.old.y=larger(q.old.y,q.floor);
   double dx=q.p.x-q.old.x,dz=q.p.z-q.old.z,speed=__builtin_sqrt(dx*dx+dz*dz);
   double k=smaller(1,depth*q.friction/(speed?speed:1));
   q.p.x-=dx*k;q.p.z-=dz*k;
  }
  if(hooks&4)phase(j,3);
 }
}
