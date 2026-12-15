package expo.modules.mayuricmedia

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MayuricMediaModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("capabilities") {
      mapOf(
        "platform" to "android",
        "sdk" to Build.VERSION.SDK_INT,
        "galleryBackend" to "MediaStore / system Photo Picker (planned)",
        "editorBackend" to "Media3 Transformer (planned)",
        "nativeBridge" to true
      )
    }
  }
}
