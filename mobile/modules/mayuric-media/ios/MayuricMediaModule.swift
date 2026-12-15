import ExpoModulesCore
import Foundation
import Security

private final class NativeNoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
private enum NativeRequestError: Error { case invalidRequest, invalidResponse, tooLarge }
public class MayuricMediaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("randomAttemptKey") { () throws -> String in
      var bytes = [UInt8](repeating: 0, count: 16)
      guard bytes.withUnsafeMutableBytes({ buffer in SecRandomCopyBytes(kSecRandomDefault, buffer.count, buffer.baseAddress!) }) == errSecSuccess else { throw NativeRequestError.invalidRequest }
      return bytes.map { String(format:"%02x",$0) }.joined()
    }
    AsyncFunction("secureRequest") { (url: String, method: String, headers: [String:String], body: String?) async throws -> [String:Any] in
      guard let target = URL(string: url), target.scheme == "https", target.host != nil, target.user == nil, target.password == nil, target.port == nil, target.path == "/api.php", target.fragment == nil, ["GET","POST"].contains(method), (body?.utf8.count ?? 0) <= 8192 else { throw NativeRequestError.invalidRequest }
      let allowed = Set(["Accept","Content-Type","Cache-Control","X-Req","X-Mayuric-Native","X-Mayuric-Account","X-Posts-Account","Authorization"])
      guard headers.keys.allSatisfy({ allowed.contains($0) }) else { throw NativeRequestError.invalidRequest }
      let config = URLSessionConfiguration.ephemeral
      config.httpShouldSetCookies = false; config.httpCookieStorage = nil; config.urlCredentialStorage = nil; config.urlCache = nil
      config.timeoutIntervalForRequest = 15; config.timeoutIntervalForResource = 20
      let session = URLSession(configuration: config, delegate: NativeNoRedirect(), delegateQueue: nil)
      defer { session.finishTasksAndInvalidate() }
      var request = URLRequest(url: target); request.httpMethod = method
      for (key,value) in headers { request.setValue(value, forHTTPHeaderField: key) }
      if method == "POST" { request.httpBody = Data((body ?? "{}").utf8) }
      let (bytes,response) = try await session.bytes(for: request)
      guard let http = response as? HTTPURLResponse else { throw NativeRequestError.invalidResponse }
      let mime = http.value(forHTTPHeaderField:"Content-Type") ?? ""
      let image = http.statusCode == 200 && headers["Accept"] == "image/jpeg, image/webp" && ["image/jpeg","image/webp"].contains(String(mime.split(separator:";").first ?? "").trimmingCharacters(in:.whitespaces).lowercased())
      let limit = image ? 512_000 : 2_000_000
      var data = Data()
      for try await byte in bytes { guard data.count < limit else { throw NativeRequestError.tooLarge }; data.append(byte) }
      guard let text = image ? data.base64EncodedString() : String(data: data, encoding: .utf8) else { throw NativeRequestError.invalidResponse }
      return ["status":http.statusCode,"contentType":mime,"body":text]
    }
    AsyncFunction("capabilities") { () -> [String: Any] in
      [
        "platform": "ios",
        "sdk": ProcessInfo.processInfo.operatingSystemVersion.majorVersion,
        "galleryBackend": "PhotoKit / system Photos picker (planned)",
        "editorBackend": "AVFoundation (planned)",
        "nativeBridge": true
      ]
    }
  }
}
