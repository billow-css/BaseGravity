"use strict";
// Each region retains its own structural angle. A percentage of that
// angle starts the elastic arc, so mixed edits cannot invert the band.
function liverBand(container,values,names=['手肘','膝盖']){
 const block=document.createElement('div');block.className='lvBand';
 const legend=document.createElement('small'),bar=document.createElement('div'),caption=document.createElement('span');
 legend.textContent='自然活动范围占结构极限的比例';
 bar.setAttribute('aria-hidden','true');block.append(legend,bar,caption);container.append(block);
 return ()=>{
  const rows=names.map(name=>{
   const {range,freeRange}=values(name);
   const list=name.includes('臂')||name==='手肘'?[['肘','elbow'],['前举','shoulder'],['外展','spread'],['上臂旋转','upperRoll'],['锁骨上提','collar']]:
    name.includes('腿')||name==='膝盖'?[['膝','knee'],['髋屈','hip'],['髋外展','hipSide'],['髋旋转','hipYaw'],['踝屈','ankle'],['踝偏','ankleSide']]:
    name.includes('掌')?[['腕屈','wrist'],['侧偏','wristSide'],['前臂捩转','foreRoll'],['无捩骨','plainRoll']]:
    name==='头颈'?[['转头','neckYaw'],['点头','neck'],['侧倾','neckSide']]:
    name.includes('手指')?[['四指指根','fingerBase'],['中节','fingerMiddle'],['末节','fingerTip'],['拇指根','thumbBase'],['拇指中节','thumbMiddle'],['拇指末节','thumbTip'],['拇指根后伸','thumbBase',0],['拇指中节后伸','thumbMiddle',0],['拇指分指','thumbFan'],['食指分指','indexFan'],['中指分指','middleFan'],['无名指分指','ringFan'],['小指分指','littleFan']]:
    name==='躯干'?[['腰前屈','spine'],['侧倾','lean'],['扭转','turn']]:[['屈指']];
   const arcs=list.map(([label,key,endIndex=1])=>{
    const end=range*(key?Math.abs(jointCalibration[key][endIndex])*180/Math.PI:100)/100,unit=key?'°':'%';
    return label+' '+Math.round(end*freeRange/100)+unit+' → '+Math.round(end)+unit
   });
   return {range,freeRange,text:arcs.slice(0,name.includes('掌')?2:1).join('　'),detail:arcs.join(' / ')}
  });
  const {range,freeRange}=rows[0];
  bar.hidden=rows.some(r=>r.range!==range||r.freeRange!==freeRange);
  bar.style.setProperty('--free',range*freeRange/100+'%');bar.style.setProperty('--stop',range+'%');
  const labels=[...new Set(rows.map(r=>r.text))];
  caption.textContent=bar.hidden?'多组限位 · 分别生效':labels.join('　');
  block.title=[...new Set(rows.map(r=>r.detail))].join(' / ')+' · 蓝色自由活动，黄色逐渐增阻，红线为结构极限';
  if(!bar.hidden&&freeRange===100)legend.textContent='自然范围已到极限，柔性区宽度为零';
  else legend.textContent='自然活动范围占结构极限的比例'
 }
}
// A library asset can have several live copies with independent bindings.
// Only propagate limit fields edited in this session, including inheritance.
function liverSyncBands(actor,before,after){
 const keys=['range','freeRange','compliance'];
 const old=liverSettings(before),patch={};
 for(const key of keys)if(old[key]!==after.physics[key])patch[key]=after.physics[key];
 const prev=before.chainConfig?.joints||{},next=after.chainConfig?.joints||{};
 const cfg=actor.profile.chainConfig||{},joints={...cfg.joints};
 let changed=false;
 for(const name of new Set([...Object.keys(prev),...Object.keys(next)])){
  const copy={...joints[name]};
  for(const key of keys){
   const value=next[name]?.[key];
   if(value===prev[name]?.[key])continue;
   changed=true;
   if(value==null)delete copy[key];else copy[key]=value
  }
  if(Object.keys(copy).length)joints[name]=copy;else delete joints[name]
 }
 if(changed){actor.profile.chainConfig={...cfg,joints};actor.r.configureParts(joints)}
 if(Object.keys(patch).length){
  actor.profile.physics={...actor.profile.physics,...patch};actor.r.tune(patch)
 }
}
// Dependencies stay live through accessors owned by this preview session.
function createLiverInspector(state){
function inspect(){
  state.reflect();state.settings.replaceChildren();state.params.hidden=state.tab>=state.meshTab||state.selected.size>0;
  for(const el of state.panel.querySelectorAll(':scope > label,:scope > details'))el.hidden=state.params.hidden;
  state.createBar.hidden=!!state.draft||state.tab===4;state.tabs.hidden=!!state.draft;state.play.disabled=!!state.draft;state.step.disabled=!!state.draft||state.playing;state.historyUI();
  if(state.draft){state.win.classList.remove('lvNoPanel');state.win.querySelector('.lvSides')?.lastElementChild.setAttribute('aria-pressed',true);return state.draft.part?state.partEditor():state.accessoryEditor()}
  if(state.tab===4)return inspectExpression(state,inspect);
  if(state.tab===state.meshTab)return state.inspectMesh();
  const groups=[...new Set([...state.selected].map(i=>state.partData.byBone[i]))];
  const chains=[...new Set([...state.selected].map(i=>state.session.r.chains.find(c=>c.ids.includes(i))).filter(Boolean))];
  const title=document.createElement('strong');title.id='lvSelected';
  title.textContent=!state.selected.size?'角色默认值':state.activePart?.name||state.scope||(state.tab===1&&state.selected.size===1?state.session.model.bones[[...state.selected][0]].label:groups.map(g=>g.title).join('、'));
  state.settings.append(title);
  if(!state.selected.size){
   title.prepend(lvIcon('character'));
   if(state.session.r.limits.some(l=>!l.isLeg))state.settings.append(state.demoBox);
   state.accessoryListPanel();
   return
  }
  if(state.activePart){
   state.settings.append(state.button('编辑部件',()=>state.startPart(state.activePart)),state.button('移除部件',()=>{
    state.session.namedParts=state.session.namedParts.filter(p=>p!==state.activePart);state.record();state.navigate(0)
   }))
  }
  const info=document.createElement('small');info.className='lvMeta';
  info.textContent=[...new Set(groups.map(g=>g.type))].join(' / ')+' · '+state.selected.size+' 根骨骼';state.settings.append(info);
  const joints=[...new Set([...state.selected].map(i=>state.partData.jointOf[i]).filter(Boolean))];
  if(joints.length){
   const config=state.session.chainConfig.joints??={};
   const note=document.createElement('small');
   note.textContent=joints.join('、');note.title='未修改的属性继承角色默认值';state.settings.append(note);
   const band=liverBand(state.settings,name=>({...state.session.values,...config[name]}),joints);band();
   for(const [key,label,min] of [['freeRange','自然活动范围',10],['compliance','超限柔顺度',0],['range','结构极限',10],['stiffness','关节刚度',0],['friction','关节阻尼',0]]){
    const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output');
    slider.type='range';slider.min=min;slider.max=100;slider.id='part-'+key;slider.title=document.getElementById(key)?.title||label;
    const vals=joints.map(name=>config[name]?.[key]??state.session.values[key]);
    slider.value=vals[0];
    const inherited=joints.every(name=>config[name]?.[key]==null);
    out.textContent=vals.every(v=>v===vals[0])?(inherited?'继承 · ':'')+vals[0]+'%':'混合';
    slider.oninput=()=>{
     for(const name of joints){config[name]??={};config[name][key]=+slider.value}
     out.textContent=slider.value+'%';band();state.session.r.configureParts(config);state.redraw=true
    };
    slider.onchange=state.record;row.append(label,out,slider);state.settings.append(row)
   }
   state.settings.append(state.button('恢复关节继承',()=>{
    for(const name of joints)delete config[name];
    state.session.r.configureParts(config);state.record();inspect()
   }))
  }
  if(chains.length){
   const config=state.session.chainConfig;
   const family=!!state.scope&&chains.every(c=>c.kind===state.scope);
   const keys=family?['family:'+state.scope]:chains.map(c=>'chain:'+c.ids[0]);
   const tailChains=chains.filter(c=>c.kind==='尾巴');
   if(tailChains.length){
    const row=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.checked=tailChains.every(c=>c.floorContact!==false);
    const title=document.createElement('span');title.textContent='尾巴地面碰撞';
    check.onchange=()=>{
     for(const c of tailChains)c.floorContact=check.checked;
     for(const id of keys){config[id]??={};config[id].floorContact=check.checked}
     applyChainSettings(state.session.r,config);state.record();state.redraw=true
    };
    row.title='关闭后尾巴不受地面支撑约束，仍与身体碰撞';row.append(check,title);state.settings.append(row)
   }
   const help=document.createElement('small');help.textContent=family?'组默认值':`${chains.length} 条物理链`;help.title='单链设置优先，未修改的参数沿用分组设置';state.settings.append(help);
   for(const [key,label,min,max] of [['softness','柔软度',0,100],['damping','阻尼倍率',20,200]]){
    const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output');
    slider.type='range';slider.min=min;slider.max=max;slider.id='part-'+key;
    const values=chains.map(c=>chainParameter(config,c,key,state.session.values,family)),first=values[0];
    const origin=values.every(v=>v.source===first.source)?first.source:'多来源';
    slider.value=first.value;out.textContent=values.every(v=>v.value===first.value)?origin+' · '+Math.round(first.value)+'%':'混合';
    const inherit=state.button('恢复'+label+'继承',()=>{
     for(const id of keys)if(config[id]){
      delete config[id][key];if(!Object.keys(config[id]).length)delete config[id]
     }
     applyChainSettings(state.session.r,config);state.record();inspect();state.redraw=true
    });
    lvTool(inherit,'reset','恢复'+label+'继承');inherit.className='lvRevert';
    inherit.hidden=!keys.some(id=>config[id]?.[key]!=null);
    slider.oninput=()=>{
     for(const id of keys){config[id]??={};config[id][key]=+slider.value}
     inherit.hidden=false;out.textContent=(family?'分组':'单链')+' · '+slider.value+'%';applyChainSettings(state.session.r,config);state.redraw=true
    };
    slider.onchange=state.record;row.append(label,out,slider);const field=document.createElement('div');field.className='lvParameter';field.append(row,inherit);state.settings.append(field)
   }

  }else if(!joints.length){
   const note=document.createElement('small');note.textContent=groups.some(g=>g.type==='待绑定')?'仅识别到部位，未找到物理链。':'未找到可独立调节的关节，请选择已绑定部件。';state.settings.append(note)
  }
  const binding=document.createElement('div');binding.className='lvBinding';
  const name=document.createElement('input'),kind=document.createElement('select'),anchor=document.createElement('select');
  const members=new Set(state.selected);
  const protection=bindingProtection(state.session.model,state.selected,state.partData.jointOf);
  if(protection.bodies.size){
   const box=document.createElement('details'),caption=document.createElement('summary');
   caption.textContent=`PMX 原始数据 · ${protection.bodies.size} 刚体 / ${protection.joints.length} 关节`;box.append(caption);
   for(const index of protection.bodies){
    const body=state.session.model.pmxPhysics.bodies[index],line=document.createElement('small');
    line.textContent=[body.label||'#'+index,['球体','盒体','胶囊体'][body.shape],['骨骼跟随','物理模拟','物理与骨骼'][body.mode]].join(' · ');box.append(line)
   }
   const note=document.createElement('small');note.textContent='仅用于检查绑定，预览使用游戏求解器。';box.append(note);state.settings.append(box)
  }
  if(state.selected.size>1){
   const picker=document.createElement('details'),caption=document.createElement('summary'),items=document.createElement('div');
   const count=()=>caption.textContent='组成员 · '+members.size+' / '+state.selected.size;
   items.className='lvMembers';count();
   for(const id of state.selected){
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.checked=true;
    check.onchange=()=>{if(check.checked)members.add(id);else members.delete(id);count()};
    label.append(check,state.session.model.bones[id].label||'#'+id);items.append(label)
   }
   function markAll(value){
    members.clear();if(value)for(const id of state.selected)members.add(id);
    for(const box of items.querySelectorAll('input'))box.checked=value;
    count()
   }
   picker.append(caption,state.button('全选',()=>markAll(true)),state.button('清空',()=>markAll(false)),items);
   binding.append(picker)
  }
  const assigned=state.session.manualParts.filter(p=>p.ids.some(id=>state.selected.has(id)));
  const current=assigned[0];
  name.id='lvGroupName';name.maxLength=32;name.placeholder='组名，例如左耳';
  name.value=groups.length===1&&groups[0].family==='自定义'?groups[0].title:'';
  for(const value of (protection.reason?['仅分组']:['软体','链条','刚性跟随','仅分组']))kind.add(new Option(value,value));
  for(const value of ['自动','头部','胸部','骨盆'])anchor.add(new Option(value,value));
  kind.id='lvGroupType';anchor.id='lvGroupAnchor';
  kind.value=protection.reason?'仅分组':current?.kind||(chains.length||joints.length?'仅分组':'软体');
  anchor.value=current?.anchor||'自动';
  const description=document.createElement('small'),error=document.createElement('small');
  error.setAttribute('role','alert');
  const field=(label,input)=>{const row=document.createElement('label');row.append(label,input);binding.append(row)};
  function explain(){
   anchor.parentElement.hidden=kind.value==='仅分组';
   description.textContent=state.playing?'暂停后可修改分组和绑定。':protection.reason||({'软体':'弹性归位，适合耳朵等短附属结构。','链条':'随重力摆动，适合发束、衣带。','刚性跟随':'固定在挂接位置，随对应身体部位运动。','仅分组':'仅整理骨骼，保留当前物理行为。'})[kind.value]
  }
  function change(clear){
   if(state.playing)return;
   try{
    const label=name.value.trim();
    if(!clear&&!label)throw Error('请填写组名');
    if(!members.size)throw Error('请至少勾选一根骨骼');
    const affected=assigned.filter(p=>p.ids.some(id=>members.has(id)));
    const custom={...state.session.custom};
    for(const id of members)if(clear)delete custom[id];else custom[id]=label;
    const update=clear||kind.value!=='仅分组';
    if(update){
     if(!clear&&protection.reason)throw Error(protection.reason);
     if(affected.some(p=>p.ids.some(id=>!members.has(id))))throw Error('请选中整条已绑定的链，再修改或解除绑定');
     const entries=state.session.manualParts.filter(p=>!affected.includes(p));
     if(!clear)entries.push(...manualRuns(state.session.model.bones,members,kind.value,anchor.value));
     if(JSON.stringify(entries)!==JSON.stringify(state.session.manualParts))state.rebind(entries)
    }
    state.activePart=null;state.selected=new Set(members);state.session.custom=custom;state.scope=null;state.tab=0;state.search.value='';state.record();state.renderParts();inspect();state.redraw=true;
    state.settings.scrollIntoView({block:'nearest'})
   }catch(e){error.textContent=e.message||'无法建立绑定，请检查骨骼选择'}
  }
  const summary=document.createElement('summary'),box=document.createElement('details');
  summary.textContent='物理绑定';summary.prepend(lvIcon('sliders'));
  box.append(summary,binding);
  field('名称',name);field('物理行为',kind);field('挂接位置',anchor);
  kind.onchange=explain;explain();
  const create=state.button(current?'应用修改':'应用绑定',()=>change(false));create.id='lvCreateGroup';
  binding.append(description,create);
  if(current||[...state.selected].some(i=>state.session.custom[i]))binding.append(state.button('恢复自动识别',()=>change(true)));
  binding.append(error);
  binding.querySelectorAll('input,select,button').forEach(el=>el.disabled=state.playing);
  state.settings.append(box);
  const details=document.createElement('details'),heading=document.createElement('summary');
  heading.textContent='组内骨骼 · '+state.selected.size;details.append(heading);
  for(const i of state.selected)details.append(state.button(state.session.model.bones[i].label||'#'+i,()=>{state.tab=1;state.search.value='';state.renderParts();state.select(i)}));
  state.settings.append(details);
  const surfaces=new Set([...state.selected].flatMap(i=>[...state.session.surfaces.byBone[i]]));
  state.related('关联的网格区域',surfaces,state.meshTab,id=>state.session.surfaces.regions.get(id).title+' #'+(id+1));
  state.settings.append(lvTool(state.button('',()=>state.choose([])),'character','返回角色参数','角色'))
 }
 return {inspect};
}

function liverDriveControls(previewGrip,trial){
 const assist=document.createElement('input'),demoBox=document.createElement('section');
 assist.type='checkbox';assist.id='lvAssist';demoBox.className='lvDemo';
 const assistLabel=document.createElement('label');assistLabel.append('主动配合 · 预览',assist);
 const motor=document.createElement('input'),motorLabel=document.createElement('label');
 motor.type='checkbox';motorLabel.append('有限力矩 · 实验',motor);
 motor.title='主动驱动下单手牵引和抬腕演示使用限力弹簧，替代主动配合。';
 motor.onchange=()=>{assist.disabled=motor.checked;previewGrip.reset()};
 const predict=document.createElement('input'),predictLabel=document.createElement('label');
 predict.type='checkbox';predictLabel.append('预测迈步 · 实验',predict);
 predict.onchange=()=>{if(predict.checked)motor.checked=true;motor.disabled=predict.checked;motor.onchange()};
 const legs=document.createElement('input'),label=document.createElement('label');
 legs.type='checkbox';label.append('下肢驱动 · 实验',legs);
 legs.onchange=()=>{if(legs.checked)predict.checked=true;predict.disabled=legs.checked;predict.onchange()};
 const coordinate=document.createElement('input'),coordLabel=document.createElement('label');
 coordinate.type='checkbox';coordLabel.append('全身协调 · 实验',coordinate);
 coordinate.onchange=()=>{if(coordinate.checked)legs.checked=true;legs.disabled=coordinate.checked;legs.onchange()};
 const adaptive=document.createElement('input'),paceLabel=document.createElement('label');
 adaptive.type='checkbox';paceLabel.append('连续步态 · 实验',adaptive);
 adaptive.onchange=()=>{if(adaptive.checked)coordinate.checked=true;coordinate.disabled=adaptive.checked;coordinate.onchange()};
 demoBox.append(assistLabel,motorLabel,predictLabel,label,coordLabel,paceLabel,trial);
 const stages=[motor,predict,legs,coordinate,adaptive];
 return {demoBox,assist,setStage(level){
  stages.forEach((input,i)=>{input.checked=i<level});
  adaptive.onchange()
 },onStage(change){
  for(const input of stages)input.addEventListener('change',()=>change(stages.filter(x=>x.checked).length,input.checked))
 }}
}
