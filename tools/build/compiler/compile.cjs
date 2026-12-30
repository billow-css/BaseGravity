/* AOT compiler for the synchronous solver subset. Each function becomes
   a real WebAssembly function with externref parameters (closure, argv).
   Only captured bindings need storage outside Wasm locals. */
const fs=require('fs'),{code,parse}=require('./source.cjs');
const src=code+'\nreturn {rig,makeBall,hybridSurface,makeCarry,collisionMesh,contactPlanes};';
const root={type:'FunctionExpression',params:[],body:parse(src)};
const u=n=>n<128?[n]:[(n&127)|128,...u(n>>>7)];
const si=n=>n<64?[n]:[(n&127)|128,...si(n>>>7)];
const vec=a=>[...u(a.length),...a.flat()];
const bytes=a=>[...u(a.length),...a];
const str=s=>bytes(Buffer.from(s));
const sec=(id,a)=>[id,...bytes(a)];
const R=111,I=127,D=124,V=64;
const types=[],imports=[],literal=[],funcs=[],globals=new Set(),names=[];
const captured=new Set(),pool=new Map();
const type=(args,out=R)=>{
 const sig=[96,...bytes(args),...bytes(out?[out]:[])];
 const ix=types.findIndex(x=>x.join()==sig.join());
 if(ix>=0)return ix;types.push(sig);return types.length-1
};
const fnType=type([R,R]);
const addImport=(k,args,out=R)=>{imports.push({k,t:type(args,out)})};
const refs=n=>Array(n).fill(R);
for(const k of ['constant'])addImport(k,[I]);
for(const k of ['getSlot'])addImport(k,[R,I]);
for(const k of ['setSlot'])addImport(k,[R,I,R]);
addImport('bind',[I,R]);addImport('box',[D]);addImport('number',[R],D);
addImport('flag',[I]);addImport('truth',[R],I);addImport('empty',[R],I);
for(const [n,keys] of [[0,'missing object array'],[1,'clone getGlobal env next iter keys type regex negate fail'],[2,'get add pow mod eq ne lt le gt ge and or shl shr append extend copy rest construct'],[3,'set getter invoke']]){
 for(const k of keys.split(' '))addImport(k,refs(n))
}
for(let n=0;n<=15;n++)addImport('call'+n,refs(n+2));
const ops={'+':'add','**':'pow','%':'mod','===':'eq','!==':'ne','<':'lt','>':'gt','<=':'le','>=':'ge','|':'or','&':'and','<<':'shl','>>':'shr'};
function compile(fn,parent,outerEnv){
 const id=funcs.length;funcs.push(null);names.push(fn.id?.name||'@'+fn.start);
 const b=[],emit=(...parts)=>{for(const x of parts)Array.isArray(x)?b.push(...x):b.push(x)};
 const index=n=>emit(65,si(n));
 const get=i=>emit(32,u(i)),set=i=>emit(33,u(i)),tee=i=>emit(34,u(i));
 function call(k){const i=imports.findIndex(a=>a.k===k);if(i<0)throw Error(k);emit(16,u(i))}
 function lit(x){
  if(x===undefined)return call('missing');
  if(!pool.has(x)){pool.set(x,literal.length);literal.push(x)}
  index(pool.get(x));call('constant')
 }
 let nlocals=2,scope=parent,env={scope:outerEnv,slot:0},depth=0,loop=null,optional=null;
 const tmp=()=>nlocals++;
 function open(op=2,t=V){emit(op,t);return ++depth}
 function end(){emit(11);depth--}
 const br=(label,op=12)=>emit(op,u(depth-label));
 const fail=n=>{throw Error(n.type+' '+src.slice(n.start,n.end).slice(0,140))};
 function block(defs,body){
  const prev=scope,old=env;
  scope={parent:scope,vars:new Map(),id};
  let count=0;
  function def(n){
   if(!n)return;
   if(n.type==='Identifier'){
    const cap=captured.has(n);
    scope.vars.set(n.name,{node:n,scope,cap,slot:cap?++count:tmp()})
   }else if(n.type==='ObjectPattern')n.properties.forEach(p=>def(p.value));
   else if(n.type==='ArrayPattern')n.elements.forEach(def);
   else if(n.type==='AssignmentPattern')def(n.left);
   else if(n.type==='RestElement')def(n.argument);
   else fail(n)
  }
  defs.forEach(def);
  if(count){
   scope.up=env.scope;
   get(env.slot);call('env');env={scope,slot:tmp()};set(env.slot)
  }
  body();
  scope=prev;env=old
 }
 function lookup(n){
  let s=scope;
  while(s&&!s.vars.has(n.name))s=s.parent;
  if(!s){globals.add(n.name);return null}
  const v=s.vars.get(n.name);
  if(s.id!==id)captured.add(v.node);
  return v
 }
 function addr(v){
  get(env.slot);
  let s=env.scope;
  while(s!==v.scope){if(!s)throw Error('scope');index(0);call('getSlot');s=s.up}
  index(v.slot)
 }
 function read(n){
  const v=lookup(n);
  if(!v){lit(n.name);call('getGlobal');return}
  if(v.cap){addr(v);call('getSlot')}else if(v.scope.id!==id)lit();else get(v.slot)
 }
 function write(n,value){
  const v=lookup(n);if(!v)fail(n);
  if(v.cap){addr(v);value();call('setSlot')}
  else{value();if(v.scope.id===id)tee(v.slot)}
 }
 function key(n){n.computed?expr(n.property||n.key):lit((n.property||n.key).name??(n.property||n.key).value)}
 function assign(n,value){
  if(n.type==='Identifier')return write(n,value);
  if(n.type==='MemberExpression'){expr(n.object);key(n);value();call('set');return}
  if(n.type==='RestElement')return assign(n.argument,value);
  if(n.type==='AssignmentPattern'){
   const temp=tmp();
   return assign(n.left,()=>{value();tee(temp);lit();call('eq');call('truth');open(4,R);expr(n.right);emit(5);get(temp);end()})
  }
  const t=tmp();value();set(t);
  if(n.type==='ObjectPattern')for(const p of n.properties){
   assign(p.value,()=>{get(t);key(p);call('get')});emit(26)
  }else if(n.type==='ArrayPattern')n.elements.forEach((v,i)=>{
   if(v){assign(v,()=>{get(t);index(i);call('getSlot')});emit(26)}
  });
  else fail(n);
  get(t)
 }
 function fun(n){index(compile(n,scope,env.scope));get(env.slot);call('bind')}
 function numeric(op,left,right){
  if(['*','/','-'].includes(op)){
   left();call('number');right();call('number');emit({'*':162,'/':163,'-':161}[op]);call('box')
  }else{left();right();call(ops[op])}
 }
 function guard(){
  const t=tmp();tee(t);call('empty');open(4);lit();br(optional);end();get(t)
 }
 function array(elements){
  call('array');
  for(const el of elements){
   if(el?.type==='SpreadElement'){expr(el.argument);call('extend')}
   else{expr(el);call('append')}
  }
 }
 function expr(n){
  if(!n)return lit();
  const e=x=>()=>expr(x);
  switch(n.type){
   case 'Literal':if(n.regex){lit(JSON.stringify(n.regex));call('regex')}else lit(n.value);break;
   case 'Identifier':read(n);break;
   case 'ArrayExpression':array(n.elements);break;
   case 'ObjectExpression':{
    const t=tmp();call('object');set(t);
    for(const p of n.properties){
     get(t);
     if(p.type==='SpreadElement'){expr(p.argument);call('copy')}
     else{key(p);expr(p.value);call(p.kind==='get'?'getter':'set')}
     emit(26)
    }
    get(t);break
   }
   case 'ChainExpression':{const prev=optional;optional=open(2,R);expr(n.expression);end();optional=prev;break}
   case 'MemberExpression':expr(n.object);if(n.optional)guard();key(n);call('get');break;
   case 'BinaryExpression':numeric(n.operator,e(n.left),e(n.right));break;
   case 'UnaryExpression':expr(n.argument);
    if(n.operator==='!'){call('truth');emit(69);call('flag')}
    else if(n.operator==='typeof')call('type');
    else if(n.operator==='-')call('negate');else fail(n);
    break;
   case 'ConditionalExpression':expr(n.test);call('truth');open(4,R);expr(n.consequent);emit(5);expr(n.alternate);end();break;
   case 'LogicalExpression':{
    const t=tmp();expr(n.left);tee(t);call(n.operator==='??'?'empty':'truth');
    if(n.operator==='||')emit(69);
    open(4,R);expr(n.right);emit(5);get(t);end();break
   }
   case 'ArrowFunctionExpression':case 'FunctionExpression':fun(n);break;
   case 'NewExpression':expr(n.callee);array(n.arguments);call('construct');break;
   case 'CallExpression':{
    const c=n.callee;
    if(c.type==='MemberExpression'){
     const t=tmp();expr(c.object);if(c.optional)guard();tee(t);key(c);call('get');if(n.optional)guard();get(t)
    }else{expr(c);if(n.optional)guard();lit()}
    if(n.arguments.some(p=>p.type==='SpreadElement')){array(n.arguments);call('invoke')}
    else{n.arguments.forEach(expr);call('call'+n.arguments.length)}
    break
   }
   case 'UpdateExpression':case 'AssignmentExpression':{
    const l=n.left||n.argument;
    if(n.operator==='='){assign(l,e(n.right));break}
    const old=tmp(),op=n.operator,inc=op==='++'||op==='--';
    let put,v;
    if(l.type==='MemberExpression'){
     const obj=tmp(),prop=tmp();expr(l.object);tee(obj);key(l);tee(prop);call('get');
     put=f=>{get(obj);get(prop);f();call('set')}
    }else{read(l);put=f=>write(l,f)}
    set(old);
    if(op==='??='){get(old);call('empty');open(4,R);put(e(n.right));emit(5);get(old);end()}
    else{
     put(()=>numeric(op.slice(0,-1),()=>get(old),inc?()=>lit(1):e(n.right)));
     if(inc&&!n.prefix){emit(26);get(old)}
    }
    break
   }
   case 'SequenceExpression':n.expressions.forEach((x,i)=>{if(i)emit(26);expr(x)});break;
   default:fail(n)
  }
 }
 function stmt(n){
  if(!n)return;
  switch(n.type){
   case 'Program':case 'BlockStatement':{
    const defs=[],functions=[];
    for(const s of n.body){
     if(s.type==='VariableDeclaration')for(const d of s.declarations)defs.push(d.id);
     if(s.type==='FunctionDeclaration'){defs.push(s.id);functions.push(s)}
    }
    block(defs,()=>{
     for(const s of functions){write(s.id,()=>fun(s));emit(26)}
     for(const s of n.body)stmt(s)
    });break
   }
   case 'VariableDeclaration':for(const d of n.declarations){assign(d.id,()=>expr(d.init));emit(26)}break;
   case 'FunctionDeclaration':break;
   case 'ExpressionStatement':expr(n.expression);emit(26);break;
   case 'ReturnStatement':expr(n.argument);emit(15);break;
   case 'IfStatement':expr(n.test);call('truth');open(4);stmt(n.consequent);if(n.alternate){emit(5);stmt(n.alternate)}end();break;
   case 'ThrowStatement':expr(n.argument);call('fail');emit(0);break;
   case 'ForOfStatement':case 'ForInStatement':case 'ForStatement':case 'WhileStatement':{
    const prev=loop,it=tmp(),res=tmp(),iter=n.right;
    block(n.init?.declarations?.map(d=>d.id)||[],()=>{
     if(iter){expr(iter);if(n.type==='ForInStatement')call('keys');call('iter');set(it)}
     if(n.init){if(n.init.type==='VariableDeclaration')stmt(n.init);else{expr(n.init);emit(26)}}
     const stop=open(),again=open(3);
     if(iter){
      get(it);call('next');tee(res);lit('done');call('get');call('truth');br(stop,13)
     }
     if(n.test){expr(n.test);call('truth');emit(69);br(stop,13)}
     loop={stop,next:open()};
     if(iter){
      const pat=n.left.declarations[0].id;
      block([pat],()=>{assign(pat,()=>{get(res);lit('value');call('get')});emit(26);stmt(n.body)})
     }else stmt(n.body);
     end();
     if(n.init&&env.scope===scope){get(env.slot);call('clone');set(env.slot)}
     if(n.update){expr(n.update);emit(26)}
     br(again);end();end()
    });loop=prev;break
   }
   case 'BreakStatement':br(loop.stop);break;
   case 'ContinueStatement':br(loop.next);break;
   default:fail(n)
  }
 }
 block(fn.params,()=>{
  fn.params.forEach((p,i)=>{
   assign(p,()=>{get(1);if(p.type==='RestElement'){lit(i);call('rest')}else{index(i);call('getSlot')}});emit(26)
  });
  if(['BlockStatement','Program'].includes(fn.body.type)){stmt(fn.body);lit()}else expr(fn.body)
 });
 emit(11);funcs[id]=bytes([1,...u(nlocals-2),R,...b]);
 return id
}
compile(root,null,null);
funcs.length=0;names.length=0;
compile(root,null,null);
console.log([...globals]);
const data=Buffer.from(JSON.stringify(literal));
const mod=Buffer.from([0,97,115,109,1,0,0,0,
 ...sec(1,vec(types)),
 ...sec(2,vec(imports.map(({k,t})=>[...str('h'),...str(k),0,...u(t)]))),
 ...sec(3,vec(funcs.map(()=>u(fnType)))),
 ...sec(4,[1,112,0,...u(funcs.length)]),
 ...sec(5,[1,0,...u(Math.ceil(data.length/65536))]),
 ...sec(7,vec([[...str('functions'),1,0],[...str('values'),2,0]])),
 ...sec(9,[1,0,65,0,11,...vec(funcs.map((f,i)=>u(i+imports.length)))]),
 ...sec(10,vec(funcs)),
 ...sec(11,[1,0,65,0,11,...bytes(data)])]);
new WebAssembly.Module(mod);
fs.writeFileSync('solver.wasm',mod);fs.writeFileSync('symbols.json',JSON.stringify(names.map((n,i)=>[imports.length+i,n])));
console.log(funcs.length,'functions',mod.length,'bytes')
