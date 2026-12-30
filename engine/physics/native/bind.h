// Build layer contacts in bind space using an ordered spatial hash.
struct Cell {int x,y,z,tri,next;};
struct Sample {int id,a,b,c;double A,B,C,sign,margin,inv,dist;};
static_assert(sizeof(Sample)==72);
INLINE unsigned binHash(int x,int y,int z){return (unsigned(x)*73856093u^unsigned(y)*19349663u^unsigned(z)*83492791u)&262143u;}
INLINE int binAt(double x){return int(__builtin_floor(x/.018));}
INLINE bool solid(const unsigned char* alpha,int k,double x,double y){
 if(k<0)return true;
 if(!(x>-1e6&&x<1e6&&y>-1e6&&y<1e6))return false;
 int i=int(__builtin_floor(512*x))&511,j=int(__builtin_floor(512*y))&511;
 return alpha[k*262144+i+512*j]>=128;
}
EXPORT(bindLayers) int bindLayers(const float* data,int n,const int* faces,int count,const int* mat,const int* layers,
 const int* maskIndex,const unsigned char* alpha,const unsigned char* head,const int* group,int* bins,Cell* cells,int capacity,int* last,Sample* pairs){
 int size=0,total=0;
 for(int j=count-3;j>=0;j-=3){
  int a=faces[j],b=faces[j+1],c=faces[j+2];
  if(a<0||b<0||c<0||a>=n||b>=n||c>=n||mat[a]<0||!layers[mat[a]]||head[a]||head[b]||head[c])continue;
  const float *p=data+16*a,*q=data+16*b,*r=data+16*c;
  auto low=[&](int i){return binAt(mini(p[i],mini(q[i],r[i])));};
  auto high=[&](int i){return binAt(maxi(p[i],maxi(q[i],r[i])));};
  int x0=low(0),y0=low(1),z0=low(2),x1=high(0),y1=high(1),z1=high(2);
  if(x1-x0>32||y1-y0>32||z1-z0>32)continue;
  for(int x=x0;x<=x1;x++)for(int y=y0;y<=y1;y++)for(int z=z0;z<=z1;z++){
   if(size>=capacity)return -1;
   int& first=bins[binHash(x,y,z)];
   cells[size]={x,y,z,j,first};first=++size;
  }
 }
 for(int id=0;id<n;id++){
  int mi=mat[id];if(mi<0||!layers[mi]||head[id])continue;
  int layer=layers[mi];const float* vtx=data+16*id;
  V p=xyz(vtx),N=xyz(vtx+3);double norm=N.dot(N);
  if(!(norm>.5&&norm<=1.1)||!solid(alpha,maskIndex[mi],vtx[6],vtx[7]))continue;
  constexpr double reach=.055;
  int x=binAt(p.x-reach*N.x),y=binAt(p.y-reach*N.y),z=binAt(p.z-reach*N.z);
  auto first=[](int i,double p,double v){return v?((i+(v>0))*.018-p)/v:__builtin_inf();};
  double X=first(x,p.x,N.x),Y=first(y,p.y,N.y),Z=first(z,p.z,N.z);
  Sample* below=pairs+total;Sample* above=below+1;
  below->dist=above->dist=__builtin_inf();
  for(int s=0;s<32;s++){
   for(int at=bins[binHash(x,y,z)];at;){
    const Cell& cell=cells[at-1];at=cell.next;
    if(cell.x!=x||cell.y!=y||cell.z!=z)continue;
    int j=cell.tri;
    if(last[j/3]==id+1)continue;
    last[j/3]=id+1;
    const int a=faces[j],b=faces[j+1],c=faces[j+2],m=mat[a],other=layers[m];
    if((m==mi&&group[id]==group[a])||(layer==1&&other==1&&m!=mi))continue;
    const float *f=data+16*a,*g=data+16*b,*h=data+16*c;
    V q=xyz(f),u=xyz(g)-q,v=xyz(h)-q,H=N.cross(v);
    double det=u.dot(H);if(__builtin_fabs(det)<1e-10)continue;
    V D=p-q;double B=D.dot(H)/det;if(B<-.00001||B>1.00001)continue;
    V Q=D.cross(u);double C=N.dot(Q)/det,A=1-B-C;if(C<-.00001||A<-.00001)continue;
    double d=v.dot(Q)/det,dist=__builtin_fabs(d);
    bool known=layer>0&&other>0&&layer!=other;
    double sign=known?(other>layer?1:-1):(d>0?1:-1);
    if(known?d*sign<-.012||dist>reach:dist<.00015||dist>.024)continue;
    auto& t=sign>0?*above:*below;if(dist>=t.dist)continue;
    auto read=[&](int k){return A*f[k]+B*g[k]+C*h[k];};
    if(read(3)*N.x+read(4)*N.y+read(5)*N.z<(known?.35:.72))continue;
    if(!solid(alpha,maskIndex[m],read(6),read(7)))continue;
    int inner=sign>0?layer:other;
    t.id=id;t.a=a;t.b=b;t.c=c;t.A=A;t.B=B;t.C=C;t.sign=sign;t.dist=dist;
    t.margin=known?(inner==1?.008:.003):mini(.003,dist*.8);t.inv=1/(A*A+B*B+C*C);
   }
   if(X<Y&&X<Z){if(X>reach)break;x+=N.x<0?-1:1;X+=.018/__builtin_fabs(N.x);}
   else if(Y<Z){if(Y>reach)break;y+=N.y<0?-1:1;Y+=.018/__builtin_fabs(N.y);}
   else{if(Z>reach)break;z+=N.z<0?-1:1;Z+=.018/__builtin_fabs(N.z);}
  }
  if(below->dist<=reach)total++;
  if(above->dist<=reach){
   auto& t=pairs[total++];if(&t!=above){
    t.id=above->id;t.a=above->a;t.b=above->b;t.c=above->c;
    t.A=above->A;t.B=above->B;t.C=above->C;t.sign=above->sign;
    t.dist=above->dist;t.margin=above->margin;t.inv=above->inv;
   }
  }
 }
 return total;
}
