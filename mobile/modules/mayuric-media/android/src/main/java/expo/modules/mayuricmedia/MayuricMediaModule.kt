package expo.modules.mayuricmedia

import android.os.Build
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import java.io.RandomAccessFile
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

private fun jpegPreview(bitmap:Bitmap):ByteArray {
  val ratio=minOf(1f,320f/maxOf(bitmap.width,bitmap.height))
  val scaled=Bitmap.createScaledBitmap(bitmap,maxOf(1,(bitmap.width*ratio).toInt()),maxOf(1,(bitmap.height*ratio).toInt()),true)
  val out=ByteArrayOutputStream()
  require(scaled.compress(Bitmap.CompressFormat.JPEG,80,out)&&out.size()<=512000)
  if(scaled!==bitmap)scaled.recycle()
  return out.toByteArray()
}
internal fun galleryPoster(context:Context,kind:String,handle:String):ByteArray{
  val file=assetFile(context,kind,handle)
  require(file.isFile)
  val bitmap=if(kind=="source"){
    val retriever=MediaMetadataRetriever()
    try{retriever.setDataSource(file.absolutePath);val duration=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0
      require(duration in 1L..120000L)
      if(Build.VERSION.SDK_INT>=27)retriever.getScaledFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,320,320) else retriever.getFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
    }finally{retriever.release()}
  }else{
    val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeFile(file.absolutePath,bounds)
    require(bounds.outWidth>0&&bounds.outHeight>0&&bounds.outWidth.toLong()*bounds.outHeight<=20_000_000)
    var sample=1;while(maxOf(bounds.outWidth,bounds.outHeight)/sample>640)sample*=2
    BitmapFactory.decodeFile(file.absolutePath,BitmapFactory.Options().apply{inSampleSize=sample})
  }
  requireNotNull(bitmap);try{return jpegPreview(bitmap)}finally{bitmap.recycle()}
}
private val assetPattern = Regex("[1-9][0-9]{0,19}_[a-f0-9]{32}")
internal fun assetFile(context: Context, kind: String, handle: String): File {
  require(kind in setOf("image","video","source") && assetPattern.matches(handle))
  val directory = File(context.cacheDir,"mayuric-native-"+kind)
  require(directory.isDirectory || directory.mkdirs())
  return File(directory,if(kind=="source")handle+".mp4" else handle)
}
internal fun randomKey() = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it.toInt() and 255) }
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
  private var galleryPicker: Pair<String,Promise>? = null
  private var cameraPicker: Pair<String,Promise>? = null
  private fun prune(kind:String,age:Long) {
    File(ctx.cacheDir,"mayuric-native-"+kind).listFiles()?.forEach { if(it.isFile && System.currentTimeMillis()-it.lastModified()>age)it.delete() }
  }
  override fun definition() = ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("randomAttemptKey") { randomKey() }
    AsyncFunction("releaseAsset") { kind:String, handle:String -> assetFile(ctx,kind,handle).delete(); Unit }
    AsyncFunction("purgeAssets") { kind:String ->
      require(kind in setOf("image","video","source"))
      File(ctx.cacheDir,"mayuric-native-"+kind).listFiles()?.forEach { if(it.isFile)it.delete() };Unit
    }
    AsyncFunction("pickImage") { account:String, promise:Promise ->
      require(Regex("[1-9][0-9]{0,19}").matches(account))
      val activity=requireNotNull(appContext.currentActivity)
      if(picker!=null||galleryPicker!=null||cameraPicker!=null){promise.reject("PICKER_BUSY","Picker already open",null);return@AsyncFunction}
      picker=account to promise
      try { activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE);type="image/*";putExtra(Intent.EXTRA_MIME_TYPES,arrayOf("image/jpeg","image/png","image/webp"))
      }, 34819) } catch(e:Exception){picker=null;promise.reject("PICKER_FAILED","Image picker unavailable",e)}
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("pickGallery") { account:String,promise:Promise ->
      require(Regex("[1-9][0-9]{0,19}").matches(account))
      val activity=requireNotNull(appContext.currentActivity)
      if(picker!=null||galleryPicker!=null||cameraPicker!=null){promise.reject("PICKER_BUSY","Picker already open",null);return@AsyncFunction}
      galleryPicker=account to promise
      val fallback=Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE);type="*/*";putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true)
        putExtra(Intent.EXTRA_MIME_TYPES,arrayOf("image/jpeg","image/png","image/webp","video/mp4"))
      }
      try {
        if(Build.VERSION.SDK_INT>=33){
          val native=Intent(MediaStore.ACTION_PICK_IMAGES).apply{putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX,5)}
          try{activity.startActivityForResult(native,34820)}catch(_:Exception){activity.startActivityForResult(fallback,34820)}
        }else activity.startActivityForResult(fallback,34820)
      }catch(e:Exception){galleryPicker=null;promise.reject("PICKER_FAILED","Gallery unavailable",e)}
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("capturePhoto") { account:String,promise:Promise ->
      require(Regex("[1-9][0-9]{0,19}").matches(account))
      val activity=requireNotNull(appContext.currentActivity)
      if(picker!=null||galleryPicker!=null||cameraPicker!=null){promise.reject("PICKER_BUSY","Media selection already open",null);return@AsyncFunction}
      cameraPicker=account to promise
      try{activity.startActivityForResult(Intent(activity,MayuricCameraActivity::class.java).putExtra("account",account),34821)}
      catch(e:Exception){cameraPicker=null;promise.reject("CAMERA_FAILED","Camera unavailable",e)}
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("galleryThumbnail") { account:String,kind:String,handle:String ->
      require(kind in setOf("image","source")&&handle.startsWith(account+"_"))
      "data:image/jpeg;base64,"+Base64.encodeToString(galleryPoster(ctx,kind,handle),Base64.NO_WRAP)
    }
    OnActivityResult { _, result ->
      if(result.requestCode==34821){
        val pending=cameraPicker;cameraPicker=null
        if(pending!=null){
          val handle=result.data?.getStringExtra("handle")
          if(result.resultCode==Activity.RESULT_OK&&handle!=null&&handle.startsWith(pending.first+"_")&&assetPattern.matches(handle)){
            val file=assetFile(ctx,"image",handle)
            if(file.isFile&&file.length() in 1L..5_000_000L)pending.second.resolve(mapOf("handle" to handle,"kind" to "image","bytes" to file.length().toInt()))
            else{file.delete();pending.second.reject("CAMERA_FAILED","Photo unavailable",null)}
          }else if(result.data?.getBooleanExtra("denied",false)==true)pending.second.reject("CAMERA_DENIED","Camera permission denied. You can enable it in Android settings.",null)
          else if(result.data?.getBooleanExtra("failed",false)==true)pending.second.reject("CAMERA_FAILED","Camera unavailable or photo too large",null)
          else pending.second.resolve(null)
        }
      }
      if(result.requestCode==34820){
        val pending=galleryPicker;galleryPicker=null
        if(pending!=null){
          val data=result.data
          if(result.resultCode!=Activity.RESULT_OK||data==null)pending.second.resolve(emptyList<Map<String,Any>>())
          else Thread{
            val made=mutableListOf<File>()
            try{
              val clips=data.clipData
              val uris=if(clips!=null){require(clips.itemCount in 1..5);(0 until clips.itemCount).map{clips.getItemAt(it).uri}}else listOf(requireNotNull(data.data))
              val selected=mutableListOf<Map<String,Any>>();var aggregate=0L
              prune("image",86400000);prune("source",86400000)
              for(uri in uris.distinct()){
                val mime=ctx.contentResolver.getType(uri) ?: ""
                val kind=if(mime=="video/mp4")"source" else if(mime in setOf("image/jpeg","image/png","image/webp"))"image" else throw IllegalArgumentException("Unsupported media type")
                val limit=if(kind=="source")24_000_000 else 5_000_000
                val handle=pending.first+"_"+randomKey();val file=assetFile(ctx,kind,handle);made.add(file)
                val source=requireNotNull(ctx.contentResolver.openInputStream(uri))
                var total=0
                source.use{src->file.outputStream().use{dst->val buffer=ByteArray(65536);while(true){val count=src.read(buffer);if(count<0)break;total+=count;aggregate+=count;require(total<=limit&&aggregate<=50_000_000);dst.write(buffer,0,count)}}}
                require(total>0);galleryPoster(ctx,kind,handle)
                selected.add(mapOf("handle" to handle,"kind" to kind,"bytes" to total))
              }
              pending.second.resolve(selected)
            }catch(e:Exception){made.forEach{it.delete()};pending.second.reject("GALLERY_FAILED","Choose up to five supported photos or MP4 clips (50 MB total, 2 minutes per video)",e)}
          }.start()
        }
      }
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
      val action=target.rawQuery?.split("&")?.firstOrNull{it.startsWith("a=")}?.substringAfter("a=")
      if(method=="POST"&&action in setOf("p_chunk_put","p_chunk_finish")){
        val input=JSONObject(requireNotNull(body));val handle=input.getString("handle");val token=input.getString("token")
        require(handle.startsWith(headers["X-Mayuric-Account"]+"_")&&Regex("[a-f0-9]{32}").matches(token))
        val file=assetFile(ctx,"source",handle);require(file.isFile&&file.length() in 1L..24_000_000L)
        val multipart=MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("token",token)
        if(action=="p_chunk_put"){
          val offset=input.getLong("offset");val size=input.getInt("size");require(offset>=0&&offset<file.length()&&size in 1..524288&&offset+size<=file.length())
          val bytes=ByteArray(size);RandomAccessFile(file,"r").use{it.seek(offset);it.readFully(bytes)}
          multipart.addFormDataPart("offset",offset.toString()).addFormDataPart("chunk","chunk.bin",bytes.toRequestBody("application/octet-stream".toMediaType()))
        }else multipart.addFormDataPart("poster","poster.jpg",galleryPoster(ctx,"source",handle).toRequestBody("image/jpeg".toMediaType()))
        builder.removeHeader("Content-Type");builder.post(multipart.build())
      }else if (method == "POST" && action=="p_up") {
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
        "galleryBackend" to "Android system Photo Picker / Storage Access Framework",
        "editorBackend" to "Media3 Transformer (planned)",
        "nativeBridge" to true
      )
    }
  }
}
