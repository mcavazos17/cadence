package com.cadence.offline

import org.json.JSONObject
import java.util.Locale

/** Account/file identity stays in DownloadJob; this is an optional, ID-only spoken relationship. */
internal data class SpokenDownloadProvenance(val kind: String, val entityId: String, val lastPartId: String) {
  fun json(): JSONObject = JSONObject().put("entity", JSONObject().put("kind", kind).put("id", entityId)).put("lastPartId", lastPartId)
  companion object {
    private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private fun id(value: String): String = value.takeIf(uuid::matches)?.lowercase(Locale.ROOT) ?: throw OfflineFailure("invalid_source")
    fun from(raw: Any?, resourceKind: String, mediaKind: String, trackId: String, assetId: String): SpokenDownloadProvenance? {
      val track = id(trackId); val asset = id(assetId)
      if (raw == null || raw == JSONObject.NULL) {
        // These one-part identities are already proven by their exact source identity.
        return when {
          resourceKind == "episode" && mediaKind == "podcast" && track == asset -> SpokenDownloadProvenance("rss", track, track)
          resourceKind == "track" && mediaKind == "podcast" -> SpokenDownloadProvenance("episodes", asset, asset)
          resourceKind == "track" && mediaKind in listOf("music", "audiobook") -> null
          else -> throw OfflineFailure("invalid_source")
        }
      }
      val value = raw as? JSONObject ?: throw OfflineFailure("invalid_source")
      val entity = value.getJSONObject("entity")
      val result = SpokenDownloadProvenance(entity.getString("kind"), id(entity.getString("id")), id(value.getString("lastPartId")))
      val valid = when {
        resourceKind == "track" && mediaKind == "audiobook" -> result.kind == "books"
        resourceKind == "track" && mediaKind == "podcast" -> result.kind == "episodes" && result.entityId == asset && result.lastPartId == asset
        resourceKind == "episode" && mediaKind == "podcast" -> track == asset && result.kind == "rss" && result.entityId == track && result.lastPartId == track
        else -> false
      }
      if (!valid) throw OfflineFailure("invalid_source")
      return result
    }
    fun merge(existing: SpokenDownloadProvenance?, incoming: SpokenDownloadProvenance?): SpokenDownloadProvenance? {
      if (existing != null && incoming != null && existing != incoming) throw OfflineFailure("provenance_conflict")
      return existing ?: incoming
    }
    fun logicalId(resourceKind: String, mediaKind: String, trackId: String, assetId: String): String =
      id(if (resourceKind == "track" && mediaKind in listOf("audiobook", "podcast")) assetId else trackId)
  }
}
