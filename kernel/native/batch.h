// Dense surface paths. Keep the same operation order and rounding as the
// reference so that a Worker can hand its state back to the main thread.
INLINE V xyz(const float *p){return {p[0],p[1],p[2]};}
INLINE double mini(double a,double b){return a<b?a:b;}
INLINE double maxi(double a,double b){return a>b?a:b;}
EXPORT(combine) void combine(float* p,const float* out,int n){
 for(int i=0;i<n;i++)for(int j=0;j<3;j++)p[3*i+j]+=out[4*i+j];
}
EXPORT(floorCover) double floorCover(const float* base,float* out,const unsigned char* mask,int n,double cover){
 double residual=0;
 for(int i=0;i<n;i++){
  const double y=double(base[3*i+1])+out[4*i+1];
  double d=mask[i]&&y<.012?.012*.012/(.024-y)-y:-y;
  if(d>0){
   residual=maxi(residual,d-cover);out[4*i+1]+=d;out[4*i+3]=maxi(out[4*i+3],mini(d,cover));
  }
 }
 return residual;
}
INLINE int rnd(double v){return int(__builtin_floor(v+.5));}
EXPORT(bends) void bends(const float* base,const float* out,const int* heads,const unsigned* edges,const int* links,
                         signed char* dst,int* range,int n){
 int first=n,last=-1;
 for(int i=0;i<n;i++){
  if(out[4*i+3]<=.00001)continue;
  if(first==n)first=i;
  last=i;V before={},after={};
  for(int e=heads[i];e>=0;e=links[e]){
   if(e&1)continue;
   int b=edges[e],c=edges[e%6==4?e-4:e+2];
   V u=xyz(base+3*b)-xyz(base+3*i),v=xyz(base+3*c)-xyz(base+3*i);
   before=before+u.cross(v);
   u=u+(xyz(out+4*b)-xyz(out+4*i));v=v+(xyz(out+4*c)-xyz(out+4*i));
   after=after+u.cross(v);
  }
  double k=127/maxi(1e-18,__builtin_sqrt(before.dot(before)*after.dot(after)));
  V cross=before.cross(after)*k;
  dst[i*4]=rnd(cross.x);dst[i*4+1]=rnd(cross.y);dst[i*4+2]=rnd(cross.z);dst[i*4+3]=rnd(before.dot(after)*k);
 }
 range[0]=first;range[1]=last;
}
struct Cloth {V p,v,d;};
struct Patch {int id,idx;double w;};
EXPORT(scatter) void scatter(const Cloth* state,const Patch* patches,int n,float* out){
 for(int i=0;i<n;i++){
  auto& a=patches[i];float* p=out+4*a.id;const V d=state[a.idx].d*a.w;
  p[0]+=d.x;p[1]+=d.y;p[2]+=d.z;
 }
}
EXPORT(fabric) void fabric(Cloth* state,int n,const Patch* info,V* target,const int* edge,int count,
                          const float* data,const float* pose,int size,const float* base,double dt,double loose,double gravity,int live){
 for(int i=0;i<n;i++){
  auto& a=state[i];
  if(!loose){a.p.x=__builtin_nan("");a.v={};a.d={};target[i]={};continue;}
  if(info[i].w<0){a.p=xyz(base+3*info[i].id);target[i]={};continue;}
  const double k=loose*info[i].w,spring=180+1050*(1-k),drag=2*__builtin_sqrt(spring),h=dt*dt;
  const double follow=1/(1+dt*drag+h*spring);
  const V pos=xyz(base+3*info[i].id);
  const V shift=live&&!__builtin_isnan(a.p.x)?a.p-pos:V{};
  a.p=pos;
  auto axis=[&](double& d,double& v,double s,double t,double g){
   const double inertial=mini(.06,maxi(-.06,s))*k*.36,old=d;
   d=old+inertial+(v*dt+h*(t*800*k-spring*(old+inertial)-g))*follow;
   v=(d-old-inertial)/dt;
  };
  axis(a.d.x,a.v.x,shift.x,target[i].x,0);
  axis(a.d.y,a.v.y,shift.y,target[i].y,live?gravity*k:0);
  axis(a.d.z,a.v.z,shift.z,target[i].z,0);
  target[i]={};
 }
 if(!loose)return;
 for(int pass=0;pass<2;pass++)for(int i=0;i<count;i++){
  auto& a=state[edge[2*i]];auto& b=state[edge[2*i+1]];
  const V x=b.p-a.p,d=b.d-a.d,y=x+d;
  const double k=.29*(1-x.length()/maxi(.00001,y.length()));
  const V v=y*k+d*.038;
  if(info[edge[2*i]].w>=0)a.d=a.d+v;
  if(info[edge[2*i+1]].w>=0)b.d=b.d-v;
 }
 for(int i=0;i<n;i++){
  if(info[i].w<0)continue;
  auto& a=state[i];double mag=a.d.length();
  if(mag>.04*loose)a.d=a.d*(mini(.092,.04*loose+.86*(mag-.04*loose))/mag);
  const float* v=data+info[i].id*16;
  if(v[8]>=0&&v[8]<size/16){
   const float* m=pose+int(v[8])*16;
   const V normal=xyz(m)*v[3]+xyz(m+4)*v[4]+xyz(m+8)*v[5];
   const double depth=-normal.dot(a.d)-.006;
   if(depth>0)a.d=a.d+normal*depth;
  }
  if(live)a.d.y=maxi(a.d.y,mini(.032,.002-a.p.y));
 }
}
struct Fur {int id,a,b,pad;double t,blend;};
struct Cap {V p,q;double r;};
EXPORT(compress) void compress(const Fur* fur,int count,const V* pts,const Cap* caps,int num,const float* base,float* out){
 for(int i=0;i<count;i++){
  auto& f=fur[i];
  int j=3*f.id,k=4*f.id;
  V x=xyz(base+j)+xyz(out+k),center=pts[f.a]*(1-f.t)+pts[f.b]*f.t;
  for(int c=0;c<num;c++){
   auto& cap=caps[c];V v=cap.q-cap.p;
   double l=v.dot(v),u=mini(1,maxi(0,(x-cap.p).dot(v)/(l?l:1)));
   V near=cap.p+v*u,delta=x-near;
   double d2=delta.dot(delta),radius=cap.r+.008;
   if(d2>=radius*radius)continue;
   V n=center-near;double d=n.length();if(d<.001)continue;
   x=x+n*(f.blend*(radius-__builtin_sqrt(d2))/d);
  }
  V delta=x-xyz(base+j)-xyz(out+k);
  double l=delta.length();delta=delta*mini(1,.075/(l?l:1));
  out[k]+=delta.x;out[k+1]+=delta.y;out[k+2]+=delta.z;
 }
}
EXPORT(tailContact) void tailContact(V* point,const Cap* caps,int n,double radius){
 V p=*point;
 for(int i=0;i<n;i++){
  const auto& c=caps[i];
  V dir=c.q-c.p,d=p-c.p;
  double l=dir.dot(dir);
  d=d-dir*bound(d.dot(dir)/(l?l:1),0,1);
  double d2=d.dot(d),rad=c.r+radius;
  if(d2>=rad*rad||d2<1e-12)continue;
  double r=__builtin_sqrt(d2);
  p=p+d*(mini(.022,(rad-r)*.74)/r);
 }
 *point=p;
}
EXPORT(avoid) void avoid(V* point,const Cap* spheres,int n,double radius,double scale,int skipA,int skipB){
 V p=*point;
 for(int i=0;i<n;i++){
  if(i==skipA||i==skipB)continue;
  const auto& q=spheres[i];V delta=p-q.p;
  double d=delta.length(),min=(q.r+radius)*scale;
  if(d<min&&d>1e-6)p=p+delta*(mini(.012,(min-d)*.72)/d);
 }
 *point=p;
}
EXPORT(morph) void morph(const double* rows,int count,const float* data,const float* pose,int size,float* out,int nv,double scale,double amount){
 for(int j=0;j<count;j++,rows+=4){
  if(!(rows[0]>=0&&rows[0]<nv))continue;
  int i=int(rows[0]);const float* v=data+16*i;
  for(int k=0;k<4;k++){
   double w=v[12+k]*scale*amount;
   if(!w||!(v[k+8]>=0&&v[k+8]<size/16))continue;
   const float* m=pose+int(v[k+8])*16;
   for(int a=0;a<3;a++)out[i*4+a]+=w*(rows[1]*m[a]+rows[2]*m[a+4]+rows[3]*m[a+8]);
  }
 }
}
EXPORT(paint) void paint(const double* rows,int count,float* out,int nv,double x,double y,double z,double amount,double share){
 for(int i=0;i<count;i++,rows+=2){
  if(!(rows[0]>=0&&rows[0]<nv))continue;
  float* p=out+4*int(rows[0]);double w=rows[1];
  p[0]+=x*w*share;p[1]+=y*w*share;p[2]+=z*w*share;p[3]+=amount*w*share;
 }
}
