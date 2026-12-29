import UIKit
import WebKit

private func checkpoint(_ state:String) {
    guard CommandLine.arguments.contains("--verify-pad") else { return }
    let path = URL.documentsDirectory.appendingPathComponent("pad-start.txt")
    let previous = state == "application" ? "" : (try? String(contentsOf:path, encoding:.utf8)) ?? ""
    try? Data((previous+state+"\n").utf8).write(to:path,options:.atomic)
}

@main
final class App: UIResponder, UIApplicationDelegate {
    private var restored: UIWindow?
    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey:Any]?) -> Bool {
        checkpoint("application")
        let center = NotificationCenter.default
        center.addObserver(self,selector:#selector(activate(_:)),name:UIScene.didActivateNotification,object:nil)
        center.addObserver(self,selector:#selector(deactivate(_:)),name:UIScene.willDeactivateNotification,object:nil)
        center.addObserver(self,selector:#selector(disconnect(_:)),name:UIScene.didDisconnectNotification,object:nil)
        return true
    }
    // A restored 1.x scene may have no configuration name and no connected delegate.
    @objc private func activate(_ note:Notification) {
        guard let scene = note.object as? UIWindowScene, scene.session.role == .windowApplication,
              !scene.windows.contains(where:{ $0.rootViewController is Studio }) else { return }
        checkpoint("restore")
        restored = Scene.makeWindow(scene)
    }
    @objc private func deactivate(_ note:Notification) {
        guard let scene = note.object as? UIWindowScene, restored?.windowScene === scene else { return }
        (restored?.rootViewController as? Studio)?.interrupt()
    }
    @objc private func disconnect(_ note:Notification) {
        if let scene = note.object as? UIWindowScene, restored?.windowScene === scene { restored = nil }
    }
    func application(_ app: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        checkpoint("configure")
        let config = UISceneConfiguration(name: "Workspace", sessionRole: session.role)
        config.delegateClass = Scene.self
        return config
    }
}

final class Scene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        checkpoint("scene")
        guard let scene = scene as? UIWindowScene else { return }
        window = Self.makeWindow(scene)
    }
    static func makeWindow(_ scene:UIWindowScene) -> UIWindow {
        let win = UIWindow(windowScene: scene)
        win.rootViewController = Studio()
        win.makeKeyAndVisible()
        return win
    }
    func sceneWillResignActive(_ scene: UIScene) {
        (window?.rootViewController as? Studio)?.interrupt()
    }
}

final class Studio: UIViewController, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    let folder = Bundle.main.resourceURL!.appendingPathComponent("Web")
    var web: WKWebView!
    var picks = ""
    var downloads = [ObjectIdentifier:URL]()
    var importJob: Task<Void,Never>?
    var verification = CommandLine.arguments.contains("--verify-pad")
    private var cover: UILabel?
    private var recovered = false

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.left, .right, .bottom] }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red:0.093, green:0.11, blue:0.145, alpha:1)
        launch()
    }
    func launch() {
        checkpoint("load")
        if let web {
            web.configuration.userContentController.removeScriptMessageHandler(forName:"padHost")
            web.removeFromSuperview()
        }
        let config = WKWebViewConfiguration()
        if verification {
            config.websiteDataStore = .nonPersistent()
            config.userContentController.addUserScript(WKUserScript(
                source:"window.verifyPad=true;", injectionTime:.atDocumentStart, forMainFrameOnly:true))
        }
        config.userContentController.add(self, name:"padHost")
        config.allowsInlineMediaPlayback = true
        config.preferences.isElementFullscreenEnabled = false
        web = WKWebView(frame:view.bounds, configuration:config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.isMultipleTouchEnabled = true
        web.allowsLinkPreview = false
        web.autoresizingMask = [.flexibleWidth,.flexibleHeight]
        view.addSubview(web)
        cover?.removeFromSuperview()
        do {
            let label = UILabel(frame:view.bounds)
            label.autoresizingMask = [.flexibleWidth,.flexibleHeight]
            label.textAlignment = .center
            label.textColor = .white
            label.backgroundColor = view.backgroundColor
            label.text = verification ? "正在验证 BaseGravity…" : "正在载入 BaseGravity…"
            cover = label
            view.addSubview(label)
        }
        let entry = folder.appendingPathComponent("index.html")
        guard FileManager.default.isReadableFile(atPath:entry.path) else {
            failed("找不到离线工作区")
            return
        }
        web.loadFileURL(entry, allowingReadAccessTo:folder)
    }
    private func localPage(_ url: URL?) -> Bool {
        guard let url, url.isFileURL else { return false }
        return url.resolvingSymlinksInPath().path == folder.appendingPathComponent("index.html").resolvingSymlinksInPath().path
    }
    private func failed(_ reason:String) {
        checkpoint(reason)
        cover?.text = "载入失败 · " + reason
    }
    func webView(_ view:WKWebView,didFinish navigation:WKNavigation!) {
        checkpoint("finish")
        view.evaluateJavaScript("JSON.stringify([document.readyState,!!window.pad?.refresh,!!window.castScene,innerWidth,innerHeight,window.padErrors?.slice(0,3)])") { [weak self] result,err in
            guard let self,view === self.web else { return }
            if let result = result as? String { checkpoint(result) }
            if let err { self.failed(err.localizedDescription);return }
            if !self.verification {
                self.cover?.removeFromSuperview()
                self.cover=nil
            }
        }
    }
    func webView(_ view:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error) {
        failed(error.localizedDescription)
    }
    func webView(_ view:WKWebView,didFail navigation:WKNavigation!,withError error:Error) {
        failed(error.localizedDescription)
    }
    func interrupt() { web?.evaluateJavaScript("window.pad?.interrupt()") }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              localPage(message.frameInfo.request.url),
              let data = message.body as? [String:Any], let op = data["op"] as? String else { return }
        if op == "open", let target = data["target"] as? String { pick(target) }
        if op == "verification", verification, let value = data["result"] as? String {
            let dest = URL.documentsDirectory.appendingPathComponent("pad-test.json")
            try? Data(value.utf8).write(to: dest, options:.atomic)
            verification = false
            launch()
        }
    }
    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.shouldPerformDownload && (url?.scheme == "blob" || url?.scheme == "data") {
            decisionHandler(.download)
        } else {
            let valid = localPage(url)
            checkpoint(valid ? "navigation" : "blocked")
            decisionHandler(valid ? .allow : .cancel)
        }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === web else { return }
        guard !recovered else { failed("页面进程意外退出");return }
        recovered = true
        launch()
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title:"BaseGravity",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"取消",style:.cancel){_ in completionHandler(false)})
        alert.addAction(UIAlertAction(title:"确定",style:.default){_ in completionHandler(true)})
        present(alert,animated:true)
    }
}
