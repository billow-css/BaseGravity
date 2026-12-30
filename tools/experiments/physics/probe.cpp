#include "hinge.h"
#include <iostream>
#include <iomanip>
#include <stdexcept>
#include <string>

using namespace lab;
static int rate;
static void check(bool ok,const char* name,int step=-1){
    if(!ok)throw std::runtime_error(std::to_string(rate)+"Hz "+name+" step "+std::to_string(step));
}
static void near(double actual,double expected,double eps,const char* name){
    if(!(std::abs(actual-expected)<=eps)){
        std::cerr<<name<<" expected "<<expected<<" got "<<actual<<"\n";
        check(false,name);
    }
}

static double slide(double slope,double friction){
    Box b;
    b.skin={0,0,0};
    b.muS=friction;
    b.muD=.8*friction;
    for(int i=0;i<rate;i++){
        b.step(1./rate,Vec{slope,-1}*(9.8/std::hypot(1.,slope)));
        check(std::abs(b.body.angle)<1e-6,"box tipped",i);
    }
    return b.body.v.x;
}

static void contact(){
    const double dt=1./rate;
    double peak=0;
    for(double load:{5.,12.,20.}){
        Box b;
        double reaction=0;
        for(int i=0;i<rate*3;i++){
            reaction=b.step(dt,{0,-load})/dt;
            const double x=b.halfHeight-b.body.p.y;
            check(x<=.012000001,"core penetration",i);
        }
        near(b.halfHeight-b.body.p.y,std::min(load/1000,.012),1e-8,"compression");
        near(reaction,load,1e-6,"support");
        if(load==20)peak=reaction;
        // Release into zero gravity. No external work.
        const auto energy=[&](){
            const double x=std::max(0.,b.halfHeight-b.body.p.y);
            return 500*x*x+.5*(b.body.v.y*b.body.v.y+b.body.v.x*b.body.v.x+
                b.body.inertia*b.body.omega*b.body.omega);
        };
        double previous=energy();
        for(int i=0;i<rate;i++){
            b.step(dt,{});
            check(energy()<=previous+1e-10,"release added energy",i);
            previous=energy();
        }
        check(b.body.p.y>b.halfHeight,"no release");
    }
    Box damped;
    damped.skin={0,0,.012};
    damped.step(dt,{0,-.1});
    near(damped.body.v.y,-.1*dt,1e-10,"elasticity off");
    near(slide(.3,0),9.8*.3/std::hypot(1.,.3),1e-7,"frictionless");
    near(slide(.55,.5),9.8*.15/std::hypot(1.,.55),1e-6,"sliding");
    double lo=0,hi=.75;
    for(int i=0;i<17;i++){
        const double trial=(lo+hi)/2;
        if(slide(trial,.5)>1e-5)hi=trial;else lo=trial;
    }
    near(lo,.5,.0001,"static threshold");
    Box hit;
    Body probe{.4,.01,{},{0,-1}};
    const double x=.07;
    const double j=Shell{}.normal(0,probe.v.y,1/probe.mass+1/hit.body.mass+
        x*x/hit.body.inertia,dt);
    check(j>0,"probe missed");
    hit.body.impulse({x,.08},{0,-j});
    probe.impulse({},{0,j});
    near(hit.body.mass*hit.body.v.y+probe.mass*probe.v.y,-.4,1e-12,"linear momentum");
    near(hit.body.inertia*hit.body.omega+x*probe.mass*probe.v.y,-.4*x,1e-12,"angular momentum");
    std::cout<<",\"support_N\":"<<peak<<",\"critical_tan\":"<<lo;
}

static void bridge(){
    double largest=0;
    for(double bend:{-.9,0.,.9}){
        double last=0;
        for(int i=-100;i<=100;i++){
            Hinge h;
            h.upper.fixed=false;
            h.lower.angle=bend;
            const double s=i*.0006;
            const auto patch=h.patch(s);
            Body probe{.5,.01,{},{0,-.2}};
            // Same compressed shell depth on both sides. Compare the net
            // angular impulse with one force applied at the blended point.
            const double j=h.press(s,-.004,probe,Shell{},1./rate);
            check(j>0,"gap in joint support",i);
            const double change=h.upper.omega/h.upper.inv()+h.lower.omega/h.lower.inv();
            near(change,-patch.position.x*j,1e-11,"joint load duplicated");
            near(probe.mass*(probe.v.y+.2),j,1e-11,"probe reaction");
            if(i>-100)largest=std::max(largest,std::abs(j-last)/last);
            last=j;
        }
    }
    check(largest<.01,"joint discontinuity");
    std::cout<<",\"patch_change_pct\":"<<100*largest;
}

static void joint(){
    const double dt=1./rate;
    Hinge h;
    const double predicted=(6/std::cos(6./90)-1.47)/.30;
    double yielded=-1,peakPower=0,peakAngle=0;
    int safetyOverrides=0;
    const auto advance=[&](int i,double load){
        const double before=h.motor.torque;
        h.step(dt,0,1,{0,-load});
        const double power=h.speed()*h.motor.torque;
        peakPower=std::max(peakPower,power);
        peakAngle=std::max(peakAngle,std::abs(h.angle()));
        check(std::abs(h.motor.torque)<=6+1e-9&&power<=18+1e-8,"drive budget",i);
        if(std::abs(h.motor.torque-before)>h.motor.rate*dt+1e-7){
            // At the closest in-rate torque, would the hard power limit
            // still be exceeded? Only then is an immediate cut admissible.
            const double edge=before+std::copysign(h.motor.rate*dt,h.motor.torque-before);
            const double speed=h.speed()+dt*h.lower.inv()*(edge-h.motor.torque);
            check(edge*speed>h.motor.power&&std::abs(power-h.motor.power)<1e-7&&
                  std::abs(h.motor.torque)<std::abs(before),"unjustified torque slew",i);
            safetyOverrides++;
        }
        check(std::abs(h.angle())<=1.40000001,"joint limit",i);
    };
    for(int i=0;i<2*rate;i++)advance(i,0);
    const double rest=h.angle();
    near(-90*rest,1.47*std::cos(rest),1e-6,"gravity balance");
    for(int i=0;i<20*rate;i++){
        const double load=i*dt;
        advance(i,load);
        if(h.motor.torque>=5.999999&&yielded<0)yielded=load;
    }
    near(yielded,predicted,.05,"yield load");
    check(peakAngle>.35,"overload did not yield");
    for(int i=0;i<3*rate;i++)advance(i,0);
    near(h.angle(),rest,1e-6,"return after overload");
    near(h.speed(),0,1e-6,"residual motion");
    const double recovered=h.angle();
    const double expected=h.speed()-dt*h.lower.inv()*1.47*std::cos(h.angle());
    h.step(dt,0,0,{});
    near(h.speed(),expected,1e-9,"disable kick");
    for(int i=0;i<rate;i++)h.step(dt,0,0,{});
    near(h.angle(),h.minAngle,1e-8,"passive stop");
    Hinge sustained;
    for(int i=0;i<5*rate;i++){
        sustained.step(dt,0,1,{0,-10});
        if(i>=4*rate)check(std::abs(sustained.speed())<1e-6,"steady-load chatter",i);
    }
    near(-90*sustained.angle(),4.47*std::cos(sustained.angle()),1e-6,"steady load");
    for(int i=0;i<2*rate;i++){
        sustained.step(dt,3,1,{},0);
        check(sustained.angle()<=sustained.maxAngle+1e-10,"active stop",i);
    }
    near(sustained.angle(),sustained.maxAngle,1e-6,"unreachable target");
    Hinge pair;
    pair.upper.fixed=false;
    for(int i=0;i<rate;i++){
        pair.step(dt,.6,1,{},0);
        near(pair.upper.omega/pair.upper.inv()+pair.lower.omega/pair.lower.inv(),0,1e-9,"motor reaction");
    }
    near(pair.angle(),.6,1e-5,"free pair drive");
    std::cout<<",\"yield_N\":"<<yielded<<",\"peak_W\":"<<peakPower
             <<",\"power_cuts\":"<<safetyOverrides<<",\"recovered_rad\":"<<recovered;
}

#include "balance-probe.h"
#include "coordination-probe.h"
#include "flexible-probe.h"

int main(){
    try{
        std::cout<<std::setprecision(9)<<"[";
        for(int hz:{60,120,240}){
            rate=hz;
            if(hz!=60)std::cout<<",";
            std::cout<<"{\"Hz\":"<<hz;
            contact();
            bridge();
            joint();
            balance();
            coordination();
            flexible();
            std::cout<<"}";
        }
        std::cout<<"]\n";
    }catch(const std::exception& e){
        std::cerr<<e.what()<<'\n';
        return 1;
    }
}
