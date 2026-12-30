#include "../../../engine/physics/world/support-control.h"
int main(int argc,char** argv){
    if(argc!=3&&argc!=4)return 1;
    Shape s{};
    s.fitted=true;
    if(!(std::cin>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
        >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight))return 2;
    std::string mode=argv[1];
    Support a(s,mode);
    Tail chain;
    if(argc==4){
        chain.read(std::cin,a.now);
        chain.armContact=std::string(argv[3])!="skip-arm";
        a.tail=&chain;
    }
    V start{},target{};
    a.arms.enabled=std::string(argv[2])=="on";
    std::cout<<std::setprecision(9);
    for(int i=0;i<1440;i++){
        chain.held=mode=="sweep"&&a.tail&&i>=240&&i<960;
        if(chain.held){
            // Aim at the measured resting hand, without servoing the hand.
            auto& tip=chain.nodes.back();
            if(i==240){start=tip.p;target=a.now.pose[10];}
            double t=(i-240)*h;
            V handle=start+(target-start)*smooth(t/1.8);
            V f=(handle-tip.p)*160-tip.v*4;
            tip.v=tip.v+f*(h*tip.w*std::min(1.,16/std::max(f.length(),1e-9)));
        }
        a.run(i*h,mode);
        if(i%8==7){
            for(double x:a.load)std::cout<<x<<" ";
            for(V p:a.now.pose)std::cout<<p.x<<" "<<p.y<<" "<<p.z<<" ";
            for(int k:a.now.wrists){
                V w=a.now.points[k].p;
                std::cout<<w.x<<" "<<w.y<<" "<<w.z<<" ";
            }
            std::cout<<a.release<<" "<<a.q[5]<<" "<<a.q[23]<<" "<<a.q[21]<<" "<<a.q[22];
            for(auto& b:chain.nodes)std::cout<<" "<<b.p.x<<" "<<b.p.y<<" "<<b.p.z;
            std::cout<<"\n";
        }
    }
    std::cout<<a.peakPower<<" "<<a.penetration<<" "<<a.excess<<" "<<a.arms.depth<<" "<<a.arms.impulse<<" "<<a.armActivity;
    if(a.tail)std::cout<<" "<<chain.stretch<<" "<<chain.depth<<" "<<chain.below<<" "<<chain.rootImpulse<<" "<<chain.armImpulse;
    std::cout<<"\n";
}
