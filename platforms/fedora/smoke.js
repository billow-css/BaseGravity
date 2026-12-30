// Injected only when the Linux shell is launched with --smoke.
(() => {
 if (location.protocol !== 'tauri:' || window.top !== window) return;
 window.bgSmoke = true;
 const finish = (ok, detail) => window.__TAURI__.core.invoke('smoke_done', {ok, detail});
 const errors = [];
 window.addEventListener('error', event => errors.push(event.message));
 window.addEventListener('DOMContentLoaded', async () => {
  try {
   const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
   for(let i=0; i<250 && !window.BGDesktop && !errors.length; ++i) await wait(100);
   await wait(500);
   if (!window.BGDesktop || errors.length) throw Error(errors[0] || document.body.innerText.slice(0,250));
   if (BGBundle.platform !== 'fedora' || BGDesktop.version !== BGBundle.build)
    throw Error('Unexpected desktop bundle');
   if (!crypto.subtle || !window.studio || !window.worldKernel || !world.getContext('webgl2'))
    throw Error('Missing Web Crypto, studio, physics or WebGL 2');
   await crypto.subtle.importKey('jwk', BGBundle.publicKey, {name:'ECDSA',namedCurve:'P-256'}, false, ['verify']);
   await libraryStorage().list();
   const grid = document.getElementById('grid'), initial = grid.checked;
   BGDesktop.action('grid');
   if (grid.checked === initial) throw Error('Desktop action did not reach workspace');
   BGDesktop.action('grid');
   const {model,sim:r}=makeBall();
   const s=r.surface=hybridSurface(model,r);
   for(let i=0;i<120;i++){s.advance(1/120,true);r.step(1/120,9.8);s.sync();s.display(true)}
   if (!r.top.p.every(Number.isFinite) || errors.length) throw Error(errors[0] || 'Physics diverged');
   await finish(true, 'Fedora '+BGBundle.desktop+' workspace '+BGBundle.workspace+' b'+BGDesktop.version+
    ' WebGL2 Web Crypto IndexedDB desktop action '+s.backend+' 120 steps');
  } catch (error) { await finish(false, String(error)); }
 }, {once:true});
})();
