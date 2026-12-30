#pragma once
#include "world-manipulation.h"
namespace active {
// One row of a velocity constraint. Lambdas are impulses (N s).
struct AxisRow {
    Row jac{},response{};
    double rate=0,lambda=0;
    void prepare(const Segment& s,double t,V axis,const Matrix& inv,double loss){
        for(int j=0;j<N;j++)jac[j]=s.jac(j,t,axis);
        for(int j=0;j<N;j++)response[j]=dot(inv[j],jac);
        rate=1/(dot(jac,response)+loss);lambda=0;
    }
    void apply(Row& v,double next){add(v,response,next-lambda);lambda=next;}
    double trial(const Row& v,double bias,double loss)const{
        return lambda-rate*(dot(jac,v)+bias+loss*lambda);
    }
};
inline double project(double x,double y,double bound){
    const double sq=x*x+y*y;
    return sq>bound*bound?bound/std::sqrt(sq):1.;
}
struct BarGrip {
    // A horizontal rigid support. The closed hand resists radial load,
    // axial sliding is limited by friction and hand squeeze.
    bool held=false,broken=false;
    double left=0,right=0,force=0,squeeze=0,mu=0;
    V anchor{},bias{},reaction{};
    double gap=0;
    AxisRow axis[3];
    void release(bool lost=false){held=false;broken=lost;reaction={};}
    void prepare(const Point& p,const Matrix& inv){
        if(!held)return;
        V d=p.p-anchor;
        gap=std::sqrt(d.y*d.y+d.z*d.z);
        if(gap>.085||p.p.x<left||p.p.x>right){release(true);return;}
        // Sliding never stores tangential spring energy.
        bias=V{0,d.y,d.z}*std::min(.18/h,1.5/std::max(1e-9,gap));
        Segment seg{p,p,0};
        axis[0].prepare(seg,0,X,inv,.0003);
        axis[1].prepare(seg,0,Y,inv,.0003);
        axis[2].prepare(seg,0,Z,inv,.0003);
    }
    void solve(Row& v){
        if(!held)return;
        const double y=axis[1].trial(v,bias.y,.0003),z=axis[2].trial(v,bias.z,.0003);
        const double scale=project(y,z,h*force);
        axis[1].apply(v,y*scale);axis[2].apply(v,z*scale);
        const double radius=scale*std::sqrt(y*y+z*z);
        const double bound=std::min(mu*(squeeze*h+radius),std::sqrt(std::max(0.,h*h*force*force-radius*radius)));
        axis[0].apply(v,std::clamp(axis[0].trial(v,0,.0003),-bound,bound));
    }
    void finish(){
        if(held)reaction=V{axis[0].lambda,axis[1].lambda,axis[2].lambda}*(1/h);
    }
};
struct WorldContacts {
    struct Plane {
        int first,second;
        double t;
        V normal;
        double gap;
        bool fixed;
        AxisRow n,u,w;
        double rebound=0;
        void prepare(const Skeleton& sk,const Matrix& inv){
            Segment s{sk.points[first],sk.points[second],0};
            V a=cross(normal,std::abs(normal.y)<.8?Y:X);
            a=a*(1/std::max(1e-12,a.length()));
            n.prepare(s,t,normal,inv,.008);
            if(!fixed)return;
            u.prepare(s,t,a,inv,.002);w.prepare(s,t,cross(normal,a),inv,.002);
        }
        void solve(Row& v,double mu){
            double bias=gap>=0?gap/h:std::max(-.6,gap*.22/h);
            if(rebound>0)bias=std::min(bias,-rebound);
            n.apply(v,std::max(0.,n.trial(v,bias,.008)));
            if(!fixed||mu==0)return;
            if(!n.lambda&&!u.lambda&&!w.lambda)return;
            // Project both tangent impulses onto one Coulomb disk.
            double x=u.trial(v,0,.002),y=w.trial(v,0,.002);
            double k=project(x,y,mu*n.lambda);
            u.apply(v,k*x);w.apply(v,k*y);
        }
    };
    double friction=.55,normalN=0,tangentN=0;
    V impact{};
    double restitution=0;
    BarGrip hands[2];
    bool attached()const{return hands[0].held||hands[1].held;}
    std::vector<Plane> planes;
    Row kick{};
    Manipulation manual;
    void prepare(const Skeleton& sk,const Matrix& inv,Row& v){
        for(int j=0;j<N;j++)v[j]+=dot(inv[j],kick);
        kick={};
        manual.prepare(sk,inv);
        for(auto& c:planes){
            c.prepare(sk,inv);
            // Newton restitution only on closing, rigid contacts. Evaluate
            // once per substep, never once per solver iteration.
            const double closing=-dot(c.n.jac,v);
            c.rebound=c.fixed&&closing>.7&&c.gap<=h*closing?closing*restitution:0;
        }
        for(int i:{0,1})hands[i].prepare(sk.points[sk.wrists[i]+1],inv);
    }
    void solve(Row& v){
        for(auto& c:manual.rows)c.solve(v);
        for(auto& c:planes)c.solve(v,friction);
        for(auto& hand:hands)hand.solve(v);
    }
    void finish(const Row& v){
        normalN=tangentN=0;
        for(auto& c:planes){
            c.gap+=h*dot(c.n.jac,v);
            if(c.fixed)impact=impact+c.normal*c.n.lambda;
            normalN+=c.n.lambda/h;
            tangentN+=std::hypot(c.u.lambda,c.w.lambda)/h;
        }
        for(auto& hand:hands)hand.finish();
    }
};
}
