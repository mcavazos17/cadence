package com.cadence.offline

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.net.Uri
import android.system.Os
import android.system.OsConstants
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import expo.modules.audio.CadenceNativeSession
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.withLock
import java.util.concurrent.locks.ReentrantLock

internal fun scopeJson(scope: OfflineScope): JSONObject = JSONObject().put("origin", scope.origin)
  .put("serverId", scope.serverId).put("principalId", scope.principalId).put("libraryId", scope.libraryId).put("sessionId", scope.sessionId)
internal fun parseScope(value: JSONObject): OfflineScope = OfflineScope(value.getString("origin"), value.getString("serverId"),
  value.getString("principalId"), value.getString("libraryId"), value.getString("sessionId"))
internal fun nativeValue(raw: String): Any? {
  val parsed = JSONObject(raw)
  if (!parsed.optBoolean("ok")) throw OfflineFailure(when (parsed.optString("code")) {
    "approval_required", "access_denied", "superseded" -> "approval_required"
    else -> "storage"
  })
  return parsed.opt("value").takeUnless { it == JSONObject.NULL }
}

internal data class DownloadJob(
  val id: String, val generation: String, val scope: OfflineScope, val trackId: String, val assetId: String,
  val title: String, val artist: String?, val album: String?, val durationSeconds: Double?,
  val length: Long = 0, val etag: String? = null, val offset: Long = 0, val sha256: String? = null,
  val mimeType: String = "application/octet-stream", val state: String = "queued", val error: String? = null,
  val failures: Int = 0, val resourceKind: String = "track", val mediaKind: String = "music", val expectedSha256: String? = null,
  val spoken: SpokenDownloadProvenance? = null
) {
  // Derived from stored source identity, including jobs created before this flag.
  val durationKind: String get() = if (resourceKind == "episode") "estimate" else "exact"
  fun json(): JSONObject = JSONObject().put("id", id).put("generation", generation).put("scope", scopeJson(scope))
    .put("trackId", trackId).put("assetId", assetId).put("title", title).put("artist", artist ?: JSONObject.NULL)
    .put("album", album ?: JSONObject.NULL).put("durationSeconds", durationSeconds ?: JSONObject.NULL)
    .put("length", length).put("etag", etag ?: JSONObject.NULL).put("offset", offset).put("sha256", sha256 ?: JSONObject.NULL)
    .put("mimeType", mimeType).put("state", state).put("error", error ?: JSONObject.NULL).put("failures", failures)
    .put("resourceKind", resourceKind).put("mediaKind", mediaKind).put("expectedSha256", expectedSha256 ?: JSONObject.NULL)
    .put("spoken", spoken?.json() ?: JSONObject.NULL)
  companion object {
    private fun nullable(value: JSONObject, key: String): String? = if (value.isNull(key)) null else value.getString(key)
    fun parse(value: JSONObject): DownloadJob = DownloadJob(value.getString("id"), value.getString("generation"),
      parseScope(value.getJSONObject("scope")), value.getString("trackId"), value.getString("assetId"), value.getString("title"),
      nullable(value, "artist"), nullable(value, "album"), if (value.isNull("durationSeconds")) null else value.getDouble("durationSeconds"),
      value.getLong("length"), nullable(value, "etag"), value.getLong("offset"), nullable(value, "sha256"),
      value.getString("mimeType"), value.getString("state"), nullable(value, "error"), value.getInt("failures"),
      value.optString("resourceKind", "track"), value.optString("mediaKind", "music"), nullable(value, "expectedSha256"),
      SpokenDownloadProvenance.from(value.opt("spoken"), value.optString("resourceKind", "track"), value.optString("mediaKind", "music"),
        value.getString("trackId"), value.getString("assetId")))
  }
}

internal class OfflineStore private constructor(private val context: Context) {
  val root = File(context.noBackupFilesDir, "cadence-downloads-v1").apply {
    if (!isDirectory && !mkdirs()) throw OfflineFailure("storage")
    Os.chmod(path, 448)
  }
  val broker: CadenceNativeSession = CadenceNativeSession.get(context)
  private val db = object : SQLiteOpenHelper(context, File(root, "index.sqlite").path, null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
      db.execSQL("CREATE TABLE downloads(id TEXT PRIMARY KEY NOT NULL, account TEXT NOT NULL, body TEXT NOT NULL)")
      db.execSQL("CREATE TABLE settings(name TEXT PRIMARY KEY NOT NULL, value INTEGER NOT NULL)")
      db.execSQL("INSERT INTO settings VALUES('wifiOnly',1),('limitBytes',2147483648)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { throw OfflineFailure("storage") }
    override fun onConfigure(db: SQLiteDatabase) { db.execSQL("PRAGMA synchronous=FULL") }
  }.writableDatabase
  private val verified = ConcurrentHashMap<String, Pair<Long, Long>>()
  private val decodedJobs = mutableMapOf<String, DownloadJob>()
  private val workerLocks = ConcurrentHashMap<String, ReentrantLock>()
  private val cleanupLock = ReentrantLock()
  @Volatile private var clearing = false
  companion object {
    @Volatile private var instance: OfflineStore? = null
    fun get(context: Context): OfflineStore = instance ?: synchronized(this) {
      instance ?: OfflineStore(context.applicationContext).also { instance = it }
    }
  }
  fun currentScope(): OfflineScope? = (nativeValue(broker.currentDownloadScope()) as? JSONObject)?.let(::parseScope)
  fun checkScope(scope: OfflineScope) { nativeValue(broker.checkDownloadScope(scopeJson(scope).toString())) }
  fun workerLock(id: String): ReentrantLock = workerLocks.getOrPut(id) { ReentrantLock() }
  fun requireDownloadPermission(scope: OfflineScope, track: String, asset: String, kind: String) {
    checkScope(scope)
    OfflineTransport(scope, track, asset, kind, { throw OfflineFailure("invalid_source") }, { checkScope(scope) }).permission()
  }
  @Synchronized fun setting(name: String): Long = db.rawQuery("SELECT value FROM settings WHERE name=?", arrayOf(name)).use {
    if (!it.moveToFirst()) throw OfflineFailure("storage") else it.getLong(0)
  }
  @Synchronized fun configure(wifiOnly: Boolean, limit: Long) {
    if (limit !in (256L * 1024 * 1024)..(128L * 1024 * 1024 * 1024)) throw OfflineFailure("storage_limit")
    db.beginTransaction()
    try {
      db.execSQL("UPDATE settings SET value=? WHERE name='wifiOnly'", arrayOf(if (wifiOnly) 1 else 0))
      db.execSQL("UPDATE settings SET value=? WHERE name='limitBytes'", arrayOf(limit))
      db.setTransactionSuccessful()
    } finally { db.endTransaction() }
    jobs().filter { it.state in listOf("queued", "downloading", "waiting") }.forEach { schedule(it, ExistingWorkPolicy.REPLACE) }
  }
  @Synchronized private fun jobs(account: String? = null): List<DownloadJob> = db.query("downloads", arrayOf("id", "body"),
    if (account == null) null else "account=?", account?.let { arrayOf(it) }, null, null, "rowid DESC").use { cursor ->
    buildList {
      while (cursor.moveToNext()) {
        val id = cursor.getString(0)
        add(decodedJobs.getOrPut(id) { DownloadJob.parse(JSONObject(cursor.getString(1))) })
      }
    }
  }
  @Synchronized fun get(id: String): DownloadJob? = db.rawQuery("SELECT body FROM downloads WHERE id=?", arrayOf(id)).use {
    if (it.moveToFirst()) DownloadJob.parse(JSONObject(it.getString(0))) else null
  }
  @Synchronized fun put(job: DownloadJob) {
    db.insertWithOnConflict("downloads", null, ContentValues().apply {
      put("id", job.id); put("account", job.scope.accountKey); put("body", job.json().toString())
    }, SQLiteDatabase.CONFLICT_REPLACE).also { if (it == -1L) throw OfflineFailure("storage") }
    decodedJobs[job.id] = job
  }
  @Synchronized fun update(id: String, generation: String, change: (DownloadJob) -> DownloadJob): DownloadJob {
    val job = get(id)?.takeIf { it.generation == generation } ?: throw OfflineFailure("cancelled")
    return change(job).also(::put)
  }
  @Synchronized fun reserve(job: DownloadJob, version: OfflineVersion, mime: String): DownloadJob {
    val current = get(job.id)?.takeIf { it.generation == job.generation } ?: throw OfflineFailure("cancelled")
    if (current.etag != null && (current.etag != version.etag || current.length != version.length)) throw OfflineFailure("asset_changed")
    val reserved = jobs().filter { it.id != job.id }.sumOf { it.length }
    OfflineProtocol.reserve(reserved, version.length, setting("limitBytes"), root.usableSpace + current.offset)
    return current.copy(length = version.length, etag = version.etag, mimeType = mime, state = "downloading", error = null).also(::put)
  }
  fun file(id: String, complete: Boolean): File {
    if (!Regex("^[0-9a-f]{64}$").matches(id)) throw OfflineFailure("invalid_source")
    val candidate = File(root, id + if (complete) ".audio" else ".part")
    if (candidate.canonicalFile.parentFile != root.canonicalFile) throw OfflineFailure("storage")
    return candidate
  }
  @Synchronized fun enqueue(value: JSONObject): DownloadJob {
    if (clearing) throw OfflineFailure("cancelled")
    val scope = currentScope() ?: throw OfflineFailure("approval_required")
    val expected = parseScope(value.getJSONObject("expectedScope"))
    checkScope(expected)
    if (expected != scope) throw OfflineFailure("approval_required")
    fun text(key: String, required: Boolean = false): String? {
      if (value.isNull(key)) { if (required) throw OfflineFailure("invalid_source"); return null }
      val text = value.getString(key)
      if (text.length > 512 || (required && text.isBlank()) || text.any(Char::isISOControl)) throw OfflineFailure("invalid_source")
      return text
    }
    val track = text("trackId", true)!!; val asset = text("assetId", true)!!
    val kind = value.optString("resourceKind", "track")
    val media = value.optString("mediaKind", "music")
    if (media !in listOf("music", "podcast", "audiobook") || (kind == "episode" && media != "podcast")) throw OfflineFailure("invalid_source")
    val id = OfflineProtocol.id(scope, track, asset, kind)
    val spoken = SpokenDownloadProvenance.from(value.opt("spoken"), kind, media, track, asset)
    val existing = get(id)
    if (existing != null) {
      if (existing.mediaKind != media) throw OfflineFailure("provenance_conflict")
      val merged = SpokenDownloadProvenance.merge(existing.spoken, spoken)
      // Re-enqueue can add a newly known book relationship without touching verified bytes,
      // committed offsets, worker generation or completed state. Never replace a known relationship.
      return if (merged == existing.spoken) existing else existing.copy(spoken = merged).also(::put)
    }
    db.rawQuery("SELECT COUNT(*) FROM downloads", null).use {
      it.moveToFirst()
      if (it.getLong(0) >= 1000) throw OfflineFailure("download_limit")
    }
    val duration = if (value.isNull("durationSeconds")) null else value.getDouble("durationSeconds")
    if (duration != null && (!duration.isFinite() || duration < 0)) throw OfflineFailure("invalid_source")
    val job = DownloadJob(id, UUID.randomUUID().toString(), scope, track, asset, text("title", true)!!,
      text("artist"), text("album"), duration, resourceKind = kind, mediaKind = media, spoken = spoken)
    put(job); schedule(job, ExistingWorkPolicy.REPLACE)
    return job
  }
  @Synchronized fun retry(id: String) {
    if (clearing) throw OfflineFailure("cancelled")
    val old = get(id) ?: throw OfflineFailure("not_found")
    val scope = currentScope()?.takeIf { it.accountKey == old.scope.accountKey } ?: throw OfflineFailure("approval_required")
    if (old.state == "complete") return
    val reset = old.error in listOf("asset_changed", "corrupt")
    if (reset) { file(id, false).delete(); file(id, true).delete(); verified.remove(id) }
    val job = old.copy(generation = UUID.randomUUID().toString(), scope = scope, state = "queued", error = null, failures = 0,
      offset = if (reset) 0 else old.offset, length = if (reset) 0 else old.length,
      etag = if (reset) null else old.etag, sha256 = if (reset) null else old.sha256,
      expectedSha256 = if (reset) null else old.expectedSha256)
    put(job); schedule(job, ExistingWorkPolicy.REPLACE)
  }
  fun remove(id: String) {
    val job = synchronized(this) {
      val found = get(id) ?: return
      db.delete("downloads", "id=?", arrayOf(found.id)) // Invalidates workers before deleting bytes.
      decodedJobs.remove(found.id)
      verified.remove(found.id)
      found
    }
    WorkManager.getInstance(context).cancelUniqueWork("cadence-download-${job.id}")
    val lock = workerLock(job.id)
    // Do not hold the index monitor while waiting: active readers must observe deletion.
    if (!lock.tryLock(35, TimeUnit.SECONDS)) throw OfflineFailure("storage")
    try {
      for (complete in listOf(false, true)) {
        val path = file(job.id, complete)
        if (path.exists() && !path.delete()) throw OfflineFailure("storage")
      }
      syncDirectory()
    } finally { lock.unlock() }
  }
  fun clear() {
    cleanupLock.lock()
    try {
      clearing = true
      jobs().forEach { remove(it.id) }
      // Only owned content names under this private directory; no arbitrary path deletion.
      root.listFiles()?.filter { Regex("^[0-9a-f]{64}\\.(audio|part)$").matches(it.name) }?.forEach {
        if (it.canonicalFile.parentFile != root.canonicalFile || !it.delete()) throw OfflineFailure("storage")
      }
    } finally { clearing = false; cleanupLock.unlock() }
  }
  fun schedule(job: DownloadJob, policy: ExistingWorkPolicy) {
    val constraints = Constraints.Builder().setRequiredNetworkType(if (setting("wifiOnly") == 1L) NetworkType.UNMETERED else NetworkType.CONNECTED)
      .setRequiresStorageNotLow(true).build()
    val request = OneTimeWorkRequestBuilder<OfflineDownloadWorker>()
      .setInputData(Data.Builder().putString("id", job.id).putString("generation", job.generation).build())
      .setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 60, TimeUnit.SECONDS).build()
    WorkManager.getInstance(context).enqueueUniqueWork("cadence-download-${job.id}", policy, request)
  }
  fun hashFile(file: File, scope: OfflineScope, active: () -> Unit = {}): String {
    val digest = MessageDigest.getInstance("SHA-256")
    FileInputStream(file).use { input ->
      val buffer = ByteArray(128 * 1024)
      while (true) {
        active(); checkScope(scope)
        val read = input.read(buffer)
        if (read == -1) break
        digest.update(buffer, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }
  /** Called under the per-download worker lock after hashing and publishing this file. */
  @Synchronized fun completeVerified(id: String, generation: String, sha: String, path: File) {
    val job = update(id, generation) { it.copy(state = "complete", sha256 = sha, error = null, failures = 0) }
    if (path.isFile && path.length() == job.length) verified[id] = job.length to path.lastModified()
  }
  fun verifiedFile(id: String): File {
    if (get(id)?.state != "complete") throw OfflineFailure("not_downloaded")
    return workerLock(id).withLock {
      val job = get(id)?.takeIf { it.state == "complete" && it.sha256 != null } ?: throw OfflineFailure("not_downloaded")
      val scope = currentScope()?.takeIf { it.accountKey == job.scope.accountKey } ?: throw OfflineFailure("approval_required")
      checkScope(scope)
      val path = file(id, true)
      val stamp = path.length() to path.lastModified()
      if (!path.isFile || stamp.first != job.length || (verified[id] != stamp && hashFile(path, scope) != job.sha256)) {
        verified.remove(id)
        update(id, job.generation) { it.copy(state = "error", error = "corrupt") }
        throw OfflineFailure("corrupt")
      }
      checkScope(scope)
      synchronized(this) {
        val current = get(id)
        if (current?.generation != job.generation || current.state != "complete") throw OfflineFailure("not_downloaded")
        verified[id] = stamp
      }
      path
    }
  }
  fun syncDirectory() {
    val descriptor = Os.open(root.path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW, 0)
    try { Os.fsync(descriptor) } finally { Os.close(descriptor) }
  }
  fun snapshot(): JSONObject {
    val account = currentScope()?.accountKey
    if (account == null) clear() // Durable logout tombstone cannot resurrect another account's files.
    else {
      // A progress poll runs every second. The persisted account column already contains the exact
      // scope key; only decode jobs belonging to this account and only once per poll.
      val staleIds = db.rawQuery("SELECT id FROM downloads WHERE account<>?", arrayOf(account)).use { cursor ->
        buildList { while (cursor.moveToNext()) add(cursor.getString(0)) }
      }
      staleIds.forEach(::remove)
    }
    val visible = if (account == null) emptyList() else jobs(account)
    return JSONObject().put("available", true).put("wifiOnly", setting("wifiOnly") == 1L)
      .put("limitBytes", setting("limitBytes")).put("usedBytes", visible.sumOf { if (it.state == "complete") it.length else it.offset })
      .put("reservedBytes", visible.sumOf { it.length }).put("freeBytes", root.usableSpace)
      .put("items", JSONArray(visible.map { job -> JSONObject().put("id", job.id).put("trackId", job.trackId)
        .put("assetId", job.assetId).put("title", job.title).put("artist", job.artist ?: JSONObject.NULL)
        .put("resourceKind", job.resourceKind).put("mediaKind", job.mediaKind)
        .put("spoken", job.spoken?.json() ?: JSONObject.NULL)
        .put("album", job.album ?: JSONObject.NULL).put("durationSeconds", job.durationSeconds ?: JSONObject.NULL).put("durationKind", job.durationKind)
        .put("state", job.state).put("downloadedBytes", job.offset).put("totalBytes", job.length)
        .put("error", job.error ?: JSONObject.NULL) }))
  }
  fun playback(id: String): JSONObject {
    val scope = currentScope() ?: throw OfflineFailure("approval_required")
    verifiedFile(id)
    val job = get(id) ?: throw OfflineFailure("not_found")
    if (job.scope.accountKey != scope.accountKey) throw OfflineFailure("approval_required")
    val value = JSONObject().put("id", SpokenDownloadProvenance.logicalId(job.resourceKind, job.mediaKind, job.trackId, job.assetId))
      .put("downloadId", job.id).put("trackId", job.trackId).put("assetId", job.assetId).put("resourceKind", job.resourceKind)
      .put("spoken", job.spoken?.json() ?: JSONObject.NULL)
      .put("title", job.title).put("artist", job.artist ?: JSONObject.NULL)
      .put("albumTitle", job.album ?: JSONObject.NULL).put("durationSeconds", job.durationSeconds ?: JSONObject.NULL).put("durationKind", job.durationKind).put("mediaKind", job.mediaKind)
      .put("source", JSONObject().put("kind", "offline").put("uri", Uri.Builder().scheme("content")
        .authority(context.packageName + ".offline").appendPath("media").appendPath(id).build().toString()).put("headers", JSONObject()))
    checkScope(scope)
    return value
  }
}
