"use strict";
// Local suggestions only. Never evaluate the document or a helper module.
function nerveSuggestions(before,ctx={}){
 const {lab,liver,file,library='',rules=[]}=ctx;
 const token=before.match(/[\w$]*$/)[0],prefix=before.slice(0,before.length-token.length);
 const dot=prefix.endsWith('.'),list=new Map();
 const add=(name,hint='',code=name)=>{if(!list.has(name))list.set(name,{name,hint,code})};
 const words=(names,hint)=>names.split(' ').filter(Boolean).forEach(n=>add(n,hint));
 const inside=prefix.match(/\bactor\.(on|gesture|pose|play|joint|load|impulse)\(\s*['"]$/);
 const event=liver&&/(?:\bevent\s*[!=]==?\s*|\bactor\.play\([^,]+,\s*)['"]$/.test(prefix);
 const current=prefix.split('\n').pop();
 if(event)words('near linked release leave wave reach nod hug','玩家事件');
 else if(inside){
  if(inside[1]==='on'){
   words('message layerStart layerEnd','事件');
   words('brace catchStep complete contact fallRelease interrupted keysStart keysEnd land linked off physics plant protected pushOff roll secondPlant step stopped takeoff unlink waiting balance walking waking cue awake cancelled clipEnd edge finished obstacle owner play queued retry rising started','物理事件');
   if(!lab)words(file==='events.js'?'tick input':'tick','事件')
  }else if(inside[1]==='gesture')words('wave reach nod hug','兼容手势');
  else if(inside[1]==='pose')words('stand seat kneel','姿态');
  else if(inside[1]==='play'&&liver)for(const r of rules)add(r.file,r.name);
  else if(inside[1]==='load')for(const name of ctx.motions||[])add(name,'动作库');
  else if(inside[1]==='impulse')words('leftHand rightHand','施力部位');
  else if(inside[1]==='joint')for(const a of nerveMotion.axes.slice(0,34))add(a,'关节')
 }else if(/\/\/|(?:'[^']*|"[^"]*)$/.test(current.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g,'')))return null;
 else if(/\bactor\.physics\.$/.test(prefix)){
  add('enable','开启主动驱动','enable()');add('release','切换被动','release()')
 }else if(/\bactor\.hand\.$/.test(prefix)){
  words('role side','牵手信息');add('hold','牵手','hold()');add('release','松手','release()');add('read','牵引状态','read()')
 }else if(/\bactor\.environment\.$/.test(prefix)){
  add('setRise','高台阶高 cm','setRise(¦14)');add('stages','赛道阶段')
 }else if(/\bactor\.dynamics\(\)\.$/.test(prefix)){
  words('recoil mass motorNm motorW motorJ assistNm assistW assistJ normalN frictionN floorN center left right feetN spine armContactN shoulderNm phase clearance pelvisYaw chestYaw slipSpeed footImpulse armFloorN','动力学')
 }else if(/\bactor\.hand\.read\(\)\.$/.test(prefix)){
  words('stage following force gap reason','双人牵手')
 }else if(/\bactor\.keyState\(\)\.$/.test(prefix)){
  words('pose speed force moment palmForce support height back arm radius shoulder thigh shin both','关键帧状态')
 }else if(/\bactor\.sense\([^()]*\)\.$/.test(prefix)){
  words('position heading direction obstacle nearby contacts','环境')
 }else if(/\bactor\.joint\([^()]*\)\.$/.test(prefix)){
  words('degrees torqueNm exitWeight passive drive','关节')
 }else if(/\bactor\.$/.test(prefix)){
  add('on','事件名, 回调',"on('¦', value => {})");
  add('compose','图层名, 局部轨道',"compose('¦', { tracks: {} })");
  add('faceChannels','当前模型可用的表情','faceChannels()');
  add('face','通道权重, 过渡秒数','face({ ¦ }, 0.2)');
  add('removeLayer','图层名, 过渡秒数',"removeLayer('¦', 0.2)");
  add('layerWeight','图层名, 权重, 过渡秒数',"layerWeight('¦', 1, 0.2)");
  add('layers','当前图层','layers()');add('stance','当前姿态','stance()');
  add('interrupt','中断动作','interrupt()');add('cue','记录信息',"cue('¦')");
  add('impulse',lab?'部位, 冲量 N·s':'部位, 冲量 N·s 或速度增量 m/s',"impulse('¦leftHand', [0, 1, 0])");
  add('physics','主动驱动');add('hand','双人牵手');add('environment','场景');
  add('joint','关节名',"joint('¦')");add('load','动作文件名',"load('¦')");
  add('onFrame','动作, 帧, 回调','onFrame(¦clip, 0, () => {})');
  add('play',liver?'动作, 选项或派发行为':'动作, 选项','play(¦clip)');
  add('blend','动作, 过渡秒数, 选项','blend(¦clip, 0.2)');
  add('sense','偏移量, 距离','sense(¦)');add('keyframes','关键帧配置','keyframes(¦)');
  add('seated','时长, 表演函数','seated(¦10, (t, layout, topPoint) => {})');
  add('wake','苏醒','wake()');add('walk','步数, 步态选项','walk(¦2)');add('move','持续行走','move(¦)');
  add('turn','转向角度 °','turn(¦30)');add('setGait','步态参数','setGait(¦)');
  add('gripBar','侧别, 横杠参数',"gripBar('¦left', bar)");
  add('releaseBar','侧别或双手','releaseBar(¦)');
  add('reach','侧别',"reach('¦left')");add('grasp','侧别, 目标',"grasp('¦left', actor.item())");
  add('hug','物体或角色','hug(¦actor.partner())');add('limits','动力限制','limits({ ¦ })');
  add('schedule','任务名, 任务',"schedule('¦', task)");add('cancel','取消任务','cancel(¦)');
  add('handoff','交接控制权','handoff(¦)');add('catchForward','前扑支撑','catchForward(¦)');
  for(const [n,hint] of Object.entries({motion:'当前动作',obstacle:'障碍物',keyState:'关键帧状态',jumpForward:'起跳前扑',
   fallForward:'前扑',balance:'主动平衡',off:'卸载驱动',item:'物体',partner:'同伴',letGo:'放开目标',
   stop:'停止移动',dynamics:'动力学状态'}))add(n,hint,n+'()');
  if(!lab){
   add('state','模拟状态','state()');add('pose','请求姿态',"pose('¦')");
   add('after','模拟秒数, 回调','after(¦0.5, () => {})');
   add('gesture','兼容旧脚本',"gesture('¦')");
   if(liver){
    add('rule','当前规则');add('rules','全部规则');
   }
  }
 }else if(/\bactor\.rule\.$/.test(prefix)&&liver)words('index name file enabled event action range delay duration facing arm busy','规则');
 else if(/\b(?:actor\.state\(\)|state|s)\.$/.test(prefix)&&!lab){
  words('time phase position height active grip busy layers action','模拟状态');
  words(liver?'distance facing visible near seeking wheel':'arm','输入')
 }else if(/\bposes\.$/.test(prefix)&&liver){
  for(const m of library.matchAll(/\bexport\s+(?:async\s+)?(function|const|let)\s+([\w$]+)/g))
   add(m[2],'poses.js',m[2]+(m[1]==='function'?'(¦)':''))
 }else if(dot)return null;
 else if(/\bface\(\s*\{[^{}]*$/.test(prefix))for(const k of nerveMotion.faces)add(k,'表情 0 … 1',k+': ¦1');
 else if(/\btracks\s*(?:=|:)\s*\{[^{}]*$/.test(prefix)){
  nerveMotion.axes.forEach((k,i)=>add(k,i<34?'关节角度 °':'手指 0 … 1',k+': [[0, 0], [0.5, ¦0]]'))
 }else if(/\bcompose\([^{}]*\{[^{}]*$/.test(prefix)){
  add('tracks','局部轨道','tracks: { ¦ }');words('clip mask passive sync fade loop priority speed weight','图层选项')
 }else{
  add('actor','Nerve JS');if(liver)add('poses','共用模块');
  for(const m of prefix.matchAll(/\b(?:const|let|var|function|class)\s+([\w$]+)/g))add(m[1],'当前文件');
  words('const let function return if else export default true false null for of new Math Object Array Number String','JavaScript');
  if(!lab)words('async await','JavaScript')
 }
 const items=[...list.values()].filter(x=>x.name.toLowerCase().startsWith(token.toLowerCase()));
 return {token,items,auto:!!(dot||token||event||inside)}
}

function nerveComplete(input,context=()=>({})){
 const box=document.createElement('div'),parent=input.parentElement;
 box.className='nvSuggest';box.hidden=true;box.setAttribute('role','listbox');
 box.id='nvSuggest'+(nerveComplete.next=(nerveComplete.next||0)+1)+'-'+(input.id||'editor');
 input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',box.id);
 input.title='Ctrl + 空格 补全 · ↑↓ 选择 · Tab 或 Enter 接受 · Esc 关闭';
 parent.append(box);
 let start,end,items=[],selected=0,accepting=false;
 function close(){
  box.hidden=true;input.removeAttribute('aria-activedescendant')
 }
 function choose(i){
  if(!items.length)return;
  box.children[selected]?.setAttribute('aria-selected','false');
  selected=(i+items.length)%items.length;
  const row=box.children[selected];
  row.setAttribute('aria-selected','true');input.setAttribute('aria-activedescendant',row.id);
  if(row.offsetTop<box.scrollTop)box.scrollTop=row.offsetTop;
  if(row.offsetTop+row.offsetHeight>box.scrollTop+box.clientHeight)
   box.scrollTop=row.offsetTop+row.offsetHeight-box.clientHeight
 }
 function accept(i){
  if(input.readOnly||box.hidden||input.selectionEnd!==end||!items[i])return close();
  const {name,code}=items[i],rest=input.value.slice(end),suffix=rest.match(/^[\w$]*/)[0];
  const length=name.endsWith(suffix)?suffix.length:0;
  const insert=/^\s*[(:]/.test(rest.slice(length))?name:code;
  const value=insert.replace('¦',''),mark=insert.indexOf('¦');
  close();accepting=true;
  input.setSelectionRange(start,end+length);
  if(!document.execCommand?.('insertText',false,value)){
   input.setRangeText(value,start,end+length,'end');
   input.dispatchEvent(new Event('input',{bubbles:true}))
  }
  if(mark>=0)input.setSelectionRange(start+mark,start+mark);
  accepting=false
 }
 const ruler=document.createElement('canvas').getContext('2d');
 function position(before){
  const style=getComputedStyle(input),lines=before.split('\n'),h=parseFloat(style.lineHeight);
  ruler.font=style.fontSize+' '+style.fontFamily;
  const line=lines.at(-1).replace(/\t/g,'  ');
  const x=input.offsetLeft+parseFloat(style.paddingLeft)+ruler.measureText(line).width-input.scrollLeft;
  const y=input.offsetTop+parseFloat(style.paddingTop)+h*(lines.length-1)-input.scrollTop;
  const height=parent.clientHeight,below=height-y-h;
  box.style.maxHeight=Math.min(220,Math.max(y,below)-4)+'px';
  box.style.left=Math.max(2,Math.min(x,parent.clientWidth-box.offsetWidth-3))+'px';
  box.style.top=Math.max(0,below>=box.offsetHeight+2?y+h+2:y-box.offsetHeight-2)+'px'
 }
 function show(force){
  close();
  if(accepting||input.readOnly||input.selectionStart!==input.selectionEnd||document.activeElement!==input)return;
  end=input.selectionEnd;
  const before=input.value.slice(0,end),result=nerveSuggestions(before,context());
  if(!result?.items.length||!force&&!result.auto)return;
  items=result.items;start=end-result.token.length;
  if(!force&&items.length===1&&items[0].name===result.token&&items[0].code===result.token)return;
  box.replaceChildren(...items.map(({name,hint},i)=>{
   const row=document.createElement('div'),help=document.createElement('small');
   row.setAttribute('role','option');row.id=box.id+'-'+i;
   row.textContent=name;help.textContent=hint;row.append(help);
   row.onmousedown=e=>{e.preventDefault();accept(i)};return row
  }));
  box.hidden=false;position(before);choose(0)
 }
 input.addEventListener('input',e=>{if(e.isComposing||e.inputType==='insertFromPaste')close();else show(false)});
 for(const type of ['blur','pointerdown','compositionstart'])input.addEventListener(type,close);
 input.addEventListener('scroll',()=>{if(!box.hidden)position(input.value.slice(0,end))});
 input.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  const force=(e.ctrlKey||e.metaKey)&&e.code==='Space';
  if(!force&&(box.hidden||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
    !['ArrowDown','ArrowUp','Tab','Enter','Escape'].includes(e.key))){
   if(e.key.length>1&&!['Backspace','Delete'].includes(e.key))close();return
  }
  e.preventDefault();e.stopImmediatePropagation();
  if(force)show(true);
  else if(e.key==='Escape')close();
  else if(e.key==='ArrowDown'||e.key==='ArrowUp')choose(selected+(e.key==='ArrowDown'?1:-1));
  else accept(selected)
 },true);
 return close
}
