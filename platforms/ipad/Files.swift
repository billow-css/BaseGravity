import UIKit
import WebKit
import UniformTypeIdentifiers

extension Studio: UIDocumentPickerDelegate, WKDownloadDelegate {
    // Supply an explicit callback. WKWebView also has a fire-and-forget overload.
    private func send(_ source:String,_ args:[String:Any],to page:WKWebView) async throws {
        guard page === web else { throw CancellationError() }
        try await withCheckedThrowingContinuation { (done:CheckedContinuation<Void,Error>) in
            page.callAsyncJavaScript(source,arguments:args,in:nil,in:.page) { result in
                done.resume(with:result.map { _ in () })
            }
        }
    }

    func pick(_ target: String) {
        guard ["dir","files","vmdFile","vmdGuideFiles","sceneFile"].contains(target),
              presentedViewController == nil, importJob == nil else { return }
        interrupt()
        picks = target
        let chooser = UIDocumentPickerViewController(forOpeningContentTypes:target == "dir" ? [.folder] : [.data],
                                                     asCopy:false)
        chooser.allowsMultipleSelection = target != "dir" && target != "sceneFile"
        chooser.delegate = self
        present(chooser,animated:true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls:[URL]) {
        guard !picks.isEmpty, let web else { return }
        let target = picks
        picks = ""
        importJob = Task {
            defer { importJob = nil }
            let accessed = urls.filter { $0.startAccessingSecurityScopedResource() }
            defer { accessed.forEach { $0.stopAccessingSecurityScopedResource() } }
            do {
                try await send("padFiles.begin(target)",["target":target],to:web)
                let batch = try await Task.detached(priority:.userInitiated) {
                    try Self.collect(urls,folder:target == "dir")
                }.value
                for (path,url) in batch {
                    try Task.checkCancellation()
                    let file = try FileHandle(forReadingFrom:url)
                    defer { try? file.close() }
                    while let chunk = try await Task.detached(operation:{
                        try file.read(upToCount:512 * 1024)?.base64EncodedString()
                    }).value, !chunk.isEmpty {
                        try Task.checkCancellation()
                        try await send("padFiles.chunk(data)",["data":chunk],to:web)
                    }
                    try await send("padFiles.file(path)",["path":path],to:web)
                }
                try await send("padFiles.finish()",[:],to:web)
            } catch {
                _ = try? await web.evaluateJavaScript("padFiles.cancel()")
                if !(error is CancellationError) { notice("无法读取文件",error.localizedDescription) }
            }
        }
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { picks = "" }

    nonisolated static func collect(_ urls:[URL],folder:Bool) throws -> [(String,URL)] {
        let allowed = Set(["pmx","vrm","glb","fbx","jpg","jpeg","png","bmp","tga","webp","gif","dds","tif","tiff","ktx2"])
        var result:[(String,URL)] = []
        var bytes = 0
        let keys:[URLResourceKey] = [.isRegularFileKey,.fileSizeKey,.isSymbolicLinkKey]
        for base in urls {
            let files:[URL]
            if folder {
                guard let list = FileManager.default.enumerator(at:base,includingPropertiesForKeys:keys,
                            options:[.skipsHiddenFiles,.skipsPackageDescendants]) else { throw CocoaError(.fileReadNoPermission) }
                files = list.compactMap { $0 as? URL }.filter { allowed.contains($0.pathExtension.lowercased()) }
            } else { files = [base] }
            for item in files {
                let info = try item.resourceValues(forKeys:Set(keys))
                guard info.isRegularFile == true, info.isSymbolicLink != true else { continue }
                let path = folder ? item.pathComponents.dropFirst(base.pathComponents.count).joined(separator:"/") : item.lastPathComponent
                bytes += info.fileSize ?? 0
                guard bytes <= 512 * 1024 * 1024 else { throw InputError.tooLarge }
                result.append((path,item))
            }
        }
        if result.isEmpty { throw InputError.empty }
        return result.sorted { $0.0 < $1.0 }
    }

    func webView(_ view:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload) {
        download.delegate = self
    }

    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,
                  suggestedFilename:String,completionHandler:@escaping (URL?)->Void) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
        let name = (suggestedFilename as NSString).lastPathComponent
        guard ![".","..","/",""].contains(name) else { completionHandler(nil); return }
        do {
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
            let file = folder.appendingPathComponent(name)
            downloads[ObjectIdentifier(download)] = file
            completionHandler(file)
        } catch { completionHandler(nil) }
    }

    func downloadDidFinish(_ download:WKDownload) {
        guard let file = downloads.removeValue(forKey:ObjectIdentifier(download)) else { return }
        interrupt()
        let sheet = UIActivityViewController(activityItems:[file],applicationActivities:nil)
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x:view.bounds.midX,y:view.safeAreaInsets.top+48,width:1,height:1)
        }
        sheet.completionWithItemsHandler = { _,_,_,_ in try? FileManager.default.removeItem(at:file.deletingLastPathComponent()) }
        present(sheet,animated:true)
    }

    func download(_ download:WKDownload,didFailWithError error:Error,resumeData:Data?) {
        if let file = downloads.removeValue(forKey:ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at:file.deletingLastPathComponent())
        }
        notice("未能导出",error.localizedDescription)
    }

    func notice(_ title:String,_ text:String) {
        let alert = UIAlertController(title:title,message:text,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"好",style:.default))
        present(alert,animated:true)
    }
}

enum InputError: LocalizedError {
    case tooLarge, empty
    var errorDescription: String? {
        self == .tooLarge ? "为避免内存不足，请分批导入，每批不超过 512 MB。" : "没有找到可导入的文件。"
    }
}
