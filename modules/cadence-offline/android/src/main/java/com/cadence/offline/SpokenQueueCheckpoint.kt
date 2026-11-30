package com.cadence.offline

import org.json.JSONArray
import org.json.JSONObject

/** A credential-free progress lane attached to the existing player's queue identity. */
internal data class SpokenQueueContext(val bindingId: String, val kind: String, val entityId: String,
  val playbackSessionId: String, val baseRevision: Long, val epoch: Long, val partIds: List<String>, val lastPartId: String) {
  fun json(): JSONObject = JSONObject().put("bindingId", bindingId).put("entity", JSONObject().put("kind", kind).put("id", entityId))
    .put("playbackSessionId", playbackSessionId).put("baseRevision", baseRevision).put("epoch", epoch)
    .put("partIds", JSONArray(partIds)).put("lastPartId", lastPartId)
  fun checkQueue(refs: JSONArray) {
    if (refs.length() != partIds.size) throw OfflineFailure("invalid_source")
    for (index in partIds.indices) {
      val item = refs.getJSONObject(index)
      if (item.getString("id") != partIds[index] || item.getString("mediaKind") != if (kind == "books") "audiobook" else "podcast") {
        throw OfflineFailure("invalid_source")
      }
    }
    if (kind != "books" && (partIds.size != 1 || partIds[0] != entityId || lastPartId != entityId)) throw OfflineFailure("invalid_source")
  }
  companion object {
    const val MAX_SAFE = 9007199254740991L
    private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private fun id(value: String) = value.takeIf(uuid::matches) ?: throw OfflineFailure("invalid_source")
    fun integer(value: JSONObject, key: String, min: Long = 0, max: Long = MAX_SAFE): Long {
      val number = value.opt(key) as? Number ?: throw OfflineFailure("invalid_source")
      val result = number.toLong()
      if (result !in min..max || number.toDouble() != result.toDouble()) throw OfflineFailure("invalid_source")
      return result
    }
    fun parse(value: JSONObject): SpokenQueueContext {
      val entity = value.getJSONObject("entity")
      val kind = entity.getString("kind")
      val parts = value.getJSONArray("partIds")
      if (kind !in listOf("books", "episodes", "rss") || parts.length() !in 1..100) throw OfflineFailure("invalid_source")
      val ids = (0 until parts.length()).map { id(parts.getString(it)) }
      if (ids.distinct().size != ids.size) throw OfflineFailure("invalid_source")
      return SpokenQueueContext(id(value.getString("bindingId")), kind, id(entity.getString("id")), id(value.getString("playbackSessionId")),
        integer(value, "baseRevision"), integer(value, "epoch"), ids, id(value.getString("lastPartId")))
    }
    fun checkpoint(value: JSONObject, refs: JSONArray): JSONObject {
      val context = parse(value).also { it.checkQueue(refs) }
      val part = id(value.getString("partId"))
      if (part !in context.partIds || value.getString("action") != "seek") throw OfflineFailure("invalid_source")
      return context.json().put("sequence", integer(value, "sequence", 1)).put("partId", part)
        .put("positionMs", integer(value, "positionMs", max = 31_536_000_000)).put("action", "seek")
    }
  }
}

/** Native clock/player events call this while JS is suspended. Paused reads do not invent progress. */
internal class SpokenQueueCheckpoint(context: SpokenQueueContext, sequenceFloor: Long = 0) {
  var context = context
    private set
  private var sequence = sequenceFloor
  private var last: JSONObject? = null
  init { if (sequenceFloor !in 0..SpokenQueueContext.MAX_SAFE) throw OfflineFailure("invalid_source") }
  fun anchor(next: SpokenQueueContext, floor: Long) {
    if (floor !in 0..SpokenQueueContext.MAX_SAFE || next.bindingId != context.bindingId || next.entityId != context.entityId ||
      next.kind != context.kind || next.playbackSessionId != context.playbackSessionId || next.partIds != context.partIds || next.lastPartId != context.lastPartId ||
      next.baseRevision < context.baseRevision || next.epoch < context.epoch) throw OfflineFailure("invalid_source")
    if (context != next) last = null
    context = next; sequence = maxOf(sequence, floor)
  }
  fun capture(index: Int, positionMs: Long): JSONObject {
    if (index !in context.partIds.indices || positionMs !in 0..31_536_000_000) throw OfflineFailure("invalid_source")
    val part = context.partIds[index]
    last?.let { if (it.getString("partId") == part && it.getLong("positionMs") == positionMs && it.getLong("sequence") == sequence) return JSONObject(it.toString()) }
    if (sequence == SpokenQueueContext.MAX_SAFE) throw OfflineFailure("invalid_source")
    val next = context.json().put("sequence", ++sequence).put("partId", part).put("positionMs", positionMs).put("action", "seek")
    last = next
    return JSONObject(next.toString())
  }
}
