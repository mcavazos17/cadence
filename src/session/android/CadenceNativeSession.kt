package expo.modules.audio

import android.content.Context
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.system.Os
import android.system.OsConstants
import android.util.AtomicFile
import android.util.Base64
import android.os.SystemClock
import android.util.Log
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.ContentDataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.okhttp.OkHttpDataSource
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private object CadenceSessionJson {
  private val utc = Regex("^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})(?:\\.(\\d{1,9}))?(?:Z|\\+00:00)$")
  private fun format() = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
    isLenient = false
  }
  fun date(value: Long): String = format().format(Date(value))
  private fun time(value: String): Long {
    val parts = utc.matchEntire(value) ?: throw CadenceSessionFailure("invalid_response")
    val normalized = parts.groupValues[1] + "." + parts.groupValues[2].padEnd(3, '0').take(3) + "Z"
    return format().parse(normalized)?.time ?: throw CadenceSessionFailure("invalid_response")
  }
  private fun text(value: JSONObject, key: String): String {
    val result = value.get(key) as? String ?: throw CadenceSessionFailure("invalid_response")
    if (result.isEmpty() || result.length > 4096 || result.any { it.isISOControl() || it.isWhitespace() }) {
      throw CadenceSessionFailure("invalid_response")
    }
    return result
  }
  fun origin(value: String): String {
    val url = value.toHttpUrlOrNull() ?: throw CadenceSessionFailure("invalid_origin")
    if (!url.isHttps || url.username.isNotEmpty() || url.password.isNotEmpty() ||
      url.encodedPath != "/" || url.query != null || url.fragment != null) throw CadenceSessionFailure("invalid_origin")
    return url.toString().removeSuffix("/")
  }
  fun grant(value: JSONObject, serverOrigin: String): CadenceGrant = CadenceGrant(
    origin(serverOrigin), text(value, "sessionId"), text(value, "serverId"), text(value, "principalId"),
    text(value, "libraryId"), text(value, "refreshToken"), time(text(value, "refreshExpiresUtc"))
  )
  fun access(value: JSONObject, origin: String): CadenceAccess {
    if (value.optString("tokenType") != "Bearer") throw CadenceSessionFailure("invalid_response")
    return CadenceAccess(grant(value, origin), text(value, "accessToken"), time(text(value, "accessExpiresUtc")))
  }
  fun encode(value: CadenceGrant): JSONObject = JSONObject().put("origin", value.origin)
    .put("sessionId", value.sessionId).put("serverId", value.serverId).put("principalId", value.principalId)
    .put("libraryId", value.libraryId).put("refreshToken", value.refreshToken)
    .put("refreshExpiresUtc", date(value.refreshExpiresMs))
  fun encode(value: CadenceAccess): JSONObject = encode(value.grant).put("tokenType", "Bearer")
    .put("accessToken", value.token).put("accessExpiresUtc", date(value.expiresMs))
}

/** App-private, backup-excluded authenticated ciphertext. Only refresh state is persisted. */
private class CadenceKeystoreSession(context: Context) : CadenceSessionStore {
  private val directory = File(context.noBackupFilesDir, "cadence-native-session-v1")
  private val file = AtomicFile(File(directory, "state"))
  private val alias = context.packageName + ".cadence-native-session.v1"
  private val aad = alias.toByteArray(Charsets.UTF_8)
  private fun key(create: Boolean): SecretKey {
    val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (keys.containsAlias(alias)) return keys.getKey(alias, null) as SecretKey
    if (!create) throw CadenceSessionFailure("storage")
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256).setUserAuthenticationRequired(false).build())
    }.generateKey()
  }
  override fun read(): CadenceStoredSession? {
    if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) return null
    val encrypted = file.openRead().use { input ->
      val bytes = input.readBytes()
      if (bytes.size > 32_768) throw CadenceSessionFailure("storage")
      JSONObject(String(bytes, Charsets.UTF_8))
    }
    if (encrypted.getInt("version") != 1) throw CadenceSessionFailure("storage")
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, Base64.decode(encrypted.getString("iv"), Base64.NO_WRAP)))
    cipher.updateAAD(aad)
    val state = JSONObject(String(cipher.doFinal(Base64.decode(encrypted.getString("ciphertext"), Base64.NO_WRAP)), Charsets.UTF_8))
    val grant = state.optJSONObject("grant")
    return CadenceStoredSession(grant?.let { CadenceSessionJson.grant(it, it.getString("origin")) }, state.getBoolean("rotationPending"))
  }
  override fun write(value: CadenceStoredSession) {
    if (!directory.isDirectory && !directory.mkdirs()) throw CadenceSessionFailure("storage")
    Os.chmod(directory.path, 448) // 0700; app sandbox remains the outer boundary.
    val state = JSONObject().put("rotationPending", value.rotationPending)
      .put("grant", value.grant?.let { CadenceSessionJson.encode(it) } ?: JSONObject.NULL)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(true))
    cipher.updateAAD(aad)
    val encrypted = JSONObject().put("version", 1).put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
      .put("ciphertext", Base64.encodeToString(cipher.doFinal(state.toString().toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
      .toString().toByteArray(Charsets.UTF_8)
    val stream = file.startWrite()
    try {
      Os.fchmod(stream.fd, 384) // 0600
      stream.write(encrypted)
      stream.fd.sync()
      file.finishWrite(stream)
      val descriptor = Os.open(directory.path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW, 0)
      try {
        if (!OsConstants.S_ISDIR(Os.fstat(descriptor).st_mode)) throw CadenceSessionFailure("storage")
        Os.fsync(descriptor)
      } finally { Os.close(descriptor) }
      // AtomicFile reports some rename failures only through Android logs. Never acknowledge those.
      val committed = file.openRead().use { it.readBytes() }
      if (!committed.contentEquals(encrypted)) throw CadenceSessionFailure("storage")
    } catch (error: Exception) {
      file.failWrite(stream)
      throw CadenceSessionFailure("storage")
    }
  }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
class CadenceNativeSession private constructor(context: Context) {
  private val application = context.applicationContext
  private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .retryOnConnectionFailure(false).callTimeout(15, TimeUnit.SECONDS).build()
  private val core = CadenceSessionCore(CadenceKeystoreSession(context), ::rotate)
  companion object {
    private const val uuid = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    private val trackPath = Regex("^/api/mobile/v1/tracks/$uuid/stream$")
    private val podcastPath = Regex("^/api/mobile/v1/podcasts/episodes/$uuid/stream$")
    private val assetId = Regex("^$uuid$")
    @Volatile private var instance: CadenceNativeSession? = null
    fun get(context: Context): CadenceNativeSession = instance ?: synchronized(this) {
      instance ?: CadenceNativeSession(context.applicationContext).also { instance = it }
    }
  }
  private fun rotate(grant: CadenceGrant): CadenceAccess {
    val body = JSONObject().put("refreshToken", grant.refreshToken).toString()
      .toRequestBody("application/json".toMediaType())
    val request = Request.Builder().url(grant.origin + "/api/mobile/v1/sessions/refresh")
      .header("Accept", "application/json").header("Cache-Control", "no-store").post(body).build()
    http.newCall(request).execute().use { response ->
      if (response.code == 401) throw CadenceSessionFailure("approval_required", 401)
      if (response.code == 403) throw CadenceSessionFailure("access_denied", 403)
      if (response.code != 200 || response.header("Content-Type")?.contains("application/json") != true) {
        throw CadenceSessionFailure("refresh_uncertain", 401)
      }
      val source = response.body?.source() ?: throw CadenceSessionFailure("invalid_response")
      if (source.request(32_769)) throw CadenceSessionFailure("invalid_response")
      return CadenceSessionJson.access(JSONObject(source.readUtf8()), grant.origin)
    }
  }
  private fun result(action: () -> Any?): String = try {
    JSONObject().put("ok", true).put("value", action() ?: JSONObject.NULL).toString()
  } catch (error: Exception) {
    JSONObject().put("ok", false).put("code", (error as? CadenceSessionFailure)?.reason ?: "storage").toString()
  }
  fun read(): String = result {
    val (initialized, grant) = core.snapshot()
    JSONObject().put("initialized", initialized).put("session", grant?.let { CadenceSessionJson.encode(it) } ?: JSONObject.NULL)
  }
  fun install(origin: String, envelope: String): String = result {
    if (envelope.length > 32_768) throw CadenceSessionFailure("invalid_response")
    val parsed = CadenceSessionJson.access(JSONObject(envelope), origin)
    if (parsed.expiresMs <= System.currentTimeMillis()) throw CadenceSessionFailure("invalid_response")
    core.install(parsed.grant, parsed)
    null
  }
  fun importSaved(saved: String): String = result {
    if (saved.length > 32_768) throw CadenceSessionFailure("invalid_response")
    if (core.snapshot().first) throw CadenceSessionFailure("superseded")
    val value = JSONObject(saved)
    core.install(CadenceSessionJson.grant(value, value.getString("origin")))
    null
  }
  fun reapprove(expectedScope: String, envelope: String): String = result {
    if (expectedScope.length > 8192 || envelope.length > 32_768) throw CadenceSessionFailure("invalid_response")
    val expected = scope(JSONObject(expectedScope))
    core.reapprove(expected, CadenceSessionJson.access(JSONObject(envelope), expected.origin))
    null
  }
  fun access(rejected: String?): String = result { CadenceSessionJson.encode(core.access(rejected)) }
  fun clear(): String = result { core.clear()?.let { CadenceSessionJson.encode(it) } }

  private fun scope(value: JSONObject): CadenceScope = CadenceScope(
    CadenceSessionJson.origin(value.getString("origin")), value.getString("serverId"),
    value.getString("principalId"), value.getString("libraryId"), value.getString("sessionId"))
  private fun scopeJson(value: CadenceScope): JSONObject = JSONObject().put("origin", value.origin)
    .put("serverId", value.serverId).put("principalId", value.principalId)
    .put("libraryId", value.libraryId).put("sessionId", value.sessionId)

  /** Credential-free persisted account scope; call off main because first load may use Keystore. */
  fun currentDownloadScope(): String = result { core.currentScope()?.let(::scopeJson) }
  /** No network or refresh; logout/replacement is visible immediately to active workers/readers. */
  fun checkDownloadScope(scopeJson: String): String = result {
    if (scopeJson.length > 8192) throw CadenceSessionFailure("invalid_source")
    // The caller must initialize once with currentDownloadScope on its IO thread.
    // Reads/commits then stay lock-free so a pending HTTP rotation cannot stall local playback.
    core.checkScope(scope(JSONObject(scopeJson)))
    true
  }
  /** Only short-lived access crosses into the download worker; refresh never enters persisted jobs. */
  fun authorizeDownload(scopeJson: String, rejectedAccessToken: String?): String = result {
    if (scopeJson.length > 8192) throw CadenceSessionFailure("invalid_source")
    val parsed = JSONObject(scopeJson)
    val expected = scope(parsed)
    val uri = Uri.parse(parsed.getString("streamUrl"))
    if (validateStream(uri) != expected.origin) throw CadenceSessionFailure("invalid_source")
    val access = core.accessForScope(expected, rejectedAccessToken)
    JSONObject().put("accessToken", access.token).put("accessExpiresUtc", CadenceSessionJson.date(access.expiresMs))
  }

  private fun validateStream(uri: Uri): String {
    val url = uri.toString().toHttpUrlOrNull() ?: throw CadenceSessionFailure("invalid_source")
    val origin = url.newBuilder().encodedPath("/").query(null).fragment(null).build().toString().removeSuffix("/")
    val normalized = CadenceSessionJson.origin(origin)
    val track = trackPath.matches(url.encodedPath)
    val podcast = podcastPath.matches(url.encodedPath)
    if (!url.isHttps || url.username.isNotEmpty() || url.password.isNotEmpty() || url.fragment != null ||
      (!track && !podcast) || (podcast && url.query != null) || (url.query != null &&
      (url.querySize != 1 || url.queryParameterName(0) != "asset" || !assetId.matches(url.queryParameterValue(0) ?: "")))) {
      throw CadenceSessionFailure("invalid_source")
    }
    return normalized
  }

  /** The provider owns completed-file integrity/account checks; no arbitrary file/content URLs. */
  fun contentDataSourceFactory(uri: Uri, headers: Map<String, String>?): DataSource.Factory {
    if (uri.scheme != "content" || uri.authority != application.packageName + ".offline" ||
      !Regex("^/media/[0-9a-f]{64}$").matches(uri.encodedPath ?: "") || uri.query != null || uri.fragment != null ||
      !headers.isNullOrEmpty()) throw CadenceSessionFailure("invalid_source")
    val scope = core.captureScope() // Already loaded by the session/offline IO API; never blocks main.
    return DataSource.Factory { CadenceScopedContentSource(core, scope, uri, ContentDataSource(application)) }
  }

  fun dataSourceFactory(uri: Uri, headers: Map<String, String>?, client: OkHttpClient): DataSource.Factory {
    val normalized = validateStream(uri)
    val entries = headers?.entries ?: throw CadenceSessionFailure("approval_required", 401)
    if (entries.any { it.key.lowercase(Locale.ROOT) !in setOf("authorization", "accept") || it.value.any(Char::isISOControl) }) {
      throw CadenceSessionFailure("invalid_source")
    }
    val authorization = entries.singleOrNull { it.key.equals("Authorization", true) }?.value
      ?: throw CadenceSessionFailure("approval_required", 401)
    if (!authorization.startsWith("Bearer ")) throw CadenceSessionFailure("approval_required", 401)
    val binding = core.bind(normalized, authorization.removePrefix("Bearer "))
    return DataSource.Factory {
      val network = CadenceAuthorizedSource(core, binding, uri, OkHttpDataSource.Factory(client).createDataSource())
      if (trackPath.matches(uri.encodedPath.orEmpty())) CadenceProbeSource(network) else network
    }
  }
}

/** Extractors may jump to the tail immediately after sniffing a track. Limit that first
 * response so unused audio does not fill the connection ahead of the seek request. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
internal class CadenceProbeSource(private val network: DataSource) : DataSource by network {
  private var continuation: DataSpec? = null
  private var remaining = -1L
  private var total = 0L
  override fun open(dataSpec: DataSpec): Long {
    continuation = null
    remaining = -1L
    if (dataSpec.position != 0L || dataSpec.length != -1L || dataSpec.httpMethod != DataSpec.HTTP_METHOD_GET)
      return network.open(dataSpec)
    val window = 65536L
    try { network.open(dataSpec.buildUpon().setLength(window).build()) }
    catch (error: HttpDataSource.InvalidResponseCodeException) {
      if (error.responseCode != 416) throw error
      network.close()
      return network.open(dataSpec)
    }
    val headers = network.responseHeaders
    fun header(name: String) = headers.entries.firstOrNull { it.key.equals(name, true) }?.value?.singleOrNull()
    val bounds = range.matchEntire(header("Content-Range").orEmpty())
    val length = bounds?.groupValues?.get(2)?.toLongOrNull()
    val end = bounds?.groupValues?.get(1)?.toLongOrNull()
    val tag = header("ETag")
    if (length == null || length <= 0 || end != minOf(length, window) - 1 ||
      tag == null || !tag.startsWith('"') || !tag.endsWith('"')) {
      network.close()
      return network.open(dataSpec)
    }
    remaining = minOf(length, window)
    total = length
    if (length > window) {
      continuation = dataSpec.subrange(window).buildUpon().setHttpRequestHeaders(
        dataSpec.httpRequestHeaders + ("If-Match" to tag)).build()
    }
    return length
  }
  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (remaining == 0L) {
      val next = continuation ?: return -1
      continuation = null
      network.close()
      network.open(next)
      val contentRange = network.responseHeaders.entries.firstOrNull { it.key.equals("Content-Range", true) }?.value?.singleOrNull()
      if (contentRange != "bytes ${next.position}-${total - 1}/$total")
        throw java.io.IOException("Audio range changed")
      remaining = total - next.position
    }
    val count = network.read(buffer, offset, if (remaining < 0) length else minOf(length.toLong(), remaining).toInt())
    if (remaining > 0 && count == -1) throw java.io.EOFException("Audio range ended early")
    if (remaining >= 0 && count > 0) remaining -= count
    return count
  }
  override fun close() {
    continuation = null
    remaining = -1L
    network.close()
  }
  private companion object { val range = Regex("""bytes 0-(\d+)/(\d+)""") }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private class CadenceScopedContentSource(
  private val core: CadenceSessionCore, private val scope: CadenceScope,
  private val expectedUri: Uri, private val delegate: DataSource
) : DataSource {
  override fun addTransferListener(listener: TransferListener) = delegate.addTransferListener(listener)
  override fun getUri(): Uri? = delegate.uri
  override fun getResponseHeaders(): Map<String, List<String>> = delegate.responseHeaders
  override fun close() = delegate.close()
  override fun open(dataSpec: DataSpec): Long {
    core.checkScope(scope)
    if (dataSpec.uri != expectedUri) throw CadenceSessionFailure("invalid_source")
    val localHeaders = cadenceLocalRequestHeaders(dataSpec.httpRequestHeaders)
    val length = delegate.open(dataSpec.buildUpon().setHttpRequestHeaders(localHeaders).build())
    core.checkScope(scope)
    return length
  }
  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    core.checkScope(scope)
    val count = delegate.read(buffer, offset, length)
    core.checkScope(scope)
    return count
  }
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private class CadenceAuthorizedSource(
  private val core: CadenceSessionCore, private val binding: CadenceSessionBinding,
  private val expectedUri: Uri, private val delegate: DataSource
) : DataSource {
  // Optional local profiling. Only timings and byte positions may enter these events.
  private val trace = Log.isLoggable("CadenceStartup", Log.DEBUG)
  private val traceId = System.identityHashCode(this)
  private var openedAt = 0L
  private var firstReadPending = false
  override fun addTransferListener(listener: TransferListener) = delegate.addTransferListener(listener)
  override fun getUri(): Uri? = delegate.uri
  override fun getResponseHeaders(): Map<String, List<String>> = delegate.responseHeaders
  override fun close() = delegate.close()
  override fun open(dataSpec: DataSpec): Long {
    if (dataSpec.uri != expectedUri) throw CadenceSessionFailure("invalid_source")
    fun authorized(token: CadenceAccess): DataSpec = dataSpec.buildUpon()
      .setHttpRequestHeaders(dataSpec.httpRequestHeaders.filterKeys { !it.equals("Authorization", true) } +
        mapOf("Authorization" to "Bearer ${token.token}", "Cache-Control" to "no-store")).build()
    if (trace) {
      openedAt = SystemClock.elapsedRealtime()
      Log.d("CadenceStartup", "open id=$traceId offset=${dataSpec.position}")
    }
    val token = core.access(binding = binding)
    if (trace) Log.d("CadenceStartup", "authorized id=$traceId ms=${SystemClock.elapsedRealtime() - openedAt}")
    val length = try {
      delegate.open(authorized(token))
    } catch (error: HttpDataSource.InvalidResponseCodeException) {
      delegate.close()
      if (error.responseCode != 401) throw error
      // Exactly one serialized renewal/retry; never refresh a 403, redirect, or TLS failure.
      val renewed = core.access(token.token, binding)
      delegate.open(authorized(renewed))
    }
    if (trace) {
      Log.d("CadenceStartup", "headers id=$traceId ms=${SystemClock.elapsedRealtime() - openedAt}")
      firstReadPending = true
    }
    return length
  }
  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    core.check(binding)
    val read = delegate.read(buffer, offset, length)
    core.check(binding)
    if (firstReadPending && read > 0) {
      firstReadPending = false
      Log.d("CadenceStartup", "firstByte id=$traceId ms=${SystemClock.elapsedRealtime() - openedAt}")
    }
    return read
  }
}
