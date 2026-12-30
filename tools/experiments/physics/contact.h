#pragma once
#include <algorithm>
#include <cmath>

namespace lab {
struct Vec {
    double x=0,y=0;
    Vec operator+(Vec b) const {return {x+b.x,y+b.y};}
    Vec operator*(double s) const {return {x*s,y*s};}
};
inline double cross(Vec a,Vec b){return a.x*b.y-a.y*b.x;}
inline Vec rotate(Vec v,double a){
    return {v.x*cos(a)-v.y*sin(a),v.x*sin(a)+v.y*cos(a)};
}

// Plane frame: x downslope, y outward. The shell is massless.
// Solve P = dt [k (-gap - dt v+) - c v+], v+ = free + w P.
// One total impulse satisfies both the material law and the hard core.
struct Shell {
    double k=1000, damping=24, depth=.012;
    double normal(double gap,double free,double w,double dt) const {
        if(gap+dt*free>=0)return 0;
        const double b=damping+dt*k;
        const double soft=dt*(-k*gap-b*free)/(1+dt*b*w);
        const double stop=(-(gap+depth)/dt-free)/w;
        // No pre-contact damping impulse may reverse a closing gap.
        return std::max({0.,stop,std::min(soft,(-gap/dt-free)/w)});
    }
};

struct Body {
    double mass, inertia;
    Vec p{},v{};
    double angle=0,omega=0;
    void impulse(Vec r,Vec j){
        v=v+j*(1/mass);
        omega+=cross(r,j)/inertia;
    }
    void integrate(double dt){
        p=p+v*dt;
        angle+=dt*omega;
    }
};

struct Contact {
    Vec r;
    double pn=0,pt=0;
};

struct Box {
    double halfWidth=.16,halfHeight=.08;
    Body body{1,(halfWidth*halfWidth+halfHeight*halfHeight)/3,{0,halfHeight}};
    Shell skin{500,12,.012}; // two parallel pads
    double muS=.5,muD=.4;
    double step(double dt,Vec acceleration){
        auto& b=body;
        b.v=b.v+acceleration*dt;
        Contact points[4];
        int n=0;
        for(double x:{-halfWidth,halfWidth})for(double y:{-halfHeight,halfHeight})
            points[n++].r=rotate({x,y},b.angle);
        // Project accumulated impulses. Subtract this row's previous
        // contribution before recomputing it; keep all other rows.
        // Try a static cone for the whole patch first. Switching individual
        // corners during iteration mistakes transient imbalance for sliding.
        const Body freeBody=b;
        auto solve=[&](double mu){
            for(int pass=0;pass<64;pass++)for(auto& c:points){
                const Vec r=c.r;
                const double wn=1/b.mass+r.x*r.x/b.inertia;
                const double free=b.v.y+r.x*b.omega-wn*c.pn;
                const double pn=skin.normal(b.p.y+r.y,free,wn,dt);
                b.impulse(r,{0,pn-c.pn});
                c.pn=pn;
                const double wt=1/b.mass+r.y*r.y/b.inertia;
                const double stick=c.pt-(b.v.x-r.y*b.omega)/wt;
                const double pt=std::clamp(stick,-mu*pn,mu*pn);
                b.impulse(r,{pt-c.pt,0});
                c.pt=pt;
            }
        };
        solve(muS);
        for(const auto& c:points){
            if(c.pn>0&&std::abs(b.v.x-c.r.y*b.omega)>1e-8){
                b=freeBody;
                for(auto& row:points)row.pt=row.pn=0;
                solve(muD);
                break;
            }
        }
        b.integrate(dt);
        double normal=0;
        for(const auto& c:points)normal+=c.pn;
        return normal;
    }
};
} // namespace lab
