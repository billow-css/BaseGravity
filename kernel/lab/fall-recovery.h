#pragma once
#include "articulated.h"

namespace active {
struct FallRecovery {
    // The floating base uses Y-Z-X angles. After a side roll,
    // (y+pi,pi-z,x+pi) describes exactly the same frame and
    // (dy,-dz,dx) the same world angular velocity. Change chart
    // only on a supported body, before computing new Jacobians.
    static bool chart(Dynamics& a){
        constexpr double pi=3.141592653589793;
        if(std::abs(a.q[4])<=pi*.5&&std::abs(a.q[5])<=pi)return false;
        double roll=std::remainder(a.q[4],2*pi);
        if(std::abs(roll)>pi*.5){
            a.q[3]=std::remainder(a.q[3]+pi,2*pi);
            roll=std::copysign(pi,roll)-roll;
            a.v[4]=-a.v[4];
            a.q[5]+=pi;
        }
        a.q[4]=roll;
        a.q[5]=std::remainder(a.q[5],2*pi);
        a.now.build(a.s,a.q);
        return true;
    }
    // A tail trapped beneath the pelvis may briefly carry the body.
    // Never count it as a foot or as permission to rise.
    static bool supportedTail(const Dynamics& a){
        if(!a.tail)return false;
        double impulse=0;
        for(const auto& pad:a.tail->ground)impulse+=pad.lambda;
        return impulse>.2*h*a.now.mass*g;
    }
    double back=0,front=0,side=0;
    enum Direction {Unknown,Back,Front} direction=Unknown;
    bool interrupted=false;
    void sample(const Dynamics& a,bool grounded){
        const auto& sk=a.now;
        double torso=0;
        for(const auto& c:a.contacts)if(c.index==0||c.index==1)torso+=c.lambda[1]/h;
        const double normal=.07*sk.mass*g;
        const bool bearing=grounded&&(torso>normal||a.load[6]>normal);
        // Head, arms and external grips cannot certify trunk support.
        double up=.65*sk.chest.z.y+.35*sk.body.z.y;
        const bool knees=a.load[2]+a.load[3]>normal;
        back=bearing&&up>.24?back+h:0;
        front=grounded&&(bearing||knees)&&up<-.24?front+h:0;
        side=bearing&&std::abs(up)<=.24?side+h:0;
        direction=back>.12?Back:front>.12?Front:side>.25?(knees?Front:Back):Unknown;
    }
};
}
