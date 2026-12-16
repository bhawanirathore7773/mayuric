import ExpoModulesCore
import CoreImage
import CryptoKit
import Network
import Foundation
import Security
import UIKit
import UniformTypeIdentifiers
import AVFoundation
import AVKit
import PhotosUI
import Photos
import ImageIO

private final class NativeNoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
private enum NativeRequestError: Error { case invalidRequest, invalidResponse, tooLarge }

private final class ReelRequests {
  static let shared=ReelRequests()
  private let lock=NSLock()
  private var active=[String:URLSession](),cancelled=[String]()
  func register(_ id:String,_ session:URLSession)throws{
    lock.lock();defer{lock.unlock()}
    guard id.range(of:"^[a-f0-9]{32}$",options:.regularExpression) != nil,!cancelled.contains(id),active[id]==nil,active.count<2 else{throw NativeRequestError.invalidRequest}
    active[id]=session
  }
  func cancel(_ id:String){
    guard id.range(of:"^[a-f0-9]{32}$",options:.regularExpression) != nil else{return}
    lock.lock();let session=active[id]
    if !cancelled.contains(id){cancelled.append(id);if cancelled.count>64{cancelled.removeFirst()}}
    lock.unlock();session?.invalidateAndCancel()
  }
  func finish(_ id:String){lock.lock();active.removeValue(forKey:id);lock.unlock()}
  func check(_ id:String)throws{lock.lock();defer{lock.unlock()};if cancelled.contains(id){throw NativeRequestError.invalidRequest}}
}
private final class ReelNetworkMonitor {
  static let shared=ReelNetworkMonitor()
  private let monitor=NWPathMonitor(),lock=NSLock()
  private var network="unknown"
  private init(){
    monitor.pathUpdateHandler={[weak self] path in
      guard let self=self else{return}
      let value=path.status != .satisfied ? "offline":(path.isConstrained ? "constrained":(path.isExpensive || path.usesInterfaceType(.cellular) ? "metered":"unmetered"))
      self.lock.lock();self.network=value;self.lock.unlock()
    }
    monitor.start(queue:DispatchQueue(label:"mayuric.reel.network"))
  }
  func resources()->[String:Any]{lock.lock();defer{lock.unlock()};return ["network":network,"lowMemory":ProcessInfo.processInfo.physicalMemory<3_000_000_000]}
}
private func reelRevision(_ file:URL,_ account:String,_ pk:String)throws -> String{
  guard pk.range(of:"^[A-Za-z0-9]{11}$",options:.regularExpression) != nil else{throw NativeRequestError.invalidRequest}
  let reader=try FileHandle(forReadingFrom:file);defer{try? reader.close()}
  var hash=SHA256();hash.update(data:Data(("mayuric-reel-v1"+"\u{0000}"+account+"\u{0000}"+pk+"\u{0000}"+"original"+"\u{0000}").utf8))
  var total=0
  while let data=try reader.read(upToCount:65536),!data.isEmpty{total+=data.count;guard total<=24_000_000 else{throw NativeRequestError.tooLarge};hash.update(data:data)}
  guard total>0 else{throw NativeRequestError.invalidResponse}
  return hash.finalize().map{String(format:"%02x",$0)}.joined()
}

private func assetURL(_ kind:String,_ handle:String) throws -> URL {
  guard ["image","video","source"].contains(kind),handle.range(of:"^[1-9][0-9]{0,19}_[a-f0-9]{32}$",options:.regularExpression) != nil else { throw NativeRequestError.invalidRequest }
  let dir=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("mayuric-native-"+kind,isDirectory:true)
  try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
  return dir.appendingPathComponent(kind=="source" ? handle+".mp4" : handle,isDirectory:false)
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
private func galleryPoster(_ kind:String,_ handle:String) throws -> Data {
  let file=try assetURL(kind,handle)
  let image:UIImage
  if kind=="source"{
    let asset=AVURLAsset(url:file);let duration=CMTimeGetSeconds(asset.duration)
    guard duration.isFinite,duration>0,duration<=120 else{throw NativeRequestError.invalidRequest}
    let generator=AVAssetImageGenerator(asset:asset);generator.appliesPreferredTrackTransform=true;generator.maximumSize=CGSize(width:320,height:320)
    image=UIImage(cgImage:try generator.copyCGImage(at:.zero,actualTime:nil))
  }else{
    guard let src=CGImageSourceCreateWithURL(file as CFURL,nil),let info=CGImageSourceCopyPropertiesAtIndex(src,0,nil) as? [CFString:Any],let w=info[kCGImagePropertyPixelWidth] as? Int,let h=info[kCGImagePropertyPixelHeight] as? Int,w>0,h>0,w<=16000,h<=16000,w*h<=20_000_000,let cg=CGImageSourceCreateThumbnailAtIndex(src,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:320,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary) else{throw NativeRequestError.invalidRequest}
    image=UIImage(cgImage:cg)
  }
  guard let data=image.jpegData(compressionQuality:0.8),!data.isEmpty,data.count<=512000 else{throw NativeRequestError.tooLarge}
  return data
}
private final class NativeGalleryPicker:NSObject,PHPickerViewControllerDelegate {
  let account:String;let promise:Promise;let done:()->Void
  init(_ account:String,_ promise:Promise,_ done:@escaping ()->Void){self.account=account;self.promise=promise;self.done=done}
  func picker(_ picker:PHPickerViewController,didFinishPicking results:[PHPickerResult]){
    picker.dismiss(animated:true)
    guard !results.isEmpty else{promise.resolve([] as [[String:Any]]);done();return}
    guard results.count<=5 else{promise.reject("GALLERY_FAILED","Choose at most five items");done();return}
    var rows=[[String:Any]]();var files=[URL]();var total=0
    func fail(){for file in files{try? FileManager.default.removeItem(at:file)};self.promise.reject("GALLERY_FAILED","Choose supported JPEG/PNG/WebP images or MP4 clips up to two minutes");self.done()}
    func next(_ index:Int){
      if index==results.count{self.promise.resolve(rows);self.done();return}
      let provider=results[index].itemProvider
      let movie=provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier)
      let types=movie ? [UTType.mpeg4Movie,UTType.movie] : [UTType.jpeg,UTType.png,UTType.webP,UTType.image]
      guard let type=types.first(where:{provider.hasItemConformingToTypeIdentifier($0.identifier)}) else{fail();return}
      provider.loadFileRepresentation(forTypeIdentifier:type.identifier){url,error in
        guard let url=url,error==nil else{fail();return}
        do{
          let kind=movie ? "source":"image"
          if movie&&url.pathExtension.lowercased() != "mp4" {throw NativeRequestError.invalidRequest}
          if !movie && !["jpg","jpeg","png","webp"].contains(url.pathExtension.lowercased()){throw NativeRequestError.invalidRequest}
          let limit=movie ? 24_000_000:5_000_000
          let reader=try FileHandle(forReadingFrom:url);defer{try? reader.close()}
          let data=try reader.read(upToCount:limit+1) ?? Data()
          guard !data.isEmpty,data.count<=limit,total+data.count<=50_000_000 else{throw NativeRequestError.tooLarge}
          let handle=self.account+"_"+(try randomAssetKey()),file=try assetURL(kind,handle);files.append(file)
          try data.write(to:file,options:[.atomic,.completeFileProtection]);_=try galleryPoster(kind,handle)
          total+=data.count;rows.append(["handle":handle,"kind":kind,"bytes":data.count]);next(index+1)
        }catch{fail()}
      }
    }
    pruneAssets("image",86400);pruneAssets("source",86400);next(0)
  }
}
private final class NativePhotoCamera:UIViewController,AVCapturePhotoCaptureDelegate,AVCaptureFileOutputRecordingDelegate {
  private let account:String
  private let promise:Promise
  private let session=AVCaptureSession()
  private let output=AVCapturePhotoOutput()
  private let movieOutput=AVCaptureMovieFileOutput()
  private let videoMode:Bool
  private var movieFile:URL?
  private var movieHandle:String?
  private var exporter:AVAssetExportSession?
  private var captureTimeout:DispatchWorkItem?
  private let queue=DispatchQueue(label:"mayuric.camera.capture")
  private lazy var preview=AVCaptureVideoPreviewLayer(session:session)
  private let shutter=UIButton(type:.system),cancel=UIButton(type:.system),flip=UIButton(type:.system),flashButton=UIButton(type:.system)
  private var input:AVCaptureDeviceInput?
  private var flash=false
  private var finished=false
  init(_ account:String,_ promise:Promise,video:Bool=false){self.account=account;self.promise=promise;self.videoMode=video;super.init(nibName:nil,bundle:nil);modalPresentationStyle = .fullScreen}
  required init?(coder:NSCoder){fatalError("Programmatic camera only")}
  override func viewDidLoad(){
    super.viewDidLoad();view.backgroundColor = .black;preview.videoGravity = .resizeAspectFill;view.layer.addSublayer(preview)
    shutter.setTitle(videoMode ? "Record video":"Take photo",for:.normal);cancel.setTitle("Cancel",for:.normal)
    flip.setTitle("Flip",for:.normal);flip.accessibilityLabel="Switch camera"
    flashButton.setTitle("Flash off",for:.normal)
    for button in [shutter,cancel,flip,flashButton]{button.backgroundColor = .black;button.tintColor = .white;view.addSubview(button)}
    flip.isEnabled=false;flashButton.isEnabled=false
    flip.addTarget(self,action:#selector(switchCamera),for:.touchUpInside)
    flashButton.addTarget(self,action:#selector(toggleFlash),for:.touchUpInside)
    let tap=UITapGestureRecognizer(target:self,action:#selector(focus(_:)));tap.cancelsTouchesInView=false;view.addGestureRecognizer(tap)
    view.addGestureRecognizer(UIPinchGestureRecognizer(target:self,action:#selector(zoom(_:))))
    shutter.isEnabled=false;shutter.addTarget(self,action:#selector(takePhoto),for:.touchUpInside);cancel.addTarget(self,action:#selector(close),for:.touchUpInside)
    NotificationCenter.default.addObserver(self,selector:#selector(close),name:UIApplication.didEnterBackgroundNotification,object:nil)
    NotificationCenter.default.addObserver(self,selector:#selector(cameraInterrupted),name:AVCaptureSession.wasInterruptedNotification,object:session)
    NotificationCenter.default.addObserver(self,selector:#selector(cameraInterrupted),name:AVCaptureSession.runtimeErrorNotification,object:session)
    queue.async{[weak self] in
      guard let self=self else{return}
      do{
        guard let device=AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:.back) else{throw NativeRequestError.invalidRequest}
        let input=try AVCaptureDeviceInput(device:device)
        self.session.beginConfiguration();self.session.sessionPreset = self.videoMode ? .medium : .photo
        let captureOutput:AVCaptureOutput=self.videoMode ? self.movieOutput : self.output
        guard self.session.canAddInput(input),self.session.canAddOutput(captureOutput) else{self.session.commitConfiguration();throw NativeRequestError.invalidRequest}
        self.session.addInput(input);self.input=input;self.session.addOutput(captureOutput)
        if self.videoMode{
          self.movieOutput.maxRecordedDuration=CMTime(seconds:120,preferredTimescale:600)
          self.movieOutput.maxRecordedFileSize=24_000_000
          if AVCaptureDevice.authorizationStatus(for:.audio) == .authorized,let microphone=AVCaptureDevice.default(for:.audio),let audio=try? AVCaptureDeviceInput(device:microphone),self.session.canAddInput(audio){self.session.addInput(audio)}
        }
        self.session.commitConfiguration();self.configureOrientation();self.session.startRunning()
        DispatchQueue.main.async{self.updateControls(device)}
      }catch{DispatchQueue.main.async{self.complete(nil,"Camera unavailable")}}
    }
  }
  override func viewDidLayoutSubviews(){super.viewDidLayoutSubviews();preview.frame=view.bounds;let y=view.bounds.height-view.safeAreaInsets.bottom-60;cancel.frame=CGRect(x:16,y:y,width:100,height:48);shutter.frame=CGRect(x:max(130,view.bounds.width-152),y:y,width:136,height:48);let top=view.safeAreaInsets.top+12;flip.frame=CGRect(x:16,y:top,width:100,height:44);flashButton.frame=CGRect(x:view.bounds.width-136,y:top,width:120,height:44)}
  // The development app is portrait-only; apply orientation to captured output,
  // not just the preview layer.
  private func configureOrientation(){
    let captureOutput:AVCaptureOutput=videoMode ? movieOutput : output
    if let connection=captureOutput.connection(with:.video),connection.isVideoOrientationSupported{connection.videoOrientation = .portrait}
  }
  private func armTimeout(_ seconds:TimeInterval){
    captureTimeout?.cancel()
    let work=DispatchWorkItem{[weak self] in self?.complete(nil,"Camera operation timed out")}
    captureTimeout=work;DispatchQueue.main.asyncAfter(deadline:.now()+seconds,execute:work)
  }
  @objc private func cameraInterrupted(){DispatchQueue.main.async{[weak self] in self?.complete(nil,"Camera interrupted")}}
  private func updateControls(_ device:AVCaptureDevice){
    guard !finished else{return}
    shutter.isEnabled=true;flash=false;flashButton.setTitle("Flash off",for:.normal);flashButton.isEnabled=videoMode ? device.hasTorch : device.hasFlash
    let other:AVCaptureDevice.Position=device.position == .back ? .front : .back
    flip.isEnabled=AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:other) != nil
  }
  @objc private func switchCamera(){
    guard !finished,shutter.isEnabled else{return}
    shutter.isEnabled=false;flip.isEnabled=false;flashButton.isEnabled=false
    queue.async{[weak self] in
      guard let self=self,let old=self.input else{return}
      let position:AVCaptureDevice.Position=old.device.position == .back ? .front : .back
      guard let device=AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:position),let replacement=try? AVCaptureDeviceInput(device:device) else{DispatchQueue.main.async{self.updateControls(old.device)};return}
      self.session.beginConfiguration();self.session.removeInput(old)
      if self.session.canAddInput(replacement){self.session.addInput(replacement);self.input=replacement}
      else if self.session.canAddInput(old){self.session.addInput(old)}
      self.session.commitConfiguration();self.configureOrientation()
      DispatchQueue.main.async{self.updateControls(self.input?.device ?? old.device)}
    }
  }
  @objc private func toggleFlash(){
    guard !finished,shutter.isEnabled,flashButton.isEnabled else{return};flash.toggle();flashButton.setTitle(flash ? "Flash on":"Flash off",for:.normal)
    if videoMode{let enabled=flash;queue.async{[weak self] in
      guard let device=self?.input?.device,device.hasTorch else{return}
      do{try device.lockForConfiguration();defer{device.unlockForConfiguration()};device.torchMode=enabled ? .on : .off}catch{}
    }}
  }
  @objc private func focus(_ recognizer:UITapGestureRecognizer){
    guard !finished,shutter.isEnabled,recognizer.state == .ended else{return}
    let location=recognizer.location(in:view)
    guard ![shutter,cancel,flip,flashButton].contains(where:{$0.frame.contains(location)}) else{return}
    let point=preview.captureDevicePointConverted(fromLayerPoint:location)
    queue.async{[weak self] in
      guard let device=self?.input?.device else{return}
      do{try device.lockForConfiguration();defer{device.unlockForConfiguration()}
        if device.isFocusPointOfInterestSupported && device.isFocusModeSupported(.autoFocus){device.focusPointOfInterest=point;device.focusMode = .autoFocus}
        if device.isExposurePointOfInterestSupported && device.isExposureModeSupported(.continuousAutoExposure){device.exposurePointOfInterest=point;device.exposureMode = .continuousAutoExposure}
      }catch{}
    }
  }
  @objc private func zoom(_ recognizer:UIPinchGestureRecognizer){
    guard !finished,shutter.isEnabled,recognizer.state == .changed else{return}
    let scale=recognizer.scale;recognizer.scale=1
    queue.async{[weak self] in
      guard let device=self?.input?.device else{return}
      do{try device.lockForConfiguration();defer{device.unlockForConfiguration()}
        device.videoZoomFactor=min(device.maxAvailableVideoZoomFactor,max(device.minAvailableVideoZoomFactor,device.videoZoomFactor*scale))
      }catch{}
    }
  }
  @objc private func takePhoto(){
    if videoMode{recordVideo();return}
    if finished || !shutter.isEnabled{return};shutter.isEnabled=false;flip.isEnabled=false;flashButton.isEnabled=false
    let useFlash=flash;armTimeout(30)
    queue.async{[weak self] in
      guard let self=self else{return}
      let settings=AVCapturePhotoSettings(format:[AVVideoCodecKey:AVVideoCodecType.jpeg])
      if useFlash,self.input?.device.isFlashAvailable==true{settings.flashMode = .on}
      self.output.capturePhoto(with:settings,delegate:self)
    }
  }
  private func recordVideo(){
    guard !finished,shutter.isEnabled else{return}
    if movieFile != nil{shutter.isEnabled=false;armTimeout(30);queue.async{[movieOutput] in if movieOutput.isRecording{movieOutput.stopRecording()}};return}
    do{
      let handle=account+"_"+(try randomAssetKey()),final=try assetURL("source",handle)
      let temporary=final.appendingPathExtension("mov");movieHandle=handle;movieFile=temporary
      flip.isEnabled=false;flashButton.isEnabled=false;shutter.isEnabled=false;shutter.setTitle("Starting…",for:.normal);armTimeout(30)
      queue.async{[weak self] in guard let self=self else{return};self.movieOutput.startRecording(to:temporary,recordingDelegate:self)}
    }catch{complete(nil,"Unable to record video")}
  }
  func fileOutput(_ output:AVCaptureFileOutput,didStartRecordingTo fileURL:URL,from connections:[AVCaptureConnection]){
    DispatchQueue.main.async{
      guard !self.finished else{self.queue.async{[movieOutput=self.movieOutput] in if movieOutput.isRecording{movieOutput.stopRecording()}};return}
      self.armTimeout(150);self.shutter.setTitle("Stop recording",for:.normal);self.shutter.isEnabled=true
    }
  }
  func fileOutput(_ output:AVCaptureFileOutput,didFinishRecordingTo outputFileURL:URL,from connections:[AVCaptureConnection],error:Error?){
    DispatchQueue.main.async{
      guard !self.finished,let handle=self.movieHandle else{try? FileManager.default.removeItem(at:outputFileURL);return}
      self.shutter.isEnabled=false;self.armTimeout(120)
      let successful=error==nil || ((error as NSError?)?.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool)==true
      guard successful,let destination=try? assetURL("source",handle),let export=AVAssetExportSession(asset:AVURLAsset(url:outputFileURL),presetName:AVAssetExportPresetMediumQuality),export.supportedFileTypes.contains(.mp4) else{try? FileManager.default.removeItem(at:outputFileURL);self.complete(nil,"Recording failed");return}
      self.exporter=export;export.outputURL=destination;export.outputFileType = .mp4;export.shouldOptimizeForNetworkUse=true;export.fileLengthLimit=24_000_000
      export.exportAsynchronously{
        try? FileManager.default.removeItem(at:outputFileURL)
        DispatchQueue.main.async{
          self.exporter=nil
          guard !self.finished,export.status == .completed else{try? FileManager.default.removeItem(at:destination);if !self.finished{self.complete(nil,"Video conversion failed")};return}
          do{
            let size=(try FileManager.default.attributesOfItem(atPath:destination.path)[.size] as? NSNumber)?.intValue ?? 0
            guard (1...24_000_000).contains(size) else{throw NativeRequestError.tooLarge}
            try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:destination.path);_=try galleryPoster("source",handle)
            self.complete(["handle":handle,"kind":"source","bytes":size],nil)
          }catch{try? FileManager.default.removeItem(at:destination);self.complete(nil,"Video too large or unavailable")}
        }
      }
    }
  }
  func photoOutput(_ output:AVCapturePhotoOutput,didFinishProcessingPhoto photo:AVCapturePhoto,error:Error?){
    if error != nil{DispatchQueue.main.async{self.complete(nil,"Camera capture failed")};return}
    guard let original=photo.fileDataRepresentation(),original.count<=40_000_000,let source=CGImageSourceCreateWithData(original as CFData,nil),let cg=CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:1600,kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary),let data=UIImage(cgImage:cg).jpegData(compressionQuality:0.85),!data.isEmpty,data.count<=5_000_000 else{DispatchQueue.main.async{self.complete(nil,"Photo too large")};return}
    DispatchQueue.main.async{
      guard !self.finished else{return}
      do{let handle=self.account+"_"+(try randomAssetKey());let file=try assetURL("image",handle);try data.write(to:file,options:[.atomic,.completeFileProtection]);self.complete(["handle":handle,"kind":"image","bytes":data.count],nil)}
      catch{self.complete(nil,"Unable to save photo")}
    }
  }
  @objc private func close(){complete(nil,nil)}
  private func complete(_ value:[String:Any]?,_ error:String?){
    guard !finished else{return};finished=true;shutter.isEnabled=false;captureTimeout?.cancel();captureTimeout=nil
    NotificationCenter.default.removeObserver(self)
    exporter?.cancelExport()
    queue.async{[session,movieOutput] in if movieOutput.isRecording{movieOutput.stopRecording()};if session.isRunning{session.stopRunning()}}
    dismiss(animated:true){if let error=error{self.promise.reject("CAMERA_FAILED",error)}else{self.promise.resolve(value)}}
  }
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

// PhotoKit browsing uses only the OS-authorized subset. Library identifiers are
// ephemeral; only explicitly imported assets are copied to account-bound cache.
private func libraryAccess() -> String {
  switch PHPhotoLibrary.authorizationStatus(for:.readWrite) {
  case .authorized:return "full"
  case .limited:return "limited"
  case .notDetermined:return "undetermined"
  default:return "denied"
  }
}
private func authorizedLibrary() throws {
  guard ["full","limited"].contains(libraryAccess()) else{throw NativeRequestError.invalidRequest}
}
private func libraryFetch(_ album:String) throws -> PHFetchResult<PHAsset> {
  try authorizedLibrary()
  let options=PHFetchOptions()
  options.sortDescriptors=[NSSortDescriptor(key:"creationDate",ascending:false)]
  options.predicate=NSPredicate(format:"mediaType == %d OR mediaType == %d",PHAssetMediaType.image.rawValue,PHAssetMediaType.video.rawValue)
  if album=="all"{return PHAsset.fetchAssets(with:options)}
  guard album.count<=512,let collection=PHAssetCollection.fetchAssetCollections(withLocalIdentifiers:[album],options:nil).firstObject else{throw NativeRequestError.invalidRequest}
  return PHAsset.fetchAssets(in:collection,options:options)
}
private func libraryAsset(_ id:String) throws -> PHAsset {
  try authorizedLibrary()
  guard !id.isEmpty,id.count<=512,let asset=PHAsset.fetchAssets(withLocalIdentifiers:[id],options:nil).firstObject,[PHAssetMediaType.image,.video].contains(asset.mediaType) else{throw NativeRequestError.invalidRequest}
  return asset
}
// All state transitions and Photos callbacks are serialized. Cancellation
// stops pending Photos requests and exports and rolls back every owned file.
private final class LibraryImportJob {
  let account:String,operation:String,ids:[String],promise:Promise
  private let queue=DispatchQueue(label:"mayuric.library.import")
  private var rows=[[String:Any]](),files=[URL](),total=0
  private var request:PHImageRequestID?
  private var exporter:AVAssetExportSession?
  private var timer:DispatchWorkItem?
  private var observer:NSObjectProtocol?
  private var finished=false
  private let done:()->Void
  init(_ account:String,_ operation:String,_ ids:[String],_ promise:Promise,_ done:@escaping ()->Void){
    self.account=account;self.operation=operation;self.ids=ids;self.promise=promise;self.done=done
  }
  func start(){
    observer=NotificationCenter.default.addObserver(forName:UIApplication.didEnterBackgroundNotification,object:nil,queue:nil){[weak self] _ in self?.cancel()}
    queue.async{
      let timeout=DispatchWorkItem{[weak self] in self?.fail()}
      self.timer=timeout;self.queue.asyncAfter(deadline:.now()+180,execute:timeout);self.next(0)
    }
  }
  func cancel(){queue.async{self.fail()}}
  private func finish(){
    timer?.cancel();timer=nil
    if let observer=observer{NotificationCenter.default.removeObserver(observer)};observer=nil
    done()
  }
  private func fail(){
    guard !finished else{return};finished=true
    if let request=request{PHImageManager.default().cancelImageRequest(request)};request=nil
    exporter?.cancelExport();exporter=nil
    for file in files{try? FileManager.default.removeItem(at:file)}
    promise.reject("GALLERY_FAILED","Import cancelled or media unavailable within limits");finish()
  }
  private func next(_ index:Int){
    guard !finished else{return}
    if index==ids.count{
      do{for id in ids{_=try libraryAsset(id)}}catch{fail();return}
      finished=true;promise.resolve(rows);finish();return
    }
    do{
      let id=ids[index],asset=try libraryAsset(id),movie=asset.mediaType == .video
      let kind=movie ? "source":"image",handle=account+"_"+(try randomAssetKey()),file=try assetURL(kind,handle)
      files.append(file)
      func complete(){
        do{
          _=try libraryAsset(id)
          let size=(try FileManager.default.attributesOfItem(atPath:file.path)[.size] as? NSNumber)?.intValue ?? 0
          guard size>0,size<=(movie ? 24_000_000:5_000_000),self.total+size<=50_000_000 else{throw NativeRequestError.tooLarge}
          try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:file.path)
          _=try galleryPoster(kind,handle)
          self.total+=size;self.rows.append(["handle":handle,"kind":kind,"bytes":size]);self.next(index+1)
        }catch{self.fail()}
      }
      if movie{
        guard asset.duration>0,asset.duration<=120 else{throw NativeRequestError.invalidRequest}
        let options=PHVideoRequestOptions();options.isNetworkAccessAllowed=true;options.deliveryMode = .highQualityFormat
        request=PHImageManager.default().requestAVAsset(forVideo:asset,options:options){source,_,_ in
          self.queue.async{
            guard !self.finished else{return};self.request=nil
            guard (try? libraryAsset(id)) != nil,let source=source,let export=AVAssetExportSession(asset:source,presetName:AVAssetExportPreset1280x720),export.supportedFileTypes.contains(.mp4) else{self.fail();return}
            self.exporter=export;export.outputURL=file;export.outputFileType = .mp4;export.shouldOptimizeForNetworkUse=true;export.fileLengthLimit=24_000_000
            export.exportAsynchronously{
              self.queue.async{
                self.exporter=nil
                guard !self.finished else{try? FileManager.default.removeItem(at:file);return}
                if export.status == .completed{complete()}else{self.fail()}
              }
            }
          }
        }
      }else{
        let options=PHImageRequestOptions();options.isNetworkAccessAllowed=true;options.deliveryMode = .highQualityFormat;options.resizeMode = .exact
        request=PHImageManager.default().requestImage(for:asset,targetSize:CGSize(width:1600,height:1600),contentMode:.aspectFit,options:options){image,info in
          if (info?[PHImageResultIsDegradedKey] as? Bool)==true{return}
          self.queue.async{
            guard !self.finished else{return};self.request=nil
            guard (try? libraryAsset(id)) != nil,let image=image,let data=image.jpegData(compressionQuality:0.85),data.count<=5_000_000 else{self.fail();return}
            do{try data.write(to:file,options:[.atomic,.completeFileProtection]);complete()}catch{self.fail()}
          }
        }
      }
    }catch{fail()}
  }
}

public class MayuricMediaModule: Module {
  private var picker:NativeImagePicker?
  private var galleryPicker:NativeGalleryPicker?
  private var libraryImportJob:LibraryImportJob?
  public func definition() -> ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("libraryPermission") { libraryAccess() }
    AsyncFunction("requestLibraryPermission") { (promise:Promise) in
      PHPhotoLibrary.requestAuthorization(for:.readWrite){_ in promise.resolve(libraryAccess())}
    }.runOnQueue(.main)
    AsyncFunction("manageLimitedLibrary") { () throws in
      guard libraryAccess()=="limited",let window=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).flatMap({$0.windows}).first(where:{$0.isKeyWindow}),var root=window.rootViewController else{throw NativeRequestError.invalidRequest}
      while let presented=root.presentedViewController{root=presented}
      PHPhotoLibrary.shared().presentLimitedLibraryPicker(from:root)
    }.runOnQueue(.main)
    AsyncFunction("libraryAlbums") { () throws -> [[String:String]] in
      try authorizedLibrary()
      var rows=[["id":"all","title":"Recents"]]
      let collections=PHAssetCollection.fetchAssetCollections(with:.album,subtype:.any,options:nil)
      collections.enumerateObjects{collection,_,stop in
        if rows.count>=200{stop.pointee=true;return}
        rows.append(["id":collection.localIdentifier,"title":collection.localizedTitle ?? "Album"])
      }
      return rows
    }
    AsyncFunction("libraryPage") { (album:String,offset:Int,limit:Int) throws -> [[String:String]] in
      guard offset>=0,offset<=1_000_000,(1...60).contains(limit) else{throw NativeRequestError.invalidRequest}
      let assets=try libraryFetch(album)
      guard offset<assets.count else{return []}
      return (offset..<min(offset+limit,assets.count)).map{index in let asset=assets.object(at:index);return ["id":asset.localIdentifier,"kind":asset.mediaType == .video ? "source":"image"]}
    }
    AsyncFunction("libraryPreview") { (id:String,promise:Promise) in
      do{
        let asset=try libraryAsset(id),options=PHImageRequestOptions()
        options.isNetworkAccessAllowed=false;options.deliveryMode = .highQualityFormat;options.resizeMode = .fast
        PHImageManager.default().requestImage(for:asset,targetSize:CGSize(width:240,height:240),contentMode:.aspectFill,options:options){image,info in
          if (info?[PHImageResultIsDegradedKey] as? Bool)==true{return}
          guard ["full","limited"].contains(libraryAccess()),(try? libraryAsset(id)) != nil,let data=image?.jpegData(compressionQuality:0.75),data.count<=512000 else{promise.reject("THUMBNAIL_FAILED","Preview unavailable");return}
          promise.resolve("data:image/jpeg;base64,"+data.base64EncodedString())
        }
      }catch{promise.reject("THUMBNAIL_FAILED","Preview unavailable")}
    }
    AsyncFunction("importLibrary") { (account:String,operation:String,ids:[String],promise:Promise) in
      guard UIApplication.shared.applicationState == .active,self.libraryImportJob==nil,account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil,operation.range(of:"^[a-f0-9]{32}$",options:.regularExpression) != nil,(1...5).contains(ids.count),Set(ids).count==ids.count else{promise.reject("GALLERY_FAILED","Invalid or busy import");return}
      let job=LibraryImportJob(account,operation,ids,promise){[weak self] in DispatchQueue.main.async{if self?.libraryImportJob?.operation==operation{self?.libraryImportJob=nil}}}
      self.libraryImportJob=job;job.start()
    }.runOnQueue(.main)
    AsyncFunction("cancelLibraryImport") { (account:String,operation:String) in
      if let job=self.libraryImportJob,job.account==account,job.operation==operation{job.cancel()}
    }.runOnQueue(.main)
    AsyncFunction("randomAttemptKey") { () throws -> String in try randomAssetKey() }
    AsyncFunction("releaseAsset") { (kind:String,handle:String) in if let file=try? assetURL(kind,handle){try? FileManager.default.removeItem(at:file)} }
    AsyncFunction("purgeAssets") { (kind:String) in if ["image","video","source"].contains(kind){pruneAssets(kind,0)} }
    AsyncFunction("pickImage") { (account:String,promise:Promise) in
      guard account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil else {promise.reject("PICKER_FAILED","Invalid account");return}
      guard let window=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).flatMap({$0.windows}).first(where:{$0.isKeyWindow}),var root=window.rootViewController else{promise.reject("PICKER_FAILED","Picker unavailable");return}
      while let next=root.presentedViewController{root=next}
      let delegate=NativeImagePicker(account,promise);self.picker=delegate
      let controller=UIDocumentPickerViewController(forOpeningContentTypes:[.jpeg,.png,.webP],asCopy:true)
      controller.delegate=delegate;controller.allowsMultipleSelection=false;root.present(controller,animated:true)
    }.runOnQueue(.main)
    AsyncFunction("pickGallery") { (account:String,promise:Promise) in
      guard account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil,self.galleryPicker==nil else {promise.reject("PICKER_FAILED","Gallery unavailable");return}
      guard let window=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).flatMap({$0.windows}).first(where:{$0.isKeyWindow}),var root=window.rootViewController else{promise.reject("PICKER_FAILED","Gallery unavailable");return}
      while let presented=root.presentedViewController{root=presented}
      var config=PHPickerConfiguration(photoLibrary:.shared());config.filter = .any(of:[.images,.videos]);config.selectionLimit=5;config.selection = .ordered;config.preferredAssetRepresentationMode = .current
      let delegate=NativeGalleryPicker(account,promise){[weak self] in DispatchQueue.main.async{self?.galleryPicker=nil}}
      self.galleryPicker=delegate
      let picker=PHPickerViewController(configuration:config);picker.delegate=delegate;root.present(picker,animated:true)
    }.runOnQueue(.main)
    AsyncFunction("capturePhoto") { (account:String,promise:Promise) in
      guard account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil,self.galleryPicker==nil else{promise.reject("CAMERA_FAILED","Camera unavailable");return}
      func show(_ allowed:Bool){
        guard allowed else{promise.reject("CAMERA_DENIED","Camera permission denied. Enable it in iOS Settings.");return}
        guard let window=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).flatMap({$0.windows}).first(where:{$0.isKeyWindow}),var root=window.rootViewController else{promise.reject("CAMERA_FAILED","Camera unavailable");return}
        while let presented=root.presentedViewController{root=presented}
        if root is NativePhotoCamera{promise.reject("CAMERA_FAILED","Camera already open");return}
        root.present(NativePhotoCamera(account,promise),animated:true)
      }
      switch AVCaptureDevice.authorizationStatus(for:.video){
      case .authorized:show(true)
      case .notDetermined:AVCaptureDevice.requestAccess(for:.video){allowed in DispatchQueue.main.async{show(allowed)}}
      default:show(false)
      }
    }.runOnQueue(.main)
    AsyncFunction("captureVideo") { (account:String,promise:Promise) in
      guard account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil,self.galleryPicker==nil else{promise.reject("CAMERA_FAILED","Camera unavailable");return}
      func show(){
        guard UIApplication.shared.applicationState == .active,let window=UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene}).flatMap({$0.windows}).first(where:{$0.isKeyWindow}),var root=window.rootViewController else{promise.reject("CAMERA_FAILED","Camera unavailable");return}
        while let presented=root.presentedViewController{root=presented}
        guard !(root is NativePhotoCamera) else{promise.reject("CAMERA_FAILED","Camera already open");return}
        root.present(NativePhotoCamera(account,promise,video:true),animated:true)
      }
      func authorizeAudio(){
        if AVCaptureDevice.authorizationStatus(for:.audio) == .notDetermined{AVCaptureDevice.requestAccess(for:.audio){_ in DispatchQueue.main.async{show()}}}else{show()}
      }
      switch AVCaptureDevice.authorizationStatus(for:.video){
      case .authorized:authorizeAudio()
      case .notDetermined:AVCaptureDevice.requestAccess(for:.video){allowed in DispatchQueue.main.async{if allowed{authorizeAudio()}else{promise.reject("CAMERA_DENIED","Camera permission denied")}}}
      default:promise.reject("CAMERA_DENIED","Camera permission denied")
      }
    }.runOnQueue(.main)
    AsyncFunction("galleryThumbnail") { (account:String,kind:String,handle:String) throws -> String in
      guard ["image","source"].contains(kind),handle.hasPrefix(account+"_") else{throw NativeRequestError.invalidRequest}
      return "data:image/jpeg;base64,"+(try galleryPoster(kind,handle)).base64EncodedString()
    }
    View(MayuricVideoView.self) {
      Prop("handle") { (view:MayuricVideoView, handle:String) in view.load(handle) }
    }
    AsyncFunction("cancelReelRequest") { (id:String) in ReelRequests.shared.cancel(id) }.runOnQueue(.main)
    AsyncFunction("reelResources") { ReelNetworkMonitor.shared.resources() }
    AsyncFunction("videoExists") { (account:String,handle:String,bytes:Int,pk:String,revision:String) -> Bool in
      try studioHandle(account,handle);let file=try assetURL("video",handle)
      guard (1...24_000_000).contains(bytes),(try? FileManager.default.attributesOfItem(atPath:file.path)[.size] as? NSNumber)?.intValue==bytes else{return false}
      return (try? reelRevision(file,account,pk))==revision
    }
    AsyncFunction("secureRequest") { (url: String, method: String, headers: [String:String], body: String?) async throws -> [String:Any] in
      guard let target = URL(string: url), target.scheme == "https", target.host != nil, target.user == nil, target.password == nil, target.port == nil, target.path == "/api.php", target.fragment == nil, ["GET","POST"].contains(method), (body?.utf8.count ?? 0) <= 8192 else { throw NativeRequestError.invalidRequest }
      let allowed = Set(["Accept","Content-Type","Cache-Control","X-Req","X-Mayuric-Native","X-Mayuric-Account","X-Posts-Account","Authorization","X-Mayuric-Local-Request"])
      guard headers.keys.allSatisfy({ allowed.contains($0) }) else { throw NativeRequestError.invalidRequest }
      let config = URLSessionConfiguration.ephemeral
      config.httpShouldSetCookies = false; config.httpCookieStorage = nil; config.urlCredentialStorage = nil; config.urlCache = nil
      config.timeoutIntervalForRequest = 15; config.timeoutIntervalForResource = 20
      let session = URLSession(configuration: config, delegate: NativeNoRedirect(), delegateQueue: nil)
      defer { session.finishTasksAndInvalidate() }
      var request = URLRequest(url: target); request.httpMethod = method
      for (key,value) in headers where key != "X-Mayuric-Local-Request" { request.setValue(value, forHTTPHeaderField: key) }
      let query=URLComponents(url:target,resolvingAgainstBaseURL:false)?.queryItems ?? []
      let action=query.first(where:{$0.name=="a"})?.value,requestId=headers["X-Mayuric-Local-Request"]
      if let id=requestId{guard method=="GET",action=="p_media",query.contains(where:{$0.name=="reel"&&$0.value=="1"}),headers["Accept"]=="video/mp4" else{throw NativeRequestError.invalidRequest};try ReelRequests.shared.register(id,session)}
      defer{if let id=requestId{ReelRequests.shared.finish(id)}}
      if method=="POST",let action=action,["p_chunk_put","p_chunk_finish"].contains(action){
        guard let body=body,let input=try JSONSerialization.jsonObject(with:Data(body.utf8)) as? [String:Any],let handle=input["handle"] as? String,let token=input["token"] as? String,let account=headers["X-Mayuric-Account"],handle.hasPrefix(account+"_"),token.range(of:"^[a-f0-9]{32}$",options:.regularExpression) != nil else{throw NativeRequestError.invalidRequest}
        let isStudio=input["studio"] as? Bool == true
        let file=isStudio ? try publishFile(account,handle,false) : try assetURL("source",handle),boundary="mayuric-"+(try randomAssetKey())
        let length=(try FileManager.default.attributesOfItem(atPath:file.path)[.size] as? NSNumber)?.intValue ?? 0
        guard (1...24_000_000).contains(length) else{throw NativeRequestError.invalidRequest}
        var multipart=Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"token\"\r\n\r\n\(token)\r\n".utf8)
        if action=="p_chunk_put"{
          guard let offset=input["offset"] as? Int,let size=input["size"] as? Int,offset>=0,offset<24_000_000,size>0,size<=524288,offset+size<=length else{throw NativeRequestError.invalidRequest}
          let reader=try FileHandle(forReadingFrom:file);defer{try? reader.close()};try reader.seek(toOffset:UInt64(offset))
          let data=try reader.read(upToCount:size) ?? Data();guard data.count==size else{throw NativeRequestError.invalidRequest}
          multipart.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"offset\"\r\n\r\n\(offset)\r\n--\(boundary)\r\nContent-Disposition: form-data; name=\"chunk\"; filename=\"chunk.bin\"\r\nContent-Type: application/octet-stream\r\n\r\n".utf8));multipart.append(data)
        }else{
          multipart.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"poster\"; filename=\"poster.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8));let poster=isStudio ? try Data(contentsOf:publishFile(account,handle,true)) : try galleryPoster("source",handle)
          guard !poster.isEmpty,poster.count<=512000 else{throw NativeRequestError.invalidRequest};multipart.append(poster)
        }
        multipart.append(Data("\r\n--\(boundary)--\r\n".utf8));request.setValue("multipart/form-data; boundary="+boundary,forHTTPHeaderField:"Content-Type");request.httpBody=multipart
      }else if method=="POST",action=="p_up"{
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
      if video,let id=requestId{
        guard let account=headers["X-Mayuric-Account"],let pk=query.first(where:{$0.name=="pk"})?.value,let revision=http.value(forHTTPHeaderField:"X-Mayuric-Reel-Revision"),revision.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw NativeRequestError.invalidResponse}
        let handle=account+"_"+(try randomAssetKey()),file=try assetURL("video",handle)
        var complete=false;defer{if !complete{try? FileManager.default.removeItem(at:file)}}
        pruneAssets("video",600);guard FileManager.default.createFile(atPath:file.path,contents:nil,attributes:[.protectionKey:FileProtectionType.complete]) else{throw NativeRequestError.invalidResponse}
        let writer=try FileHandle(forWritingTo:file);defer{try? writer.close()}
        var buffer=Data(),total=0
        for try await byte in bytes{total+=1;guard total<=24_000_000 else{throw NativeRequestError.tooLarge};buffer.append(byte);if buffer.count==65536{try ReelRequests.shared.check(id);try writer.write(contentsOf:buffer);buffer.removeAll(keepingCapacity:true)}}
        if !buffer.isEmpty{try writer.write(contentsOf:buffer)};try writer.synchronize();try ReelRequests.shared.check(id)
        guard total>0,try reelRevision(file,account,pk)==revision else{throw NativeRequestError.invalidResponse}
        try ReelRequests.shared.check(id);complete=true
        return ["status":http.statusCode,"contentType":mime,"body":handle,"revision":revision,"bytes":total]
      }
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
        "galleryBackend": "PhotosUI system picker (selected-only access)",
        "editorBackend": "AVFoundation (planned)",
        "nativeBridge": true
      ]
    }
  }
}


 // Studio has a separate, non-destructive local player; it never deletes source
 // clips on detach. The editor owns those files, including undo/redo references.
private let studioLock=NSLock()
private func studioDirectory() throws -> URL {
  var dir=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("mayuric-studio-v1",isDirectory:true)
  try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
  var values=URLResourceValues();values.isExcludedFromBackup=true;try dir.setResourceValues(values)
  return dir
}
private func studioHandle(_ account:String,_ handle:String)throws{
  guard account.range(of:"^[1-9][0-9]{0,19}$",options:.regularExpression) != nil,handle.hasPrefix(account+"_"),handle.range(of:"^[1-9][0-9]{0,19}_[a-f0-9]{32}$",options:.regularExpression) != nil else{throw NativeRequestError.invalidRequest}
}
private func studioFile(_ account:String,_ handle:String)throws -> URL {
  try studioHandle(account,handle)
  let durable=try studioDirectory().appendingPathComponent(handle+".mp4")
  return FileManager.default.fileExists(atPath:durable.path) ? durable : try assetURL("source",handle)
}
private func studioInspect(_ account:String,_ handle:String)throws -> [String:Any]{
  let url=try studioFile(account,handle)
  let size=(try FileManager.default.attributesOfItem(atPath:url.path)[.size] as? NSNumber)?.intValue ?? 0
  let duration=CMTimeGetSeconds(AVURLAsset(url:url).duration)
  guard duration.isFinite,duration>=0.25,duration<=120,(1...24_000_000).contains(size) else{throw NativeRequestError.invalidRequest}
  return ["handle":handle,"durationMs":Int((duration*1000).rounded(.down)),"bytes":size]
}
private func studioRetain(_ account:String,_ handle:String)throws {
  studioLock.lock();defer{studioLock.unlock()}
  let source=try studioFile(account,handle),metadata=try studioInspect(account,handle),dir=try studioDirectory(),destination=dir.appendingPathComponent(handle+".mp4")
  if source==destination{return}
  let files=try FileManager.default.contentsOfDirectory(at:dir,includingPropertiesForKeys:[.fileSizeKey])
  let used=try files.reduce(0){sum,file in sum+(try file.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0)}
  guard files.count<5,used+(metadata["bytes"] as? Int ?? 50_000_001)<=50_000_000 else{throw NativeRequestError.tooLarge}
  let temp=dir.appendingPathComponent(handle+".tmp")
  defer{try? FileManager.default.removeItem(at:temp)}
  try FileManager.default.copyItem(at:source,to:temp)
  try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:temp.path)
  try FileManager.default.moveItem(at:temp,to:destination)
  try? FileManager.default.removeItem(at:source)
}
private func studioReconcile(_ account:String,_ handles:[String])throws{
  guard handles.count<=5,Set(handles).count==handles.count else{throw NativeRequestError.invalidRequest}
  for handle in handles{try studioHandle(account,handle)}
  studioLock.lock();defer{studioLock.unlock()}
  let keep=Set(handles.map{$0+".mp4"})
  for file in try FileManager.default.contentsOfDirectory(at:studioDirectory(),includingPropertiesForKeys:nil) where !keep.contains(file.lastPathComponent){try FileManager.default.removeItem(at:file)}
}
private func studioRelease(_ account:String,_ handle:String)throws{
  try studioHandle(account,handle);studioLock.lock();defer{studioLock.unlock()}
  let durable=try studioDirectory().appendingPathComponent(handle+".mp4")
  if FileManager.default.fileExists(atPath:durable.path){try FileManager.default.removeItem(at:durable)}
  if let cached=try? assetURL("source",handle){try? FileManager.default.removeItem(at:cached)}
}
private func studioFrames(_ account:String,_ handle:String,_ times:[Int])throws -> [String]{
  let meta=try studioInspect(account,handle),limit=meta["durationMs"] as? Int ?? 0
  guard (1...4).contains(times.count),times.allSatisfy({$0>=0 && $0<limit}) else{throw NativeRequestError.invalidRequest}
  let generator=AVAssetImageGenerator(asset:AVURLAsset(url:try studioFile(account,handle)))
  generator.appliesPreferredTrackTransform=true;generator.maximumSize=CGSize(width:160,height:160)
  return times.map{ms in
    guard let image=try? generator.copyCGImage(at:CMTime(value:Int64(ms),timescale:1000),actualTime:nil),let data=UIImage(cgImage:image).jpegData(compressionQuality:0.65),data.count<=100000 else{return ""}
    return "data:image/jpeg;base64,"+data.base64EncodedString()
  }
}

private let studioAudioLock=NSLock()
private func studioAudioDirectory()throws -> URL{
  var dir=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("mayuric-studio-audio-v1",isDirectory:true)
  try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
  var values=URLResourceValues();values.isExcludedFromBackup=true;try dir.setResourceValues(values);return dir
}
private func studioAudioFile(_ account:String,_ handle:String,_ kind:String)throws -> URL{
  try studioHandle(account,handle);guard ["music","voice"].contains(kind) else{throw NativeRequestError.invalidRequest}
  return try studioAudioDirectory().appendingPathComponent(handle+(kind=="music" ? ".wav":".m4a"))
}
private func studioAudioQuota(_ additional:Int)throws{
  let files=try FileManager.default.contentsOfDirectory(at:studioAudioDirectory(),includingPropertiesForKeys:[.fileSizeKey])
  let bytes=try files.reduce(0){sum,file in sum+(try file.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0)}
  guard files.count<6,bytes+additional<=20_000_000 else{throw NativeRequestError.tooLarge}
}
private func studioAudioMetadata(_ account:String,_ handle:String,_ kind:String,_ catalogue:String)throws -> [String:Any]{
  let file=try studioAudioFile(account,handle,kind),size=(try FileManager.default.attributesOfItem(atPath:file.path)[.size] as? NSNumber)?.intValue ?? 0
  let asset=AVURLAsset(url:file),seconds=CMTimeGetSeconds(asset.duration)
  guard size>0,size<=8_000_000,seconds.isFinite,seconds>=0.25,seconds<=120,!asset.tracks(withMediaType:.audio).isEmpty else{throw NativeRequestError.invalidRequest}
  var result:[String:Any]=["handle":handle,"kind":kind,"bytes":size,"durationMs":Int((seconds*1000).rounded(.down))]
  if kind=="music"{guard ["dawn","pulse","drift"].contains(catalogue) else{throw NativeRequestError.invalidRequest};result["catalogue"]=catalogue}
  else{guard catalogue.isEmpty else{throw NativeRequestError.invalidRequest}}
  return result
}
private func studioMusic(_ account:String,_ id:String)throws -> [String:Any]{
  let notes:[Double]
  switch id{case "dawn":notes=[261.63,329.63,392,523.25,392,329.63,293.66,392];case "pulse":notes=[220,220,329.63,293.66,220,392,329.63,293.66];case "drift":notes=[196,246.94,293.66,349.23,293.66,246.94,220,196];default:throw NativeRequestError.invalidRequest}
  studioAudioLock.lock();defer{studioAudioLock.unlock()}
  let rate=16000,frames=192000;try studioAudioQuota(frames*2+44)
  let handle=account+"_"+(try randomAssetKey()),file=try studioAudioFile(account,handle,"music")
  var data=Data()
  func ascii(_ value:String){data.append(contentsOf:value.utf8)}
  func u16(_ value:UInt16){var n=value.littleEndian;withUnsafeBytes(of:&n){data.append(contentsOf:$0)}}
  func u32(_ value:UInt32){var n=value.littleEndian;withUnsafeBytes(of:&n){data.append(contentsOf:$0)}}
  ascii("RIFF");u32(UInt32(frames*2+36));ascii("WAVEfmt ");u32(16);u16(1);u16(1);u32(UInt32(rate));u32(UInt32(rate*2));u16(2);u16(16);ascii("data");u32(UInt32(frames*2))
  for i in 0..<frames{
    let time=Double(i)/Double(rate),step=Int(time/0.5),local=time-Double(step)*0.5
    let envelope=min(1,local/0.025)*max(0,1-local/0.5),freq=notes[step%notes.count]
    let sample=(sin(2*Double.pi*freq*local)+0.18*sin(4*Double.pi*freq*local))*envelope*0.24
    u16(UInt16(bitPattern:Int16(sample*32767)))
  }
  do{try data.write(to:file,options:[.atomic,.completeFileProtection]);return try studioAudioMetadata(account,handle,"music",id)}catch{try? FileManager.default.removeItem(at:file);throw error}
}
private func studioAudioReconcile(_ account:String,_ handles:[String])throws{
  guard handles.count<=6,Set(handles).count==handles.count else{throw NativeRequestError.invalidRequest}
  for h in handles{try studioHandle(account,h)}
  studioAudioLock.lock();defer{studioAudioLock.unlock()}
  let keep=Set(handles)
  for file in try FileManager.default.contentsOfDirectory(at:studioAudioDirectory(),includingPropertiesForKeys:nil) where !keep.contains(file.deletingPathExtension().lastPathComponent){try FileManager.default.removeItem(at:file)}
}
private func studioAudioRelease(_ account:String,_ handle:String)throws{
  studioAudioLock.lock();defer{studioAudioLock.unlock()}
  for kind in ["music","voice"]{let file=try studioAudioFile(account,handle,kind);if FileManager.default.fileExists(atPath:file.path){try FileManager.default.removeItem(at:file)}}
}
private final class StudioVoice:NSObject,AVAudioRecorderDelegate{
  var recorder:AVAudioRecorder?,account="",handle="",file:URL?,timeout:DispatchWorkItem?,observer:NSObjectProtocol?,interruption:NSObjectProtocol?
  private var pending:String?
  func start(_ account:String,_ handle:String,_ limit:Int,_ promise:Promise){
    guard recorder==nil,pending==nil,(250...120000).contains(limit),UIApplication.shared.applicationState == .active else{promise.reject("VOICE_FAILED","Recorder unavailable");return}
    do{try studioHandle(account,handle)}catch{promise.reject("VOICE_FAILED","Invalid recording handle");return}
    pending=handle;self.account=account;self.handle=handle
    AVAudioSession.sharedInstance().requestRecordPermission{granted in DispatchQueue.main.async{
      guard self.pending==handle else{promise.reject("VOICE_FAILED","Recording cancelled");return};self.pending=nil
      guard granted,UIApplication.shared.applicationState == .active else{promise.reject("VOICE_FAILED","Microphone permission denied or app inactive");return}
      do{
        studioAudioLock.lock();defer{studioAudioLock.unlock()};try studioAudioQuota(8_000_000)
        let file=try studioAudioFile(account,handle,"voice");guard !FileManager.default.fileExists(atPath:file.path) else{throw NativeRequestError.invalidRequest}
        self.file=file;let session=AVAudioSession.sharedInstance();try session.setCategory(.playAndRecord,mode:.default,options:[.defaultToSpeaker]);try session.setActive(true)
        let recorder=try AVAudioRecorder(url:file,settings:[AVFormatIDKey:kAudioFormatMPEG4AAC,AVSampleRateKey:22050,AVNumberOfChannelsKey:1,AVEncoderBitRateKey:64000])
        self.recorder=recorder;recorder.delegate=self
        guard recorder.record(forDuration:Double(limit)/1000) else{throw NativeRequestError.invalidRequest}
        self.observer=NotificationCenter.default.addObserver(forName:UIApplication.didEnterBackgroundNotification,object:nil,queue:.main){[weak self] _ in self?.cancel()}
        self.interruption=NotificationCenter.default.addObserver(forName:AVAudioSession.interruptionNotification,object:nil,queue:.main){[weak self] _ in self?.cancel()}
        let work=DispatchWorkItem{[weak self] in self?.recorder?.stop()};self.timeout=work;DispatchQueue.main.asyncAfter(deadline:.now()+Double(limit)/1000,execute:work)
        promise.resolve(nil)
      }catch{self.cancel();promise.reject("VOICE_FAILED","Unable to start recording")}
    }}
  }
  func matches(_ account:String,_ handle:String)->Bool{return self.account==account && self.handle==handle}
  func finish(_ account:String,_ handle:String)throws -> [String:Any]{
    guard matches(account,handle),let recorder=recorder,let file=file else{throw NativeRequestError.invalidRequest}
    recorder.stop();reset()
    do{try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:file.path);return try studioAudioMetadata(account,handle,"voice","")}catch{try? FileManager.default.removeItem(at:file);throw error}
  }
  private func reset(){
    timeout?.cancel();timeout=nil
    if let observer=observer{NotificationCenter.default.removeObserver(observer)};observer=nil
    if let interruption=interruption{NotificationCenter.default.removeObserver(interruption)};interruption=nil
    recorder?.delegate=nil;recorder=nil;file=nil;pending=nil;account="";handle=""
    try? AVAudioSession.sharedInstance().setActive(false,options:.notifyOthersOnDeactivation)
  }
  func cancel(){let old=file;recorder?.stop();reset();if let old=old{try? FileManager.default.removeItem(at:old)}}
  func audioRecorderEncodeErrorDidOccur(_ recorder:AVAudioRecorder,error:Error?){cancel()}
  deinit{cancel()}
}


private struct StudioEffects {
  let brightness:Double,contrast:Double,saturation:Double,exposure:Double,warmth:Double
  let speed:Float,fade:Bool,transitionMs:Double
  init(_ raw:[String:Any]?)throws{
    let values=raw ?? [:]
    func bounded(_ key:String,_ fallback:Int,_ range:ClosedRange<Int>)throws -> Double{
      guard let n=(values[key] ?? fallback) as? Int,range.contains(n) else{throw NativeRequestError.invalidRequest}
      return Double(n)/100
    }
    let intensity=try bounded("intensity",100,0...100),filter=values["filter"] as? String ?? "none"
    let presets:[String:[Double]]=["none":[0,0,0,0,0],"vivid":[0.02,0.20,0.35,0,0],"warm":[0.01,0.05,0.10,0,0.45],"cool":[0,0.08,0.05,0,-0.45],"mono":[0,0.12,-1,0,0],"vintage":[0.03,-0.15,-0.35,0,0.30]]
    guard let p=presets[filter] else{throw NativeRequestError.invalidRequest}
    brightness=max(-1,min(1,try bounded("brightness",0,-100...100)+p[0]*intensity))
    contrast=max(-1,min(1,try bounded("contrast",0,-100...100)+p[1]*intensity))
    saturation=max(-1,min(1,try bounded("saturation",0,-100...100)+p[2]*intensity))
    exposure=max(-1,min(1,try bounded("exposure",0,-100...100)+p[3]*intensity))
    warmth=max(-1,min(1,try bounded("warmth",0,-100...100)+p[4]*intensity))
    let rate=values["speed"] as? Double ?? 1
    guard [0.5,0.75,1,1.25,1.5,2].contains(rate) else{throw NativeRequestError.invalidRequest};speed=Float(rate)
    let transition=values["transition"] as? String ?? "cut"
    guard ["cut","fade-black"].contains(transition) else{throw NativeRequestError.invalidRequest};fade=transition=="fade-black"
    transitionMs=try bounded("transitionMs",300,100...1000)*100
  }
  var active:Bool{brightness != 0 || contrast != 0 || saturation != 0 || exposure != 0 || warmth != 0 || fade}
  func image(_ original:CIImage,localMs:Double,length:Int,index:Int,count:Int)->CIImage{
    let extent=original.extent
    var image=original.clampedToExtent()
    if brightness != 0 || contrast != 0 || saturation != 0{
      image=image.applyingFilter("CIColorControls",parameters:[kCIInputBrightnessKey:brightness*0.35,kCIInputContrastKey:1+contrast*0.75,kCIInputSaturationKey:1+saturation])
    }
    if exposure != 0{image=image.applyingFilter("CIExposureAdjust",parameters:[kCIInputEVKey:exposure*1.5])}
    if warmth != 0{image=image.applyingFilter("CIColorMatrix",parameters:["inputRVector":CIVector(x:1+warmth*0.20,y:0,z:0,w:0),"inputBVector":CIVector(x:0,y:0,z:1-warmth*0.20,w:0)])}
    if fade && count>1{
      let edge=min(transitionMs/2,Double(length)/2),a=index>0 ? 1-localMs/edge:0,b=index<count-1 ? 1-(Double(length)-localMs)/edge:0
      let gain=1-max(0,min(1,max(a,b)))
      image=image.applyingFilter("CIColorMatrix",parameters:["inputRVector":CIVector(x:gain,y:0,z:0,w:0),"inputGVector":CIVector(x:0,y:gain,z:0,w:0),"inputBVector":CIVector(x:0,y:0,z:gain,w:0)])
    }
    return image.cropped(to:extent)
  }
}


private func studioExportDirectory()throws -> URL{
  var dir=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("mayuric-studio-export-v1",isDirectory:true)
  try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
  var values=URLResourceValues();values.isExcludedFromBackup=true;try dir.setResourceValues(values);return dir
}
private func studioExportFile(_ account:String,_ handle:String)throws -> URL{try studioHandle(account,handle);return try studioExportDirectory().appendingPathComponent(handle+".mp4")}

private let publishMediaLock=NSLock()
private func publishMediaRoot()throws -> URL{
  var dir=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("mayuric-reel-publish-v1",isDirectory:true)
  try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
  var values=URLResourceValues();values.isExcludedFromBackup=true;try dir.setResourceValues(values);return dir
}
private func publishMediaDirectory(_ account:String,_ handle:String)throws -> URL{
  try studioHandle(account,handle);return try publishMediaRoot().appendingPathComponent(handle,isDirectory:true)
}
private func publishFile(_ account:String,_ handle:String,_ cover:Bool)throws -> URL{
  return try publishMediaDirectory(account,handle).appendingPathComponent(cover ? "cover.jpg":"video.mp4")
}
private func publishDigest(_ file:URL)throws -> String{
  let reader=try FileHandle(forReadingFrom:file);defer{try? reader.close()}
  var hash=SHA256()
  while let bytes=try reader.read(upToCount:65536),!bytes.isEmpty{hash.update(data:bytes)}
  return hash.finalize().map{String(format:"%02x",$0)}.joined()
}
private func publishInspect(_ account:String,_ handle:String)throws -> [String:Any]{
  let video=try publishFile(account,handle,false),cover=try publishFile(account,handle,true)
  let bytes=(try FileManager.default.attributesOfItem(atPath:video.path)[.size] as? NSNumber)?.intValue ?? 0
  let coverBytes=(try FileManager.default.attributesOfItem(atPath:cover.path)[.size] as? NSNumber)?.intValue ?? 0
  guard (1...24_000_000).contains(bytes),(1...512000).contains(coverBytes) else{throw NativeRequestError.invalidRequest}
  let asset=AVURLAsset(url:video),seconds=CMTimeGetSeconds(asset.duration)
  guard seconds.isFinite,seconds>=0.125,seconds<=120,let track=asset.tracks(withMediaType:.video).first,let description=track.formatDescriptions.first else{throw NativeRequestError.invalidRequest}
  let transformed=track.naturalSize.applying(track.preferredTransform)
  guard Int(abs(transformed.width).rounded())==720,Int(abs(transformed.height).rounded())==1280,CMFormatDescriptionGetMediaSubType(description as! CMFormatDescription)==kCMVideoCodecType_H264 else{throw NativeRequestError.invalidRequest}
  let data=try Data(contentsOf:cover);guard data.starts(with:[0xff,0xd8,0xff]),let image=UIImage(data:data),image.size.width>0,image.size.height>0,image.size.width<=1280,image.size.height<=1280 else{throw NativeRequestError.invalidRequest}
  return ["handle":handle,"bytes":bytes,"durationMs":Int((seconds*1000).rounded()),"sha256":try publishDigest(video),"coverSha256":try publishDigest(cover)]
}
private func publishPrepare(_ account:String,_ handle:String,_ cover:String)throws -> [String:Any]{
  publishMediaLock.lock();defer{publishMediaLock.unlock()}
  let source=try studioExportFile(account,handle),directory=try publishMediaDirectory(account,handle),root=try publishMediaRoot()
  if FileManager.default.fileExists(atPath:directory.path){return try publishInspect(account,handle)}
  let prefix="data:image/jpeg;base64,"
  guard cover.hasPrefix(prefix),cover.utf8.count<=682700,let data=Data(base64Encoded:String(cover.dropFirst(prefix.count))),data.count<=512000,data.starts(with:[0xff,0xd8,0xff]) else{throw NativeRequestError.invalidRequest}
  let bytes=(try FileManager.default.attributesOfItem(atPath:source.path)[.size] as? NSNumber)?.intValue ?? 0
  guard (1...24_000_000).contains(bytes) else{throw NativeRequestError.tooLarge}
  // Never replace an outstanding immutable upload bundle.
  for child in try FileManager.default.contentsOfDirectory(at:root,includingPropertiesForKeys:nil) where child.lastPathComponent.hasSuffix(".tmp"){try FileManager.default.removeItem(at:child)}
  guard try FileManager.default.contentsOfDirectory(at:root,includingPropertiesForKeys:nil).isEmpty else{throw NativeRequestError.invalidRequest}
  let temp=root.appendingPathComponent(handle+".tmp",isDirectory:true)
  defer{try? FileManager.default.removeItem(at:temp)}
  do{
    try FileManager.default.createDirectory(at:temp,withIntermediateDirectories:false,attributes:[.protectionKey:FileProtectionType.complete])
    let movie=temp.appendingPathComponent("video.mp4")
    try FileManager.default.copyItem(at:source,to:movie);try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:movie.path)
    try data.write(to:temp.appendingPathComponent("cover.jpg"),options:[.atomic,.completeFileProtection])
    try FileManager.default.moveItem(at:temp,to:directory)
    return try publishInspect(account,handle)
  }catch{try? FileManager.default.removeItem(at:directory);throw error}
}
private func publishRelease(_ account:String,_ handle:String)throws{
  publishMediaLock.lock();defer{publishMediaLock.unlock()}
  let dir=try publishMediaDirectory(account,handle);if FileManager.default.fileExists(atPath:dir.path){try FileManager.default.removeItem(at:dir)}
}
private func publishPurge()throws{
  publishMediaLock.lock();defer{publishMediaLock.unlock()}
  for file in try FileManager.default.contentsOfDirectory(at:publishMediaRoot(),includingPropertiesForKeys:nil){try FileManager.default.removeItem(at:file)}
}

private struct StudioExportLayer {
  let start:Int,end:Int,image:CIImage
  init(_ raw:[String:Any])throws{
    guard let text=raw["text"] as? String,let kind=raw["kind"] as? String,let font=raw["font"] as? String,let color=raw["color"] as? String,let background=raw["background"] as? String,let x=raw["x"] as? Double,let y=raw["y"] as? Double,let scale=raw["scale"] as? Double,let rotation=raw["rotation"] as? Double,let start=raw["startMs"] as? Int,let end=raw["endMs"] as? Int,["text","sticker"].contains(kind),!text.isEmpty,text.unicodeScalars.count<=120,["classic","bold","serif","mono","italic"].contains(font),[x,y,scale,rotation].allSatisfy({$0.isFinite}),(0.05...0.95).contains(x),(0.05...0.95).contains(y),(0.25...3).contains(scale),(-180...180).contains(rotation),start>=0,end<=120000,end-start>=100 else{throw NativeRequestError.invalidRequest}
    func tint(_ hex:String)throws -> UIColor{
      if hex=="transparent"{return .clear}
      guard hex.range(of:"^#[0-9A-Fa-f]{6}$",options:.regularExpression) != nil,let v=UInt32(hex.dropFirst(),radix:16) else{throw NativeRequestError.invalidRequest}
      return UIColor(red:CGFloat((v>>16)&255)/255,green:CGFloat((v>>8)&255)/255,blue:CGFloat(v&255)/255,alpha:1)
    }
    let fg=try tint(color),bg=try tint(background),size:CGFloat=kind=="sticker" ? 115:54
    let face:UIFont
    switch font{case "bold":face = .boldSystemFont(ofSize:size);case "italic":face = .italicSystemFont(ofSize:size);case "mono":face = .monospacedSystemFont(ofSize:size,weight:.regular);case "serif":face=UIFont(name:"Georgia",size:size) ?? .systemFont(ofSize:size);default:face = .systemFont(ofSize:size,weight:.medium)}
    let paragraph=NSMutableParagraphStyle();paragraph.alignment = .center;paragraph.lineBreakMode = .byWordWrapping
    let attrs:[NSAttributedString.Key:Any]=[.font:face,.foregroundColor:fg,.paragraphStyle:paragraph]
    let box=CGSize(width:446,height:256),format=UIGraphicsImageRendererFormat();format.scale=1;format.opaque=false
    let rendered=UIGraphicsImageRenderer(size:box,format:format).image{_ in
      let value=text as NSString
      let measured=value.boundingRect(with:box,options:[.usesLineFragmentOrigin,.usesFontLeading],attributes:attrs,context:nil)
      let h=min(box.height,ceil(measured.height)+12),w=min(box.width,ceil(measured.width)+16),rect=CGRect(x:(box.width-w)/2,y:(box.height-h)/2,width:w,height:h)
      bg.setFill();UIBezierPath(roundedRect:rect,cornerRadius:10).fill()
      value.draw(with:rect.insetBy(dx:4,dy:4),options:[.usesLineFragmentOrigin,.usesFontLeading],attributes:attrs,context:nil)
    }
    guard let cg=rendered.cgImage else{throw NativeRequestError.invalidRequest}
    let transform=CGAffineTransform(translationX:-box.width/2,y:-box.height/2).concatenating(CGAffineTransform(scaleX:scale,y:scale)).concatenating(CGAffineTransform(rotationAngle:-rotation*Double.pi/180)).concatenating(CGAffineTransform(translationX:x*720,y:(1-y)*1280))
    image=CIImage(cgImage:cg).transformed(by:transform);self.start=start;self.end=end
  }
}
private final class StudioExportJob {
  private var account="",handle="",promise:Promise?,session:AVAssetExportSession?,timer:Timer?,observer:NSObjectProtocol?
  private var files=[URL](),parts=[URL](),index=0
  private var clips=[[String:Any]](),layers=[StudioExportLayer](),effects:StudioEffects?,mix=[String:Any](),total=0,expected=0,cover=0,offset=0
  private var stageProgress=0
  private var outputLimit:Int=100_000_000
  private let canvas=CGRect(x:0,y:0,width:720,height:1280)
  func matches(_ a:String,_ h:String)->Bool{return promise != nil && a==account && h==handle}
  func progress(_ a:String,_ h:String)->Int{
    guard matches(a,h) else{return 0}
    return min(99,stageProgress+Int((session?.progress ?? 0)*Float(index<clips.count ? 75/max(1,clips.count):24)))
  }
  func start(_ raw:String,_ reply:Promise){
    guard promise==nil,UIApplication.shared.applicationState == .active else{reply.reject("EXPORT_BUSY","Export unavailable");return}
    do{
      guard raw.utf8.count<=16000,let data=raw.data(using:.utf8),let json=try JSONSerialization.jsonObject(with:data) as? [String:Any],let a=json["account"] as? String,let h=json["handle"] as? String,let c=json["clips"] as? [[String:Any]],(1...12).contains(c.count),let d=json["durationMs"] as? Int,let e=json["outputMs"] as? Int,(250...120000).contains(d),(125...240000).contains(e),let list=json["layers"] as? [[String:Any]],list.count<=8,let m=json["audio"] as? [String:Any] else{throw NativeRequestError.invalidRequest}
      let fx=try StudioEffects(json["effects"] as? [String:Any]);guard abs(Double(e)-Double(d)/Double(fx.speed))<=1 else{throw NativeRequestError.invalidRequest}
      let mode=json["mode"] as? String ?? "local";guard ["local","publish"].contains(mode),mode != "publish" || e<=120000 else{throw NativeRequestError.invalidRequest};outputLimit=mode=="publish" ? 24_000_000:100_000_000
      var sum=0
      for clip in c{
        guard let source=clip["handle"] as? String,let from=clip["startMs"] as? Int,let to=clip["endMs"] as? Int,from>=0,to<=120000,to-from>=250 else{throw NativeRequestError.invalidRequest}
        let info=try studioInspect(a,source);guard to<=(info["durationMs"] as? Int ?? 0) else{throw NativeRequestError.invalidRequest};sum+=to-from
      }
      guard sum==d else{throw NativeRequestError.invalidRequest}
      let overlay=try list.map{try StudioExportLayer($0)};guard overlay.allSatisfy({$0.end<=d}) else{throw NativeRequestError.invalidRequest}
      let out=try studioExportFile(a,h),dir=try studioExportDirectory()
      guard !FileManager.default.fileExists(atPath:out.path) else{throw NativeRequestError.invalidRequest}
      // Only one temporary export is retained. No caller-supplied paths.
      for file in try FileManager.default.contentsOfDirectory(at:dir,includingPropertiesForKeys:nil){try FileManager.default.removeItem(at:file)}
      account=a;handle=h;promise=reply;clips=c;layers=overlay;effects=fx;mix=m;total=d;expected=e;offset=0;index=0;stageProgress=0
      cover=(json["effects"] as? [String:Any])?["coverMs"] as? Int ?? 0
      guard cover>=0,cover<d else{throw NativeRequestError.invalidRequest}
      observer=NotificationCenter.default.addObserver(forName:UIApplication.didEnterBackgroundNotification,object:nil,queue:.main){[weak self] _ in self?.cancel()}
      let started=Date()
      timer=Timer.scheduledTimer(withTimeInterval:0.5,repeats:true){[weak self] _ in
        guard let self=self else{return}
        let bytes=self.files.reduce(Int64(0)){sum,url in sum+Int64((try? FileManager.default.attributesOfItem(atPath:url.path)[.size] as? NSNumber)?.intValue ?? 0)}
        if Date().timeIntervalSince(started)>600 || bytes>180_000_000{self.cancel()}
      }
      try next()
    }catch{if promise != nil{fail("Invalid export or source unavailable")}else{reply.reject("EXPORT_FAILED","Invalid export or source unavailable")}}
  }
  private func next()throws{
    guard let fx=effects,promise != nil else{throw NativeRequestError.invalidRequest}
    if index==clips.count{try join();return}
    let clip=clips[index],source=clip["handle"] as! String,from=clip["startMs"] as! Int,to=clip["endMs"] as! Int,length=to-from
    let asset=AVURLAsset(url:try studioFile(account,source)),composition=AVMutableComposition(),range=CMTimeRange(start:CMTime(value:Int64(from),timescale:1000),duration:CMTime(value:Int64(length),timescale:1000))
    guard let video=asset.tracks(withMediaType:.video).first,let track=composition.addMutableTrack(withMediaType:.video,preferredTrackID:kCMPersistentTrackID_Invalid) else{throw NativeRequestError.invalidRequest}
    try track.insertTimeRange(range,of:video,at:.zero);track.preferredTransform=video.preferredTransform
    let clipIndex=index,global=offset,all=clips.count,overlays=layers,canvas=self.canvas
    let vc=AVVideoComposition(asset:composition,applyingCIFiltersWithHandler:{request in
      let seconds=CMTimeGetSeconds(request.compositionTime),local=seconds.isFinite ? seconds*1000:0
      var image=fx.image(request.sourceImage,localMs:local,length:length,index:clipIndex,count:all)
      let rect=image.extent,scale=min(canvas.width/max(1,rect.width),canvas.height/max(1,rect.height))
      image=image.transformed(by:CGAffineTransform(translationX:-rect.minX,y:-rect.minY)).transformed(by:CGAffineTransform(scaleX:scale,y:scale))
      image=image.transformed(by:CGAffineTransform(translationX:(canvas.width-image.extent.width)/2,y:(canvas.height-image.extent.height)/2))
      image=image.composited(over:CIImage(color:.black).cropped(to:canvas))
      for layer in overlays where Double(layer.start)<=Double(global)+local && Double(global)+local<Double(layer.end){image=layer.image.composited(over:image)}
      request.finish(with:image.cropped(to:canvas),context:nil)
    })
    guard let sized=vc.mutableCopy() as? AVMutableVideoComposition else{throw NativeRequestError.invalidRequest}
    sized.renderSize=canvas.size;sized.frameDuration=CMTime(value:1,timescale:30)
    let output=try studioExportDirectory().appendingPathComponent(handle+"_"+String(index)+".mp4");files.append(output);parts.append(output)
    try encode(composition,output,video:sized,audio:nil){[weak self] in
      guard let self=self else{return};self.offset+=length;self.index+=1;self.stageProgress=self.index*75/max(1,self.clips.count)
      do{try self.next()}catch{self.fail("Video composition failed")}
    }
  }
  private func join()throws{
    guard let fx=effects else{throw NativeRequestError.invalidRequest}
    let composition=AVMutableComposition(),time:(Int)->CMTime={CMTime(value:Int64($0),timescale:1000)}
    guard let video=composition.addMutableTrack(withMediaType:.video,preferredTrackID:kCMPersistentTrackID_Invalid) else{throw NativeRequestError.invalidRequest}
    var inputs=[AVMutableAudioMixInputParameters](),cursor=0
    let originalVolume=mix["originalVolume"] as? Int ?? 100,originalMuted=mix["originalMuted"] as? Bool ?? false
    guard (0...100).contains(originalVolume) else{throw NativeRequestError.invalidRequest}
    for (i,file) in parts.enumerated(){
      let clip=clips[i],from=clip["startMs"] as! Int,to=clip["endMs"] as! Int,length=to-from,rendered=AVURLAsset(url:file)
      guard let track=rendered.tracks(withMediaType:.video).first else{throw NativeRequestError.invalidRequest}
      let available=CMTimeMinimum(time(length),rendered.duration)
      try video.insertTimeRange(CMTimeRange(start:.zero,duration:available),of:track,at:time(cursor))
      if !originalMuted && originalVolume>0{
        let original=AVURLAsset(url:try studioFile(account,clip["handle"] as! String))
        if let source=original.tracks(withMediaType:.audio).first,let target=composition.addMutableTrack(withMediaType:.audio,preferredTrackID:kCMPersistentTrackID_Invalid){
          let requested=CMTimeRange(start:time(from),duration:time(length)),overlap=CMTimeRangeGetIntersection(requested,otherRange:source.timeRange)
          if CMTimeCompare(overlap.duration,.zero)>0{try target.insertTimeRange(overlap,of:source,at:CMTimeAdd(time(cursor),CMTimeSubtract(overlap.start,requested.start)))}
          let input=AVMutableAudioMixInputParameters(track:target);input.setVolume(Float(originalVolume)/100,at:.zero);inputs.append(input)
        }
      }
      cursor+=length
    }
    let tracks=mix["tracks"] as? [[String:Any]] ?? [];guard tracks.count<=3 else{throw NativeRequestError.invalidRequest}
    var used=Set<String>()
    for t in tracks{
      guard let h=t["handle"] as? String,used.insert(h).inserted,let kind=t["kind"] as? String,let start=t["startMs"] as? Int,let begin=t["inMs"] as? Int,let end=t["outMs"] as? Int,let volume=t["volume"] as? Int,let muted=t["muted"] as? Bool,start>=0,start<=total,begin>=0,end<=120000,end-begin>=250,start+end-begin<=total,(0...100).contains(volume) else{throw NativeRequestError.invalidRequest}
      let info=try studioAudioMetadata(account,h,kind,t["catalogue"] as? String ?? "");guard end<=(info["durationMs"] as? Int ?? 0) else{throw NativeRequestError.invalidRequest}
      if muted||volume==0{continue}
      let asset=AVURLAsset(url:try studioAudioFile(account,h,kind))
      guard let source=asset.tracks(withMediaType:.audio).first,let target=composition.addMutableTrack(withMediaType:.audio,preferredTrackID:kCMPersistentTrackID_Invalid) else{throw NativeRequestError.invalidRequest}
      let requested=CMTimeRange(start:time(begin),duration:time(end-begin)),overlap=CMTimeRangeGetIntersection(requested,otherRange:source.timeRange)
      if CMTimeCompare(overlap.duration,.zero)>0{try target.insertTimeRange(overlap,of:source,at:CMTimeAdd(time(start),CMTimeSubtract(overlap.start,requested.start)))}
      let input=AVMutableAudioMixInputParameters(track:target);input.setVolume(Float(volume)/100,at:.zero);inputs.append(input)
    }
    if fx.speed != 1{composition.scaleTimeRange(CMTimeRange(start:.zero,duration:composition.duration),toDuration:time(expected))}
    let audio=AVMutableAudioMix();audio.inputParameters=inputs
    let output=try studioExportFile(account,handle);files.append(output)
    try encode(composition,output,video:nil,audio:audio){[weak self] in self?.complete(output)}
  }
  private func encode(_ composition:AVComposition,_ output:URL,video:AVVideoComposition?,audio:AVAudioMix?,done:@escaping ()->Void)throws{
    guard let task=AVAssetExportSession(asset:composition,presetName:AVAssetExportPresetHighestQuality),task.supportedFileTypes.contains(.mp4) else{throw NativeRequestError.invalidRequest}
    task.outputURL=output;task.outputFileType = .mp4;task.videoComposition=video;task.audioMix=audio;task.shouldOptimizeForNetworkUse=true
    if index==clips.count && outputLimit==24_000_000{task.fileLengthLimit=Int64(21_000_000)};session=task
    task.exportAsynchronously{[weak self] in DispatchQueue.main.async{
      guard let self=self,self.session===task,self.promise != nil else{return}
      guard task.status == .completed else{self.fail("Native MP4 encoding failed");return}
      do{try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:output.path);done()}catch{self.fail("Output protection failed")}
    }}
  }
  private func complete(_ output:URL){
    do{
      let asset=AVURLAsset(url:output),seconds=CMTimeGetSeconds(asset.duration),bytes=(try FileManager.default.attributesOfItem(atPath:output.path)[.size] as? NSNumber)?.intValue ?? 0
      guard let track=asset.tracks(withMediaType:.video).first,seconds.isFinite,bytes>0,bytes<=outputLimit,(outputLimit != 24_000_000 || seconds<=120),abs(seconds*1000-Double(expected))<=max(500,Double(expected)*0.015),Int(abs(track.naturalSize.width))==720,Int(abs(track.naturalSize.height))==1280,let description=track.formatDescriptions.first else{throw NativeRequestError.invalidRequest}
      let format=description as! CMFormatDescription;guard CMFormatDescriptionGetMediaSubType(format)==kCMVideoCodecType_H264,asset.tracks(withMediaType:.audio).allSatisfy({track in track.formatDescriptions.allSatisfy{CMFormatDescriptionGetMediaSubType($0 as! CMFormatDescription)==kAudioFormatMPEG4AAC}}) else{throw NativeRequestError.invalidRequest}
      let generator=AVAssetImageGenerator(asset:asset);generator.appliesPreferredTrackTransform=true;generator.maximumSize=CGSize(width:360,height:640)
      let position=min(max(0,seconds-0.05),Double(cover)/1000/Double(effects?.speed ?? 1))
      let frame=try generator.copyCGImage(at:CMTime(seconds:position,preferredTimescale:1000),actualTime:nil)
      guard let jpeg=UIImage(cgImage:frame).jpegData(compressionQuality:0.8),jpeg.count<=512000 else{throw NativeRequestError.invalidRequest}
      let result:[String:Any]=["handle":handle,"bytes":bytes,"durationMs":Int((seconds*1000).rounded()),"width":720,"height":1280,"cover":"data:image/jpeg;base64,"+jpeg.base64EncodedString()]
      let reply=promise;reset(keeping:output);reply?.resolve(result)
    }catch{fail("Rendered output did not pass validation")}
  }
  private func reset(keeping:URL?=nil){
    session?.cancelExport();session=nil;timer?.invalidate();timer=nil
    if let observer=observer{NotificationCenter.default.removeObserver(observer)};observer=nil
    for file in files where file != keeping{try? FileManager.default.removeItem(at:file)}
    files=[];parts=[];clips=[];layers=[];effects=nil;mix=[:];promise=nil;account="";handle=""
  }
  private func fail(_ message:String){let reply=promise;reset();reply?.reject("EXPORT_FAILED",message)}
  func cancel(){if promise != nil{fail("Export cancelled")}}
  deinit{cancel()}
}

public final class MayuricStudioPreview: ExpoView {
  private let player=AVQueuePlayer()
  private let preview=AVPlayerLayer()
  private let toggle=UIButton(type:.system)
  private let message=UILabel()
  private var clock:Any?
  private var endObserver:NSObjectProtocol?
  private var offsets=[ObjectIdentifier:Int]()
  private var total=0, ticket=0, configuration=0
  private var ready=false,ended=false,editingPaused=false
  private var playbackSpeed:Float=1
  let onProgress=EventDispatcher()
  public required init(appContext:AppContext?=nil){
    super.init(appContext:appContext)
    clipsToBounds=true;backgroundColor = .black;preview.player=player;preview.videoGravity = .resizeAspect
    layer.addSublayer(preview)
    toggle.setTitle("Play / pause",for:.normal);toggle.tintColor = .white;toggle.backgroundColor = .black
    toggle.accessibilityLabel="Play or pause timeline";toggle.isEnabled=false;toggle.addTarget(self,action:#selector(playPause),for:.touchUpInside);addSubview(toggle)
    message.textColor = .white;message.textAlignment = .center;message.numberOfLines=2;addSubview(message)
    NotificationCenter.default.addObserver(self,selector:#selector(background),name:UIApplication.didEnterBackgroundNotification,object:nil)
  }
  private func report(_ position:Int,_ finished:Bool=false){onProgress(["ticket":ticket,"positionMs":min(total,max(0,position)),"playing":player.rate != 0,"ended":finished])}
  func configure(_ raw:String){
    stop();let generation=configuration
    do{
      guard raw.utf8.count<=4096,let data=raw.data(using:.utf8),let json=try JSONSerialization.jsonObject(with:data) as? [String:Any],let account=json["account"] as? String,let clips=json["clips"] as? [[String:Any]],(1...12).contains(clips.count),let seek=json["positionMs"] as? Int,let command=json["ticket"] as? Int,command>=0 else{throw NativeRequestError.invalidRequest}
      ticket=command
      let effects=try StudioEffects(json["effects"] as? [String:Any]);playbackSpeed=effects.speed;player.defaultRate=playbackSpeed
      let mix=json["audio"] as? [String:Any],originalVolume=mix?["originalVolume"] as? Int ?? 100,originalMuted=mix?["originalMuted"] as? Bool ?? false
      let tracks=mix?["tracks"] as? [[String:Any]] ?? []
      guard (0...100).contains(originalVolume),tracks.count<=3 else{throw NativeRequestError.invalidRequest}
      var items=[AVPlayerItem](),starts=[Int](),running=0
      for (clipIndex,clip) in clips.enumerated(){
        guard let handle=clip["handle"] as? String,let from=clip["startMs"] as? Int,let to=clip["endMs"] as? Int,from>=0,to<=120000,to-from>=250 else{throw NativeRequestError.invalidRequest}
        let meta=try studioInspect(account,handle);guard to<=(meta["durationMs"] as? Int ?? 0) else{throw NativeRequestError.invalidRequest}
        let offset=running,length=to-from;starts.append(running);running+=length;guard running<=120000 else{throw NativeRequestError.tooLarge}
        let asset=AVURLAsset(url:try studioFile(account,handle)),composition=AVMutableComposition()
        let range=CMTimeRange(start:CMTime(value:Int64(from),timescale:1000),duration:CMTime(value:Int64(length),timescale:1000))
        guard let video=asset.tracks(withMediaType:.video).first,let track=composition.addMutableTrack(withMediaType:.video,preferredTrackID:kCMPersistentTrackID_Invalid) else{throw NativeRequestError.invalidRequest}
        try track.insertTimeRange(range,of:video,at:.zero);track.preferredTransform=video.preferredTransform
        var parameters=[AVMutableAudioMixInputParameters]()
        if !originalMuted,let audio=asset.tracks(withMediaType:.audio).first,let audioTrack=composition.addMutableTrack(withMediaType:.audio,preferredTrackID:kCMPersistentTrackID_Invalid){
          let overlap=CMTimeRangeGetIntersection(range,otherRange:audio.timeRange)
          if CMTimeCompare(overlap.duration,.zero)>0{try audioTrack.insertTimeRange(overlap,of:audio,at:CMTimeSubtract(overlap.start,range.start))}
          let input=AVMutableAudioMixInputParameters(track:audioTrack);input.setVolume(Float(originalVolume)/100,at:.zero);parameters.append(input)
        }
        for added in tracks{
          guard let h=added["handle"] as? String,let kind=added["kind"] as? String,let start=added["startMs"] as? Int,let begin=added["inMs"] as? Int,let finish=added["outMs"] as? Int,let volume=added["volume"] as? Int,let muted=added["muted"] as? Bool,(0...100).contains(volume),start>=0,start<=120000,begin>=0,finish<=120000,finish-begin>=250 else{throw NativeRequestError.invalidRequest}
          let info=try studioAudioMetadata(account,h,kind,added["catalogue"] as? String ?? "");guard finish<=(info["durationMs"] as? Int ?? 0),start+finish-begin<=120000 else{throw NativeRequestError.invalidRequest}
          if muted || volume==0{continue}
          let left=max(offset,start),right=min(running,start+finish-begin);if right<=left{continue}
          let source=AVURLAsset(url:try studioAudioFile(account,h,kind))
          guard let original=source.tracks(withMediaType:.audio).first,let track=composition.addMutableTrack(withMediaType:.audio,preferredTrackID:kCMPersistentTrackID_Invalid) else{throw NativeRequestError.invalidRequest}
          let requested=CMTimeRange(start:CMTime(value:Int64(begin+left-start),timescale:1000),duration:CMTime(value:Int64(right-left),timescale:1000))
          let overlap=CMTimeRangeGetIntersection(requested,otherRange:original.timeRange)
          if CMTimeCompare(overlap.duration,.zero)>0{try track.insertTimeRange(overlap,of:original,at:CMTimeAdd(CMTime(value:Int64(left-offset),timescale:1000),CMTimeSubtract(overlap.start,requested.start)))}
          let input=AVMutableAudioMixInputParameters(track:track);input.setVolume(Float(volume)/100,at:.zero);parameters.append(input)
        }
        let item=AVPlayerItem(asset:composition);let audioMix=AVMutableAudioMix();audioMix.inputParameters=parameters;item.audioMix=audioMix;item.forwardPlaybackEndTime=range.duration
        if effects.active{item.videoComposition=AVVideoComposition(asset:composition,applyingCIFiltersWithHandler:{ request in
          let local=CMTimeGetSeconds(request.compositionTime)*1000
          request.finish(with:effects.image(request.sourceImage,localMs:local.isFinite ? local:0,length:length,index:clipIndex,count:clips.count),context:nil)
        })}
        item.audioTimePitchAlgorithm = .timeDomain;items.append(item)
      }
      total=running;guard seek>=0,seek<=total else{throw NativeRequestError.invalidRequest}
      let target=min(seek,max(0,total-1)),index=starts.lastIndex(where:{$0<=target}) ?? 0
      for i in index..<items.count{
        let item=items[i];offsets[ObjectIdentifier(item)]=starts[i]
        guard player.canInsert(item,after:nil) else{throw NativeRequestError.invalidRequest};player.insert(item,after:nil)
      }
      let commandTicket=ticket
      endObserver=NotificationCenter.default.addObserver(forName:.AVPlayerItemDidPlayToEndTime,object:items.last,queue:.main){[weak self] _ in guard let self=self,self.ticket==commandTicket,self.configuration==generation else{return};self.ended=true;self.player.pause();self.report(self.total,true)}
      clock=player.addPeriodicTimeObserver(forInterval:CMTime(value:100,timescale:1000),queue:.main){[weak self] time in
        guard let self=self,let item=self.player.currentItem,let offset=self.offsets[ObjectIdentifier(item)],!self.ended else{return}
        let seconds=CMTimeGetSeconds(time);if seconds.isFinite{self.report(offset+Int(seconds*1000))}
      }
      message.text="Loading timeline…"
      player.seek(to:CMTime(value:Int64(target-starts[index]),timescale:1000),toleranceBefore:.zero,toleranceAfter:.zero){[weak self] ok in
        DispatchQueue.main.async{guard let self=self,self.ticket==commandTicket,self.configuration==generation,!self.offsets.isEmpty else{return};self.ready=ok;self.toggle.isEnabled=ok && !self.editingPaused;self.message.text=ok ? nil:"Preview unavailable";self.report(target)}
      }
    }catch{stop();message.text="Timeline unavailable"}
  }
  func setEditingPaused(_ value:Bool){editingPaused=value;if value{player.pause()};toggle.isEnabled=ready && !value && !ended}
  @objc private func playPause(){guard ready,!ended,!editingPaused else{return};if player.rate==0{player.playImmediately(atRate:playbackSpeed)}else{player.pause()}}
  @objc private func background(){stop()}
  private func stop(){
    configuration+=1;ready=false;ended=false;toggle.isEnabled=false;player.pause()
    if let clock=clock{player.removeTimeObserver(clock)};clock=nil
    if let endObserver=endObserver{NotificationCenter.default.removeObserver(endObserver)};endObserver=nil
    player.removeAllItems();offsets.removeAll();message.text=nil
  }
  public override func layoutSubviews(){super.layoutSubviews();preview.frame=bounds;toggle.frame=CGRect(x:8,y:max(0,bounds.height-48),width:140,height:44);message.frame=CGRect(x:12,y:bounds.height/2-30,width:max(0,bounds.width-24),height:60)}
  public override func didMoveToWindow(){super.didMoveToWindow();if window==nil{stop()}}
  deinit{NotificationCenter.default.removeObserver(self);stop()}
}
public class MayuricStudioModule:Module {
  private let voice=StudioVoice()
  private let exporter=StudioExportJob()
  public func definition()->ModuleDefinition{
    Name("MayuricStudio")
    AsyncFunction("preparePublishMedia") { (account:String,handle:String,cover:String) in try publishPrepare(account,handle,cover) }
    AsyncFunction("inspectPublishMedia") { (account:String,handle:String) in try publishInspect(account,handle) }
    AsyncFunction("releasePublishMedia") { (account:String,handle:String) in try publishRelease(account,handle) }
    AsyncFunction("purgePublishMedia") { try publishPurge() }
    AsyncFunction("exportStudio") { (raw:String,promise:Promise) in self.exporter.start(raw,promise) }.runOnQueue(.main)
    AsyncFunction("exportProgress") { (account:String,handle:String) in self.exporter.progress(account,handle) }.runOnQueue(.main)
    AsyncFunction("cancelExport") { (account:String,handle:String) in if self.exporter.matches(account,handle){self.exporter.cancel()} }.runOnQueue(.main)
    AsyncFunction("releaseExport") { (account:String,handle:String) in if self.exporter.matches(account,handle){self.exporter.cancel()};let file=try studioExportFile(account,handle);if FileManager.default.fileExists(atPath:file.path){try FileManager.default.removeItem(at:file)} }.runOnQueue(.main)
    AsyncFunction("purgeExports") { self.exporter.cancel();for file in try FileManager.default.contentsOfDirectory(at:studioExportDirectory(),includingPropertiesForKeys:nil){try FileManager.default.removeItem(at:file)} }.runOnQueue(.main)
    AsyncFunction("createMusic") { (account:String,id:String) in try studioMusic(account,id) }
    AsyncFunction("inspectAudio") { (account:String,handle:String,kind:String,catalogue:String) in try studioAudioMetadata(account,handle,kind,catalogue) }
    AsyncFunction("releaseAudio") { (account:String,handle:String) in try studioAudioRelease(account,handle) }
    AsyncFunction("reconcileAudio") { (account:String,handles:[String]) in self.voice.cancel();try studioAudioReconcile(account,handles) }.runOnQueue(.main)
    AsyncFunction("startVoice") { (account:String,handle:String,maxMs:Int,promise:Promise) in self.voice.start(account,handle,maxMs,promise) }.runOnQueue(.main)
    AsyncFunction("stopVoice") { (account:String,handle:String) in try self.voice.finish(account,handle) }.runOnQueue(.main)
    AsyncFunction("cancelVoice") { (account:String,handle:String) in if self.voice.matches(account,handle){self.voice.cancel()} }.runOnQueue(.main)
    AsyncFunction("inspectSource") { (account:String,handle:String) throws -> [String:Any] in try studioInspect(account,handle) }
    AsyncFunction("retainSource") { (account:String,handle:String) in try studioRetain(account,handle) }
    AsyncFunction("releaseSource") { (account:String,handle:String) in try studioRelease(account,handle) }
    AsyncFunction("reconcileSources") { (account:String,handles:[String]) in try studioReconcile(account,handles) }
    AsyncFunction("frameThumbnails") { (account:String,handle:String,times:[Int]) in try studioFrames(account,handle,times) }
    View(MayuricStudioPreview.self){
      Events("onProgress")
      Prop("source") { (view:MayuricStudioPreview,source:String) in view.configure(source) }
      Prop("editingPaused") { (view:MayuricStudioPreview,value:Bool) in view.setEditingPaused(value) }
    }
  }
}

 // Dedicated Reel viewer: one AVPlayer, only locally authorized account-bound media.
public final class MayuricReelPlayerView: ExpoView {
  private let player=AVPlayer()
  private let display=AVPlayerLayer()
  private var timer:Timer?,ticket=0,handle="",wanted=false,muted=true,failed=false
  let onState=EventDispatcher()
  public required init(appContext:AppContext?=nil){
    super.init(appContext:appContext)
    clipsToBounds=true;backgroundColor = .black;display.player=player;display.videoGravity = .resizeAspect
    layer.addSublayer(display);player.isMuted=true;player.actionAtItemEnd = .none
    NotificationCenter.default.addObserver(self,selector:#selector(background),name:UIApplication.willResignActiveNotification,object:nil)
    NotificationCenter.default.addObserver(self,selector:#selector(finished(_:)),name:.AVPlayerItemDidPlayToEndTime,object:nil)
    NotificationCenter.default.addObserver(self,selector:#selector(interrupted(_:)),name:AVAudioSession.interruptionNotification,object:nil)
  }
  func configure(_ raw:String){
    clear()
    if raw.isEmpty{return}
    do{
      guard raw.utf8.count<=256,let data=raw.data(using:.utf8),let value=try JSONSerialization.jsonObject(with:data) as? [String:Any],let account=value["account"] as? String,let h=value["handle"] as? String,let t=value["ticket"] as? Int,t>=0 else{throw NativeRequestError.invalidRequest}
      ticket=t;try studioHandle(account,h)
      let url=try assetURL("video",h),size=(try FileManager.default.attributesOfItem(atPath:url.path)[.size] as? NSNumber)?.intValue ?? 0
      guard (1...24_000_000).contains(size),UIApplication.shared.applicationState == .active else{throw NativeRequestError.invalidRequest}
      handle=h;let item=AVPlayerItem(url:url);item.preferredForwardBufferDuration=2;player.replaceCurrentItem(with:item)
      player.isMuted=muted;apply()
      report("buffering",0,0)
      let clock=Timer(timeInterval:0.25,repeats:true){[weak self] _ in self?.tick()};timer=clock;RunLoop.main.add(clock,forMode:.common)
    }catch{report("error",0,0)}
  }
  func setPlaying(_ value:Bool){wanted=value;apply()}
  func setMuted(_ value:Bool){muted=value;player.isMuted=value}
  private func apply(){if wanted && !handle.isEmpty && !failed && UIApplication.shared.applicationState == .active{player.play()}else{player.pause()}}
  private func report(_ state:String,_ position:Int,_ duration:Int){onState(["ticket":ticket,"state":state,"positionMs":position,"durationMs":duration])}
  private func tick(){
    guard let item=player.currentItem,!handle.isEmpty,!failed else{return}
    if item.status == .failed{failed=true;player.pause();report("error",0,0);return}
    let seconds=CMTimeGetSeconds(item.duration),position=CMTimeGetSeconds(player.currentTime())
    if seconds.isFinite && (seconds<=0 || seconds>125){failed=true;player.pause();report("error",0,0);return}
    let duration=seconds.isFinite ? max(0,Int(seconds*1000)):0
    let time=position.isFinite ? min(duration,max(0,Int(position*1000))):0
    let state=item.status != .readyToPlay || player.timeControlStatus == .waitingToPlayAtSpecifiedRate ? "buffering":(player.rate != 0 ? "playing":(wanted ? "ready":"paused"))
    report(state,time,duration)
  }
  @objc private func finished(_ note:Notification){
    guard let item=note.object as? AVPlayerItem,item===player.currentItem,wanted,!failed,UIApplication.shared.applicationState == .active else{return}
    let current=ticket;player.seek(to:.zero){[weak self] ok in DispatchQueue.main.async{guard let self=self,ok,self.ticket==current,self.player.currentItem===item else{return};self.apply()}}
  }
  @objc private func interrupted(_ note:Notification){
    if (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt)==AVAudioSession.InterruptionType.began.rawValue{wanted=false;player.pause();tick()}
  }
  @objc private func background(){wanted=false;clear()}
  private func clear(){timer?.invalidate();timer=nil;player.pause();player.replaceCurrentItem(with:nil);handle="";failed=false}
  public override func layoutSubviews(){super.layoutSubviews();display.frame=bounds}
  public override func didMoveToWindow(){super.didMoveToWindow();if window==nil{clear()}}
  deinit{NotificationCenter.default.removeObserver(self);clear()}
}
public class MayuricReelPlayerModule:Module{
  public func definition() -> ModuleDefinition{
    Name("MayuricReelPlayer")
    View(MayuricReelPlayerView.self){
      Events("onState")
      Prop("source"){(view:MayuricReelPlayerView,value:String) in view.configure(value)}
      Prop("playing"){(view:MayuricReelPlayerView,value:Bool) in view.setPlaying(value)}
      Prop("muted"){(view:MayuricReelPlayerView,value:Bool) in view.setMuted(value)}
    }
  }
}
