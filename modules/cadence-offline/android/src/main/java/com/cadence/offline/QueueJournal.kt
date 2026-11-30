package com.cadence.offline

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.system.Os
import android.system.OsConstants
import android.util.AtomicFile
import androidx.media3.common.Player
import expo.modules.audio.AudioPlaylist
import expo.modules.audio.CadenceNativeSession
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

/** One observer of the existing native player; never creates a player or refreshes credentials. */
internal class QueueJournal private constructor(private val context: Context) {
  private val main = Handler(Looper.getMainLooper())
  private val io = Executors.newSingleThreadExecutor()
  private val epoch = AtomicLong()
  private val file = AtomicFile(File(context.noBackupFilesDir, "cadence-queue-v1.json"))
  private val broker = CadenceNativeSession.get(context)
  private data class Binding(val playlist: AudioPlaylist, val scope: OfflineScope, val refs: JSONArray,
    val generation: Long, val listener: Player.Listener, var spoken: SpokenQueueCheckpoint? = null)
  private data class PendingSpoken(val playlist: AudioPlaylist, val context: SpokenQueueContext, val sequenceFloor: Long)
  private var binding: Binding? = null // main looper only
  private var pendingSpoken: PendingSpoken? = null // main looper only
  @Volatile private var pending: AudioPlaylist? = null
  private val tick = object : Runnable {
    override fun run() { binding?.let(::capture); if (binding != null) main.postDelayed(this, 5000) }
  }
  companion object {
    @Volatile private var instance: QueueJournal? = null
    fun get(context: Context): QueueJournal = instance ?: synchronized(this) {
      instance ?: QueueJournal(context.applicationContext).also { instance = it }
    }
  }
  private fun currentScope(): OfflineScope? = (nativeValue(broker.currentDownloadScope()) as? JSONObject)?.let(::parseScope)
  private fun check(scope: OfflineScope) { nativeValue(broker.checkDownloadScope(scopeJson(scope).toString())) }
  private fun syncDirectory() {
    val descriptor = Os.open(context.noBackupFilesDir.path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW, 0)
    try { Os.fsync(descriptor) } finally { Os.close(descriptor) }
  }
  fun attach(playlist: AudioPlaylist, raw: String) {
    val generation = epoch.incrementAndGet()
    pending = playlist
    main.post { unbind() }
    io.execute {
      try {
        val scope = currentScope() ?: return@execute
        val refs = QueueJournalModel.references(raw, scope, "${context.packageName}.offline")
        check(scope)
        main.post {
          if (epoch.get() != generation) return@post
          try {
            check(scope)
            if (playlist.ref.mediaItemCount != refs.length()) return@post
            val listener = object : Player.Listener {
              override fun onEvents(player: Player, events: Player.Events) { binding?.takeIf { it.generation == generation }?.let(::capture) }
            }
            val next = Binding(playlist, scope, refs, generation, listener)
            pendingSpoken?.takeIf { it.playlist === playlist }?.let {
              it.context.checkQueue(refs); next.spoken = SpokenQueueCheckpoint(it.context, it.sequenceFloor)
            }
            pendingSpoken = null
            binding = next; playlist.ref.addListener(listener); capture(next)
            main.removeCallbacks(tick); main.postDelayed(tick, 5000)
          } catch (_: Exception) { /* A released/replaced queue cannot become the journal owner. */ }
        }
      } catch (_: Exception) { /* Unsupported or signed-out sources are never persisted. */ }
    }
  }
  private fun unbind() {
    main.removeCallbacks(tick)
    binding?.let { try { it.playlist.ref.removeListener(it.listener) } catch (_: Exception) {} }
    binding = null
  }
  fun detach(playlist: AudioPlaylist) {
    // Called synchronously on the player's main looper before the driver destroys it.
    val action = {
      val value = binding?.takeIf { it.playlist === playlist }
      if (value != null) { capture(value); unbind() }
      else if (pending === playlist) epoch.incrementAndGet()
      if (pending === playlist) pending = null
      if (pendingSpoken?.playlist === playlist) pendingSpoken = null
      Unit
    }
    if (Looper.myLooper() == Looper.getMainLooper()) action() else main.post(action)
  }
  /** Main-looper only. An async attach may still be loading scope; retain only this exact playlist. */
  fun setSpoken(playlist: AudioPlaylist, raw: String?): Boolean {
    if (pending !== playlist && binding?.playlist !== playlist) return false
    val value = binding?.takeIf { it.playlist === playlist }
    if (raw == null) {
      if (pendingSpoken?.playlist === playlist) pendingSpoken = null
      value?.let { it.spoken = null; capture(it) }
      return true
    }
    if (raw.length > 16384) throw OfflineFailure("invalid_source")
    val parsed = JSONObject(raw)
    val context = SpokenQueueContext.parse(parsed)
    val floor = SpokenQueueContext.integer(parsed, "sequenceFloor")
    if (value == null) { pendingSpoken = PendingSpoken(playlist, context, floor); return true }
    check(value.scope); context.checkQueue(value.refs)
    if (value.spoken?.context?.bindingId == context.bindingId) value.spoken!!.anchor(context, floor)
    else value.spoken = SpokenQueueCheckpoint(context, floor)
    capture(value)
    return true
  }
  /** Caller is on the main queue; enqueue a fresh native snapshot before the serialized IO read. */
  fun checkpointNow() { binding?.let(::capture) }
  private fun capture(value: Binding) {
    try {
      if (epoch.get() != value.generation) return
      check(value.scope)
      val player = value.playlist.ref
      if (player.mediaItemCount != value.refs.length()) return
      val index = player.currentMediaItemIndex
      val positionMs = QueueJournalModel.boundPositionMs(value.refs, index, player.currentPosition, player.duration)
      val state = QueueJournalModel.state(value.refs, index, positionMs / 1000.0,
        player.playbackParameters.speed.toDouble(), when (player.repeatMode) { Player.REPEAT_MODE_ONE -> "one"; Player.REPEAT_MODE_ALL -> "all"; else -> "off" },
        player.shuffleModeEnabled, player.seekBackIncrement / 1000.0, player.seekForwardIncrement / 1000.0)
      value.spoken?.capture(index, positionMs)?.let { state.put("spoken", it) }
      val bytes = JSONObject().put("version", 1).put("scope", scopeJson(value.scope)).put("state", state).toString().toByteArray(Charsets.UTF_8)
      io.execute {
        if (epoch.get() != value.generation) return@execute
        try {
          check(value.scope)
          val output = file.startWrite()
          try {
            output.write(bytes); output.fd.sync()
            if (epoch.get() != value.generation) { file.failWrite(output); return@execute }
            check(value.scope); file.finishWrite(output); syncDirectory()
          } catch (failure: Exception) { file.failWrite(output); throw failure }
        } catch (_: Exception) { /* Playback continues; a partial journal never replaces the prior commit. */ }
      }
    } catch (_: Exception) { /* Invalid/cleared scope stops observation without persisting new state. */ }
  }
  fun read(): JSONObject? = io.submit<JSONObject?> {
    val scope = currentScope()
    if (scope == null) { file.delete(); syncDirectory(); return@submit null }
    try {
      val bytes = file.openRead().use { input ->
        val output = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(4096)
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          if (output.size() + count > 65536) throw OfflineFailure("storage")
          output.write(buffer, 0, count)
        }
        output.toByteArray()
      }
      val value = JSONObject(String(bytes, Charsets.UTF_8))
      val previous = parseScope(value.getJSONObject("scope"))
      if (value.getInt("version") != 1 || previous != scope) { file.delete(); syncDirectory(); return@submit null }
      check(scope)
      QueueJournalModel.validateState(value.getJSONObject("state"))
    } catch (_: java.io.FileNotFoundException) { null }
    catch (_: Exception) { file.delete(); syncDirectory(); null }
  }.get()
  fun clear() {
    epoch.incrementAndGet()
    pending = null
    main.post { pendingSpoken = null; unbind() }
    io.submit { file.delete(); syncDirectory() }.get()
  }
}
