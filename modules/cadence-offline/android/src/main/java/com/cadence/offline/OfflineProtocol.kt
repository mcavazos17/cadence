package com.cadence.offline

import java.io.IOException
import java.net.URI
import java.security.MessageDigest

internal class OfflineFailure(val reason: String) : IOException("Cadence download is unavailable.")
internal data class OfflineScope(
  val origin: String, val serverId: String, val principalId: String, val libraryId: String, val sessionId: String
) {
  init {
    val parsed = try { URI(origin) } catch (_: Exception) { throw OfflineFailure("invalid_source") }
    if (parsed.scheme != "https" || parsed.host.isNullOrBlank() || parsed.rawUserInfo != null ||
      parsed.rawQuery != null || parsed.rawFragment != null || parsed.rawPath !in listOf("", "/") ||
      listOf(serverId, principalId, libraryId, sessionId).any { it.isEmpty() || it.length > 256 || it.any(Char::isISOControl) }) {
      throw OfflineFailure("invalid_source")
    }
  }
  val accountKey: String get() = digest(listOf(origin, serverId, principalId, libraryId).joinToString("\u0000").toByteArray())
}
internal data class OfflineVersion(val length: Long, val etag: String)
internal object OfflineProtocol {
  const val MAX_ASSET_BYTES = 8L * 1024 * 1024 * 1024
  const val CHUNK_BYTES = 4L * 1024 * 1024
  const val FREE_RESERVE_BYTES = 64L * 1024 * 1024
  private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
  private val strongTag = Regex("^\"[\\x21\\x23-\\x7e]{1,254}\"$")
  fun streamUrl(scope: OfflineScope, trackId: String, assetId: String, resourceKind: String = "track"): String {
    if (!uuid.matches(trackId) || !uuid.matches(assetId)) throw OfflineFailure("invalid_source")
    if (resourceKind == "episode") {
      if (trackId != assetId) throw OfflineFailure("invalid_source")
      return "${scope.origin.removeSuffix("/")}/api/mobile/v1/podcasts/episodes/$trackId/stream"
    }
    if (resourceKind != "track") throw OfflineFailure("invalid_source")
    return "${scope.origin.removeSuffix("/")}/api/mobile/v1/tracks/$trackId/stream?asset=$assetId"
  }
  fun id(scope: OfflineScope, trackId: String, assetId: String, resourceKind: String = "track"): String {
    streamUrl(scope, trackId, assetId, resourceKind)
    return digest("${scope.accountKey}\u0000$resourceKind\u0000${trackId.lowercase()}\u0000${assetId.lowercase()}".toByteArray())
  }
  fun version(status: Int, headers: Map<String, String>): OfflineVersion {
    if (status in 300..399) throw OfflineFailure("redirect_rejected")
    if (status != 200) throw OfflineFailure(if (status == 401 || status == 403) "approval_required" else "server_response")
    if (headers["content-encoding"]?.lowercase() !in listOf(null, "identity")) throw OfflineFailure("server_response")
    val length = headers["content-length"]?.takeIf { it.matches(Regex("^[0-9]+$")) }?.toLongOrNull()
      ?: throw OfflineFailure("server_response")
    val etag = headers["etag"] ?: throw OfflineFailure("server_response")
    if (length !in 1..MAX_ASSET_BYTES || !strongTag.matches(etag)) throw OfflineFailure("server_response")
    return OfflineVersion(length, etag)
  }
  fun checkRange(status: Int, headers: Map<String, String>, version: OfflineVersion, start: Long, end: Long) {
    if (status in 300..399) throw OfflineFailure("redirect_rejected")
    if (status == 412 || headers["etag"] != version.etag) throw OfflineFailure("asset_changed")
    if (start < 0 || end < start || end >= version.length || status != 206 ||
      headers["content-range"] != "bytes $start-$end/${version.length}" ||
      headers["content-length"]?.toLongOrNull() != end - start + 1 ||
      headers["content-encoding"]?.lowercase() !in listOf(null, "identity")) throw OfflineFailure("server_response")
  }
  fun recoverOffset(committed: Long, onDisk: Long, total: Long): Long {
    if (committed !in 0..total || total !in 1..MAX_ASSET_BYTES || onDisk < 0) throw OfflineFailure("storage")
    // A process can die after writing bytes but before the durable index commit.
    return if (onDisk < committed) 0 else committed
  }
  fun reserve(existing: Long, next: Long, limit: Long, usable: Long) {
    if (existing < 0 || next < 0 || limit < 0 || existing > limit || next > limit - existing ||
      usable < FREE_RESERVE_BYTES || next > usable - FREE_RESERVE_BYTES) throw OfflineFailure("storage_limit")
  }
  fun verifyDigest(expected: String?, actual: String) {
    if (expected != null && (!Regex("^[0-9a-fA-F]{64}$").matches(expected) || !expected.equals(actual, true))) throw OfflineFailure("corrupt")
  }
}
internal fun digest(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes)
  .joinToString("") { "%02x".format(it) }
