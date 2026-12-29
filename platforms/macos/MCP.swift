import Foundation

// Launched by the Work panel only. Web content cannot supply a program, path or arguments.
@MainActor
final class WorkspaceMCP {
    private let script = Bundle.main.url(forResource: "mcp", withExtension: "cjs")
    private var process: Process?
    private var input: Pipe?
    var available: Bool { script != nil }

    func stop() {
        input?.fileHandleForWriting.closeFile()
        input = nil
        if let child = process, child.isRunning { child.terminate() }
        process = nil
    }

    func start() async throws -> String {
        guard let script else { throw Failure("当前构建未包含 MCP 服务") }
        guard let path = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
                .first(where: FileManager.default.isExecutableFile(atPath:)) else {
            throw Failure("需要安装 Node.js 22 或更高版本")
        }
        stop()
        let child = Process(), output = Pipe(), parent = Pipe()
        child.executableURL = URL(fileURLWithPath: path)
        child.currentDirectoryURL = script.deletingLastPathComponent()
        child.arguments = [script.path, "--native"]
        child.environment = ["BASEGRAVITY_MCP_PORT": "0"]
        child.standardOutput = output
        child.standardInput = parent
        try child.run()
        process = child
        input = parent
        let timer = Task {
            try await Task.sleep(nanoseconds: 8_000_000_000)
            if self.process === child { self.stop() }
        }
        defer { timer.cancel() }
        let line = await Task.detached { output.fileHandleForReading.availableData }.value
        guard process === child, child.isRunning, !line.isEmpty,
              let code = String(data: line, encoding: .utf8) else {
            if process === child { stop() }
            throw Failure("启动 MCP 失败，请检查 Node.js 版本")
        }
        return code.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }
}
