#include "../../../engine/physics/world/support-control.h"
using namespace active;
int main(int argc,char** argv){
    Shape s{};s.fitted=true;
    if(argc!=3||!(std::cin>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
        >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight))return 1;
    Support a(s,"sit");
    Cloth c;c.init(a.now);a.cloth=&c;
    c.feedback=std::string(argv[2])=="coupled";
    std::string mode=argv[1];
    std::cout<<std::setprecision(9);
    for(int i=0;i<1440;i++){
        double t=i*h;
        double ramp=smooth((t-1)/.55)*(1-smooth((t-3.2)/.55));
        c.push=(mode=="press"?6:mode=="stop"?36:0)*ramp;
        c.pull=(mode=="pull"?12:0)*ramp;
        a.run(t,"sit");
        if(i%8!=7)continue;
        auto f=Cloth::frame(a.now);
        auto print=[](V p){std::cout<<" "<<p.x<<" "<<p.y<<" "<<p.z;};
        std::cout<<c.pull-c.push<<" "<<c.transmitted<<" "<<c.hard<<" "<<c.innerLoad;
        print(a.now.pose[0]);print(a.now.pose[1]);print(f.origin);
        for(auto& b:c.nodes){
            V d=b.p-f.origin;
            print({d.dot(f.x),d.dot(f.y),d.dot(f.z)});
        }
        std::cout<<"\n";
    }
    std::cout<<c.stopError<<" "<<c.layerError<<" "<<c.strain<<" "<<a.penetration<<" "<<a.excess<<"\n";
}
