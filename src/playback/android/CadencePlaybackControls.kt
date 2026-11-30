package expo.modules.audio

import android.os.Handler
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.PlayerMessage

/** Attached to the existing AudioPlaylist/ExoPlayer. All calls and callbacks run
 * on the player's application looper, including while React Native is suspended. */
@UnstableApi
internal class CadencePlaybackControls(
  private val player: ExoPlayer,
  private val changed: () -> Unit,
  private val pause: () -> Unit,
  private val rate: (Float) -> Unit,
  private val handler: Handler = Handler(player.applicationLooper),
  elapsedRealtime: () -> Long = SystemClock::elapsedRealtime
) {
  private val sleep = CadenceSleepState(elapsedRealtime)
  private var message: PlayerMessage? = null
  private var deadlineTask: Runnable? = null
  private var savedPauseAtEnd: Boolean? = null
  private var closed = false
  var skipBackwardSeconds = 15.0
    private set
  var skipForwardSeconds = 30.0
    private set

  private val listener = object : Player.Listener {
    override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
      evaluate(automaticTransition = reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION)
    }

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      evaluate(ended = reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT,
        automaticTransition = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT)
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      evaluate(ended = reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM)
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      evaluate(ended = playbackState == Player.STATE_ENDED)
    }

    override fun onRepeatModeChanged(repeatMode: Int) { if (!closed) changed() }
    override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) { if (!closed) changed() }
  }

  init { player.addListener(listener) }

  fun setRate(value: Double) {
    require(value.isFinite() && value >= 0.5 && value <= 2) { "invalid_playback_rate" }
    rate(value.toFloat())
    changed()
  }

  fun setSkips(backward: Double, forward: Double) {
    require(listOf(backward, forward).all { it.isFinite() && it >= 5 && it <= 120 && it % 1.0 == 0.0 }) { "invalid_skip_interval" }
    skipBackwardSeconds = backward
    skipForwardSeconds = forward
    player.setSeekBackIncrementMs((backward * 1000).toLong())
    player.setSeekForwardIncrementMs((forward * 1000).toLong())
    changed()
  }

  fun skip(forward: Boolean) {
    val delta = ((if (forward) skipForwardSeconds else -skipBackwardSeconds) * 1000).toLong()
    var target = (player.currentPosition + delta).coerceAtLeast(0)
    if (player.duration != C.TIME_UNSET && player.duration >= 0) target = target.coerceAtMost(player.duration)
    player.seekTo(target)
    // ExoPlayer reports the seek asynchronously; enforce a captured boundary now.
    apply(sleep.observe(player.currentMediaItemIndex, target))
  }

  fun setRepeat(value: String) {
    player.repeatMode = when (value) {
      "off" -> Player.REPEAT_MODE_OFF
      "one" -> Player.REPEAT_MODE_ONE
      "all" -> Player.REPEAT_MODE_ALL
      else -> throw IllegalArgumentException("invalid_repeat_mode")
    }
    changed()
  }

  fun setShuffle(enabled: Boolean) { player.shuffleModeEnabled = enabled; changed() }

  fun setSleep(mode: String, seconds: Double?, chapterEndSeconds: Double?) {
    check(!closed) { "playback_controls_closed" }
    when (mode) {
      "off" -> sleep.clear()
      "after" -> sleep.after(requireNotNull(seconds) { "invalid_sleep_timer" })
      "chapter" -> {
        require(player.mediaItemCount > 0) { "invalid_sleep_timer" }
        sleep.chapter(player.currentMediaItemIndex, player.currentPosition,
          player.duration.takeUnless { it == C.TIME_UNSET }, chapterEndSeconds)
      }
      else -> throw IllegalArgumentException("invalid_sleep_timer")
    }
    clearAlarms()
    // The native position can pass the selected boundary between JS rendering
    // and this command. Apply it immediately instead of arming a past message.
    evaluate()
    when (sleep.mode) {
      "after" -> scheduleDeadline()
      "chapter" -> {
        savedPauseAtEnd = player.pauseAtEndOfMediaItems
        player.pauseAtEndOfMediaItems = true
        val armedVersion = sleep.version
        val index = sleep.targetIndex!!
        message = player.createMessage { _, _ ->
          if (!closed) apply(sleep.boundary(armedVersion, player.currentMediaItemIndex))
        }.setLooper(player.applicationLooper)
          .setPosition(index, sleep.chapterEndMs ?: C.TIME_END_OF_SOURCE)
          .setDeleteAfterDelivery(true)
          .send()
      }
    }
    changed()
  }

  fun status(): Map<String, Any?> = mapOf(
    "rate" to player.playbackParameters.speed,
    "skipBackwardSeconds" to skipBackwardSeconds,
    "skipForwardSeconds" to skipForwardSeconds,
    "repeat" to when (player.repeatMode) { Player.REPEAT_MODE_ONE -> "one"; Player.REPEAT_MODE_ALL -> "all"; else -> "off" },
    "shuffle" to player.shuffleModeEnabled,
    "sleep" to sleep.status()
  )

  /** Clear queue/destroy must call this before dropping sources. */
  fun clearSleep() { sleep.clear(); clearAlarms(); if (!closed) changed() }

  fun close() {
    if (closed) return
    closed = true
    sleep.clear()
    clearAlarms()
    player.removeListener(listener)
  }

  private fun evaluate(ended: Boolean = false, automaticTransition: Boolean = false) {
    if (!closed) apply(sleep.observe(player.currentMediaItemIndex, player.currentPosition, ended, automaticTransition))
  }

  private fun apply(effect: CadenceSleepState.Effect) {
    if (effect == CadenceSleepState.Effect.NONE) return
    clearAlarms()
    if (effect == CadenceSleepState.Effect.PAUSE) pause()
    changed()
  }

  private fun scheduleDeadline() {
    val armedVersion = sleep.version
    val remaining = sleep.remainingMs() ?: return
    val runnable = Runnable {
      deadlineTask = null
      if (closed || armedVersion != sleep.version) return@Runnable
      evaluate()
      if (sleep.mode == "after") { changed(); scheduleDeadline() }
    }
    deadlineTask = runnable
    handler.postDelayed(runnable, remaining.coerceIn(1, 1000))
  }

  private fun clearAlarms() {
    message?.cancel(); message = null
    deadlineTask?.let { handler.removeCallbacks(it) }; deadlineTask = null
    savedPauseAtEnd?.let { player.pauseAtEndOfMediaItems = it }; savedPauseAtEnd = null
  }
}
