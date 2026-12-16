import ExpoModulesCore
import Foundation
import Security
import UIKit
import UniformTypeIdentifiers
import AVFoundation
import AVKit

private final class NativeNoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
private enum NativeRequestError: Error { case invalidRequest, invalidResponse, tooLarge }
private func assetURL(_ kind:String,_ handle:String) throws -> URL {
  guard ["image","video"].contains(kind),handle.range(of:"^[1-9][0-9]{0,19}_[a-f0-9]{32}$",options:.regularExpression) != nil else { throw NativeRequestError.invalidRequest }
  let dir=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("mayuric-native-"+kind,isDirectory:true)
  try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
  return dir.appendingPathComponent(handle,isDirectory:false)
}
private func randomAssetKey() throws -> String {
  var bytes=[UInt8](repeating:0,count:16)
  guard bytes.withUnsafeMutableBytes({ SecRandomCopyBytes(kSecRandomDefault,$0.count,$0.baseAddress!) }) == errSecSuccess else { throw NativeRequestError.invalidRequest }
  return bytes.map { String(format:"%02x",$0) }.joined()
}
private func pruneAssets(_ kind:String,_ age:TimeInterval) {
  guard let sample=try? assetURL(kind,"1_"+String(repeating:"0",count:32)),let files=try? FileManager.default.contentsOfDirectory(at:sample.deletingLastPathComponent(),includingPropertiesForKeys:[.contentModificationDateKey,.isRegularFileKey]) else{return}
  for file in files { if let info=try? file.resourceValues(forKeys:[.contentModificationDateKey,.isRegularFileKey]),info.isRegularFile==true,age==0 || Date().timeIntervalSince(info.contentModificationDate ?? .distantPast)>age {try? FileManager.default.removeItem(at:file)} }
}
private final class NativeImagePicker: NSObject, UIDocumentPickerDelegate {
  let account:String;let promise:Promise
  init(_ account:String,_ promise:Promise){self.account=account;self.promise=promise}
  func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){promise.resolve(nil)}
  func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]){
    guard let url=urls.first else{promise.resolve(nil);return}
    DispatchQueue.global(qos:.userInitiated).async {
      let scoped=url.startAccessingSecurityScopedResource();defer{if scoped{url.stopAccessingSecurityScopedResource()}}
      do{
        pruneAssets("image",86400)
        let handle=self.account+"_"+(try randomAssetKey())
        let file=try assetURL("image",handle)
        let reader=try FileHandle(forReadingFrom:url);defer{try? reader.close()}
        let data=try reader.read(upToCount:5_000_001) ?? Data()
        guard !data.isEmpty,data.count<=5_000_000 else{throw NativeRequestError.tooLarge}
        try data.write(to:file,options:[.atomic,.completeFileProtection])
        self.promise.resolve(handle)
      }catch{self.promise.reject("PICKER_FAILED","Choose a supported image up to 5 MB")}
    }
  }
}
public final class MayuricVideoView: ExpoView {
  private let player=AVPlayer()
  private let playerLayer=AVPlayerLayer()
  private let toggle=UIButton(type:.system)
  private var file:URL?
  public required init(appContext:AppContext?=nil){
    super.init(appContext:appContext)
    clipsToBounds=true;playerLayer.player=player;playerLayer.videoGravity = .resizeAspect
    layer.addSublayer(playerLayer);toggle.setTitle("Play / pause",for:.normal);toggle.backgroundColor = .black;toggle.tintColor = .white
    toggle.addTarget(self,action:#selector(playPause),for:.touchUpInside);addSubview(toggle)
    NotificationCenter.default.addObserver(self,selector:#selector(background),name:UIApplication.didEnterBackgroundNotification,object:nil)
  }
  @objc private func playPause(){if player.rate==0{player.play()}else{player.pause()}}
  @objc private func background(){stop()}
  func load(_ handle:String){
    stop();guard let url=try? assetURL("video",handle),FileManager.default.fileExists(atPath:url.path) else{return}
    file=url;player.replaceCurrentItem(with:AVPlayerItem(url:url));player.play()
  }
  private func stop(){player.pause();player.replaceCurrentItem(with:nil);if let file=file{try? FileManager.default.removeItem(at:file)};file=nil}
  public override func layoutSubviews(){super.layoutSubviews();playerLayer.frame=bounds;toggle.frame=CGRect(x:8,y:max(0,bounds.height-44),width:110,height:40)}
  public override func didMoveToWindow(){super.didMoveToWindow();if window==nil{stop()}}
  deinit{NotificationCenter.default.removeObserver(self);stop()}
}
public class MayuricMediaModule: Module {
  private var picker:NativeImagePicker?
  public func definition() -> ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("randomAttemptKey") { () throws -> String in try randomAssetKey() }
    AsyncFunction("releaseAsset") { (kind:String,handle:String) in if let file=try? assetURL(kind,handle){try? FileManager.default.removeItem(at:file)} }
    AsyncFunction("purgeAssets") { (kind:String) in if ["image","video"].contains(kind){pruneAssets(kind,0)} }
    AsyncFunction("pickImage") { (account:String,promise:Promise) in
      guard account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil else {promise.reject("PICKER_FAILED","Invalid account");return}
      guard let window=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).flatMap({$0.windows}).first(where:{$0.isKeyWindow}),var root=window.rootViewController else{promise.reject("PICKER_FAILED","Picker unavailable");return}
      while let next=root.presentedViewController{root=next}
      let delegate=NativeImagePicker(account,promise);self.picker=delegate
      let controller=UIDocumentPickerViewController(forOpeningContentTypes:[.jpeg,.png,.webP],asCopy:true)
      controller.delegate=delegate;controller.allowsMultipleSelection=false;root.present(controller,animated:true)
    }.runOnQueue(.main)
    View(MayuricVideoView.self) {
      Prop("handle") { (view:MayuricVideoView, handle:String) in view.load(handle) }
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
      if method=="POST",URLComponents(url:target,resolvingAgainstBaseURL:false)?.queryItems?.contains(where:{$0.name=="a"&&$0.value=="p_up"})==true{
        guard let body=body,let input=try JSONSerialization.jsonObject(with:Data(body.utf8)) as? [String:String],let handle=input["handle"],let attempt=input["attempt"],let account=headers["X-Mayuric-Account"],handle.hasPrefix(account+"_"),attempt.range(of:"^[a-f0-9]{32}$",options:.regularExpression) != nil else{throw NativeRequestError.invalidRequest}
        let file=try assetURL("image",handle);let reader=try FileHandle(forReadingFrom:file);defer{try? reader.close()}
        let image=try reader.read(upToCount:5_000_001) ?? Data();guard !image.isEmpty,image.count<=5_000_000 else{throw NativeRequestError.tooLarge}
        let boundary="mayuric-"+(try randomAssetKey())
        var multipart=Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"attempt\"\r\n\r\n\(attempt)\r\n--\(boundary)\r\nContent-Disposition: form-data; name=\"media\"; filename=\"image\"\r\nContent-Type: application/octet-stream\r\n\r\n".utf8)
        multipart.append(image);multipart.append(Data("\r\n--\(boundary)--\r\n".utf8))
        request.setValue("multipart/form-data; boundary="+boundary,forHTTPHeaderField:"Content-Type");request.httpBody=multipart
      }else if method == "POST" { request.httpBody = Data((body ?? "{}").utf8) }
      let (bytes,response) = try await session.bytes(for: request)
      guard let http = response as? HTTPURLResponse else { throw NativeRequestError.invalidResponse }
      let mime = http.value(forHTTPHeaderField:"Content-Type") ?? ""
      let image = http.statusCode == 200 && headers["Accept"] == "image/jpeg, image/webp" && ["image/jpeg","image/webp"].contains(String(mime.split(separator:";").first ?? "").trimmingCharacters(in:.whitespaces).lowercased())
      let video=http.statusCode==200 && headers["Accept"]=="video/mp4" && mime.split(separator:";").first?.lowercased()=="video/mp4"
      let limit = video ? 24_000_000 : image ? 512_000 : 2_000_000
      var data = Data()
      for try await byte in bytes { guard data.count < limit else { throw NativeRequestError.tooLarge }; data.append(byte) }
      if video {
        guard let account=headers["X-Mayuric-Account"],!data.isEmpty else{throw NativeRequestError.invalidResponse}
        pruneAssets("video",600)
        let handle=account+"_"+(try randomAssetKey());let file=try assetURL("video",handle)
        try data.write(to:file,options:[.atomic,.completeFileProtection])
        return ["status":http.statusCode,"contentType":mime,"body":handle]
      }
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
