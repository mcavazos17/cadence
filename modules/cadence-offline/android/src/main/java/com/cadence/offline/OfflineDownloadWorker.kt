package com.cadence.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.work.ExistingWorkPolicy
import androidx.work.Worker
import androidx.work.WorkerParameters
import okhttp3.Call
import org.json.JSONObject
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit

/** Credential-free WorkManager input; every authenticated open uses the single native broker. */
class OfflineDownloadWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
  @Volatile private var activeCall: Call? = null
  override fun onStopped() { activeCall?.cancel() }
  override fun doWork(): Result {
    val id = inputData.getString("id") ?: return Result.failure()
    val generation = inputData.getString("generation") ?: return Result.failure()
    val store = try { OfflineStore.get(applicationContext) } catch (_: Exception) { return Result.failure() }
    val lock = store.workerLock(id)
    if (!lock.tryLock()) return Result.retry()
    try {
      var job = store.get(id)?.takeIf { it.generation == generation && it.state != "complete" } ?: return Result.success()
      fun active() {
        if (isStopped || store.get(id)?.generation != generation) throw OfflineFailure("cancelled")
        store.checkScope(job.scope)
      }
      fun connected() {
        active()
        if (store.setting("wifiOnly") == 1L) {
          val manager = applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
          val network = manager.activeNetwork?.let(manager::getNetworkCapabilities)
          if (network?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) != true || manager.isActiveNetworkMetered) {
            throw OfflineFailure("waiting_wifi")
          }
        }
      }
      fun access(rejected: String?): String {
        active()
        val scope = scopeJson(job.scope).put("streamUrl", OfflineProtocol.streamUrl(job.scope, job.trackId, job.assetId, job.resourceKind))
        return (nativeValue(store.broker.authorizeDownload(scope.toString(), rejected)) as? JSONObject)
          ?.getString("accessToken") ?: throw OfflineFailure("approval_required")
      }
      val transport = OfflineTransport(job.scope, job.trackId, job.assetId, job.resourceKind, ::access, ::connected, { activeCall = it })
      try {
        // Load/check local scope before the first network operation, including a process restart.
        store.currentScope()
        connected()
        transport.permission()
        val identity = transport.identity()
        if (job.expectedSha256 != null && job.expectedSha256 != identity.sha256) throw OfflineFailure("asset_changed")
        job = store.update(id, generation) { it.copy(expectedSha256 = identity.sha256) }
        transport.head().use { response ->
          val version = OfflineProtocol.version(response.code, OfflineTransport.headers(response))
          if (identity.version != version) throw OfflineFailure("asset_changed")
          job = store.reserve(job, version, response.header("Content-Type")?.substringBefore(';') ?: "application/octet-stream")
        }
        activeCall = null
        val complete = store.file(id, true)
        val partial = store.file(id, false)
        // Recover a process death after atomic rename but before committing complete metadata.
        if (complete.isFile && complete.length() == job.length && job.offset == job.length) {
          val sha = store.hashFile(complete, job.scope, ::active)
          OfflineProtocol.verifyDigest(job.expectedSha256, sha)
          store.update(id, generation) { it.copy(state = "complete", sha256 = sha, error = null, failures = 0) }
          return Result.success()
        }
        val offset = OfflineProtocol.recoverOffset(job.offset, if (partial.exists()) partial.length() else 0, job.length)
        RandomAccessFile(partial, "rw").use { file ->
          file.setLength(offset)
          file.fd.sync()
        }
        job = store.update(id, generation) { it.copy(offset = offset) }
        val deadline = System.nanoTime() + TimeUnit.MINUTES.toNanos(4)
        while (job.offset < job.length && System.nanoTime() < deadline) {
          connected()
          if (store.root.usableSpace < OfflineProtocol.CHUNK_BYTES + OfflineProtocol.FREE_RESERVE_BYTES) throw OfflineFailure("storage_limit")
          val start = job.offset
          val end = minOf(job.length - 1, start + OfflineProtocol.CHUNK_BYTES - 1)
          transport.range(identity.version, start, end).use { response ->
            OfflineTransport.writeRange(response, identity.version, start, end, partial, ::connected)
          }
          activeCall = null
          active()
          job = store.update(id, generation) { it.copy(offset = end + 1, state = "downloading", error = null, failures = 0) }
        }
        if (job.offset == job.length) {
          val sha = store.hashFile(partial, job.scope, ::active)
          OfflineProtocol.verifyDigest(job.expectedSha256, sha)
          active()
          if (partial.length() != job.length || !partial.renameTo(complete)) throw OfflineFailure("storage")
          store.syncDirectory()
          active()
          store.update(id, generation) { it.copy(state = "complete", sha256 = sha, error = null, failures = 0) }
        } else {
          job = store.update(id, generation) { it.copy(state = "queued") }
          // Bounded worker slices avoid long-running dataSync/foreground-service quotas.
          store.schedule(job, ExistingWorkPolicy.APPEND_OR_REPLACE)
        }
        return Result.success()
      } catch (failure: Exception) {
        if (isStopped || store.get(id)?.generation != generation) return Result.success()
        val reason = (failure as? OfflineFailure)?.reason ?: if (store.root.usableSpace < OfflineProtocol.FREE_RESERVE_BYTES) "storage_limit" else "network"
        if (reason == "cancelled") return Result.success()
        val terminal = reason in listOf("asset_changed", "approval_required", "invalid_source", "redirect_rejected", "server_response", "storage", "corrupt", "unsupported", "downloads_disabled")
        val failed = store.update(id, generation) { current -> current.copy(
          state = if (terminal || current.failures >= 7) "error" else "waiting", error = reason,
          failures = if (reason in listOf("waiting_wifi", "storage_limit")) current.failures else current.failures + 1) }
        return if (failed.state == "error") Result.failure() else Result.retry()
      }
    } catch (_: Exception) {
      return Result.failure()
    } finally {
      activeCall?.cancel(); activeCall = null
      lock.unlock()
    }
  }
}
