package com.cadence.cast

import android.content.Context
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import androidx.mediarouter.app.MediaRouteButton
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaQueueData
import com.google.android.gms.cast.MediaQueueItem
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.SessionState
import com.google.android.gms.cast.framework.CastButtonFactory
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionTransferCallback
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject

class ReceiverTrack : Record {
  @Field var url: String = ""
  @Field var contentType: String = ""
  @Field var title: String = ""
  @Field var artist: String = ""
  @Field var album: String = ""
}

class CastButton(context: Context, app: AppContext) : ExpoView(context, app) {
  private val host = app.currentActivity ?: context
  private val button = MediaRouteButton(host)
  init {
    // The official picker uses the Activity's FragmentManager for device and volume controls.
    addView(button, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    button.contentDescription = "Cast to a speaker"
    runCatching { CastButtonFactory.setUpMediaRouteButton(host, button) }
  }
  fun tintIcon(color: String) {
    // MediaRouteButton replaces its indicator asynchronously and owns its connecting
    // animation. Tint the rendered glyph so both static and animated states use Cadence's theme.
    val paint = Paint().apply { colorFilter = PorterDuffColorFilter(Color.parseColor(color), PorterDuff.Mode.SRC_IN) }
    button.setLayerType(View.LAYER_TYPE_HARDWARE, paint)
  }
}

@Suppress("DEPRECATION")
class CadenceCastModule : Module(), SessionManagerListener<CastSession> {
  private val main = Handler(Looper.getMainLooper())
  private var framework: CastContext? = null
  private var client: RemoteMediaClient? = null
  private var grant: String? = null
  private var returnQueue: String? = null
  private val transferListener = object : SessionTransferCallback() {
    override fun onTransferring(type: Int) {
      returnQueue = grant.takeIf { type == TRANSFER_TYPE_FROM_REMOTE_TO_LOCAL && client?.isPlaying == true }
    }
    override fun onTransferFailed(type: Int, reason: Int) { returnQueue = null }
    override fun onTransferred(type: Int, session: SessionState) {
      if (type == TRANSFER_TYPE_FROM_REMOTE_TO_LOCAL && returnQueue != null)
        sendEvent("route", mapOf("connected" to false, "resumeQueue" to returnQueue))
      returnQueue = null
    }
  }
  private val callback = object : RemoteMediaClient.Callback() {
    override fun onStatusUpdated() = publish()
    override fun onQueueStatusUpdated() = publish()
  }
  private val progress = RemoteMediaClient.ProgressListener { _, _ -> publish() }

  private fun bind(session: CastSession?) {
    val next = session?.remoteMediaClient
    if (client !== next) {
      client?.unregisterCallback(callback)
      client?.removeProgressListener(progress)
      client = next
      next?.registerCallback(callback)
      next?.addProgressListener(progress, 500L)
    }
    sendEvent("route", mapOf("connected" to (next != null), "name" to session?.castDevice?.friendlyName))
    if (next == null) grant = null
  }

  private fun publish() {
    val remote = client ?: return
    val status = remote.mediaStatus ?: return
    val metadata = status.mediaInfo?.customData ?: return
    if (metadata.optString("cadenceQueue") != grant) return
    sendEvent("playback", mapOf("id" to grant, "index" to metadata.optInt("index", -1),
      "positionSeconds" to remote.approximateStreamPosition.coerceAtLeast(0) / 1000.0,
      "durationSeconds" to remote.streamDuration.coerceAtLeast(0) / 1000.0,
      "playing" to remote.isPlaying, "buffering" to remote.isBuffering,
      "loaded" to (status.playerState != MediaStatus.PLAYER_STATE_UNKNOWN),
      "failed" to (status.idleReason == MediaStatus.IDLE_REASON_ERROR)))
  }

  // The Cast media message channel accepts at most 64 KiB. Size the real JSON
  // and leave room for the SDK's envelope and receiver metadata.
  private fun batches(items: List<MediaQueueItem>): List<List<MediaQueueItem>> {
    val result = mutableListOf<MutableList<MediaQueueItem>>()
    var size = 0
    for (item in items) {
      val bytes = item.toJson().toString().toByteArray(Charsets.UTF_8).size + 1
      if (result.isEmpty() || size + bytes > 48 * 1024) {
        result.add(mutableListOf())
        size = 0
      }
      result.last().add(item)
      size += bytes
    }
    return result
  }

  override fun definition() = ModuleDefinition {
    Name("CadenceCast")
    View(CastButton::class) {
      Prop("iconColor") { button: CastButton, color: String -> button.tintIcon(color) }
    }
    Events("route", "playback")
    AsyncFunction("initialize") {
      if (framework == null) {
        val host = appContext.currentActivity ?: appContext.reactContext ?: error("Cast context unavailable")
        framework = CastContext.getSharedInstance(host)
        framework?.sessionManager?.addSessionManagerListener(this@CadenceCastModule, CastSession::class.java)
        framework?.addSessionTransferCallback(transferListener)
      }
      bind(framework?.sessionManager?.currentCastSession?.takeIf { it.isConnected })
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("end") { framework?.sessionManager?.endCurrentSession(true); Unit }.runOnQueue(Queues.MAIN)
    AsyncFunction("load") { id: String, tracks: List<ReceiverTrack>, index: Int, seconds: Double, playing: Boolean, promise: Promise ->
      val remote = client ?: error("Speaker disconnected")
      require(tracks.size in 1..100 && index in tracks.indices)
      val items = tracks.mapIndexed { i, track ->
        val url = Uri.parse(track.url)
        require(url.scheme == "https" && url.host != null && url.userInfo == null && url.query == null && url.fragment == null &&
          Regex("/api/mobile/v1/cast/audio/[0-9a-f]{64}").matches(url.path.orEmpty()) && track.contentType.startsWith("audio/"))
        val meta = MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK).apply {
          putString(MediaMetadata.KEY_TITLE, track.title.take(512))
          putString(MediaMetadata.KEY_ARTIST, track.artist.take(512))
          putString(MediaMetadata.KEY_ALBUM_TITLE, track.album.take(512))
        }
        val info = MediaInfo.Builder(track.url).setContentType(track.contentType)
          .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED).setMetadata(meta)
          .setCustomData(JSONObject().put("cadenceQueue", id).put("index", i)).build()
        MediaQueueItem.Builder(info).setAutoplay(true).build()
      }
      grant = id
      val fits = batches(items).size == 1
      val initial = if (fits) items else listOf(items[index])
      // Pause the handoff once. The selected track still autoplays when a queue loop returns to it.
      val queue = MediaQueueData.Builder().setItems(initial).setStartIndex(if (fits) index else 0)
        .setStartTime((seconds * 1000).toLong()).setRepeatMode(MediaStatus.REPEAT_MODE_REPEAT_OFF).build()
      remote.load(MediaLoadRequestData.Builder().setQueueData(queue).setAutoplay(playing).build())
        .setResultCallback { result ->
          if (client !== remote || grant != id || !result.status.isSuccess) {
            promise.reject("CAST_LOAD", "Speaker could not open the queue.", null)
            return@setResultCallback
          }
          val pending = ArrayDeque<Pair<List<MediaQueueItem>, Int>>()
          if (!fits) {
            val current = remote.mediaStatus?.currentItemId
            if (current == null || current == MediaQueueItem.INVALID_ITEM_ID) {
              promise.reject("CAST_LOAD", "Speaker did not confirm the selected item.", null)
              return@setResultCallback
            }
            batches(items.take(index)).forEach { pending.add(it to current) }
            batches(items.drop(index + 1)).forEach { pending.add(it to MediaQueueItem.INVALID_ITEM_ID) }
          }
          fun insertNext() {
            val batch = pending.removeFirstOrNull()
            if (batch == null) { publish(); promise.resolve(null); return }
            remote.queueInsertItems(batch.first.toTypedArray(), batch.second, null).setResultCallback {
              if (client === remote && grant == id && it.status.isSuccess) insertNext()
              else promise.reject("CAST_LOAD", "Speaker could not complete the queue.", null)
            }
          }
          insertNext()
        }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("command") { id: String, command: String, argument: Double, promise: Promise ->
      val remote = client ?: error("Speaker disconnected")
      require(id == grant)
      val result = when (command) {
        "play" -> remote.play()
        "pause" -> remote.pause()
        "seek" -> remote.seek(MediaSeekOptions.Builder().setPosition((argument * 1000).toLong()).build())
        "next" -> remote.queueNext(null)
        "previous" -> remote.queuePrev(null)
        "index" -> remote.queueJumpToItem(remote.mediaQueue.itemIdAtIndex(argument.toInt()), null)
        "rate" -> remote.setPlaybackRate(argument)
        "repeat" -> remote.queueSetRepeatMode(argument.toInt(), null)
        "stop" -> remote.stop()
        else -> error("Unknown speaker command")
      }
      result.setResultCallback {
        if (it.status.isSuccess) promise.resolve(null)
        else promise.reject("CAST_COMMAND", "Speaker control failed.", null)
      }
    }.runOnQueue(Queues.MAIN)
    OnDestroy {
      main.post {
        client?.unregisterCallback(callback)
        client?.removeProgressListener(progress)
        framework?.sessionManager?.removeSessionManagerListener(this@CadenceCastModule, CastSession::class.java)
        framework?.removeSessionTransferCallback(transferListener)
        client = null
        framework = null
      }
    }
  }

  override fun onSessionStarted(s: CastSession, id: String) = bind(s)
  override fun onSessionResumed(s: CastSession, suspended: Boolean) = bind(s)
  override fun onSessionEnded(s: CastSession, error: Int) = bind(null)
  override fun onSessionSuspended(s: CastSession, reason: Int) = bind(null)
  override fun onSessionStarting(s: CastSession) {}
  override fun onSessionEnding(s: CastSession) {}
  override fun onSessionResuming(s: CastSession, id: String) {}
  override fun onSessionStartFailed(s: CastSession, error: Int) = bind(null)
  override fun onSessionResumeFailed(s: CastSession, error: Int) = bind(null)
}
