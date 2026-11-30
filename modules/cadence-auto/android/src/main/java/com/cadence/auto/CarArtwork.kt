package com.cadence.auto

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import java.security.MessageDigest

/** Only individually published artwork can be opened outside Cadence. Folder icons are public app resources. */
internal class CarArtwork(private val context: Context) {
  private data class Grant(val icon: Int, val readers: MutableSet<String> = mutableSetOf())
  private val grants = LinkedHashMap<String, Grant>(64, .75f, true)
  private val clients = mutableSetOf<String>()
  private var nowPlaying: String? = null
  private val base = Uri.Builder().scheme(ContentResolver.SCHEME_CONTENT)
    .authority(context.packageName + ".carart").appendPath("art").build()

  fun connected(packageName: String) {
    clients.add(packageName)
    nowPlaying?.let { key -> grants[key]?.let { grant(key, it, listOf(packageName)) } }
  }

  private fun grant(key: String, entry: Grant, recipients: Collection<String>): Uri {
    val uri = base.buildUpon().appendPath(key).build()
    for (name in recipients) {
      if (!entry.readers.contains(name)) {
        context.grantUriPermission(name, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        entry.readers.add(name)
      }
    }
    return uri
  }

  fun uri(key: String, icon: Int, client: String? = null, playing: Boolean = false): Uri {
    if (playing) nowPlaying = key.takeIf { validKey.matches(it) }
    if (!validKey.matches(key)) return Uri.Builder().scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
      .authority(context.packageName).appendPath("drawable").appendPath(context.resources.getResourceEntryName(icon)).build()
    val entry = grants.getOrPut(key) { Grant(icon) }
    if (grants.size > 512) {
      val oldest = grants.keys.first { it != nowPlaying && it != key }
      grants.remove(oldest)
      context.revokeUriPermission(base.buildUpon().appendPath(oldest).build(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    return grant(key, entry, if (client != null && client in clients) listOf(client) else clients)
  }

  fun fallback(key: String): Int? = grants[key]?.icon
  fun close() {
    context.revokeUriPermission(base, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    grants.clear()
    clients.clear()
  }

  companion object {
    val validKey = Regex("[a-f0-9]{64}")
    fun key(value: String): String {
      require(value.length in 1..8192)
      val bytes = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
      val digits = "0123456789abcdef"
      return buildString(64) {
        for (byte in bytes) { val i = byte.toInt() and 255; append(digits[i ushr 4]); append(digits[i and 15]) }
      }
    }
    fun icon(name: String): Int = when (name) {
      "books" -> R.drawable.cadence_car_books
      "podcasts" -> R.drawable.cadence_car_podcasts
      "downloads" -> R.drawable.cadence_car_downloads
      "songs" -> R.drawable.cadence_car_songs
      "albums" -> R.drawable.cadence_car_albums
      "artists" -> R.drawable.cadence_car_artists
      "playlists" -> R.drawable.cadence_car_playlists
      "queue" -> R.drawable.cadence_car_queue
      "recent" -> R.drawable.cadence_car_recent
      "next" -> R.drawable.cadence_car_next
      else -> R.drawable.cadence_car_music
    }
  }
}
