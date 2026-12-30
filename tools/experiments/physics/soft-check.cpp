#include "../../../engine/physics/world/support-control.h"
// Match the sandbox input and tip spring. Compare to the moving, rotated
// bind pose, so idle hip motion cannot be mistaken for gravity or recovery.
int main(){
    Shape s{};s.fitted=s.mobile=s.tracking=true;
    bool t,p;
    if(!(std::cin>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
        >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight>>t>>p))return 2;
    Support a(s,"idle");
    a.predictive=a.adaptive=a.responsive=a.braceEnabled=true;
    a.idleStrength=.5;a.planner.mode=2;a.planner.transferAssist=true;
    Tail tail;Garment panel;Cloth cloth;
    if(t){tail.read(std::cin,a.now);a.tail=&tail;}
    if(p){panel.init(std::cin,a.now);a.garment=&panel;}
    a.envelope.read(std::cin);cloth.init(a.now);a.cloth=&cloth;
    // Inspect free velocity before contacts and spring impulses.
    const Matrix fixed{};
    double freeSpeed=0;
    auto unloaded=[&](auto obj){
        obj.prepare(a.now,fixed);
        for(auto& b:obj.nodes)freeSpeed=std::max(freeSpeed,b.v.length());
    };
    if(t)unloaded(tail);
    if(p)unloaded(panel);
    unloaded(cloth);
    double sag=0,displaced=0,residual=0,footLoad=0;
    V start{};
    for(int i=0;i<1440;i++){
        const bool held=t&&i>=480&&i<720;
        tail.held=held;
        if(held){
            auto& b=tail.nodes.back();
            if(i==480)start=b.p;
            const V target=start+V{.25,.15,0}*smooth((i-480)*h/.4);
            const V f=tail.tipForce(target,1);
            b.v=b.v+f*(h*b.w*std::min(1.,32/std::max(1e-9,f.length())));
        }
        a.run(i*h,"idle",held?-1:1,{},1,{},held);
        if(held&&(a.motion.held>=0||a.planner.following))return 7;
        if(!std::isfinite(a.q[1]))return 3;
        if(i>=1320)footLoad+=(a.load[0]+a.load[1])/120;
        if(!t)continue;
        auto& tip=tail.nodes.back();
        const V error=tip.p-tail.anchor(a.now,tip.rest).p;
        if(!std::isfinite(error.length()))return 4;
        if(i>=240&&i<480)sag=std::max(sag,std::abs(error.y));
        if(held)displaced=std::max(displaced,error.length());
        if(i>=1320)residual=std::max(residual,error.length());
    }
    std::cout<<freeSpeed<<" "<<sag<<" "<<displaced<<" "<<residual<<" "<<tail.stretch<<" "
             <<tail.below<<" "<<footLoad<<" "<<a.now.mass*g<<"\n";
    if(freeSpeed>1e-10||std::abs(footLoad-a.now.mass*g)>.04*a.now.mass*g)return 5;
    if(t&&(displaced<.08||sag>.04||residual>.06||tail.stretch>.006||tail.below>.003))return 6;
}
