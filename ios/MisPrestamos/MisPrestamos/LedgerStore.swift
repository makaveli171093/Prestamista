import Foundation

final class LedgerStore {
    static let shared = LedgerStore()
    private let queue = DispatchQueue(label: "bo.prestamos.local.ledger")
    private let fm = FileManager.default

    var baseDirectory: URL {
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("Prestamos", isDirectory: true)
        if !fm.fileExists(atPath: dir.path) {
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [
                .protectionKey: FileProtectionType.completeUnlessOpen
            ])
        }
        return dir
    }

    private var ledgerURL: URL {
        baseDirectory.appendingPathComponent("ledger.json")
    }

    func readLedger() -> String {
        queue.sync {
            guard let data = try? Data(contentsOf: ledgerURL),
                  let text = String(data: data, encoding: .utf8) else {
                return "{\"clients\":[],\"loans\":[]}"
            }
            return text
        }
    }

    @discardableResult
    func writeLedger(_ json: String) -> Bool {
        queue.sync {
            guard let data = json.data(using: .utf8) else { return false }
            do {
                try data.write(to: ledgerURL, options: [.atomic, .completeFileProtectionUnlessOpen])
                return true
            } catch {
                return false
            }
        }
    }

    func photoURL(for name: String) -> URL? {
        guard name.range(of: "^[a-f0-9-]{1,64}\\.jpg$", options: .regularExpression) != nil else {
            return nil
        }
        return baseDirectory.appendingPathComponent(name)
    }

    func savePhoto(name: String, data: Data) throws {
        guard let url = photoURL(for: name) else {
            throw NSError(domain: "Prestamos", code: 1, userInfo: [NSLocalizedDescriptionKey: "Nombre de comprobante inválido."])
        }
        try data.write(to: url, options: [.atomic, .completeFileProtectionUnlessOpen])
    }

    func loadPhoto(name: String) -> Data? {
        guard let url = photoURL(for: name) else { return nil }
        return try? Data(contentsOf: url)
    }
}
