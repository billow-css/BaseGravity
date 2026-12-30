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
    private var cursorCenter: NSPoint?
    private var cursorWatch: Timer?
    private var canCapture: Bool {
        isKeyWindow && NSApp.isActive && isVisible && !isMiniaturized && attachedSheet == nil
    }

    // Disconnect before warping so physical movement cannot carry the cursor
    // off the stage between the two calls. Quartz uses a top-left origin.
    private func pinCursor(to point: NSPoint) -> Bool {
        guard canCapture, let primary = NSScreen.screens.first,
              NSScreen.screens.contains(where: { $0.frame.contains(point) }),
              CGAssociateMouseAndMouseCursorPosition(0) == .success else { return false }
        let location = CGPoint(x: point.x, y: primary.frame.maxY - point.y)
        guard CGWarpMouseCursorPosition(location) == .success else {
            CGAssociateMouseAndMouseCursorPosition(1)
            return false
        }
        return true
    }

    // An escaped cursor may no longer send this window mouseMoved events.
    // Only re-pin on actual drift, never warp on every relative delta.
    @objc private func checkCursor() {
        guard session != nil, let center = cursorCenter else { return }
        guard canCapture else { releaseMouse(); return }
        let point = NSEvent.mouseLocation
        if abs(point.x - center.x) > 1 || abs(point.y - center.y) > 1 {
            if !pinCursor(to: center) { releaseMouse() }
        }
    }

    func captureMouse(_ id: Int, at point: [String: Double]) -> Bool {
        guard id > 0, session == nil, let web,
              let x = point["x"], let y = point["y"],
              (0.1...0.9).contains(x), (0.1...0.9).contains(y),
              web.bounds.width > 0, web.bounds.height > 0 else { return false }
        if !testing {
            guard canCapture else { return false }
            let local = NSPoint(x: x * web.bounds.width, y: (web.isFlipped ? y : 1-y) * web.bounds.height)
            let screen = convertPoint(toScreen: web.convert(local, to: nil))
            guard pinCursor(to: screen) else { return false }
            cursorCenter = screen
            NSCursor.hide()
            let watch = Timer(timeInterval: 0.05, target: self, selector: #selector(checkCursor),
                              userInfo: nil, repeats: true)
            cursorWatch = watch
            RunLoop.main.add(watch, forMode: .common)
        }
        previousMoves = acceptsMouseMovedEvents
        acceptsMouseMovedEvents = true
        session = id
        return true
    }

    func releaseMouse(_ requested: Int? = nil) {
        guard let id = session, requested == nil || requested == id else { return }
        session = nil
        cursorWatch?.invalidate()
        cursorWatch = nil
        cursorCenter = nil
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

    // WebKit has already had the event. Only swallow unhandled printable
    // input from the captured game surface, never intercept key equivalents.
    override func keyDown(with event: NSEvent) {
        if session != nil, attachedSheet == nil,
           event.modifierFlags.intersection([.command, .control, .option]).isEmpty,
           let web, let view = firstResponder as? NSView, view === web || view.isDescendant(of: web),
           let key = event.charactersIgnoringModifiers, key.count == 1,
           key.first?.isLetter == true || key.first?.isNumber == true || key == " " { return }
        super.keyDown(with: event)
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
