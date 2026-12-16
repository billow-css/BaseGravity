"use strict";
// Sparse overrides keep an entire outfit editable even when it shares one material.
const clothNames={auto:'自动',fixed:'固定',grab:'可抓',collision:'仅碰撞',transition:'过渡',free:'自由'};
const clothColors={transition:'#bc91fb',free:'#e980ac',fixed:'#54aafa',grab:'#f5ab45',collision:'#39c89e',auto:'#b0b7c4'};
function clothLabel(config){
 if(!config)return '';
 return Object.keys(config.points||{}).length?'局部布料':clothNames[config.role]
}
function clothBrushVertices(model,hit,radius,neighbours){
 const {data,faces}=model,m=hit.m;
 let adj=neighbours.get(m);
 if(!adj){
  adj=new Map();
  for(let f=m.start;f<m.start+m.size;f+=3)for(let k=0;k<3;k++){
   const a=faces[f+k],b=faces[f+(k+1)%3];
   if(!adj.has(a))adj.set(a,new Set());
   if(!adj.has(b))adj.set(b,new Set());
   adj.get(a).add(b);adj.get(b).add(a)
  }
  neighbours.set(m,adj)
 }
 const center=[0,1,2].map(k=>hit.ids.reduce((s,id,i)=>s+data[id*16+k]*hit.w[i],0));
 const seen=new Set(hit.ids),selected=[];
 for(const id of seen){
  const j=id*16;
  if(Math.hypot(data[j]-center[0],data[j+1]-center[1],data[j+2]-center[2])>radius)continue;
  selected.push(id);
  for(const other of adj.get(id)||[])seen.add(other)
 }
 // On sparse meshes even the nearest corner may be outside the brush.
 return selected.length?selected:[hit.ids[hit.w.indexOf(Math.max(...hit.w))]]
}
function clothBoundary(model,id){
 const m=model.mats[id],edges=new Map();
 if(!m)return [];
 for(let f=m.start;f<m.start+m.size;f+=3)for(let k=0;k<3;k++){
  const a=model.faces[f+k],b=model.faces[f+(k+1)%3],key=Math.min(a,b)*model.nv+Math.max(a,b);
  const edge=edges.get(key);if(edge)edge.count++;else edges.set(key,{a,b,count:1})
 }
 const out=new Set();for(const e of edges.values())if(e.count===1){out.add(e.a);out.add(e.b)}
 return [...out]
}
function clothStitchPairs(model,a,b){
 const left=clothBoundary(model,a),right=clothBoundary(model,b),cell=.001,hash=new Map(),key=(x,y,z)=>x+','+y+','+z;
 for(const id of right){
  const j=id*16,x=Math.floor(model.data[j]/cell),y=Math.floor(model.data[j+1]/cell),z=Math.floor(model.data[j+2]/cell),bin=key(x,y,z);
  if(!hash.has(bin))hash.set(bin,[]);hash.get(bin).push(id)
 }
 const candidates=[];
 for(const id of left){
  const i=id*16,p=[model.data[i],model.data[i+1],model.data[i+2]],n=[model.data[i+3],model.data[i+4],model.data[i+5]];
  const x=Math.floor(p[0]/cell),y=Math.floor(p[1]/cell),z=Math.floor(p[2]/cell);
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++)for(const other of hash.get(key(x+dx,y+dy,z+dz))||[]){
   const j=other*16,dist=Math.hypot(p[0]-model.data[j],p[1]-model.data[j+1],p[2]-model.data[j+2]);
   const dot=n[0]*model.data[j+3]+n[1]*model.data[j+4]+n[2]*model.data[j+5];
   if(dist<=.00085&&Math.abs(dot)>=.82)candidates.push([dist,id,other])
  }
 }
 candidates.sort((x,y)=>x[0]-y[0]);
 const used=new Set(),pairs=[];
 for(const [,a,b] of candidates)if(!used.has(a)&&!used.has(b)){used.add(a);used.add(b);pairs.push([a,b])}
 return pairs
}
function liverClothEditor(state){
 const neighbours=new WeakMap();
 let brush='grab',radius=35;
 function change(){
  state.session.clothDirty=true;
  state.record();state.renderParts();state.inspect();state.redraw=true
 }
 function panel(items){
  const session=state.session,config=session.clothRegions;
  const box=document.createElement('section'),title=document.createElement('strong');
  box.className='lvCloth';title.textContent='布料分区';box.append(title);
  const hint=document.createElement('small');
  const current=new Set(items.map(item=>clothLabel(config[item.id])||'自动'));
  hint.textContent='当前 · '+[...current].join(' / ');
  box.append(hint);
  if(state.playing){
   hint.textContent+='。拖动自由区或可抓区试拉，暂停后编辑。';
   state.settings.append(box);return
  }
  const tools=document.createElement('div');tools.className='lvClothTools';
  for(const [role,label] of Object.entries(clothNames)){
   const b=state.button(label,()=>{
    brush=role;
    for(const child of tools.children)child.setAttribute('aria-pressed',child===b)
   });
   b.dataset.role=role;b.style.setProperty('--swatch',clothColors[role]);
   b.setAttribute('aria-pressed',role===brush);tools.append(b)
  }
  const fill=state.button('应用到整区',()=>{
   for(const {id} of items){
    if(brush==='auto')delete config[id];
    else config[id]={role:brush,slack:config[id]?.slack??52}
   }
   change()
  });
  fill.title='覆盖选中材质的局部标记，选「自动」可恢复默认';
  if(items.length>1){
   const ids=items.map(item=>item.id).sort((a,b)=>a-b),merges=session.clothMerges||=[];
   const group=merges.find(item=>item.regions.length===ids.length&&item.regions.every((id,i)=>id===ids[i]));
   const stitch=state.button(group?'已缝合 · 拆开选区':`缝合所选网格 (${ids.length})`,()=>{
    if(group){session.clothMerges=merges.filter(item=>item!==group);change();return}
    const pairs=[];
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)pairs.push(...clothStitchPairs(session.model,ids[i],ids[j]));
    if(!pairs.length){hint.textContent='没有找到相距 0.85 mm 内且边界方向相符的重合边缘；请确认选中了接缝两侧网格。';return}
    session.clothMerges=merges.concat({regions:ids,pairs});
    for(const id of ids){const cfg=config[id]??={role:'auto',slack:52};if(!cfg.role||cfg.role==='auto')cfg.role='free'}
    hint.textContent=`已缝合 ${pairs.length} 对边界顶点；两片现在共同参与布料解算。`;
    change()
   });
   stitch.title='只连接选中网格间重合的边界顶点，不会合并渲染材质或改变网格外形';
   box.append(stitch)
  }
  const help=document.createElement('small');
  help.textContent='Option / Alt + 左键涂抹。外套可整区设为自由，再涂固定肩线和过渡带。自由区可直接提起；没有固定边时默认挂在顶部。';
  box.append(tools,fill,help);
  function range(name,min,max,value,update,commit){
   const row=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output');
   input.type='range';input.min=min;input.max=max;input.value=value;
   input.setAttribute('aria-label',name);out.textContent=value+' mm';
   input.oninput=()=>{out.textContent=input.value+' mm';update(+input.value)};
   input.onchange=commit;row.append(name,out,input);box.append(row)
  }
  range('笔刷半径',8,100,radius,x=>radius=x,null);
  const marked=items.filter(({id})=>config[id]?.role==='grab'||Object.values(config[id]?.points||{}).includes('grab'));
  if(marked.length){
   range('绷紧行程',8,80,config[marked[0].id].slack??52,x=>{
    for(const {id} of marked)config[id].slack=x
   },change)
  }
  state.settings.append(box)
 }
 function stroke(hit){
  if(!hit)return false;
  const s=state.session,id=s.surfaces.byMaterial.get(hit.m)?.id;
  if(!state.meshSelection.has(id))return false;
  const config=s.clothRegions[id]??={role:'auto',slack:52};
  const points=config.points??={};
  for(const vertex of clothBrushVertices(s.model,hit,radius/1000,neighbours)){
   if(brush===config.role)delete points[vertex];else points[vertex]=brush
  }
  if(!Object.keys(points).length){
   delete config.points;
   if(config.role==='auto')delete s.clothRegions[id]
  }
  s.clothDirty=true;state.redraw=true;return true
 }
 function draw(ctx,camera){
  const s=state.session;
  for(const id of state.meshSelection){
   const cfg=s.clothRegions[id];
   if(!cfg?.points||s.model.mats[id].hidden)continue;
   for(const [key,role] of Object.entries(cfg.points)){
    const i=Number(key);
    if(!Number.isInteger(i)||i<0||i>=s.model.nv)continue;
    const [x,y,z]=camera.project(s.r.surface.pt(i));
    if(z<.04)continue;
    ctx.fillStyle=clothColors[role]||clothColors.auto;ctx.fillRect(x-1.5,y-1.5,3,3)
   }
  }
 }
 function prepare(){
  const s=state.session;
  if(!s.clothDirty)return;
  // Rebuild once before running, never while a brush stroke is in progress.
  s.model.clothRegions=structuredClone(s.clothRegions);s.model.clothMerges=structuredClone(s.clothMerges||[]);
  const old=s.r.surface,next=hybridSurface(s.model,s.r,[],old.alphaMasks);
  Object.assign(next.settings,old.settings);s.r.surface=next;s.clothDirty=false
 }
 return {panel,stroke,change,draw,prepare}
}
