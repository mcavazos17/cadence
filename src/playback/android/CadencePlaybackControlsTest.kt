package expo.modules.audio

import android.os.Handler
import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.PlayerMessage
import io.mockk.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.BeforeClass
import org.junit.AfterClass

@UnstableApi
class CadencePlaybackControlsTest {
  companion object {
    @JvmStatic @BeforeClass fun androidStaticFixture() {
      // Local JVM Android stubs intentionally have no Build.MANUFACTURER/model.
      // ExoPlayer's static defaults ask this unrelated platform question at load.
      check(PlaybackParameters.DEFAULT.speed == 1f)
      mockkStatic(Util::class)
      every { Util.isRunningOnEmulator() } returns false
    }
    @JvmStatic @AfterClass fun releaseAndroidStaticFixture() { unmockkStatic(Util::class) }
  }
  @Test fun elapsedSleepUsesMonotonicDeadlineAcrossPauseBufferingAndItemChanges() {
    var now = 100_000L
    val timer = CadenceSleepState { now }
    timer.after(60.0)
    now += 30_000
    assertEquals(30_000L, timer.remainingMs())
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(9, 0))
    now += 29_999
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(9, 0, ended = true))
    now += 1
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.observe(10, 0))
    assertEquals("off", timer.mode)
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(10, 1000))
  }

  @Test fun chapterInsideOneFileStopsAtCapturedBoundaryAfterBackwardSeek() {
    val timer = CadenceSleepState { 0 }
    timer.chapter(0, 45_000, 300_000, 120.0)
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(0, 10_000))
    assertEquals(120_000L, timer.chapterEndMs)
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(0, 119_999))
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.observe(0, 120_000))
    assertEquals("off", timer.mode)
  }

  @Test fun seekingPastChapterBoundaryPausesImmediatelyAndOnlyOnce() {
    val timer = CadenceSleepState { 0 }
    timer.chapter(2, 30_000, 300_000, 60.0)
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.observe(2, 90_000))
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(2, 90_001))
  }

  @Test fun explicitItemChangeCancelsChapterWithoutPausingUnrelatedItem() {
    val timer = CadenceSleepState { 0 }
    timer.chapter(2, 30_000, 300_000, 60.0)
    val original = timer.version
    assertEquals(CadenceSleepState.Effect.CANCEL, timer.observe(3, 0))
    assertEquals(CadenceSleepState.Effect.NONE, timer.boundary(original, 2))
    assertEquals("off", timer.mode)
  }

  @Test fun automaticItemTransitionAndEndOfMediaPauseBeforeContinuingQueue() {
    val timer = CadenceSleepState { 0 }
    timer.chapter(2, 30_000, null, null)
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.observe(3, 0, automaticTransition = true))
    timer.chapter(3, 0, 60_000, null)
    assertEquals(CadenceSleepState.Effect.NONE, timer.observe(3, 59_999))
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.observe(3, 60_000, ended = true))
  }

  @Test fun staleNativeMessageCannotStopReplacementTimerOrItem() {
    var now = 1_000L
    val timer = CadenceSleepState { now }
    timer.chapter(0, 10_000, 120_000, 60.0)
    val old = timer.version
    timer.after(10.0)
    assertEquals(CadenceSleepState.Effect.NONE, timer.boundary(old, 0))
    now += 10_000
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.observe(0, 20_000))
    timer.chapter(1, 0, 60_000, 30.0)
    assertEquals(CadenceSleepState.Effect.NONE, timer.boundary(timer.version, 0))
    assertEquals(CadenceSleepState.Effect.PAUSE, timer.boundary(timer.version, 1))
  }

  @Test fun clearingForLogoutOrQueueReplacementInvalidatesEveryAlarm() {
    val timer = CadenceSleepState { Long.MAX_VALUE - 60_000 }
    timer.chapter(0, 0, 60_000, 30.0)
    val armed = timer.version
    timer.clear()
    assertEquals(CadenceSleepState.Effect.NONE, timer.boundary(armed, 0))
    assertNull(timer.remainingMs())
    assertNull(timer.targetIndex)
    assertNull(timer.chapterEndMs)
  }

  @Test fun invalidInputsDoNotReplaceAnAlreadyArmedTimer() {
    val timer = CadenceSleepState { 0 }
    timer.after(60.0)
    val version = timer.version
    for (value in listOf(Double.NaN, Double.POSITIVE_INFINITY, 0.0, -1.0, 43_201.0)) {
      try { timer.after(value); fail("Expected invalid timer") } catch (_: IllegalArgumentException) { }
      assertEquals(version, timer.version)
    }
    for (value in listOf(Double.NaN, 0.0, 121.0, 604_801.0)) {
      try { timer.chapter(0, 10_000, 120_000, value); fail("Expected invalid chapter") } catch (_: IllegalArgumentException) { }
      assertEquals(version, timer.version)
    }
    assertEquals(60_000L, timer.remainingMs())
  }

  @Test fun nativeDeadlineHandlerRunsWithoutJSAndStaleCallbackCannotPauseReplacement() {
    val fixture = NativeFixture()
    fixture.controls.setSleep("after", 2.0, null)
    val old = fixture.scheduled!!
    fixture.controls.setSleep("after", 5.0, null)
    fixture.now = 2_000
    old.run()
    assertEquals(0, fixture.pauses)
    fixture.now = 5_000
    fixture.scheduled!!.run()
    assertEquals(1, fixture.pauses)
    assertEquals("off", (fixture.controls.status()["sleep"] as Map<*, *>)["mode"])
    fixture.controls.close()
    verify { fixture.player.removeListener(any()) }
  }

  @Test fun nativeChapterMessageUsesSamePlayerAndRetainsSessionThroughPause() {
    val fixture = NativeFixture()
    fixture.controls.setSleep("chapter", null, 60.0)
    verify { fixture.message.setPosition(0, 60_000) }
    verify { fixture.message.setLooper(fixture.looper) }
    assertTrue(fixture.pauseAtEnd)
    fixture.target!!.handleMessage(0, null)
    assertEquals(1, fixture.pauses)
    assertFalse(fixture.pauseAtEnd)
    verify(exactly = 0) { fixture.player.release() }
    fixture.controls.close()
  }

  @Test fun changedItemCancelsNativeChapterMessageAndQueueClearCancelsDeadline() {
    val fixture = NativeFixture()
    fixture.controls.setSleep("chapter", null, 60.0)
    val oldTarget = fixture.target!!
    fixture.index = 1
    fixture.listener!!.onMediaItemTransition(null, Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)
    oldTarget.handleMessage(0, null)
    assertEquals(0, fixture.pauses)
    assertFalse(fixture.pauseAtEnd)
    verify { fixture.message.cancel() }
    fixture.controls.setSleep("after", 5.0, null)
    val task = fixture.scheduled!!
    fixture.controls.clearSleep()
    fixture.now = 60_000
    task.run()
    assertEquals(0, fixture.pauses)
    fixture.controls.close()
  }

  @Test fun nativeSkipIsClampedAndPausesWhenCrossingSelectedBoundary() {
    val fixture = NativeFixture()
    fixture.position = 290_000
    fixture.controls.setSkips(10.0, 45.0)
    fixture.controls.setSleep("chapter", null, 295.0)
    fixture.controls.skip(true)
    verify { fixture.player.seekTo(300_000) }
    verify { fixture.player.setSeekBackIncrementMs(10_000) }
    verify { fixture.player.setSeekForwardIncrementMs(45_000) }
    assertEquals(1, fixture.pauses)
    fixture.controls.setRate(1.5)
    assertEquals(listOf(1.5f), fixture.rates)
    fixture.controls.setRepeat("one")
    fixture.controls.setShuffle(true)
    verify { fixture.player.repeatMode = Player.REPEAT_MODE_ONE }
    verify { fixture.player.shuffleModeEnabled = true }
    fixture.controls.close()
  }

  @Test fun boundaryAlreadyReachedDuringBridgeDelayPausesImmediately() {
    val fixture = NativeFixture()
    fixture.position = 60_100
    fixture.controls.setSleep("chapter", null, 60.0)
    assertEquals(1, fixture.pauses)
    verify(exactly = 0) { fixture.player.createMessage(any()) }
    fixture.controls.close()
  }

  private class NativeFixture {
    val player = mockk<ExoPlayer>(relaxed = true)
    val handler = mockk<Handler>(relaxed = true)
    val looper = mockk<Looper>(relaxed = true)
    val message = mockk<PlayerMessage>(relaxed = true)
    var scheduled: Runnable? = null
    var target: PlayerMessage.Target? = null
    var listener: Player.Listener? = null
    var now = 0L
    var index = 0
    var position = 10_000L
    var pauseAtEnd = false
    var pauses = 0
    val rates = mutableListOf<Float>()
    val controls: CadencePlaybackControls
    init {
      every { player.applicationLooper } returns looper
      every { player.currentMediaItemIndex } answers { index }
      every { player.currentPosition } answers { position }
      every { player.duration } returns 300_000
      every { player.mediaItemCount } returns 3
      every { player.playbackParameters } returns PlaybackParameters.DEFAULT
      every { player.pauseAtEndOfMediaItems } answers { pauseAtEnd }
      every { player.pauseAtEndOfMediaItems = any() } answers { pauseAtEnd = firstArg() }
      every { player.addListener(any()) } answers { listener = firstArg() }
      every { player.createMessage(any()) } answers { target = firstArg(); message }
      every { message.setLooper(any()) } returns message
      every { message.setPosition(any<Int>(), any()) } returns message
      every { message.setDeleteAfterDelivery(any()) } returns message
      every { message.send() } returns message
      every { handler.postDelayed(any(), any<Long>()) } answers { scheduled = firstArg(); true }
      controls = CadencePlaybackControls(player, {}, { pauses++ }, { rates.add(it) }, handler) { now }
    }
  }
}
