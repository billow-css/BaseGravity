import AppKit
import WebKit

// A native toolbar click is not a user activation inside WKWebView. Keep
// capture local to the foreground window and leave buttons/wheel to WebKit.
final class ExploreWindow: NSWindow {
    private var session: Int?
    private var previousMoves = false
    private var dx: CGFloat = 0, dy: CGFloat = 0
    private var sending = false
    private let testing = CommandLine.arguments.contains("--smoke")
    private var web: WKWebView? { contentView as? WKWebView }

    func captureMouse(_ id: Int, at point: [String: Double]) -> Bool {
        guard id > 0, session == nil, let web,
              let x = point["x"], let y = point["y"],
              (0.1...0.9).contains(x), (0.1...0.9).contains(y),
              web.bounds.width > 0, web.bounds.height > 0 else { return false }
        if !testing {
            guard isKeyWindow, NSApp.isActive, isVisible, !isMiniaturized,
                  attachedSheet == nil, let primary = NSScreen.screens.first else { return false }
            let local = NSPoint(x: x * web.bounds.width, y: (web.isFlipped ? y : 1-y) * web.bounds.height)
            let screen = convertPoint(toScreen: web.convert(local, to: nil))
            guard NSScreen.screens.contains(where: { $0.frame.contains(screen) }) else { return false }
            // Quartz uses a top-left origin in display points, also on Retina.
            let center = CGPoint(x: screen.x, y: primary.frame.maxY - screen.y)
            guard CGWarpMouseCursorPosition(center) == .success,
                  CGAssociateMouseAndMouseCursorPosition(0) == .success else { return false }
            NSCursor.hide()
        }
        previousMoves = acceptsMouseMovedEvents
        acceptsMouseMovedEvents = true
        session = id
        return true
    }

    func releaseMouse(_ requested: Int? = nil) {
        guard let id = session, requested == nil || requested == id else { return }
        session = nil
        sending = false
        dx = 0
        dy = 0
        if !testing {
            CGAssociateMouseAndMouseCursorPosition(1)
            NSCursor.unhide()
        }
        acceptsMouseMovedEvents = previousMoves
        if requested == nil {
            web?.callAsyncJavaScript("window.povMouse?.nativeLost(id)", arguments: ["id": id], in: nil, in: .page)
        }
    }

    // At most one WebKit round trip in flight. Preserve the entire movement
    // between acknowledgements even for high polling rate mice.
    func relativeMotion(_ x: CGFloat, _ y: CGFloat) {
        guard let id = session, let web else { return }
        dx += x
        dy += y
        guard !sending, dx != 0 || dy != 0 else { return }
        let args: [String: Any] = ["id": id, "dx": Double(dx), "dy": Double(dy)]
        sending = true
        dx = 0
        dy = 0
        web.callAsyncJavaScript("return window.povMouse?.nativeMotion(id,dx,dy)", arguments: args,
                                in: nil, in: .page) { [weak self] result in
            guard let self, self.session == id else { return }
            self.sending = false
            guard case .success(let value) = result, value as? Bool == true else {
                self.releaseMouse()
                return
            }
            self.relativeMotion(0, 0)
        }
    }

    override func sendEvent(_ event: NSEvent) {
        if session != nil {
            switch event.type {
            case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged:
                relativeMotion(event.deltaX, event.deltaY)
                return
            case .keyDown where event.keyCode == 53:
                // Esc must restore the system pointer even if the web thread is busy.
                releaseMouse()
                return
            default: break
            }
        }
        super.sendEvent(event)
    }

    override func resignKey() {
        releaseMouse()
        super.resignKey()
    }

    override func close() {
        releaseMouse()
        super.close()
    }
}
