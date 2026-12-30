'use strict';
// The scene stays clear during interaction. Only an explicit hold opens the wheel.
function exploreHUD(reticle){
 const panel=document.createElement('div');
 panel.id='exploreHUD';stage.append(panel);
 document.body.classList.add('exploreDesktop');
 const icon=id=>lvIcon(id).outerHTML;
 const labels=['挥手','点头','伸出手','张开双臂'];
 const items=['wave','nod','reach','hug'].map((key,i)=>
  '<div class="gestureOption">'+icon(key)+labels[i]+'</div>').join('');
 panel.innerHTML=`
  <div id="gestureShade" hidden><div id="gestureWheel" role="group" aria-label="玩家手势">
   ${items}<div id="gestureChoice" aria-live="polite"><strong></strong><span></span></div>
  </div></div>`;
 const shade=$('gestureShade'),choice=$('gestureChoice'),footer=$('exploreKeys');
 const options=[...shade.querySelectorAll('.gestureOption')];
 $('keyG').insertAdjacentHTML('afterend','<span id="keyGesture"><kbd>E</kbd> <span role="status">手势</span></span>');
 const tip=$('keyGesture').lastElementChild;
 let timeout;
 function note(msg){
  clearTimeout(timeout);
  tip.textContent=msg;
  timeout=setTimeout(()=>{tip.textContent='手势'},1500)
 }
 function wheel(m,name,count){
  shade.hidden=!m;stage.classList.toggle('gestureOpen',!!m);
  if(!m)return;
  const blocked=i=>count===2||count===1&&i>=2;
  for(const [i,el] of options.entries()){
   el.classList.toggle('picked',m.choice===i);
   el.classList.toggle('blocked',blocked(i))
  }
  const k=m.choice;
  choice.firstChild.textContent=name;
  choice.lastChild.textContent=k<0?'Esc 取消':blocked(k)?'需松开 G':'松开 E 确认';
  const [x]=cam.project(m.actor.top.p);
  $('gestureWheel').classList.toggle('onLeft',x>cam.w*.52)
 }
 function update(linked,overPalm,selecting=false){
  reticle.classList.toggle('overPalm',overPalm);
  reticle.classList.toggle('handLinked',linked);
  footer.classList.toggle('handActive',linked||selecting)
 }
 function clear(){
  wheel(null);update(false,false);
  clearTimeout(timeout);tip.textContent='手势'
 }
 return {note,clear,wheel,update}
}
