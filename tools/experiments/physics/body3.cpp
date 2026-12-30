// K6.2: gravity-compensated, compliant foot fixture. Only the driven
// endpoint and foot supports can exchange momentum with the world.
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <vector>

#include "../../../engine/physics/world/vector3.h"
struct Node {V rest,p,v;double m;};
struct Edge {
    int a,b;
    double k,c,axial;
    V offset,axis,j;
    double gap=0,impulse=0;
};
constexpr double dt=1./240;
struct Body3 {
    std::vector<Node> nodes;
    std::vector<Edge> edges;
    V external;
    V momentum()const{
        V sum;
        for(auto& q:nodes)sum=sum+q.v*q.m;
        return sum;
    }
    void add(int a,int b,double k,double c,double axial,V rest){
        V delta=nodes[a].p-nodes[b].p;
        double length=delta.length();
        edges.push_back({a,b,k,c,axial,delta-rest,length>1e-10?delta*(1/length):V{}, {},
                         length-rest.length(),0});
    }
    void solve(Edge& e){
        auto& a=nodes[e.a];auto& b=nodes[e.b];
        double w=1/a.m+(e.b?1/b.m:0);
        auto apply=[&](V j){
            a.v=a.v+j*(1/a.m);
            if(e.b)b.v=b.v-j*(1/b.m);
            else external=external+j;
        };
        // Implicit vector spring plus one linearized bone length row.
        double h=e.c+dt*e.k;
        V free=a.v-b.v-e.j*w;
        V next=(e.offset*e.k+free*h)*(-dt/(1+dt*h*w));
        apply(next-e.j);
        e.j=next;
        if(e.axial>0){
            double d=80+dt*e.axial;
            double speed=(a.v-b.v).dot(e.axis)-e.impulse*w;
            double j=-dt*(e.axial*e.gap+d*speed)/(1+dt*d*w);
            apply(e.axis*(j-e.impulse));
            e.impulse=j;
        }
    }
};
int main(){
    int n,m,grab;
    if(!(std::cin>>n>>m>>grab)||n<1||n>512||m<1||m>4096||grab<1||grab>n)return 1;
    Body3 s;
    s.nodes.resize(n+1);
    for(int i=1;i<=n;i++){
        auto& q=s.nodes[i];
        if(!(std::cin>>q.rest>>q.m)||!(q.m>0))return 2;
        q.p=q.rest;
    }
    struct Link {int a,b;double k,c,axial;bool foot;};
    std::vector<Link> links(m);
    for(auto& l:links)
        if(!(std::cin>>l.a>>l.b>>l.k>>l.c>>l.axial>>l.foot)||l.a<1||l.a>n||l.b<0||l.b>n||l.a==l.b)return 3;
    std::cout<<std::setprecision(12);
    double residual=0,stretch=0,late=0,foot=0;
    for(int i=0;i<720;++i){
        V target;
        if(!(std::cin>>target))return 4;
        V before=s.momentum();
        s.external={};
        s.edges.clear();
        for(auto& l:links)s.add(l.a,l.b,l.k,l.c,l.axial,s.nodes[l.a].rest-s.nodes[l.b].rest);
        if(i>=120&&i<360)s.add(grab,0,320,14,0,target);
        for(int k=0;k<48;k++)for(auto& e:s.edges)s.solve(e);
        double err=(s.momentum()-before-s.external).length();
        if(!(err<1e-8))return 5;
        residual=std::max(residual,err);
        for(int j=1;j<=n;j++){
            auto& q=s.nodes[j];
            q.p=q.p+q.v*dt;
            if(i>=660)late=std::max(late,q.v.length());
            if(i%8==7)std::cout<<q.p.x<<" "<<q.p.y<<" "<<q.p.z<<" ";
        }
        V support;
        for(int row=0;row<m;row++){
            auto& l=links[row];
            auto& a=s.nodes[l.a];auto& b=s.nodes[l.b];
            if(l.axial>0)stretch=std::max(stretch,std::abs((a.p-b.p).length()-(a.rest-b.rest).length()));
            if(l.foot)support=support+s.edges[row].j;
        }
        foot=std::max(foot,support.length()/dt);
        if(i%8==7)std::cout<<"\n";
    }
    std::cout<<residual<<" "<<stretch<<" "<<late<<" "<<foot<<"\n";
}
