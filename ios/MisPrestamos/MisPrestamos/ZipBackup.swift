import Foundation
import Compression

enum ZipBackupError: LocalizedError {
    case invalidArchive
    case unsafeEntry
    case unsupportedCompression(UInt16)
    case missingManifest
    case tooLarge
    case invalidSchema(String)

    var errorDescription: String? {
        switch self {
        case .invalidArchive: return "Formato de copia ZIP desconocido."
        case .unsafeEntry: return "Nombre de archivo inválido dentro de la copia."
        case .unsupportedCompression(let m): return "Compresión ZIP no soportada (\(m))."
        case .missingManifest: return "Falta prestamos-v1.json en la copia."
        case .tooLarge: return "Archivo demasiado grande."
        case .invalidSchema(let msg): return msg
        }
    }
}

enum ZipBackup {
    private static let crcTable: [UInt32] = (0..<256).map { i in
        var c = UInt32(i)
        for _ in 0..<8 {
            c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1)
        }
        return c
    }

    static func crc32(_ data: Data) -> UInt32 {
        var c: UInt32 = 0xFFFFFFFF
        for b in data {
            c = crcTable[Int((c ^ UInt32(b)) & 0xFF)] ^ (c >> 8)
        }
        return c ^ 0xFFFFFFFF
    }

    private static func putU16(_ v: UInt16, into d: inout Data) {
        var le = v.littleEndian
        d.append(Data(bytes: &le, count: 2))
    }

    private static func putU32(_ v: UInt32, into d: inout Data) {
        var le = v.littleEndian
        d.append(Data(bytes: &le, count: 4))
    }

    private static func readU16(_ d: Data, at i: Int) -> UInt16 {
        UInt16(d[i]) | (UInt16(d[i + 1]) << 8)
    }

    private static func readU32(_ d: Data, at i: Int) -> UInt32 {
        UInt32(d[i]) | (UInt32(d[i + 1]) << 8) | (UInt32(d[i + 2]) << 16) | (UInt32(d[i + 3]) << 24)
    }

    static func createZip(entries: [(name: String, data: Data)]) -> Data {
        var out = Data()
        var central = Data()

        for entry in entries {
            let nameData = Data(entry.name.utf8)
            let crc = crc32(entry.data)
            let offset = UInt32(out.count)

            putU32(0x04034B50, into: &out)
            putU16(20, into: &out)
            putU16(0x0800, into: &out) // UTF-8 filename
            putU16(0, into: &out) // STORE
            putU16(0, into: &out)
            putU16(0, into: &out)
            putU32(crc, into: &out)
            putU32(UInt32(entry.data.count), into: &out)
            putU32(UInt32(entry.data.count), into: &out)
            putU16(UInt16(nameData.count), into: &out)
            putU16(0, into: &out)
            out.append(nameData)
            out.append(entry.data)

            putU32(0x02014B50, into: &central)
            putU16(20, into: &central)
            putU16(20, into: &central)
            putU16(0x0800, into: &central)
            putU16(0, into: &central)
            putU16(0, into: &central)
            putU16(0, into: &central)
            putU32(crc, into: &central)
            putU32(UInt32(entry.data.count), into: &central)
            putU32(UInt32(entry.data.count), into: &central)
            putU16(UInt16(nameData.count), into: &central)
            putU16(0, into: &central)
            putU16(0, into: &central)
            putU16(0, into: &central)
            putU16(0, into: &central)
            putU32(0, into: &central)
            putU32(offset, into: &central)
            central.append(nameData)
        }

        let cdOffset = UInt32(out.count)
        let cdSize = UInt32(central.count)
        out.append(central)

        putU32(0x06054B50, into: &out)
        putU16(0, into: &out)
        putU16(0, into: &out)
        putU16(UInt16(entries.count), into: &out)
        putU16(UInt16(entries.count), into: &out)
        putU32(cdSize, into: &out)
        putU32(cdOffset, into: &out)
        putU16(0, into: &out)
        return out
    }

    static func parseZip(_ data: Data) throws -> [String: Data] {
        guard data.count >= 22 else { throw ZipBackupError.invalidArchive }
        var eocdPos = -1
        let minPos = max(0, data.count - 65557)
        for i in stride(from: data.count - 22, through: minPos, by: -1) {
            if readU32(data, at: i) == 0x06054B50 {
                eocdPos = i
                break
            }
        }
        guard eocdPos >= 0 else { throw ZipBackupError.invalidArchive }

        let count = Int(readU16(data, at: eocdPos + 10))
        var pos = Int(readU32(data, at: eocdPos + 16))
        var result: [String: Data] = [:]

        for _ in 0..<count {
            guard pos + 46 <= data.count, readU32(data, at: pos) == 0x02014B50 else {
                throw ZipBackupError.invalidArchive
            }
            let method = readU16(data, at: pos + 10)
            let compSize = Int(readU32(data, at: pos + 20))
            let uncompSize = Int(readU32(data, at: pos + 24))
            let nameLen = Int(readU16(data, at: pos + 28))
            let extraLen = Int(readU16(data, at: pos + 30))
            let commentLen = Int(readU16(data, at: pos + 32))
            let localOff = Int(readU32(data, at: pos + 42))

            guard pos + 46 + nameLen <= data.count,
                  let name = String(data: data.subdata(in: (pos + 46)..<(pos + 46 + nameLen)), encoding: .utf8) else {
                throw ZipBackupError.invalidArchive
            }
            pos += 46 + nameLen + extraLen + commentLen

            if name.contains("..") || name.hasPrefix("/") || name.contains("\\") {
                throw ZipBackupError.unsafeEntry
            }
            guard uncompSize <= 32 * 1024 * 1024 else { throw ZipBackupError.tooLarge }
            guard localOff + 30 <= data.count, readU32(data, at: localOff) == 0x04034B50 else {
                throw ZipBackupError.invalidArchive
            }
            let lNameLen = Int(readU16(data, at: localOff + 26))
            let lExtraLen = Int(readU16(data, at: localOff + 28))
            let start = localOff + 30 + lNameLen + lExtraLen
            guard start + compSize <= data.count else { throw ZipBackupError.invalidArchive }
            let slice = data.subdata(in: start..<(start + compSize))

            if method == 0 {
                result[name] = slice
            } else if method == 8 {
                let dstCapacity = max(uncompSize, 1)
                var dst = Data(count: dstCapacity)
                let decodedSize = dst.withUnsafeMutableBytes { dstPtr in
                    slice.withUnsafeBytes { srcPtr -> Int in
                        guard let d = dstPtr.bindMemory(to: UInt8.self).baseAddress,
                              let s = srcPtr.bindMemory(to: UInt8.self).baseAddress else { return 0 }
                        return compression_decode_buffer(d, dstCapacity, s, slice.count, nil, COMPRESSION_ZLIB)
                    }
                }
                guard decodedSize > 0 else { throw ZipBackupError.invalidArchive }
                result[name] = dst.prefix(decodedSize)
            } else {
                throw ZipBackupError.unsupportedCompression(method)
            }
        }
        return result
    }

    static func validateAndCollectPhotos(from ledgerJSON: Data) throws -> Set<String> {
        guard let root = try JSONSerialization.jsonObject(with: ledgerJSON) as? [String: Any],
              let clients = root["clients"] as? [[String: Any]],
              let loans = root["loans"] as? [[String: Any]] else {
            throw ZipBackupError.invalidSchema("Estructura JSON inválida.")
        }
        var clientIDs = Set<String>()
        for c in clients {
            guard let id = c["id"] as? String,
                  id.range(of: "^[a-zA-Z0-9-]{1,100}$", options: .regularExpression) != nil,
                  c["name"] is String else {
                throw ZipBackupError.invalidSchema("Cliente inválido en la copia.")
            }
            clientIDs.insert(id)
        }
        var photos = Set<String>()
        for l in loans {
            guard let id = l["id"] as? String,
                  let client = l["client"] as? String,
                  clientIDs.contains(client),
                  id.range(of: "^[a-zA-Z0-9-]{1,100}$", options: .regularExpression) != nil,
                  let rows = l["rows"] as? [[String: Any]],
                  let history = l["history"] as? [[String: Any]] else {
                throw ZipBackupError.invalidSchema("Préstamo inválido en la copia.")
            }
            for q in rows {
                guard let date = q["date"] as? String,
                      date.range(of: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$", options: .regularExpression) != nil,
                      q["capital"] is NSNumber, q["interest"] is NSNumber else {
                    throw ZipBackupError.invalidSchema("Cuota inválida en la copia.")
                }
            }
            for e in history {
                guard let eid = e["id"] as? String,
                      eid.range(of: "^[a-zA-Z0-9-]{1,100}$", options: .regularExpression) != nil,
                      e["kind"] is String, e["time"] is String else {
                    throw ZipBackupError.invalidSchema("Movimiento inválido en la copia.")
                }
                if let p = e["photo"] as? String {
                    guard p.range(of: "^[a-f0-9-]{1,64}\\.jpg$", options: .regularExpression) != nil else {
                        throw ZipBackupError.invalidSchema("Nombre de comprobante inválido.")
                    }
                    photos.insert(p)
                }
            }
        }
        return photos
    }
}
