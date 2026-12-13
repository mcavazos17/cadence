package com.cadence.offline

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI

/** Allowlist serialization: URLs, headers, tokens and display metadata never enter the journal. */
internal object QueueJournalModel {
  class ApprovedCapture(private val generation: Long, state: JSONObject) {
    private val references = state.getJSONArray("items").toString()
    fun matches(captureGeneration: Long, state: JSONObject): Boolean =
      generation == captureGeneration && references == state.getJSONArray("items").toString()
  }
  fun envelope(scope: OfflineScope, state: JSONObject, reapproval: Boolean = false): JSONObject =
    JSONObject().put("version", 1).put("scope", scopeJson(scope)).put("state", state).also {
      if (reapproval && streamedMusic(state)) it.put("reapproval", true)
    }
  private fun streamedMusic(state: JSONObject): Boolean {
    if (state.has("spoken")) return false
    val items = state.getJSONArray("items")
    return (0 until items.length()).all { index ->
      val ref = items.getJSONObject(index)
      ref.getString("kind") == "track" && ref.getString("mediaKind") == "music"
    }
  }
  private fun document(read: () -> ByteArray?): JSONObject? {
    val value = JSONObject(String(read() ?: return null, Charsets.UTF_8))
    if (value.getInt("version") != 1) throw OfflineFailure("storage")
    return value
  }
  /** Only the verified current owner can opt its existing journal into one fresh approval. */
  fun prepareReapproval(scope: OfflineScope?, read: () -> ByteArray?, check: (OfflineScope) -> Unit,
    write: (JSONObject) -> Unit): Boolean {
    if (scope == null) return false
    val value = document(read) ?: return false
    check(scope)
    if (parseScope(value.getJSONObject("scope")) != scope) return false
    val state = validateState(value.getJSONObject("state"))
    if (!streamedMusic(state)) return false
    write(envelope(scope, state, reapproval = true))
    return true
  }
  /** An unreadable journal stays available for retry. Only a verified foreign scope is discarded here. */
  fun readScopedState(scope: OfflineScope?, read: () -> ByteArray?, check: (OfflineScope) -> Unit, discard: () -> Unit,
    writeRebound: (JSONObject) -> Unit): JSONObject? {
    if (scope == null) return null
    val value = document(read) ?: return null
    val previous = parseScope(value.getJSONObject("scope"))
    check(scope)
    if (previous == scope) return validateState(value.getJSONObject("state"))
    if (value.opt("reapproval") == true && previous.copy(sessionId = scope.sessionId) == scope) {
      val state = validateState(value.getJSONObject("state"))
      if (streamedMusic(state)) {
        writeRebound(envelope(scope, state))
        return state
      }
    }
    discard()
    return null
  }
  private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
  private val download = Regex("^[0-9a-f]{64}$")
  private fun id(value: String): String = value.takeIf(uuid::matches) ?: throw OfflineFailure("invalid_source")
  private fun durationMs(item: JSONObject): Long? = if (!item.has("durationMs")) null
    else SpokenQueueContext.integer(item, "durationMs", max = 31_536_000_000)
  private fun estimated(item: JSONObject): Boolean {
    val declared = if (item.has("durationKind")) item.getString("durationKind") else null
    if (declared != null && declared !in listOf("exact", "estimate")) throw OfflineFailure("invalid_source")
    // Older offline podcast references may contain RSS publisher estimates. Fresh
    // imported-file resolution supplies explicit exact metadata before restoring.
    return item.getString("kind") == "episode" || declared == "estimate" ||
      (item.getString("kind") == "offline" && item.getString("mediaKind") == "podcast" && declared == null)
  }
  private fun copyDuration(input: JSONObject, ref: JSONObject) {
    val typed = JSONObject(ref.toString())
    if (input.has("durationKind")) typed.put("durationKind", input.get("durationKind"))
    val estimate = estimated(typed)
    ref.put("durationKind", if (estimate) "estimate" else "exact")
    if (!estimate) durationMs(input)?.let { ref.put("durationMs", it) }
  }
  /** Imported durations are exact; RSS estimates never limit decoded playback. */
  fun boundPositionMs(refs: JSONArray, index: Int, positionMs: Long, decodedDurationMs: Long? = null): Long {
    if (index !in 0 until refs.length() || positionMs < 0) throw OfflineFailure("invalid_source")
    val item = refs.getJSONObject(index)
    val bound = if (estimated(item)) decodedDurationMs?.takeIf { it in 1..31_536_000_000 }
      else durationMs(item)
    return minOf(positionMs, bound ?: 31_536_000_000)
  }
  fun references(raw: String, scope: OfflineScope, authority: String): JSONArray {
    if (raw.length > 65536) throw OfflineFailure("invalid_source")
    val input = JSONObject(raw).getJSONArray("items")
    if (input.length() !in 1..100) throw OfflineFailure("invalid_source")
    return JSONArray().apply { for (index in 0 until input.length()) {
      val item = input.getJSONObject(index)
      val uri = URI(item.getString("uri"))
      val kind = item.getString("kind")
      val media = item.getString("mediaKind")
      if (media !in listOf("music", "podcast", "audiobook") || uri.rawUserInfo != null || uri.rawFragment != null) throw OfflineFailure("invalid_source")
      val ref = JSONObject().put("id", id(item.getString("id"))).put("mediaKind", media)
      if (kind == "offline") {
        val key = uri.rawPath.removePrefix("/media/")
        if (uri.scheme != "content" || uri.rawAuthority != authority || uri.rawQuery != null ||
          uri.rawPath != "/media/$key" || !download.matches(key)) throw OfflineFailure("invalid_source")
        ref.put("kind", "offline").put("downloadId", key)
      } else {
        if (kind != "remote" || uri.scheme != "https" || "${uri.scheme}://${uri.rawAuthority}" != scope.origin.removeSuffix("/")) throw OfflineFailure("invalid_source")
        val parts = uri.rawPath.split('/')
        if (parts.size == 7 && parts.take(5) == listOf("", "api", "mobile", "v1", "tracks") && parts[6] == "stream") {
          ref.put("kind", "track").put("trackId", id(parts[5]))
          if (uri.rawQuery != null) {
            val asset = uri.rawQuery.removePrefix("asset=")
            if (uri.rawQuery != "asset=$asset") throw OfflineFailure("invalid_source")
            ref.put("assetId", id(asset))
          }
        } else if (parts.size == 8 && parts.take(6) == listOf("", "api", "mobile", "v1", "podcasts", "episodes") && parts[7] == "stream" && uri.rawQuery == null && media == "podcast") {
          ref.put("kind", "episode").put("episodeId", id(parts[6]))
        } else throw OfflineFailure("invalid_source")
      }
      copyDuration(item, ref)
      put(ref)
    } }
  }
  fun validateRefs(input: JSONArray): JSONArray {
    if (input.length() !in 1..100) throw OfflineFailure("invalid_source")
    return JSONArray().apply { for (index in 0 until input.length()) {
      val item = input.getJSONObject(index)
      val media = item.getString("mediaKind")
      if (media !in listOf("music", "podcast", "audiobook")) throw OfflineFailure("invalid_source")
      val ref = JSONObject().put("id", id(item.getString("id"))).put("mediaKind", media).put("kind", item.getString("kind"))
      when (item.getString("kind")) {
        "track" -> { ref.put("trackId", id(item.getString("trackId"))); if (item.has("assetId")) ref.put("assetId", id(item.getString("assetId"))) }
        "episode" -> { if (media != "podcast") throw OfflineFailure("invalid_source"); ref.put("episodeId", id(item.getString("episodeId"))) }
        "offline" -> { val key = item.getString("downloadId"); if (!download.matches(key)) throw OfflineFailure("invalid_source"); ref.put("downloadId", key) }
        else -> throw OfflineFailure("invalid_source")
      }
      copyDuration(item, ref)
      put(ref)
    } }
  }
  fun state(refs: JSONArray, index: Int, position: Double, rate: Double, repeat: String, shuffle: Boolean,
    backward: Double, forward: Double): JSONObject {
    if (index !in 0 until refs.length() || !position.isFinite() || position !in 0.0..31536000.0 ||
      !rate.isFinite() || rate !in 0.5..2.0 || repeat !in listOf("off", "one", "all") ||
      !backward.isFinite() || !forward.isFinite() || backward !in 5.0..120.0 || forward !in 5.0..120.0) throw OfflineFailure("invalid_source")
    val cleanRefs = validateRefs(refs)
    val boundedPosition = minOf(position, durationMs(cleanRefs.getJSONObject(index))?.div(1000.0) ?: position)
    return JSONObject().put("items", cleanRefs).put("index", index).put("positionSeconds", boundedPosition)
      .put("rate", rate).put("repeat", repeat).put("shuffle", shuffle).put("skipBackwardSeconds", backward).put("skipForwardSeconds", forward)
  }
  fun validateState(value: JSONObject): JSONObject = state(value.getJSONArray("items"), value.getInt("index"), value.getDouble("positionSeconds"),
    value.getDouble("rate"), value.getString("repeat"), value.getBoolean("shuffle"), value.getDouble("skipBackwardSeconds"), value.getDouble("skipForwardSeconds")).also {
      if (!value.isNull("spoken")) it.put("spoken", SpokenQueueContext.checkpoint(value.getJSONObject("spoken"), it.getJSONArray("items")))
    }
}
