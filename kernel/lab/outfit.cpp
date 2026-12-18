#include "outfit-surface.h"
#include <cstdint>
#include <iostream>
#include <set>
#include <string>

struct Contact {int a,b; V n; double depth;};
struct Edge {int a,b; double length;};
template<class T> void read(T& p){std::cin.read(reinterpret_cast<char*>(&p),sizeof(p));}
int main(int argc,char** argv){
    const bool stable=argc==3&&std::string(argv[1])=="--stable";
    if(argc!=1&&!stable)return 1;
    const double dt=stable?1/std::stod(argv[2]):0;
    if(stable&&!(dt>0&&dt<=1))return 1;
    std::ios::sync_with_stdio(false);
    std::cin.exceptions(std::ios::failbit|std::ios::badbit);
    int n,start,lower,nt,nb,frames;
    read(n);read(start);read(lower);read(nt);read(nb);read(frames);
    std::vector<V> p(n),normals(n),offset(n),result(n);
    std::vector<V> previous(n),skin(n);
    Surface body{p,normals,{},{}};
    std::set<std::pair<int,int>> unique;
    for(int i=0;i<nt;i++){
        Face f;read(f);
        if(i<nb)body.tris.push_back(f);
        else for(int j=0;j<3;j++)unique.insert(std::minmax(f[j],f[(j+1)%3]));
    }
    std::vector<Edge> edges;
    for(auto [a,b]:unique)edges.push_back({a,b,0});
    for(int frame=0;frame<frames;frame++){
        for(int i=0;i<n;i++){
            float v[6];read(v);
            p[i]={v[0],v[1],v[2]};normals[i]={v[3],v[4],v[5]};
        }
        body.refit();
        std::vector<Contact> contacts;
        std::vector<Hit> initial;
        size_t sampleId=0;
        auto sample=[&](int a,int b,V shift){
            Hit h=body.nearest((p[a]+p[b])*.5+shift);
            if(stable){
                if(sampleId==initial.size())initial.push_back(h);
                const auto& ref=initial[sampleId++];
                // A remote back face in a fold must not become a deep new
                // contact after moving an initially clear sample a fraction
                // of the distance needed to cross the surface.
                if(ref.gap>=.003&&h.gap<-.003&&ref.gap-h.gap>shift.length()+.001)return;
            }
            if(h.gap<.003)contacts.push_back({a,b,h.normal,(stable?.0025:.0015)-h.gap+h.normal.dot(shift)});
        };
        for(int i=start;i<n;i++){
            offset[i]=stable?V{}:offset[i]*.63;
            sample(i,i,{});
        }
        double stats[6]={};
        for(auto& e:edges){
            e.length=(p[e.a]-p[e.b]).length();
            sample(e.a,e.b,{});
            if(body.pierced(p[e.a],p[e.b]))stats[e.a<lower?0:1]++;
        }
        // Project unilateral constraints and spread corrections along the
        // animated cloth. Bound added deformation relative to current skin.
        for(int it=0;it<18;it++){
            if(it==6||it==12){
                sampleId=0;
                contacts.clear();
                for(int i=start;i<n;i++)sample(i,i,offset[i]);
                for(auto [a,b,l]:edges)sample(a,b,(offset[a]+offset[b])*.5);
            }
            for(auto [a,b,norm,d]:contacts){
                double gap=d-norm.dot(offset[a]+offset[b])*.5;
                if(gap>0){
                    V push=norm*(gap*(a==b?.42:.72));
                    offset[a]=offset[a]+push;offset[b]=offset[b]+push;
                }
            }
            for(auto [a,b,l]:edges){
                V delta=offset[a]-offset[b];
                if(sq(delta)<1e-14)continue;
                V u=p[a]-p[b]+delta;
                double d=u.length();
                V shift=delta*.016;
                if(d>1e-10)shift=shift+u*(.44*(1-std::clamp(d,.88*l,1.12*l)/d));
                offset[a]=offset[a]-shift;offset[b]=offset[b]+shift;
            }
            for(int i=start;i<n;i++){
                double mag=offset[i].length();
                if(mag>.032)offset[i]=offset[i]*(.032/mag);
            }
        }
        // Keep the contact targets independent of the last projected pose.
        // Smooth the displacement, not the moving skinned position.
        if(stable)for(int i=start;i<n;i++){
            V target=offset[i];
            double travel=(p[i]-skin[i]).length();
            double gain=1-std::exp(-std::min(60*dt,2.5*dt+285*travel));
            // Rate budget in m/s relative to the moving skin. Do not let
            // a changed nearest triangle kick an almost stationary seam.
            V delta=(target-previous[i])*gain;
            double budget=.012*dt+1.6*travel;
            if(frame)offset[i]=previous[i]+delta*std::min(1.,budget/std::max(1e-12,delta.length()));
            skin[i]=p[i];
            previous[i]=offset[i];
        }
        // Reconcile short edges disturbed by subsequent neighbouring contacts.
        for(int pass=0;pass<96;pass++){
            bool done=true;
            for(auto [a,b,l]:edges){
                if(sq(offset[a]-offset[b])<.016*l*l)continue;
                V u=p[a]-p[b]+offset[a]-offset[b];
                double d=u.length();
                double target=std::clamp(d,.87*l,1.13*l);
                if(d==target||d<1e-10)continue;
                if(std::abs(d-target)>.005*l)done=false;
                V delta=u*(.5*(1-target/d));
                offset[a]=offset[a]-delta;offset[b]=offset[b]+delta;
                for(int i:{a,b})if(sq(offset[i])>.032*.032)
                    offset[i]=offset[i]*(.032/offset[i].length());
            }
            if(done)break;
        }
        for(int i=start;i<n;i++){
            if(!std::isfinite(sq(offset[i])))return 2;
            stats[4]=std::max(stats[4],1000*offset[i].length());
            std::int16_t v[3];
            for(int j=0;j<3;j++)v[j]=std::lround(axis(offset[i],j)*1e6);
            result[i]=p[i]+V{v[0]*1e-6,v[1]*1e-6,v[2]*1e-6};
            std::cout.write(reinterpret_cast<char*>(v),sizeof(v));
        }
        for(auto [a,b,l]:edges){
            if(body.pierced(result[a],result[b]))stats[a<lower?2:3]++;
            if(l>.001)stats[5]=std::max(stats[5],std::abs((result[a]-result[b]).length()/l-1));
        }
        std::cout.write(reinterpret_cast<char*>(stats),sizeof(stats));
    }
}
