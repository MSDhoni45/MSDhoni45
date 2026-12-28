// Jarvis for the Mac: the window with the web app, what a web page can't do by itself, and the ear for "Hey Jarvis", which
// goes on while other apps are open. The sound stays on this Mac until the name was heard.

import AppKit
import AVFoundation
import Contacts
import EventKit
import Network
import ServiceManagement
import Speech
import WebKit

let port: UInt16 = 47813
let home = "http://127.0.0.1:\(port)/index.html"
let resources = Bundle.main.resourceURL!
let isTest = CommandLine.arguments.contains("--selftest")

// The files of the app, for this Mac only

final class Files {
    private var listener: NWListener?
    private let kinds = ["html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "png": "image/png", "woff2": "font/woff2", "webmanifest": "application/manifest+json"]

    func start(ready: @escaping () -> Void, failed: @escaping (String) -> Void) {
        let options = NWParameters.tcp
        options.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!)
        options.allowLocalEndpointReuse = true
        do {
            let listener = try NWListener(using: options)
            self.listener = listener
            listener.stateUpdateHandler = { state in
                if case .ready = state { ready() }
                if case .failed(let error) = state { failed(error.localizedDescription) }
            }
            listener.newConnectionHandler = { [weak self] one in one.start(queue: .main); self?.take(one, Data()) }
            listener.start(queue: .main)
        } catch { failed(error.localizedDescription) }
    }

    private func take(_ one: NWConnection, _ before: Data) {
        one.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isOver, error in
            let all = before + (data ?? Data())
            guard let end = all.range(of: Data("\r\n\r\n".utf8)) else {
                if isOver || error != nil || all.count > 100_000 { one.cancel() } else { self.take(one, all) }
                return
            }
            let head = String(decoding: all[..<end.lowerBound], as: UTF8.self)
            let parts = head.split(separator: " ")
            // Other names for this address could come from a web site that wants to look in.
            let isOurs = head.range(of: "\r\nhost: 127.0.0.1:\(port)", options: .caseInsensitive) != nil
            var body = Data(), status = "404 Not Found", kind = "text/plain"
            if isOurs, parts.count > 1, parts[0] == "GET" {
                let path = String(parts[1].split(separator: "?")[0]).removingPercentEncoding ?? ""
                let root = resources.appendingPathComponent("web").standardizedFileURL
                let file = root.appendingPathComponent(path == "/" ? "index.html" : path).standardizedFileURL
                if file.path.hasPrefix(root.path + "/"), let found = try? Data(contentsOf: file) {
                    (body, status, kind) = (found, "200 OK", self.kinds[file.pathExtension] ?? "application/octet-stream")
                }
            }
            let answer = "HTTP/1.1 \(status)\r\nContent-Type: \(kind)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n\r\n"
            one.send(content: Data(answer.utf8) + body, completion: .contentProcessed { _ in one.cancel() })
        }
    }
}

// One microphone for both: the name, and what is said after it

final class Ear {
    // "" for "Hey Jarvis", "short" for "Jarvis" alone
    var onName: (String) -> Void = { _ in }
    var hints: [String] = []
    var tell: (String, String, String) -> Void = { _, _, _ in }
    var isWanted = true
    var isPaused = false
    private(set) var isOn = false
    private(set) var (score, short, loudness, times): (Float, Float, Float, Int) = (0, 0, 0, 0)
    var trouble = ""

    private let engine = AVAudioEngine()
    private let work = DispatchQueue(label: "ear")
    private var converter: AVAudioConverter?
    private let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
    private var left: [Int16] = []
    private var kept: [[Int16]] = []
    private var (room, open, rest): (Float, Int, Int) = (100, 0, 0)
    private var recent: [(Date, AVAudioPCMBuffer)] = []
    private var namedAt = Date.distantPast
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var id = ""

    func start() {
        guard !isOn, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { return }
        let input = engine.inputNode, given = input.outputFormat(forBus: 0)
        guard given.sampleRate > 0, given.channelCount > 0 else { trouble = "no microphone"; return }
        converter = AVAudioConverter(from: given, to: format)
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 2048, format: given) { [weak self] buffer, _ in self?.take(buffer) }
        engine.prepare()
        do { try engine.start(); isOn = true; trouble = "" } catch { trouble = "microphone: \(error.localizedDescription)" }
    }

    func stop() {
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        isOn = false
    }

    func again() { stop(); if isWanted || request != nil { start() } }

    private func take(_ buffer: AVAudioPCMBuffer) {
        work.async {
            self.request?.append(buffer)
            self.recent.append((Date(), buffer))
            self.recent.removeAll { Date().timeIntervalSince($0.0) > 3 }
            guard let converter = self.converter, let out = AVAudioPCMBuffer(pcmFormat: self.format,
                frameCapacity: AVAudioFrameCount(Double(buffer.frameLength) * 16000 / buffer.format.sampleRate) + 32) else { return }
            var isGiven = false
            converter.convert(to: out, error: nil) { _, status in
                status.pointee = isGiven ? .noDataNow : .haveData
                defer { isGiven = true }
                return isGiven ? nil : buffer
            }
            guard let samples = out.int16ChannelData?[0] else { return }
            self.hear(Array(UnsafeBufferPointer(start: samples, count: Int(out.frameLength))))
        }
    }

    func hear(_ samples: [Int16]) {
        left += samples
        while left.count >= 1280 {
            let piece = Array(left.prefix(1280))
            left.removeFirst(1280)
            if !isWanted || isPaused || request != nil { kept = []; open = 0; continue }
            if rest > 0 { rest -= 1 }
            let loud = (piece.reduce(Float(0)) { $0 + Float($1) * Float($1) } / 1280).squareRoot()
            loudness = loud
            room = min(room * 1.01 + 0.1, max(loud, 4))
            let isLoud = loud > max(room * 1.35, 12)
            kept.append(piece)
            if kept.count > 27 { kept.removeFirst() }
            var sure: Float = 0, sureShort: Float = 0
            if open > 0 { sure = spot_push(piece); sureShort = spot_short() }
            else if isLoud {
                spot_reset()
                for old in kept { sure = max(sure, spot_push(old)); sureShort = max(sureShort, spot_short()) }
            }
            open = isLoud ? 32 : max(0, open - 1)
            if sure > 0.05 { score = sure }
            if sureShort > 0.3 { short = sureShort }
            if rest == 0 && (sure >= 0.3 || sureShort >= SHORT) {
                rest = 25
                times += 1
                namedAt = Date()
                let how = sure >= 0.3 ? "" : "short"
                DispatchQueue.main.async { self.onName(how) }
            }
        }
    }

    func listen(_ id: String, _ language: String) {
        abort()
        self.id = id
        guard SFSpeechRecognizer.authorizationStatus() == .authorized, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
            tell(id, "error", "not-allowed"); tell(id, "end", ""); return
        }
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)), recognizer.isAvailable else {
            tell(id, "error", "language-not-supported"); tell(id, "end", ""); return
        }
        start()
        guard isOn else { tell(id, "error", "audio-capture"); tell(id, "end", ""); return }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.contextualStrings = hints
        request.addsPunctuation = false
        work.sync {
            // What was said in the same breath as the name
            if Date().timeIntervalSince(namedAt) < 2 { for (at, buffer) in recent where at > namedAt { request.append(buffer) } }
            self.request = request
        }
        tell(id, "open", "")
        var hasSpoken = false
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.request === request else { return }
                if let result, !result.bestTranscription.formattedString.isEmpty {
                    if !hasSpoken { hasSpoken = true; self.tell(id, "speech", "") }
                    if result.isFinal { self.tell(id, "others", json(result.transcriptions.dropFirst().prefix(5).map(\.formattedString))) }
                    self.tell(id, result.isFinal ? "final" : "words", result.bestTranscription.formattedString)
                }
                if error != nil || result?.isFinal == true {
                    if let error = error as NSError?, !hasSpoken { self.tell(id, "error", error.domain == NSURLErrorDomain ? "network" : "no-speech") }
                    self.end()
                }
            }
        }
    }

    func finish() { request?.endAudio() }

    func abort() {
        guard request != nil else { return }
        task?.cancel()
        end()
    }

    private func end() {
        work.sync { request = nil }
        task = nil
        tell(id, "end", "")
        if !isWanted { stop() }
    }
}

// The people in the contacts

enum People {
    private static var kept: (Date, [String: [String]])?
    private(set) static var emails: [String: [String]] = [:]

    static func all() -> [String: [String]] {
        if let kept, Date().timeIntervalSince(kept.0) < 60 { return kept.1 }
        guard CNContactStore.authorizationStatus(for: .contacts) == .authorized else { return [:] }
        var found: [String: [String]] = [:], mails: [String: [String]] = [:]
        let wanted = [CNContactFormatter.descriptorForRequiredKeys(for: .fullName), CNContactPhoneNumbersKey as CNKeyDescriptor, CNContactEmailAddressesKey as CNKeyDescriptor, CNContactNicknameKey as CNKeyDescriptor, CNContactOrganizationNameKey as CNKeyDescriptor]
        try? CNContactStore().enumerateContacts(with: CNContactFetchRequest(keysToFetch: wanted)) { one, _ in
            let name = CNContactFormatter.string(from: one, style: .fullName) ?? one.organizationName
            guard !name.isEmpty, !(one.phoneNumbers.isEmpty && one.emailAddresses.isEmpty) else { return }
            // Whoever is saved with a nickname is found by it, too.
            let label = one.nickname.isEmpty || name.contains(one.nickname) ? name : "\(name) (\(one.nickname))"
            found[label, default: []] += one.phoneNumbers.map(\.value.stringValue)
            mails[label, default: []] += one.emailAddresses.map { $0.value as String }
        }
        kept = (Date(), found)
        emails = mails
        return found
    }

    static func forget() { kept = nil }

    static func knows(_ number: String) -> Bool {
        let digits = { (text: String) in text.filter(\.isNumber) }
        let wanted = digits(number)
        guard wanted.count >= 8 else { return false }
        let end = String(wanted.suffix(10))
        return all().values.joined().contains { one in let had = digits(one); return had.count >= 8 && (had.hasSuffix(end) || wanted.hasSuffix(had)) }
    }
}

// How sure it has to be of "Jarvis" alone
let SHORT: Float = 0.9

let incoming = FileManager.default.temporaryDirectory.appendingPathComponent("incoming")

func json(_ value: Any) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]) else { return "null" }
    return String(decoding: data, as: UTF8.self)
}

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, AVSpeechSynthesizerDelegate {
    let files = Files(), ear = Ear(), voice = AVSpeechSynthesizer()
    var window: NSWindow!, page: WKWebView!, sign: NSStatusItem!
    var isReady = false, waiting: [String] = [], spoken: [ObjectIdentifier: String] = [:]
    static let methods = ["kind", "ready", "wake", "wakeWanted", "isListening", "listen", "stopListening", "abortListening", "voices", "speak", "hush", "contacts", "hints", "look", "showPage", "shareFile", "saveChunk", "saveDone",
        "permissions", "allow", "open", "isKnown", "call", "sendWhatsApp", "sendSms", "openApp", "volume", "settingsPage", "battery", "calendar", "report",
        "notifications", "answer", "alarm", "timer", "play", "torch"]

    func applicationDidFinishLaunching(_ note: Notification) {
        UserDefaults.standard.register(defaults: ["wake": true])
        ear.isWanted = UserDefaults.standard.bool(forKey: "wake")
        if spot_open(resources.appendingPathComponent("models").path) == 0 { ear.trouble = String(cString: spot_trouble()) }
        ear.tell = { [weak self] id, kind, text in self?.tell("ear", json(["id": id, "kind": kind, "text": text])) }
        ear.onName = { [weak self] how in self?.called(how) }
        voice.delegate = self
        makeMenu()
        makeWindow()
        NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] _ in self?.ear.again() }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in self?.ear.again() }
        files.start(ready: { [weak self] in self?.page.load(URLRequest(url: URL(string: home)!)) }, failed: { [weak self] why in
            let box = NSAlert()
            box.messageText = "Jarvis couldn't start"
            box.informativeText = "Perhaps it is open already. Look at the menu bar at the top. (\(why))"
            box.runModal()
            self?.quit()
        })
        if isTest { test() } else { ask { [weak self] in self?.ear.isWanted == true ? self?.ear.start() : nil } }
    }

    func ask(_ then: @escaping () -> Void) {
        let done = { [weak self] in DispatchQueue.main.async { People.forget(); self?.tell("permissions", ""); then() } }
        AVCaptureDevice.requestAccess(for: .audio) { _ in
            SFSpeechRecognizer.requestAuthorization { _ in
                CNContactStore().requestAccess(for: .contacts) { _, _ in
                    if #available(macOS 14, *) { EKEventStore().requestFullAccessToEvents { _, _ in done() } }
                    else { EKEventStore().requestAccess(to: .event) { _, _ in done() } }
                }
            }
        }
    }

    func makeWindow() {
        let settings = WKWebViewConfiguration()
        let names = json(App.methods)
        settings.userContentController.addUserScript(WKUserScript(source: """
            window.JarvisPhone = Object.fromEntries(\(names).map(name => [name, (...given) => JSON.parse(window.prompt("jarvis", JSON.stringify([name, ...given])) ?? "null")]));
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        settings.mediaTypesRequiringUserActionForPlayback = []
        page = WKWebView(frame: NSRect(x: 0, y: 0, width: 460, height: 860), configuration: settings)
        page.uiDelegate = self
        page.navigationDelegate = self
        window = NSWindow(contentRect: page.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Jarvis"
        window.contentView = page
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.backgroundColor = .black
        window.appearance = NSAppearance(named: .darkAqua)
        window.setFrameAutosaveName("Jarvis")
        if window.frame.origin == .zero { window.center() }
        show()
    }

    func makeMenu() {
        let edit = NSMenu(title: "Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"), ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector((action)), keyEquivalent: key)
        }
        let app = NSMenu()
        app.addItem(withTitle: "Hide Jarvis", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        app.addItem(withTitle: "Quit Jarvis", action: #selector(quit), keyEquivalent: "q")
        let bar = NSMenu()
        for menu in [app, edit] { let item = NSMenuItem(); item.submenu = menu; bar.addItem(item) }
        NSApp.mainMenu = bar
        sign = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        sign.button?.image = NSImage(systemSymbolName: "circle.circle", accessibilityDescription: "Jarvis")
        let menu = NSMenu()
        menu.addItem(withTitle: "Open Jarvis", action: #selector(show), keyEquivalent: "")
        menu.addItem(withTitle: "Listen for \"Jarvis\"", action: #selector(switchEar), keyEquivalent: "")
        menu.addItem(withTitle: "Start when I log in", action: #selector(switchLogin), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit", action: #selector(quit), keyEquivalent: "")
        for item in menu.items { item.target = self }
        sign.menu = menu
        drawMenu()
    }

    func drawMenu() {
        sign.menu?.item(at: 1)?.state = ear.isWanted ? .on : .off
        sign.menu?.item(at: 2)?.state = SMAppService.mainApp.status == .enabled ? .on : .off
    }

    @objc func show() { NSApp.activate(ignoringOtherApps: true); window.makeKeyAndOrderFront(nil) }
    @objc func quit() { NSApp.terminate(nil) }
    @objc func switchEar() { wants(!ear.isWanted); if !ear.isWanted { tell("wakeOff", "") } }
    @objc func switchLogin() {
        if SMAppService.mainApp.status == .enabled { try? SMAppService.mainApp.unregister() } else { try? SMAppService.mainApp.register() }
        drawMenu()
    }
    // Closed, it goes on listening. The sign in the menu bar brings it back.
    func windowShouldClose(_ sender: NSWindow) -> Bool { window.orderOut(nil); return false }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { show(); return true }

    func wants(_ isOn: Bool) {
        ear.isWanted = isOn
        UserDefaults.standard.set(isOn, forKey: "wake")
        isOn ? ear.start() : ear.stop()
        drawMenu()
    }

    func called(_ how: String) {
        // It says its own name now and then.
        if how == "short" && voice.isSpeaking { return }
        NSSound(named: "Tink")?.play()
        show()
        tell("name", how)
    }

    func tell(_ what: String, _ value: String) {
        DispatchQueue.main.async {
            let line = "window.fromPhone(\(json(what)), \(json(value))); 0"
            if self.isReady { self.page.evaluateJavaScript(line) } else { self.waiting.append(line) }
        }
    }

    // The bridge: the page asks with prompt(), because that waits for the answer.

    func webView(_ view: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        guard prompt == "jarvis", frame.isMainFrame, frame.securityOrigin.host == "127.0.0.1", frame.securityOrigin.port == Int(port), let text = defaultText,
              let given = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [Any], let name = given.first as? String else { return completionHandler(nil) }
        completionHandler(json(answer(name, Array(given.dropFirst()))))
    }

    func answer(_ name: String, _ given: [Any]) -> Any {
        let text = { (n: Int) in n < given.count ? given[n] as? String ?? "" : "" }
        let number = { (n: Int) in n < given.count ? (given[n] as? NSNumber)?.doubleValue ?? 0 : 0 }
        let flag = { (n: Int) in n < given.count ? given[n] as? Bool ?? false : false }
        switch name {
        case "kind": return "mac"
        case "ready":
            isReady = true
            for line in waiting { page.evaluateJavaScript(line) }
            waiting = []
        case "wake": ear.isPaused = !flag(0)
        case "wakeWanted": if flag(0) != ear.isWanted || (flag(0) && !ear.isOn && !isTest) { wants(flag(0)) }
        case "isListening": return ear.isWanted && (ear.isOn || isTest)
        case "listen": ear.listen(text(0), text(1))
        case "hints": ear.hints = (try? JSONSerialization.jsonObject(with: Data(text(0).utf8))) as? [String] ?? []
        case "look":
            let id = text(0)
            _ = Looker(address: text(1), html: text(2), script: text(3)) { [weak self] found in self?.tell("look", json(found.merging(["id": id]) { one, _ in one })) }
        case "showPage": showPage(text(0), text(1)); return true
        case "shareFile":
            guard let file = fileFor(text(0), text(1)) else { return false }
            give(file)
            return true
        case "saveChunk":
            guard let part = Data(base64Encoded: text(0)) else { return false }
            if flag(1) { FileManager.default.createFile(atPath: incoming.path, contents: nil) }
            guard let file = try? FileHandle(forWritingTo: incoming) else { return false }
            defer { try? file.close() }
            return (try? file.seekToEnd()) != nil && (try? file.write(contentsOf: part)) != nil
        case "saveDone":
            let named = FileManager.default.temporaryDirectory.appendingPathComponent(text(0).replacingOccurrences(of: "/", with: "-"))
            try? FileManager.default.removeItem(at: named)
            guard (try? FileManager.default.moveItem(at: incoming, to: named)) != nil else { return false }
            give(named)
            return true
        case "stopListening": ear.finish()
        case "abortListening": ear.abort()
        case "voices":
            return json(AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") || $0.language.hasPrefix("hi") }
                .map { ["name": $0.identifier, "lang": $0.language, "local": true] as [String: Any] })
        case "speak":
            let words = AVSpeechUtterance(string: text(1))
            words.voice = AVSpeechSynthesisVoice(identifier: text(2)) ?? AVSpeechSynthesisVoice(language: text(3))
            spoken[ObjectIdentifier(words)] = text(0)
            voice.speak(words)
            return true
        case "hush": voice.stopSpeaking(at: .immediate)
        case "contacts": return json(People.all().map { ["name": $0.key, "numbers": $0.value, "emails": People.emails[$0.key] ?? []] as [String: Any] })
        case "permissions":
            var hasCalendar = EKEventStore.authorizationStatus(for: .event) == .authorized
            if #available(macOS 14, *) { hasCalendar = EKEventStore.authorizationStatus(for: .event) == .fullAccess }
            return json(["microphone": AVCaptureDevice.authorizationStatus(for: .audio) == .authorized, "speech": SFSpeechRecognizer.authorizationStatus() == .authorized,
                "contacts": CNContactStore.authorizationStatus(for: .contacts) == .authorized, "calendar": hasCalendar, "calls": true, "sms": false, "send": false,
                "notes": true, "front": true, "notifications": false, "login": SMAppService.mainApp.status == .enabled, "maker": "Apple"])
        case "allow":
            if text(0) == "login" { switchLogin(); tell("permissions", "") }
            else if text(0) == "basics" {
                ask { [weak self] in
                    self?.ear.start()
                    // A second time a Mac doesn't ask, and only its own page helps.
                    if AVCaptureDevice.authorizationStatus(for: .audio) != .authorized { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")!) }
                    else if CNContactStore.authorizationStatus(for: .contacts) != .authorized { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts")!) }
                }
            }
        case "open": return opened(text(0))
        case "isKnown": return People.knows(text(0))
        case "call":
            guard People.knows(text(0)), text(0).range(of: #"^\+?\d{8,15}$"#, options: .regularExpression) != nil else { return false }
            return NSWorkspace.shared.open(URL(string: "tel:\(text(0))")!)
        case "openApp": return openedApp(text(0))
        case "volume":
            var error: NSDictionary?
            NSAppleScript(source: "set volume output volume \(Int(max(0, min(100, number(0)))))")?.executeAndReturnError(&error)
            return error == nil
        case "settingsPage":
            let pages = ["wifi": "com.apple.wifi-settings-extension", "bluetooth": "com.apple.BluetoothSettings", "sound": "com.apple.Sound-Settings.extension",
                "display": "com.apple.Displays-Settings.extension", "battery": "com.apple.Battery-Settings.extension"]
            return NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:\(pages[text(0)] ?? "")")!)
        case "battery": return power()
        case "calendar": return calendar(number(0), number(1))
        case "report":
            return "Jarvis for Mac 1.3, macOS \(ProcessInfo.processInfo.operatingSystemVersionString)\nAllowed: \(answer("permissions", []))\nContacts: \(People.all().count)\n"
                + "Listening: \(ear.isOn)\(ear.isPaused ? " (paused)" : ""), loudness \(Int(ear.loudness)), last score \(ear.score), of Jarvis alone \(ear.short), heard its name \(ear.times) times"
                + (ear.trouble.isEmpty ? "" : ", trouble: \(ear.trouble)")
        case "notifications": return ""
        default: return false
        }
        return NSNull()
    }

    func showPage(_ name: String, _ html: String) { if let file = fileFor(name, html) { NSWorkspace.shared.open(file) } }

    func give(_ file: URL) {
        let there = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0].appendingPathComponent(file.lastPathComponent)
        try? FileManager.default.removeItem(at: there)
        try? FileManager.default.copyItem(at: file, to: there)
        NSWorkspace.shared.activateFileViewerSelecting([there])
    }

    func opened(_ address: String) -> Bool {
        if address.hasPrefix("gmail:"), let parts = URLComponents(string: "mailto:" + address.dropFirst(6)) {
            // Gmail in the browser. What is written there is kept among the drafts.
            let rest = (parts.percentEncodedQuery ?? "").replacingOccurrences(of: "subject=", with: "su=")
            guard let url = URL(string: "https://mail.google.com/mail/?view=cm&fs=1&to=" + parts.percentEncodedPath + "&" + rest) else { return false }
            return NSWorkspace.shared.open(url)
        }
        guard let url = URL(string: address), ["https", "http", "mailto", "tel", "sms"].contains(url.scheme ?? "") else { return false }
        if url.host == "wa.me", let app = URL(string: "whatsapp://send?phone=\(url.path.dropFirst())&\(url.query ?? "")"), NSWorkspace.shared.urlForApplication(toOpen: app) != nil {
            return NSWorkspace.shared.open(app)
        }
        return NSWorkspace.shared.open(url)
    }

    func openedApp(_ wanted: String) -> String {
        let plain = { (text: String) in String(text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }) }
        let name = plain(wanted)
        guard !name.isEmpty else { return "?" }
        var found: [(Int, String, URL)] = []
        for folder in ["/Applications", "/System/Applications", "/System/Applications/Utilities", "/Applications/Utilities", NSHomeDirectory() + "/Applications", "/System/Library/CoreServices"] {
            let top = (try? FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: folder), includingPropertiesForKeys: nil)) ?? []
            let inside = top.filter { $0.pathExtension.isEmpty && folder == "/Applications" }.flatMap { (try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil)) ?? [] }
            for file in top + inside where file.pathExtension == "app" {
                let label = file.deletingPathExtension().lastPathComponent, had = plain(label)
                let score = had == name ? 100 : had.hasPrefix(name) || (name.hasPrefix(had) && had.count > 3) ? 60 : had.contains(name) ? 40 : 0
                if score > 0 && !found.contains(where: { $0.1 == label }) { found.append((score, label, file)) }
            }
        }
        found.sort { $0.0 > $1.0 }
        guard let best = found.first else { return "?" }
        if best.0 < 100 && found.count > 1 { return "?" + found.prefix(6).map(\.1).joined(separator: ", ") }
        NSWorkspace.shared.openApplication(at: best.2, configuration: NSWorkspace.OpenConfiguration())
        return best.1
    }

    func power() -> String {
        let tool = Process(), pipe = Pipe()
        tool.executableURL = URL(fileURLWithPath: "/usr/bin/pmset")
        tool.arguments = ["-g", "batt"]
        tool.standardOutput = pipe
        try? tool.run()
        let text = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        let percent = text.range(of: #"\d+(?=%)"#, options: .regularExpression).map { String(text[$0]) } ?? "100"
        return "\(percent),\(text.contains("AC Power"))"
    }

    func calendar(_ from: Double, _ to: Double) -> String {
        let store = EKEventStore()
        guard (answer("permissions", []) as? String)?.contains("\"calendar\":true") == true else { return "" }
        let wanted = store.predicateForEvents(withStart: Date(timeIntervalSince1970: from / 1000), end: Date(timeIntervalSince1970: to / 1000), calendars: nil)
        return json(store.events(matching: wanted).prefix(60).map { one in
            ["title": one.title ?? "", "begin": one.startDate.timeIntervalSince1970 * 1000, "end": one.endDate.timeIntervalSince1970 * 1000,
             "allDay": one.isAllDay, "place": one.location ?? ""] as [String: Any]
        })
    }

    // Speaking

    func speechSynthesizer(_ all: AVSpeechSynthesizer, didFinish words: AVSpeechUtterance) { over(words) }
    func speechSynthesizer(_ all: AVSpeechSynthesizer, didCancel words: AVSpeechUtterance) { over(words) }
    func over(_ words: AVSpeechUtterance) { if let id = spoken.removeValue(forKey: ObjectIdentifier(words)) { tell("spoken", id) } }

    // The page

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.host == "127.0.0.1" && url.port == Int(port) || url.scheme == "about" || url.scheme == "blob" { return decisionHandler(.allow) }
        _ = opened(url.absoluteString)
        decisionHandler(.cancel)
    }
    func webView(_ view: WKWebView, createWebViewWith settings: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { _ = opened(url.absoluteString) }
        return nil
    }
    func webView(_ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host == "127.0.0.1" ? .grant : .deny)
    }
    func webView(_ view: WKWebView, runOpenPanelWith wanted: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = wanted.allowsMultipleSelection
        panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    // A trial on a Mac without a microphone and without anybody who allows anything

    func test() {
        func log(_ text: String) { print("TEST " + text); fflush(stdout) }
        func picture(_ name: String, then: @escaping () -> Void) {
            page.takeSnapshot(with: nil) { image, _ in
                if let data = image?.tiffRepresentation, let png = NSBitmapImageRep(data: data)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: name)) }
                then()
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) {
            self.page.evaluateJavaScript("JSON.stringify([document.body.dataset.state, document.querySelector('#panel-title').textContent, isSecureContext, !!window.SpeechRecognition, speechSynthesis.getVoices().length, JarvisPhone.report()])") { found, error in
                log("page \(found ?? "nil") \(error.map(String.init(describing:)) ?? "")")
                self.page.__callAsyncJavaScript("""
                    window.names = 0; const old = window.fromPhone; window.fromPhone = (a, b) => { if (a === "name") window.names++; old(a, b); };
                    const {run, schemas} = await import(location.origin + "/js/tools.js"); const app = {isStopped: () => false, addCard(c) { this.card = c.title; }, contacts: {count: 0, find: () => []}};
                    const out = [schemas.map(one => one.name).join()];
                    for (const [name, input] of [["open_app", {name: "Calculator"}], ["open_app", {name: "Zzz"}], ["phone_switch", {what: "volume", percent: 30}], ["device_status", {}], ["read_calendar", {from: "2026-12-28", to: "2026-12-29"}]]) out.push((await run({name, input}, app)).text);
                    const {lookAt} = await import(location.origin + "/js/phone.js");
                    const site = await lookAt({address: "https://www.influnexus.com"}), own = await lookAt({html: "<!DOCTYPE html><html><body style='background:#fc0'><h1>Hello there</h1><script>nothingHere()</script></body></html>"});
                    out.push("SITE " + (site.error ?? site.picture.length + " " + site.facts.slice(0, 900)), "OWN " + (own.error ?? own.picture.length + " " + own.trouble + " " + own.facts.slice(0, 300)));
                    const {Studio} = await import(location.origin + "/js/studio.js"); const {Sites} = await import(location.origin + "/js/sites.js");
                    const live = new Studio({sites: new Sites({keep() {}}), onChange() {}}); live.write("make_website", '{"name":"Try","html":"<!DOCTYPE html><html><head><style>h1{color:rgb(1,2,3)}</style></head><body><h1>Growing</h1><p>and mo');
                    await new Promise(done => setTimeout(done, 2500)); const seen = [...document.querySelectorAll("#studio iframe")].at(-1).contentDocument; out.push("LIVE " + seen?.body?.innerText + " " + (seen?.querySelector("h1") && getComputedStyle(seen.querySelector("h1")).color)); live.close();
                    window.sitePicture = site.picture;
                    return out.join(" | ");
                    """, arguments: [:], inFrame: nil, in: .page) { result, error in
                    log("tools \(result ?? "nil") \(error.map(String.init(describing:)) ?? "")")
                    picture("one.png") {
                        self.window.orderOut(nil)
                        self.ear.isPaused = false
                        // The name, thirty times quieter than usual, while the window is closed
                        let bytes = (try? Data(contentsOf: URL(fileURLWithPath: "hey.wav"))) ?? Data()
                        let sound = [Int16](repeating: 0, count: 32000) + bytes.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }.map { Int16(Float($0) * 0.03) } + [Int16](repeating: 0, count: 16000)
                        self.ear.hear(sound.map { $0 &+ Int16.random(in: -8...8) })
                        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                            self.page.evaluateJavaScript("window.names") { found, _ in
                                let alone = (try? Data(contentsOf: URL(fileURLWithPath: "jarvis.wav"))) ?? Data()
                                let second = [Int16](repeating: 0, count: 40000) + alone.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }.map { Int16(Float($0) * 0.05) } + [Int16](repeating: 0, count: 16000)
                                let before = self.ear.times
                                self.ear.isPaused = false; self.ear.hear(second.map { $0 &+ Int16.random(in: -8...8) })
                                Thread.sleep(forTimeInterval: 1.5)
                                log("alone: heard \(self.ear.times - before), sure \(self.ear.short)")
                                log("name heard \(self.ear.times) times, score \(self.ear.score), page told \(found ?? "nil"), window in front \(self.window.isVisible)")
                                self.page.evaluateJavaScript("window.sitePicture ?? ''") { found, _ in log("PICTURE \(found ?? "") END"); picture("two.png") { log("over"); exit(0) } }
                            }
                        }
                    }
                }
            }
        }
    }
}

let app = NSApplication.shared
let jarvis = App()
app.delegate = jarvis
app.setActivationPolicy(.regular)
app.run()
