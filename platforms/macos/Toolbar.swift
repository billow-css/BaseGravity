import SwiftUI
import AppKit
import WebKit

struct BarState: Decodable {
    let pov, grid, bones, colliders, inspector, canRecord, load, notice, locked, clean, dark: Bool
    let phase, hint, video: String
    let shade: Int
}

@MainActor
final class DesktopBar: NSObject, ObservableObject, NSToolbarDelegate {
    @Published var state: BarState?
    var send: (String) -> Void = { _ in }
    private let modes = NSToolbarItem.Identifier("modes")
    private let tools = NSToolbarItem.Identifier("tools")
    func install(_ window: NSWindow) {
        let bar = NSToolbar(identifier: "BaseGravity.workspace")
        bar.delegate = self
        bar.displayMode = .iconOnly
        bar.allowsUserCustomization = false
        window.titleVisibility = .hidden
        window.toolbarStyle = .unified
        window.toolbar = bar
    }
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [modes, .flexibleSpace, tools]
    }
    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarAllowedItemIdentifiers(toolbar)
    }
    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier key: NSToolbarItem.Identifier,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        guard key == modes || key == tools else { return nil }
        let item = NSToolbarItem(itemIdentifier: key)
        item.label = key == modes ? "工作区" : "视口工具"
        let content = WorkspaceControls(bar: self, leading: key == modes)
            .frame(width: key == modes ? 232 : 458, height: 32)
        item.view = NSHostingView(rootView: content)
        item.isBordered = false
        return item
    }
}

struct WorkspaceControls: View {
    @ObservedObject var bar: DesktopBar
    let leading: Bool
    private func tool(_ key: String, _ symbol: String, _ label: String, _ on: Bool = false) -> some View {
        Button(action: { bar.send(key) }) {
            Image(systemName: symbol)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(on ? Color.accentColor : Color.primary)
                .frame(width: 28, height: 26)
                .background(on ? Color.accentColor.opacity(0.13) : .clear, in: RoundedRectangle(cornerRadius: 6))
                .contentShape(Rectangle())
        }.buttonStyle(.plain).help(label).accessibilityLabel(label)
    }
    var body: some View {
        Group {
            if let s = bar.state {
                if leading {
                    HStack(spacing: 12) {
                        Picker("工作区", selection: Binding(get: { s.pov }, set: { bar.send($0 ? "explore" : "work") })) {
                            Text("Work").tag(false)
                            Text("Explore").tag(true)
                        }.pickerStyle(.segmented).labelsHidden().frame(width: 153).help("切换工作区 · Tab")
                        HStack(spacing: 5) {
                            Circle().fill(["active": Color.green, "passive": .blue, "compat": .orange][s.phase] ?? .secondary)
                                .frame(width: 7, height: 7)
                            Text(["active": "主动", "passive": "被动", "compat": "兼容"][s.phase] ?? "待机")
                                .font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
                        }.help(s.hint)
                        Spacer(minLength: 0)
                    }
                } else {
                    HStack(spacing: 3) {
                        Spacer(minLength: 0)
                        if s.load { tool("cancel", "xmark.circle", "取消加载") }
                        if !s.clean {
                            tool("wire", "cube", "线框", s.shade == 0)
                            tool("solid", "cube.fill", "实体", s.shade == 1)
                            tool("render", "circle.lefthalf.filled", "渲染", s.shade == 2)
                            Divider().frame(height: 17).padding(.horizontal, 4)
                            tool("home", "scope", "复位视角 · Home")
                            tool("grid", "grid", "网格", s.grid)
                            tool("bones", "figure.stand", "骨架", s.bones)
                            tool("colliders", "square.on.circle", "碰撞体", s.colliders)
                            Divider().frame(height: 17).padding(.horizontal, 4)
                            tool("capture", "camera", "截图 · ⌥S")
                            tool("record", s.video == "idle" ? "record.circle" : "stop.circle.fill",
                                 s.video == "idle" ? "录像 · ⌥R" : "停止录像或取消倒计时", s.video != "idle")
                                .disabled(!s.canRecord)
                            tool("inspector", "sidebar.right", "属性", s.inspector)
                        }
                        tool("clean", s.clean ? "eye.slash" : "eye", s.clean ? "显示界面" : "隐藏界面")
                        tool("updates", "arrow.triangle.2.circlepath", "版本与更新")
                            .overlay(alignment: .topTrailing) {
                                if s.notice { Circle().fill(Color.accentColor).frame(width: 7, height: 7).allowsHitTesting(false) }
                            }
                    }
                }
            } else {
                Text(leading ? "BaseGravity" : "").font(.headline)
            }
        }.disabled(bar.state?.locked ?? true)
    }
}
