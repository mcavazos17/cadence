package expo.modules.audio

/** Pure native sleep state; neither a JavaScript clock nor wall-clock time is trusted.
 * A chapter timer captures one boundary. Backward seeks retain it; explicit item
 * changes cancel it, while reaching/passing it pauses once and clears the timer. */
internal class CadenceSleepState(private val elapsedRealtime: () -> Long) {
  enum class Effect { NONE, CANCEL, PAUSE }
  var mode = "off"
    private set
  var version = 0L
    private set
  var targetIndex: Int? = null
    private set
  var chapterEndMs: Long? = null
    private set
  private var deadlineMs: Long? = null

  fun after(seconds: Double) {
    require(seconds.isFinite() && seconds >= 1 && seconds <= 43_200) { "invalid_sleep_timer" }
    clear()
    mode = "after"
    deadlineMs = Math.addExact(elapsedRealtime(), (seconds * 1000).toLong())
  }

  fun chapter(index: Int, positionMs: Long, durationMs: Long?, endSeconds: Double?) {
    require(index >= 0 && positionMs >= 0) { "invalid_sleep_timer" }
    val end = endSeconds?.let {
      require(it.isFinite() && it > 0 && it <= 604_800) { "invalid_sleep_timer" }
      (it * 1000).toLong().also { value ->
        require(durationMs == null || durationMs <= 0 || value <= durationMs) { "invalid_sleep_timer" }
      }
    }
    clear()
    mode = "chapter"
    targetIndex = index
    chapterEndMs = end
  }

  fun clear() {
    version++
    mode = "off"
    deadlineMs = null
    targetIndex = null
    chapterEndMs = null
  }

  fun remainingMs(): Long? = deadlineMs?.let { (it - elapsedRealtime()).coerceAtLeast(0) }

  fun observe(index: Int, positionMs: Long, ended: Boolean = false, automaticTransition: Boolean = false): Effect {
    val effect = when (mode) {
      "after" -> if (remainingMs() == 0L) Effect.PAUSE else Effect.NONE
      "chapter" -> when {
        index != targetIndex -> if (automaticTransition) Effect.PAUSE else Effect.CANCEL
        ended || chapterEndMs?.let { positionMs >= it } == true -> Effect.PAUSE
        else -> Effect.NONE
      }
      else -> Effect.NONE
    }
    if (effect != Effect.NONE) clear()
    return effect
  }

  fun boundary(version: Long, index: Int): Effect {
    if (this.version != version || mode != "chapter" || targetIndex != index) return Effect.NONE
    clear()
    return Effect.PAUSE
  }

  fun status(): Map<String, Any?> = mapOf(
    "mode" to mode,
    "remainingSeconds" to remainingMs()?.let { it / 1000.0 },
    "targetIndex" to targetIndex,
    "chapterEndSeconds" to chapterEndMs?.let { it / 1000.0 }
  )
}
