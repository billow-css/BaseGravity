// Freestanding wasm32. No runtime or stack allocation. Math and interaction hooks are imported.
// Keep JS double intermediates and round only on Float32Array writes.
#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
struct Pair {
  int id, a, b, c, source, other;
  double A, B, C, inv, margin, sign, nx, ny, nz;
};
static_assert(sizeof(Pair)==96);

EXPORT(skin) void skin(const float* data, int count, const float* pose, int size, float* base) {
  for (int i=0; i<count; ++i, data+=16, base+=3) {
    const double x=data[0], y=data[1], z=data[2];
    double X=0,Y=0,Z=0;
    for (int l=0;l<4;++l) {
      const double w=data[12+l];
      if (!w || !(data[8+l]>=0 && data[8+l]<size/16)) continue;
      const float* m=pose+int(data[8+l])*16;
      X+=w*(x*m[0]+y*m[4]+z*m[8]+m[12]);
      Y+=w*(x*m[1]+y*m[5]+z*m[9]+m[13]);
      Z+=w*(x*m[2]+y*m[6]+z*m[10]+m[14]);
    }
    base[0]=X; base[1]=Y; base[2]=Z;
  }
}

static inline double gapAxis(const Pair& t,const float* base,const float* out,int k) {
  auto point=[&](int j){return double(base[3*j+k])+out[4*j+k];};
  return t.A*point(t.a)+t.B*point(t.b)+t.C*point(t.c)-base[t.id*3+k]-out[t.id*4+k];
}
EXPORT(layers) void layers(Pair* pairs,int count,const float* data,const float* pose,int size,
                            const float* base,float* out,const unsigned char* hidden,int refresh,int outward) {
  if (refresh) for(int i=0;i<count;i++) {
    Pair& t=pairs[i];
    const float* v=data+16*t.id;
    const double x=v[3],y=v[4],z=v[5];
    double X=0,Y=0,Z=0;
    for(int l=0;l<4;l++) {
      const double w=v[12+l];
      if(!w || !(v[8+l]>=0 && v[8+l]<size/16))continue;
      const float* m=pose+int(v[8+l])*16;
      X+=w*(x*m[0]+y*m[4]+z*m[8]);
      Y+=w*(x*m[1]+y*m[5]+z*m[9]);
      Z+=w*(x*m[2]+y*m[6]+z*m[10]);
    }
    double mag=__builtin_sqrt(X*X+Y*Y+Z*Z),scale=mag<.1?0:t.sign/mag;
    t.nx=X*scale;t.ny=Y*scale;t.nz=Z*scale;
  }
  for(int pass=0;pass<3;pass++) {
    bool changed=false;
    for(int i=0;i<count;i++) {
      const Pair& t=pairs[pass==1?count-i-1:i];
      const int flags=hidden[t.source]|hidden[t.other];
      if(flags&1)continue;
      const double x=gapAxis(t,base,out,0),y=gapAxis(t,base,out,1),z=gapAxis(t,base,out,2);
      const double gap=x*t.nx+y*t.ny+z*t.nz;
      if(gap>=t.margin-.00001 || gap<-.085 || x*x+y*y+z*z-gap*gap>.0064)continue;
      const double push=t.margin-gap<.02?t.margin-gap:.02;
      const double share=outward||(flags&2)?(t.sign>0?0:1):(t.sign>0?.9:.1);
      const double face=push*(1-share)*t.inv;
      auto move=[&](int j,double v){
        out[4*j]+=v*t.nx;out[4*j+1]+=v*t.ny;out[4*j+2]+=v*t.nz;
      };
      move(t.id,-(push*share));move(t.a,t.A*face);move(t.b,t.B*face);move(t.c,t.C*face);
      changed=true;
    }
    if(!changed)break;
  }
}

#include "bvh.h"
#include "rig.h"
#include "batch.h"
#include "garment.h"
#include "bind.h"
