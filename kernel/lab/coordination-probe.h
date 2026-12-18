#pragma once
#include "coordination.h"

struct WholeTrial {
    Actor a;
    double maxTilt=0,peak=0,power=0,peakX=0,armMoment=0,legMoment=0;
    explicit WholeTrial(Rest r=Rest::stand):a(r){}
    void tick(int i,Input u){
        const auto old=a;
        const double dt=1./rate;
        a.step(dt,u);
        const auto& b=a.trunk;
        const auto& p=a.plan;
        maxTilt=std::max(maxTilt,std::abs(b.angle));
        peak=std::max(peak,b.v.y);
        peakX=std::max(peakX,std::abs(b.p.x));
        power=std::max(power,a.power);
        check(norm(b.p)<4&&maxTilt<.35&&a.power<=350&&b.p.y<.94,"K4 trunk",i);
        check(a.footLoad()>1,"K4 unplanned flight",i);
        Vec dp=(b.v+old.trunk.v*(-1))*b.mass;
        Vec impulse=(u.pull+Vec{0,a.baseLoad-50*gravity})*dt;
        double moment=dt*(a.ankle+old.trunk.p.x*(a.baseLoad-b.mass*gravity)+
                         cross(old.limb[u.hand+2].p,u.pull));
        double dl=(b.omega-old.trunk.omega)*b.inertia+
            b.mass*(cross(b.p,b.v)-cross(old.trunk.p,old.trunk.v));
        for(int j=0;j<4;j++){
            const auto& q=a.limb[j];
            const auto& prev=old.limb[j];
            const Vec tau=old.moments(j,a.force[j]);
            auto& maximum=j<2?legMoment:armMoment;
            maximum=std::max({maximum,std::abs(tau.x),std::abs(tau.y)});
            check(maximum<=(j<2?220:55)+1e-7,"K4 torque",i);
            check(norm(q.p+a.root(j)*(-1))<=(j<2?1.:.82),"K4 unreachable",i);
            check(q.p.y>=-1e-8&&(q.p.y<1e-7||a.ground[j].y==0),"K4 ghost reaction",i);
            check(std::abs(a.ground[j].x)<=.7*a.ground[j].y+1e-7,"K4 friction",i);
            dp=dp+(q.v+prev.v*(-1))*q.mass;
            impulse=impulse+a.ground[j]*dt;
            dl+=q.mass*(cross(q.p,q.v)-cross(prev.p,prev.v));
            moment+=dt*cross(prev.p,a.ground[j]+Vec{0,-gravity*q.mass});
        }
        check(norm(dp+impulse*(-1))<1e-7&&std::abs(dl-moment)<1e-7,"K4 momentum",i);
        if(p.task==Task::stride&&old.plan.task==Task::transfer)
            check(old.ground[1-p.swing].y>440&&old.ground[p.swing].y<5,"K4 early step",i);
        if(p.task==Task::idle&&old.plan.task==Task::plant)
            check(old.ground[old.plan.swing].y>20,"K4 touchdown timeout",i);
        if(p.task==Task::rise&&old.plan.task==Task::load)
            check(old.footLoad()>340&&old.ground[p.helper].y>20&&old.baseLoad<50,"K4 early rise",i);
    }
};

enum class Pull { light, full, local, blocked, stop, reverse, alternate, grip };
static WholeTrial tow(int direction,Pull mode){
    WholeTrial w;
    w.a.coordinated=mode!=Pull::local;
    bool mid=false;
    double release=2.1;
    for(int i=0;i<rate*6;i++){
        const double t=double(i)/rate;
        Input u;
        u.hand=direction>0?1:0;
        u.blocked=mode==Pull::blocked;
        if(mode==Pull::alternate)u.obstacle=direction*.25;
        const auto& a=w.a;
        if(!mid&&a.plan.task==Task::stride&&a.limb[a.plan.swing].p.y>.05){
            mid=true;
            if(mode==Pull::stop||mode==Pull::reverse)release=t;
        }
        if(t>=.4&&t<release)u.pull.x=direction*(mode==Pull::light?6:35);
        if(mode==Pull::reverse&&t>=release&&t<release+.08)u.pull.x=-direction*12;
        if(mode==Pull::grip&&t>=.4&&t<release){
            const auto& palm=a.limb[u.hand+2];
            u.pull=limit((Vec{direction*.70,.72}+palm.p*(-1))*160+palm.v*(-9),42);
        }
        w.tick(i,u);
    }
    const auto& a=w.a;
    check(a.plan.task==Task::idle&&a.ground[0].y>0&&a.ground[1].y>0,"K4 did not settle");
    if(mode==Pull::full||mode==Pull::alternate||mode==Pull::grip){
        check(mid&&a.plan.steps>=1&&direction*a.trunk.p.x>.07,"K4 missed lead");
    }else check(a.plan.steps==0,"K4 unwanted step");
    if(mode==Pull::blocked||mode==Pull::stop||mode==Pull::reverse)
        check(a.plan.aborts>0,"K4 no fallback");
    if(mode==Pull::stop||mode==Pull::reverse)check(mid,"K4 never released in swing");
    return w;
}

enum class Rise { normal,interrupted,blocked,occupied,lostHand };
static WholeTrial getUp(Rest rest,Rise mode){
    WholeTrial w(rest);
    bool began=false,stopped=false;
    for(int i=0;i<rate*9;i++){
        Input u;
        u.rise=i>=rate;
        u.occupied=mode==Rise::occupied?3:1;
        u.overhead=mode==Rise::blocked;
        if(mode==Rise::lostHand&&(stopped||w.a.plan.task==Task::load)){
            u.occupied=3;stopped=true;
        }
        if(mode==Rise::interrupted&&!stopped&&w.a.trunk.p.y>w.a.floorHeight+.12){
            u.interrupt=true;stopped=true;
        }
        w.tick(i,u);
        began|=w.a.plan.task==Task::rise;
        check(w.a.plan.helper!=2,"K4 selected busy arm",i);
        check(w.a.trunk.p.y>=w.a.floorHeight-1e-8&&w.peak<.6,"K4 launched",i);
    }
    const auto& a=w.a;
    check(a.plan.task==Task::idle,"K4 recovery timed out");
    if(mode==Rise::normal){
        check(began&&a.baseLoad==0&&a.trunk.p.y>.89&&a.footLoad()>480,"K4 missed stand");
    }else{
        if(mode==Rise::lostHand)check(stopped,"K4 lost hand untested");
        check(a.low()&&a.baseLoad>100&&a.plan.aborts==1,"K4 failed to yield");
        check(mode==Rise::interrupted?began&&stopped:!began,"K4 invalid abort path");
    }
    return w;
}

static void coordination(){
    const auto lead=tow(1,Pull::full),local=tow(1,Pull::local);
    near(lead.a.trunk.p.x,-tow(-1,Pull::full).a.trunk.p.x,1e-6,"K4 mirror");
    for(auto mode:{Pull::light,Pull::stop,Pull::blocked,Pull::reverse})tow(1,mode);
    const auto alternate=tow(1,Pull::alternate),grip=tow(1,Pull::grip);
    check(std::abs(alternate.a.trunk.p.x-lead.a.trunk.p.x)>.015&&
          std::abs(alternate.a.limb[0].p.x-.25)>.025,"K4 did not replan");
    const auto seated=getUp(Rest::sit,Rise::normal),kneeling=getUp(Rest::kneel,Rise::normal);
    for(auto rest:{Rest::sit,Rest::kneel})for(auto mode:{Rise::interrupted,Rise::blocked,Rise::occupied,Rise::lostHand})
        getUp(rest,mode);
    std::cout<<",\"K4\":{\"follow_mm\":"<<lead.a.trunk.p.x*1000
             <<",\"local_mm\":"<<local.a.trunk.p.x*1000<<",\"steps\":"<<lead.a.plan.steps
             <<",\"local_peak_mm\":"<<local.peakX*1000<<",\"grip_mm\":"<<grip.a.trunk.p.x*1000
             <<",\"alternate_mm\":"<<alternate.a.trunk.p.x*1000
             <<",\"arm_Nm\":"<<std::max(seated.armMoment,kneeling.armMoment)
             <<",\"leg_Nm\":"<<std::max(seated.legMoment,kneeling.legMoment)
             <<",\"sit_mps\":"<<seated.peak
             <<",\"kneel_mps\":"<<kneeling.peak<<",\"rise_W\":"<<std::max(seated.power,kneeling.power)<<"}";
}
