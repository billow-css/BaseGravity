#pragma once
#include "articulated.h"

namespace active {
// Change the motors' reference only. Contact, limits and the six floating
// coordinates remain in the same impulse solve, including on release.
struct Compliance {
    Row memory{};
    double kneeGrip[2]{},give[2]{},weight=0,bend[2]{};
    double demand[2]{},spine=0,head=0,reachArm[2]{},pitch=0;
    V grip{},lean{};
    int held=-1;
    double advance[2]{},age=0,distance=0,cool=0,urge=0;
    int moving=-1;
    V origin{},recent{};
    double spread=0,lateral=0;
    V sideAxis{};
    double extreme=0;
    int sweep=0;
    bool reversed=false;
    bool backing=false;
    bool rapid=false,pursuit=false;
    double motion=0;
    int last=-1;
    bool airborne=false,landed=false;
    double speed=0,pace=1,waiting=0,heading=0,turn=0,twist[2]{};
    bool walking=false,stepped=false,guided=false,aborting=false;
    int loadedTicks=0;
    static void follow(double& x,double target,double tau){
        x+=(target-x)*(-std::expm1(-h/tau));
    }
    void balance(Dynamics& a,Row& goal,int point,V force){
        auto& sk=a.now;
        const double length=a.s.leg();
        bool hand=point==sk.wrists[0]+1||point==sk.wrists[1]+1;
        if(point!=held){held=point;stepped=false;grip=hand?sk.points[point].p:V{};urge=0;}
        V travel=hand?sk.points[point].p-grip:V{};
        auto bound=[](double x){return std::clamp(x,-1.,1.);};
        double dx=travel.dot(sk.body.x),dz=travel.dot(sk.body.z);
        double fz=force.dot(sk.body.z);
        follow(lean.x,.032*bound(dx/.27),hand?.23:.63);
        follow(lean.z,.035*bound(dz/.32),hand?.24:.62);
        const bool upright=a.q[1]>.72*length&&std::abs(a.q[4])<.35&&std::abs(a.q[5])<.42;
        bool reach=hand&&!stepped&&upright&&std::abs(dz)>.28*length&&dz*fz>.35&&std::abs(dx)<std::abs(dz);
        urge=reach?urge+h:0;
        cool=std::max(0.,cool-h);
        if(moving<0&&!cool&&urge>.055&&a.load[0]+a.load[1]>360){
            int side=a.load[0]<a.load[1]?0:1;
            double dir=dz>0?1:-1;
            if(std::abs(advance[0]-advance[1])>.05)
                side=dir*(advance[0]-advance[1])<0?0:1;
            moving=side;age=0;urge=0;waiting=0;stepped=true;
            distance=dir*.175*length;
        }
        if(moving<0)follow(a.stance,0,.45);
        double lift=0,offset=0,shift=0;
        if(moving>=0){
            follow(a.stance,1,.06);
            // Wait for the stance foot before lifting, and for touchdown before recentering.
            bool ready=a.load[1-moving]>300;
            bool planted=a.load[moving]>40;
            if(age>=.82&&age<.82+h&&!ready){
                waiting+=h;
                if(waiting>.22||!upright){
                    distance=turn=0;
                    age=1.19;
                }
            }else if(age>=1.19&&age<1.19+h&&!planted&&waiting<.48)waiting+=h;
            else age+=h;
            auto ease=[](double x){x=std::clamp(x,0.,1.);return x*x*(3-2*x);};
            shift=(moving?-1:1)*(a.s.width-.045)/length*ease(age/.88)*(1-ease((age-1.01)/.93));
            double t=std::clamp((age-.82)/.37,0.,1.);
            if(distance)lift=std::pow(std::sin(t*3.14159265),2);
            offset=distance*t*t*(3-2*t);
            if(age>=2.04){
                advance[moving]+=distance;
                double mid=.5*(advance[0]+advance[1]);
                for(double& x:advance)x-=mid;
                offset=0;moving=-1;cool=.55;urge=0;
            }
        }
        for(int i:{0,1}){
            int j=6+7*i;
            double z=advance[i]+(i==moving?1.:0.)*offset-offset*.5*std::clamp((age-1.08)/.62,0.,1.);
            double angle=std::atan2(z,length);
            double flex=(i==moving?.34:.03)*lift;
            double scale=1-a.stance;
            goal[j]+=shift-lean.x*scale;
            goal[j+1]+=angle+.5*flex-lean.z*scale;
            goal[j+2]+=flex;
            goal[j+3]+=angle-.5*flex-lean.z*scale;
            goal[j+4]+=lean.x*scale-shift;
            if(moving>=0||cool>0||advance[0]!=0){
                goal[j+3]+=.035*a.stance;
                goal[j+4]+=.85*a.q[4]+.23*a.v[4];
                goal[j+3]+=.85*(a.q[5]-.03)+.23*a.v[5];
            }
        }
    }
    void lead(Dynamics& a,Row& goal,int point,V force,V target){
        auto& sk=a.now;
        const double length=a.s.leg();
        bool hand=point==sk.wrists[0]+1||point==sk.wrists[1]+1;
        if(point!=held){
            held=point;origin=sk.pose[0];grip=hand?sk.points[point].p:V{};
            guided=false;recent={};urge=0;
            if(hand)rapid=pursuit=false;
            motion=0;
            sideAxis=sk.body.x;extreme=0;sweep=0;reversed=false;
        }
        V travel=hand?sk.points[point].p-grip:V{};
        V intent=hand?target-grip:V{};
        V remaining=intent-(sk.pose[0]-origin);
        auto bound=[](double x){return std::clamp(x,-1.,1.);};
        double dx=travel.dot(sk.body.x),dz=travel.dot(sk.body.z);
        double fz=force.dot(sk.body.z);
        follow(lean.x,.032*bound(dx/.27),hand?.23:.63);
        follow(lean.z,.035*bound(dz/.32),hand?.24:.62);
        const bool upright=a.q[1]>.72*length&&std::abs(a.q[4])<.35&&std::abs(a.q[5])<.42;
        const double fore=intent.dot(sk.body.z),sideways=intent.dot(sk.body.x);
        // A sustained straight pull can begin below the sudden-tug threshold.
        // Keep its stride profile until release; decay the cadence with motion.
        const double lag=std::abs((intent-recent).dot(sk.body.z))/length;
        follow(motion,lag,.14);
        if(hand&&!rapid&&fore>0&&motion>.067&&lag<.115&&std::abs(sideways)<.3*fore)
            pursuit=true;
        if(hand&&fore<0)pursuit=false;
        const double across=remaining.dot(sk.body.x);
        // Move the outside foot first. Once it takes weight, bring the
        // trailing foot in even if the user has already let go.
        bool closing=spread>.015*length;
        bool flank=hand&&std::abs(sideways)>1.35*std::abs(fore)&&std::abs(across)>.30*length;
        // Detect pointer reversals in the original frame, independent of hip sway.
        const double cursor=intent.dot(sideAxis);
        if(sweep&&!lateral&&!closing&&std::abs(fore)>.30*length&&std::abs(fore)>std::abs(sideways)){
            sweep=0;reversed=false;
            sideAxis=sk.body.x;
        }
        if(!sweep&&flank){
            sweep=cursor>0?1:-1;
            extreme=cursor;
        }
        if(sweep){
            if((cursor-extreme)*sweep>0)extreme=cursor;
            if((cursor-extreme)*sweep<-.14*length){
                sweep=-sweep;extreme=cursor;reversed=true;
            }
        }
        const bool returning=reversed&&std::abs(across)>1.35*std::abs(remaining.dot(sk.body.z));
        if(returning)flank=across*sweep>.14*length;
        const bool reach=hand&&upright&&std::abs(fore)>(pursuit?.18:.24)*length&&
            (fore*fz>.35||std::abs(fore-dz)>.04)&&std::abs(sideways)<1.7*std::abs(fore);
        // Difference from a moving average measures recent fore/aft travel
        // without differentiating the pointer's individual input packets.
        recent=recent+(intent-recent)*(-std::expm1(-h/.32));
        if(hand&&(std::abs((intent-recent).dot(sk.body.z))>.12*length||pursuit))rapid=true;
        double straight=rapid&&hand?std::max(0.,(target-sk.points[point].p).dot(sk.body.z)-std::abs(sideways)):0;
        follow(speed,std::clamp((straight/length-.2)/.23,0.,1.),.16);
        // Consume travel already covered by the pelvis, including after a turn.
        double rem=remaining.dot(sk.body.z);
        const double threshold=last<0?(pursuit?.17:.22):.36;
        bool sideStep=closing||flank;
        bool wants=sideStep?upright&&(closing||returning||across*sideways>0):reach&&rem*fore>0&&std::abs(rem)>threshold*length;
        urge=wants?urge+h:0;
        cool=std::max(0.,cool-h);
        // Do not start another fast exchange for a nearly reached
        // hand. The extended arm can finish the last few centimetres.
        const bool caught=(!pursuit||motion<.04)&&guided&&rapid&&hand&&fore>0&&(target-sk.points[point].p).length()<.34*length;
        // Let the hips settle after braking before committing to the other foot.
        const bool settled=!reversed||!sideStep||
            (a.load[0]>65&&a.load[1]>65&&std::abs(V{a.v[0],0,a.v[2]}.dot(sideAxis))<.20);
        if(moving<0&&!cool&&settled&&(!caught||sideStep)&&urge>.025&&a.load[0]+a.load[1]>320){
            int side=a.load[0]<a.load[1]?0:1;
            double dir=fore>0?1:-1;
            if(std::abs(advance[0]-advance[1])>.05)
                side=dir*(advance[0]-advance[1])<0?0:1;
            if(last>=0&&dir*(advance[last]-advance[1-last])>0)side=1-last;
            if(sideStep){
                // When a step is already down, close towards the new target.
                side=closing?1-last:(across>0?0:1);
                if(closing&&returning&&across*sweep>.06*length)side=sweep>0?1:0;
            }
            backing=!sideStep&&dir<0;
            walking=guided=true;
            loadedTicks=0;
            // Change heading by a bounded angle per support exchange.
            const double yawError=std::remainder(std::atan2(intent.x*dir,intent.z*dir)-a.q[3],6.2831853);
            heading=a.q[3];
            turn=std::clamp(yawError,-.14,.14);
            if(sideStep||std::abs(turn)<.055)turn=0;
            moving=side;age=0;urge=0;waiting=0;airborne=landed=aborting=false;
            // A short first stride can be consumed entirely by rotating the pelvis.
            // Turn less on the inner leg so it still gains ground.
            if(last<0&&(side?1:-1)*turn*dir<0)turn*=.25;
            // Sample base cadence on exchange; fast forward pulls may also
            // shorten the ongoing transfer without skipping touchdown.
            pace=std::clamp(((target-sk.points[point].p).length()/length-.29)/.30,0.,1.);
            if(sideStep)pace=1;
            else if(turn||dir<0)pace*=.4;
            const double stride=(dir<0?.165:turn?.168:.181)+(pursuit?.019:0)+.004*pace+.003*speed;
            lateral=sideStep?(side?-1:1)*(closing?-2*spread:.158*length):0;
            distance=sideStep?0:dir*stride*length+advance[1-side]-advance[side]+(side?1:-1)*2*a.s.width*turn;
        }
        // Keep ankle authority while an extended arm is still loaded.
        if(moving<0)follow(a.stance,caught||(reversed&&sideStep)?1:0,.45);
        double lift=0,offset=0,shift=0,acrossStep=0;
        if(moving>=0){
            follow(a.stance,1,.06);
            // Wait for the stance foot before lifting, and for touchdown before recentering.
            bool ready=a.load[1-moving]>300;
            bool planted=a.load[moving]>40;
            if(age>.82&&age<1.19&&(distance||lateral)&&!planted&&ready)airborne=true;
            loadedTicks=age>1.1&&airborne&&a.load[moving]>140?loadedTicks+1:0;
            if(loadedTicks>=6)landed=true;
            // Shorten only the return after confirmed contact.
            const double chase=landed&&pursuit&&hand&&!turn?std::clamp((motion-.025)/.045,0.,1.):0;
            const double transit=lateral?1.72:1.30+.26*pace+.16*speed+.55*chase;
            // Unwind an early transfer on release. Finish an airborne step.
            if((rapid||lateral)&&!hand&&!closing&&age<.55&&planted&&!airborne)aborting=true;
            if(reversed&&lateral*sweep<0&&(!closing||(returning&&across*sweep>.06*length))&&age<.66&&planted&&!airborne)aborting=true;
            if(aborting){
                age=std::max(0.,age-h*1.1);
                if(!age){moving=-1;turn=distance=lateral=0;cool=.18;}
            }else if(age>=.82&&age<.82+transit*h&&(!ready||!upright)){
                waiting+=h;
                if(waiting>.22||!upright){
                    distance=lateral=0;
                    age=1.19;
                }
            }else if(age>=1.19&&age<1.19+transit*h&&!planted&&waiting<.48)waiting+=h;
            else age+=h*(age>.82&&age<1.19?.79+.025*pace+.075*speed:transit);
            auto ease=[](double x){x=std::clamp(x,0.,1.);return x*x*(3-2*x);};
            // With fixed sole geometry, a wide stance should not increase
            // the lateral excursion indefinitely during faster exchanges.
            const double sway=lateral?a.s.width+spread-.063:pursuit?std::min(.105,a.s.width-.067):a.s.width-.055;
            shift=(moving?-1:1)*sway/length*ease(age/.88)*(1-ease((age-1.01)/.93));
            double t=std::clamp((age-.82)/.37,0.,1.);
            if(distance||lateral)lift=std::sin(t*3.14159265);
            offset=distance*ease((t-.12)/.76);
            acrossStep=lateral*ease((t-.12)/.76);
            if(age>=2.04-.10*chase){
                if(landed){
                    last=moving;
                    spread+=(moving?-1:1)*.5*lateral;
                }
                else {distance=0;turn=0;}
                lateral=acrossStep=0;
                heading+=turn;
                twist[moving]=0;twist[1-moving]-=turn;
                advance[moving]+=distance-(moving?1:-1)*2*a.s.width*turn;
                double mid=.5*(advance[0]+advance[1]);
                for(double& x:advance)x-=mid;
                offset=0;moving=-1;cool=landed?.02:.55;urge=0;
            }
        }
        for(int i:{0,1}){
            int j=6+7*i;
            if(walking){
                double t=std::clamp((age-.82)/.37,0.,1.);
                double swing=t*t*(3-2*t);
                double steer=moving<0?0:turn*std::clamp((age-.72)/.94,0.,1.);
                double toe=i==moving?twist[i]*(1-swing)+turn*swing:twist[i];
                goal[swivel(i)]=toe-steer+std::clamp(.32*(a.q[3]-heading-steer)+.065*a.v[3],-.12,.12);
            }
            double z=advance[i]+(i==moving?1.:0.)*offset-offset*.5*std::clamp((age-1.08)/.62,0.,1.);
            double angle=std::atan2(z,length);
            // Share lateral travel between both hips after the swing, keeping
            // the planted sole level as the pelvis moves across it.
            double x=(i?-spread:spread)+(i==moving?acrossStep:0)-.5*acrossStep*std::clamp((age-1.08)/.62,0.,1.);
            double flex=(i==moving?.61:.025)*lift+.055*a.stance;
            double scale=1-a.stance;
            double roll=shift+std::atan2(x,length);
            goal[j]+=roll-lean.x*scale;
            goal[j+1]+=angle+.5*flex-lean.z*scale;
            goal[j+2]+=flex;
            goal[j+3]+=angle-.5*flex-lean.z*scale;
            goal[j+4]+=lean.x*scale-roll;
            if(moving>=0||cool>0||advance[0]!=0||spread||(reversed&&sideStep)){
                goal[j+3]+=.032*a.stance;
                goal[j+4]+=.85*a.q[4]+.23*a.v[4];
                goal[j+3]+=.85*(a.q[5]-.03)+.23*a.v[5];
            }
        }
    }
    // Yield only the leg being handled. Move the support over the other
    // foot before shortening this leg; never lift the root or pin a sole.
    void legs(Dynamics& a,Row& goal,int point,V force,V target,bool low){
        a.unload={};a.slide={};
        auto& sk=a.now;
        double transfer=0;
        for(int i:{0,1}){
            int hip=sk.hips[i],j=6+7*i;
            bool ankle=point==hip+4,knee=point==hip+2;
            bool held=ankle||knee;
            double effort=held?std::clamp(force.length()/12.,0.,1.):0;
            follow(give[i],held?std::max(give[i],effort):0,held?.055:low?.52:.28);
            follow(kneeGrip[i],knee?give[i]:0,knee?.06:.26);
            double u=give[i];
            if(low){
                const bool kneeling=goal[j+2]>2;
                for(int k:{j,j+1,j+2,j+3,j+4,swivel(i)}){
                    double limit=k==j+2?.96:.65;
                    double delta=std::clamp(a.q[k]-goal[k],-limit,limit);
                    if(held&&u>.01){
                        // Keep the supporting knee loaded while the shin swivels.
                        bool support=kneeling&&(k==j+1||k==j+2);
                        follow(memory[k],support?.22*delta:delta,.08);
                    }
                    else follow(memory[k],0,3.5);
                    goal[k]+=memory[k];
                    a.yield[k]=u*(kneeling&&k<=j+2?.66:.985);
                    if(!kneeling)a.unload[k]=.88*u;
                }
                if(kneeling){
                    // Move load away from the selected knee before sliding it.
                    a.slide[i]=u;
                    goal[j+1]+=.04*kneeGrip[i];
                }
                continue;
            }
            if(moving>=0){
                bend[i]=0;
                for(int k=j;k<=j+4;k++)a.yield[k]=0;
                continue;
            }
            transfer+=(i?-1:1)*(u-kneeGrip[i]);
            double flex=0;
            if(held){
                V d=target-sk.points[hip].p;
                double length=a.s.leg();
                double shortening=ankle?1-d.length()/length:
                    (d.dot(sk.body.z)/a.s.thigh-.10)*.32;
                flex=std::clamp(2*std::acos(std::clamp(1-shortening,0.,1.))-.22,0.,1.45);
            }
            follow(bend[i],u*flex,held?.14:.29);
        }
        if(low)return;
        follow(weight,transfer,transfer?.22:.29);
        if(moving>=0)return;
        for(int i:{0,1}){
            int j=6+7*i;
            double shift=weight*(a.s.width-.014)/a.s.leg();
            double u=give[i],lift=std::clamp(std::abs(weight)*1.6-.45,0.,1.);
            double flex=bend[i]*lift+.76*(bend[0]*kneeGrip[0]+bend[1]*kneeGrip[1]);
            goal[j]+=shift;
            goal[j+1]+=.5*flex;
            goal[j+2]+=flex;
            goal[j+3]-=.5*flex;
            goal[j+4]-=shift;
            if(std::abs(weight)>.001||kneeGrip[0]+kneeGrip[1]>.001){
                lift=std::max(lift,std::max(kneeGrip[0],kneeGrip[1]));
                goal[j+4]+=lift*(.85*a.q[4]+.23*a.v[4]);
                goal[j+3]+=lift*(.85*(a.q[5]-.03)+.23*a.v[5]);
            }
            for(int k:{j,j+1,j+2,j+3,j+4})
                a.yield[k]=std::max(0.,u-kneeGrip[i])*lift*(k==j+2?.88:.97);
        }
    }
    void apply(Dynamics& a,Row& goal,int point,V force,bool low,bool drive,V target,bool adaptive=false){
        if(!drive){*this={};a.stance=0;a.yield={};a.unload={};a.slide={};return;}
        auto& sk=a.now;
        if(adaptive&&!low){
            guided=rapid=point==sk.wrists[0]+1||point==sk.wrists[1]+1;
            held=point;
        }else if(!low){
            if(a.s.tracking)lead(a,goal,point,force,target);
            else balance(a,goal,point,force);
        }
        if(a.s.tracking)legs(a,goal,point,force,target,low);
        const double effort=std::clamp((force.length()-1)/(a.s.tracking?9.:16.),0.,1.);
        const bool upper=point>=0&&point<=2;
        auto adapt=[&](int j,double amount,double softness,double range){
            const double offset=std::clamp(a.q[j]-goal[j],-range,range);
            follow(memory[j],amount*offset,amount>.05?.19:1.05);
            goal[j]+=memory[j];
            a.yield[j]=softness*amount;
        };
        double incline=0;
        for(int i:{0,1}){
            int e=extra(i),j=11+7*i;
            bool leading=rapid&&guided&&point==sk.wrists[i]+1;
            V gap=leading?target-sk.points[point].p:V{};
            double request=std::clamp((gap.length()/a.s.leg()-.06)/.36,0.,1.);
            follow(reachArm[i],request,leading?.14:.55);
            double reach=reachArm[i];
            // Shoulder and elbow carry part of the arm weight. Limit
            // assistance behind the body, where heel support is short.
            for(int k:{j,j+1,23+i})a.unload[k]=(.38+.5*std::clamp(.5+pitch*5,0.,1.))*reach;
            incline+=reach*std::clamp(gap.dot(sk.body.z)/.15,-1.,1.);
            bool pulled=point>=sk.shoulders[i]&&point<=sk.wrists[i]+1;
            double aim=pulled?effort:0;
            follow(demand[i],aim,aim>demand[i]?.055:.38);
            double u=demand[i];
            double freedom=a.s.tracking?.84:.72;
            // Counter the hanging arm's moment about the clavicle.
            goal[e]=3*a.s.shoulder*g/35;
            adapt(e,u,.36,.32);
            goal[e+1]+=.28*pitch*reach;
            adapt(e+1,u,.48,.36);
            adapt(e+2,u,.5,.85);
            adapt(e+3,u,.46,.54);
            adapt(e+4,u,.35,.28);
            adapt(j,u,freedom,1.1);
            adapt(j+1,u,freedom-.02,1.1);
            adapt(23+i,u,freedom,1.1);
        }
        const double pull=std::max({demand[0],demand[1],upper?effort:0.});
        follow(spine,pull,pull>spine?.13:.46);
        follow(head,point==2?effort:.35*spine,.12);
        const double share=spine*(low?.42:1.);
        follow(pitch,incline,guided?.22:.46);
        goal[20]+=(pitch>0?(pursuit?.035:.15):.018)*pitch;
        adapt(20,share,.33,.075);
        adapt(21,share,.39,.09);
        goal[22]+=.28*pitch*(reachArm[1]-reachArm[0]);
        adapt(22,share,.63,.32);
        adapt(25,head,.48,.24);
        adapt(26,head,.50,.22);
        adapt(27,head,.58,.52);
    }
};
}
