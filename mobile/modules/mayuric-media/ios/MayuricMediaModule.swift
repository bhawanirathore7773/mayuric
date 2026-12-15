import ExpoModulesCore
import Foundation

public class MayuricMediaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MayuricMedia")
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
