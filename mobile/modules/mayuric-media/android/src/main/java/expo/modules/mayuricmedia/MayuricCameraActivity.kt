package expo.modules.mayuricmedia

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Size
import android.view.Gravity
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.camera.core.Camera
import androidx.camera.core.FocusMeteringAction
import java.util.concurrent.TimeUnit
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.camera.core.CameraState
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.camera.video.Recorder
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.video.Recording
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.core.content.ContextCompat
import java.io.File

// Non-exported camera. Microphone is requested only for user-selected video mode.
class MayuricCameraActivity : ComponentActivity() {
  private lateinit var account:String
  private lateinit var preview:PreviewView
  private lateinit var shutter:Button
  private var capture:ImageCapture?=null
  private var videoCapture:VideoCapture<Recorder>?=null
  private var recording:Recording?=null
  private var videoMode=false
  private var camera:Camera?=null
  private var facing=CameraSelector.LENS_FACING_BACK
  private var flash=false
  private var started=false
  private var starting=false
  private lateinit var switchCamera:Button
  private lateinit var flashButton:Button
  private var provider:ProcessCameraProvider?=null
  private var target:File?=null
  private var handedOff=false
  private var closed=false
  override fun onCreate(state:Bundle?){
    super.onCreate(state)
    account=intent.getStringExtra("account")?:"";videoMode=intent.getBooleanExtra("video",false)
    if(!Regex("[1-9][0-9]{0,19}").matches(account)){finish();return}
    val root=FrameLayout(this);preview=PreviewView(this);root.addView(preview,FrameLayout.LayoutParams(-1,-1))
    val controls=LinearLayout(this).apply{orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER;setPadding(16,16,16,24)}
    val cancel=Button(this).apply{text="Cancel";setOnClickListener{finish()}}
    shutter=Button(this).apply{text=if(videoMode)"Record video" else "Take photo";isEnabled=false;setOnClickListener{if(videoMode)recordVideo() else takePhoto()}}
    switchCamera=Button(this).apply{text="Flip";isEnabled=false;contentDescription="Switch camera";setOnClickListener{
      if(target==null){val next=if(facing==CameraSelector.LENS_FACING_BACK)CameraSelector.LENS_FACING_FRONT else CameraSelector.LENS_FACING_BACK
        val p=provider
        if(p!=null && p.hasCamera(CameraSelector.Builder().requireLensFacing(next).build())){facing=next;flash=false;bindCamera(p)}}}}
    flashButton=Button(this).apply{text="Flash off";isEnabled=false;setOnClickListener{
      if(target==null && camera?.cameraInfo?.hasFlashUnit()==true){flash=!flash;if(videoMode)camera?.cameraControl?.enableTorch(flash) else capture?.flashMode=if(flash)ImageCapture.FLASH_MODE_ON else ImageCapture.FLASH_MODE_OFF;text=if(flash)"Flash on" else "Flash off"}}}
    val upper=LinearLayout(this).apply{orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER;addView(switchCamera);addView(flashButton)}
    root.addView(upper,FrameLayout.LayoutParams(-1,-2,Gravity.TOP))
    controls.addView(cancel);controls.addView(shutter);root.addView(controls,FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));setContentView(root)
    val scale=ScaleGestureDetector(this,object:ScaleGestureDetector.SimpleOnScaleGestureListener(){
      override fun onScale(detector:ScaleGestureDetector):Boolean{
        val c=camera?:return false;val state=c.cameraInfo.zoomState.value?:return false
        if(target==null)c.cameraControl.setZoomRatio((state.zoomRatio*detector.scaleFactor).coerceIn(state.minZoomRatio,state.maxZoomRatio));return true
      }
    })
    var multiTouch=false
    preview.setOnTouchListener{_,event->
      if(event.actionMasked==MotionEvent.ACTION_DOWN)multiTouch=false
      if(event.pointerCount>1)multiTouch=true
      scale.onTouchEvent(event)
      if(event.actionMasked==MotionEvent.ACTION_UP && !multiTouch && target==null){
        val point=preview.meteringPointFactory.createPoint(event.x,event.y)
        camera?.cameraControl?.startFocusAndMetering(FocusMeteringAction.Builder(point).setAutoCancelDuration(3,TimeUnit.SECONDS).build())
        preview.performClick()
      };true
    }
    val requested=if(videoMode)arrayOf(Manifest.permission.CAMERA,Manifest.permission.RECORD_AUDIO) else arrayOf(Manifest.permission.CAMERA)
    val missing=requested.filter{ContextCompat.checkSelfPermission(this,it)!=PackageManager.PERMISSION_GRANTED}
    if(missing.isEmpty())startCamera() else requestPermissions(missing.toTypedArray(),34822)
  }
  override fun onRequestPermissionsResult(code:Int,permissions:Array<String>,results:IntArray){
    super.onRequestPermissionsResult(code,permissions,results)
    if(code==34822){if(ContextCompat.checkSelfPermission(this,Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)startCamera() else fail(true)}
  }
  private fun fail(denied:Boolean=false){if(closed||isFinishing)return;setResult(Activity.RESULT_CANCELED,Intent().putExtra(if(denied)"denied" else "failed",true));finish()}
  @Suppress("DEPRECATION")
  private fun startCamera(){
    if(closed||isFinishing||starting||started)return
    starting=true
    val future=ProcessCameraProvider.getInstance(this)
    future.addListener({
      if(closed||isFinishing||!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)){finish();return@addListener}
      try{
        val p=future.get();provider=p;bindCamera(p)
      }catch(_:Exception){fail()}
    },ContextCompat.getMainExecutor(this))
  }
  @Suppress("DEPRECATION")
  private fun bindCamera(p:ProcessCameraProvider){
    shutter.isEnabled=false;switchCamera.isEnabled=false;flashButton.isEnabled=false
    try{
      p.unbindAll()
      val live=Preview.Builder().build();live.setSurfaceProvider(preview.surfaceProvider)
      val selector=CameraSelector.Builder().requireLensFacing(facing).build()
      val bound=if(videoMode){
        val recorder=Recorder.Builder().setQualitySelector(QualitySelector.from(Quality.SD)).build()
        val video=VideoCapture.withOutput(recorder);videoCapture=video;capture=null
        p.bindToLifecycle(this,selector,live,video)
      }else{
        val photo=ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY).setTargetResolution(Size(1600,1200)).build()
        capture=photo;videoCapture=null;photo.flashMode=ImageCapture.FLASH_MODE_OFF
        p.bindToLifecycle(this,selector,live,photo)
      }
      camera=bound;starting=false;started=true
      bound.cameraInfo.cameraState.observe(this){state->if(camera===bound && state.error!=null && !closed && !isFinishing)fail()}
      flash=false;flashButton.text="Flash off"
      flashButton.isEnabled=bound.cameraInfo.hasFlashUnit()
      val opposite=if(facing==CameraSelector.LENS_FACING_BACK)CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
      switchCamera.isEnabled=p.hasCamera(opposite);shutter.isEnabled=true
    }catch(_:Exception){fail()}
  }
  override fun onStop(){super.onStop();if((started||starting) && !isFinishing){closed=true;recording?.close();recording=null;provider?.unbindAll();finish()}}
  @Suppress("MissingPermission")
  private fun recordVideo(){
    if(closed||isFinishing)return
    val current=recording
    if(current!=null){shutter.isEnabled=false;current.stop();return}
    val video=videoCapture?:return
    if(target!=null)return
    val handle=account+"_"+randomKey();val file=assetFile(this,"source",handle);target=file
    try{
      video.targetRotation=preview.display?.rotation?:0
      val options=FileOutputOptions.Builder(file).setFileSizeLimit(24_000_000L).setDurationLimitMillis(120_000L).build()
      var pending=video.output.prepareRecording(this,options)
      if(ContextCompat.checkSelfPermission(this,Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)pending=pending.withAudioEnabled()
      switchCamera.isEnabled=false;flashButton.isEnabled=false;shutter.isEnabled=false;shutter.text="Starting…"
      recording=pending.start(ContextCompat.getMainExecutor(this)){event->
        if(event is VideoRecordEvent.Start && !closed && !isFinishing){shutter.text="Stop recording";shutter.isEnabled=true}
        if(event is VideoRecordEvent.Finalize){
          recording=null;shutter.isEnabled=false
          if(closed||isFinishing){file.delete();return@start}
          try{
            require(!event.hasError()||event.error==VideoRecordEvent.Finalize.ERROR_FILE_SIZE_LIMIT_REACHED||event.error==VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED)
            require(file.length() in 1L..24_000_000L);galleryPoster(this,"source",handle)
            handedOff=true;setResult(Activity.RESULT_OK,Intent().putExtra("handle",handle).putExtra("kind","source"));finish()
          }catch(_:Exception){file.delete();fail()}
        }
      }
    }catch(_:Exception){file.delete();fail()}
  }
  private fun takePhoto(){
    val photo=capture?:return
    if(closed||target!=null)return
    shutter.isEnabled=false;switchCamera.isEnabled=false;flashButton.isEnabled=false
    val handle=account+"_"+randomKey()
    val file=assetFile(this,"image",handle);target=file
    photo.targetRotation=preview.display?.rotation?:0
    photo.takePicture(ImageCapture.OutputFileOptions.Builder(file).build(),ContextCompat.getMainExecutor(this),object:ImageCapture.OnImageSavedCallback{
      override fun onImageSaved(result:ImageCapture.OutputFileResults){
        if(closed||isFinishing){file.delete();return}
        try{
          require(file.length() in 1L..5_000_000L);galleryPoster(this@MayuricCameraActivity,"image",handle)
          handedOff=true;setResult(Activity.RESULT_OK,Intent().putExtra("handle",handle));finish()
        }catch(_:Exception){file.delete();fail()}
      }
      override fun onError(error:ImageCaptureException){file.delete();fail()}
    })
  }
  override fun onDestroy(){closed=true;recording?.close();recording=null;provider?.unbindAll();if(!handedOff)target?.delete();super.onDestroy()}
}
