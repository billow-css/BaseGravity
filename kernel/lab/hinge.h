#pragma once
#include "contact.h"

namespace lab {
// Two planar rods sharing a world-supported pin. Their angles are
// independent except for the relative limit and equal/opposite motor.
struct Rod {
    double length,mass,angle,omega=0;
    bool fixed=false;
    double inv() const {return fixed?0:3/(mass*length*length);}
    double moment(Vec tipForce,double gravity) const {
        return cross(rotate({length,0},angle),tipForce+Vec{0,-mass*gravity/2});
    }
};

struct Servo {
    double kp=90,kd=3,maxTorque=6,rate=100,power=18;
    double activation=0, torque=0;
    double solve(double dt,double error,double speed,double free,double inv,double command){
        if(command<=0){activation=torque=0;return 0;}
        activation+=(std::min(command,1.)-activation)*(-std::expm1(-dt/.045));
        const double b=kd+dt*kp;
        // Predict net acceleration including the requested torque. A half
        // ramp of lookahead compensates slew lag without biasing static loads.
        const double lead=kd*.5*maxTorque/rate;
        const double accel=(free-speed)/dt;
        double request=activation*(kp*error-b*free-lead*accel)/(1+activation*(dt*b+lead)*inv);
        request=std::clamp(request,torque-rate*dt,torque+rate*dt);
        const double cap=activation*maxTorque;
        // Limit positive work at predicted end speed, including acceleration
        // from rest. Solve tau*(free + dt*inv*tau) <= power.
        const double d=std::hypot(free,2*std::sqrt(power*dt*inv));
        const double upper=free>=0?2*power/(d+free):(d-free)/(2*dt*inv);
        const double lower=free<=0?-2*power/(d-free):(-d-free)/(2*dt*inv);
        torque=std::clamp(request,std::max(-cap,lower),std::min(cap,upper));
        return torque;
    }
};

struct Hinge {
    Rod upper{.32,1.2,0,0,true},lower{.30,1,0};
    Servo motor;
    double minAngle=-1.4,maxAngle=1.4;
    double angle()const{return lower.angle-upper.angle;}
    double speed()const{return lower.omega-upper.omega;}
    void pair(double impulse){
        upper.omega-=upper.inv()*impulse;
        lower.omega+=lower.inv()*impulse;
    }
    void step(double dt,double target,double command,Vec wrist,double gravity=9.8){
        const double initial=speed();
        upper.omega+=dt*upper.inv()*upper.moment({},gravity);
        lower.omega+=dt*lower.inv()*lower.moment(wrist,gravity);
        const double w=upper.inv()+lower.inv();
        const double error=std::clamp(target,minAngle,maxAngle)-angle();
        pair(dt*motor.solve(dt,error,initial,speed(),w,command));
        const double allowed=std::clamp(speed(),(minAngle-angle())/dt,(maxAngle-angle())/dt);
        pair((allowed-speed())/w);
        upper.angle+=dt*upper.omega;
        lower.angle+=dt*lower.omega;
    }

    // One material point near the pin. Its position blends two rotated
    // offsets. The transpose of the same map distributes the impulse.
    struct Patch {Vec position,armA,armB;double weight;};
    Patch patch(double s)const{
        const double u=std::clamp(.5+s/.08,0.,1.);
        const double t=u*u*(3-2*u);
        const Vec a=rotate({s,.035},upper.angle), b=rotate({s,.035},lower.angle);
        return {a*(1-t)+b*t,a,b,t};
    }
    double press(double s,double gap,Body& probe,const Shell& shell,double dt){
        const auto p=patch(s);
        const double ja=p.armA.x*(1-p.weight),jb=p.armB.x*p.weight;
        const double w=1/probe.mass+ja*ja*upper.inv()+jb*jb*lower.inv();
        const double closing=probe.v.y-ja*upper.omega-jb*lower.omega;
        const double j=shell.normal(gap,closing,w,dt);
        probe.impulse({},{0,j});
        upper.omega-=upper.inv()*ja*j;
        lower.omega-=lower.inv()*jb*j;
        return j;
    }
};
} // namespace lab
