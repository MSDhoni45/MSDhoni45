// Shows a web page unseen, takes a picture of it from top to bottom, and hands both over. Also shows a finished page.

import WebKit
#if os(iOS)
import UIKit
typealias Picture = UIImage
#else
import AppKit
typealias Picture = NSImage
#endif

let wide: CGFloat = 390, high: CGFloat = 844

func settingsForStrangers() -> WKWebViewConfiguration {
    // Nothing of Jarvis is there, and nothing is kept.
    let settings = WKWebViewConfiguration()
    settings.websiteDataStore = .nonPersistent()
    settings.userContentController.addUserScript(WKUserScript(source: "window.jarvisTroubles = []; addEventListener('error', e => jarvisTroubles.push(String(e.message).slice(0, 200)))", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    return settings
}

func isPublic(_ url: URL) -> Bool {
    guard let host = url.host?.lowercased(), url.scheme == "https" || url.scheme == "http" else { return false }
    return host.contains(".") && host.range(of: #"^[\d.:\[\]]+$|\.local$|\.internal$"#, options: .regularExpression) == nil
}

final class Looker: NSObject, WKNavigationDelegate {
    static var running: [Looker] = []
    let page = WKWebView(frame: CGRect(x: 0, y: 0, width: wide, height: high), configuration: settingsForStrangers())
    let script: String, done: ([String: String]) -> Void
    var pictures: [Picture] = [], facts = "", trouble = "", isOver = false, hasBegun = false

    init(address: String, html: String, script: String, done: @escaping ([String: String]) -> Void) {
        (self.script, self.done) = (script, done)
        super.init()
        page.navigationDelegate = self
        #if os(iOS)
        page.scrollView.contentInsetAdjustmentBehavior = .never
        Jarvis.shared.view.insertSubview(page, at: 0)
        page.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"
        #else
        page.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"
        #endif
        Looker.running.append(self)
        if !html.isEmpty { page.loadHTMLString(html, baseURL: nil) }
        else if let url = URL(string: address), isPublic(url) { page.load(URLRequest(url: url)) }
        else { end("not a public address"); return }
        // Some pages never finish loading. What is there by then has to do.
        DispatchQueue.main.asyncAfter(deadline: .now() + 16) { self.begin() }
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) { DispatchQueue.main.asyncAfter(deadline: .now() + (page.url?.scheme == "about" || page.url == nil ? 1 : 4)) { self.begin() } }
    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { end(error.localizedDescription) }
    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        decisionHandler(url?.scheme == "about" || url.map(isPublic) == true ? .allow : .cancel)
    }

    func begin() {
        guard !hasBegun, !isOver else { return }
        hasBegun = true
        // Once down and up again, so that pictures which come late are there
        page.__callAsyncJavaScript("for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 14000); y += 700) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0); await new Promise(r => setTimeout(r, 300)); return [document.documentElement.scrollHeight, window.jarvisTroubles.join('; ')]",
            arguments: [:], inFrame: nil, in: .page) { result, _ in
            var height = Double(high)
            if let both = result as? [Any] { height = (both[0] as? NSNumber)?.doubleValue ?? height; self.trouble = both[1] as? String ?? "" }
            self.page.evaluateJavaScript(self.script) { found, _ in
                self.facts = found as? String ?? ""
                self.next(0, min(16, max(1, Int((height / Double(high)).rounded(.up)))))
            }
        }
    }

    func next(_ n: Int, _ count: Int) {
        guard !isOver else { return }
        guard n < count else { return finish() }
        // From the second screen on, what stays fixed on the screen would only cover the page.
        let hide = n == 1 ? "for (const e of document.body.querySelectorAll('*')) if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) e.style.setProperty('visibility', 'hidden', 'important');" : ""
        page.evaluateJavaScript(hide + "scrollTo(0, \(n * Int(high))); 0") { _, _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                self.page.takeSnapshot(with: nil) { picture, error in
                    if let picture { self.pictures.append(picture) }
                    else if self.pictures.isEmpty { return self.end(error?.localizedDescription ?? "no picture") }
                    self.next(n + 1, count)
                }
            }
        }
    }

    func finish() {
        let sheets = stride(from: 0, to: pictures.count, by: 8).map { sheet(Array(pictures[$0..<min($0 + 8, pictures.count)])).base64EncodedString() }
        close()
        done(["picture": sheets[0], "more": sheets.count > 1 ? sheets[1] : "", "trouble": trouble,
            "facts": "The pictures show the page in screens of \(Int(wide)) by \(Int(high)): two below one another, then the next two to the right. What is fixed on the screen, such as the menu, is only on the first.\n" + facts])
    }

    func sheet(_ pictures: [Picture]) -> Data {
        // Two screens below one another, then on to the right, so that small letters stay readable
        let columns = (pictures.count + 1) / 2, size = CGSize(width: CGFloat(columns) * wide, height: pictures.count > 1 ? 2 * high : high)
        let place = { (n: Int) in CGRect(x: CGFloat(n / 2) * wide, y: CGFloat(n % 2) * high, width: wide, height: high) }
        #if os(iOS)
        let format = UIGraphicsImageRendererFormat()
        (format.scale, format.opaque) = (1, true)
        let data = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.8) { drawing in
            UIColor.gray.setFill()
            drawing.fill(CGRect(origin: .zero, size: size))
            for (n, picture) in pictures.enumerated() { picture.draw(in: place(n)) }
        }
        #else
        let map = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: map)
        NSColor.gray.setFill()
        NSRect(origin: .zero, size: size).fill()
        for (n, picture) in pictures.enumerated() { let at = place(n); picture.draw(in: CGRect(x: at.minX, y: size.height - at.maxY, width: wide, height: high)) }
        NSGraphicsContext.restoreGraphicsState()
        let data = map.representation(using: .jpeg, properties: [.compressionFactor: 0.8]) ?? Data()
        #endif
        return data
    }

    func end(_ why: String) {
        guard !isOver else { return }
        close()
        done(["error": why])
    }

    func close() {
        isOver = true
        page.stopLoading()
        page.removeFromSuperview()
        Looker.running.removeAll { $0 === self }
    }
}

func fileFor(_ name: String, _ html: String) -> URL? {
    let safe = name.replacingOccurrences(of: #"[^A-Za-z0-9._-]+"#, with: "-", options: .regularExpression)
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("sites")
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(safe.hasSuffix(".html") ? safe : safe + ".html")
    return (try? Data(html.utf8).write(to: file)) == nil ? nil : file
}

#if os(iOS)
final class Shown: UIViewController, WKNavigationDelegate {
    let page = WKWebView(frame: .zero, configuration: settingsForStrangers()), html: String
    init(_ name: String, _ html: String) {
        self.html = html
        super.init(nibName: nil, bundle: nil)
        title = name
    }
    required init?(coder: NSCoder) { nil }
    override func viewDidLoad() {
        super.viewDidLoad()
        let bar = UINavigationBarAppearance()
        bar.configureWithOpaqueBackground()
        (navigationItem.standardAppearance, navigationItem.scrollEdgeAppearance) = (bar, bar)
        view = page
        page.navigationDelegate = self
        page.loadHTMLString(html, baseURL: nil)
        navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
        navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .action, primaryAction: UIAction { [weak self] _ in
            guard let self, let file = fileFor(self.title ?? "website", self.html) else { return }
            share(file, from: self)
        })
    }
    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Links to other sites open in the browser, those within the page work here.
        if action.navigationType == .linkActivated, let url = action.request.url, url.scheme != "about" { UIApplication.shared.open(url); return decisionHandler(.cancel) }
        decisionHandler(.allow)
    }
}

func share(_ file: URL, from controller: UIViewController) {
    let list = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    list.popoverPresentationController?.sourceView = controller.view
    controller.present(list, animated: true)
}
#endif
