import AppKit
import WebKit

extension Preview: WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping @MainActor (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              message.frameInfo.request.url?.standardizedFileURL == root.appendingPathComponent("index.html").standardizedFileURL,
              let args = message.body as? [String: Any], let op = args["op"] as? String else {
            reply(nil, "Unknown desktop client"); return
        }
        switch op {
        case "smoke_motion" where testing:
            window.relativeMotion(30, 2)
            window.relativeMotion(45, 3)
            window.relativeMotion(25, -5)
            reply(true, nil)
        case "smoke_release" where testing:
            window.releaseMouse()
            reply(true, nil)
        case "mouse":
            guard let id = args["session"] as? Int else { reply(false, nil); return }
            if let point = args["point"] as? [String:Double] {
                reply(window.captureMouse(id, at: point), nil)
            } else {
                window.releaseMouse(id)
                reply(true, nil)
            }
        case "state":
            do {
                let data = try JSONSerialization.data(withJSONObject: args["state"] as? [String:Any] ?? [:])
                let next = try JSONDecoder().decode(BarState.self, from: data)
                if next.dark != controls.state?.dark {
                    window.appearance = NSAppearance(named: next.dark ? .darkAqua : .aqua)
                }
                controls.state = next
                reply(true, nil)
            } catch { reply(nil, error.localizedDescription) }
        case "mcp_start":
            Task {
                do { reply(try await mcp.start(), nil) }
                catch { reply(nil, error.localizedDescription) }
            }
        case "mcp_stop":
            mcp.stop()
            reply(true, nil)
        case "open_releases":
            NSWorkspace.shared.open(URL(string:"https://github.com/billow-css/BaseGravity/releases")!)
            reply(true, nil)
        case "release_data":
            let asset = args["asset"] as? String
            Task {
                do { reply(try await Self.getRelease(asset), nil) }
                catch { reply(nil, error.localizedDescription) }
            }
        default: reply(nil, "Unsupported desktop command")
        }
    }

    static func getRelease(_ asset: String?) async throws -> String {
        let base = "https://github.com/billow-css/BaseGravity/releases"
        let url: String
        if let asset {
            if asset == "feed" { url = base + ".atom" }
            else {
                guard asset.range(of: #"^[A-Za-z0-9][A-Za-z0-9._-]{0,100}/BaseGravity-Workspace-b[0-9]+\.bgupdate$"#,
                                  options: .regularExpression) != nil else { throw URLError(.badURL) }
                url = base + "/download/" + asset
            }
        } else { url = "https://api.github.com/repos/billow-css/BaseGravity/releases?per_page=50" }
        let limit = asset == nil || asset == "feed" ? 2_097_152 : 8_388_608
        var request = URLRequest(url: URL(string: url)!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 45)
        request.setValue("BaseGravity-Desktop", forHTTPHeaderField: "User-Agent")
        request.setValue(asset == nil ? "application/vnd.github+json" : "*/*", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url?.scheme == "https",
              data.count <= limit, let result = String(data:data, encoding:.utf8) else { throw URLError(.badServerResponse) }
        return result
    }

    func command(_ name: String) {
        window.makeFirstResponder(web)
        web.callAsyncJavaScript("window.BGDesktop?.action(key)", arguments: ["key": name], in: nil, in: .page)
    }

    @objc func showUpdates() { command("updates") }
}
