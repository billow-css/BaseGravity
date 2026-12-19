#pragma once
#include "articulated.h"

namespace active {
// The target advances on the physics clock. Only the grip owns this state.
// No gait, lean angle or support information enters the force calculation.
struct Traction {
    int held=-1,limits=0;
    V cursor{},speed{},force{},request{};
    void begin(int point,V position){
        if(point<0||held!=point){
            *this={};
            held=point;
            cursor=position;
        }
    }
    V sample(V destination,int remaining,V p,V v,bool trunk,double gain,double travel=0,double payload=0){
        const V delta=(destination-cursor)*(1./remaining);
        cursor=cursor+delta;
        auto bound=[](V x,double cap){return x*std::min(1.,cap/std::max(1e-10,x.length()));};
        speed=speed+(bound(delta*(1/h),2.5)-speed)*(-std::expm1(-h/.032));
        const double strength=std::sqrt(gain);
        request=(cursor-p)*((trunk?1250:820)*gain)+(speed-v)*((trunk?122:35)*strength);
        if(travel>0){
            // The resistance rises with remaining extension. Scale the
            // damper too so a short expression stroke cannot jerk the head.
            V gap=cursor-p;
            double t=gap.dot(gap)/(gap.dot(gap)+travel*travel);
            request=request*(.012+.988*t*t);
        }
        double cap=(trunk?70:62)*strength;
        if(payload>0){
            // A free body has no supporting motors. Scale stiffness and
            // damping with carried mass, including when lifting off the floor.
            const double omega=17*strength;
            request=((cursor-p)*(omega*omega)+(speed-v)*(1.6*omega))*payload;
            cap=payload*26*strength;
        }
        const V change=bound(request,cap)-force;
        const double slew=cap*h/.035;
        limits=(request.length()>cap?1:0)|(change.length()>slew?2:0);
        force=bound(force+bound(change,slew),cap);
        return force;
    }
};
}
