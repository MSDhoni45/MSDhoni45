// Jarvis for the iPhone: the web app, what a web page can't do by itself, Apple's own recognition, and the ear for "Hey
// Jarvis", which goes on while other apps are open. The sound stays on this iPhone until the name was heard.

import AVFoundation
import Contacts
import EventKit
import Network
import Speech
import UIKit
import UserNotifications
import WebKit

let port: UInt16 = 47813
let home = "http://127.0.0.1:\(port)/index.html"
let resources = Bundle.main.resourceURL!
let isTest = CommandLine.arguments.contains("--selftest")

func mayReadContacts() -> Bool {
    let state = CNContactStore.authorizationStatus(for: .contacts)
    if #available(iOS 18, *), state == .limited { return true }
    return state == .authorized
}

func seesOnlySome() -> Bool {
    if #available(iOS 18, *) { return CNContactStore.authorizationStatus(for: .contacts) == .limited }
    return false
}

func mayReadCalendar() -> Bool {
    if #available(iOS 17, *) { return EKEventStore.authorizationStatus(for: .event) == .fullAccess }
    return EKEventStore.authorizationStatus(for: .event) == .authorized
}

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
    private(set) var askedAt = Date.distantPast

    func start() {
        guard !isOn, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP, .mixWithOthers])
            try session.setActive(true)
        } catch { trouble = "sound: \(error.localizedDescription)" }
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

    // For the trial, in the same place as the sound of the microphone
    func trial(_ samples: [Int16]) { work.async { self.isPaused = false; self.hear(samples) } }

    func listen(_ id: String, _ language: String) {
        abort()
        self.id = id
        askedAt = Date()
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
        guard mayReadContacts() else { return [:] }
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

final class App: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        UIDevice.current.isBatteryMonitoringEnabled = true
        Jarvis.shared.begin()
        return true
    }
    func application(_ app: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let found = UISceneConfiguration(name: nil, sessionRole: session.role)
        found.delegateClass = Scene.self
        return found
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive answer: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        Jarvis.shared.touched()
        done()
    }
}

final class Scene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = .black
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = Jarvis.shared
        window.makeKeyAndVisible()
        self.window = window
    }
    func sceneDidBecomeActive(_ scene: UIScene) { Jarvis.shared.cameBack() }
}

final class Jarvis: UIViewController, WKUIDelegate, WKNavigationDelegate, AVSpeechSynthesizerDelegate {
    static let shared = Jarvis()
    let files = Files(), ear = Ear(), voice = AVSpeechSynthesizer()
    var page: WKWebView!, heard: AVAudioPlayer?
    var isReady = false, waiting: [String] = [], spoken: [ObjectIdentifier: String] = [:]
    // What the owner's touch on the notification does: open an address, or begin to listen
    var toOpen: URL?, hasCalled = false
    static let methods = ["kind", "ready", "wake", "wakeWanted", "isListening", "listen", "stopListening", "abortListening", "voices", "speak", "hush", "contacts", "hints", "look", "showPage", "shareFile", "saveChunk", "saveDone",
        "permissions", "allow", "open", "isKnown", "call", "sendWhatsApp", "sendSms", "openApp", "volume", "settingsPage", "battery", "calendar", "report",
        "notifications", "answer", "alarm", "timer", "play", "torch"]

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        page.frame = view.bounds
        page.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(page)
    }

    func begin() {
        UserDefaults.standard.register(defaults: ["wake": true])
        ear.isWanted = UserDefaults.standard.bool(forKey: "wake")
        if spot_open(resources.appendingPathComponent("models").path) == 0 { ear.trouble = String(cString: spot_trouble()) }
        ear.tell = { [weak self] id, kind, text in self?.tell("ear", json(["id": id, "kind": kind, "text": text])) }
        ear.onName = { [weak self] how in self?.called(how) }
        voice.delegate = self
        heard = try? AVAudioPlayer(contentsOf: resources.appendingPathComponent("heard.wav"))
        makePage()
        let center = NotificationCenter.default
        center.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] _ in self?.ear.again() }
        center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in self?.ear.again() }
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            // A phone call takes the microphone away and gives it back.
            let kind = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            if kind == AVAudioSession.InterruptionType.ended.rawValue { self?.ear.again() } else { self?.ear.stop() }
        }
        files.start(ready: { [weak self] in self?.load() }, failed: { [weak self] why in self?.ear.trouble = "files: \(why)" })
        if isTest { test() }
        else if AVCaptureDevice.authorizationStatus(for: .audio) == .authorized, ear.isWanted { ear.start() }
    }

    func load() { if !isReady { page.load(URLRequest(url: URL(string: home)!)) } }

    func cameBack() {
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        if ear.isWanted && !ear.isOn { ear.start() }
        if let url = toOpen { toOpen = nil; hasCalled = false; UIApplication.shared.open(url) }
        else if hasCalled { hasCalled = false; tell("name", "") }
    }

    func touched() { if UIApplication.shared.applicationState == .active { cameBack() } }

    func ask(_ then: @escaping () -> Void) {
        let done = { [weak self] in DispatchQueue.main.async { People.forget(); self?.tell("permissions", ""); then() } }
        AVCaptureDevice.requestAccess(for: .audio) { _ in
            SFSpeechRecognizer.requestAuthorization { _ in
                CNContactStore().requestAccess(for: .contacts) { _, _ in
                    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in
                        if #available(iOS 17, *) { EKEventStore().requestFullAccessToEvents { _, _ in done() } }
                        else { EKEventStore().requestAccess(to: .event) { _, _ in done() } }
                    }
                }
            }
        }
    }

    func makePage() {
        let settings = WKWebViewConfiguration()
        settings.userContentController.addUserScript(WKUserScript(source: """
            window.JarvisPhone = Object.fromEntries(\(json(Jarvis.methods)).map(name => [name, (...given) => JSON.parse(window.prompt("jarvis", JSON.stringify([name, ...given])) ?? "null")]));
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if isTest { settings.userContentController.addUserScript(WKUserScript(source: "window.troubles = []; for (const kind of ['error', 'unhandledrejection']) addEventListener(kind, event => troubles.push(event.message ?? String(event.reason?.stack ?? event.reason)))", injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        settings.mediaTypesRequiringUserActionForPlayback = []
        settings.allowsInlineMediaPlayback = true
        page = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: settings)
        page.uiDelegate = self
        page.navigationDelegate = self
        page.isOpaque = false
        page.backgroundColor = .black
        page.scrollView.contentInsetAdjustmentBehavior = .never
        page.scrollView.bounces = false
    }

    func wants(_ isOn: Bool) {
        ear.isWanted = isOn
        UserDefaults.standard.set(isOn, forKey: "wake")
        isOn ? ear.start() : ear.stop()
    }

    func called(_ how: String) {
        // It says its own name now and then.
        if how == "short" && voice.isSpeaking { return }
        voice.stopSpeaking(at: .immediate)
        heard?.play()
        let at = Date()
        tell("name", how)
        guard UIApplication.shared.applicationState != .active else { return }
        // Behind other apps the page may be asleep. Then the owner's touch wakes it.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
            guard self.ear.askedAt < at, UIApplication.shared.applicationState != .active else { return }
            self.hasCalled = true
            self.notify("I'm here", "Touch this, then speak.")
        }
    }

    func notify(_ title: String, _ text: String) {
        let note = UNMutableNotificationContent()
        (note.title, note.body, note.sound) = (title, text, .default)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "jarvis", content: note, trigger: nil))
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
        case "kind": return "iphone"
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
            let began = Date()
            defer { if isTest { print("TEST voices took \(Date().timeIntervalSince(began)) s") } }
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
            return json(["microphone": AVCaptureDevice.authorizationStatus(for: .audio) == .authorized, "speech": SFSpeechRecognizer.authorizationStatus() == .authorized,
                "contacts": mayReadContacts(), "calendar": mayReadCalendar(), "calls": true, "sms": false, "send": false,
                "onlySome": seesOnlySome(), "notes": true, "front": true, "notifications": false, "maker": "Apple"])
        case "allow":
            if text(0) == "app" { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) }
            else if text(0) == "basics" {
                ask { [weak self] in
                    self?.ear.start()
                    // A second time an iPhone doesn't ask, and only its own page helps.
                    if AVCaptureDevice.authorizationStatus(for: .audio) != .authorized || SFSpeechRecognizer.authorizationStatus() != .authorized || !mayReadContacts() || !mayReadCalendar() {
                        UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
                    }
                }
            }
        case "open": return opened(text(0))
        case "isKnown": return People.knows(text(0))
        case "call":
            guard People.knows(text(0)), text(0).range(of: #"^\+?\d{8,15}$"#, options: .regularExpression) != nil else { return false }
            return opened("tel:\(text(0))")
        case "openApp": return openedApp(text(0))
        case "torch":
            guard let light = AVCaptureDevice.default(for: .video), light.hasTorch, (try? light.lockForConfiguration()) != nil else { return false }
            light.torchMode = flag(0) ? .on : .off
            light.unlockForConfiguration()
            return true
        case "settingsPage":
            guard text(0) == "settings" else { return false }
            return shown(URL(string: UIApplication.openSettingsURLString)!)
        case "battery":
            let level = UIDevice.current.batteryLevel
            return "\(level < 0 ? 100 : Int((level * 100).rounded())),\([.charging, .full].contains(UIDevice.current.batteryState))"
        case "calendar": return calendar(number(0), number(1))
        case "report":
            return "Jarvis for iPhone 1.3, iOS \(UIDevice.current.systemVersion)\nAllowed: \(answer("permissions", []))\nContacts: \(People.all().count)\n"
                + "Listening: \(ear.isOn)\(ear.isPaused ? " (paused)" : ""), loudness \(Int(ear.loudness)), last score \(ear.score), of Jarvis alone \(ear.short), heard its name \(ear.times) times"
                + (ear.trouble.isEmpty ? "" : ", trouble: \(ear.trouble)")
        case "notifications": return ""
        default: return false
        }
        return NSNull()
    }

    func showPage(_ name: String, _ html: String) {
        let page = UINavigationController(rootViewController: Shown(name, html))
        page.modalPresentationStyle = .fullScreen
        (presentedViewController ?? self).present(page, animated: true)
    }

    func give(_ file: URL) { share(file, from: presentedViewController ?? self) }

    func opened(_ address: String) -> Bool {
        if address.hasPrefix("gmail:") {
            // Gmail takes the same parts in another form. Without Gmail it goes to the mail app.
            let parts = URLComponents(string: "mailto:" + address.dropFirst(6)), app = "googlegmail:///co?"
            let mail = URL(string: "mailto:" + address.dropFirst(6))
            guard let parts, UIApplication.shared.canOpenURL(URL(string: app)!) else { return mail.map(shown) ?? false }
            let query = (["to=" + parts.percentEncodedPath.replacingOccurrences(of: "@", with: "%40")] + [parts.percentEncodedQuery].compactMap { $0 }).joined(separator: "&")
            return (URL(string: app + query) ?? mail).map(shown) ?? false
        }
        if let url = URL(string: address), url.host == "wa.me", UIApplication.shared.canOpenURL(URL(string: "whatsapp://")!) {
            let phone = url.path.dropFirst(), parts = [phone.isEmpty ? nil : "phone=\(phone)", url.query].compactMap { $0 }
            if let app = URL(string: "whatsapp://send?" + parts.joined(separator: "&")) { return shown(app) }
        }
        guard let url = URL(string: address), ["https", "http", "mailto", "tel", "sms", "upi", "phonepe", "gpay", "paytmmp"].contains(url.scheme ?? "") else { return false }
        return shown(url)
    }

    func shown(_ url: URL) -> Bool {
        if UIApplication.shared.applicationState == .active { UIApplication.shared.open(url) }
        else {
            // An iPhone doesn't let an app open anything from behind another one.
            toOpen = url
            notify("Ready", url.scheme == "tel" ? "Touch this to call." : "Touch this to open it.")
        }
        return true
    }

    static let apps: [(String, [String], String)] = [("WhatsApp", ["whatsapp"], "whatsapp://"), ("Instagram", ["insta"], "instagram://"), ("YouTube", [], "youtube://"),
        ("YouTube Music", [], "youtubemusic://"), ("Spotify", [], "spotify://"), ("Google Maps", [], "comgooglemaps://"), ("Gmail", [], "googlegmail://"), ("Chrome", ["googlechrome"], "googlechrome://"),
        ("Facebook", [], "fb://"), ("Messenger", [], "fb-messenger://"), ("Telegram", [], "tg://"), ("X", ["twitter"], "twitter://"), ("LinkedIn", [], "linkedin://"), ("Snapchat", [], "snapchat://"),
        ("Netflix", [], "nflx://"), ("PhonePe", [], "phonepe://"), ("Paytm", [], "paytmmp://"), ("Uber", [], "uber://"), ("Zomato", [], "zomato://"), ("Swiggy", [], "swiggy://"),
        ("Flipkart", [], "flipkart://"), ("Zoom", [], "zoomus://"), ("Claude", [], "claude://"), ("Maps", ["applemaps"], "maps://"), ("Photos", ["gallery"], "photos-redirect://"),
        ("Calendar", [], "calshow://"), ("Notes", [], "mobilenotes://"), ("Reminders", [], "x-apple-reminderkit://"), ("Music", ["applemusic"], "music://"), ("App Store", [], "itms-apps://"),
        ("Messages", ["sms", "imessage"], "sms:"), ("Mail", ["email"], "message://"), ("FaceTime", [], "facetime://"), ("Files", [], "shareddocuments://"), ("Shortcuts", [], "shortcuts://"),
        ("Safari", ["browser"], "https://www.google.com")]

    func openedApp(_ wanted: String) -> String {
        let plain = { (text: String) in String(text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }) }
        let name = plain(wanted)
        guard !name.isEmpty else { return "?" }
        let there = Jarvis.apps.filter { UIApplication.shared.canOpenURL(URL(string: $0.2)!) }
        if let best = there.first(where: { plain($0.0) == name || $0.1.contains(name) }) { return shown(URL(string: best.2)!) ? best.0 : "?" }
        let near = there.filter { plain($0.0).contains(name) || (name.contains(plain($0.0)) && $0.0.count > 3) }
        return "?" + near.prefix(6).map(\.0).joined(separator: ", ")
    }

    func calendar(_ from: Double, _ to: Double) -> String {
        guard mayReadCalendar() else { return "" }
        let store = EKEventStore()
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
    // The iPhone ends a page that has slept for long. It begins again, and nothing is lost.
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { isReady = false; load() }

    // A trial on a pretend iPhone

    func test() {
        func log(_ text: String) { print("TEST " + text); fflush(stdout) }
        let one = CNMutableContact(), save = CNSaveRequest()
        one.givenName = "Maira"; one.familyName = "Khan"
        one.phoneNumbers = [CNLabeledValue(label: CNLabelPhoneNumberMobile, value: CNPhoneNumber(stringValue: "098111 22233"))]
        save.add(one, toContainerWithIdentifier: nil)
        do { try CNContactStore().execute(save) } catch { log("contact \(error)") }
        let began = Date()
        func look() {
            page.evaluateJavaScript("[document.body?.dataset.state, document.querySelector('#panel-title')?.textContent, window.troubles?.join()].join('|')") { found, _ in
                log("after \(Int(Date().timeIntervalSince(began))) s: \(found ?? "nothing")")
                if (found as? String)?.hasPrefix("starting") == false, (found as? String)?.count ?? 0 > 2 { DispatchQueue.main.asyncAfter(deadline: .now() + 8) { go() } }
                else if Date().timeIntervalSince(began) < 80 { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { look() } }
                else { go() }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { look() }
        func go() {
            self.page.evaluateJavaScript("JSON.stringify([document.body.dataset.state, document.querySelector('#panel-title').textContent, isSecureContext, speechSynthesis.getVoices().length, innerWidth, innerHeight, getComputedStyle(document.querySelector('#panel > header')).paddingTop, JarvisPhone.report()])") { found, error in
                log("page \(found ?? "nil") \(error.map(String.init(describing:)) ?? "")")
                self.page.__callAsyncJavaScript("""
                    window.names = 0; const old = window.fromPhone; window.fromPhone = (a, b) => { if (a === "name") window.names++; old(a, b); };
                    const {run, schemas, atOnce} = await import(location.origin + "/js/tools.js"); const {Contacts} = await import(location.origin + "/js/contacts.js");
                    const contacts = new Contacts({people: [], keep() {}}); contacts.replace(JSON.parse(JarvisPhone.contacts()));
                    const app = {isStopped: () => false, addCard(c) { this.card = c.title; }, contacts};
                    const out = [schemas.map(one => one.name).join(), contacts.count, atOnce("Hey Jarvis, call Myra", contacts)?.says];
                    for (const [name, input] of [["find_contact", {name: "Myra"}], ["open_app", {name: "Zzz"}], ["device_status", {}], ["read_calendar", {from: "2026-12-28", to: "2026-12-29"}]]) out.push((await run({name, input}, app)).text);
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
                    let bytes = (try? Data(contentsOf: resources.appendingPathComponent("hey.wav"))) ?? Data()
                    let sound = [Int16](repeating: 0, count: 32000) + bytes.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }.map { Int16(Float($0) * 0.03) } + [Int16](repeating: 0, count: 16000)
                    self.ear.stop()
                    self.ear.trial(sound.map { $0 &+ Int16.random(in: -8...8) })
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                        self.page.evaluateJavaScript("window.names") { found, _ in
                            log("name heard \(self.ear.times) times, score \(self.ear.score), page told \(found ?? "nil")")
                            self.ear.start()
                            let alone = (try? Data(contentsOf: resources.appendingPathComponent("jarvis.wav"))) ?? Data()
                            let second = [Int16](repeating: 0, count: 40000) + alone.dropFirst(44).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }.map { Int16(Float($0) * 0.05) } + [Int16](repeating: 0, count: 16000)
                            let before = self.ear.times
                            self.ear.trial(second.map { $0 &+ Int16.random(in: -8...8) })
                            Thread.sleep(forTimeInterval: 1.5)
                            log("alone: heard \(self.ear.times - before), sure \(self.ear.short)")
                            log("microphone on \(self.ear.isOn) \(self.ear.trouble)")
                            self.page.evaluateJavaScript("window.sitePicture ?? ''") { found, _ in
                                log("PICTURE \(found ?? "") END")
                                self.showPage("Try", "<!DOCTYPE html><html><body style='background:#fc0;font:40px sans-serif'><h1>Finished page</h1></body></html>")
                                DispatchQueue.main.asyncAfter(deadline: .now() + 3) { log("over") }
                            }
                        }
                    }
                }
            }
        }
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(App.self))
