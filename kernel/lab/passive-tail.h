#pragma once
// The classic body has already integrated its 120 Hz step. Prescribe its
// two half-steps to the same Tail used by the active body. Never step a
// second pelvis, or feed a second gravity term to the chain.
namespace {
struct PassiveTail {
    Tail chain;
    Skeleton sk;
    Row v{};
    static constexpr int count=21;
    V start[count]{},speed[count]{};
    PassiveTail(Reader& rd){
        double leg;rd>>leg;
        if(leg<=0)invalidState("tail leg");
        sk.mass=52;sk.pose[4].y=leg;
        sk.hips={3,12};sk.shoulders={8,17};sk.wrists={10,19};
        sk.points.resize(count);
        for(int i:{2,11,20})rd>>sk.points[i].radius;
        chain.read(rd,sk);chain.prescribed=true;
        sk.axes[3].dir=X;sk.axes[4].dir=Y;sk.axes[5].dir=Z;
    }
    static V limited(V u,double cap){return u*std::min(1.,cap/std::max(1e-9,u.length()));}
    static V unit(V u){return u*(1/std::max(1e-9,u.length()));}
    int run(Reader& rd){
        int held;double gain,soft;V target;
        rd>>held>>gain>>target>>chain.floorContact>>soft>>chain.loss;
        if(held<0||held>=int(chain.nodes.size())||gain<0||gain>4||soft<0||soft>1||
           chain.loss<.2||chain.loss>2)invalidState("tail input");
        chain.held=held>0;
        chain.elasticity=1.5-soft;
        Axes end;
        rd>>end.x>>end.y>>end.z;
        for(int i=0;i<count;i++){
            V p,old;rd>>p>>old;
            V u=speed[i]=limited((p-old)*120,10);
            start[i]=p-u*(2*h);
            // The seventh column carries prescribed contact velocities.
            auto& J=sk.points[i].J;
            J[0][6]=u.x;J[1][6]=u.y;J[2][6]=u.z;
        }
        for(auto& node:chain.nodes){
            V old;rd>>node.p>>old;
            node.v=limited((node.p-old)*120,10);
        }
        V hip=(start[3]+start[12])*.5,linear=(speed[3]+speed[12])*.5;
        V across=start[3]-start[12],up=start[0]-hip;
        auto z=[](V x,V y){return unit(cross(x,y));};
        const V side=across+(speed[3]-speed[12])*(2*h),rise=up+(speed[0]-linear)*(2*h);
        V angular=limited((cross(unit(across),unit(side))+cross(unit(up),unit(rise))+
            cross(z(across,up),z(side,rise)))*60.,15.);
        v[0]=linear.x;v[1]=linear.y;v[2]=linear.z;
        v[3]=angular.x;v[4]=angular.y;v[5]=angular.z;v[6]=1;
        const double rate=angular.length();
        auto place=[&](int step){
            sk.pose[0]=hip+linear*(step*h);
            sk.body=rate>1e-7?end.turn(unit(angular),(step-2)*h*rate):end;
        };
        static const Matrix fixed{};
        V reaction{};
        place(0);
        // Initial floor projection, teleport and a restored pose may move
        // the socket discontinuously. Carry the chain along as a whole.
        V jump=chain.anchor(sk,chain.nodes[0].rest).p-chain.nodes[0].p;
        if(jump.length()>.08)for(auto& b:chain.nodes)b.p=b.p+jump;
        for(int step=0;step<2;step++){
            for(int i=0;i<count;i++)sk.points[i].p=start[i]+speed[i]*(step*h);
            if(held){
                auto& b=chain.nodes[held];
                const double k=145*gain,d=6*std::sqrt(gain)+h*k;
                V f=((target-b.p)*k-b.v*d)*(1/(1+h*b.w*d));
                b.v=b.v+limited(f,32)*(h*b.w);
            }
            chain.prepare(sk,fixed);
            for(int i=0;i<24;i++)chain.solve(v);
            if(held)for(const auto& c:chain.rows)if(c.body&&!c.unilateral)
                reaction=reaction+V{c.jac[0],c.jac[1],c.jac[2]}*c.lambda;
            place(step+1);chain.finish(sk);
        }
        int n=0;
        auto put=[&](V p){output[n++]=p.x;output[n++]=p.y;output[n++]=p.z;};
        for(const auto& node:chain.nodes){put(node.p);put(node.v);}
        put(limited(reaction,32*2*h));
        return n;
    }
};
std::unique_ptr<PassiveTail> passiveTail;
}
API(tailSetup) int tailSetup(int n){
    if(n<1||n>capacity)return 0;
    Reader rd(n);
    passiveTail=std::make_unique<PassiveTail>(rd);
    return rd.at==n?int(passiveTail->chain.nodes.size()):0;
}
API(tailStep) int tailStep(int n){
    if(!passiveTail||n<1||n>capacity)return 0;
    Reader rd(n);int size=passiveTail->run(rd);
    return rd.at==n?size:0;
}
