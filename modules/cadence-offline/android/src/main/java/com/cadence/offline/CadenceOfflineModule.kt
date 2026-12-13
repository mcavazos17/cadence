package com.cadence.offline

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Coroutine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.runBlocking
import expo.modules.audio.AudioPlaylist
import org.json.JSONObject

class CadenceOfflineModule : Module() {
  private fun result(action: (OfflineStore) -> Any?): String = try {
    val context = appContext.reactContext ?: throw OfflineFailure("unavailable")
    JSONObject().put("ok", true).put("value", action(OfflineStore.get(context)) ?: JSONObject.NULL).toString()
  } catch (failure: Exception) {
    JSONObject().put("ok", false).put("code", (failure as? OfflineFailure)?.reason ?: "storage").toString()
  }
  override fun definition() = ModuleDefinition {
    Name("CadenceOffline")
    Function("version") { 1 }
    Function("journalAttach") { playlist: AudioPlaylist, descriptor: String ->
      if (descriptor.length <= 65536) appContext.reactContext?.let { QueueJournal.get(it).attach(playlist, descriptor) }
    }
    Function("journalDetach") { playlist: AudioPlaylist ->
      runBlocking(appContext.mainQueue.coroutineContext) { appContext.reactContext?.let { QueueJournal.get(it).detach(playlist) } }
    }
    Function("journalSetSpoken") { playlist: AudioPlaylist, descriptor: String? ->
      try { runBlocking(appContext.mainQueue.coroutineContext) {
        appContext.reactContext?.let { QueueJournal.get(it).setSpoken(playlist, descriptor) } ?: false
      } } catch (_: Exception) { false }
    }
    AsyncFunction("journalRead") Coroutine { -> withContext(Dispatchers.IO) { result {
      runBlocking(appContext.mainQueue.coroutineContext) { QueueJournal.get(appContext.reactContext!!).checkpointNow() }
      QueueJournal.get(appContext.reactContext!!).read()
    } } }
    AsyncFunction("journalPrepareReapproval") Coroutine { -> withContext(Dispatchers.IO) { result {
      val journal = QueueJournal.get(appContext.reactContext!!)
      runBlocking(appContext.mainQueue.coroutineContext) { journal.checkpointNow() }
      journal.prepareReapproval()
    } } }
    AsyncFunction("journalClear") Coroutine { -> withContext(Dispatchers.IO) { result {
      QueueJournal.get(appContext.reactContext!!).clear(); null
    } } }
    AsyncFunction("scope") Coroutine { -> withContext(Dispatchers.IO) { result { it.currentScope()?.let(::scopeJson) } } }
    AsyncFunction("snapshot") Coroutine { -> withContext(Dispatchers.IO) { result { it.snapshot() } } }
    AsyncFunction("enqueue") Coroutine { descriptor: String -> withContext(Dispatchers.IO) { result {
      if (descriptor.length > 8192) throw OfflineFailure("invalid_source")
      val value = JSONObject(descriptor)
      val scope = parseScope(value.getJSONObject("expectedScope"))
      it.currentScope()
      it.requireDownloadPermission(scope, value.getString("trackId"), value.getString("assetId"), value.optString("resourceKind", "track"))
      it.enqueue(value); it.snapshot()
    } } }
    AsyncFunction("configure") Coroutine { wifiOnly: Boolean, limitBytes: Double -> withContext(Dispatchers.IO) { result {
      if (!limitBytes.isFinite() || limitBytes % 1 != 0.0) throw OfflineFailure("storage_limit")
      it.configure(wifiOnly, limitBytes.toLong()); it.snapshot()
    } } }
    AsyncFunction("retry") Coroutine { id: String -> withContext(Dispatchers.IO) { result {
      val job = it.get(id) ?: throw OfflineFailure("not_found")
      if (job.state != "complete") {
        val scope = it.currentScope() ?: throw OfflineFailure("approval_required")
        it.requireDownloadPermission(scope, job.trackId, job.assetId, job.resourceKind)
        it.retry(id)
      }
      it.snapshot()
    } } }
    AsyncFunction("remove") Coroutine { id: String -> withContext(Dispatchers.IO) { result { it.remove(id); it.snapshot() } } }
    AsyncFunction("clear") Coroutine { -> withContext(Dispatchers.IO) { result { it.clear(); it.snapshot() } } }
    AsyncFunction("playback") Coroutine { id: String -> withContext(Dispatchers.IO) { result { it.playback(id) } } }
  }
}
