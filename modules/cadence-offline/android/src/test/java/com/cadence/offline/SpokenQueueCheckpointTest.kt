package com.cadence.offline

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class SpokenQueueCheckpointTest {
  private val first = "00000000-0000-0000-0000-000000000001"
  private val second = "00000000-0000-0000-0000-000000000002"
  private val third = "00000000-0000-0000-0000-000000000003"
  private val context = SpokenQueueContext(first, "books", third, second, 8, 2, listOf(first, second), third)
  private fun refs() = JSONArray(listOf(first, second).map { JSONObject().put("id", it).put("kind", "track").put("trackId", it).put("mediaKind", "audiobook") })
  private fun rejected(action: () -> Unit) {
    try { action(); fail("Expected invalid scoped checkpoint") } catch (_: OfflineFailure) {}
  }
  @Test fun nativePositionAdvancesWithoutJavascriptAndPausedReadsRemainQuiescent() {
    context.checkQueue(refs())
    val recorder = SpokenQueueCheckpoint(context)
    val start = recorder.capture(0, 1000)
    assertEquals(1, start.getLong("sequence"))
    assertEquals(2, recorder.capture(0, 6500).getLong("sequence"))
    val nextPart = recorder.capture(1, 500)
    assertEquals(second, nextPart.getString("partId")); assertEquals(3, nextPart.getLong("sequence"))
    assertEquals("seek", nextPart.getString("action"))
    assertEquals(nextPart.toString(), recorder.capture(1, 500).toString())
    assertFalse(nextPart.has("completed")); assertFalse(nextPart.has("playing"))
  }
  @Test fun coldReattachmentPreservesBindingLaneAndMonotonicSequence() {
    val firstProcess = SpokenQueueCheckpoint(context)
    firstProcess.capture(0, 1000)
    val saved = firstProcess.capture(0, 7500)
    val restored = SpokenQueueContext.checkpoint(JSONObject(saved.toString()), refs())
    val nextProcess = SpokenQueueCheckpoint(SpokenQueueContext.parse(restored), restored.getLong("sequence"))
    val current = nextProcess.capture(0, 7600)
    assertEquals(3, current.getLong("sequence")); assertEquals(first, current.getString("bindingId"))
    assertEquals(second, current.getString("playbackSessionId"))
    assertEquals(8, current.getLong("baseRevision")); assertEquals(2, current.getLong("epoch"))
  }
  @Test fun anchorUpdatesKeepSequenceAndRejectStaleOrDifferentLane() {
    val recorder = SpokenQueueCheckpoint(context)
    recorder.capture(0, 1234)
    recorder.anchor(context.copy(baseRevision = 9), 0)
    val next = recorder.capture(0, 1234)
    assertEquals(2, next.getLong("sequence")); assertEquals(9, next.getLong("baseRevision"))
    rejected { recorder.anchor(context, 0) }
    rejected { recorder.anchor(context.copy(baseRevision = 10, epoch = 1), 0) }
    rejected { recorder.anchor(context.copy(baseRevision = 10, playbackSessionId = third), 0) }
  }
  @Test fun mismatchedQueueMusicAndMalformedPodcastCannotBind() {
    rejected { context.checkQueue(JSONArray().put(refs().getJSONObject(0))) }
    rejected { context.checkQueue(JSONArray().put(refs().getJSONObject(1)).put(refs().getJSONObject(0))) }
    val music = refs(); music.getJSONObject(0).put("mediaKind", "music")
    rejected { context.checkQueue(music) }
    val podcast = context.copy(kind = "rss", partIds = listOf(first), lastPartId = first)
    rejected { podcast.checkQueue(JSONArray().put(JSONObject().put("id", first).put("mediaKind", "podcast"))) }
  }
  @Test fun serializationRetainsOnlyIdentityAndRejectsUnsafeNumbers() {
    val raw = context.json().put("Authorization", "Bearer no").put("uri", "https://other.invalid").put("title", "private")
    val cleaned = SpokenQueueContext.parse(raw).json().toString()
    for (value in listOf("Bearer", "https:", "private", "Authorization")) assertFalse(cleaned.contains(value))
    rejected { SpokenQueueContext.parse(context.json().put("baseRevision", 1.5)) }
    rejected { SpokenQueueContext.parse(context.json().put("epoch", SpokenQueueContext.MAX_SAFE + 1)) }
    rejected { SpokenQueueContext.parse(context.json().put("partIds", JSONArray(listOf(first, first)))) }
    val checkpoint = SpokenQueueCheckpoint(context).capture(0, 100)
    val state = QueueJournalModel.state(refs(), 0, 0.1, 1.0, "off", false, 15.0, 30.0).put("spoken", checkpoint)
    assertEquals(checkpoint.toString(), QueueJournalModel.validateState(state).getJSONObject("spoken").toString())
  }
  @Test fun catalogBoundsPerPartCheckpointWithoutChangingLaneOrInventingEofProgress() {
    val queue = refs()
    queue.getJSONObject(0).put("durationMs", 7_245_000)
    queue.getJSONObject(1).put("durationMs", 25_000)
    val recorder = SpokenQueueCheckpoint(context, 10)
    val eof = recorder.capture(0, QueueJournalModel.boundPositionMs(queue, 0, 7_245_012))
    assertEquals(7_245_000L, eof.getLong("positionMs")); assertEquals(11L, eof.getLong("sequence"))
    assertEquals(context.json().toString(), SpokenQueueContext.parse(eof).json().toString())
    assertEquals(eof.toString(), recorder.capture(0, QueueJournalModel.boundPositionMs(queue, 0, 7_245_099)).toString())
    val next = recorder.capture(1, QueueJournalModel.boundPositionMs(queue, 1, 25_012))
    assertEquals(second, next.getString("partId")); assertEquals(25_000L, next.getLong("positionMs"))
    assertEquals(12L, next.getLong("sequence")); assertEquals("seek", next.getString("action"))
    assertFalse(next.has("completed"))
  }
}
