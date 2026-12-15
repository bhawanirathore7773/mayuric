package expo.modules.mayuricmedia

import android.os.Build
import okhttp3.OkHttpClient
import okhttp3.CookieJar
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import java.net.URI
import java.util.concurrent.TimeUnit
import java.io.ByteArrayOutputStream
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MayuricMediaModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("secureRequest") { url: String, method: String, headers: Map<String, String>, body: String? ->
      val target = URI(url)
      require(target.scheme == "https" && target.host != null && target.userInfo == null && target.port == -1 && target.path == "/api.php" && target.fragment == null)
      require(method == "GET" || method == "POST")
      require(body == null || body.toByteArray().size <= 8192)
      val allowed = setOf("Accept", "Content-Type", "Cache-Control", "X-Req", "X-Mayuric-Native", "X-Mayuric-Account", "X-Posts-Account", "Authorization")
      val builder = Request.Builder().url(url)
      headers.forEach { (key, value) -> require(key in allowed); builder.header(key, value) }
      if (method == "POST") builder.post((body ?: "{}").toRequestBody("application/json".toMediaType())) else builder.get()
      val client = OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).callTimeout(20, TimeUnit.SECONDS).build()
      client.newCall(builder.build()).execute().use { response ->
        val output = ByteArrayOutputStream()
        response.body?.byteStream()?.use { stream ->
          val buffer = ByteArray(8192)
          while (true) { val n = stream.read(buffer); if (n < 0) break; require(output.size() + n <= 2_000_000); output.write(buffer, 0, n) }
        }
        mapOf("status" to response.code, "contentType" to (response.header("Content-Type") ?: ""), "body" to output.toString("UTF-8"))
      }
    }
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
