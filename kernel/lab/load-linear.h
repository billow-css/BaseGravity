#pragma once
#include <array>
#include <vector>
#include <cmath>
#include <algorithm>
#include <stdexcept>

// Small, bounded linear programs for one fixed contact mode. Coordinates
// are nonnegative. Expressions are affine in normalized forces and torques.
namespace transfer {
constexpr int width=128;
using Values=std::array<double,width>;
struct Expr {
    double base=0;
    Values c{};
    Expr(double b=0):base(b){}
    double at(const Values& x)const{
        double s=base;
        for(int i=0;i<width;i++)s+=c[i]*x[i];
        return s;
    }
    void plus(const Expr& e,double k){
        if(!k)return;
        base+=k*e.base;
        for(int i=0;i<width;i++)c[i]+=k*e.c[i];
    }
    Expr operator*(double k)const{Expr r;r.plus(*this,k);return r;}
    Expr operator+(const Expr& b)const{Expr r=*this;r.plus(b,1);return r;}
    Expr operator-(const Expr& b)const{Expr r=*this;r.plus(b,-1);return r;}
};
enum Result { Feasible,Impossible,Unknown };
struct Problem {
    int size=0;
    std::vector<Expr> rows;
    Expr variable(double scale=1,double offset=0){
        if(size>=width)throw std::length_error("support problem too large");
        Expr v(offset);v.c[size++]=scale;return v;
    }
    void below(Expr v,double upper){v.base-=upper;rows.push_back(v);}
    void range(const Expr& v,double lo,double hi){
        below(v,hi);below(v*(-1),-lo);
    }
    void equal(const Expr& v,double value,double tolerance=0){range(v,value-tolerance,value+tolerance);}
};

// Dictionary form: each basic variable equals the last column minus
// the row times the nonbasic variables. Phase I uses one temporary
// variable. Reprice a feasible basis for additional objectives.
class Basis {
    static constexpr double eps=1e-9;
    const Problem& p;
    int n,m,rhs;
    std::vector<int> basic,free;
    std::vector<std::array<double,width+2>> tab;
    bool valid=true,ready=false;
    void pivot(int r,int k){
        const double inv=1./tab[r][k];
        auto& a=tab[r];
        for(int j=0;j<=rhs;j++)a[j]*=inv;
        a[k]=inv;
        for(int i=0;i<=m;i++)if(i!=r){
            auto& b=tab[i];
            double f=b[k];
            if(!f)continue;
            for(int j=0;j<=rhs;j++)b[j]-=f*a[j];
            b[k]=-f*inv;
        }
        std::swap(basic[r],free[k]);
        pivots++;
    }
    bool improve(bool phaseOne){
        for(;pivots<1600;){
            int k=-1,r=-1;
            for(int j=0;j<rhs;j++){
                if(!phaseOne&&free[j]<0)continue;
                if(tab[m][j]>=-eps)continue;
                if(k<0||tab[m][j]<tab[m][k]-eps||
                  (std::abs(tab[m][j]-tab[m][k])<=eps&&free[j]<free[k]))k=j;
            }
            if(k<0)return true;
            // Harris ratio test. Avoid a tiny pivot when several
            // nearly coincident contact limits are active together.
            double ratio=1e100;
            for(int i=0;i<m;i++)if(tab[i][k]>eps)
                ratio=std::min(ratio,(std::max(0.,tab[i][rhs])+1e-10)/tab[i][k]);
            for(int i=0;i<m;i++){
                if(tab[i][k]<=eps||tab[i][rhs]>ratio*tab[i][k])continue;
                if(r<0||tab[i][k]>tab[r][k]+eps||
                   (std::abs(tab[i][k]-tab[r][k])<eps&&basic[i]<basic[r]))r=i;
            }
            if(r<0)return false;
            pivot(r,k);
        }
        return false;
    }
    Result initialize(){
        int r=-1;
        for(int i=0;i<m;i++)if(tab[i][rhs]<-eps&&(r<0||tab[i][rhs]<tab[r][rhs]))r=i;
        if(r>=0){
            tab[m][n]=1;
            pivot(r,n);
            if(!improve(true)||!std::isfinite(tab[m][rhs]))return Unknown;
            if(tab[m][rhs]<-1e-7)return Impossible;
            for(int i=0;i<m;i++)if(basic[i]<0){
                int k=0;
                for(int j=1;j<rhs;j++)if(std::abs(tab[i][j])>std::abs(tab[i][k]))k=j;
                if(std::abs(tab[i][k])>eps)pivot(i,k);
            }
        }
        ready=true;
        return Feasible;
    }
public:
    int pivots=0;
    explicit Basis(const Problem& src):p(src),n(p.size),m(p.rows.size()),rhs(n+1),
        basic(m),free(rhs),tab(m+1){
        for(int j=0;j<n;j++)free[j]=j;
        free[n]=-1;
        for(int i=0;i<m;i++){
            const auto& row=p.rows[i];
            double scale=std::max(1e-6,std::abs(row.base));
            valid&=std::isfinite(row.base);
            for(int j=0;j<n;j++){
                valid&=std::isfinite(row.c[j]);
                scale=std::max(scale,std::abs(row.c[j]));
            }
            basic[i]=n+i;
            for(int j=0;j<n;j++)tab[i][j]=row.c[j]/scale;
            tab[i][n]=-1;tab[i][rhs]=-row.base/scale;
        }
    }
    Result maximize(const Expr& obj,Values& x){
        if(!valid)return Unknown;
        if(!ready){
            auto status=initialize();
            if(status!=Feasible){valid=false;return status;}
        }
        double scale=1;
        for(double c:obj.c)scale=std::max(scale,std::abs(c));
        auto cost=[&](int k){return k<0||k>=n?0.:obj.c[k]/scale;};
        for(int j=0;j<rhs;j++)tab[m][j]=-cost(free[j]);
        tab[m][rhs]=0;
        for(int i=0;i<m;i++){
            double k=cost(basic[i]);
            if(k)for(int j=0;j<=rhs;j++)tab[m][j]+=k*tab[i][j];
        }
        if(!improve(false))return Unknown;
        x={};
        for(int i=0;i<m;i++)if(basic[i]>=0&&basic[i]<n)x[basic[i]]=tab[i][rhs];
        for(double v:x)if(!std::isfinite(v)||v< -1e-6)return Unknown;
        for(const auto& row:p.rows){
            const double error=row.at(x);
            if(!std::isfinite(error)||error>1e-5)return Unknown;
        }
        return Feasible;
    }
    // Conditional gradient descent with exact line search on a sum
    // of squared affine terms. Every iterate remains feasible.
    void smooth(const std::vector<Expr>& terms,Values& x){
        for(int it=0;it<6;it++){
            Expr negative;
            for(const auto& t:terms)negative.plus(t,-t.at(x));
            Values vertex;
            if(maximize(negative,vertex)!=Feasible)return;
            double den=0,gap=0;
            for(const auto& t:terms){
                const double y=t.at(x),d=t.at(vertex)-y;
                den+=d*d;gap-=y*d;
            }
            if(gap<1e-8||den<1e-14)return;
            const double u=std::min(1.,gap/den);
            for(int j=0;j<n;j++)x[j]+=u*(vertex[j]-x[j]);
        }
    }
};
}
