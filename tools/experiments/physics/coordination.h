#pragma once
#include "balance.h"

namespace lab {
enum class Rest { stand, sit, kneel };
enum class Task { idle, transfer, stride, plant, brace, load, rise, lower, release };
struct Input {
    Vec pull{};
    int hand=0;
    bool rise=false, interrupt=false, blocked=false, overhead=false;
    double obstacle=1e6; // centre of an optional unavailable landing interval
    int occupied=0;
};

inline double norm(Vec a){return std::hypot(a.x,a.y);}
inline Vec limit(Vec f,double cap){return f*(cap/std::max(cap,norm(f)));}

struct Planner {
    Task task=Task::idle;
    int swing=-1,helper=-1,steps=0,aborts=0;
    double elapsed=0,stable=0,landing=0,dir=0,guide=0,held=0,cool=0,loaded=0;
    double braceWeight=0;
    bool inhibited=false;
    void enter(Task next){task=next;elapsed=stable=0;}
    bool confirmed(bool ok,double dt){
        stable=ok?stable+dt:0;
        return stable>=.05;
    }
    void stop(){
        aborts++;cool=.6;held=0;
        swing=-1;
        enter(Task::idle);
    }
};

// World-space dynamics: a floating trunk, two foot pads, and two hand
// masses. The massless link approximation transfers force and moment to
// the trunk at the endpoint. No point is moved by the planner.
struct Actor {
    Body trunk{42,9,{0,.9}};
    std::array<Body,4> limb{{{2,1,{-.07,0}},{2,1,{.07,0}},
                             {2,1,{-.28,.72}},{2,1,{.28,.72}}}};
    std::array<Vec,4> ground{},force{};
    Planner plan;
    double floorHeight=0,baseLoad=0,power=0,ankle=0;
    bool coordinated=true;
    static constexpr double sole=.125;
    // Equal-length two-link inverse geometry. The Jacobian transpose gives
    // the two moments required by an endpoint force. No extra impulses.
    Vec root(int i)const{
        return trunk.p+rotate({0,i<2?0.:.12},trunk.angle);
    }
    Vec moments(int i,Vec f)const{
        const Vec d=limb[i].p+root(i)*(-1);
        const double l=i<2?.50:.41;
        const double h=std::sqrt(std::max(0.,l*l-.25*norm(d)*norm(d)));
        const double sign=i<2?1:-1;
        const Vec distal=d*.5+Vec{-d.y,d.x}*(sign*h/std::max(1e-8,norm(d)));
        return {cross(d,f),cross(distal,f)};
    }
    static bool excluded(double x,const Input& u){
        return u.blocked||std::abs(x-u.obstacle)<.025;
    }
    explicit Actor(Rest rest=Rest::stand){
        if(rest!=Rest::stand){
            floorHeight=rest==Rest::sit?.36:.55;
            trunk.p.y=floorHeight;
            for(int i:{2,3})limb[i].p.y=floorHeight-.18;
        }
        plan.guide=trunk.p.y;
    }
    Vec arm(int i)const{return limb[i].p+trunk.p*(-1);}
    double midFeet()const{return .5*(limb[0].p.x+limb[1].p.x);}
    double footLoad()const{return ground[0].y+ground[1].y;}
    bool low()const{return floorHeight>0&&trunk.p.y<floorHeight+.01;}
    bool available(int i,const Input& u)const{
        return !(u.occupied&(1<<i))&&(u.hand!=i||norm(u.pull)<.001);
    }

    // Score a small set of future contacts, including holding the stance.
    // The capture estimate is only for approximately level standing.
    void choose(const Input& u,double dt){
        auto& p=plan;
        p.cool=std::max(0.,p.cool-dt);
        if(!u.rise)p.inhibited=false;
        if(low()){
            if(!u.rise||p.inhibited||p.cool>0)return;
            for(int i:{0,1})if(available(i,u)){
                p.helper=i+2;p.enter(Task::brace);return;
            }
            p.inhibited=true;p.stop();return;
        }
        const double forecast=trunk.p.x+trunk.v.x*std::sqrt(trunk.p.y/gravity)
            +limb[2+u.hand].p.y*u.pull.x/(50*gravity);
        const double error=forecast-midFeet();
        const double side=std::copysign(1.,error);
        const int moving=(limb[0].p.x-limb[1].p.x)*side<0?0:1;
        const double support=limb[1-moving].p.x;
        const bool lead=std::abs(error)>.045&&side*u.pull.x>16&&p.cool==0;
        p.held=lead?p.held+dt:0;
        if(p.held<.10)return;
        p.held=0;
        const double desired=forecast+side*.10;
        double best=std::abs(desired-midFeet());
        for(double span:{.12,.18,.24}){
            const double x=support+side*span;
            const double cost=std::abs(desired-(support+x)*.5)+.012;
            if(excluded(x,u)||std::hypot(x-trunk.p.x,trunk.p.y)>.99||
               std::abs(x-limb[moving].p.x)>.41||cost>=best)continue;
            best=cost;p.swing=moving;p.dir=side;p.landing=x;
        }
        if(p.swing<0){p.stop();return;}
        p.enter(Task::transfer);
    }

    void update(double dt,const Input& u){
        auto& p=plan;
        p.elapsed+=dt;
        if(!coordinated)return;
        if(p.task==Task::idle){choose(u,dt);return;}
        if(p.swing>=0){
            const int other=1-p.swing;
            const bool cancel=u.interrupt||excluded(p.landing,u)||p.dir*u.pull.x<6;
            if(p.task==Task::transfer){
                if(cancel||p.elapsed>1.2){p.stop();return;}
                if(p.confirmed(ground[other].y>440&&ground[p.swing].y<5,dt))p.enter(Task::stride);
            }else if(p.task==Task::stride){
                if(cancel||p.elapsed>1.1){
                    p.aborts++;p.landing=limb[p.swing].p.x;
                    p.enter(Task::plant);
                }else if(std::abs(limb[p.swing].p.x-p.landing)<.008&&
                         std::abs(limb[p.swing].v.x)<.07)p.enter(Task::plant);
            }else if(p.confirmed(ground[p.swing].y>20,dt)){
                if(p.dir*(limb[p.swing].p.x-limb[other].p.x)>.08)p.steps++;
                p.swing=-1;p.cool=.45;p.enter(Task::idle);
            }else if(p.elapsed>.8)p.stop();
            return;
        }
        const bool cancel=u.interrupt||u.overhead||!available(p.helper-2,u);
        if((cancel||p.elapsed>3)&&p.task!=Task::lower&&p.task!=Task::release){
            p.inhibited=true;p.aborts++;p.enter(Task::lower);
        }
        if(p.task==Task::brace){
            if(p.confirmed(p.braceWeight>=.99&&ground[p.helper].y>25&&footLoad()>80,dt))p.enter(Task::load);
        }else if(p.task==Task::load){
            if(p.confirmed(footLoad()>340&&ground[p.helper].y>20&&baseLoad<50,dt))p.enter(Task::rise);
        }else if(p.task==Task::rise){
            p.guide=std::min(.9,p.guide+.32*dt);
            if(p.guide>=.9&&std::abs(trunk.v.y)<.03)p.enter(Task::release);
        }else if(p.task==Task::lower){
            p.guide=std::max(floorHeight,p.guide-.27*dt);
            if(low()&&baseLoad>100)p.enter(Task::release);
        }else if(p.task==Task::release){
            if(p.elapsed>.4){p.helper=-1;p.enter(Task::idle);}
        }
    }

    // Estimate arm effort from endpoint error. Occupied hands cannot brace.
    // Only the wrist receives the external force; its reaction comes through
    // the arm, including after the player lets go.
    void arms(double dt,const Input& u){
        const bool supporting=plan.helper>=2&&available(plan.helper-2,u)&&
            plan.task!=Task::release&&trunk.p.y<.59;
        plan.braceWeight=std::clamp(plan.braceWeight+(supporting?dt:-dt)/.32,0.,1.);
        for(int i:{2,3}){
            const auto& hand=limb[i];
            const double w=plan.helper==i&&available(i-2,u)?plan.braceWeight:0;
            const double blend=w*w*(3-2*w);
            const double x=(i==2?-1:1)*.28;
            const Vec ref{trunk.p.x+x,(trunk.p.y-.18)*(1-blend)-.045*blend};
            const Vec vel{trunk.v.x,trunk.v.y*(1-blend)};
            const Vec accel=(ref+hand.p*(-1))*(145+375*blend)+(vel+hand.v*(-1))*(21+21*blend);
            force[i]=limit((accel+Vec{0,gravity})*(-hand.mass),115);
        }
    }

    Vec swingForce(int i)const{
        const auto& foot=limb[i];
        const bool flying=plan.task==Task::stride;
        // Preload only after touchdown, leaving enough reaction to verify
        // that the leg has accepted weight before releasing the old stance.
        if(!flying&&foot.p.y<=1e-8)return {0,-foot.mass*gravity+32*std::min(1.,plan.loaded/.08)};
        const double ay=400*((flying?.075:-.006)-foot.p.y)-40*foot.v.y;
        const double ax=flying&&foot.p.y>.03?
            100*(plan.landing-foot.p.x)-20*foot.v.x:-20*foot.v.x;
        return limit(Vec{-ax,-gravity-ay}*foot.mass,105);
    }

    void legs(){
        const auto& b=trunk;
        const auto& p=plan;
        const bool moving=p.task==Task::stride||p.task==Task::plant;
        const bool unloading=moving||p.task==Task::transfer;
        const bool resting=low()&&(p.task==Task::idle||p.task==Task::brace||
            p.task==Task::release||(p.task==Task::lower&&p.guide<=floorHeight));
        const double target=unloading?limb[1-p.swing].p.x:midFeet();
        const double ax=std::clamp(15*(target-b.p.x)-8*b.v.x,-2.,2.);
        const double ay=std::clamp(90*(p.guide-b.p.y)-19*b.v.y,-3.,2.);
        Vec needed{b.mass*ax,b.mass*(gravity+ay)};
        double moment=-b.inertia*(70*b.angle+17*b.omega);
        for(int i:{2,3}){
            if(coordinated){
                needed=needed+force[i]*(-1);
                moment-=cross(arm(i),force[i]);
            }
        }
        if(resting)needed.y*=.35;
        if(p.task==Task::load)needed.y*=.35+.65*std::min(1.,p.elapsed/.45);
        if(moving){
            force[p.swing]=swingForce(p.swing);
            needed=needed+force[p.swing]*(-1);
            moment-=cross(arm(p.swing),force[p.swing]);
        }
        const double h=b.p.y;
        const double width=limb[1].p.x-limb[0].p.x;
        const double weight=2*gravity;
        const double total=std::max(0.,needed.y+2*weight);
        // Scalar bounded least squares: allocate the vertical forces for
        // the pitch moment. The ankle supplies only the residual.
        double share=std::abs(width)<.01||total<1?.5:
            std::clamp(((moment-h*needed.x-arm(0).x*needed.y)/width+weight)/total,0.,1.);
        if(unloading){
            const double f=moving?1:std::min(1.,p.elapsed/.12);
            share+=((p.swing==0?1.:0.)-share)*f;
        }
        for(int i:{0,1}){
            if(moving&&i==p.swing)continue;
            const double fraction=i?share:1-share;
            force[i]=moving?needed:Vec{fraction*needed.x,fraction*total-weight};
            if(limb[i].p.y>1e-7)force[i]={0,-weight+15};
            force[i]=limit(force[i],620);
        }
    }

    void integrate(double dt,const Input& u,double scale){
        power=0;
        const Body before=trunk;
        double footImpulse=0;
        for(int i=0;i<4;i++){
            auto& point=limb[i];
            const Vec input=i==2+u.hand?u.pull:Vec{};
            force[i]=force[i]*scale;
            trunk.impulse(arm(i),force[i]*dt);
            point.impulse({},(input+force[i]*(-1))*dt);
            point.v.y-=gravity*dt;
            const double n=std::max(0.,-point.mass*(point.v.y+point.p.y/dt));
            const double t=-point.mass*point.v.x;
            const double friction=i<2?.7:.45;
            const double applied=std::abs(t)<=friction*n?t:std::copysign(.8*friction*n,t);
            ground[i]={applied/dt,n/dt};
            point.impulse({},{applied,n});
            if(i<2)footImpulse+=n;
        }
        // A finite sole can move its centre of pressure, never beyond the
        // edge. A point in flight has no ankle authority.
        const double torque=trunk.inertia*(-70*before.angle-17*before.omega-
            (trunk.omega-before.omega)/dt);
        const double bound=std::min(75.*scale,sole*footImpulse/dt);
        ankle=std::clamp(torque,-bound,bound);
        trunk.omega+=dt*ankle/trunk.inertia;
        trunk.v.y-=gravity*dt;
        const double n=floorHeight>0?std::max(0.,-trunk.mass*(trunk.v.y+(trunk.p.y-floorHeight)/dt)):0;
        baseLoad=n/dt;
        trunk.impulse({},{0,n});
        power=std::max(0.,ankle*trunk.omega);
        for(int i=0;i<4;i++){
            const auto r=arm(i);
            const Vec v=trunk.v+Vec{-r.y,r.x}*trunk.omega+limb[i].v*(-1);
            power+=std::max(0.,force[i].x*v.x+force[i].y*v.y);
            limb[i].integrate(dt);
        }
        trunk.integrate(dt);
    }

    void step(double dt,const Input& u){
        update(dt,u);
        plan.loaded=plan.task==Task::plant&&limb[plan.swing].p.y<=1e-8?plan.loaded+dt:0;
        arms(dt,u);
        legs();
        for(int i=0;i<4;i++){
            const auto tau=moments(i,force[i]);
            const double cap=i<2?220:55;
            force[i]=force[i]*(cap/std::max({cap,std::abs(tau.x),std::abs(tau.y)}));
        }
        const auto start=*this;
        double scale=1;
        for(int pass=0;pass<18;pass++){
            auto trial=start;
            trial.integrate(dt,u,scale);
            if(trial.power<=350){*this=trial;return;}
            scale*=.85;
        }
        throw std::logic_error("K4 power budget");
    }
};
} // namespace lab
