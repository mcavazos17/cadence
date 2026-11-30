package com.cadence.auto

import android.app.PendingIntent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.media.MediaBrowserServiceCompat
import androidx.media.MediaSessionManager
import androidx.media.utils.MediaConstants
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import org.json.JSONObject
import java.util.UUID

/** Browser token for the projection host. Expo's actual player owns audio focus,
 * the foreground notification and the active system media-button session. */
class CadenceCarBrowser : MediaBrowserServiceCompat() {
  private lateinit var controls: MediaSessionCompat
  private val main = Handler(Looper.getMainLooper())
  private val host get() = (application as ReactApplication).reactHost
  private data class Request(val data: Bundle, val done: (JSONObject?) -> Unit, var sent: Boolean = false)
  private val pending = mutableMapOf<String, Request>()
  private val ready = object : ReactInstanceEventListener {
    override fun onReactContextInitialized(context: ReactContext) { dispatch(context) }
  }
  private var metadataKey: String? = null
  private val art by lazy { CarArtwork(this) }
  private var attaching = false

  companion object {
    @Volatile internal var bound: CadenceCarBrowser? = null
      private set
    private const val AUTO = "com.google.android.projection.gearhead"
    private const val GMS = "com.google.android.gms"
    private const val TIMEOUT = 30000L
  }

  override fun onCreate() {
    super.onCreate()
    bound = this
    controls = MediaSessionCompat(this, "CadenceCar")
    controls.setCallback(object : MediaSessionCompat.Callback() {
      override fun onPlay() = command("play")
      override fun onPause() = command("pause")
      override fun onStop() = command("stop")
      override fun onSeekTo(pos: Long) = command("seek", pos.toString())
      override fun onSkipToNext() = command("next")
      override fun onSkipToPrevious() = command("previous")
      override fun onPlayFromMediaId(mediaId: String?, extras: Bundle?) = command("select", mediaId.orEmpty())
      override fun onPrepareFromMediaId(mediaId: String?, extras: Bundle?) = command("prepare", mediaId.orEmpty())
      override fun onPlayFromSearch(query: String?, extras: Bundle?) = command("voice", voiceQuery(query, extras))
      override fun onPrepareFromSearch(query: String?, extras: Bundle?) = command("prepareSearch", voiceQuery(query, extras))
    })
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      controls.setSessionActivity(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    host?.addReactInstanceEventListener(ready)
  }

  private fun voiceQuery(query: String?, extras: Bundle?): String {
    val title = extras?.getString(android.provider.MediaStore.EXTRA_MEDIA_TITLE)
    return listOf(query, title, extras?.getString(android.provider.MediaStore.EXTRA_MEDIA_ALBUM),
      extras?.getString(android.provider.MediaStore.EXTRA_MEDIA_ARTIST)).firstOrNull { !it.isNullOrBlank() }.orEmpty().take(160)
  }

  override fun onGetRoot(clientPackageName: String, clientUid: Int, rootHints: Bundle?): BrowserRoot? {
    if (packageManager.getPackagesForUid(clientUid)?.contains(clientPackageName) != true) return null
    val principal = MediaSessionManager.RemoteUserInfo(clientPackageName, -1, clientUid)
    val trustedAuto = clientPackageName == AUTO && packageManager.checkSignatures(AUTO, GMS) == PackageManager.SIGNATURE_MATCH
    if (clientUid != Process.myUid() && !trustedAuto && !MediaSessionManager.getSessionManager(this).isTrustedForMediaControl(principal)) return null
    art.connected(clientPackageName)
    // A host may open its transport UI without ever subscribing to a folder.
    // MediaBrowserService holds onConnected until the first session token is set.
    if (!attaching) {
      attaching = true
      request("attach", "") { response ->
        if (bound === this) {
          attaching = false
          val snapshot = response?.optJSONObject("snapshot")
          if (snapshot != null) publish(snapshot.toString())
          if (sessionToken == null) {
            if (snapshot == null) publish(JSONObject().put("status", "error").put("error", "Open Cadence on your phone to reconnect.").toString())
            sessionToken = controls.sessionToken
          }
        }
      }
    }
    val extras = Bundle().apply {
      putBoolean("android.media.browse.SEARCH_SUPPORTED", true)
      putInt(MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM)
      putInt(MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
    }
    val root = when {
      rootHints?.getBoolean(BrowserRoot.EXTRA_RECENT) == true -> "recent"
      rootHints?.getBoolean(BrowserRoot.EXTRA_OFFLINE) == true -> "downloads"
      else -> "root"
    }
    return BrowserRoot(root, extras)
  }

  override fun onLoadChildren(parentId: String, result: Result<MutableList<MediaBrowserCompat.MediaItem>>) {
    val client = currentBrowserInfo.packageName
    result.detach()
    request("browse", parentId) { result.sendResult(items(it, client)) }
  }

  override fun onSearch(query: String, extras: Bundle?, result: Result<MutableList<MediaBrowserCompat.MediaItem>>) {
    val client = currentBrowserInfo.packageName
    result.detach()
    request("search", query.take(160)) { result.sendResult(items(it, client)) }
  }

  private fun contentStyle(grid: Boolean, category: Boolean = false) = when {
    grid && category -> MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_CATEGORY_GRID_ITEM
    grid -> MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM
    category -> MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_CATEGORY_LIST_ITEM
    else -> MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM
  }

  private fun items(reply: JSONObject?, client: String): MutableList<MediaBrowserCompat.MediaItem>? {
    if (reply?.optBoolean("ok") == false) {
      val message = reply.optString("message", "Open Cadence on your phone when parked.")
      val description = MediaDescriptionCompat.Builder().setMediaId("help").setTitle(message).build()
      return mutableListOf(MediaBrowserCompat.MediaItem(description, 0))
    }
    val array = reply?.optJSONArray("items") ?: return null
    val items = mutableListOf<MediaBrowserCompat.MediaItem>()
    for (i in 0 until minOf(array.length(), 130)) {
      val row = array.optJSONObject(i) ?: continue
      val browsable = row.optBoolean("browse")
      val key = row.optString("artKey")
      val icon = CarArtwork.icon(row.optString("icon"))
      val styles = Bundle().apply {
        if (row.has("style")) putInt(MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_SINGLE_ITEM,
          contentStyle(row.optString("style") == "grid", browsable && !CarArtwork.validKey.matches(key)))
        if (row.has("childrenStyle")) {
          val childStyle = contentStyle(row.optString("childrenStyle") == "grid")
          putInt(MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, childStyle)
          putInt(MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, childStyle)
        }
      }
      val description = MediaDescriptionCompat.Builder().setMediaId(row.getString("id"))
        .setTitle(row.getString("title").take(240)).setSubtitle(row.optString("subtitle").take(240))
        .setIconUri(art.uri(key, icon, client)).setExtras(styles).build()
      val flags = if (browsable) MediaBrowserCompat.MediaItem.FLAG_BROWSABLE else MediaBrowserCompat.MediaItem.FLAG_PLAYABLE
      items.add(MediaBrowserCompat.MediaItem(description, flags))
    }
    return items
  }

  internal fun resolveArtwork(key: String, done: (Pair<String?, Int>?) -> Unit) {
    val fallback = art.fallback(key)
    if (fallback == null) { done(null); return }
    request("artwork", key) { response ->
      if (bound !== this) done(null)
      else done((response?.takeIf { it.optBoolean("ok") }?.optString("fileUri")?.takeIf { it.isNotEmpty() }) to fallback)
    }
  }

  private fun command(action: String, value: String = "") {
    request(action, value) { response ->
      if (response?.optBoolean("ok") != true)
        publish(JSONObject().put("status","error").put("error",response?.optString("message") ?: "Cadence could not complete this request.").toString())
    }
  }

  private fun request(action: String, value: String, done: (JSONObject?) -> Unit) {
    val runtime = host
    if (runtime == null || value.length > 8192 || pending.size >= 48) { done(null); return }
    val key = UUID.randomUUID().toString()
    pending[key] = Request(Bundle().apply {
      putString("request", key); putString("action", action); putString("value", value)
      putDouble("expiresAt", (System.currentTimeMillis() + TIMEOUT).toDouble())
    }, done)
    main.postDelayed({ pending.remove(key)?.done?.invoke(null) }, TIMEOUT)
    try {
      val current = runtime.currentReactContext
      if (current == null) runtime.start() else dispatch(current)
    } catch (_: RuntimeException) { pending.remove(key)?.done?.invoke(null) }
  }

  private fun dispatch(context: ReactContext) {
    for ((key, request) in pending.toMap()) {
      if (request.sent) continue
      request.sent = true
      try {
        HeadlessJsTaskContext.getInstance(context).startTask(HeadlessJsTaskConfig("CadenceCar",
          Arguments.fromBundle(request.data), TIMEOUT, true))
      } catch (_: RuntimeException) { pending.remove(key)?.done?.invoke(null) }
    }
  }

  internal fun reply(key: String, raw: String) {
    pending.remove(key)?.done?.invoke(if (raw.length > 900000) null else runCatching { JSONObject(raw) }.getOrNull())
  }

  internal fun publish(raw: String) {
    val item = JSONObject(raw)
    val state = when (item.optString("status")) {
      "playing" -> PlaybackStateCompat.STATE_PLAYING
      "paused" -> PlaybackStateCompat.STATE_PAUSED
      "loading", "buffering" -> PlaybackStateCompat.STATE_BUFFERING
      "error" -> PlaybackStateCompat.STATE_ERROR
      else -> PlaybackStateCompat.STATE_STOPPED
    }
    var actions = PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID or
      PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH or PlaybackStateCompat.ACTION_PREPARE_FROM_MEDIA_ID or PlaybackStateCompat.ACTION_PREPARE_FROM_SEARCH
    if (item.has("id")) actions = actions or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_STOP or PlaybackStateCompat.ACTION_SEEK_TO or PlaybackStateCompat.ACTION_PLAY_PAUSE
    if (item.optBoolean("next")) actions = actions or PlaybackStateCompat.ACTION_SKIP_TO_NEXT
    if (item.optBoolean("previous")) actions = actions or PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
    val position = item.optLong("position", 0L)
    val speed = if (state == PlaybackStateCompat.STATE_PLAYING) item.optDouble("rate",1.0).toFloat() else 0f
    val status = PlaybackStateCompat.Builder().setActions(actions).setState(state, position, speed, SystemClock.elapsedRealtime())
    if (state == PlaybackStateCompat.STATE_ERROR) status.setErrorMessage(PlaybackStateCompat.ERROR_CODE_APP_ERROR, item.optString("error", "Open Cadence on your phone to check your connection."))
    controls.setPlaybackState(status.build())
    val key = listOf("id","title","artist","album","duration","artKey","icon").joinToString("\u0000") { item.optString(it) }
    if (key != metadataKey) {
      metadataKey = key
      val image = art.uri(item.optString("artKey"), CarArtwork.icon(item.optString("icon")), playing = true).toString()
      controls.setMetadata(if (!item.has("id")) null else MediaMetadataCompat.Builder()
        .putString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID, item.optString("id"))
        .putString(MediaMetadataCompat.METADATA_KEY_TITLE, item.optString("title"))
        .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, item.optString("artist"))
        .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, item.optString("album"))
        .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON_URI, image)
        .putString(MediaMetadataCompat.METADATA_KEY_ART_URI, image)
        .putString(MediaMetadataCompat.METADATA_KEY_ALBUM_ART_URI, image)
        .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, item.optLong("duration")).build())
    }
  }

  override fun onDestroy() {
    bound = null
    art.close()
    host?.removeReactInstanceEventListener(ready)
    val requests = pending.values.toList()
    pending.clear()
    requests.forEach { it.done(null) }
    main.removeCallbacksAndMessages(null)
    controls.release()
    super.onDestroy()
  }
}
