#pragma once
#include "load-linear.h"
#include "../../../engine/physics/world/articulated.h"

namespace transfer {
using namespace active;
enum Group { Feet, Knees, Hip, Hands, Other, Groups };
enum Site { Heel,Toe,Ankle,Thigh,Knee,Shin,Seat,Palm,Arm,Trunk };
struct Pad {
    int index=-1,side=-1;
    Group group=Feet;
    Site site=Heel;
    V at{},slip{};
    double mu=.8,measured=0;
    bool excluded=false;
};
struct Demand {
    double weight=0,span=0;
    V center{},force{},moment{};
    // External loads include the applied grip but exclude gravity and
    // the ground contacts about to be allocated.
    Demand(double mass,double gravity,double length,V com,V accel={},V spinRate={},
        V external={},V torque={}):weight(mass*gravity),span(length),center(com),
        force(accel*mass+Y*weight-external),moment(spinRate-torque){}
    V cop()const{
        if(force.y<=1e-8)throw std::domain_error("undefined pressure center");
        return {center.x+(moment.z-center.y*force.x)/force.y,0,
                center.z-(moment.x+center.y*force.z)/force.y};
    }
};
using Triple=std::array<Expr,3>;
struct Reactions {
    Problem lp;
    std::vector<Triple> contact;
    std::array<Expr,Groups> group{};
    Triple force{},moment{};
    double weight;
    explicit Reactions(const Demand& d):weight(d.weight){}
    void addPad(const Pad& p,const V& center,int edges=8){
        Triple f{};
        if(!p.excluded){
            f[1]=lp.variable(weight);
            if(p.slip.length()>.035){
                const V tangent=p.slip*(-p.mu/p.slip.length());
                f[0]=f[1]*tangent.x;f[2]=f[1]*tangent.z;
            }else if(p.mu>0){
                // Normal >= 0; translated coordinates encode signed tangents.
                f[0]=lp.variable(weight)-f[1]*p.mu;
                f[2]=lp.variable(weight)-f[1]*p.mu;
                const double angle=std::acos(-1.)/edges;
                for(int i=0;i<edges;i++){
                    const double alpha=(2*i+1)*angle;
                    lp.below(f[0]*std::cos(alpha)+f[2]*std::sin(alpha)-
                             f[1]*(p.mu*std::cos(angle)),0);
                }
            }
        }
        const V r=p.at-center;
        for(int j=0;j<3;j++)force[j].plus(f[j],1);
        moment[0].plus(f[2],r.y);moment[0].plus(f[1],-r.z);
        moment[1].plus(f[0],r.z);moment[1].plus(f[2],-r.x);
        moment[2].plus(f[1],r.x);moment[2].plus(f[0],-r.y);
        group[p.group].plus(f[1],1);
        contact.push_back(f);
    }
    void require(const Demand& d,double forceTol=0,double torqueTol=0){
        lp.equal(force[0],d.force.x,forceTol);
        lp.equal(force[1],d.force.y,forceTol);
        lp.equal(force[2],d.force.z,forceTol);
        lp.equal(moment[0],d.moment.x,torqueTol);
        lp.equal(moment[1],d.moment.y,torqueTol);
        lp.equal(moment[2],d.moment.z,torqueTol);
    }
};
struct Range {
    Result status=Unknown;
    double min=0,max=0;
    Values light{},heavy{};
};
inline Range capacity(const Problem& lp,const Expr& donor){
    Basis b(lp);
    Range r;
    r.status=b.maximize(donor*(-1),r.light);
    if(r.status!=Feasible)return r;
    r.min=std::max(0.,donor.at(r.light));
    r.status=b.maximize(donor,r.heavy);
    if(r.status==Feasible){
        r.max=std::max(0.,donor.at(r.heavy));
        if(r.max+1e-5<r.min)r.status=Unknown;
    }
    return r;
}
struct Allocation {
    Result status=Unknown;
    double available=0,request=0;
    Values candidate{};
};
// The receiver must accept the simultaneous change in net vertical
// load. A shift to a third group does not count as a transfer.
inline Allocation allocate(const Problem& constraints,const Expr& donor,const Expr& receiver,
        double previous,double received,double deltaTotal,double maxStep,
        const std::vector<Expr>& regularize){
    Allocation a;
    Problem joint=constraints;
    joint.equal(donor+receiver,previous+received+deltaTotal);
    joint.below(donor,previous);
    Basis b(joint);
    a.status=b.maximize(donor*(-1),a.candidate);
    if(a.status!=Feasible)return a;
    a.available=std::max(0.,previous-donor.at(a.candidate));
    a.request=std::min(a.available,maxStep);
    joint.equal(donor,previous-a.request,1e-6);
    Basis slow(joint);
    a.status=slow.maximize(Expr{},a.candidate);
    if(a.status==Feasible)slow.smooth(regularize,a.candidate);
    return a;
}
}
