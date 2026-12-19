#pragma once
// Included after Skeleton and the mass matrix definitions in articulated.h.
namespace active {
struct Segment {
    const Point &a,&b;
    double radius;
    int tag=0;
    V dir()const{return b.p-a.p;}
    V at(double t)const{return a.p+dir()*t;}
    double jac(int j,double t,V n)const{
        auto project=[&](const Point& p){
            return n.dot({p.J[0][j],p.J[1][j],p.J[2][j]});
        };
        return (1-t)*project(a)+t*project(b);
    }
};
struct ArmContacts {
    // Near full extension a point grip loses its axial moment arm.
    // Approximate the finite width of a grasp only while a palm is held.
    static void swivel(const Skeleton& sk,int point,V force,const Row& q,Row& rhs){
        for(int i:{0,1})if(point==sk.wrists[i]+1){
            const auto& arm=sk.humerus[i];
            const int elbow=12+7*i;
            const double gain=std::clamp(1-q[elbow]/.7,0.,1.);
            const double lever=(sk.points[point].p-sk.points[point-1].p).length()*gain;
            rhs[extra(i)+2]+=std::clamp(lever*force.dot(arm.x),-3.,3.);
            // Compression starts flexion on the allowed side of the stop.
            rhs[elbow]+=std::clamp(lever*force.dot(arm.y),0.,1.2);
        }
    }
    struct Constraint {
        Row jac{},response{};
        int pair=0;
        double bias=0,lambda=0,rate=0;
    };
    std::vector<Constraint> rows;
    double depth=0,impulse=0;
    bool enabled=true;
    void pair(const Segment& a,const Segment& b,const Matrix& inv){
        V u=a.dir(),v=b.dir(),r=a.a.p-b.a.p;
        double aa=u.dot(u),bb=v.dot(v),ab=u.dot(v),ar=u.dot(r),br=v.dot(r);
        auto unit=[](double t){return std::clamp(t,0.,1.);};
        double det=aa*bb-ab*ab;
        double x=det>1e-14?unit((ab*br-ar*bb)/det):0;
        double y=bb>1e-14?unit((br+x*ab)/bb):0;
        if(aa>1e-14)x=unit((y*ab-ar)/aa);
        V delta=a.at(x)-b.at(y);
        double d=delta.length(),gap=d-a.radius-b.radius;
        depth=std::max(depth,-gap);
        if(!enabled||gap>.04)return;
        V n=d>1e-9?delta*(1/d):X;
        Constraint c;c.pair=16*a.tag+b.tag;
        // Relative normal speed: common rigid motion cancels. No root drive.
        for(int j=6;j<N;j++)c.jac[j]=a.jac(j,x,n)-b.jac(j,y,n);
        for(int j=0;j<N;j++)c.response[j]=dot(inv[j],c.jac);
        double w=dot(c.jac,c.response);
        if(w<1e-9)return;
        c.rate=1/w;
        c.bias=gap>0?gap/h:std::max(-.45,.22*gap/h);
        rows.push_back(c);
    }
    void prepare(const Skeleton& sk,const Shape& s,const Matrix& inv){
        rows.clear();
        const auto& p=sk.points;
        auto segments=[&](int i){
            int a=sk.shoulders[i],b=sk.wrists[i];
            return std::array<Segment,3>{{{p[a],p[a+1],.052,2+3*i},
                {p[a+1],p[b],.049,3+3*i},{p[b],p[b+1],s.handRadius,4+3*i}}};
        };
        for(int i:{0,1})for(auto a:segments(i)){
            // Avoid artificial overlap at narrow shoulder sockets.
            pair(a,{p[0],p[1],std::min(.128,s.shoulder*.64),1},inv);
            pair(a,{p[2],p[2],p[2].radius},inv);
            for(int k:sk.hips){
                const int tag=k==sk.hips[0]?8:11;
                pair(a,{p[k],p[k+2],.093,tag},inv);
                pair(a,{p[k+2],p[k+4],.064,tag+1},inv);
                pair(a,{p[k],p[k],p[k].radius,14+(tag==11)},inv);
            }
            if(!i)for(auto b:segments(1))pair(a,b,inv);
        }
    }
    // Opposite legs only. Same-side segments share joints and must fold.
    void legs(const Skeleton& sk,const Matrix& inv,const double radii[2][3]){
        // The solver has two toe pads; use their midpoint for the
        // 1.x ankle-to-toe capsule so neither foot has a lateral bias.
        Point toes[2]{};
        auto chain=[&](int i){
            const int k=sk.hips[i];
            const auto& p=sk.points;
            toes[i].p=(p[k+6].p+p[k+8].p)*.5;
            for(int axis=0;axis<3;axis++){
                add(toes[i].J[axis],p[k+6].J[axis],.5);
                add(toes[i].J[axis],p[k+8].J[axis],.5);
            }
            return std::array<Segment,3>{{{p[k],p[k+2],radii[i][0],8+3*i},
                {p[k+2],p[k+4],radii[i][1],9+3*i},{p[k+4],toes[i],radii[i][2],10+3*i}}};
        };
        const auto left=chain(0),right=chain(1);
        for(auto a:left)for(auto b:right)pair(a,b,inv);
    }
    void solve(Row& v){
        for(auto& c:rows){
            double x=std::max(0.,c.lambda-(dot(c.jac,v)+c.bias)*c.rate);
            add(v,c.response,x-c.lambda);c.lambda=x;
        }
    }
    void record(){for(auto& c:rows)impulse+=c.lambda;}
};
} // namespace active
