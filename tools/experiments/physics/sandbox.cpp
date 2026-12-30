#include "../../../engine/physics/world/support-control.h"
#include "../../../engine/physics/world/traction.h"
#include "load-monitor.h"
#include <sstream>

// Historical posture-dependent budgets for replay only. The new grip
// never enters this function, even if it saturates or loses support.
static void legacyGrip(const Support& a,int point,int id,V target,double gain,V& force,double& tension){
    const auto& s=a.s;
    const bool adaptive=a.adaptive;
    // Blend into a stronger pull over distance instead of releasing
    // the entire force budget at the edge of arm reach.
    if(!adaptive&&a.compliance.guided&&a.compliance.held==point&&
       (id==5||id==11)){
        double gap=(target-a.now.points[point].p).length()/a.s.leg();
        double budget=(16+7*smooth(gap/.8))*std::sqrt(gain);
        if(a.compliance.rapid&&force.dot(a.now.body.z)>0){
            double tilt=a.q[5]+.20*a.v[5];
            budget*=1-.87*smooth((tilt-.035)/.065);
        }
        if(a.compliance.rapid&&a.compliance.backing&&force.dot(a.now.body.z)<0){
            double tilt=-a.q[5]-.20*a.v[5];
            // The heels have less support behind the ankles
            // than the toes in front. Unload before tilting back.
            budget*=1-.92*smooth((tilt+.002)/.055);
        }
        if(a.compliance.pursuit)budget*=.78;
        // Stronger user-selected traction reaches full force sooner.
        double limit=budget+(360-budget)*smooth((gap*std::sqrt(gain)-1.48)/1.1);
        force=force*std::min(1.,limit/std::max(1e-9,tension));
        tension=force.length();
    }
    // Bound the initial impulse before either foot can respond.
    // Leave knee and ankle manipulation to the leg controller.
    {
        const auto& c=a.compliance;
        V d=target-a.now.points[point].p;
        double gap=d.length()/s.leg();
        bool hand=id==5||id==11;
        V intent=c.held==point?target-c.grip:d;
        bool side=c.reversed||c.lateral||c.spread||std::abs(intent.dot(a.now.body.x))>1.35*std::abs(intent.dot(a.now.body.z));
        if(adaptive||!hand||side||!c.guided||c.held!=point){
            double budget=(hand?(side?14:65):21)*std::sqrt(gain);
            if(hand&&adaptive)budget=(20+8*smooth(gap))*std::sqrt(gain);
            if(hand&&c.reversed)budget*=.72;
            if(!hand){
                double sign=force.dot(a.now.body.z)>0?1:-1;
                double tilt=sign*(a.q[5]-.03+.20*a.v[5]);
                budget*=1-.94*smooth((tilt-.012)/.048);
            }
            double cap=(id<3||a.now.points[point].group==6)?950:360;
            double limit=budget+(cap-budget)*smooth((gap*std::sqrt(gain)-1.48)/1.1);
            if(tension>limit){force=force*(limit/tension);tension=limit;}
        }
    }
}

// One process per session. A reset rebuilds contacts and all warm state.
int main(){
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    std::cout<<std::setprecision(10);
    std::string setup,mode;
    if(!std::getline(std::cin,setup))return 1;
    while(std::cin>>mode){
        const bool watch=mode.rfind("peek:",0)==0,coop=mode.rfind("coop:",0)==0;
        const bool predictive=watch||coop||mode.rfind("plan:",0)==0;
        const bool test=predictive||mode.rfind("test:",0)==0;
        bool direct=false,brace=true,responsive=false;
        if(test&&!(std::cin>>direct>>brace>>responsive))return 2;
        Traction traction;
        bool adaptive=test||mode.rfind("live:",0)==0;
        bool follow=adaptive||mode.rfind("lead:",0)==0;
        bool mobile=follow||mode.rfind("flex:",0)==0;
        if(mobile)mode.erase(0,5);
        std::istringstream in(setup);
        Shape s{};s.fitted=true;
        s.mobile=mobile;s.tracking=follow;
        bool hasTail,hasPatch;
        if(!(in>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
            >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight
            >>hasTail>>hasPatch))return 2;
        Support a(s,mode);a.adaptive=adaptive;a.braceEnabled=brace;a.responsive=responsive;a.predictive=predictive;
        a.planner.mode=coop?2:watch?1:0;
        if(coop&&!(std::cin>>a.planner.transferAssist))return 2;
        Tail tail;Cloth cloth;Garment patch;
        if(hasTail){tail.read(in,a.now);a.tail=&tail;}
        if(hasPatch){patch.init(in,a.now);a.garment=&patch;}
        // A low starting pose needs the fitted knee and ankle ranges even
        // when gait is off. Legacy offline packets omit the limits suffix.
        in>>std::ws;
        if(adaptive||((a.sitting||a.kneeling)&&!in.eof())){
            a.envelope.read(in);
            a.envelope.deep=a.sitting||a.kneeling?1:0;
        }
        cloth.init(a.now);a.cloth=&cloth;
        std::vector<int> handles{0,1,2};
        for(int i:{0,1}){
            int leg=a.now.hips[i],arm=a.now.shoulders[i];
            handles.insert(handles.end(),{arm,arm+1,a.now.wrists[i]+1,leg,leg+2,leg+4});
        }
        if(hasTail)handles.push_back(-1);
        int tick=0,n,id;
        transfer::Monitor monitor;
        bool inspect=false;
        bool drive;
        V target;
        double gain,press;
        while(std::cin>>n&&n>=0){
            if(!(std::cin>>id>>target>>gain>>drive>>press)||n>24||id< -1||id>=int(handles.size()))return 3;
            if(adaptive){
                int pose,muscle;
                if(!(std::cin>>pose>>muscle)||pose< -1||pose>2||muscle<15||muscle>100)return 4;
                a.idleStrength=muscle*.01;
                if(pose>=0){
                    a.posture.wanted=pose;
                    a.planner.retry=true;
                }
                mode=a.sitting?"sit":a.kneeling?"kneel":"idle";
            }
            int fall=0;
            if(watch||coop){
                int options;
                if(!(std::cin>>options)||options<0||options>9)return 5;
                inspect=options&1;fall=options>>1;
            }
            if(fall&&coop&&n>0&&id<0){
                // Explicit one-shot test input, matching protection-check.cpp.
                // Never used as part of the recovery controller.
                a.v[fall<=2?2:0]+=fall%2?2.25:-2.25;
            }
            if(!inspect)monitor.off();
            const int point=id<0?1:handles[id];
            tail.held=point<0;
            const bool upperGrip=(id>=0&&id<=6)||(id>=9&&id<=12);
            const bool controlled=direct&&(coop||(drive&&mode=="idle"&&!a.posture.busy))&&upperGrip;
            traction.begin(controlled?point:-1,controlled?a.now.points[point].p:V{});
            double tension=0;
            for(int i=0;i<n;i++){
                V force{};
#ifdef LAB_TRACE
                const V before=point<0?V{}:a.now.points[point].p;
                V requested{};
#endif
                if(id>=0){
                    auto spring=[&](V p,V v,double k,double damping,double cap){
                        V f=(target-p)*(k*gain)-v*(damping*std::sqrt(gain));
#ifdef LAB_TRACE
                        requested=f;
#endif
                        tension=std::min(cap,f.length());
                        return f*(tension/std::max(1e-9,f.length()));
                    };
                    if(point<0){
                        auto& b=tail.nodes.back();
                        const V f=tail.tipForce(target,gain);
#ifdef LAB_TRACE
                        requested=f;
#endif
                        tension=std::min(32.,f.length());
                        b.v=b.v+f*(h*b.w*std::min(1.,32/std::max(1e-9,f.length())));
                    }else{
                        const auto& b=a.now.points[point];
                        bool trunk=id<3||b.group==6;
                        if(controlled){
                            force=traction.sample(target,n-i,b.p,b.velocity(a.v),trunk,gain);
                            tension=force.length();
                        }else force=trunk?spring(b.p,b.velocity(a.v),1450,140,950):
                            spring(b.p,b.velocity(a.v),680,32,360);
                    }
                }
                if(!controlled&&s.tracking&&mode=="idle"&&drive&&upperGrip){
                    legacyGrip(a,point,id,target,gain,force,tension);
                }
                cloth.push=6*press;
                patch.load=10*press;
                const V cursor=controlled?traction.cursor:target;
                // A tail grip acts through its socket. Mapping it to the
                // chest would also start an unrelated walking command.
                a.run(tick++*h,mode,point,force,drive,cursor,id>=0);
                if(inspect){
                    monitor.meter.update(a,SupportSense::hands(a.now,id<0?-1:point));
                    if(i==n-1)monitor.sample(a,tick,id,point,force);
                }
#ifdef LAB_TRACE
                const V pos=point<0?V{}:a.now.points[point].p;
                const int flags=controlled?traction.limits:((requested-force).length()>1e-7?4:0);
                for(V vec:{cursor,pos,controlled?traction.request:requested,force})
                    std::cout<<vec.x<<" "<<vec.y<<" "<<vec.z<<" ";
                std::cout<<flags<<" "<<force.dot(pos-before)<<" "<<a.braceNm<<" "<<a.braceWork
                    <<" "<<a.motorWork<<" "<<a.stopImpulse<<" "<<a.stopWork<<" "<<a.projection
                    <<" "<<a.slip<<" "<<a.load[0]<<" "<<a.load[1]<<" "<<a.q[1]<<" "<<a.q[3]
                    <<" "<<a.q[4]<<" "<<a.q[5]<<"|";
#endif
            }
            auto print=[](V p){std::cout<<" "<<p.x<<" "<<p.y<<" "<<p.z;};
            std::cout<<tick<<" "<<tension<<" "<<a.release<<" "<<cloth.transmitted<<" "<<patch.reaction;
            for(double f:a.load)std::cout<<" "<<f;
            for(int j:handles)print(j<0?tail.nodes.back().p:a.now.points[j].p);
            for(V p:a.now.pose)print(p);
            for(int k:a.now.wrists)print(a.now.points[k].p);
            for(auto& b:tail.nodes)print(b.p);
            if(mobile){
                print(a.now.chest.x);
                print(a.now.head.x);
                print(a.now.head.y);
                for(auto arm:a.now.humerus)print(arm.x);
            }
            if(adaptive){
                for(int i:{0,1}){
                    print(a.now.thighFrame[i].x);
                    print(a.now.footFrame[i].x);
                }
            }
            if(watch||coop){
                const auto& plan=a.planner;
                const auto& b=plan.state;
                const auto& c=plan.pick();
                std::cout<<" "<<plan.action<<" "<<b.mask<<" "<<b.occupied<<" "<<b.margin
                    <<" "<<b.deadline<<" "<<b.reserve<<" "<<b.power<<" "<<b.slip<<" "<<b.palm[0]<<" "<<b.palm[1]
                    <<" "<<c.space<<" "<<c.seconds<<" "<<plan.revision;
                print(b.com);print(b.capture);print(c.point);
                const size_t count=std::min<size_t>(16,b.hull.edge.size());
                std::cout<<" "<<count;
                for(size_t j=0;j<16;j++)print(j<count?b.hull.edge[j]:V{});
                for(const auto& candidate:plan.options)std::cout<<" "<<candidate.reject<<" "<<candidate.cost;
                std::cout<<" "<<(a.posture.recovering?(a.posture.faceUp?1:2):0);
                monitor.print(tick);
            }
            if(adaptive)std::cout<<" "<<a.posture.current<<" "<<a.posture.busy<<" "<<a.q[5]<<" "<<a.q[4]<<" "<<a.q[3]<<" "<<a.motion.gear<<" "<<a.motion.steps<<" "<<a.assist.x;
#ifdef LAB_CHECK_ANGLES
            for(double angle:a.q)std::cout<<" "<<angle;
#endif
            std::cout<<std::endl;
        }
    }
}
