#include "flexible.h"
#include <iostream>
#include <iomanip>
using namespace lab;

// One planar chain per invocation. The importer retains depth and skin weights.
// K5 attachments supply reference curvature. Axial rows resist stretching.
int main(){
    int count,tail;
    if(!(std::cin>>count>>tail)||count<2||count>256)return 1;
    Flex f(1./240);
    std::vector<Vec> rest;
    for(int i=0;i<count;++i){
        double x,y,m;
        if(!(std::cin>>x>>y>>m)||!(m>0))return 2;
        f.add(m,{x,y});
        rest.push_back({x,y});
    }
    std::cout<<std::setprecision(12);
    for(int i=0;i<720;++i){
        Vec target;
        if(!(std::cin>>target.x>>target.y))return 3;
        f.start();
        for(int j=0;j<count;++j)f.load(j,{0,9.8*f.bodies[j].mass});
        f.link({0},{-1,rest[0]},{},20000,200);
        for(int j=1;j<count;++j){
            Vec delta=rest[j]+rest[j-1]*(-1);
            f.link({j},{j-1},delta,130,5);
            // Mass-normalized transverse recovery, reaction at the moving root.
            if(tail){
                double m=f.bodies[j].mass;
                f.link({j},{0},rest[j]+rest[0]*(-1),36*m,10*m);
            }
            Vec v=f.bodies[j].p+f.bodies[j-1].p*(-1);
            double l=std::hypot(v.x,v.y);
            if(l>1e-7)f.rows.push_back({{j},{j-1},v*(1/l),l-std::hypot(delta.x,delta.y),18000,50,-1});
        }
        if(i>=120&&i<360)f.link({count-1},{-1,target},{},220,9);
        if(!(f.advance(64)<1e-8))return 4;
        if(i%8==7){
            for(auto& b:f.bodies)std::cout<<b.p.x<<" "<<b.p.y<<" ";
            std::cout<<"\n";
        }
    }
}
