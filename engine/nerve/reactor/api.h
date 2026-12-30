// Private reactor extension. Query after advance; each actor owns its memory.
API(r3Limits) void r3Limits(double nm,double watts,double motorW,double friction){
    auto& a=world->a;
    a.assistNm=nm;a.assistW=watts;a.motorW=motorW;
    world->contacts.friction=friction;
}
// Sample the actual contact-driven step. Negative means no walking swing.
API(r3Phase) double r3Phase(){
    const auto& m=world->a.motion;
    if(m.swing<0||!m.balance.stepping||m.recoveryFoot>=0)return -1;
    return m.swing*2+m.phase;
}
API(r3Stride) void r3Stride(double pitch,double roll,double left,double right,
                           double duration,double lift,double stride,int leg,double knee,double elbow,double twist,
                           double pace,double travelSpeed,double hipTwist,int running){
    auto& a=world->a;
    a.runRequested=running!=0;a.runMix=pace;a.travelSpeed=travelSpeed;a.hipTwist=hipTwist;
    a.stridePitch=pitch;a.strideRoll=roll;
    a.armSwing[0]=left;a.armSwing[1]=right;
    a.durationScale=duration;a.liftScale=lift;a.strideScale=stride;
    a.frameLeg=leg;a.frameKnee=knee;a.frameElbow=elbow;a.frameTwist=twist;
}
API(r3Bar) int r3Bar(int side,double low,double high,double y,double z,double radius,
                      double force,double squeeze,double friction){
    if(!world||side<0||side>1)return 0;
    auto& c=world->contacts.hands[side];
    if(force<=0){c.release();return 1;}
    const auto& s=world->a.now;
    const auto& p=s.points[s.wrists[side]+1];
    if(c.held||p.p.x<low||p.p.x>high||std::hypot(p.p.y-y,p.p.z-z)>radius+p.radius+.005)return 0;
    c.anchor=p.p;c.left=low;c.right=high;c.force=force;c.squeeze=squeeze;
    c.mu=friction;c.held=true;c.broken=false;c.gap=0;
    return 1;
}
API(r3Read) double* r3Read(){
    static double data[47];
    int n=0;
    const auto& a=world->a;auto& c=world->contacts;
    auto put=[&](V v){data[n++]=v.x;data[n++]=v.y;data[n++]=v.z;};
    data[n++]=a.now.mass;data[n++]=a.driveNm;data[n++]=a.drivePower;
    data[n++]=a.driveJ;data[n++]=a.auxNm;data[n++]=a.auxPower;data[n++]=a.auxJ;
    data[n++]=a.scene?c.normalN:0;data[n++]=a.scene?c.tangentN:0;
    double floor=0;for(auto x:a.load)floor+=x;
    data[n++]=floor;put(a.now.center);
    for(int i:{0,1}){
        const auto& g=c.hands[i];
        data[n++]=g.held;data[n++]=g.broken;data[n++]=g.gap;
        put(g.reaction);put(a.now.points[a.now.wrists[i]+1].p);
    }
    data[n++]=a.load[0];data[n++]=a.load[1];
    for(int j:{20,21,22})data[n++]=a.q[j];
    double armN=0;
    for(const auto& row:a.arms.rows)if(row.pair/16<8)armN+=row.lambda/h;
    data[n++]=armN;
    data[n++]=std::max(std::abs(a.motor[11]),std::abs(a.motor[18]));
    data[n++]=r3Phase();
    for(int i:{0,1}){
        double gap=1;
        for(const auto& b:a.now.points)if(b.group==i)gap=std::min(gap,b.p.y-b.radius);
        data[n++]=gap;
    }
    data[n++]=a.q[3];
    data[n++]=std::atan2(a.now.chest.z.x,a.now.chest.z.z);
    data[n++]=a.slipMomentum;
    data[n++]=a.footImpulse;data[n++]=a.load[4];data[n++]=a.load[5];
    return data;
}
API(r3Seat) void r3Seat(double lean,double nod,double turn,double roll,double yaw){
    auto& a=world->a;
    a.seatLean=lean;a.seatNod=nod;a.seatTurn=turn;
    a.seatRoll=roll;a.seatYaw=yaw;
}
API(r4Begin) void r4Begin(int flight){world->a.guide.reset(flight!=0);}
API(r4Key) void r4Key(int j,double x,double speed,double cap,double soft,double w){
    auto& g=world->a.guide;
    if(j<0||j>=N+6||g.count>=N+6||g.row[j].weight||w<=0)return;
    g.active[g.count++]=j;
    auto& r=g.row[j];
    r.aim=x;r.speed=speed;r.bound=h*cap*w;r.soft=soft/w;r.weight=w;
}
API(r4State) double* r4State(){
    static double data[2*N+13];
    auto& a=world->a;const auto& g=a.guide;
    int n=0;
    for(double x:a.q)data[n++]=x;
    for(double x:a.v)data[n++]=x;
    for(double x:{g.force,g.moment,g.palmForce,g.load[0],g.load[1],
        a.s.leg()+a.s.ankle,a.s.back,a.s.upper+a.s.lower,a.s.handRadius,a.s.shoulder,a.s.thigh,a.s.shin,double(g.both)})
        data[n++]=x;
    return data;
}

// Renew for each advance. No external force or change to root velocity.
// 6 prepares the bent-elbow start. Mode 5 needs targets via r5Catch.
API(r5Lean) void r5Lean(int enabled){
    if(world)world->a.forwardLean=enabled==6?6:std::clamp(enabled,0,4);
}
// Parameter settled selects the motor regime. Positive requests settling,
// zero uses the catch reserve, -2 requests sustained unassisted drive. Only that mode uses rightSide.
API(r5Catch) void r5Catch(double hip,double knee,double ankle,double backHip,double backKnee,double backAnkle,double spine,double arm,double side,double twist,double split,double bank,double rearBank,double settled,double rightSide){
    auto& a=world->a;
    a.forwardLean=5;
    a.catchPose={hip,knee,ankle,backHip,backKnee,backAnkle,spine,arm,side,twist,split,bank,rearBank,settled,settled==-2?rightSide:0.};
}
