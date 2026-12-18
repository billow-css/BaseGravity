#pragma once
#include <set>
namespace active {
// Rest-space triangle patch. Query the moving torso chart again after slip.
// All coordinates are in metres; garment particles integrate in world space.
struct Garment {
    struct Node { V rest,p{},v{};bool edge;double mass=0,w=0; };
    struct Sample {
        std::array<int,3> ids;
        int n;
        V at(const std::vector<Node>& nodes)const{
            V p{};
            for(int k=0;k<n;k++)p=p+nodes[ids[k]].p;
            return p*(1./n);
        }
    };
    struct Face {V a,u,v,normal;double det;};
    struct Row3 {
        Sample sample;
        V axis;
        Row jac{},response{};
        double bias=0,soft=0,rate=0,lambda=0;
        bool contact=false;
    };
    struct Spring { int a,b;double rest;V axis{};double rate=0,bias=0,lambda=0,lower=0,upper=0; };
    std::vector<Node> nodes;
    std::vector<Sample> samples;
    std::vector<Spring> springs;
    std::vector<Face> faces;
    std::vector<Row3> rows;
    int side=1;
    bool contact=true,feedback=true;
    double weight=0;
    std::vector<double> brush;
    double load=0,depth=0,reaction=0,pressure=0,strain=0;
    static V local(const Cloth::Frame& f,V p){
        V d=p-f.origin;return {d.dot(f.x),d.dot(f.y),d.dot(f.z)};
    }
    static V rotate(const Cloth::Frame& f,V d){return f.x*d.x+f.y*d.y+f.z*d.z;}
    static Cloth::Frame frame(const Skeleton& sk){
        auto f=Cloth::frame(sk);f.origin=sk.points[1].p;return f;
    }
    // Outermost hit on the selected side of the torso. Fail explicitly
    // outside the chart instead of treating missing coverage as clearance.
    double distance(V p,V& normal)const{
        double best=-1e6;
        for(auto& t:faces){
            V d=p-t.a;
            double u=(d.x*t.v.y-d.y*t.v.x)/t.det;
            double v=(t.u.x*d.y-t.u.y*d.x)/t.det;
            if(u< -1e-7||v< -1e-7||u+v>1.0000001)continue;
            double z=side*(t.a.z+u*t.u.z+v*t.v.z);
            if(z>best){best=z;normal=t.normal;}
        }
        if(best< -1e5)invalidState("outside torso chart");
        return (side*p.z-best)*std::abs(normal.z);
    }
    template<class Input> void init(Input& in,const Skeleton& sk){
        auto f=frame(sk);
        int n,nt,nb;
        if(!(in>>side>>n>>nt>>nb)||std::abs(side)!=1||n<3||n>180||nt<1||nb<1)
            invalidState("patch header");
        for(int i=0;i<n;i++){
            V p;bool edge;
            if(!(in>>p>>edge))invalidState("patch vertex");
            nodes.push_back({p,f.origin+rotate(f,p),{},edge});
            samples.push_back({{i},1});
        }
        std::set<std::pair<int,int>> edges;
        for(int k=0;k<nt;k++){
            int a,b,c;
            if(!(in>>a>>b>>c)||std::min({a,b,c})<0||std::max({a,b,c})>=n)
                invalidState("patch triangle");
            double area=cross(nodes[b].rest-nodes[a].rest,nodes[c].rest-nodes[a].rest).length()*.5;
            for(int i:{a,b,c})nodes[i].mass+=area*.48/3;
            for(auto e:{std::minmax(a,b),std::minmax(b,c),std::minmax(c,a)})edges.insert(e);
            samples.push_back({{a,b,c},3});
        }
        for(auto [a,b]:edges){
            double l=(nodes[a].rest-nodes[b].rest).length();
            if(l<1e-6)invalidState("degenerate edge");
            springs.push_back({a,b,l});
            samples.push_back({{a,b},2});
        }
        for(auto& b:nodes){
            if(b.mass<1e-10)invalidState("degenerate area");
            b.w=1/b.mass;
            V d=b.rest-nodes[0].rest;
            brush.push_back(b.mass*std::exp(-d.dot(d)/(.022*.022*2)));
            weight+=brush.back();
        }
        for(int k=0;k<nb;k++){
            V a,b,c;
            if(!(in>>a>>b>>c))invalidState("body triangle");
            V u=b-a,v=c-a,norm=cross(u,v);
            if(std::abs(norm.z)>1e-10)
                faces.push_back({a,u,v,norm*((norm.z>0?side:-side)/norm.length()),norm.z});
        }
    }
    static constexpr double springK=1200,springD=.35,springSoft=1/(h*(springD+springK*h));
    void prepare(const Skeleton& sk,const Matrix& inv){
        auto f=frame(sk);
        rows.clear();
        auto bind=[&](Sample s,V at,V axis,double error,double k,double damping){
            Row3 r{s,axis};
            r.contact=k==0;
            r.bias=k?error*k/(damping+h*k):error/h;
            r.soft=k?1/(h*(damping+h*k)):0;
            r.jac[0]=-axis.x;r.jac[1]=-axis.y;r.jac[2]=-axis.z;
            for(int j:{3,4,5,20,21,22})r.jac[j]=-axis.dot(cross(sk.axes[j].dir,at-sk.axes[j].origin));
            double w=r.soft;
            for(int j=0;j<s.n;j++)w+=nodes[s.ids[j]].w/(s.n*s.n);
            if(feedback){
                for(int j=0;j<N;j++)r.response[j]=torsoDot(inv[j],r.jac);
                w+=torsoDot(r.jac,r.response);
            }
            r.rate=1/w;rows.push_back(r);
        };
        // The fitted patch follows its body without a separate gravity load.
        for(auto& e:springs){
            V d=nodes[e.a].p-nodes[e.b].p;
            double l=d.length();
            e.axis=d*(1/std::max(1e-10,l));
            e.rate=1/(nodes[e.a].w+nodes[e.b].w+springSoft);
            e.bias=(l-e.rest)*springK/(springD+springK*h);e.lambda=0;
            e.lower=(.86*e.rest-l)/h;
            e.upper=(1.14*e.rest-l)/h;
        }
        for(int i=0;i<(int)nodes.size();i++){
            auto& b=nodes[i];
            V at=f.origin+rotate(f,b.rest);
            // Elastic cut boundary; a weaker distributed lining keeps
            // the local rest shape after release without fixing vertices.
            for(V axis:{X,Y,Z})bind(samples[i],at,axis,axis.dot(b.p-at),b.edge?950:28,b.edge?1.5:.35);
        }
        if(contact)for(auto s:samples){
            V at=s.at(nodes),normal;
            double d=distance(local(f,at),normal);
            bind(s,at,rotate(f,normal),d-.0015,0,0);
        }
        V impulse=(f.z*side+f.x*(load>0?.35:0))*(load*h/weight);
        for(size_t i=0;i<nodes.size();i++)
            nodes[i].v=nodes[i].v+impulse*(brush[i]*nodes[i].w);
    }
    void solve(Row& v){
        for(auto& e:springs){
            auto& a=nodes[e.a];auto& b=nodes[e.b];
            double u=e.axis.dot(a.v-b.v);
            double dl=-(u+e.bias+e.lambda*springSoft)*e.rate;
            double w=a.w+b.w;
            dl=std::clamp(dl,(e.lower-u)/w,(e.upper-u)/w);
            e.lambda+=dl;
            a.v=a.v+e.axis*(a.w*dl);b.v=b.v-e.axis*(b.w*dl);
        }
        for(auto& r:rows){
            auto& s=r.sample;
            double u=torsoDot(r.jac,v);
            for(int j=0;j<s.n;j++)u+=nodes[s.ids[j]].v.dot(r.axis)/s.n;
            double dl=-(u+r.bias+r.soft*r.lambda)*r.rate;
            if(r.contact)dl=std::max(dl,-r.lambda);
            if(!dl)continue;
            r.lambda+=dl;
            for(int j=0;j<s.n;j++){
                auto& b=nodes[s.ids[j]];
                b.v=b.v+r.axis*(dl*b.w/s.n);
            }
            if(feedback)add(v,r.response,dl);
        }
        // The edge can rotate within a step. A purely axial speed bound
        // misses transverse motion on sub-millimetre seam triangles.
        constrain(1);
    }
    void constrain(int passes){
        for(int pass=0;pass<passes;pass++){
          double worst=0;
          for(auto& e:springs){
            auto& a=nodes[e.a];auto& b=nodes[e.b];
            V predicted=a.p-b.p+(a.v-b.v)*h;
            double l=predicted.length(),bound=std::clamp(l,.86*e.rest,1.14*e.rest);
            if(l==bound||l<1e-12)continue;
            worst=std::max(worst,std::abs(l-bound)/e.rest);
            V correction=predicted*((bound-l)/(l*h*(a.w+b.w)));
            a.v=a.v+correction*a.w;b.v=b.v-correction*b.w;
          }
          if(worst<.0005)break;
        }
    }
    void finish(const Skeleton& sk){
        // Propagate the residual across the full one-ring and its neighbours.
        // This internal impulse conserves linear momentum. Measure any
        // resulting contact residual on the integrated positions below.
        constrain(96);
        auto f=frame(sk);
        reaction=pressure=0;
        for(auto& r:rows){
            if(feedback)reaction-=r.axis.dot(f.z)*side*r.lambda/h;
            if(r.contact)pressure+=r.lambda/h;
        }
        for(auto& b:nodes)b.p=b.p+b.v*h;
        for(auto& e:springs){
            double l=(nodes[e.a].p-nodes[e.b].p).length();
            strain=std::max(strain,std::abs(l/e.rest-1));
        }
        for(auto s:samples){
            V n;
            depth=std::max(depth,-distance(local(f,s.at(nodes)),n));
        }
    }
};
}
