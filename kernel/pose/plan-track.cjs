'use strict';
const {skeleton}=require('./reference.cjs');
const {sampleAll,generate}=require('./sequence.cjs');
const {finalize}=require('./audit.cjs');

// Both hosts already sampled the target, with the live asset's limits
// in the desktop case. Keep intent inference and final checks identical.
function planTrack(api,data,asset,clip,frames,progress,end){
 let annotations,source;
 if(data.annotations){
  if(data.annotations.byteLength>1024*1024)throw Error('动作标注限 1 MB');
  try{annotations=JSON.parse(new TextDecoder().decode(data.annotations))}
  catch{throw Error('动作标注需要有效的 JSON')}
 }
 if(data.source){
  const ref=skeleton(api,data.source);
  source={body:ref.body,frames:sampleAll(ref,clip,progress('分析源骨架',.12,.04))}
 }
 const split=.16+(end-.16)*2/3;
 const result=generate(asset,frames,{source,annotations,progress:progress('求解重叠窗口',.16,split-.16)});
 return finalize(asset,frames,result,progress('复核帧间路径',split,end-split))
}
module.exports={planTrack};
