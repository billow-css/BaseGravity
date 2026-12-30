#include "../../../engine/physics/world/support-control.h"
using namespace active;
int main(int argc,char** argv){
    Shape s{};s.fitted=true;
    if(argc!=3||!(std::cin>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
        >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight))return 1;
    Support a(s,"sit");
    Garment c;c.init(std::cin,a.now);a.garment=&c;
    c.contact=std::string(argv[2])!="free";
    c.feedback=std::string(argv[2])!="one-way";
    std::cout<<std::setprecision(9);
    for(int i=0;i<1440;i++){
        double t=i*h;
        c.load=std::stod(argv[1])*smooth((t-1)/.55)*(1-smooth((t-3.2)/.55));
        a.run(t,"sit");
        if(i%8!=7)continue;
        auto f=Garment::frame(a.now);
        auto print=[](V p){std::cout<<" "<<p.x<<" "<<p.y<<" "<<p.z;};
        std::cout<<c.load<<" "<<c.reaction<<" "<<c.pressure;
        print(a.now.pose[1]);
        for(auto& b:c.nodes)print(Garment::local(f,b.p));
        std::cout<<"\n";
    }
    std::cout<<c.depth<<" "<<c.strain<<" "<<a.penetration<<" "<<a.excess<<"\n";
}
