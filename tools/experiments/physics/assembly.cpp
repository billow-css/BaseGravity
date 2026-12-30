#include "../../../engine/physics/world/support-control.h"
// One free pelvis, one velocity solve. The standard bilayer and real
// patch are separate force probes, loaded at different times.
int main(int argc,char** argv){
    Shape s{};s.fitted=true;
    if(argc!=3||!(std::cin>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
        >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight))return 1;
    std::string mode=argv[1];
    Support a(s,mode);
    Tail tail;Cloth cloth;Garment patch;
    bool hasTail,hasPatch;
    if(!(std::cin>>hasTail>>hasPatch))return 2;
    if(hasTail){tail.read(std::cin,a.now);a.tail=&tail;}
    if(hasPatch){patch.init(std::cin,a.now);a.garment=&patch;}
    cloth.init(a.now);a.cloth=&cloth;
    cloth.feedback=patch.feedback=std::string(argv[2])=="on";
    std::cout<<std::setprecision(10);
    for(int i=0;i<1440;i++){
        double t=i*h;
        auto pulse=[t](double start){
            return smooth((t-start)/.35)*(1-smooth((t-start-.85)/.35));
        };
        cloth.push=6*pulse(.95);
        patch.load=hasPatch?10*pulse(2.55):0;
        a.run(t,mode);
        if(i%10!=9)continue;
        auto print=[](V p){std::cout<<" "<<p.x<<" "<<p.y<<" "<<p.z;};
        std::cout<<cloth.transmitted<<" "<<patch.reaction<<" "<<a.release;
        for(double x:a.load)std::cout<<" "<<x;
        for(V p:a.now.pose)print(p);
        for(int k:a.now.wrists)print(a.now.points[k].p);
        for(auto& b:tail.nodes)print(b.p);
        std::cout<<"\n";
    }
    std::cout<<a.penetration<<" "<<a.excess<<" "<<a.arms.depth<<" "<<a.arms.impulse<<" "<<a.peakPower
        <<" "<<tail.rootImpulse<<" "<<tail.stretch<<" "<<tail.depth<<" "<<tail.below
        <<" "<<cloth.stopError<<" "<<cloth.layerError<<" "<<cloth.strain<<" "<<patch.depth<<" "<<patch.strain<<"\n";
}
