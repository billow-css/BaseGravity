#pragma once
#include "contact.h"
#include <vector>

namespace lab {
struct Flex {
    struct End {int id; Vec arm{};};
    struct Row {
        End a,b;
        Vec n;
        double gap,k,c,mu;
        double j=0,t=0;
    };
    std::vector<Body> bodies;
    std::vector<Row> rows;
    double dt;
    Vec external{},before{};
    explicit Flex(double step):dt(step){}
    int add(double mass,Vec p,double inertia=1){
        bodies.push_back({mass,inertia,p});
        return int(bodies.size())-1;
    }
    static double dot(Vec a,Vec b){return a.x*b.x+a.y*b.y;}
    Vec momentum()const{
        Vec total{};
        for(auto& b:bodies)total=total+b.v*b.mass;
        return total;
    }
    void load(int id,Vec force){
        bodies[id].impulse({},force*dt);
        external=external+force*dt;
    }
    void start(){
        rows.clear();
        before=momentum();
        external={};
        for(int i=0;i<int(bodies.size());++i)load(i,{0,-9.8*bodies[i].mass});
    }
    Vec pos(End e)const{return e.id<0?e.arm:bodies[e.id].p+e.arm;}
    Vec speed(End e)const{
        if(e.id<0)return {};
        auto& b=bodies[e.id];
        return b.v+Vec{-e.arm.y,e.arm.x}*b.omega;
    }
    double inverse(End e,Vec n)const{
        if(e.id<0)return 0;
        auto& b=bodies[e.id];
        double r=cross(e.arm,n);
        return 1/b.mass+r*r/b.inertia;
    }
    void apply(End e,Vec j){
        if(e.id<0)external=external+j*(-1);
        else bodies[e.id].impulse(e.arm,j);
    }
    // Rest offsets use the fixture axes. Lever arms are world-space for this step.
    int link(End a,End b,Vec rest,double k,double c){
        Vec d=pos(a)+pos(b)*(-1)+rest*(-1);
        int index=int(rows.size());
        rows.push_back({a,b,{1,0},d.x,k,c,-1});
        rows.push_back({a,b,{0,1},d.y,k,c,-1});
        return index;
    }
    int contact(int top,int bottom,double thickness,double mu){
        double gap=pos({top}).y-pos({bottom}).y-thickness;
        rows.push_back({{top},{bottom},{0,1},gap,0,0,mu});
        return int(rows.size())-1;
    }
    void solve(Row& r){
        auto inv=[&](Vec n){return inverse(r.a,n)+inverse(r.b,n);};
        auto relative=[&](Vec n){return dot(speed(r.a)+speed(r.b)*(-1),n);};
        auto update=[&](Vec n,double& old,double next){
            Vec delta=n*(next-old);
            apply(r.a,delta);
            apply(r.b,delta*(-1));
            old=next;
        };
        double w=inv(r.n),free=relative(r.n)-w*r.j;
        if(r.mu<0){
            double beta=r.c+dt*r.k;
            update(r.n,r.j,-dt*(r.k*r.gap+beta*free)/(1+dt*beta*w));
            return;
        }
        update(r.n,r.j,std::max(0.,-(free+r.gap/dt)/w));
        Vec tangent{1,0};
        double bound=r.mu*r.j;
        update(tangent,r.t,std::clamp(r.t-relative(tangent)/inv(tangent),-bound,bound));
    }
    double advance(int iterations){
        for(int i=0;i<iterations;++i)for(auto& r:rows)solve(r);
        for(auto& b:bodies)b.integrate(dt);
        Vec error=momentum()+(before+external)*(-1);
        return std::hypot(error.x,error.y);
    }
};
}
