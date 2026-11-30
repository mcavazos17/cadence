package com.cadence.offline

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit

/** Real loopback TLS, HTTP headers and filesystem bytes; no Android runtime is simulated. */
class OfflineTransportTest {
  private val track = "00000000-0000-0000-0000-000000000001"
  private val asset = "00000000-0000-0000-0000-000000000002"
  private fun withServer(action: (MockWebServer, ((String?) -> String) -> OfflineTransport) -> Unit) {
    val certificate = HeldCertificate.Builder().commonName("localhost").addSubjectAlternativeName("localhost").build()
    val tls = HandshakeCertificates.Builder().heldCertificate(certificate).build()
    val trust = HandshakeCertificates.Builder().addTrustedCertificate(certificate.certificate).build()
    val server = MockWebServer().apply { useHttps(tls.sslSocketFactory(), false); start() }
    val scope = OfflineScope(server.url("/").newBuilder().host("localhost").build().toString().removeSuffix("/"), "server", "principal", "library", "session")
    val sockets = trust.sslSocketFactory()
    try {
      action(server) { authorize -> OfflineTransport(scope, track, asset, "track", authorize,
        configureClient = { sslSocketFactory(sockets, trust.trustManager) }) }
    } finally { server.shutdown() }
  }
  private fun fixture(action: (MockWebServer, OfflineTransport, MutableList<String?>) -> Unit) = withServer { server, transport ->
    val calls = mutableListOf<String?>()
    action(server, transport { rejected -> calls.add(rejected); if (rejected == null) "first-token" else "renewed-token" }, calls)
  }
  @Test fun separateJobsReuseOneTlsConnectionWithTheirOwnAuthorization() = withServer { server, transport ->
    repeat(8) { index ->
      server.enqueue(identity(byteArrayOf(1, 2, 3)))
      transport { "fixture-job-$index" }.identity()
      val request = server.takeRequest(1, TimeUnit.SECONDS)!!
      assertEquals(index, request.sequenceNumber)
      assertEquals("Bearer fixture-job-$index", request.getHeader("Authorization"))
    }
  }
  private fun json(value: JSONObject) = MockResponse().setHeader("Content-Type", "application/json").setBody(value.toString())
  private fun capability(enabled: Boolean) = json(JSONObject().put("apiVersion", 1).put("serverId", "server")
    .put("capabilities", if (enabled) listOf("managed-downloads") else emptyList<String>()))
  private fun identity(bytes: ByteArray, etag: String = "\"original\"") = json(JSONObject().put("trackId", track).put("assetId", asset)
    .put("byteLength", bytes.size).put("sha256", digest(bytes).uppercase()).put("eTag", etag))
  private fun range(bytes: ByteArray, start: Int, end: Int, etag: String = "\"original\"") = MockResponse().setResponseCode(206)
    .setHeader("ETag", etag).setHeader("Content-Range", "bytes $start-$end/${bytes.size}")
    .setBody(Buffer().write(bytes.copyOfRange(start, end + 1)))
  private fun denied(reason: String, action: () -> Unit) {
    try { action(); fail("Expected a bounded failure") } catch (failure: OfflineFailure) { assertEquals(reason, failure.reason) }
  }
  @Test fun permissionOffDoesNotAuthorizeOrRequestMedia() = fixture { server, transport, access ->
    server.enqueue(capability(false))
    denied("downloads_disabled") { transport.permission() }
    assertTrue(access.isEmpty())
    val request = server.takeRequest(1, TimeUnit.SECONDS)!!
    assertEquals("/api/mobile/v1/capabilities", request.path); assertNull(request.getHeader("Authorization"))
    assertEquals(1, server.requestCount)
  }
  @Test fun verifiedRangesResumeAfterUncommittedTailAndMatchServerDigest() = fixture { server, transport, _ ->
    val bytes = ByteArray(150000) { (it % 251).toByte() }
    server.enqueue(capability(true)); server.enqueue(identity(bytes))
    server.enqueue(MockResponse().setHeader("ETag", "\"original\"").setHeader("Content-Length", bytes.size))
    server.enqueue(range(bytes, 0, 65535)); server.enqueue(range(bytes, 65536, bytes.lastIndex))
    transport.permission(); val identity = transport.identity()
    transport.head().use { assertEquals(identity.version, OfflineProtocol.version(it.code, OfflineTransport.headers(it))) }
    val file = File.createTempFile("cadence-transport-", ".part")
    try {
      transport.range(identity.version, 0, 65535).use { OfflineTransport.writeRange(it, identity.version, 0, 65535, file) {} }
      // Simulate death after extra bytes reached disk but before offset commit.
      RandomAccessFile(file, "rw").use { it.seek(65536); it.write(ByteArray(8000)); it.fd.sync() }
      val offset = OfflineProtocol.recoverOffset(65536, file.length(), bytes.size.toLong())
      RandomAccessFile(file, "rw").use { it.setLength(offset) }
      transport.range(identity.version, offset, bytes.lastIndex.toLong()).use {
        OfflineTransport.writeRange(it, identity.version, offset, bytes.lastIndex.toLong(), file) {}
      }
      assertArrayEquals(bytes, file.readBytes()); OfflineProtocol.verifyDigest(identity.sha256, digest(file.readBytes()))
      RandomAccessFile(file, "rw").use { it.seek(3); it.write(254) }
      denied("corrupt") { OfflineProtocol.verifyDigest(identity.sha256, digest(file.readBytes())) }
      val requests = (0..4).map { server.takeRequest(1, TimeUnit.SECONDS)!! }
      assertEquals("bytes=65536-149999", requests.last().getHeader("Range"))
      assertEquals("\"original\"", requests.last().getHeader("If-Match"))
      assertTrue(requests.drop(1).all { it.getHeader("Authorization") == "Bearer first-token" })
    } finally { file.delete() }
  }
  @Test fun redirectNeverReceivesAuthorizationAnd401RetriesOnlyOnce() = fixture { server, transport, access ->
    val other = MockWebServer().apply { start() }
    try {
      server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", other.url("/stolen")))
      denied("redirect_rejected") { transport.identity() }
      assertEquals(0, other.requestCount)
      server.enqueue(MockResponse().setResponseCode(401)); server.enqueue(MockResponse().setResponseCode(401))
      denied("approval_required") { transport.identity() }
      assertEquals(listOf(null, null, "first-token"), access)
      assertEquals(3, server.requestCount)
    } finally { other.shutdown() }
  }
  @Test fun changedValidatorCannotWriteAnyBytes() = fixture { server, transport, _ ->
    val bytes = ByteArray(32) { it.toByte() }; server.enqueue(range(bytes, 0, 31, "\"changed\""))
    val file = File.createTempFile("cadence-transport-", ".part")
    try {
      denied("asset_changed") { transport.range(OfflineVersion(32, "\"original\""), 0, 31).use {
        OfflineTransport.writeRange(it, OfflineVersion(32, "\"original\""), 0, 31, file) {}
      } }
      assertEquals(0, file.length())
    } finally { file.delete() }
  }
  @Test fun wrongAssetIdentityRejectedBeforeHeadOrBytes() = fixture { server, transport, _ ->
    server.enqueue(json(JSONObject().put("trackId", asset).put("assetId", asset).put("byteLength", 10)
      .put("sha256", "0".repeat(64)).put("eTag", "\"x\"")))
    denied("asset_changed") { transport.identity() }; assertEquals(1, server.requestCount)
  }
}
