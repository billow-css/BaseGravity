#pragma once
#include "../../../engine/physics/world/vector3.h"
#include <algorithm>
#include <array>
#include <vector>

using Face=std::array<int,3>;
inline V cross3(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
inline double sq(V a){return a.dot(a);}
inline double axis(V a,int k){return k==0?a.x:k==1?a.y:a.z;}
struct Box {
    V lo{1e10,1e10,1e10},hi{-1e10,-1e10,-1e10};
    void include(V p){
        lo={std::min(lo.x,p.x),std::min(lo.y,p.y),std::min(lo.z,p.z)};
        hi={std::max(hi.x,p.x),std::max(hi.y,p.y),std::max(hi.z,p.z)};
    }
    double distance(V p)const{
        return sq({std::max({lo.x-p.x,p.x-hi.x,0.}),std::max({lo.y-p.y,p.y-hi.y,0.}),
                   std::max({lo.z-p.z,p.z-hi.z,0.})});
    }
};
struct Hit {
    double d2=.045*.045,gap=1;
    V normal{};
};
struct Surface {
    struct Node {Box box;int first,last,left=-1,right=-1;};
    const std::vector<V>& p;
    const std::vector<V>& normals;
    std::vector<Face> tris;
    std::vector<Node> tree;
    int build(int first,int last){
        int i=tree.size();
        tree.push_back({{},first,last});
        if(last-first>6){
            Box box;
            for(int j=first;j<last;j++)for(int v:tris[j])box.include(p[v]);
            V ext=box.hi-box.lo;
            int k=ext.y>ext.x?1:0;
            if(ext.z>axis(ext,k))k=2;
            auto center=[&](Face f){return axis(p[f[0]]+p[f[1]]+p[f[2]],k);};
            int mid=(first+last)/2;
            std::nth_element(tris.begin()+first,tris.begin()+mid,tris.begin()+last,
                             [&](Face a,Face b){return center(a)<center(b);});
            tree[i].left=build(first,mid);
            tree[i].right=build(mid,last);
        }
        return i;
    }
    void refit(){
        if(tree.empty())build(0,tris.size());
        for(auto it=tree.rbegin();it!=tree.rend();++it){
            it->box={};
            if(it->left<0){
                for(int j=it->first;j<it->last;j++)for(int v:tris[j])it->box.include(p[v]);
            }else for(int child:{it->left,it->right}){
                it->box.include(tree[child].box.lo);it->box.include(tree[child].box.hi);
            }
        }
    }
    void probe(V x,Face f,Hit& h)const{
        auto [i,j,k]=f;
        V a=p[i],u=p[j]-a,v=p[k]-a,r=x-a,n=cross3(u,v);
        double den=sq(n);
        if(den<1e-22||r.dot(n)*r.dot(n)>h.d2*den)return;
        double s=cross3(r,v).dot(n)/den,t=cross3(u,r).dot(n)/den;
        if(s<0||t<0||s+t>1){
            auto param=[](V d,V e){return std::clamp(d.dot(e)/sq(e),0.,1.);};
            s=param(r,u);t=0;
            double b=param(r,v);
            if(sq(r-v*b)<sq(r-u*s)){s=0;t=b;}
            double c=param(r-u,v-u);
            if(sq(r-u-(v-u)*c)<sq(r-u*s-v*t)){s=1-c;t=c;}
        }
        V d=r-u*s-v*t;
        if(sq(d)>=h.d2)return;
        V hint=normals[i]*(1-s-t)+normals[j]*s+normals[k]*t;
        n=n*((hint.dot(n)<0?-1:1)/std::sqrt(den));
        // At shared edges use a continuous normal for the sign test.
        if(std::min({s,t,1-s-t})<1e-7&&sq(hint)>.01)n=hint*(1/hint.length());
        h={sq(d),n.dot(d),n};
    }
    void visit(int i,V x,Hit& h)const{
        auto& node=tree[i];
        if(node.left<0){
            for(int j=node.first;j<node.last;j++)probe(x,tris[j],h);
            return;
        }
        int a=node.left,b=node.right;
        double da=tree[a].box.distance(x),db=tree[b].box.distance(x);
        if(db<da){std::swap(a,b);std::swap(da,db);}
        if(da<h.d2)visit(a,x,h);
        if(db<h.d2)visit(b,x,h);
    }
    Hit nearest(V x)const{
        Hit h;visit(0,x,h);return h;
    }
    // Independent audit: count cloth edges that pierce any body face.
    bool pierced(V x,V y,int i=0)const{
        auto& node=tree[i];
        for(int k=0;k<3;k++){
            double a=axis(x,k),b=axis(y,k);
            if(std::min(a,b)>axis(node.box.hi,k)||std::max(a,b)<axis(node.box.lo,k))return false;
        }
        if(node.left>=0)return pierced(x,y,node.left)||pierced(x,y,node.right);
        for(int j=node.first;j<node.last;j++){
            auto [a,b,c]=tris[j];
            V u=p[b]-p[a],v=p[c]-p[a],r=x-p[a],d=y-x,w=cross3(d,v);
            double det=u.dot(w);
            if(std::abs(det)<1e-15)continue;
            double s=r.dot(w)/det;
            if(s<0||s>1)continue;
            V q=cross3(r,u);
            double t=d.dot(q)/det,z=v.dot(q)/det;
            if(t>=0&&s+t<=1&&z>0&&z<1)return true;
        }
        return false;
    }
};
