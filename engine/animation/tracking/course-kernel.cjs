// Compile the stepped terrain solver in isolation from the shared world sources.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const high=process.argv.includes('--high');
const track=high?require('./high.json'):require('./course.json');
const names=Array.from({length:track.steps},(_,i)=>'y'+i);
const src=path.resolve(__dirname,'../../physics/world');
const out=fs.mkdtempSync(path.join(os.tmpdir(),'bg-steps-'));
const file=k=>path.join(out,k);
function edit(name,changes){
 let text=fs.readFileSync(path.join(src,name),'utf8');
 for(const [a,b] of changes){
  if(text.split(a).length!==2)throw Error('Unexpected kernel fragment: '+a);
  text=text.replace(a,()=>b)
 }
 fs.writeFileSync(file(name),text)
}
const terrain=`
constexpr double startZ=${track.first},pitchZ=${track.width},stepY=${track.rise};
constexpr int risers=${track.steps};
double levels[risers]={${Array.from({length:track.steps},(_,k)=>(k+1)*track.rise).join(',')}};
extern "C" __attribute__((export_name("setTreads")))
void setTreads(${names.map(n=>'double '+n).join(',')}){
    double y[]={${names.join(',')}};
    for(int i=0;i<risers;i++){
        double rise=y[i]-(i?y[i-1]:0);
        if(!(rise>=.065 && rise<=.155))return;
    }
    for(int i=0;i<risers;i++)levels[i]=y[i];
}
double floorY(V p){
    if(std::abs(p.x)>${track.half}||p.z<startZ||p.z>=${track.edge})return 0;
    return levels[std::min(risers-1,int((p.z-startZ)/pitchZ))];
}
struct Riser {
    const Point* p;Row impulse;double rate,bias,lambda=0;
    Riser(const Point& b,const Matrix& inv,double gap):p(&b){
        for(int j=0;j<N;j++)impulse[j]=dot(inv[j],b.J[2]);
        rate=1/(dot(impulse,b.J[2])+.002);
        bias=gap>=0?gap/h:std::max(-.72,.21*gap/h);
    }
    void solve(Row& v){
        double next=std::max(0.,lambda+rate*(dot(p->J[2],v)-bias-.002*lambda));
        add(v,impulse,lambda-next);lambda=next;
    }
};
`;
try{
 for(const k of fs.readdirSync(src))if(k.endsWith('.h')||k==='world.cpp')fs.copyFileSync(path.join(src,k),file(k));
 edit('articulated.h',[
  ['struct Contact {',terrain+'struct Contact {'],
  ['double gap=b.p.y-b.radius;', 'double gap=b.p.y-b.radius-floorY(b.p);'],
  ['for(auto& b:now.points)if(b.p.y-b.radius<.035)contacts.emplace_back(b,inv,int(&b-now.points.data()));',`
        std::vector<Riser> front;
        for(auto& b:now.points){
            if(b.p.y-b.radius-floorY(b.p)<.035)contacts.emplace_back(b,inv,int(&b-now.points.data()));
            if(std::abs(b.p.x)>${track.half})continue;
            for(int i=0;i<risers;i++){
                const double dz=startZ+i*pitchZ-b.p.z;
                if(dz<0||dz>b.radius+.04)continue;
                const double dy=std::max(0.,b.p.y-levels[i]);
                if(dy<b.radius)front.emplace_back(b,inv,dz-std::sqrt(b.radius*b.radius-dy*dy));
            }
        }`],
  ['if(scene)scene->solve(v);','for(auto& c:front)c.solve(v);\n            if(scene)scene->solve(v);'],
  ['point(pose[3],4,.125,7','point(pose[3],4,.245,7']
 ]);
 edit('vmd-motion.h',[
  ['const double lift=p[10+8*i].y+.94*a.s.leg();','const double lift=p[10+8*i].y+.94*a.s.leg()-floorY(home+spin(p[10+8*i],Y,heading));'],
  ['t[5]=std::atan2(body.y.dot(hips.z),body.y.dot(hips.y));','t[5]=angle[5]+wrap(std::atan2(body.y.dot(hips.z),body.y.dot(hips.y))-angle[5]);'],
  ['j<3?2.8:j<6?4.8:arm?8.:9.','j<3?6.8:j<6?17.:arm?13.:15.']
 ]);
 edit('vmd-servo.h',[
  ['const double gap=p.p.y-p.radius;', 'const double gap=p.p.y-p.radius-floorY(p.p);'],
  ['j==3?185:420','j==3?320:950'],
  ['mass*350','mass*520'],['mass*46','mass*54']
 ]);
 const zig=process.env.ZIG||'zig';
 const dist=path.resolve(__dirname,'../../../dist/nerve');
 fs.mkdirSync(dist,{recursive:true});
 const cache=process.env.ZIG_GLOBAL_CACHE_DIR||path.join(dist,'cache');
 require('node:child_process').execFileSync(zig,['c++','-target','wasm32-wasi','-mexec-model=reactor','-std=c++17','-msimd128','-O3','-ffp-contract=off','-DNDEBUG','-Wl,-z,stack-size=1048576','-fno-exceptions','-Wl,--strip-all','world.cpp','-o','world.wasm'],
 {cwd:out,env:{...process.env,ZIG_GLOBAL_CACHE_DIR:cache},stdio:'inherit'});
 const bytes=fs.readFileSync(file('world.wasm'));new WebAssembly.Module(bytes);
 fs.writeFileSync(path.join(dist,high?'high.wasm':'course.wasm'),bytes)
}finally{fs.rmSync(out,{recursive:true,force:true})}
