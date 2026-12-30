import Foundation
import UIKit
import CommonCrypto
import LocalAuthentication
import Security

final class PinAccess {
    private weak var presenter: MainViewController?
    private let service = "bo.prestamos.local.pin"
    private let defaults = UserDefaults.standard
    private weak var activeAlert: UIAlertController?
    private(set) var promptingDeviceAuth = false

    init(presenter: MainViewController) {
        self.presenter = presenter
    }

    var hasPin: Bool {
        keychainData(account: "hash") != nil && keychainData(account: "salt") != nil
    }

    func dismiss() {
        activeAlert?.dismiss(animated: false)
        activeAlert = nil
    }

    func openWithAppPin() {
        if !hasPin {
            newPin(
                title: "Configurar PIN de acceso",
                message: "Primer inicio: crea un PIN de 4 dígitos para abrir Mis préstamos."
            )
            return
        }
        authenticate(title: "PIN de Mis préstamos", allowRecovery: true) { [weak self] in
            self?.presenter?.openApp()
        }
    }

    func configure() {
        if hasPin {
            authenticate(title: "PIN actual", allowRecovery: false) { [weak self] in
                self?.newPin(title: "Nuevo PIN de acceso", message: nil)
            }
        } else {
            newPin(title: "Nuevo PIN de acceso", message: nil)
        }
    }

    private func authenticate(title: String, allowRecovery: Bool, onSuccess: @escaping () -> Void) {
        prompt(title: title, message: nil, allowRecovery: allowRecovery) { [weak self] pin in
            guard let self else { return }
            let now = Date().timeIntervalSince1970
            let waitUntil = self.defaults.double(forKey: "pin_wait_until")
            if now < waitUntil {
                self.presenter?.showToastMessage("Espere un minuto antes de volver a intentar.")
                self.authenticate(title: title, allowRecovery: allowRecovery, onSuccess: onSuccess)
                return
            }
            guard self.verify(pin: pin) else {
                let count = self.defaults.integer(forKey: "pin_tries") + 1
                self.defaults.set(count % 5, forKey: "pin_tries")
                self.defaults.set(count % 5 == 0 ? now + 60.0 : 0.0, forKey: "pin_wait_until")
                self.presenter?.showToastMessage("PIN incorrecto.")
                self.authenticate(title: title, allowRecovery: allowRecovery, onSuccess: onSuccess)
                return
            }
            self.defaults.removeObject(forKey: "pin_tries")
            self.defaults.removeObject(forKey: "pin_wait_until")
            onSuccess()
        }
    }

    private func recover() {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            presenter?.showToastMessage("Configure Face ID, Touch ID o código del iPhone para restablecer su PIN.")
            openWithAppPin()
            return
        }
        promptingDeviceAuth = true
        context.evaluatePolicy(
            .deviceOwnerAuthentication,
            localizedReason: "Confirma tu identidad para restablecer el PIN de Mis préstamos"
        ) { [weak self] success, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.promptingDeviceAuth = false
                if success {
                    self.newPin(title: "Nuevo PIN de acceso", message: nil)
                } else {
                    self.openWithAppPin()
                }
            }
        }
    }

    private func newPin(title: String, message: String?) {
        prompt(title: title, message: message, allowRecovery: false) { [weak self] first in
            self?.prompt(title: "Repita el nuevo PIN", message: nil, allowRecovery: false) { second in
                guard let self else { return }
                guard first == second else {
                    self.presenter?.showToastMessage("Los PIN no coinciden.")
                    self.newPin(title: title, message: message)
                    return
                }
                var saltBytes = [UInt8](repeating: 0, count: 16)
                guard SecRandomCopyBytes(kSecRandomDefault, saltBytes.count, &saltBytes) == errSecSuccess else {
                    self.presenter?.showToastMessage("No se pudo generar el salt del PIN.")
                    return
                }
                let salt = Data(saltBytes)
                let hash = Self.derive(pin: first, salt: salt)
                guard self.saveKeychainData(salt, account: "salt"),
                      self.saveKeychainData(hash, account: "hash") else {
                    self.presenter?.showToastMessage("No se pudo guardar el PIN en Keychain.")
                    return
                }
                self.defaults.removeObject(forKey: "pin_tries")
                self.defaults.removeObject(forKey: "pin_wait_until")
                self.presenter?.showToastMessage("PIN guardado.")
                self.presenter?.notifyPinSaved()
            }
        }
    }

    private func prompt(
        title: String,
        message: String?,
        allowRecovery: Bool,
        onSubmit: @escaping (String) -> Void
    ) {
        dismiss()
        guard let presenter else { return }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addTextField { tf in
            tf.placeholder = "4 dígitos"
            tf.keyboardType = .numberPad
            tf.isSecureTextEntry = true
        }
        let confirm = UIAlertAction(title: "Continuar", style: .default) { [weak self, weak alert] _ in
            let text = alert?.textFields?.first?.text ?? ""
            guard text.range(of: "^[0-9]{4}$", options: .regularExpression) != nil else {
                self?.presenter?.showToastMessage("Ingrese cuatro dígitos.")
                self?.prompt(title: title, message: message, allowRecovery: allowRecovery, onSubmit: onSubmit)
                return
            }
            onSubmit(text)
        }
        alert.addAction(confirm)
        if allowRecovery {
            alert.addAction(UIAlertAction(title: "Olvidé mi PIN", style: .default) { [weak self] _ in
                self?.recover()
            })
        }
        if presenter.isUnlocked {
            alert.addAction(UIAlertAction(title: "Cancelar", style: .cancel))
        }
        activeAlert = alert
        presenter.present(alert, animated: true)
    }

    private func verify(pin: String) -> Bool {
        guard let salt = keychainData(account: "salt"),
              let expected = keychainData(account: "hash") else {
            return false
        }
        let actual = Self.derive(pin: pin, salt: salt)
        guard actual.count == expected.count else { return false }
        var diff: UInt8 = 0
        for i in 0..<actual.count { diff |= actual[i] ^ expected[i] }
        return diff == 0
    }

    private static func derive(pin: String, salt: Data) -> Data {
        let pinData = Array(pin.utf8)
        var derived = [UInt8](repeating: 0, count: 32)
        salt.withUnsafeBytes { saltBuf in
            guard let saltPtr = saltBuf.bindMemory(to: UInt8.self).baseAddress else { return }
            _ = CCKeyDerivationPBKDF(
                CCPBKDFAlgorithm(kCCPBKDF2),
                pin,
                pinData.count,
                saltPtr,
                salt.count,
                CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                120_000,
                &derived,
                derived.count
            )
        }
        return Data(derived)
    }

    private func saveKeychainData(_ data: Data, account: String) -> Bool {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    private func keychainData(account: String) -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
        return result as? Data
    }
}
