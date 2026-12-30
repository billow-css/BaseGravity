import AppKit
import WebKit

@MainActor
final class Preview: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    let testing = CommandLine.arguments.contains("--smoke")
    let controls = DesktopBar()
    let mcp = WorkspaceMCP()
    var window: ExploreWindow!
    var web: WKWebView!
    var downloads = [ObjectIdentifier:(URL,String)]()
    let root = Bundle.main.resourceURL!.appendingPathComponent("Web")
    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "baseGravity")
        config.preferences.isElementFullscreenEnabled = true
        if mcp.available {
            config.userContentController.addUserScript(WKUserScript(source:"window.bgNativeMCP=true;",
                injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        if testing {
            config.websiteDataStore = .nonPersistent()
            config.preferences.inactiveSchedulingPolicy = .none
            config.userContentController.addUserScript(WKUserScript(source:
                "window.bgSmoke=true;window.previewErrors=[];addEventListener('error',e=>previewErrors.push(e.message));",
                injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        web = WKWebView(frame:NSRect(x:0,y:0,width:1280,height:800),configuration:config)
        web.uiDelegate = self
        web.navigationDelegate = self
        window = ExploreWindow(contentRect:web.bounds,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.delegate = self
        controls.send = { [weak self] key in self?.command(key) }
        controls.install(window)
        window.title = "BaseGravity"
        window.contentView = web
        window.contentMinSize = NSSize(width:960,height:600)
        window.isReleasedWhenClosed = false
        if testing {
            DispatchQueue.main.asyncAfter(deadline:.now()+25){exit(2)}
        } else {
            menus()
            window.center()
            window.setFrameAutosaveName("Workspace")
            window.makeKeyAndOrderFront(nil)
            window.makeFirstResponder(web)
            NSApp.activate(ignoringOtherApps:true)
        }
        web.loadFileURL(root.appendingPathComponent("index.html"),allowingReadAccessTo:root)
    }
    func menus(){
        let bar = NSMenu()
        func menu(_ title:String) -> NSMenu {
            let item = bar.addItem(withTitle:title,action:nil,keyEquivalent:"")
            let sub = NSMenu(title:title)
            item.submenu = sub
            return sub
        }
        let app = menu("BaseGravity")
        app.addItem(withTitle:"关于 BaseGravity",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        app.addItem(withTitle:"检查更新…",action:#selector(showUpdates),keyEquivalent:"").target = self
        app.addItem(.separator())
        app.addItem(withTitle:"隐藏",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"退出",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let file = menu("文件")
        for (label,key,id) in [("导入模型…","o","files"),("导入模型文件夹…","i","dir"),("打开场景…","l","sceneFile")] {
            let item = file.addItem(withTitle:label,action:#selector(openInput(_:)),keyEquivalent:key)
            item.target = self
            item.representedObject = id
        }
        file.addItem(.separator())
        file.addItem(withTitle:"关闭窗口",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        let edit = menu("编辑")
        for (title,key,action) in [("撤销","z","undo:"),("剪切","x","cut:"),("复制","c","copy:"),("粘贴","v","paste:"),("全选","a","selectAll:")] {
            edit.addItem(withTitle:title,action:Selector(action),keyEquivalent:key)
        }
        let view = menu("窗口")
        view.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        view.addItem(withTitle:"切换全屏",action:#selector(NSWindow.toggleFullScreen(_:)),keyEquivalent:"f").keyEquivalentModifierMask = [.control,.command]
        NSApp.mainMenu = bar
    }
    @objc func openInput(_ sender:NSMenuItem){
        guard let id = sender.representedObject as? String else {return}
        command(id)
    }
    func applicationWillResignActive(_ notification: Notification) { window?.releaseMouse() }
    func applicationWillTerminate(_ notification: Notification) { mcp.stop(); window?.releaseMouse() }
    func windowWillBeginSheet(_ notification: Notification) { window.releaseMouse() }
    func windowWillMiniaturize(_ notification: Notification) { window.releaseMouse() }
    func windowWillMove(_ notification: Notification) { window.releaseMouse() }
    func windowWillStartLiveResize(_ notification: Notification) { window.releaseMouse() }
    func windowDidChangeScreen(_ notification: Notification) { window.releaseMouse() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { mcp.stop(); window.releaseMouse() }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { window.releaseMouse() }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
    func webView(_ view:WKWebView,runOpenPanelWith p:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void){
        let panel = NSOpenPanel()
        panel.canChooseDirectories = p.allowsDirectories
        panel.canChooseFiles = !p.allowsDirectories
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        panel.beginSheetModal(for:window){completionHandler($0 == .OK ? panel.urls:nil)}
    }
    func webView(_ view:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void){
        let box = NSAlert()
        box.messageText = message
        box.addButton(withTitle:"确定")
        box.addButton(withTitle:"取消")
        box.beginSheetModal(for:window){completionHandler($0 == .alertFirstButtonReturn)}
    }
    func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        let url = action.request.url
        if action.shouldPerformDownload && (url?.scheme == "blob" || url?.scheme == "data") {decisionHandler(.download);return}
        if testing {print("navigate",url as Any)}
        decisionHandler(url?.isFileURL == true && url?.path == root.appendingPathComponent("index.html").path ? .allow:.cancel)
    }
    func webView(_ view:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate = self}
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping (URL?)->Void){
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        downloads[ObjectIdentifier(download)] = (url,(suggestedFilename as NSString).lastPathComponent)
        completionHandler(url)
    }
    func downloadDidFinish(_ download:WKDownload){
        guard let (url,filename) = downloads.removeValue(forKey:ObjectIdentifier(download)) else{return}
        let panel = NSSavePanel()
        panel.nameFieldStringValue = filename
        panel.beginSheetModal(for:window){result in
            defer {try? FileManager.default.removeItem(at:url)}
            guard result == .OK,let dst = panel.url else{return}
            do {try Data(contentsOf:url,options:.mappedIfSafe).write(to:dst,options:.atomic)}
            catch {NSApp.presentError(error)}
        }
    }
    func download(_ download:WKDownload,didFailWithError error:Error,resumeData:Data?){
        if let (url,_) = downloads.removeValue(forKey:ObjectIdentifier(download)){try? FileManager.default.removeItem(at:url)}
        NSApp.presentError(error)
    }
    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!){
        guard testing else{return}
        print("loaded")
        view.callAsyncJavaScript("""
        for(let i=0;i<80&&!window.BGDesktop&&!previewErrors.length;i++)
          await new Promise(r=>setTimeout(r,100));
        if(previewErrors.length) return JSON.stringify(previewErrors);
        if(!window.BGDesktop)throw Error(document.body.innerText.slice(0,200));
        await new Promise(r=>setTimeout(r,600));
        if(!document.body.classList.contains('nativeBar'))throw Error('Native toolbar unavailable');
        const before=$('grid').checked;
        BGDesktop.action('grid');
        if($('grid').checked===before)throw Error('Control bridge');
        BGDesktop.action('grid');
        const inspector=()=>$('inspectorSwitch').getAttribute('aria-expanded');
        const expanded=inspector();
        BGDesktop.action('inspector');
        if(inspector()===expanded)throw Error('Inspector bridge');
        BGDesktop.action('inspector');
        if(inspector()!==expanded)throw Error('Inspector restore');
        if (!crypto.subtle || parseInt(getComputedStyle(document.querySelector('main')).top)!==0)
          throw Error('Update verification or native viewport unavailable');
        const until=async (check,label)=>{
          for(let i=0;i<80;i++){
            if(check())return;
            await new Promise(r=>setTimeout(r,20))
          }
          throw Error('Explore '+label)
        };
        const send=op=>webkit.messageHandlers.baseGravity.postMessage({op});
        BGDesktop.action('explore');
        await until(()=>povMouse.active&&!$('reticle').hidden,'capture');
        const key=(target,type,options={})=>target.dispatchEvent(new KeyboardEvent(type,{
          code:'KeyW',key:'w',bubbles:true,cancelable:true,...options
        }));
        const stage=$('stage');
        if(document.activeElement!==stage || key(stage,'keydown') || !held.has('KeyW') ||
           key(stage,'keydown',{repeat:true}))throw Error('Explore keyboard capture');
        key(stage,'keyup');
        if(held.has('KeyW') || !key(stage,'keydown',{metaKey:true}) ||
           !key(stage,'keydown',{isComposing:true}))throw Error('Explore key release or shortcut');
        const input=document.createElement('textarea');
        document.body.append(input);
        if(!key(input,'keydown') || held.has('KeyW'))throw Error('Editor input intercepted');
        input.remove();
        const angle=yaw;
        await send('smoke_motion');
        await until(()=>Math.abs(yaw-angle+.25)<1e-6,'relative deltas');
        await send('smoke_release');
        await until(()=>!povMouse.active&&$('reticle').hidden,'native release');
        BGDesktop.action('explore');
        await until(()=>povMouse.active,'recapture');
        BGDesktop.action('work');
        if(povMouse.active||!$('reticle').hidden)throw Error('Explore Work release');
        BGDesktop.action('explore');
        await until(()=>povMouse.active,'recapture after Work');
        BGDesktop.action('work');
        if(online){
          BGDesktop.action('updates');
          for(let i=0;i<120&&$('bgCheck').disabled;i++)await new Promise(r=>setTimeout(r,100));
          const text=$('bgStatus').textContent;
          if(!$('updateSheet').open || $('bgCheck').disabled || text.includes('无法'))throw Error(text);
          $('bgClose').click()
        }
        if(window.bgNativeMCP){
          $('bgMCP').click();
          const toggle=document.querySelector('.bgMCP footer button');
          toggle.click();
          await until(()=>!toggle.disabled,'MCP launch');
          if($('bgMCP').dataset.live!=='true')throw Error('MCP '+document.querySelector('.bgMCP [role=status]').textContent);
          const [url,key]=[...document.querySelectorAll('.bgMCP input[readonly]')].map(el=>el.value);
          if(!url.startsWith('http://127.0.0.1:')||!key)throw Error('Missing local MCP endpoint');
          toggle.click();document.querySelector('.bgMCP').close();
        }
        await libraryStorage().list();
        const {model,sim:r}=makeBall();
        const s=r.surface=hybridSurface(model,r);
        for(let i=0;i<120;i++){s.advance(1/120,true);r.step(1/120,9.8);s.sync();s.display(true)}
        if(!gpu||!window.studio||!world.getContext('webgl2')||!r.top.p.every(Number.isFinite)||previewErrors.length)
          throw Error(JSON.stringify(previewErrors));
        return (online?$('bgStatus').textContent+' + ':'')+'SwiftUI bridge + Explore capture + keyboard + WebGL2 + IndexedDB + studio + '+s.backend+' 120 steps';
        """,arguments:["online":CommandLine.arguments.contains("--online")],in:nil,in:.page){result in
            switch result {
            case .success(let value): print(value);exit(self.controls.state != nil && String(describing:value).contains("120 steps") ? 0:1)
            case .failure(let error): print(error as NSError);exit(1)
            }
        }
    }
}
@main
@MainActor
struct Runner {
    static func main(){
        let app = NSApplication.shared
        let preview = Preview()
        app.delegate = preview
        app.setActivationPolicy(preview.testing ? .prohibited:.regular)
        withExtendedLifetime(preview){app.run()}
    }
}
