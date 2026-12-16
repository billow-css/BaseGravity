// World-space garment particles. See panel-step.js for the portable path.
struct PanelPoint {V p,v,old;};
struct PanelInfo {double id,w,root,reach;};
struct PanelEdge {double a,b,length,compliance,lambda;};
INLINE V panelNear(V p,const Cap& cap){
 V axis=cap.q-cap.p;
 double t=mini(1,maxi(0,(p-cap.p).dot(axis)/maxi(1e-12,axis.dot(axis))));
 return cap.p+axis*t;
}
// Capsules approximate the body, not the cut of the garment. Calibrate in
// bind space, independently of the pose in which this instance was created.
EXPORT(panelBind) void panelBind(double* radii,const PanelInfo* info,int n,const float* data,const Cap* caps,int nc){
 for(int i=0;i<n;i++){
  V p=xyz(data+16*int(info[i].id));
  for(int j=0;j<nc;j++){
   const auto& c=caps[j];
   radii[i*nc+j]=mini(c.r+.004,maxi(0,(p-panelNear(p,c)).length()-.0001));
  }
 }
}
INLINE unsigned binKey(int x,int y,int z,unsigned mask){
 return ((unsigned(x)*73856093u)^(unsigned(y)*19349663u)^(unsigned(z)*83492791u))&mask;
}
INLINE void panelContacts(PanelPoint* s,const PanelInfo* info,int n,const float* data,int* buckets,int* next,int mask){
 for(int i=0;i<=mask;i++)buckets[i]=-1;
 for(int i=0;i<n;i++){
  V p=s[i].p;
  int x=int(__builtin_floor(p.x*64)),y=int(__builtin_floor(p.y*64)),z=int(__builtin_floor(p.z*64));
  int dx=p.x*64-x<.5?-1:1,dy=p.y*64-y<.5?-1:1,dz=p.z*64-z<.5?-1:1;
  for(int k=0;k<8;k++){
   int key=binKey(x+((k&1)?dx:0),y+((k&2)?dy:0),z+((k&4)?dz:0),mask);
   for(int j=buckets[key];j>=0;j=next[j]){
    V d=s[i].p-s[j].p;
    double sq=d.dot(d),w=info[i].w+info[j].w;
    if(sq>=.000049||sq<1e-16||!w)continue;
    V rest=xyz(data+int(info[i].id)*16)-xyz(data+int(info[j].id)*16);
    if(rest.dot(rest)<.000081)continue;
    V correction=d*((.007/__builtin_sqrt(sq)-1)/w);
    s[i].p=s[i].p+correction*info[i].w;s[j].p=s[j].p-correction*info[j].w;
   }
  }
  int key=binKey(x,y,z,mask);next[i]=buckets[key];buckets[key]=i;
 }
}
EXPORT(panelStep) void panelStep(PanelPoint* s,const PanelInfo* info,int n,PanelEdge* edge,int count,
 const float* base,const float* data,const Cap* caps,int nc,const double* radii,int* buckets,int* next,int mask,
 double dt,double gravity,int live,int ready,int grip,double tx,double ty,double tz){
 const V target={tx,ty,tz};
 const double* guided=reinterpret_cast<const double*>(info+n);
 V anchor=grip<0?V{}:xyz(data+16*int(info[grip].id));
 for(int i=0;i<n;i++){
  auto& a=s[i];V ref=xyz(base+3*int(info[i].id));
  if(!ready||!info[i].w){a.p=ref;a.v={};}
  a.old=a.p;
  if(info[i].w){
   V step=a.v*(dt/(1+dt*3.2));step.y-=gravity*dt*dt;
   if(guided[i]){
    V d=ref-a.p,away=xyz(data+16*int(info[i].id))-anchor;
    double hold=grip<0||guided[grip]!=guided[i]?1:mini(1,away.dot(away)/.0324);
    double rate=74*hold/mini(4,maxi(1,d.length()/.022));
    double h=dt*rate;
    step=(step+d*(h*h))*(1/((1+h)*(1+h)));
   }
   a.p=a.p+step;
   if(info[i].w<1)a.p=a.p+(ref-a.p)*.16;
  }
 }
 for(int i=0;i<count;i++)edge[i].lambda=0;
 for(int pass=0;pass<8;pass++){
  if(grip>=0){
   auto& a=s[grip];V d=target-a.p;
   a.p=a.p+d*mini(.74,.007/maxi(.000001,d.length()));
  }
  for(int k=0;k<count;k++){
   auto& e=edge[pass%2?count-1-k:k];
   int i=int(e.a),j=int(e.b);
   double wa=info[i].w,wb=info[j].w,alpha=e.compliance/(dt*dt);
   V d=s[i].p-s[j].p;double l=d.length();
   if(l<1e-9||!(wa+wb))continue;
   double dl=(e.length-l-alpha*e.lambda)/(wa+wb+alpha);
   e.lambda+=dl;V v=d*(dl/l);
   s[i].p=s[i].p+v*wa;s[j].p=s[j].p-v*wb;
  }
  if(pass==3||pass==7)panelContacts(s,info,n,data,buckets,next,mask);
  if(pass%2==0)continue;
  for(int i=0;i<n;i++)if(info[i].w){
   auto& a=s[i];V origin=s[int(info[i].root)].p,d=a.p-origin;
   double reach=info[i].reach*1.035+.004;
   if(d.dot(d)>reach*reach)a.p=origin+d*(reach/d.length());
   for(int j=0;j<nc;j++){
    const auto& cap=caps[j];
    V near=panelNear(a.p,cap),normal=a.p-near;
    double radius=radii[i*nc+j];
    if(normal.dot(normal)>=radius*radius)continue;
    if(normal.dot(normal)<1e-14)normal=a.old-near;
    if(normal.dot(normal)<1e-14)normal={0,0,1};
    a.p=near+normal*(radius/normal.length());
   }
   if(live)a.p.y=maxi(.004,a.p.y);
  }
 }
 for(int i=0;i<n;i++)if(info[i].w){
  V d=s[i].p-s[i].old;
  s[i].v=d*mini(1/dt,4/maxi(.000001,d.length()));
 }
}
EXPORT(panelDraw) void panelDraw(const PanelPoint* s,const PanelInfo* info,int n,const float* base,float* out){
 for(int i=0;i<n;i++)if(info[i].w){
  int id=int(info[i].id);V d=s[i].p-xyz(base+3*id);
  float* v=out+4*id;v[0]=d.x;v[1]=d.y;v[2]=d.z;v[3]=.00002;
 }
}
