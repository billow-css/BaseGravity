 #add(model,r,{height=0,x=0,z=0,active=false,cloth}={}){
  if(active!==false)throw new TypeError('Soma only supports passive bodies');
  const spawn={height:scalar(height,'height',0),x:scalar(x,'x'),z:scalar(z,'z')};
  r.surface=hybridSurface(model,r);
  if(cloth!==undefined)r.surface.settings.cloth=scalar(cloth,'cloth',0,1);
  if(!r.ball)installParts(r);
  const a={r,model,spawn,samples:sampleCapsules(r),peers:[],drag:null,loads:[],contacts:0};
  const body=new PhysicsBody(factory,a);
  a.torques=[];
  if(!r.ball){
   a.segments=jointMap(r);
   r.extensions.torques=a.torques
  }
  body.reset();this.#bodies.set(body,a);
  return body
 }
 addBall(options){
  this.#check();
  const {model,sim}=makeBall();
  return this.#add(model,sim,options)
 }
 addPMX(bytes,options){
  this.#check();
  const model=parsePMX(binary(bytes),true);
  return this.#add(model,rig(model),options)
 }
 // A BG importer can supply a decoded VRM/GLB. rig() normalizes vertex
 // positions and bone bindings in place. Never mutate the caller's asset.
 addModel(asset,options){
  this.#check();
  const model=structuredClone(asset);
  return this.#add(model,rig(model),options)
 }
