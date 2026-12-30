// Local joint references only. Use the same FK inversion as VMD playback,
// without advancing a world clip, root support, roll or gait state.
// The caller keeps the previous branch independently for each source.
API(r6Project) double* r6Project(int fresh){
    auto& a=world->a;
    Reader rd(83+N);
    int mask; double power,yaw;
    rd>>mask>>power>>yaw;
    V p[20];
    for(auto& v:p)rd>>v;
    VmdMotion fit;
    for(auto& h:fit.hints)rd>>h.pole>>h.side>>h.roll>>h.sole;
    if(fresh)fit.previous=a.q;
    else for(double& x:fit.previous)rd>>x;
    static Row t;
    t={};
    auto body=fit.basis(p[8]-p[16],p[1]-p[0]);
    auto chest=fit.basis(p[4]-p[12],p[2]-p[1]);
    fit.tilt(t,20,body,chest);
    fit.neckGoal(t,chest,p[3]-p[2],a.s);
    t[27]=yaw;
    const V center=p[1]+chest.y*(a.s.back-a.s.waistHeight);
    for(int i:{0,1}){
        fit.arm(t,i,chest,center,p+4+8*i,a.s);
        fit.leg(t,i,body,p+8+8*i,a.s,{});
    }
    for(int j=6;j<N;j++)t[j]=std::clamp(t[j],lo[joint(j)],hi[joint(j)]);
    return t.data();
}

// Four rows of 40 values. Upper and lower body use the same bounded
// motors, inertia and contacts. No second position constraint is added.
API(r6Mix) void r6Mix(int enabled){
    auto& a=world->a;
    a.localDrive=enabled!=0;
    if(!enabled)return;
    for(int j=6;j<N;j++){
        a.layer.angle[j]=input[j];
        a.layer.speed[j]=input[N+j];
        a.layer.weight[j]=input[2*N+j];
        a.passivePart[j]=input[3*N+j];
    }
}
API(r6Motor) double* r6Motor(){return world->a.motor.data();}

// A request belongs to this performance only. advance clears it when
// the exit ends, is cancelled or another clip takes over.
API(r6BalanceArms) void r6BalanceArms(){
    if(world->clip.started&&world->a.performing)world->a.balanceArms=true;
}
// Take over the solved body, without constructing a VmdExit or changing
// generalized positions, velocities, impulses or foot contacts.
API(r6Recoil) int r6Recoil(int cancel){
    auto& a=world->a;
    if(cancel){
        a.recoil={};a.armShift={};a.assist={};return 1;
    }
    const auto hit=world->contacts.impact;
    if(!world->clip.started||!a.performing||std::hypot(hit.x,hit.z)<.001)return 0;
    world->clip.started=a.performing=world->release.active=false;
    auto& r=a.recoil;
    r={};r.active=true;
    r.normal=ground(hit)*(1/ground(hit).length());
    double incoming=ground(hit).length()/a.now.mass;
    for(const auto& p:a.now.points)incoming-=p.velocity(a.v).dot(r.normal)*p.mass/a.now.mass;
    // Anticipate the separation at first contact even if the torso
    // is still closing. Only the stance planner reads this speed.
    r.speed=std::clamp((.23+.66*world->contacts.restitution)*incoming,0.,1.16);
    r.heading=std::atan2(-r.normal.x,-r.normal.z);
    a.motion.balance.engaged=a.motion.balance.guided=true;
    return 1;
}
API(r6Support) double* r6Support(){
    static double data[13];
    const auto& a=world->a;
    if(!a.recoil.active)return nullptr;
    const auto& b=a.planner.state;
    int j=0;
    for(const V& p:{a.now.pose[6],a.now.pose[14],b.velocity})
        for(double x:{p.x,p.y,p.z})data[j++]=x;
    data[j++]=a.motion.swing;data[j++]=a.motion.last;
    data[j++]=b.margin;data[j++]=a.recoil.speed;
    return data;
}
API(r6ExitWeight) double r6ExitWeight(int j){
    const auto& exit=world->release;
    return exit.active&&j>=6&&j<N?exit.weight[j]:0.;
}

API(r6Surface) void r6Surface(double e){world->contacts.restitution=std::clamp(e,0.,1.);}
API(r6Impact) double* r6Impact(){
    static double data[3];
    const auto v=world->contacts.impact;
    data[0]=v.x;data[1]=v.y;data[2]=v.z;
    return data;
}
