package com.cadence.auto

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.CompletableFuture
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** A read-only pipe for a single granted cover. Host-facing URIs contain no paths or credentials. */
class CarArtworkProvider : ContentProvider() {
  private val main = Handler(Looper.getMainLooper())
  private val workers = ThreadPoolExecutor(3, 3, 20, TimeUnit.SECONDS, ArrayBlockingQueue(96)).apply { allowCoreThreadTimeOut(true) }
  private val placeholders = mutableMapOf<Int, ByteArray>()

  override fun onCreate() = true
  private fun key(uri: Uri): String? = uri.lastPathSegment?.takeIf {
    CarArtwork.validKey.matches(it) && uri.scheme == "content" && uri.authority == context?.packageName + ".carart" &&
      uri.encodedPath == "/art/$it" && uri.query == null && uri.fragment == null
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val app = context ?: throw FileNotFoundException()
    val key = key(uri) ?: throw FileNotFoundException()
    if (mode != "r") throw FileNotFoundException("Read only")
    val pipe = ParcelFileDescriptor.createReliablePipe()
    try {
      workers.execute {
        try {
          val result = CompletableFuture<Pair<String?, Int>?>()
          main.post {
            val browser = CadenceCarBrowser.bound
            if (browser == null) result.complete(null)
            else browser.resolveArtwork(key) { result.complete(it) }
          }
          val (fileUri, icon) = result.get(31, TimeUnit.SECONDS) ?: throw FileNotFoundException()
          val bytes = fileUri?.let { cachedImage(app, it) } ?: placeholder(app, icon)
          ParcelFileDescriptor.AutoCloseOutputStream(pipe[1]).use { it.write(bytes) }
        } catch (_: Exception) {
          runCatching { pipe[1].closeWithError("Artwork unavailable") }
        }
      }
    } catch (_: RejectedExecutionException) {
      pipe.forEach { it.close() }
      throw FileNotFoundException("Artwork busy")
    }
    return pipe[0]
  }

  // The authenticated JS cache owns these files and deletes them on an account change.
  // Recheck its live manifest and allowlist both directory and filename before opening.
  private fun cachedImage(app: Context, raw: String): ByteArray? = runCatching {
    val uri = Uri.parse(raw)
    if (uri.scheme != "file" || !uri.authority.isNullOrEmpty() || uri.query != null || uri.fragment != null) return null
    val base = File(app.cacheDir.canonicalFile, "cadence-covers")
    val file = File(uri.path ?: return null).canonicalFile
    val dir = file.parentFile ?: return null
    if (dir.parentFile != base || !cacheFolder.matches(dir.name) || !coverFile.matches(file.name)) return null
    val manifest = File(base, "scope.json")
    if (manifest.length() !in 1L..32768L || JSONObject(manifest.readText()).optString("folder") != dir.name) return null
    if (!file.isFile || file.length() !in 8L..524288L) return null
    val bytes = file.readBytes()
    bytes.takeIf { it.size in 8..524288 && (it.copyOfRange(0, 8).contentEquals(png) ||
      it[0] == 0xff.toByte() && it[1] == 0xd8.toByte() && it[2] == 0xff.toByte()) }
  }.getOrNull()

  private fun placeholder(app: Context, icon: Int): ByteArray = synchronized(placeholders) {
    placeholders.getOrPut(icon) {
      val bitmap = Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888)
      try {
        val canvas = Canvas(bitmap)
        canvas.drawColor(0xff172728.toInt())
        app.getDrawable(icon)!!.mutate().apply {
          setTint(0xffcae5d9.toInt())
          setBounds(52, 52, 140, 140)
          draw(canvas)
        }
        ByteArrayOutputStream().use { out -> bitmap.compress(Bitmap.CompressFormat.PNG, 100, out); out.toByteArray() }
      } finally { bitmap.recycle() }
    }
  }
  override fun getType(uri: Uri): String? = if (key(uri) != null) "image/*" else null
  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException()
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException()
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException()
  companion object {
    private val cacheFolder = Regex("covers-[a-z0-9-]{5,48}")
    private val coverFile = Regex("(tracks|albums|artists|books|podcast-feeds|podcast-episodes)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}-(128|320|640)-v3\\.cover")
    private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
  }
}
