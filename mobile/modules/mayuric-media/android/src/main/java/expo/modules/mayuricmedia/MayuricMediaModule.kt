package expo.modules.mayuricmedia

import android.os.Build
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.util.Size
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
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
import expo.modules.kotlin.viewevent.EventDispatcher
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

private object ReelRequests{
  private val active=mutableMapOf<String,okhttp3.Call>();private val cancelled=linkedSetOf<String>()
  @Synchronized fun register(id:String,call:okhttp3.Call){require(Regex("[a-f0-9]{32}").matches(id)&&id !in cancelled&&id !in active&&active.size<2);active[id]=call}
  @Synchronized fun cancel(id:String){if(!Regex("[a-f0-9]{32}").matches(id))return;cancelled.add(id);while(cancelled.size>64)cancelled.remove(cancelled.first());active[id]?.cancel()}
  @Synchronized fun finish(id:String){active.remove(id)}
  @Synchronized fun check(id:String){require(id !in cancelled)}
}
private fun reelResources(context:Context):Map<String,Any>{
  val connectivity=context.getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
  val caps=connectivity.getNetworkCapabilities(connectivity.activeNetwork)
  val network=when{caps==null||!caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)->"offline";connectivity.isActiveNetworkMetered->"metered";else->"unmetered"}
  val manager=context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
  val info=android.app.ActivityManager.MemoryInfo();manager.getMemoryInfo(info)
  return mapOf("network" to network,"lowMemory" to (info.lowMemory||manager.isLowRamDevice))
}
private fun reelRevision(file:File,account:String,pk:String):String{
  require(Regex("[A-Za-z0-9]{11}").matches(pk)&&file.length() in 1L..24_000_000L)
  val digest=java.security.MessageDigest.getInstance("SHA-256")
  digest.update(("mayuric-reel-v1"+0.toChar()+account+0.toChar()+pk+0.toChar()+"original"+0.toChar()).toByteArray(Charsets.UTF_8))
  file.inputStream().use{input->val buffer=ByteArray(65536);var total=0;while(true){val n=input.read(buffer);if(n<0)break;total+=n;require(total<=24_000_000);digest.update(buffer,0,n)};require(total>0)}
  return digest.digest().joinToString(""){String.format(java.util.Locale.ROOT,"%02x",it.toInt() and 255)}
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

private fun libraryAccess(context:Context):String {
  fun allowed(permission:String)=ContextCompat.checkSelfPermission(context,permission)==PackageManager.PERMISSION_GRANTED
  return when{
    Build.VERSION.SDK_INT>=33 && allowed("android.permission.READ_MEDIA_IMAGES") && allowed("android.permission.READ_MEDIA_VIDEO")->"full"
    Build.VERSION.SDK_INT>=34 && allowed("android.permission.READ_MEDIA_VISUAL_USER_SELECTED")->"limited"
    Build.VERSION.SDK_INT>=33 && (allowed("android.permission.READ_MEDIA_IMAGES") || allowed("android.permission.READ_MEDIA_VIDEO"))->"limited"
    Build.VERSION.SDK_INT<33 && allowed("android.permission.READ_EXTERNAL_STORAGE")->"full"
    else->"denied"
  }
}
private val libraryRoot=MediaStore.Files.getContentUri("external")
private const val librarySelection="(media_type=1 OR media_type=3)"
private fun libraryUri(context:Context,id:String):Pair<Uri,String>{
  require(libraryAccess(context)!="denied" && Regex("[1-9][0-9]{0,18}").matches(id))
  val resolver=context.contentResolver
  val kind=resolver.query(libraryRoot,arrayOf("media_type"),"_id=? AND "+librarySelection,arrayOf(id),null)?.use{
    require(it.moveToFirst());if(it.getInt(0)==3)"source" else "image"
  }?:throw IllegalArgumentException("Media unavailable")
  val root=if(kind=="source")MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
  return android.content.ContentUris.withAppendedId(root,id.toLong()) to kind
}
// Media3 exports supported MOV/MP4 inputs as H.264/AAC MP4. A bounded
// worker waits for the main-looper transformer; the main thread never waits.
@androidx.annotation.OptIn(UnstableApi::class)
private fun convertLibraryVideo(context:Context,uri:Uri,file:File,active:()->Boolean){
  require(active())
  check(Looper.myLooper()!=Looper.getMainLooper())
  val meta=MediaMetadataRetriever()
  try{meta.setDataSource(context,uri);val duration=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0
    require(duration in 1L..120000L)
    val w=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toLongOrNull()?:0
    val h=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toLongOrNull()?:0
    require(w in 1L..4096L&&h in 1L..4096L)
  }finally{meta.release()}
  val main=Handler(Looper.getMainLooper());val done=CountDownLatch(1)
  val cancelled=AtomicBoolean(false);val success=AtomicBoolean(false)
  val current=AtomicReference<Transformer?>(null)
  main.post{
    if(cancelled.get()||!active()){done.countDown();return@post}
    try{
      val transformer=Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
        .addListener(object:Transformer.Listener{
          override fun onCompleted(composition:Composition,exportResult:ExportResult){success.set(true);done.countDown()}
          override fun onError(composition:Composition,exportResult:ExportResult,exportException:ExportException){done.countDown()}
        }).build()
      current.set(transformer)
      transformer.start(EditedMediaItem.Builder(MediaItem.fromUri(uri)).build(),file.absolutePath)
    }catch(_:Exception){done.countDown()}
  }
  var complete=false
  try{
    val deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(120)
    while(System.nanoTime()<deadline){
      if(done.await(200,TimeUnit.MILLISECONDS)){complete=true;break}
      if(!active()||file.length()>24_000_000L||libraryAccess(context)=="denied")break
    }
    require(active()&&complete&&success.get()&&file.length() in 1L..24_000_000L)
  }finally{
    if(!complete||!success.get()){cancelled.set(true);main.post{current.get()?.cancel();file.delete()}}
  }
}
private fun libraryImport(context:Context,account:String,ids:List<String>,active:()->Boolean):List<Map<String,Any>>{
  require(active())
  require(Regex("[1-9][0-9]{0,19}").matches(account)&&ids.size in 1..5&&ids.distinct().size==ids.size)
  val made=mutableListOf<File>();var aggregate=0L
  try{val rows=ids.map{id->
    require(active())
    val (uri,kind)=libraryUri(context,id);val handle=account+"_"+randomKey();val file=assetFile(context,kind,handle);made.add(file)
    if(kind=="image"&&Build.VERSION.SDK_INT>=28){
      val bitmap=android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(context.contentResolver,uri)){decoder,info,_->
        val w=info.size.width;val h=info.size.height;require(w>0&&h>0&&w.toLong()*h<=100_000_000L)
        val ratio=minOf(1f,1600f/maxOf(w,h));decoder.setTargetSize(maxOf(1,(w*ratio).toInt()),maxOf(1,(h*ratio).toInt()));decoder.allocator=android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE
      }
      try{file.outputStream().use{require(bitmap.compress(Bitmap.CompressFormat.JPEG,85,it))}}finally{bitmap.recycle()}
    }else if(kind=="source"){
      val mime=context.contentResolver.getType(uri)?:throw IllegalArgumentException("Video unavailable")
      require(mime in setOf("video/mp4","video/quicktime"))
      convertLibraryVideo(context,uri,file,active)
    }else{
      val allowed=setOf("image/jpeg","image/png","image/webp")
      require(context.contentResolver.getType(uri) in allowed)
      val max=if(kind=="source")24_000_000 else 5_000_000
      requireNotNull(context.contentResolver.openInputStream(uri)).use{src->file.outputStream().use{dst->
        val buffer=ByteArray(65536);var count=0
        while(true){require(active());val n=src.read(buffer);if(n<0)break;count+=n;require(count<=max);dst.write(buffer,0,n)}
      }}
    }
    val size=file.length();require(size in 1L..(if(kind=="source")24_000_000L else 5_000_000L))
    aggregate+=size;require(active()&&aggregate<=50_000_000);libraryUri(context,id);galleryPoster(context,kind,handle)
    mapOf("handle" to handle,"kind" to kind,"bytes" to size.toInt())
  }
    require(active());ids.forEach{libraryUri(context,it)};return rows
  }catch(e:Exception){made.forEach{it.delete()};throw e}
}

class MayuricMediaModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext)
  private var picker: Pair<String,Promise>? = null
  private var galleryPicker: Pair<String,Promise>? = null
  private var cameraPicker: Pair<String,Promise>? = null
  private data class LibraryJob(val account:String,val operation:String,val cancelled:AtomicBoolean=AtomicBoolean(false))
  private val libraryJob=AtomicReference<LibraryJob?>(null)
  private fun prune(kind:String,age:Long) {
    File(ctx.cacheDir,"mayuric-native-"+kind).listFiles()?.forEach { if(it.isFile && System.currentTimeMillis()-it.lastModified()>age)it.delete() }
  }
  override fun definition() = ModuleDefinition {
    Name("MayuricMedia")
    AsyncFunction("libraryPermission") { libraryAccess(ctx) }
    AsyncFunction("libraryAlbums") {
      require(libraryAccess(ctx)!="denied")
      val rows=mutableListOf(mapOf("id" to "all","title" to "Recents"));val seen=mutableSetOf<String>()
      ctx.contentResolver.query(libraryRoot,arrayOf("bucket_id","bucket_display_name"),librarySelection,null,"date_added DESC, _id DESC")?.use{cursor->
        while(cursor.moveToNext()&&rows.size<200){val id=cursor.getString(0)?:continue
          if(Regex("-?[0-9]{1,20}").matches(id)&&seen.add(id))rows.add(mapOf("id" to id,"title" to (cursor.getString(1)?:"Album")))}
      };rows
    }
    AsyncFunction("libraryPage") { album:String,offset:Int,limit:Int ->
      require(libraryAccess(ctx)!="denied"&&offset in 0..1_000_000&&limit in 1..60)
      require(album=="all"||Regex("-?[0-9]{1,20}").matches(album))
      val rows=mutableListOf<Map<String,String>>()
      val where=librarySelection+if(album=="all")"" else " AND bucket_id=?"
      val args=if(album=="all")null else arrayOf(album)
      ctx.contentResolver.query(libraryRoot,arrayOf("_id","media_type"),where,args,"date_added DESC, _id DESC")?.use{cursor->
        if(cursor.moveToPosition(offset)){do{rows.add(mapOf("id" to cursor.getString(0),"kind" to if(cursor.getInt(1)==3)"source" else "image"))}while(rows.size<limit&&cursor.moveToNext())}
      };rows
    }
    AsyncFunction("libraryPreview") { id:String ->
      val (uri,kind)=libraryUri(ctx,id)
      val bitmap=if(Build.VERSION.SDK_INT>=29)ctx.contentResolver.loadThumbnail(uri,Size(240,240),null)
      else if(kind=="source"){
        val retriever=MediaMetadataRetriever();try{retriever.setDataSource(ctx,uri);retriever.getFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC)}finally{retriever.release()}
      }else{
        val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true}
        ctx.contentResolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,bounds)}
        require(bounds.outWidth>0&&bounds.outHeight>0&&bounds.outWidth.toLong()*bounds.outHeight<=100_000_000)
        var sample=1;while(maxOf(bounds.outWidth,bounds.outHeight)/sample>480)sample*=2
        ctx.contentResolver.openInputStream(uri)?.use{BitmapFactory.decodeStream(it,null,BitmapFactory.Options().apply{inSampleSize=sample})}
      }
      requireNotNull(bitmap);try{libraryUri(ctx,id);"data:image/jpeg;base64,"+Base64.encodeToString(jpegPreview(bitmap),Base64.NO_WRAP)}finally{bitmap.recycle()}
    }
    AsyncFunction("importLibrary") { account:String,operation:String,ids:List<String>,promise:Promise ->
      require(Regex("[1-9][0-9]{0,19}").matches(account)&&Regex("[a-f0-9]{32}").matches(operation))
      val job=LibraryJob(account,operation)
      if(!libraryJob.compareAndSet(null,job)){promise.reject("GALLERY_FAILED","Import already running",null);return@AsyncFunction}
      val context=ctx.applicationContext
      Thread{
        try{
          val rows=libraryImport(context,account,ids){!job.cancelled.get()}
          if(job.cancelled.get()){
            rows.forEach{assetFile(context,it["kind"] as String,it["handle"] as String).delete()}
            promise.reject("GALLERY_FAILED","Import cancelled",null)
          }else promise.resolve(rows)
        }catch(e:Exception){promise.reject("GALLERY_FAILED","Unable to import selection within media limits",e)}
        finally{libraryJob.compareAndSet(job,null)}
      }.start()
    }
    AsyncFunction("cancelLibraryImport") { account:String,operation:String ->
      libraryJob.get()?.let{if(it.account==account&&it.operation==operation)it.cancelled.set(true)};Unit
    }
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
    AsyncFunction("captureVideo") { account:String,promise:Promise ->
      require(Regex("[1-9][0-9]{0,19}").matches(account))
      val activity=requireNotNull(appContext.currentActivity)
      if(picker!=null||galleryPicker!=null||cameraPicker!=null){promise.reject("PICKER_BUSY","Media selection already open",null);return@AsyncFunction}
      cameraPicker=account to promise
      try{activity.startActivityForResult(Intent(activity,MayuricCameraActivity::class.java).putExtra("account",account).putExtra("video",true),34821)}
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
            val kind=if(result.data?.getStringExtra("kind")=="source")"source" else "image"
            val file=assetFile(ctx,kind,handle);val limit=if(kind=="source")24_000_000L else 5_000_000L
            if(file.isFile&&file.length() in 1L..limit)pending.second.resolve(mapOf("handle" to handle,"kind" to kind,"bytes" to file.length().toInt()))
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
    AsyncFunction("cancelReelRequest"){id:String->ReelRequests.cancel(id)}.runOnQueue(Queues.MAIN)
    AsyncFunction("reelResources"){reelResources(ctx)}
    AsyncFunction("videoExists"){account:String,handle:String,bytes:Int,pk:String,revision:String->studioHandle(account,handle);val file=assetFile(ctx,"video",handle);file.isFile&&bytes in 1..24_000_000&&file.length()==bytes.toLong()&&reelRevision(file,account,pk)==revision}
    AsyncFunction("secureRequest") { url: String, method: String, headers: Map<String, String>, body: String? ->
      val target = URI(url)
      require(target.scheme == "https" && target.host != null && target.userInfo == null && target.port == -1 && target.path == "/api.php" && target.fragment == null)
      require(method == "GET" || method == "POST")
      require(body == null || body.toByteArray().size <= 8192)
      val allowed = setOf("Accept", "Content-Type", "Cache-Control", "X-Req", "X-Mayuric-Native", "X-Mayuric-Account", "X-Posts-Account", "Authorization","X-Mayuric-Local-Request")
      val builder = Request.Builder().url(url)
      headers.forEach { (key, value) -> require(key in allowed); if(key!="X-Mayuric-Local-Request")builder.header(key, value) }
      val action=target.rawQuery?.split("&")?.firstOrNull{it.startsWith("a=")}?.substringAfter("a=")
      if(method=="POST"&&action in setOf("p_chunk_put","p_chunk_finish")){
        val input=JSONObject(requireNotNull(body));val handle=input.getString("handle");val token=input.getString("token")
        require(handle.startsWith(headers["X-Mayuric-Account"]+"_")&&Regex("[a-f0-9]{32}").matches(token))
        val isStudio=input.optBoolean("studio",false);val account=requireNotNull(headers["X-Mayuric-Account"])
        val file=if(isStudio)publishFile(ctx,account,handle,false) else assetFile(ctx,"source",handle);require(file.isFile&&file.length() in 1L..24_000_000L)
        val multipart=MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("token",token)
        if(action=="p_chunk_put"){
          val offset=input.getLong("offset");val size=input.getInt("size");require(offset>=0&&offset<file.length()&&size in 1..524288&&offset+size<=file.length())
          val bytes=ByteArray(size);RandomAccessFile(file,"r").use{it.seek(offset);it.readFully(bytes)}
          multipart.addFormDataPart("offset",offset.toString()).addFormDataPart("chunk","chunk.bin",bytes.toRequestBody("application/octet-stream".toMediaType()))
        }else{
          val poster=if(isStudio){val cover=publishFile(ctx,account,handle,true);require(cover.isFile&&cover.length() in 1L..512000L);cover.readBytes()}else galleryPoster(ctx,"source",handle)
          require(poster.isNotEmpty()&&poster.size<=512000);multipart.addFormDataPart("poster","poster.jpg",poster.toRequestBody("image/jpeg".toMediaType()))
        }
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
      val id=headers["X-Mayuric-Local-Request"];val query=Uri.parse(url);val call=client.newCall(builder.build())
      if(id!=null){require(method=="GET"&&action=="p_media"&&query.getQueryParameter("reel")=="1"&&headers["Accept"]=="video/mp4");ReelRequests.register(id,call)}
      try{call.execute().use { response ->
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
            if(id!=null){ReelRequests.check(id);val revision=requireNotNull(response.header("X-Mayuric-Reel-Revision"));require(Regex("[a-f0-9]{64}").matches(revision)&&reelRevision(file,account,requireNotNull(query.getQueryParameter("pk")))==revision);ReelRequests.check(id);return@AsyncFunction mapOf("status" to response.code,"contentType" to mime,"body" to handle,"revision" to revision,"bytes" to file.length().toInt())}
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
      }}finally{if(id!=null)ReelRequests.finish(id)}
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


private val studioLock=Any()
private fun studioDirectory(context:Context):File=File(context.noBackupFilesDir,"mayuric-studio-v1").also{require(it.isDirectory||it.mkdirs())}
private fun studioHandle(account:String,handle:String){require(Regex("[1-9][0-9]{0,19}").matches(account)&&handle.startsWith(account+"_")&&assetPattern.matches(handle))}
private fun studioFile(context:Context,account:String,handle:String):File{
  studioHandle(account,handle)
  val durable=File(studioDirectory(context),handle+".mp4")
  return if(durable.isFile)durable else assetFile(context,"source",handle)
}
private fun inspectStudioSource(context:Context,account:String,handle:String):Map<String,Any>{
  val file=studioFile(context,account,handle);val bytes=file.length()
  require(file.isFile&&bytes in 1L..24_000_000L)
  val retriever=MediaMetadataRetriever()
  try{
    retriever.setDataSource(file.absolutePath)
    val duration=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0
    require(duration in 250L..120000L)
    return mapOf("handle" to handle,"durationMs" to duration,"bytes" to bytes.toInt())
  }finally{retriever.release()}
}
private fun retainStudioSource(context:Context,account:String,handle:String)=synchronized(studioLock){
  val source=studioFile(context,account,handle);val metadata=inspectStudioSource(context,account,handle)
  val dir=studioDirectory(context);val destination=File(dir,handle+".mp4")
  if(source==destination)return@synchronized
  val files=dir.listFiles()?:throw IllegalStateException("Studio storage unavailable")
  require(files.size<5&&files.sumOf{it.length()}+(metadata["bytes"] as Int)<=50_000_000L)
  val temp=File(dir,handle+".tmp")
  try{source.inputStream().use{input->java.io.FileOutputStream(temp).use{output->input.copyTo(output);output.fd.sync()}}
    require(temp.length()==source.length()&&temp.renameTo(destination));source.delete()
  }finally{temp.delete()}
}
private fun releaseStudioSource(context:Context,account:String,handle:String)=synchronized(studioLock){
  studioHandle(account,handle);val file=File(studioDirectory(context),handle+".mp4")
  require(!file.exists()||file.delete());assetFile(context,"source",handle).delete();Unit
}
private fun reconcileStudioSources(context:Context,account:String,handles:List<String>)=synchronized(studioLock){
  require(handles.size<=5&&handles.distinct().size==handles.size);handles.forEach{studioHandle(account,it)}
  val keep=handles.map{it+".mp4"}.toSet()
  (studioDirectory(context).listFiles()?:throw IllegalStateException("Studio storage unavailable")).forEach{if(it.name !in keep)require(it.delete())}
}
private fun studioFrames(context:Context,account:String,handle:String,times:List<Int>):List<String>{
  val duration=inspectStudioSource(context,account,handle)["durationMs"] as Long
  require(times.size in 1..4&&times.all{it>=0&&it<duration})
  val retriever=MediaMetadataRetriever()
  try{
    retriever.setDataSource(studioFile(context,account,handle).absolutePath)
    val width=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()?:0
    val height=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()?:0
    require(width>0&&height>0&&width<=4096&&height<=4096)
    return times.map{ms->
      val bitmap=try{
        if(Build.VERSION.SDK_INT>=27)retriever.getScaledFrameAtTime(ms*1000L,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,160,160)
        else if(width.toLong()*height<=2_100_000L)retriever.getFrameAtTime(ms*1000L,MediaMetadataRetriever.OPTION_CLOSEST_SYNC) else null
      }catch(_:Exception){null}
      if(bitmap==null)"" else try{
        val ratio=minOf(1f,160f/maxOf(bitmap.width,bitmap.height))
        val scaled=Bitmap.createScaledBitmap(bitmap,maxOf(1,(bitmap.width*ratio).toInt()),maxOf(1,(bitmap.height*ratio).toInt()),true)
        try{val out=ByteArrayOutputStream();scaled.compress(Bitmap.CompressFormat.JPEG,65,out);val bytes=out.toByteArray();if(bytes.size<=100000)"data:image/jpeg;base64,"+Base64.encodeToString(bytes,Base64.NO_WRAP) else ""}
        finally{if(scaled!==bitmap)scaled.recycle()}
      }finally{bitmap.recycle()}
    }
  }finally{retriever.release()}
}

private val studioAudioLock=Any()
private fun studioAudioDirectory(context:Context):File=File(context.noBackupFilesDir,"mayuric-studio-audio-v1").also{require(it.isDirectory||it.mkdirs())}
private fun studioAudioFile(context:Context,account:String,handle:String,kind:String):File{
  studioHandle(account,handle);require(kind=="music"||kind=="voice")
  return File(studioAudioDirectory(context),handle+if(kind=="music")".wav" else ".m4a")
}
private fun studioAudioQuota(context:Context,additional:Long){
  val files=studioAudioDirectory(context).listFiles()?:throw IllegalStateException("Audio storage unavailable")
  require(files.size<6&&files.sumOf{it.length()}+additional<=20_000_000L)
}
private fun studioAudioMetadata(context:Context,account:String,handle:String,kind:String,catalogue:String):Map<String,Any>{
  val file=studioAudioFile(context,account,handle,kind);require(file.isFile&&file.length() in 1L..8_000_000L)
  val retriever=MediaMetadataRetriever()
  try{
    retriever.setDataSource(file.absolutePath)
    val duration=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0
    require(duration in 250L..120000L&&retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)=="yes")
    val result=mutableMapOf<String,Any>("handle" to handle,"kind" to kind,"bytes" to file.length().toInt(),"durationMs" to duration)
    if(kind=="music"){require(catalogue in setOf("dawn","pulse","drift"));result["catalogue"]=catalogue}else require(catalogue.isEmpty())
    return result
  }finally{retriever.release()}
}
private fun createStudioMusic(context:Context,account:String,id:String):Map<String,Any> = synchronized(studioAudioLock){
  val notes=when(id){"dawn"->doubleArrayOf(261.63,329.63,392.0,523.25,392.0,329.63,293.66,392.0);"pulse"->doubleArrayOf(220.0,220.0,329.63,293.66,220.0,392.0,329.63,293.66);"drift"->doubleArrayOf(196.0,246.94,293.66,349.23,293.66,246.94,220.0,196.0);else->throw IllegalArgumentException("Unknown music")}
  val rate=16000;val frames=192000;studioAudioQuota(context,frames*2L+44)
  val handle=account+"_"+randomKey();val file=studioAudioFile(context,account,handle,"music")
  try{
    java.io.BufferedOutputStream(file.outputStream()).use{out->
      fun ascii(s:String){out.write(s.toByteArray(Charsets.US_ASCII))}
      fun u16(n:Int){out.write(n and 255);out.write((n shr 8) and 255)}
      fun u32(n:Int){u16(n and 65535);u16(n shr 16)}
      ascii("RIFF");u32(frames*2+36);ascii("WAVEfmt ");u32(16);u16(1);u16(1);u32(rate);u32(rate*2);u16(2);u16(16);ascii("data");u32(frames*2)
      for(i in 0 until frames){
        val time=i.toDouble()/rate;val step=(time/.5).toInt();val local=time-step*.5
        val envelope=minOf(1.0,local/.025)*maxOf(0.0,1-local/.5);val freq=notes[step%notes.size]
        val sample=(kotlin.math.sin(2*Math.PI*freq*local)+.18*kotlin.math.sin(4*Math.PI*freq*local))*envelope*.24
        u16((sample*32767).toInt())
      }
    }
    studioAudioMetadata(context,account,handle,"music",id)
  }catch(e:Exception){file.delete();throw e}
}
private fun releaseStudioAudio(context:Context,account:String,handle:String)=synchronized(studioAudioLock){
  for(kind in listOf("voice","music")){val file=studioAudioFile(context,account,handle,kind);require(!file.exists()||file.delete())};Unit
}
private fun reconcileStudioAudio(context:Context,account:String,handles:List<String>)=synchronized(studioAudioLock){
  require(handles.size<=6&&handles.distinct().size==handles.size);handles.forEach{studioHandle(account,it)}
  val keep=handles.toSet()
  (studioAudioDirectory(context).listFiles()?:throw IllegalStateException("Audio storage unavailable")).forEach{if(it.nameWithoutExtension !in keep)require(it.delete())}
}
private class StudioVoice{
  private val main=Handler(Looper.getMainLooper())
  private var recorder:android.media.MediaRecorder?=null
  private var file:File?=null
  private var account="";private var handle=""
  private var timeout:Runnable?=null
  private var owner:androidx.lifecycle.LifecycleOwner?=null
  private val observer=object:androidx.lifecycle.DefaultLifecycleObserver{
    override fun onStop(owner:androidx.lifecycle.LifecycleOwner){cancel()}
    override fun onDestroy(owner:androidx.lifecycle.LifecycleOwner){cancel()}
  }
  fun matches(a:String,h:String)=account==a&&handle==h
  @Suppress("DEPRECATION")
  fun start(context:Context,activity:Activity?,a:String,h:String,maxMs:Int){
    require(recorder==null&&maxMs in 250..120000&&ContextCompat.checkSelfPermission(context,android.Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)
    val lifecycle=activity as? androidx.lifecycle.LifecycleOwner ?:throw IllegalStateException("Activity unavailable")
    require(lifecycle.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))
    synchronized(studioAudioLock){
      studioAudioQuota(context,8_000_000);val destination=studioAudioFile(context,a,h,"voice");require(!destination.exists());file=destination;account=a;handle=h
      try{
        val rec=if(Build.VERSION.SDK_INT>=31)android.media.MediaRecorder(context) else android.media.MediaRecorder()
        recorder=rec;rec.setAudioSource(android.media.MediaRecorder.AudioSource.MIC);rec.setOutputFormat(android.media.MediaRecorder.OutputFormat.MPEG_4)
        rec.setAudioEncoder(android.media.MediaRecorder.AudioEncoder.AAC);rec.setAudioSamplingRate(22050);rec.setAudioChannels(1);rec.setAudioEncodingBitRate(64000)
        rec.setOutputFile(destination.absolutePath);rec.setMaxDuration(maxMs);rec.setMaxFileSize(8_000_000L)
        rec.setOnErrorListener{_,_,_->cancel()};rec.prepare();rec.start()
        owner=lifecycle;lifecycle.lifecycle.addObserver(observer)
        val work=Runnable{try{recorder?.stop()}catch(_:Exception){}};timeout=work;main.postDelayed(work,maxMs.toLong())
      }catch(e:Exception){cancel();throw e}
    }
  }
  private fun reset(){
    timeout?.let{main.removeCallbacks(it)};timeout=null;owner?.lifecycle?.removeObserver(observer);owner=null
    try{recorder?.release()}catch(_:Exception){};recorder=null;file=null;account="";handle=""
  }
  fun finish(context:Context,a:String,h:String):Map<String,Any>{
    require(matches(a,h));val destination=requireNotNull(file);val rec=requireNotNull(recorder)
    try{try{rec.stop()}catch(_:RuntimeException){};reset();return studioAudioMetadata(context,a,h,"voice","")}catch(e:Exception){reset();destination.delete();throw e}
  }
  fun cancel(){val old=file;try{recorder?.stop()}catch(_:Exception){};reset();old?.delete()}
}

private data class StudioEffects(val brightness:Float,val contrast:Float,val saturation:Float,val exposure:Float,val warmth:Float,val speed:Float,val fade:Boolean,val transitionMs:Long){
  companion object{
    fun parse(json:JSONObject?):StudioEffects{
      fun bounded(key:String,default:Int,min:Int,max:Int):Float{val n=json?.optInt(key,default)?:default;require(n in min..max);return n/100f}
      val intensity=bounded("intensity",100,0,100)
      val preset=when(json?.optString("filter","none")?:"none"){
        "none"->floatArrayOf(0f,0f,0f,0f,0f)
        "vivid"->floatArrayOf(.02f,.20f,.35f,0f,0f)
        "warm"->floatArrayOf(.01f,.05f,.10f,0f,.45f)
        "cool"->floatArrayOf(0f,.08f,.05f,0f,-.45f)
        "mono"->floatArrayOf(0f,.12f,-1f,0f,0f)
        "vintage"->floatArrayOf(.03f,-.15f,-.35f,0f,.30f)
        else->throw IllegalArgumentException("Unknown filter")
      }
      fun value(key:String,index:Int)=(bounded(key,0,-100,100)+preset[index]*intensity).coerceIn(-1f,1f)
      val speed=(json?.optDouble("speed",1.0)?:1.0).toFloat();require(speed in listOf(.5f,.75f,1f,1.25f,1.5f,2f))
      val transition=json?.optString("transition","cut")?:"cut";require(transition in listOf("cut","fade-black"))
      val ms=json?.optLong("transitionMs",300)?:300L;require(ms in 100L..1000L)
      return StudioEffects(value("brightness",0),value("contrast",1),value("saturation",2),value("exposure",3),value("warmth",4),speed,transition=="fade-black",ms)
    }
  }
  @androidx.annotation.OptIn(UnstableApi::class)
  fun videoEffects():List<androidx.media3.common.Effect>{
    val list=mutableListOf<androidx.media3.common.Effect>()
    if(brightness!=0f)list.add(androidx.media3.effect.Brightness(brightness*.35f))
    if(contrast!=0f)list.add(androidx.media3.effect.Contrast(contrast*.75f))
    if(saturation!=0f)list.add(androidx.media3.effect.HslAdjustment.Builder().adjustSaturation(saturation*100f).build())
    if(exposure!=0f||warmth!=0f){
      val gain=Math.pow(2.0,exposure*1.5).toFloat()
      list.add(androidx.media3.effect.RgbAdjustment.Builder().setRedScale(gain*(1+warmth*.20f)).setGreenScale(gain).setBlueScale(gain*(1-warmth*.20f)).build())
    }
    return list
  }
  fun opacity(local:Long,length:Long,index:Int,count:Int):Float{
    if(!fade||count<2||length<=0)return 0f
    val edge=minOf(transitionMs/2.0,length/2.0)
    return maxOf(0.0,minOf(1.0,maxOf(if(index>0)1-local/edge else 0.0,if(index<count-1)1-(length-local)/edge else 0.0))).toFloat()
  }
}

private class StudioAudioTrack(val player:android.media.MediaPlayer,val start:Long,val begin:Long,val end:Long,val volume:Int,val muted:Boolean){
  var prepared=false;var seeking=false;var speed=1f
  fun sync(position:Long,playing:Boolean){
    if(!prepared)return
    try{
      val active=!muted&&volume>0&&position>=start&&position<start+end-begin
      if(!active||!playing){if(player.isPlaying)player.pause();return}
      val target=(begin+position-start).toInt()
      if(kotlin.math.abs(player.currentPosition-target)>180&&!seeking){if(player.isPlaying)player.pause();seeking=true;if(Build.VERSION.SDK_INT>=26)player.seekTo(target.toLong(),android.media.MediaPlayer.SEEK_CLOSEST) else player.seekTo(target)}
      if(!seeking&&!player.isPlaying){if(Build.VERSION.SDK_INT>=23)player.playbackParams=android.media.PlaybackParams().setSpeed(speed).setPitch(1f);player.start()}
    }catch(_:Exception){seeking=false;try{if(player.isPlaying)player.pause()}catch(_:Exception){}}
  }
  fun close(){try{player.release()}catch(_:Exception){}}
}

@androidx.annotation.OptIn(UnstableApi::class)
class MayuricStudioPreview(context:Context,appContext:AppContext):ExpoView(context,appContext){
  private val playerView=androidx.media3.ui.PlayerView(context)
  private val fadeView=android.view.View(context).apply{setBackgroundColor(android.graphics.Color.BLACK);alpha=0f;isClickable=false;importantForAccessibility=android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO}
  private var effects=StudioEffects.parse(null)
  private var lengths=emptyList<Long>()
  private val label=android.widget.TextView(context).apply{setTextColor(android.graphics.Color.WHITE);gravity=android.view.Gravity.CENTER}
  private var player:androidx.media3.exoplayer.ExoPlayer?=null
  private val handler=Handler(Looper.getMainLooper())
  private var offsets=emptyList<Long>();private var total=0L;private var ticket=0;private var editingPaused=false
  private val audioTracks=mutableListOf<StudioAudioTrack>()
  private val onProgress by EventDispatcher()
  private val ticker=object:Runnable{override fun run(){
    val p=player?:return
    val ended=p.playbackState==androidx.media3.common.Player.STATE_ENDED
    val position=if(ended)total else ((offsets.getOrNull(p.currentMediaItemIndex)?:0L)+p.currentPosition).coerceIn(0L,total)
    val index=p.currentMediaItemIndex;fadeView.alpha=if(ended)0f else effects.opacity(p.currentPosition,lengths.getOrNull(index)?:0L,index,lengths.size)
    audioTracks.forEach{it.sync(position,p.isPlaying&&!editingPaused&&!ended)}
    onProgress(mapOf("ticket" to ticket,"positionMs" to position,"playing" to p.isPlaying,"ended" to ended))
    handler.postDelayed(this,100)
  }}
  init{
    setBackgroundColor(android.graphics.Color.BLACK)
    addView(playerView,LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT))
    addView(fadeView,LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT))
    addView(label,LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.WRAP_CONTENT))
    playerView.useController=true
  }
  fun configure(raw:String){
    stop()
    try{
      require(raw.length<=4096)
      val json=JSONObject(raw);val account=json.getString("account");val clips=json.getJSONArray("clips")
      val seek=json.getLong("positionMs");ticket=json.getInt("ticket");require(ticket>=0&&clips.length() in 1..12)
      effects=StudioEffects.parse(json.optJSONObject("effects"))
      val starts=mutableListOf<Long>();val spans=mutableListOf<Long>();val media=mutableListOf<MediaItem>();var running=0L
      for(i in 0 until clips.length()){
        val clip=clips.getJSONObject(i);val handle=clip.getString("handle");val from=clip.getLong("startMs");val to=clip.getLong("endMs")
        val metadata=inspectStudioSource(context,account,handle)
        require(from>=0&&to-from>=250&&to<=(metadata["durationMs"] as Long))
        starts.add(running);spans.add(to-from);running+=to-from;require(running<=120000)
        media.add(MediaItem.Builder().setUri(Uri.fromFile(studioFile(context,account,handle))).setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(from).setEndPositionMs(to).build()).build())
      }
      require(seek in 0L..running);offsets=starts;lengths=spans;total=running
      val mix=json.optJSONObject("audio");val originalVolume=mix?.optInt("originalVolume",100)?:100;require(originalVolume in 0..100)
      val originalMuted=mix?.optBoolean("originalMuted",false)?:false;val tracks=mix?.optJSONArray("tracks")
      if(tracks!=null){require(tracks.length()<=3);val handles=mutableSetOf<String>()
        for(i in 0 until tracks.length()){
          val t=tracks.getJSONObject(i);val h=t.getString("handle");val kind=t.getString("kind");val start=t.getLong("startMs");val begin=t.getLong("inMs");val end=t.getLong("outMs");val volume=t.getInt("volume");val muted=t.getBoolean("muted")
          val metadata=studioAudioMetadata(context,account,h,kind,t.optString("catalogue",""))
          require(handles.add(h)&&start in 0L..running&&begin>=0&&end-begin>=250&&end<=(metadata["durationMs"] as Long)&&start+end-begin<=running&&volume in 0..100)
          if(muted||volume==0)continue
          val audio=android.media.MediaPlayer();val entry=StudioAudioTrack(audio,start,begin,end,volume,muted);audioTracks.add(entry);entry.speed=effects.speed
          audio.setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC).build())
          audio.setDataSource(studioAudioFile(context,account,h,kind).absolutePath);audio.setVolume(volume/100f,volume/100f)
          audio.setOnPreparedListener{entry.prepared=true};audio.setOnSeekCompleteListener{entry.seeking=false};audio.setOnErrorListener{_,_,_->entry.prepared=false;true};audio.prepareAsync()
        }
      }
      val target=seek.coerceAtMost(total-1);val index=starts.indexOfLast{it<=target}
      val instance=androidx.media3.exoplayer.ExoPlayer.Builder(context).build();player=instance;playerView.player=instance
      instance.addListener(object:androidx.media3.common.Player.Listener{
        override fun onPlayerError(error:androidx.media3.common.PlaybackException){if(player===instance){stop();label.text="Timeline unavailable"}}
      })
      instance.volume=if(originalMuted)0f else originalVolume/100f
      instance.setVideoEffects(effects.videoEffects());instance.setPlaybackSpeed(effects.speed)
      instance.setMediaItems(media,index,target-starts[index]);instance.playWhenReady=false;instance.prepare();playerView.useController=!editingPaused;handler.post(ticker)
    }catch(_:Exception){stop();label.text="Timeline unavailable"}
  }
  fun setEditingPaused(value:Boolean){editingPaused=value;if(value){player?.pause();audioTracks.forEach{it.sync(0,false)};playerView.hideController()};playerView.useController=!value}
  fun stop(){handler.removeCallbacks(ticker);audioTracks.forEach{it.close()};audioTracks.clear();playerView.player=null;player?.release();player=null;offsets=emptyList();lengths=emptyList();fadeView.alpha=0f;label.text=""}
  override fun onWindowVisibilityChanged(visibility:Int){super.onWindowVisibilityChanged(visibility);if(visibility!=android.view.View.VISIBLE){player?.pause();audioTracks.forEach{it.sync(0,false)}}}
  override fun onDetachedFromWindow(){stop();super.onDetachedFromWindow()}
}

private fun studioExportDirectory(context:Context):File=File(context.cacheDir,"mayuric-studio-export-v1").also{require(it.isDirectory||it.mkdirs())}
private fun studioExportFile(context:Context,account:String,handle:String):File{
  studioHandle(account,handle);return File(studioExportDirectory(context),handle+".mp4")
}

private val publishMediaLock=Any()
private fun publishMediaRoot(context:Context):File=File(context.noBackupFilesDir,"mayuric-reel-publish-v1").also{require(it.isDirectory||it.mkdirs())}
private fun publishMediaDirectory(context:Context,account:String,handle:String):File{studioHandle(account,handle);return File(publishMediaRoot(context),handle)}
private fun publishFile(context:Context,account:String,handle:String,cover:Boolean):File=File(publishMediaDirectory(context,account,handle),if(cover)"cover.jpg" else "video.mp4")
private fun publishDigest(file:File):String{
  val hash=java.security.MessageDigest.getInstance("SHA-256")
  file.inputStream().use{input->val buffer=ByteArray(65536);while(true){val n=input.read(buffer);if(n<0)break;hash.update(buffer,0,n)}}
  return hash.digest().joinToString(""){String.format(java.util.Locale.ROOT,"%02x",it.toInt() and 255)}
}
private fun inspectPublishMedia(context:Context,account:String,handle:String):Map<String,Any>{
  val video=publishFile(context,account,handle,false);val cover=publishFile(context,account,handle,true)
  require(video.isFile&&video.length() in 1L..24_000_000L&&cover.isFile&&cover.length() in 1L..512000L)
  val extractor=android.media.MediaExtractor()
  try{extractor.setDataSource(video.absolutePath);require((0 until extractor.trackCount).any{extractor.getTrackFormat(it).getString(android.media.MediaFormat.KEY_MIME)=="video/avc"})}finally{extractor.release()}
  val meta=MediaMetadataRetriever()
  val duration=try{
    meta.setDataSource(video.absolutePath)
    val ms=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0L
    val w=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()?:0
    val h=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()?:0
    val rotation=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull()?:0
    require(ms in 125L..120000L&&(if(rotation%180!=0)h else w)==720&&(if(rotation%180!=0)w else h)==1280);ms
  }finally{meta.release()}
  val options=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeFile(cover.absolutePath,options)
  require(options.outMimeType=="image/jpeg"&&options.outWidth in 1..1280&&options.outHeight in 1..1280)
  return mapOf("handle" to handle,"bytes" to video.length().toInt(),"durationMs" to duration,"sha256" to publishDigest(video),"coverSha256" to publishDigest(cover))
}
private fun preparePublishMedia(context:Context,account:String,handle:String,cover:String):Map<String,Any> = synchronized(publishMediaLock){
  val source=studioExportFile(context,account,handle);val root=publishMediaRoot(context);val destination=publishMediaDirectory(context,account,handle)
  if(destination.isDirectory)return@synchronized inspectPublishMedia(context,account,handle)
  val prefix="data:image/jpeg;base64,"
  require(source.isFile&&source.length() in 1L..24_000_000L&&cover.startsWith(prefix)&&cover.length<=682700)
  val data=Base64.decode(cover.substring(prefix.length),Base64.NO_WRAP);require(data.size in 1..512000)
  val files=root.listFiles()?:throw IllegalStateException("Storage unavailable")
  files.filter{it.name.endsWith(".tmp")}.forEach{require(it.deleteRecursively())}
  require(root.listFiles()?.isEmpty()==true)
  val temp=File(root,handle+".tmp");require(temp.mkdir())
  try{
    val movie=File(temp,"video.mp4")
    source.inputStream().use{input->java.io.FileOutputStream(movie).use{out->input.copyTo(out);out.fd.sync()}}
    require(movie.length()==source.length())
    java.io.FileOutputStream(File(temp,"cover.jpg")).use{out->out.write(data);out.fd.sync()}
    require(temp.renameTo(destination));inspectPublishMedia(context,account,handle)
  }catch(e:Exception){destination.deleteRecursively();throw e}
  finally{temp.deleteRecursively()}
}
private fun releasePublishMedia(context:Context,account:String,handle:String)=synchronized(publishMediaLock){
  val dir=publishMediaDirectory(context,account,handle);require(!dir.exists()||dir.deleteRecursively());Unit
}
private fun purgePublishMedia(context:Context)=synchronized(publishMediaLock){
  (publishMediaRoot(context).listFiles()?:throw IllegalStateException("Storage unavailable")).forEach{require(it.deleteRecursively())}
}

private data class ExportOverlay(val start:Long,val end:Long,val text:String,val sticker:Boolean,val font:String,val color:Int,val background:Int,val x:Float,val y:Float,val scale:Float,val rotation:Float){
  companion object{
    fun parse(raw:JSONObject,total:Long):ExportOverlay{
      val start=raw.getLong("startMs");val end=raw.getLong("endMs");val kind=raw.getString("kind");val text=raw.getString("text");val font=raw.getString("font")
      val x=raw.getDouble("x").toFloat();val y=raw.getDouble("y").toFloat();val scale=raw.getDouble("scale").toFloat();val rotation=raw.getDouble("rotation").toFloat()
      require(start>=0&&end<=total&&end-start>=100&&kind in listOf("text","sticker")&&text.isNotBlank()&&text.codePointCount(0,text.length)<=120&&font in listOf("classic","bold","serif","mono","italic")&&x in 0.05f..0.95f&&y in 0.05f..0.95f&&scale in 0.25f..3f&&rotation in -180f..180f)
      fun color(key:String):Int{val value=raw.getString(key);if(value=="transparent")return android.graphics.Color.TRANSPARENT;require(Regex("#[0-9A-Fa-f]{6}").matches(value));return android.graphics.Color.parseColor(value)}
      return ExportOverlay(start,end,text,kind=="sticker",font,color("color"),color("background"),x,y,scale,rotation)
    }
  }
}
@androidx.annotation.OptIn(UnstableApi::class)
private class StudioBitmapOverlay(private val layers:List<ExportOverlay>):androidx.media3.effect.BitmapOverlay(){
  private val bitmap=Bitmap.createBitmap(720,1280,Bitmap.Config.ARGB_8888)
  private var previous:List<ExportOverlay>?=null
  override fun getBitmap(presentationTimeUs:Long):Bitmap{
    val time=presentationTimeUs/1000;val active=layers.filter{time>=it.start&&time<it.end}
    if(active==previous)return bitmap
    previous=active;bitmap.eraseColor(android.graphics.Color.TRANSPARENT)
    val canvas=android.graphics.Canvas(bitmap)
    for(layer in active){
      val paint=android.text.TextPaint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{
        color=layer.color;textSize=if(layer.sticker)115f else 54f
        typeface=when(layer.font){"bold"->android.graphics.Typeface.DEFAULT_BOLD;"italic"->android.graphics.Typeface.create(android.graphics.Typeface.DEFAULT,android.graphics.Typeface.ITALIC);"serif"->android.graphics.Typeface.SERIF;"mono"->android.graphics.Typeface.MONOSPACE;else->android.graphics.Typeface.DEFAULT}
      }
      val layout=android.text.StaticLayout.Builder.obtain(layer.text,0,layer.text.length,paint,430)
        .setAlignment(android.text.Layout.Alignment.ALIGN_CENTER).setMaxLines(5).setEllipsize(android.text.TextUtils.TruncateAt.END).build()
      canvas.save();canvas.translate(layer.x*720,layer.y*1280);canvas.rotate(layer.rotation);canvas.scale(layer.scale,layer.scale)
      if(layer.background!=android.graphics.Color.TRANSPARENT){
        val bg=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{color=layer.background}
        canvas.drawRoundRect(-223f,-layout.height/2f-6,223f,layout.height/2f+6,10f,10f,bg)
      }
      canvas.translate(-215f,-layout.height/2f);layout.draw(canvas);canvas.restore()
    }
    return bitmap
  }
  override fun release(){try{super.release()}finally{bitmap.recycle()}}
}
@androidx.annotation.OptIn(UnstableApi::class)
private fun exportGain(volume:Int):List<androidx.media3.common.audio.AudioProcessor>{
  require(volume in 0..100)
  val mix=androidx.media3.common.audio.ChannelMixingAudioProcessor()
  mix.putChannelMixingMatrix(androidx.media3.common.audio.ChannelMixingMatrix.create(1,2).scaleBy(volume/100f))
  mix.putChannelMixingMatrix(androidx.media3.common.audio.ChannelMixingMatrix.create(2,2).scaleBy(volume/100f))
  val resample=androidx.media3.common.audio.SonicAudioProcessor().apply{setOutputSampleRateHz(44100)}
  return listOf(mix,resample)
}
@androidx.annotation.OptIn(UnstableApi::class)
private class StudioExportJob{
  private val main=Handler(Looper.getMainLooper())
  private var account="";private var handle="";private var promise:Promise?=null;private var transformer:Transformer?=null;private var output:File?=null
  private var owner:androidx.lifecycle.LifecycleOwner?=null;private var watchdog:Runnable?=null
  private val observer=object:androidx.lifecycle.DefaultLifecycleObserver{
    override fun onStop(owner:androidx.lifecycle.LifecycleOwner){cancel()}
    override fun onDestroy(owner:androidx.lifecycle.LifecycleOwner){cancel()}
  }
  fun matches(a:String,h:String)=promise!=null&&account==a&&handle==h
  fun progress(a:String,h:String):Int{
    if(!matches(a,h))return 0
    val holder=androidx.media3.transformer.ProgressHolder()
    return if(transformer?.getProgress(holder)==Transformer.PROGRESS_STATE_AVAILABLE)holder.progress.coerceIn(0,99) else 0
  }
  fun start(context:Context,activity:Activity?,raw:String,reply:Promise){
    if(promise!=null){reply.reject("EXPORT_BUSY","Export already running",null);return}
    try{
      require(raw.length<=16000)
      val lifecycle=activity as? androidx.lifecycle.LifecycleOwner?:throw IllegalStateException("Activity unavailable")
      require(lifecycle.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))
      val json=JSONObject(raw);val a=json.getString("account");val h=json.getString("handle");studioHandle(a,h)
      val clips=json.getJSONArray("clips");val total=json.getLong("durationMs");val expected=json.getLong("outputMs")
      require(clips.length() in 1..12&&total in 250L..120000L&&expected in 125L..240000L)
      val effects=StudioEffects.parse(json.optJSONObject("effects"));require(kotlin.math.abs(expected-total/effects.speed)<=1f)
      val mode=json.optString("mode","local");require(mode in listOf("local","publish")&&(mode!="publish"||expected<=120000L));val limit=if(mode=="publish")24_000_000L else 100_000_000L
      val bitrate=(21_000_000L*8000/expected-192000).coerceIn(600000L,6000000L).toInt()
      val cover=json.getJSONObject("effects").getLong("coverMs");require(cover in 0 until total)
      val layers=json.getJSONArray("layers");require(layers.length()<=8)
      val overlays=(0 until layers.length()).map{ExportOverlay.parse(layers.getJSONObject(it),total)}
      val mix=json.getJSONObject("audio");val originalVolume=mix.getInt("originalVolume");val originalMuted=mix.getBoolean("originalMuted");require(originalVolume in 0..100)
      val videoItems=mutableListOf<EditedMediaItem>();val starts=mutableListOf<Long>();val lengths=mutableListOf<Long>();var cursor=0L
      for(i in 0 until clips.length()){
        val clip=clips.getJSONObject(i);val source=clip.getString("handle");val from=clip.getLong("startMs");val to=clip.getLong("endMs");val meta=inspectStudioSource(context,a,source)
        require(from>=0&&to-from>=250&&to<=(meta["durationMs"] as Long))
        starts.add(cursor);lengths.add(to-from);cursor+=to-from;require(cursor<=120000)
        val media=MediaItem.Builder().setUri(Uri.fromFile(studioFile(context,a,source))).setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(from).setEndPositionMs(to).build()).build()
        val presentation=androidx.media3.effect.Presentation.createForWidthAndHeight(720,1280,androidx.media3.effect.Presentation.LAYOUT_SCALE_TO_FIT)
        val remove=originalMuted||originalVolume==0
        videoItems.add(EditedMediaItem.Builder(media).setRemoveAudio(remove).setEffects(androidx.media3.transformer.Effects(if(remove)emptyList() else exportGain(originalVolume),listOf(presentation))).build())
      }
      require(cursor==total)
      val sequences=mutableListOf(androidx.media3.transformer.EditedMediaItemSequence(videoItems))
      val tracks=mix.getJSONArray("tracks");require(tracks.length()<=3);val used=mutableSetOf<String>()
      for(i in 0 until tracks.length()){
        val t=tracks.getJSONObject(i);val source=t.getString("handle");val kind=t.getString("kind");val start=t.getLong("startMs");val from=t.getLong("inMs");val to=t.getLong("outMs");val volume=t.getInt("volume");val muted=t.getBoolean("muted")
        val meta=studioAudioMetadata(context,a,source,kind,t.optString("catalogue",""))
        require(used.add(source)&&start>=0&&start<=total&&from>=0&&to-from>=250&&to<=(meta["durationMs"] as Long)&&start+to-from<=total&&volume in 0..100)
        if(muted||volume==0)continue
        val media=MediaItem.Builder().setUri(Uri.fromFile(studioAudioFile(context,a,source,kind))).setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(from).setEndPositionMs(to).build()).build()
        val item=EditedMediaItem.Builder(media).setRemoveVideo(true).setEffects(androidx.media3.transformer.Effects(exportGain(volume),emptyList())).build()
        val sequence=androidx.media3.transformer.EditedMediaItemSequence.Builder()
        if(start>0)sequence.addGap(start*1000)
        sequence.addItem(item);sequences.add(sequence.build())
      }
      val videoEffects=effects.videoEffects().toMutableList()
      if(effects.fade&&lengths.size>1)videoEffects.add(object:androidx.media3.effect.RgbMatrix{
        override fun getMatrix(presentationTimeUs:Long,useHdr:Boolean):FloatArray{
          val time=presentationTimeUs/1000;val i=starts.indexOfLast{it<=time}.coerceAtLeast(0);val gain=1f-effects.opacity(time-starts[i],lengths[i],i,lengths.size)
          return FloatArray(16).apply{this[0]=gain;this[5]=gain;this[10]=gain;this[15]=1f}
        }
      })
      if(overlays.isNotEmpty())videoEffects.add(androidx.media3.effect.OverlayEffect(listOf(StudioBitmapOverlay(overlays))))
      val audioEffects=mutableListOf<androidx.media3.common.audio.AudioProcessor>()
      if(effects.speed!=1f){
        val pair=androidx.media3.transformer.Effects.createExperimentalSpeedChangingEffect(object:androidx.media3.common.audio.SpeedProvider{
          override fun getSpeed(timeUs:Long)=effects.speed
          override fun getNextSpeedChangeTimeUs(timeUs:Long)=androidx.media3.common.C.TIME_UNSET
        })
        audioEffects.add(pair.first);videoEffects.add(pair.second)
      }
      val composition=Composition.Builder(sequences).experimentalSetForceAudioTrack(true)
        .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
        .setEffects(androidx.media3.transformer.Effects(audioEffects,videoEffects)).build()
      val file=studioExportFile(context,a,h);require(!file.exists())
      (studioExportDirectory(context).listFiles()?:throw IllegalStateException("Storage unavailable")).forEach{require(it.delete())}
      account=a;handle=h;promise=reply;output=file;owner=lifecycle;lifecycle.lifecycle.addObserver(observer)
      val builder=Transformer.Builder(context).setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC).setPortraitEncodingEnabled(true)
      if(mode=="publish")builder.setEncoderFactory(androidx.media3.transformer.DefaultEncoderFactory.Builder(context)
        .setRequestedVideoEncoderSettings(androidx.media3.transformer.VideoEncoderSettings.Builder().setBitrate(bitrate).build())
        .setRequestedAudioEncoderSettings(androidx.media3.transformer.AudioEncoderSettings.Builder().setBitrate(128000).build()).setEnableFallback(true).build())
      val task=builder.addListener(object:Transformer.Listener{
          override fun onCompleted(composition:Composition,exportResult:ExportResult){if(matches(a,h))complete(file,expected,cover,effects.speed,limit)}
          override fun onError(composition:Composition,exportResult:ExportResult,exportException:ExportException){if(matches(a,h))fail("Native MP4 encoding failed")}
        }).build()
      transformer=task;val started=android.os.SystemClock.elapsedRealtime()
      val monitor=object:Runnable{override fun run(){if(!matches(a,h))return;if(file.length()>limit||android.os.SystemClock.elapsedRealtime()-started>600000L){cancel();return};main.postDelayed(this,500)}}
      watchdog=monitor;main.postDelayed(monitor,500);task.start(composition,file.absolutePath)
    }catch(_:Exception){if(promise===reply)fail("Invalid export or unsupported media")else reply.reject("EXPORT_FAILED","Invalid export or unsupported media",null)}
  }
  private fun complete(file:File,expected:Long,cover:Long,speed:Float,limit:Long){
    try{
      val bytes=file.length();require(bytes in 1L..limit)
      val extractor=android.media.MediaExtractor()
      try{extractor.setDataSource(file.absolutePath);val mimes=(0 until extractor.trackCount).map{extractor.getTrackFormat(it).getString(android.media.MediaFormat.KEY_MIME)};require(mimes.contains("video/avc")&&mimes.filter{it?.startsWith("audio/")==true}.all{it=="audio/mp4a-latm"})}finally{extractor.release()}
      val retriever=MediaMetadataRetriever()
      val result=try{
        retriever.setDataSource(file.absolutePath)
        val duration=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?:0L
        val w=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()?:0
        val h=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()?:0
        val rotation=retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull()?:0
        val width=if(rotation%180!=0)h else w;val height=if(rotation%180!=0)w else h
        require(width==720&&height==1280&&duration>0&&(limit!=24_000_000L||duration<=120000L)&&kotlin.math.abs(duration-expected)<=maxOf(500.0,expected*.015))
        val time=minOf(maxOf(0L,duration-50),(cover/speed).toLong())*1000
        val bitmap=if(Build.VERSION.SDK_INT>=27)retriever.getScaledFrameAtTime(time,MediaMetadataRetriever.OPTION_CLOSEST,360,640) else retriever.getFrameAtTime(time,MediaMetadataRetriever.OPTION_CLOSEST)
        requireNotNull(bitmap)
        val jpeg=try{jpegPreview(bitmap)}finally{bitmap.recycle()}
        mapOf("handle" to handle,"bytes" to bytes.toInt(),"durationMs" to duration,"width" to width,"height" to height,"cover" to "data:image/jpeg;base64,"+Base64.encodeToString(jpeg,Base64.NO_WRAP))
      }finally{retriever.release()}
      val reply=promise;reset(true);reply?.resolve(result)
    }catch(_:Exception){fail("Rendered output did not pass validation")}
  }
  private fun reset(keep:Boolean){
    watchdog?.let{main.removeCallbacks(it)};watchdog=null;owner?.lifecycle?.removeObserver(observer);owner=null
    val task=transformer;transformer=null;promise=null
    if(!keep){try{task?.cancel()}catch(_:Exception){};output?.delete()}
    output=null;account="";handle=""
  }
  private fun fail(message:String){val reply=promise;reset(false);reply?.reject("EXPORT_FAILED",message,null)}
  fun cancel(){if(promise!=null)fail("Export cancelled")}
}

class MayuricStudioModule:Module(){
  private val voice=StudioVoice()
  private val exporter=StudioExportJob()
  private val ctx:Context get()=requireNotNull(appContext.reactContext)
  override fun definition()=ModuleDefinition{
    Name("MayuricStudio")
    AsyncFunction("preparePublishMedia"){account:String,handle:String,cover:String->preparePublishMedia(ctx,account,handle,cover)}
    AsyncFunction("inspectPublishMedia"){account:String,handle:String->inspectPublishMedia(ctx,account,handle)}
    AsyncFunction("releasePublishMedia"){account:String,handle:String->releasePublishMedia(ctx,account,handle)}
    AsyncFunction("purgePublishMedia"){purgePublishMedia(ctx)}
    AsyncFunction("exportStudio"){raw:String,promise:Promise->exporter.start(ctx,appContext.currentActivity,raw,promise)}.runOnQueue(Queues.MAIN)
    AsyncFunction("exportProgress"){account:String,handle:String->exporter.progress(account,handle)}.runOnQueue(Queues.MAIN)
    AsyncFunction("cancelExport"){account:String,handle:String->if(exporter.matches(account,handle))exporter.cancel();Unit}.runOnQueue(Queues.MAIN)
    AsyncFunction("releaseExport"){account:String,handle:String->if(exporter.matches(account,handle))exporter.cancel();val file=studioExportFile(ctx,account,handle);require(!file.exists()||file.delete());Unit}.runOnQueue(Queues.MAIN)
    AsyncFunction("purgeExports"){exporter.cancel();(studioExportDirectory(ctx).listFiles()?:throw IllegalStateException("Storage unavailable")).forEach{require(it.delete())}}.runOnQueue(Queues.MAIN)
    AsyncFunction("createMusic"){account:String,id:String->createStudioMusic(ctx,account,id)}
    AsyncFunction("inspectAudio"){account:String,handle:String,kind:String,catalogue:String->studioAudioMetadata(ctx,account,handle,kind,catalogue)}
    AsyncFunction("releaseAudio"){account:String,handle:String->releaseStudioAudio(ctx,account,handle)}
    AsyncFunction("reconcileAudio"){account:String,handles:List<String>->voice.cancel();reconcileStudioAudio(ctx,account,handles)}.runOnQueue(Queues.MAIN)
    AsyncFunction("startVoice"){account:String,handle:String,maxMs:Int->voice.start(ctx,appContext.currentActivity,account,handle,maxMs)}.runOnQueue(Queues.MAIN)
    AsyncFunction("stopVoice"){account:String,handle:String->voice.finish(ctx,account,handle)}.runOnQueue(Queues.MAIN)
    AsyncFunction("cancelVoice"){account:String,handle:String->if(voice.matches(account,handle))voice.cancel();Unit}.runOnQueue(Queues.MAIN)
    AsyncFunction("inspectSource"){account:String,handle:String->inspectStudioSource(ctx,account,handle)}
    AsyncFunction("retainSource"){account:String,handle:String->retainStudioSource(ctx,account,handle)}
    AsyncFunction("releaseSource"){account:String,handle:String->releaseStudioSource(ctx,account,handle)}
    AsyncFunction("reconcileSources"){account:String,handles:List<String>->reconcileStudioSources(ctx,account,handles)}
    AsyncFunction("frameThumbnails"){account:String,handle:String,times:List<Int>->studioFrames(ctx,account,handle,times)}
    View(MayuricStudioPreview::class){
      Events("onProgress")
      Prop("source"){view:MayuricStudioPreview,source:String->view.configure(source)}
      Prop("editingPaused"){view:MayuricStudioPreview,value:Boolean->view.setEditingPaused(value)}
      OnViewDestroys{view:MayuricStudioPreview->view.stop()}
    }
  }
}

@androidx.annotation.OptIn(UnstableApi::class)
class MayuricReelPlayerView(context:Context,appContext:AppContext):ExpoView(context,appContext){
  private val reelContext=appContext
  private val display=androidx.media3.ui.PlayerView(context).apply{useController=false;resizeMode=androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT}
  private val main=Handler(Looper.getMainLooper())
  private val onState by EventDispatcher()
  private var player:androidx.media3.exoplayer.ExoPlayer?=null
  private var ticket=0;private var handle="";private var wanted=false;private var muted=true;private var failed=false
  private val observer=object:androidx.lifecycle.DefaultLifecycleObserver{
    override fun onStop(owner:androidx.lifecycle.LifecycleOwner){release()}
    override fun onDestroy(owner:androidx.lifecycle.LifecycleOwner){release()}
  }
  private var owner:androidx.lifecycle.LifecycleOwner?=null
  private val tick=object:Runnable{
    override fun run(){
      val p=player?:return
      if(handle.isEmpty()||failed)return
      val duration=p.duration
      if(duration!=androidx.media3.common.C.TIME_UNSET&&(duration<=0||duration>125000)){failed=true;p.pause();report("error",0,0);return}
      val bounded=if(duration>0)duration else 0L
      val state=when{p.playbackState==androidx.media3.common.Player.STATE_BUFFERING->"buffering";p.isPlaying->"playing";p.playbackState==androidx.media3.common.Player.STATE_READY->if(wanted)"ready" else "paused";else->"buffering"}
      report(state,p.currentPosition.coerceIn(0L,bounded),bounded);main.postDelayed(this,250)
    }
  }
  init{setBackgroundColor(android.graphics.Color.BLACK);addView(display,LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT))}
  private fun instance():androidx.media3.exoplayer.ExoPlayer{
    player?.let{return it}
    val p=androidx.media3.exoplayer.ExoPlayer.Builder(context).build()
    p.setAudioAttributes(androidx.media3.common.AudioAttributes.Builder().setUsage(androidx.media3.common.C.USAGE_MEDIA).setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MOVIE).build(),true)
    p.repeatMode=androidx.media3.common.Player.REPEAT_MODE_ONE;p.volume=if(muted)0f else 1f
    p.addListener(object:androidx.media3.common.Player.Listener{
      override fun onPlayerError(error:androidx.media3.common.PlaybackException){if(player===p&&handle.isNotEmpty()){failed=true;p.pause();report("error",0,0)}}
    });player=p;display.player=p;return p
  }
  fun configure(raw:String){
    clear()
    if(raw.isEmpty())return
    try{
      require(raw.length<=256);val json=JSONObject(raw);val account=json.getString("account");val h=json.getString("handle");ticket=json.getInt("ticket");require(ticket>=0)
      studioHandle(account,h);val file=assetFile(context,"video",h)
      require(file.isFile&&file.length() in 1L..24_000_000L)
      val lifecycle=reelContext.currentActivity as? androidx.lifecycle.LifecycleOwner ?:throw IllegalStateException("Activity unavailable")
      require(lifecycle.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))
      if(owner!==lifecycle){owner?.lifecycle?.removeObserver(observer);owner=lifecycle;lifecycle.lifecycle.addObserver(observer)}
      handle=h;val p=instance();p.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)));p.prepare();apply();report("buffering",0,0);main.post(tick)
    }catch(_:Exception){clear();report("error",0,0)}
  }
  private fun report(state:String,position:Long,duration:Long){onState(mapOf("ticket" to ticket,"state" to state,"positionMs" to position,"durationMs" to duration))}
  fun setPlaying(value:Boolean){wanted=value;apply()}
  fun setMuted(value:Boolean){muted=value;player?.volume=if(value)0f else 1f}
  private fun apply(){player?.playWhenReady=wanted&&handle.isNotEmpty()&&!failed&&windowVisibility==android.view.View.VISIBLE}
  private fun clear(){main.removeCallbacks(tick);player?.pause();player?.stop();player?.clearMediaItems();handle="";failed=false}
  private fun release(){clear();display.player=null;player?.release();player=null;owner?.lifecycle?.removeObserver(observer);owner=null}
  override fun onWindowVisibilityChanged(visibility:Int){super.onWindowVisibilityChanged(visibility);if(visibility!=android.view.View.VISIBLE)release()}
  override fun onDetachedFromWindow(){release();super.onDetachedFromWindow()}
}
class MayuricReelPlayerModule:Module(){
  override fun definition()=ModuleDefinition{
    Name("MayuricReelPlayer")
    View(MayuricReelPlayerView::class){
      Events("onState")
      Prop("source"){view:MayuricReelPlayerView,value:String->view.configure(value)}
      Prop("playing"){view:MayuricReelPlayerView,value:Boolean->view.setPlaying(value)}
      Prop("muted"){view:MayuricReelPlayerView,value:Boolean->view.setMuted(value)}
    }
  }
}
