package com.cadence.offline

import org.junit.Assert.*
import org.junit.Test

class OfflineProtocolTest {
  private val track = "00000000-0000-0000-0000-000000000001"
  private val asset = "00000000-0000-0000-0000-000000000002"
  private val scope = OfflineScope("https://music.example.test", "server", "owner", "library", "session-a")
  private fun denied(code: String, action: () -> Unit) {
    try { action(); fail("Expected rejection") } catch (failure: OfflineFailure) { assertEquals(code, failure.reason) }
  }
  @Test fun identitiesAndAssetsAreIsolatedButEnrollmentIsNotAContentIdentity() {
    val id = OfflineProtocol.id(scope, track, asset)
    assertEquals(id, OfflineProtocol.id(scope.copy(sessionId = "session-b"), track, asset))
    for (other in listOf(scope.copy(origin = "https://other.test"), scope.copy(serverId = "other"),
      scope.copy(principalId = "other"), scope.copy(libraryId = "other"))) assertNotEquals(id, OfflineProtocol.id(other, track, asset))
    assertNotEquals(id, OfflineProtocol.id(scope, asset, track))
  }
  @Test fun urlsCannotInjectOriginsQueriesCredentialsOrTraversal() {
    for (origin in listOf("http://music.test", "https://user:password@music.test", "https://music.test/path", "https://music.test?key=value")) {
      denied("invalid_source") { scope.copy(origin = origin) }
    }
    denied("invalid_source") { OfflineProtocol.streamUrl(scope, "../tracks", asset) }
    denied("invalid_source") { OfflineProtocol.streamUrl(scope, track, "$asset&secret=x") }
    assertEquals("https://music.example.test/api/mobile/v1/tracks/$track/stream?asset=$asset", OfflineProtocol.streamUrl(scope, track, asset))
  }
  @Test fun headersRequireOriginalBoundedBytesAndStrongValidator() {
    assertEquals(OfflineVersion(120, "\"version-a\""), OfflineProtocol.version(200, mapOf("content-length" to "120", "etag" to "\"version-a\"")))
    for (tag in listOf("W/\"a\"", "*", "a", "\"a\r\nb\"")) denied("server_response") {
      OfflineProtocol.version(200, mapOf("content-length" to "120", "etag" to tag))
    }
    denied("redirect_rejected") { OfflineProtocol.version(302, emptyMap()) }
    denied("server_response") { OfflineProtocol.version(200, mapOf("content-length" to "120", "etag" to "\"a\"", "content-encoding" to "gzip")) }
  }
  @Test fun resumedChunksRejectWrongOffsetsVersionsTruncationAndIgnoredRanges() {
    val v = OfflineVersion(120, "\"a\"")
    val headers = mapOf("content-range" to "bytes 40-79/120", "content-length" to "40", "etag" to v.etag)
    OfflineProtocol.checkRange(206, headers, v, 40, 79)
    denied("asset_changed") { OfflineProtocol.checkRange(206, headers + ("etag" to "\"b\""), v, 40, 79) }
    denied("server_response") { OfflineProtocol.checkRange(200, headers, v, 40, 79) }
    denied("server_response") { OfflineProtocol.checkRange(206, headers + ("content-range" to "bytes 0-39/120"), v, 40, 79) }
    denied("server_response") { OfflineProtocol.checkRange(206, headers + ("content-length" to "39"), v, 40, 79) }
  }
  @Test fun crashRecoveryDiscardsUncommittedTailAndRestartsTruncatedPartial() {
    assertEquals(40, OfflineProtocol.recoverOffset(40, 79, 120))
    assertEquals(0, OfflineProtocol.recoverOffset(40, 20, 120))
    denied("storage") { OfflineProtocol.recoverOffset(121, 121, 120) }
  }
  @Test fun quotaReservationsCannotOverflowOrConsumeSafetyReserve() {
    OfflineProtocol.reserve(0, 100, 200, OfflineProtocol.FREE_RESERVE_BYTES + 100)
    denied("storage_limit") { OfflineProtocol.reserve(150, 100, 200, Long.MAX_VALUE) }
    denied("storage_limit") { OfflineProtocol.reserve(0, 100, 200, OfflineProtocol.FREE_RESERVE_BYTES + 99) }
    denied("storage_limit") { OfflineProtocol.reserve(Long.MAX_VALUE - 1, 100, Long.MAX_VALUE, Long.MAX_VALUE) }
  }
  @Test fun episodeTransportHasItsOwnNamespaceAndChecksAuthoritativeDigest() {
    assertEquals("https://music.example.test/api/mobile/v1/podcasts/episodes/$track/stream", OfflineProtocol.streamUrl(scope, track, track, "episode"))
    assertNotEquals(OfflineProtocol.id(scope, track, track), OfflineProtocol.id(scope, track, track, "episode"))
    denied("invalid_source") { OfflineProtocol.streamUrl(scope, track, asset, "episode") }
    OfflineProtocol.verifyDigest("A".repeat(64), "a".repeat(64))
    denied("corrupt") { OfflineProtocol.verifyDigest("a".repeat(64), "b".repeat(64)) }
  }
}
