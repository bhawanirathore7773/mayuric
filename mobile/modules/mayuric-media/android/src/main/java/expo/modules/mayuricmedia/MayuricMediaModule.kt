package expo.modules.mayuricmedia

import android.os.Build
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.VideoView
import android.widget.MediaController
import java.io.File
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.views.ExpoView
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONObject
import android.util.Base64
import java.security.SecureRandom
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

private val assetPattern = Regex("[1-9][0-9]{0,19}_[a-f0-9]{32}")
private fun assetFile(context: Context, kind: String, handle: String): File {
  require(kind in setOf("image","video") && assetPattern.matches(handle))
  val directory = File(context.cacheDir,"mayuric-native-"+kind)
  require(directory.isDirectory || directory.mkdirs())
  return File(directory,handle)
}
private fun randomKey() = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it.toInt() and 255) }
class MayuricVideoView(context: Context, appContext: AppContext) : ExpoView(context,appContext) {
  private val video=VideoView(context)
  private var file: File?=null
  init { addView(video,LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT)); video.setMediaController(MediaController(context).also { it.setAnchorView(video) }) }
  fun load(handle:String) {
    stop()
    val candidate=assetFile(context,"video",handle)
    if(!candidate.isFile)return
    file=candidate
    video.setOnPreparedListener { video.start() }
    video.setVideoURI(Uri.fromFile(candidate))
  }
  fun stop(){video.stopPlayback();file?.delete();file=null}
  override fun onDetachedFromWindow(){stop();super.onDetachedFromWindow()}
}
class MayuricMediaModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private var picker: Pair<String,Promise>? = null
  private fun prune(kind:String,age:Long) {
    File(ctx.cacheDir,"mayuric-native-"+kind).listFiles()?.forEach { if(it.isFile && System.currentTimeMillis()-it.lastModified()>age)it.delete() }
  }
  override fun definition() = ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("randomAttemptKey") { randomKey() }
    AsyncFunction("releaseAsset") { kind:String, handle:String -> assetFile(ctx,kind,handle).delete(); Unit }
    AsyncFunction("purgeAssets") { kind:String ->
      require(kind in setOf("image","video"))
      File(ctx.cacheDir,"mayuric-native-"+kind).listFiles()?.forEach { if(it.isFile)it.delete() };Unit
    }
    AsyncFunction("pickImage") { account:String, promise:Promise ->
      require(Regex("[1-9][0-9]{0,19}").matches(account))
      val activity=requireNotNull(appContext.currentActivity)
      if(picker!=null){promise.reject("PICKER_BUSY","Picker already open",null);return@AsyncFunction}
      picker=account to promise
      try { activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE);type="image/*";putExtra(Intent.EXTRA_MIME_TYPES,arrayOf("image/jpeg","image/png","image/webp"))
      }, 34819) } catch(e:Exception){picker=null;promise.reject("PICKER_FAILED","Image picker unavailable",e)}
    }.runOnQueue(Queues.MAIN)
    OnActivityResult { _, result ->
      if(result.requestCode==34819){
        val pending=picker;picker=null
        if(pending!=null){
          val uri=result.data?.data
          if(result.resultCode!=Activity.RESULT_OK||uri==null)pending.second.resolve(null)
          else Thread {
            val handle=pending.first+"_"+randomKey()
            var file:File?=null
            try{
              prune("image",86400000)
              val destination=assetFile(ctx,"image",handle);file=destination
              val input=requireNotNull(ctx.contentResolver.openInputStream(uri))
              input.use { src -> destination.outputStream().use { dst -> val buffer=ByteArray(8192);var total=0;while(true){val n=src.read(buffer);if(n<0)break;total+=n;require(total<=5_000_000);dst.write(buffer,0,n)};require(total>0) } }
              pending.second.resolve(handle)
            }catch(e:Exception){file?.delete();pending.second.reject("PICKER_FAILED","Choose a supported image up to 5 MB",e)}
          }.start()
        }
      }
    }
    View(MayuricVideoView::class) {
      Prop("handle") { view:MayuricVideoView, handle:String -> view.load(handle) }
      OnViewDestroys { view:MayuricVideoView -> view.stop() }
    }
    AsyncFunction("secureRequest") { url: String, method: String, headers: Map<String, String>, body: String? ->
      val target = URI(url)
      require(target.scheme == "https" && target.host != null && target.userInfo == null && target.port == -1 && target.path == "/api.php" && target.fragment == null)
      require(method == "GET" || method == "POST")
      require(body == null || body.toByteArray().size <= 8192)
      val allowed = setOf("Accept", "Content-Type", "Cache-Control", "X-Req", "X-Mayuric-Native", "X-Mayuric-Account", "X-Posts-Account", "Authorization")
      val builder = Request.Builder().url(url)
      headers.forEach { (key, value) -> require(key in allowed); builder.header(key, value) }
      if (method == "POST" && target.rawQuery?.split("&")?.contains("a=p_up")==true) {
        val input=JSONObject(requireNotNull(body))
        val handle=input.getString("handle");val attempt=input.getString("attempt")
        require(handle.startsWith(headers["X-Mayuric-Account"]+"_") && Regex("[a-f0-9]{32}").matches(attempt))
        val file=assetFile(ctx,"image",handle);require(file.isFile&&file.length() in 1L..5_000_000L)
        builder.removeHeader("Content-Type")
        builder.post(MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("attempt",attempt).addFormDataPart("media","image",file.asRequestBody("application/octet-stream".toMediaType())).build())
      } else if (method == "POST") builder.post((body ?: "{}").toRequestBody("application/json".toMediaType())) else builder.get()
      val client = OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).callTimeout(20, TimeUnit.SECONDS).build()
      client.newCall(builder.build()).execute().use { response ->
        val mime = response.header("Content-Type") ?: ""
        val image = response.code == 200 && headers["Accept"] == "image/jpeg, image/webp" && mime.substringBefore(';').trim().lowercase() in setOf("image/jpeg", "image/webp")
        val video = response.code == 200 && headers["Accept"] == "video/mp4" && mime.substringBefore(';').trim().lowercase() == "video/mp4"
        if(video){
          val account=requireNotNull(headers["X-Mayuric-Account"]);require(Regex("[1-9][0-9]{0,19}").matches(account))
          prune("video",600_000)
          val handle=account+"_"+randomKey();val file=assetFile(ctx,"video",handle)
          try {
            val source=requireNotNull(response.body).byteStream()
            source.use { src -> file.outputStream().use { dst -> val buffer=ByteArray(65536);var total=0;while(true){val n=src.read(buffer);if(n<0)break;total+=n;require(total<=24_000_000);dst.write(buffer,0,n)};require(total>0) } }
            return@AsyncFunction mapOf("status" to response.code,"contentType" to mime,"body" to handle)
          }catch(e:Exception){file.delete();throw e}
        }
        val limit = if (image) 512_000 else 2_000_000
        val output = ByteArrayOutputStream()
        response.body?.byteStream()?.use { stream ->
          val buffer = ByteArray(8192)
          while (true) { val n = stream.read(buffer); if (n < 0) break; require(output.size() + n <= limit); output.write(buffer, 0, n) }
        }
        mapOf("status" to response.code, "contentType" to mime, "body" to if (image) Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP) else output.toString("UTF-8"))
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
