package com.cadence.offline

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class QueueJournalModelTest {
  private val scope = OfflineScope("https://cadence.invalid", "server", "principal", "library", "session")
  private val id = "00000000-0000-0000-0000-000000000001"
  private val asset = "00000000-0000-0000-0000-000000000002"
  private fun source(uri: String, kind: String = "remote", mediaKind: String = "music") = JSONObject().put("items", JSONArray().put(JSONObject()
    .put("id", id).put("uri", uri).put("kind", kind).put("mediaKind", mediaKind).put("headers", JSONObject().put("Authorization", "Bearer private"))
    .put("title", "Private title"))).toString()
  @Test fun persistsOnlyScopedIdentifiersAndPlaybackModes() {
    val refs = QueueJournalModel.references(source("https://cadence.invalid/api/mobile/v1/tracks/$id/stream?asset=$asset"), scope, "com.cadence.mobile.offline")
    val state = QueueJournalModel.state(refs, 0, 125.5, 1.5, "all", true, 15.0, 30.0)
    val restored = QueueJournalModel.validateState(JSONObject(state.toString()))
    assertEquals(asset, restored.getJSONArray("items").getJSONObject(0).getString("assetId"))
    for (forbidden in listOf("https:", "Bearer", "private", "uri", "headers", "title", "sleep", "playing")) assertFalse(restored.toString().contains(forbidden))
    assertEquals(125.5, restored.getDouble("positionSeconds"), 0.0)
  }
  @Test fun rejectsCrossOriginAmbiguousQueriesAndForeignProvider() {
    for ((uri, kind) in listOf(
      "https://other.invalid/api/mobile/v1/tracks/$id/stream" to "remote",
      "https://cadence.invalid/api/mobile/v1/tracks/$id/stream?asset=$asset&token=secret" to "remote",
      "https://cadence.invalid/api/mobile/v1/tracks/$id/stream#fragment" to "remote",
      "content://other.offline/media/${"a".repeat(64)}" to "offline",
      "file:///private/file.flac" to "offline")) {
      try { QueueJournalModel.references(source(uri, kind), scope, "com.cadence.mobile.offline"); fail("Invalid source accepted") }
      catch (_: OfflineFailure) {}
    }
  }
  @Test fun offlineAndPodcastReferencesDoNotPersistSources() {
    val offline = QueueJournalModel.references(source("content://com.cadence.mobile.offline/media/${"a".repeat(64)}", "offline"), scope, "com.cadence.mobile.offline")
    assertEquals("a".repeat(64), offline.getJSONObject(0).getString("downloadId"))
    val episode = QueueJournalModel.references(source("https://cadence.invalid/api/mobile/v1/podcasts/episodes/$id/stream", mediaKind = "podcast"), scope, "com.cadence.mobile.offline")
    assertEquals(id, episode.getJSONObject(0).getString("episodeId"))
    assertFalse(offline.toString().contains("content:")); assertFalse(episode.toString().contains("https:"))
  }
  @Test fun catalogDurationSurvivesBothAllowlistsAndBoundsSavedPosition() {
    val raw = JSONObject(source("https://cadence.invalid/api/mobile/v1/tracks/$id/stream?asset=$asset", mediaKind = "audiobook"))
    raw.getJSONArray("items").getJSONObject(0).put("durationMs", 7_245_000)
    val refs = QueueJournalModel.references(raw.toString(), scope, "com.cadence.mobile.offline")
    assertEquals(7_245_000L, QueueJournalModel.validateRefs(refs).getJSONObject(0).getLong("durationMs"))
    assertEquals(7_245_000L, QueueJournalModel.boundPositionMs(refs, 0, 7_245_012))
    assertEquals(1_234L, QueueJournalModel.boundPositionMs(refs, 0, 1_234))
    val state = QueueJournalModel.state(refs, 0, 7245.012, 1.0, "off", false, 15.0, 30.0)
    assertEquals(7245.0, QueueJournalModel.validateState(state).getDouble("positionSeconds"), 0.0)
  }
  @Test fun missingDurationRemainsCompatibleAndInvalidDurationsReject() {
    val legacy = QueueJournalModel.references(source("https://cadence.invalid/api/mobile/v1/tracks/$id/stream"), scope, "com.cadence.mobile.offline")
    assertFalse(QueueJournalModel.validateRefs(legacy).getJSONObject(0).has("durationMs"))
    assertEquals(7_245_012L, QueueJournalModel.boundPositionMs(legacy, 0, 7_245_012))
    for (duration in listOf(-1, 1.5, "7245000", JSONObject.NULL, 31_536_000_001L)) {
      val raw = JSONObject(source("https://cadence.invalid/api/mobile/v1/tracks/$id/stream"))
      raw.getJSONArray("items").getJSONObject(0).put("durationMs", duration)
      try { QueueJournalModel.references(raw.toString(), scope, "com.cadence.mobile.offline"); fail("Invalid duration accepted") }
      catch (_: OfflineFailure) {}
      val stored = JSONArray(legacy.toString()); stored.getJSONObject(0).put("durationMs", duration)
      try { QueueJournalModel.validateRefs(stored); fail("Invalid stored duration accepted") }
      catch (_: OfflineFailure) {}
    }
  }
  @Test fun rssPublisherDurationNeverBoundsDecodedPositionIncludingLegacyRefs() {
    val raw = JSONObject(source("https://cadence.invalid/api/mobile/v1/podcasts/episodes/$id/stream", mediaKind = "podcast"))
    raw.getJSONArray("items").getJSONObject(0).put("durationMs", 2_069_000).put("durationKind", "exact")
    val refs = QueueJournalModel.references(raw.toString(), scope, "com.cadence.mobile.offline")
    assertEquals("estimate", refs.getJSONObject(0).getString("durationKind"))
    assertFalse(refs.getJSONObject(0).has("durationMs"))
    assertEquals(2_080_000L, QueueJournalModel.boundPositionMs(refs, 0, 2_080_000, 2_088_000))
    assertEquals(2_088_000L, QueueJournalModel.boundPositionMs(refs, 0, 2_088_012, 2_088_000))
    assertEquals(2_088_012L, QueueJournalModel.boundPositionMs(refs, 0, 2_088_012, Long.MIN_VALUE + 1))
    assertEquals(31_536_000_000L, QueueJournalModel.boundPositionMs(refs, 0, Long.MAX_VALUE, -1))
    val legacy = JSONArray(refs.toString()); legacy.getJSONObject(0).remove("durationKind")
    legacy.getJSONObject(0).put("durationMs", 2_069_000)
    val restored = QueueJournalModel.validateRefs(legacy)
    assertFalse(restored.getJSONObject(0).has("durationMs"))
    assertEquals(2088.0, QueueJournalModel.state(restored, 0, 2088.0, 1.0, "off", false, 15.0, 30.0).getDouble("positionSeconds"), 0.0)
  }
  @Test fun legacyOfflinePodcastBoundsAreConservativeUntilFreshExactMetadataResolves() {
    val old = JSONArray().put(JSONObject().put("id", id).put("kind", "offline").put("mediaKind", "podcast")
      .put("downloadId", "a".repeat(64)).put("durationMs", 2_069_000))
    val migrated = QueueJournalModel.validateRefs(old)
    assertEquals("estimate", migrated.getJSONObject(0).getString("durationKind"))
    assertFalse(migrated.getJSONObject(0).has("durationMs"))
    old.getJSONObject(0).put("durationKind", "exact")
    val exact = QueueJournalModel.validateRefs(old)
    assertEquals(2_069_000L, QueueJournalModel.boundPositionMs(exact, 0, 2_069_012, 2_069_012))
    old.getJSONObject(0).put("durationKind", "estimate")
    assertFalse(QueueJournalModel.validateRefs(old).getJSONObject(0).has("durationMs"))
  }
}
