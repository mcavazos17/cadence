package com.cadence.offline

import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.Locale
import java.util.concurrent.TimeUnit

internal data class DownloadIdentity(val version: OfflineVersion, val sha256: String)

/** The same authenticated transport/byte writer is exercised by local HTTPS integration tests. */
internal class OfflineTransport(
  private val scope: OfflineScope, private val track: String, private val asset: String, private val kind: String,
  private val authorize: (String?) -> String, private val active: () -> Unit = {},
  private val onCall: (Call?) -> Unit = {}, configureClient: OkHttpClient.Builder.() -> Unit = {}
) {
  private val http = pooledClient.newBuilder().apply(configureClient)
    .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
    .connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).callTimeout(60, TimeUnit.SECONDS).build()
  private val stream = OfflineProtocol.streamUrl(scope, track, asset, kind)
  private fun response(path: String, method: String, protected: Boolean, version: OfflineVersion? = null,
    range: Pair<Long, Long>? = null, prepareEpisode: Boolean = false): Response {
    fun send(token: String?): Response {
      active()
      val request = Request.Builder().url(scope.origin.removeSuffix("/") + path).method(method, null)
        .header("Accept-Encoding", "identity").header("Cache-Control", "no-store")
      token?.let { request.header("Authorization", "Bearer $it") }
      range?.let { request.header("Range", "bytes=${it.first}-${it.second}").header("If-Match", version!!.etag).header("If-Range", version.etag) }
      val client = if (prepareEpisode) http.newBuilder().readTimeout(4, TimeUnit.MINUTES).callTimeout(4, TimeUnit.MINUTES).build() else http
      val result = client.newCall(request.build()).also(onCall).execute()
      if (result.code in 300..399) { result.close(); throw OfflineFailure("redirect_rejected") }
      if (result.code == 429 || result.code >= 500) { result.close(); throw OfflineFailure("network") }
      return result
    }
    if (!protected) return send(null)
    val token = authorize(null)
    val first = send(token)
    if (first.code != 401) return first
    first.close()
    return send(authorize(token)) // Exactly one broker-controlled renewal/retry.
  }
  private fun json(response: Response): JSONObject {
    if (response.header("Content-Type")?.substringBefore(';') != "application/json") throw OfflineFailure("server_response")
    val source = response.body?.source() ?: throw OfflineFailure("server_response")
    if (source.request(32769)) throw OfflineFailure("server_response")
    return try { JSONObject(source.readUtf8()) } catch (_: Exception) { throw OfflineFailure("server_response") }
  }
  fun permission() {
    response("/api/mobile/v1/capabilities", "GET", false).use { response ->
      if (response.code != 200) throw OfflineFailure("downloads_disabled")
      val value = json(response)
      val capabilities = value.optJSONArray("capabilities") ?: throw OfflineFailure("downloads_disabled")
      val names = (0 until capabilities.length()).map { capabilities.optString(it) }
      if (value.optInt("apiVersion") != 1 || value.optString("serverId") != scope.serverId ||
        "managed-downloads" !in names || (kind == "episode" && "podcast-rss" !in names)) throw OfflineFailure("downloads_disabled")
      active()
    }
  }
  fun identity(): DownloadIdentity {
    val path = if (kind == "episode") "/api/mobile/v1/podcasts/episodes/$track/identity"
      else "/api/mobile/v1/tracks/$track/assets/$asset/download"
    return response(path, "GET", true, prepareEpisode = kind == "episode").use { response ->
      if (response.code == 403) throw OfflineFailure("downloads_disabled")
      if (response.code == 401) throw OfflineFailure("approval_required")
      if (response.code != 200) throw OfflineFailure("unsupported")
      val value = json(response)
      if (kind == "track" && (value.optString("trackId") != track || value.optString("assetId") != asset)) throw OfflineFailure("asset_changed")
      val rawLength = value.opt("byteLength") as? Number ?: throw OfflineFailure("server_response")
      val length = rawLength.toLong()
      val sha = value.optString("sha256")
      val etag = if (kind == "episode") response.header("ETag") else value.optString("eTag")
      if (rawLength.toDouble() != length.toDouble() || !Regex("^[0-9a-fA-F]{64}$").matches(sha) || etag == null ||
        (kind == "episode" && (length > 512L * 1024 * 1024 || etag != "\"$sha\""))) throw OfflineFailure("server_response")
      val version = OfflineProtocol.version(200, mapOf("content-length" to length.toString(), "etag" to etag))
      active()
      DownloadIdentity(version, sha.lowercase(Locale.ROOT))
    }
  }
  fun head(): Response = response(stream.removePrefix(scope.origin.removeSuffix("/")), "HEAD", true)
  fun range(version: OfflineVersion, start: Long, end: Long): Response {
    if (start < 0 || end < start || end >= version.length) throw OfflineFailure("invalid_source")
    return response(stream.removePrefix(scope.origin.removeSuffix("/")), "GET", true, version, start to end)
  }
  companion object {
    // Share sockets and the dispatcher across jobs. Every protected request still obtains its
    // bearer from that job's broker; neither cookies nor an authenticator are configured.
    private val pooledClient = OkHttpClient()
    fun headers(response: Response): Map<String, String> = response.headers.names().associate {
      it.lowercase(Locale.ROOT) to response.headers.values(it).joinToString(",")
    }
    fun writeRange(response: Response, version: OfflineVersion, start: Long, end: Long, target: File, active: () -> Unit) {
      if (response.code == 401 || response.code == 403) throw OfflineFailure("approval_required")
      OfflineProtocol.checkRange(response.code, headers(response), version, start, end)
      val input = response.body?.byteStream() ?: throw OfflineFailure("server_response")
      RandomAccessFile(target, "rw").use { file ->
        file.seek(start)
        val buffer = ByteArray(64 * 1024)
        var remaining = end - start + 1
        while (remaining > 0) {
          active()
          val read = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
          if (read < 0) throw IOException("Download ended before its declared range.")
          active(); file.write(buffer, 0, read); remaining -= read
        }
        if (input.read() != -1) throw OfflineFailure("server_response")
        file.fd.sync()
      }
    }
  }
}
