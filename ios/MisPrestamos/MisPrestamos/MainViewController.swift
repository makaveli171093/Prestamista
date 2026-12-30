import UIKit
import WebKit
import PhotosUI
import UniformTypeIdentifiers

final class MainViewController: UIViewController {
    private var webView: WKWebView!
    private var secureHost: UITextField?
    private var privacyShield: UIView?
    private var devLogoView: UIImageView?
    private var appLabelView: UILabel?
    private var devCaptionView: UILabel?

    private lazy var pinAccess = PinAccess(presenter: self)
    private let defaults = UserDefaults.standard
    private let graceInterval: TimeInterval = 20.0

    private(set) var isUnlocked = false
    private var awaitingExternalPicker = false
    private var lastStoppedAt: Date?
    private var pendingLoanId: String?
    private var pendingEventId: String?
    private var pendingExportURL: URL?

    override func viewDidLoad() {
        super.viewDidLoad()
        setupLaunchCanvas()
        setupWebView()
        applyScreenshotProtection()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        handleAppDidBecomeActive()
    }

    func handleAppDidBecomeActive() {
        privacyShield?.isHidden = true
        if isUnlocked {
            webView.isHidden = false
            return
        }
        if pinAccess.promptingDeviceAuth { return }
        if awaitingExternalPicker {
            awaitingExternalPicker = false
            if webView.url != nil {
                openApp()
                return
            }
        }
        if let stopped = lastStoppedAt, Date().timeIntervalSince(stopped) < graceInterval, webView.url != nil {
            openApp()
            return
        }
        pinAccess.openWithAppPin()
    }

    func handleAppWillResignActive() {
        if !allowScreenshots {
            privacyShield?.isHidden = false
        }
    }

    func handleAppDidEnterBackground() {
        let wasUnlocked = isUnlocked
        pinAccess.dismiss()
        if !awaitingExternalPicker {
            isUnlocked = false
        }
        lastStoppedAt = wasUnlocked ? Date() : nil
        webView.isHidden = true
    }

    private var allowScreenshots: Bool {
        defaults.bool(forKey: "allowScreenshots")
    }

    private func preferredThemeMode() -> String {
        defaults.string(forKey: "theme") ?? "auto"
    }

    private func effectiveIsDark() -> Bool {
        let mode = preferredThemeMode()
        if mode == "dark" { return true }
        if mode == "light" { return false }
        return traitCollection.userInterfaceStyle == .dark
    }

    private func setupLaunchCanvas() {
        let dark = effectiveIsDark()
        view.backgroundColor = dark ? UIColor(red: 0.09, green: 0.086, blue: 0.082, alpha: 1) : UIColor(red: 0.984, green: 0.973, blue: 0.953, alpha: 1)

        let centerStack = UIStackView()
        centerStack.axis = .vertical
        centerStack.alignment = .center
        centerStack.spacing = 10
        centerStack.translatesAutoresizingMaskIntoConstraints = false

        let icon = UIImageView(image: UIImage(named: "arena_dolar"))
        icon.contentMode = .scaleAspectFit
        icon.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            icon.widthAnchor.constraint(equalToConstant: 64),
            icon.heightAnchor.constraint(equalToConstant: 64)
        ])

        let title = UILabel()
        title.text = "Mis préstamos"
        title.font = .systemFont(ofSize: 20, weight: .bold)
        title.textColor = dark ? UIColor(red: 0.945, green: 0.933, blue: 0.922, alpha: 1) : UIColor(red: 0.165, green: 0.145, blue: 0.125, alpha: 1)
        appLabelView = title

        centerStack.addArrangedSubview(icon)
        centerStack.addArrangedSubview(title)
        view.addSubview(centerStack)

        let devStack = UIStackView()
        devStack.axis = .vertical
        devStack.alignment = .center
        devStack.spacing = 6
        devStack.translatesAutoresizingMaskIntoConstraints = false

        let caption = UILabel()
        caption.text = "Desarrollado por:"
        caption.font = .systemFont(ofSize: 11, weight: .regular)
        caption.textColor = dark ? UIColor(red: 0.72, green: 0.68, blue: 0.64, alpha: 1) : UIColor(red: 0.40, green: 0.37, blue: 0.33, alpha: 1)
        devCaptionView = caption

        let logo = UIImageView(image: UIImage(named: dark ? "helptech_lp_dark" : "helptech_lp"))
        logo.contentMode = .scaleAspectFit
        logo.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            logo.heightAnchor.constraint(equalToConstant: 44),
            logo.widthAnchor.constraint(lessThanOrEqualToConstant: 140)
        ])
        devLogoView = logo

        devStack.addArrangedSubview(caption)
        devStack.addArrangedSubview(logo)
        view.addSubview(devStack)

        NSLayoutConstraint.activate([
            centerStack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            centerStack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 72),
            devStack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            devStack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24)
        ])
    }

    private func setupWebView() {
        let config = WKWebViewConfiguration()
        let controller = WKUserContentController()
        controller.add(self, name: "prestamos")

        let boot: [String: Any] = [
            "ledger": LedgerStore.shared.readLedger(),
            "initialSetupDone": defaults.bool(forKey: "initialSetupDone"),
            "hasPin": pinAccess.hasPin,
            "theme": preferredThemeMode(),
            "allowScreenshots": allowScreenshots
        ]
        if let jsonData = try? JSONSerialization.data(withJSONObject: boot),
           let jsonStr = String(data: jsonData, encoding: .utf8) {
            let script = WKUserScript(
                source: "window.__PRESTAMOS_IOS_BOOT__ = \(jsonStr);",
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            controller.addUserScript(script)
        }

        config.userContentController = controller
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.isHidden = true
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic

        // Secure host container allows toggling iOS screenshot capture prevention
        let field = UITextField()
        field.isSecureTextEntry = !allowScreenshots
        field.isUserInteractionEnabled = true
        field.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(field)
        NSLayoutConstraint.activate([
            field.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            field.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            field.topAnchor.constraint(equalTo: view.topAnchor),
            field.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        secureHost = field

        let targetHost = field.subviews.first ?? view!
        webView.translatesAutoresizingMaskIntoConstraints = false
        targetHost.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: targetHost.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: targetHost.trailingAnchor),
            webView.topAnchor.constraint(equalTo: targetHost.topAnchor),
            webView.bottomAnchor.constraint(equalTo: targetHost.bottomAnchor)
        ])

        let shield = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
        shield.translatesAutoresizingMaskIntoConstraints = false
        shield.isHidden = true
        view.addSubview(shield)
        NSLayoutConstraint.activate([
            shield.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            shield.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            shield.topAnchor.constraint(equalTo: view.topAnchor),
            shield.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        privacyShield = shield
    }

    private func applyThemeAppearance() {
        let mode = preferredThemeMode()
        overrideUserInterfaceStyle = mode == "dark" ? .dark : mode == "light" ? .light : .unspecified
        let dark = effectiveIsDark()
        view.backgroundColor = dark ? UIColor(red: 0.09, green: 0.086, blue: 0.082, alpha: 1) : UIColor(red: 0.984, green: 0.973, blue: 0.953, alpha: 1)
        appLabelView?.textColor = dark ? UIColor(red: 0.945, green: 0.933, blue: 0.922, alpha: 1) : UIColor(red: 0.165, green: 0.145, blue: 0.125, alpha: 1)
        devCaptionView?.textColor = dark ? UIColor(red: 0.72, green: 0.68, blue: 0.64, alpha: 1) : UIColor(red: 0.40, green: 0.37, blue: 0.33, alpha: 1)
        devLogoView?.image = UIImage(named: dark ? "helptech_lp_dark" : "helptech_lp")
    }

    private func applyScreenshotProtection() {
        secureHost?.isSecureTextEntry = !allowScreenshots
    }

    func openApp() {
        isUnlocked = true
        lastStoppedAt = nil
        webView.isHidden = false
        if webView.url == nil, let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "assets") {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }

    func notifyPinSaved() {
        if !isUnlocked {
            openApp()
        } else {
            webView.evaluateJavaScript("window.__iosSetPinConfigured && window.__iosSetPinConfigured(true); window.pinSetupSaved && window.pinSetupSaved();")
        }
    }

    func showToastMessage(_ message: String) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        present(alert, animated: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) {
            alert.dismiss(animated: true)
        }
    }
}

extension MainViewController: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "save":
            if isUnlocked, let data = body["data"] as? String {
                _ = LedgerStore.shared.writeLedger(data)
            }
        case "finishInitialSetup":
            if isUnlocked {
                defaults.set(true, forKey: "initialSetupDone")
            }
        case "configurePin":
            if isUnlocked { pinAccess.configure() }
        case "setTheme":
            if let theme = body["theme"] as? String, ["light", "dark", "auto"].contains(theme) {
                defaults.set(theme, forKey: "theme")
                applyThemeAppearance()
            }
        case "setAllowScreenshots":
            let allow = (body["allow"] as? Bool) ?? false
            defaults.set(allow, forKey: "allowScreenshots")
            applyScreenshotProtection()
        case "attach":
            pendingLoanId = body["loanId"] as? String
            pendingEventId = body["eventId"] as? String
            presentAttachPicker()
        case "photo":
            if let name = body["name"] as? String { presentPhoto(name: name) }
        case "printReport":
            presentPrintController()
        case "shareText":
            let title = body["title"] as? String ?? "Mis préstamos"
            let text = body["text"] as? String ?? ""
            presentShare(title: title, text: text)
        case "copyText":
            if let text = body["text"] as? String {
                UIPasteboard.general.string = text
                showToastMessage("Copiado al portapapeles.")
            }
        case "exportCopy":
            exportPortableZip()
        case "importCopy":
            importPortableZip()
        default:
            break
        }
    }

    private func presentAttachPicker() {
        let sheet = UIAlertController(title: "Adjuntar comprobante", message: nil, preferredStyle: .actionSheet)
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
            sheet.addAction(UIAlertAction(title: "Tomar foto", style: .default) { [weak self] _ in
                guard let self else { return }
                self.awaitingExternalPicker = true
                let cam = UIImagePickerController()
                cam.sourceType = .camera
                cam.delegate = self
                self.present(cam, animated: true)
            })
        }
        sheet.addAction(UIAlertAction(title: "Elegir imagen", style: .default) { [weak self] _ in
            guard let self else { return }
            self.awaitingExternalPicker = true
            var config = PHPickerConfiguration()
            config.filter = .images
            config.selectionLimit = 1
            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            self.present(picker, animated: true)
        })
        sheet.addAction(UIAlertAction(title: "Cancelar", style: .cancel))
        present(sheet, animated: true)
    }

    private func handlePickedImage(_ image: UIImage) {
        guard let loanId = pendingLoanId, let eventId = pendingEventId else { return }
        let maxDim: CGFloat = 1920
        let scale = min(1, maxDim / max(image.size.width, image.size.height))
        let targetSize = CGSize(width: max(1, image.size.width * scale), height: max(1, image.size.height * scale))
        let renderer = UIGraphicsImageRenderer(size: targetSize)
        let scaled = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
        guard let jpeg = scaled.jpegData(compressionQuality: 0.85) else {
            showToastMessage("No se pudo guardar la imagen.")
            return
        }
        let fileName = UUID().uuidString.lowercased() + ".jpg"
        do {
            try LedgerStore.shared.savePhoto(name: fileName, data: jpeg)
            let js = "typeof attached==='function' && attached(\(jsString(loanId)), \(jsString(eventId)), \(jsString(fileName)));"
            webView.evaluateJavaScript(js)
        } catch {
            showToastMessage("No se pudo guardar la imagen.")
        }
    }

    private func presentPhoto(name: String) {
        guard let data = LedgerStore.shared.loadPhoto(name: name),
              let img = UIImage(data: data) else {
            showToastMessage("El comprobante no se encuentra en este dispositivo.")
            return
        }
        let vc = UIViewController()
        vc.view.backgroundColor = .systemBackground
        let iv = UIImageView(image: img)
        iv.contentMode = .scaleAspectFit
        iv.translatesAutoresizingMaskIntoConstraints = false
        vc.view.addSubview(iv)
        NSLayoutConstraint.activate([
            iv.leadingAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            iv.trailingAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.trailingAnchor, constant: -12),
            iv.topAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.topAnchor, constant: 12),
            iv.bottomAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.bottomAnchor, constant: -12)
        ])
        vc.navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Cerrar", style: .done, target: self, action: #selector(dismissModal))
        let nav = UINavigationController(rootViewController: vc)
        present(nav, animated: true)
    }

    @objc private func dismissModal() {
        dismiss(animated: true)
    }

    private func presentPrintController() {
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = "Reporte de préstamos"
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info
        controller.printFormatter = webView.viewPrintFormatter()
        controller.present(animated: true)
    }

    private func presentShare(title: String, text: String) {
        guard !text.isEmpty else { return }
        awaitingExternalPicker = true
        let av = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        present(av, animated: true)
    }

    private func exportPortableZip() {
        let raw = LedgerStore.shared.readLedger()
        guard let ledgerData = raw.data(using: .utf8) else { return }
        do {
            let photos = try ZipBackup.validateAndCollectPhotos(from: ledgerData)
            var entries: [(String, Data)] = [("prestamos-v1.json", ledgerData)]
            var missing = 0
            for name in photos {
                if let data = LedgerStore.shared.loadPhoto(name: name) {
                    entries.append((name, data))
                } else {
                    missing += 1
                }
            }
            let zipData = ZipBackup.createZip(entries: entries)
            let formatter = DateFormatter()
            formatter.dateFormat = "yyyyMMdd-HHmmss"
            let fileName = "Mis-prestamos-\(formatter.string(from: Date())).zip"
            let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
            try zipData.write(to: tempURL, options: .atomic)
            pendingExportURL = tempURL
            awaitingExternalPicker = true
            let picker = UIDocumentPickerViewController(forExporting: [tempURL], asCopy: true)
            picker.delegate = self
            present(picker, animated: true)
            if missing > 0 {
                showToastMessage("Copia lista (\(missing) comprobante(s) no estaban en este dispositivo).")
            }
        } catch {
            showToastMessage("No se pudo generar la copia: \(error.localizedDescription)")
        }
    }

    private func importPortableZip() {
        awaitingExternalPicker = true
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.zip], asCopy: true)
        picker.delegate = self
        present(picker, animated: true)
    }

    private func jsString(_ s: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [s]),
              let arr = String(data: data, encoding: .utf8) else { return "\"\"" }
        return String(arr.dropFirst().dropLast())
    }
}

extension MainViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.isFileURL {
            decisionHandler(.allow)
            return
        }
        let s = url.absoluteString
        if s.hasPrefix("tel:") || s.hasPrefix("https://wa.me/") {
            awaitingExternalPicker = true
            UIApplication.shared.open(url)
        }
        decisionHandler(.cancel)
    }
}

extension MainViewController: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        awaitingExternalPicker = false
        picker.dismiss(animated: true)
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        awaitingExternalPicker = false
        picker.dismiss(animated: true)
        if let img = info[.originalImage] as? UIImage {
            handlePickedImage(img)
        }
    }
}

extension MainViewController: PHPickerViewControllerDelegate {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        awaitingExternalPicker = false
        picker.dismiss(animated: true)
        guard let provider = results.first?.itemProvider, provider.canLoadObject(ofClass: UIImage.self) else { return }
        provider.loadObject(ofClass: UIImage.self) { [weak self] obj, _ in
            guard let img = obj as? UIImage else { return }
            DispatchQueue.main.async {
                self?.handlePickedImage(img)
            }
        }
    }
}

extension MainViewController: UIDocumentPickerDelegate {
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        awaitingExternalPicker = false
        if let url = pendingExportURL {
            try? FileManager.default.removeItem(at: url)
            pendingExportURL = nil
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        awaitingExternalPicker = false
        if let temp = pendingExportURL {
            try? FileManager.default.removeItem(at: temp)
            pendingExportURL = nil
            showToastMessage("Copia guardada.")
            return
        }
        guard let url = urls.first else { return }
        let confirm = UIAlertController(
            title: "Restaurar copia",
            message: "Esta copia reemplazará los préstamos y movimientos actuales en este dispositivo.",
            preferredStyle: .alert
        )
        confirm.addAction(UIAlertAction(title: "Cancelar", style: .cancel))
        confirm.addAction(UIAlertAction(title: "Restaurar", style: .destructive) { [weak self] _ in
            self?.restoreFromZip(url: url)
        })
        present(confirm, animated: true)
    }

    private func restoreFromZip(url: URL) {
        var imported: [URL] = []
        var committed = false
        defer {
            if !committed {
                for f in imported { try? FileManager.default.removeItem(at: f) }
            }
        }
        do {
            let zipData = try Data(contentsOf: url)
            let files = try ZipBackup.parseZip(zipData)
            guard let manifest = files["prestamos-v1.json"],
                  let ledgerText = String(data: manifest, encoding: .utf8) else {
                throw ZipBackupError.missingManifest
            }
            let photos = try ZipBackup.validateAndCollectPhotos(from: manifest)
            for name in photos {
                guard let pData = files[name], let dst = LedgerStore.shared.photoURL(for: name) else { continue }
                if !FileManager.default.fileExists(atPath: dst.path) {
                    imported.append(dst)
                }
                try LedgerStore.shared.savePhoto(name: name, data: pData)
            }
            guard LedgerStore.shared.writeLedger(ledgerText) else {
                throw ZipBackupError.invalidSchema("No se pudo guardar el libro contable.")
            }
            committed = true
            if let bootData = try? JSONSerialization.data(withJSONObject: [
                "ledger": ledgerText,
                "initialSetupDone": defaults.bool(forKey: "initialSetupDone"),
                "hasPin": pinAccess.hasPin,
                "theme": preferredThemeMode(),
                "allowScreenshots": allowScreenshots
            ]), let bootStr = String(data: bootData, encoding: .utf8) {
                webView.configuration.userContentController.removeAllUserScripts()
                webView.configuration.userContentController.addUserScript(WKUserScript(
                    source: "window.__PRESTAMOS_IOS_BOOT__ = \(bootStr);",
                    injectionTime: .atDocumentStart,
                    forMainFrameOnly: true
                ))
            }
            webView.reload()
            showToastMessage("Copia restaurada.")
        } catch {
            showToastMessage("No se pudo restaurar: \(error.localizedDescription)")
        }
    }
}
