// Build the runtime shell before application scripts bind its controls.
const shellMarkup = `<header><div class="brand"></div><div class="tools"></div></header>
<main><div id="stage" data-player="no" tabindex="-1" aria-label="模拟视口，Tab 切换 Work 和 Explore，Q 打开资产库，Home 复位视角"><canvas id="world"></canvas><canvas id="overlay"></canvas>
<div id="readout"><i id="dot"></i><span id="state">载入中</span><span id="time">0.00 s</span></div>

<div id="meter"><strong id="contactArea">等待接触</strong><div id="pressureRow" class="row"><span><b id="mm">0.0</b> mm</span><span id="load">0.0 N</span></div><div class="rail"><i id="bar"></i></div><small id="depthInfo">局部压缩量 · 模拟反力</small></div>
<div id="holdMenu" role="dialog" aria-labelledby="holdHeading" hidden>
<div class="row"><strong id="holdHeading">选择支撑姿态</strong><button id="closeHold" aria-label="关闭姿态选择">✕</button></div>
<div class="row"><button id="cradle">横向托举<small>支撑腰背与膝部</small></button><button id="upright">直立支撑<small>面向角色，支撑腰背</small></button><button id="lying">后仰支撑<small>视角后仰 · A / D 侧转</small></button><button id="prone">俯身支撑<small>角色仰卧 · A / D 侧转</small></button></div>
</div>
<span id="playerMove" hidden></span>
<div id="msg">正在载入模型…</div></div>
<aside><section><div class="row"><strong id="name">本地模型</strong><span class="badge">PMX</span></div>
<div id="stats"></div><p id="privacy" hidden>模型和贴图保存在本机</p><select id="variants" hidden style="width:100%;margin-top:10px"></select>
</section>
<section><label class="row">实验性玩法<input id="experimentalPlay" type="checkbox" autocomplete="off"></label></section>
<section id="probePanel">
<p id="help">按住左键施力，拖动可抓取。</p>
<label class="row" for="power">按压力度<output id="powerOut"></output></label><input type="range" id="power" min="5" max="100" value="68" aria-label="按压力度">
<label class="row" for="rightPower">右键力度<output id="rightPowerOut">100%</output></label>
<input type="range" id="rightPower" min="20" max="200" step="5" value="100" title="调节右键施力和滑动强度">
<label class="row" for="radius">接触半径<output id="radiusOut"></output></label><input type="range" id="radius" min="3" max="18" value="9" aria-label="接触半径">
<label class="row" for="spring">表面刚度<output id="springOut"></output></label><input type="range" id="spring" min="80" max="1200" value="480" aria-label="表面刚度">
<label class="row" for="dragF">表面摩擦<output id="dragFOut"></output></label><input type="range" id="dragF" min="0" max="100" value="50" aria-label="表面摩擦">
<label class="row" for="cloth">衣物松量<output id="clothOut"></output></label><input type="range" id="cloth" min="0" max="100" value="72" aria-label="衣物松量">
<label class="row">形变热图<input type="checkbox" id="heat" checked></label>
<label class="row">内部支撑<input type="checkbox" id="support"></label>
</section><section id="motionPanel">
<h2>动作控制</h2>
<label class="row">视线跟随<input type="checkbox" id="gaze" checked></label>
<label class="row">触碰反应<input type="checkbox" id="response" checked></label>
<input id="vmdFile" type="file" accept=".vmd,.pmx,.json" multiple hidden>
<button type="button" id="vmdLoad" title="选择一个 VMD，可同时选用源 PMX 和动作标注 JSON" style="width:100%;margin-top:9px">导入 VMD 动作</button>
<div id="vmdOptions" hidden>
<p id="vmdTitle" style="overflow-wrap:anywhere"></p>
<div class="row"><button id="vmdPlay">播放动作</button><button id="vmdClear">卸载</button></div>
<label class="row" title="按当前角色规划整段动作。关闭后由所选内核跟随原动作。">兼容轨迹<input id="vmdAdapt" type="checkbox" checked></label>
<small id="vmdStatus" role="status"></small>
<label class="row" for="vmdTime">进度<output id="vmdClock"></output></label>
<input id="vmdTime" type="range" min="0" max="1" step="any" title="方向键逐帧，Shift + 方向键逐物理步">
<label class="row" for="vmdWeight">动作跟随强度<output id="vmdPercent"></output></label>
<input type="range" min="0" max="100" id="vmdWeight" value="80">
<label class="row">循环播放<input type="checkbox" id="vmdLoop" checked></label>
<details id="vmdGuides">
<summary>动作参考</summary>
<small>可选。源 PMX 用于判断原手势，JSON 可指定拍手、抱胸和触头的时段。</small>
<input type="file" id="vmdGuideFiles" accept=".pmx,.json" multiple hidden>
<output id="vmdGuideNames"></output>
<div class="row"><button type="button" id="vmdAddGuide">选择 PMX / JSON</button><button type="button" id="vmdResetGuide">清除</button></div>
</details>
</div>
</section>
<section id="joints">
<div class="row"><h2>关节调节</h2><span id="profileName">自然</span></div>
<div class="row">平衡状态<small id="balanceState">已关闭</small><input id="activeRag" type="checkbox" hidden disabled></div>
<label class="row">倒地后自动起身<input type="checkbox" id="autoRise" checked disabled></label>
<label class="row" for="musclePower">驱动力度<output id="muscleValue">100%</output></label>
<input id="musclePower" type="range" min="30" max="150" value="100" step="5" disabled>
<div id="profiles" role="group" aria-label="关节预设"><button data-preset="loose">松软</button><button data-preset="natural">自然</button><button data-preset="firm">偏硬</button></div>
<label for="stiffness" class="row">关节刚度<small>回正力度</small><output id="stiffnessOut"></output></label>
<input type="range" aria-label="关节刚度" id="stiffness" min="0" max="100">
<label for="friction" class="row">关节阻尼<small>抑制摆动</small><output id="frictionOut"></output></label>
<input type="range" aria-label="关节阻尼" id="friction" min="0" max="100">
<label for="freeRange" class="row">自然活动范围<small>占结构极限</small><output id="freeRangeOut"></output></label>
<input type="range" aria-label="自然活动范围" id="freeRange" min="10" max="100" title="占结构极限的比例，超过后开始产生阻力">
<label for="compliance" class="row">超限柔顺度<small>越高越软</small><output id="complianceOut"></output></label>
<input type="range" aria-label="超限柔顺度" id="compliance" min="0" max="100" title="只改变缓冲区的阻力，越高越容易弯曲">
<label for="range" class="row">结构极限<small>最大弯曲</small><output id="rangeOut"></output></label>
<input type="range" aria-label="结构极限" id="range" min="10" max="100" title="按各关节基准角度缩放，继承旧版活动范围">
<p id="angles"></p></section>
<section><label for="softness" class="row">耳朵与飘带柔软度<output id="softnessOut"></output></label>
<input type="range" aria-label="柔软度" id="softness" value="80" min="0" max="100" style="margin-bottom:10px">
<p>调高后更容易垂落，回弹更小。</p></section>
<section><h2>物理参数</h2>
<label class="row">重力<output id="gravOut"></output></label><input aria-label="重力" type="range" min="0" max="25" step=".1" value="9.8" id="grav">
<label class="row">时间倍率<output id="speedOut"></output></label><input aria-label="时间倍率" type="range" min=".1" max="2" step=".1" value="1" id="speed">
<label class="row">起始高度<output id="heightOut"></output></label><input aria-label="起始高度" type="range" min="0" max="3" step=".1" value="0" id="height">
<label class="row">推力方向<select id="direction"><option>随机</option><option>向前</option><option>向后</option><option>向左</option><option>向右</option><option>向上</option></select></label></section>
<section><h2>视图</h2>
<label class="row">显示骨架<input id="skeleton" type="checkbox"></label>
<label class="row">身体碰撞体<input id="colliders" type="checkbox"></label>
<label class="row">地面网格<input id="grid" type="checkbox" checked></label>
<label class="row">镜头跟随<input id="follow" type="checkbox" checked></label></section>
<section id="shortcutGuide"></section></aside></main>
<input type="file" id="files" accept=".pmx,.vrm,.glb,.fbx,image/*" multiple hidden><input type="file" id="dir" webkitdirectory multiple hidden>
`;
document.body.insertAdjacentHTML("afterbegin", shellMarkup);
