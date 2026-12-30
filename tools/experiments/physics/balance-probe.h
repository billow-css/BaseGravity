#pragma once
#include "balance.h"

static double pullTrial(double mu,int side,bool expectSlide){
    const double dt=1./rate;
    Stance s;
    s.mu=mu;
    for(int i=0;i<=800;i++){
        const double load=.1*i;
        s.step(dt,side*load);
        const int rear=side>0?0:1;
        const bool tipped=side*s.body.omega < -1e-8;
        for(auto j:s.reaction){
            check(j.y>=0&&std::abs(j.x)<=mu*j.y+1e-10,"reaction outside friction cone",i);
        }
        if(tipped||s.sliding){
            check(s.sliding==expectSlide&&tipped!=s.sliding,"wrong loss of support",i);
            if(s.sliding){
                check(s.reaction[rear].y>0&&side*s.body.v.x>0,"wrong slip direction",i);
                near(s.body.v.x/dt,side*(load-.8*mu*490)/50,1e-8,"sliding acceleration");
            }else{
                near(s.reaction[rear].y,0,1e-10,"unloaded foot");
                check(side*s.body.omega<0,"tip direction",i);
            }
            const double threshold=std::min(mu*490.,49./.8);
            check(load>threshold-1e-9&&load<=threshold+.100001,"wrong first failure",i);
            return load;
        }
        near(s.reaction[rear].y/dt,245-4*load,1e-7,"rear load");
        near((s.reaction[0].y+s.reaction[1].y)/dt,490,1e-7,"weight balance");
        near(s.body.p.x,0,1e-9,"subcritical slip");
    }
    throw std::logic_error("pull failed to trigger");
}

static Vec momentum(const Biped& b){
    Vec p=b.trunk.v*b.trunk.mass;
    for(const auto& foot:b.feet)p=p+foot.v*foot.mass;
    return p;
}

static double angular(const Biped& b){
    double l=cross(b.trunk.p,b.trunk.v)*b.trunk.mass+b.trunk.inertia*b.trunk.omega;
    for(const auto& foot:b.feet)l+=cross(foot.p,foot.v)*foot.mass;
    return l;
}

struct WalkSample {
    double retained=0,slip=0,power=0,clearance=0,angle=0,airLoad=0,preLift=0;
};
static double ramp(double t){
    t=std::clamp(t,0.,1.);
    return t*t*t*(10+t*(-15+6*t));
}
static double derivative(double t){
    return t>0&&t<1?30*t*t*(1-t)*(1-t):0;
}

static WalkSample transfer(int swing){
    const int stance=1-swing,side=swing==1?1:-1;
    const double dt=1./rate;
    Biped b;
    WalkSample result;
    const double planted=b.feet[stance].p.x,start=b.feet[swing].p.x;
    int airborne=0,landed=0;
    double released=0;
    for(int i=0;i<16*rate;i++){
        const double t=i*dt;
        const bool single=t>=6&&t<10;
        // Place the whole-system COM over the supporting foot, including
        // the mass of the other foot, before switching to one support.
        const double over=planted+(planted-b.feet[swing].p.x)*b.feet[swing].mass/b.trunk.mass;
        const double middle=.5*(b.feet[0].p.x+b.feet[1].p.x);
        const double target=t<6?over*ramp((t-1)/3):over+(middle-over)*ramp((t-10)/2);
        const double lift=.07*ramp(t-6)-.072*ramp(t-9);
        const double speed=.07*derivative(t-6)-.072*derivative(t-9);
        // Equal and opposite 0.5 s force pulses displace the raised 2 kg
        // foot by 90 mm, with no relative or world horizontal target.
        Pair external{};
        external[swing].x=side*.72*(t>=7&&t<7.5?1:t>=7.5&&t<8?-1:0);
        const auto before=b;
        b.step(dt,target,single?swing:-1,lift,speed,external);
        const auto delta=momentum(b)+momentum(before)*(-1);
        Vec net{0,-50*gravity*dt};
        double moment=cross(before.trunk.p,Vec{0,-46*gravity*dt});
        for(int k:{0,1}){
            const auto& foot=b.feet[k];
            const auto j=b.ground[k];
            check(foot.p.y>=-1e-10&&j.y>=0&&std::abs(j.x)<=b.mu*j.y+1e-10,"contact",i);
            if(foot.p.y>1e-8)check(j.y<1e-10&&std::abs(j.x)<1e-10,"ghost support",i);
            if(foot.p.y>1e-4)result.airLoad=std::max(result.airLoad,j.y/dt);
            net=net+j+external[k]*dt;
            moment+=cross(before.feet[k].p,j+(external[k]+Vec{0,-2*gravity})*dt);
        }
        near(delta.x,net.x,1e-8,"horizontal momentum");
        near(delta.y,net.y,1e-8,"vertical momentum");
        near(angular(b)-angular(before),moment,1e-8,"angular momentum");
        result.angle=std::max(result.angle,std::abs(b.trunk.angle));
        result.slip=std::max(result.slip,std::abs(planted-b.feet[stance].p.x));
        result.power=std::max(result.power,b.power);
        result.clearance=std::max(result.clearance,b.feet[swing].p.y);
        check(b.power<=Biped::maxPower&&std::abs(b.trunk.angle)<.15,"lost balance",i);
        if(t<1)near(b.ground[stance].y/dt,245,1e-7,"neutral stance");
        if(i==6*rate-1){
            result.preLift=b.ground[swing].y/dt;
            check(result.preLift<1,"lifting before weight transfer",i);
        }
        if(t>=7&&t<9){
            check(b.feet[swing].p.y>.065&&b.ground[stance].y/dt>480,"single support",i);
            airborne++;
        }
        if(i==8*rate)released=side*(b.feet[swing].p.x-start);
        if(t>=13){
            check(b.ground[0].y>0&&b.ground[1].y>0,"reloading",i);
            check(side*(b.feet[swing].p.x-start)>.8*released,"foot sprang home",i);
            landed++;
        }
    }
    result.retained=side*(b.feet[swing].p.x-start);
    near(released,.09,1e-6,"free swing displacement");
    check(airborne==2*rate&&landed==3*rate&&result.slip<.001,"support history");
    near(b.trunk.p.x,.5*(b.feet[0].p.x+b.feet[1].p.x),.001,"final balance");
    near(b.trunk.omega,0,.001,"final pitch rate");
    return result;
}

// Check constrained power under a vertical velocity disturbance. Compare
// with the same request before limiting, then check the accepted impulse.
static void powerLimit(){
    Biped b;
    b.trunk.p.y=.75;
    b.trunk.v.y=.35;
    const double dt=1./rate;
    Biped unlimited=b;
    unlimited.advance(dt,b.plan(0,-1,0,0),{});
    check(unlimited.power>Biped::maxPower,"power stress inactive");
    b.step(dt,0);
    check(b.power<=Biped::maxPower&&b.power>0,"power limit");
    near(momentum(b).y,46*.35-490*dt+b.ground[0].y+b.ground[1].y,1e-8,"duplicate retry impulse");
}

// A subcritical pull on the active trunk must shift weight and then recover.
static double perturb(int side){
    Biped b;
    double peak=0;
    const double dt=1./rate;
    for(int i=0;i<5*rate;i++){
        const double push=i<rate/2?side*12.:0.;
        b.trunk.impulse({0,-.1},{dt*push,0});
        b.step(dt,0);
        peak=std::max(peak,side*b.trunk.p.x);
        check(b.ground[0].y>0&&b.ground[1].y>0,"unexpected liftoff",i);
        if(i==rate/2-1)check(side*(b.ground[1].y-b.ground[0].y)>0,"wrong weight transfer",i);
    }
    check(peak>.003,"no displacement");
    near(b.trunk.p.x,0,1e-5,"no recovery");
    near(b.trunk.angle,0,1e-5,"pitch recovery");
    return peak;
}

static void balance(){
    powerLimit();
    const double response=perturb(1);
    near(perturb(-1),response,1e-7,"mirrored perturbation");
    const double tip=pullTrial(.5,1,false),slideN=pullTrial(.08,1,true);
    near(pullTrial(.5,-1,false),tip,1e-8,"mirrored tip");
    near(pullTrial(.08,-1,true),slideN,1e-8,"mirrored slip");
    Biped flight;
    flight.trunk.p.y+=.3;
    for(auto& f:flight.feet)f.p.y+=.3;
    for(int i=0;i<rate/10;i++){
        flight.step(1./rate,0);
        for(const auto& j:flight.ground)check(j.y==0&&j.x==0,"air impulse",i);
        near(momentum(flight).y,-490.*(i+1)/rate,1e-8,"air momentum");
    }
    const auto a=transfer(0),b=transfer(1);
    near(a.retained,b.retained,1e-7,"mirrored foot");
    std::cout<<",\"first_tip_N\":"<<tip<<",\"first_slide_N\":"<<slideN
             <<",\"pull_mm\":"<<response*1000<<",\"prelift_N\":"<<std::max(a.preLift,b.preLift)
             <<",\"held_mm\":"<<a.retained*1000<<",\"clearance_mm\":"<<a.clearance*1000
             <<",\"stance_slip_mm\":"<<1000*std::max(a.slip,b.slip)
             <<",\"air_load_N\":"<<std::max(a.airLoad,b.airLoad)
             <<",\"pitch_rad\":"<<std::max(a.angle,b.angle)
             <<",\"leg_W\":"<<std::max(a.power,b.power);
}
