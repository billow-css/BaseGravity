#pragma once
#include "contact.h"
#include <array>
#include <stdexcept>

namespace lab {
constexpr double gravity=9.8;
using Pair=std::array<Vec,2>;

// Fixed posture reference: solve a level, two-point patch as one block.
// At lift-off solve the remaining pivot instead. Stop at first loss of
// equilibrium; this experiment does not integrate a subsequent fall.
struct Stance {
    Body body{50,9,{0,.9}};
    double halfSpan=.10, height=.8, mu=.5;
    Pair reaction{};
    bool sliding=false;
    void step(double dt,double pull){
        const double m=body.mass,I=body.inertia,h=body.p.y;
        const double x[2]={-halfSpan,halfSpan};
        body.impulse({0,height-h},{dt*pull,0});
        body.v.y-=gravity*dt;
        const auto free=body;
        reaction={};
        sliding=false;
        if(std::abs(body.angle)>1e-10||std::abs(h-.9)>1e-10)
            throw std::logic_error("fixed posture reference requires level support");
        const double normal=-m*free.v.y;
        const double sign=std::copysign(1.,free.v.x+h*free.omega);
        // First try sticking. Then try kinetic friction opposing contact motion.
        for(bool slip:{false,true}){
            const double ratio=-sign*.8*mu;
            const double tangent=slip?ratio*normal:-m*free.v.x;
            const double moment=-I*free.omega-h*tangent;
            const double right=(normal+moment/halfSpan)*.5;
            const double left=normal-right;
            if(normal>0&&left>=-1e-12&&right>=-1e-12&&
               (slip?sign*(free.v.x+tangent/m)>=0:std::abs(tangent)<=mu*normal+1e-12)){
                reaction={Vec{tangent,normal}*(std::max(0.,left)/normal),
                          Vec{tangent,normal}*(std::max(0.,right)/normal)};
                sliding=slip;
                for(int i:{0,1})body.impulse({x[i],-h},reaction[i]);
                body.integrate(dt);
                return;
            }
            for(int i:{0,1}){
                const double a=1/m+h*h/I,b=h*x[i]/I,c=1/m+x[i]*x[i]/I;
                const double u=free.v.x+h*free.omega,v=free.v.y+x[i]*free.omega;
                const double n=slip?-v/(c+b*ratio):(b*u-a*v)/(a*c-b*b);
                const double t=slip?ratio*n:-(u+b*n)/a;
                if(!(n>=0)||(!slip&&std::abs(t)>mu*n+1e-12))continue;
                Body trial=free;
                trial.impulse({x[i],-h},{t,n});
                if(trial.v.y+x[1-i]*trial.omega < -1e-12)continue;
                if(slip&&sign*(trial.v.x+h*trial.omega)<0)continue;
                reaction[i]={t,n};
                body=trial;
                sliding=slip;
                body.integrate(dt);
                return;
            }
        }
        throw std::logic_error("no admissible stance mode");
    }
};

// A floating trunk and pelvis lumped into one rigid body, two massive feet
// linked by massless telescopic legs. Hip actuators apply force pairs at the
// feet, including their moment on the trunk. No world-space foot springs.
struct Biped {
    Body trunk{46,9,{0,.90}};
    std::array<Body,2> feet{{{2,1,{-.1,0}},{2,1,{.1,0}}}};
    Pair force{},ground{};
    double mu=.65;
    double power=0;
    static constexpr double maxPower=75;
    Vec arm(int i)const{return feet[i].p+trunk.p*(-1);}

    // Vertical force holds the pelvis. In double support distribute it
    // to meet the requested pitch acceleration with nonnegative floor loads.
    Pair plan(double target,int swing,double lift,double liftSpeed)const{
        const auto& b=trunk;
        const double m=b.mass,I=b.inertia,h=b.p.y;
        const double total=m*(gravity+100*(.9-h)-20*b.v.y);
        Pair f{};
        const bool left=feet[0].p.y<=1e-8,right=feet[1].p.y<=1e-8;
        if(!left&&!right)return f;
        if(!left||!right)swing=left?1:0;
        if(swing<0){
            const double horizontal=m*(16*(target-b.p.x)-8*b.v.x);
            const double torque=-I*(64*b.angle+16*b.omega);
            const double width=feet[1].p.x-feet[0].p.x;
            if(width<.04||total<=0)return f;
            // The supported foot carries its own mass as well. Bound
            // ground loads, not hip forces: an unloading leg can pull up.
            const double wl=feet[0].mass*gravity,wr=feet[1].mass*gravity;
            const double rightLoad=std::clamp((torque-h*horizontal-arm(0).x*total)/width+wr,
                                              0.,total+wl+wr);
            const double mix=rightLoad/(total+wl+wr);
            f[0]={horizontal*(1-mix),total+wr-rightLoad};
            f[1]={horizontal*mix,rightLoad-wr};
        }else{
            const int stance=1-swing;
            const auto& foot=feet[swing];
            const double ay=400*(lift-foot.p.y)+40*(liftSpeed-foot.v.y);
            f[swing].y=-foot.mass*(gravity+ay);
            f[stance].y=total-f[swing].y;
            // Linearized point support: x''=u, pitch''=(m h u - m g x)/I.
            // Place all four closed-loop poles at -p. Compensate the moment
            // of the raised foot without giving it a horizontal setpoint.
            const double p=4;
            const double kt=p*p*p*p*I/(m*gravity),kw=4*p*p*p*I/(m*gravity);
            const double kx=6*p*p+kt*m*h/I,kv=4*p+kw*m*h/I;
            const double offset=(feet[swing].p.x-feet[stance].p.x)*f[swing].y/(m*gravity);
            const double dx=b.p.x-feet[stance].p.x-offset;
            f[stance].x=m*(-kx*dx-kv*b.v.x+kt*b.angle+kw*b.omega);
        }
        return f;
    }

    // Positive power uses the actual relative velocity at each attachment.
    // Project only closing feet, and never keep an old tangential anchor.
    void advance(double dt,Pair effort,Pair external){
        power=0;
        for(int i:{0,1}){
            auto& foot=feet[i];
            const Vec r=arm(i);
            force[i]=effort[i];
            trunk.impulse(r,force[i]*dt);
            foot.impulse({},(external[i]+force[i]*(-1))*dt);
            foot.v.y-=gravity*dt;
            const double n=std::max(0.,-foot.mass*(foot.v.y+foot.p.y/dt));
            const double t=-foot.mass*foot.v.x;
            ground[i]={std::abs(t)<=mu*n?t:std::copysign(.8*mu*n,t),n};
            foot.impulse({},ground[i]);
        }
        trunk.v.y-=gravity*dt;
        for(int i:{0,1}){
            const auto r=arm(i);
            const auto v=trunk.v+Vec{-r.y,r.x}*trunk.omega+feet[i].v*(-1);
            power+=std::max(0.,force[i].x*v.x+force[i].y*v.y);
        }
        for(auto& foot:feet)foot.integrate(dt);
        trunk.integrate(dt);
    }

    void step(double dt,double target,int swing=-1,double lift=0,double liftSpeed=0,Pair external={}){
        Pair effort=plan(target,swing,lift,liftSpeed);
        for(auto& f:effort)f=f*(600/std::max(600.,std::hypot(f.x,f.y)));
        // Check limited effort against a fresh contact solve, not a velocity
        // predicted before landing. Only one accepted state is committed.
        const Biped start=*this;
        for(int pass=0;pass<20;pass++){
            Biped trial=start;
            trial.advance(dt,effort,external);
            if(trial.power<=maxPower){*this=trial;return;}
            for(auto& f:effort)f=f*.8;
        }
        throw std::logic_error("no admissible power scale");
    }
};
} // namespace lab
