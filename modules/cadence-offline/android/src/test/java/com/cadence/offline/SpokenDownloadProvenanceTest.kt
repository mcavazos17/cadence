package com.cadence.offline

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class SpokenDownloadProvenanceTest {
  private val track = "00000000-0000-0000-0000-000000000001"
  private val asset = "00000000-0000-0000-0000-000000000002"
  private val book = "00000000-0000-0000-0000-000000000003"
  private fun failure(reason: String, action: () -> Unit) {
    try { action(); fail("Expected strict provenance rejection") } catch (error: OfflineFailure) { assertEquals(reason, error.reason) }
  }
  @Test fun legacyBooksRemainPlayableWithoutInventingBookIdentity() {
    assertNull(SpokenDownloadProvenance.from(null, "track", "audiobook", track, asset))
    assertEquals(asset, SpokenDownloadProvenance.logicalId("track", "audiobook", track, asset))
    assertEquals(track, SpokenDownloadProvenance.logicalId("track", "music", track, asset))
  }
  @Test fun legacyImportedAndRssEpisodesUseExactOnePartIdentities() {
    assertEquals(SpokenDownloadProvenance("episodes", asset, asset), SpokenDownloadProvenance.from(null, "track", "podcast", track, asset))
    assertEquals(SpokenDownloadProvenance("rss", track, track), SpokenDownloadProvenance.from(JSONObject.NULL, "episode", "podcast", track, track))
    failure("invalid_source") { SpokenDownloadProvenance.from(null, "episode", "podcast", track, asset) }
  }
  @Test fun metadataBackfillPreservesKnownRelationshipAndRejectsConflicts() {
    val value = SpokenDownloadProvenance("books", book, asset)
    assertEquals(value, SpokenDownloadProvenance.merge(null, value))
    assertEquals(value, SpokenDownloadProvenance.merge(value, null))
    assertEquals(value, SpokenDownloadProvenance.merge(value, value))
    failure("provenance_conflict") { SpokenDownloadProvenance.merge(value, value.copy(entityId = track)) }
    failure("provenance_conflict") { SpokenDownloadProvenance.merge(value, value.copy(lastPartId = track)) }
  }
  @Test fun callerMetadataCannotAttachUnknownFieldsOrWrongSourceKind() {
    val raw = SpokenDownloadProvenance("books", book, asset).json().put("uri", "https://other.invalid").put("Authorization", "Bearer no")
    val value = SpokenDownloadProvenance.from(raw, "track", "audiobook", track, asset)!!
    assertFalse(value.json().toString().contains("https:")); assertFalse(value.json().toString().contains("Bearer"))
    failure("invalid_source") { SpokenDownloadProvenance.from(raw, "track", "music", track, asset) }
    failure("invalid_source") { SpokenDownloadProvenance.from(SpokenDownloadProvenance("rss", track, track).json(), "track", "podcast", track, asset) }
    failure("invalid_source") { SpokenDownloadProvenance.from(raw.put("lastPartId", "../asset"), "track", "audiobook", track, asset) }
  }
  @Test fun legacyDownloadSourceIdentityDeterminesWhetherDurationIsEstimated() {
    val scope = OfflineScope("https://cadence.invalid", "server", "principal", "library", "session")
    val job = DownloadJob("a".repeat(64), track, scope, track, track, "Episode", null, null, 2069.0,
      resourceKind = "episode", mediaKind = "podcast")
    val legacy = job.json()
    assertFalse(legacy.has("durationKind"))
    assertEquals("estimate", DownloadJob.parse(legacy).durationKind)
    val imported = job.copy(resourceKind = "track", assetId = asset)
    assertEquals("exact", DownloadJob.parse(imported.json()).durationKind)
    assertEquals("exact", DownloadJob.parse(imported.copy(mediaKind = "audiobook").json()).durationKind)
  }
}
