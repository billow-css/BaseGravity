#pragma once
#include "world-manipulation.h"
// One-sided samples from the scene's existing mesh BVH. The environment is
// frozen for a host step, while the actor responds in its own mass matrix.
namespace active {
struct WorldContacts {
    struct Plane {
        int first,second;
        double t;
        V normal;
        double gap;
        Row jac{},response{};
        double rate=0,impulse=0;
    };
    std::vector<Plane> planes;
    Row kick{};
    Manipulation manual;
    void prepare(const Skeleton& sk,const Matrix& inv,Row& v){
        for(int j=0;j<N;j++)v[j]+=dot(inv[j],kick);
        kick={};
        manual.prepare(sk,inv);
        for(auto& c:planes){
            Segment s{sk.points[c.first],sk.points[c.second],0};
            for(int j=0;j<N;j++)c.jac[j]=s.jac(j,c.t,c.normal);
            for(int j=0;j<N;j++)c.response[j]=dot(inv[j],c.jac);
            c.rate=1/(dot(c.jac,c.response)+.008);
            c.impulse=0;
        }
    }
    void solve(Row& v){
        for(auto& c:manual.rows)c.solve(v);
        for(auto& c:planes){
            double bias=c.gap>=0?c.gap/h:std::max(-.6,c.gap*.22/h);
            double next=std::max(0.,c.impulse-c.rate*(dot(c.jac,v)+bias+.008*c.impulse));
            add(v,c.response,next-c.impulse);c.impulse=next;
        }
    }
    void finish(const Row& v){
        for(auto& c:planes)c.gap+=h*dot(c.jac,v);
    }
};
}
