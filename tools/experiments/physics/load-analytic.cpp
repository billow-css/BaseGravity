#include "load-transfer.h"
#include <iostream>
using namespace transfer;
static void expect(bool b,const char* label){
    if(!b)throw std::runtime_error(label);
}
static void near(double v,double ref){expect(std::abs(v-ref)<1e-5,"analytical mismatch");}
static Reactions groundCase(double z,double acceleration,double pull,double mu,int copies=1,double yaw=0){
    auto rot=[&](V v){return spin(v,Y,yaw);};
    V c=rot({0,.5,z}),grab=rot({0,.8,z}),force=rot({0,0,pull});
    Demand d(50,9.8,.9,c,rot({0,0,acceleration}),{},force,cross(grab-c,force));
    near(d.cop().dot(rot(Z)),z+(.8*pull-25*acceleration)/490);
    Reactions p(d);
    for(double pos:{0.,.30,.44}){
        Pad pad;pad.group=pos?Feet:Hip;pad.at=rot(Z*pos);pad.mu=mu;
        for(int k=0;k<copies;k++)p.addPad(pad,c);
    }
    p.require(d);
    return p;
}
int main(){
    auto bounds=[](const Reactions& p,double expected,double top=-1.){
        auto r=capacity(p.lp,p.group[Hip]);
        expect(r.status==Feasible,"missing feasible interval");
        near(r.min,expected);
        if(top>=0)near(r.max,top);
    };
    bounds(groundCase(.18,0,0,.8),196,490-490*.18/.44);
    bounds(groundCase(.18,0,0,.8,3,.8),196);
    bounds(groundCase(.33,0,0,.8),0);
    bounds(groundCase(.33,1.2,0,.8),51);
    bounds(groundCase(.33,-.6,0,.8),0);
    bounds(groundCase(.27,0,35,.8),0);
    bounds(groundCase(.27,0,0,.8),49);
    for(int direction:{-1,1}){
        Demand d(50,9.8,.9,{direction*.05,.5,0});
        Reactions mirrored(d);
        for(double x:{-.1,.1}){
            Pad pad;pad.at={x,0,0};
            mirrored.addPad(pad,d.center);
        }
        mirrored.require(d);
        auto result=capacity(mirrored.lp,mirrored.contact[1][1]);
        expect(result.status==Feasible,"mirror");
        near(result.min,245+direction*122.5);
    }
    auto ice=groundCase(.33,1.2,0,.10);
    expect(capacity(ice.lp,ice.group[Hip]).status==Impossible,"ice");
    auto ankle=groundCase(.33,0,0,.8);
    ankle.lp.equal(ankle.group[Hip],0);
    ankle.lp.range(ankle.contact[1][1]*.07-ankle.contact[2][1]*.07,-16,16);
    expect(capacity(ankle.lp,ankle.group[Hip]).status==Impossible,"limited ankle");
    Demand bare(50,9.8,.9,{0,.5,0});
    Reactions air(bare);
    Pad internal;internal.excluded=true;internal.measured=490;
    air.addPad(internal,bare.center);
    air.require(bare);
    expect(capacity(air.lp,air.group[Feet]).status==Impossible,"no self support");
    Demand falling(50,9.8,.9,{0,.5,0},{0,-9.8,0});
    Reactions flight(falling);flight.require(falling);
    bounds(flight,0,0);
    Demand slip(50,9.8,.9,{0,.5,0},{-1.96,0,0},{0,0,-49});
    Pad moving;moving.mu=.2;moving.slip={1,0,0};
    Reactions sliding(slip);sliding.addPad(moving,slip.center);sliding.require(slip);
    bounds(sliding,0,0);
    moving.slip={-1,0,0};
    Reactions reverse(slip);reverse.addPad(moving,slip.center);reverse.require(slip);
    expect(capacity(reverse.lp,reverse.group[Feet]).status==Impossible,"slip direction");
    auto outside=groundCase(.51,0,0,.8);
    expect(capacity(outside.lp,outside.group[Hip]).status==Impossible,"outside");
    auto sit=groundCase(.18,0,0,.8);
    auto a=allocate(sit.lp,sit.group[Hip],sit.group[Feet],250,240,0,4,{sit.group[Feet]});
    expect(a.status==Feasible,"transfer");
    near(a.available,54);near(a.request,4);near(sit.group[Feet].at(a.candidate),244);
    auto rate=groundCase(.18,0,0,.8);
    rate.lp.below(rate.group[Hip],200);
    auto distant=allocate(rate.lp,rate.group[Hip],rate.group[Feet],250,240,0,4,{});
    expect(distant.status==Impossible,"rate-limited unloaded point");
    Problem p;Expr hip=p.variable(),feet=p.variable();p.equal(feet+hip,510);
    auto dynamic=allocate(p,hip,feet,196,294,20,30,{});
    expect(dynamic.status==Feasible,"vertical change");
    near(feet.at(dynamic.candidate),344);near(hip.at(dynamic.candidate),166);
    auto missing=groundCase(.18,0,0,.8);
    missing.lp.equal(missing.group[Hip],0);
    expect(capacity(missing.lp,missing.group[Hip]).status==Impossible,"ghost support");
    std::cout<<"analytic load, friction, ankle, mirror, resampling, release and simultaneous transfer passed\n";
}
