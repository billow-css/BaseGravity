#define LAB_TRACE
#include "../../../engine/physics/world/support-control.h"
#include <sstream>
#include <stdexcept>

// Identical pre-impact velocity in each replay. Reserved arms are excluded
// from intentional bracing, not clamped or removed from collisions.
void replay(std::string setup,int dir,int trial,double speed){
    std::istringstream in(setup);
    bool t,p;
    Shape s{};s.fitted=s.mobile=s.tracking=true;
    if(!(in>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
         >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight>>t>>p))
        throw std::runtime_error("invalid shape");
    Support a(s,"idle");
    a.predictive=a.adaptive=a.responsive=true;a.braceEnabled=false;
    Tail tail;Cloth cloth;Garment patch;
    if(t){tail.read(in,a.now);a.tail=&tail;}
    if(p){patch.init(in,a.now);a.garment=&patch;}
    a.envelope.read(in);cloth.init(a.now);a.cloth=&cloth;
    auto& plan=a.planner;
    plan.mode=trial<2?1:2;
    plan.reserved=trial==3?1:trial==4?2:trial==5?3:0;
    plan.transferAssist=trial==6;
    double head=0,peak=0,hands=0,impulse=0,assist=0;
    int proposals=0,palms=0,rests=0,falls=0,settled=0;
    bool down=false,recovered=false;
    int lastHand=-1,handChanges=0,lastReach=-240;
    double entryMotion=0,entryAssist=0,groundMotion=0;
    int groundedTicks=0;
    for(int i=-180;i<(trial>=6?2400:960);i++){
        if(i==0)a.v[dir<2?2:0]+=speed*(dir%2?-1:1);
        const auto before=a.now.pose;
        a.run((i+180)*h,"idle",1,{},trial||i<0?1:0);
        if(i<0)continue;
        if(!std::isfinite(a.q[1]))throw std::runtime_error("non-finite pose");
        if(plan.helper()>=0&&(plan.reserved&(1<<plan.helper())))throw std::runtime_error("occupied arm");
        if(!plan.transferAssist&&a.braceNm>0)throw std::runtime_error("unrequested assistance");
        assist=std::max(assist,a.braceNm);
        if(plan.helper()>=0&&plan.helper()!=lastHand){
            if(lastHand>=0){
                handChanges++;
                if(plan.active()&&i-lastReach<38)throw std::runtime_error("rapid hand reversal");
            }
            lastReach=i;lastHand=plan.helper();
        }
        double travel=0;
        for(int k:{0,3,6,14,10,18})travel=std::max(travel,(a.now.pose[k]-before[k]).length()*1000);
        if(a.posture.recovering&&a.posture.elapsed<=.30){
            entryMotion=std::max(entryMotion,travel);
            if(a.posture.elapsed<=h)entryAssist=std::max(entryAssist,a.assist.x);
        }
        if(plan.active()&&plan.action==Rest){
            if(++groundedTicks>60)groundMotion=std::max(groundMotion,travel);
        }else groundedTicks=0;
        proposals|=1<<plan.action;
        double all=0;
        for(const auto& c:a.contacts){
            double n=c.lambda[1];
            all+=n;
            if(c.index==2){head=std::max(head,n);impulse+=n;}
            for(int j:{0,1})if(c.index==a.now.wrists[j]+1&&n>h*8){
                palms|=1<<j;hands=std::max(hands,n);
            }
        }
        peak=std::max(peak,all);
        if(!down&&a.load[6]+a.load[7]>60){falls++;down=true;}
        if(plan.action==Rest)rests++;
        bool upright=a.q[1]>.86*(s.ankle+s.leg())&&a.load[0]>45&&a.load[1]>45&&
            std::hypot(a.q[4],a.q[5])<.2&&!a.posture.busy;
        settled=upright?settled+1:0;
        if(settled>=48&&down){down=false;recovered=true;}
    }
    std::cout<<dir<<" "<<trial<<" "<<proposals<<" "<<palms<<" "<<hands<<" "<<peak<<" "
        <<head<<" "<<impulse<<" "<<falls<<" "<<rests<<" "<<int(recovered)<<" "
        <<int(settled>=48)<<" "<<assist<<" "<<a.q[1]<<" "<<a.q[4]<<" "<<a.q[5]<<" "
        <<handChanges<<" "<<entryMotion<<" "<<entryAssist<<" "<<groundMotion<<"\n";
}
int main(){
    std::string setup;
    std::getline(std::cin,setup);
    int d,t;double speed;
    while(std::cin>>d>>t>>speed)replay(setup,d,t,speed);
}
