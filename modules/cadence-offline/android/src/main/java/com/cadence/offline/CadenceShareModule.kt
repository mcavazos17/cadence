package com.cadence.offline

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import java.util.UUID
import java.util.concurrent.TimeUnit

class CadenceShareModule : Module() {
  private data class Shared(val id: String, val text: String?, val uri: Uri?, val mime: String)
  private val queue = ArrayDeque<Shared>()
  private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .retryOnConnectionFailure(false).callTimeout(10, TimeUnit.MINUTES).build()

  @Synchronized private fun receive(intent: Intent?) {
    if (intent?.action != Intent.ACTION_SEND) return
    val context = appContext.reactContext ?: return
    val mime = intent.type?.lowercase().orEmpty()
    val entry = when {
      mime == "text/plain" -> {
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.take(8192)?.toString() ?: return
        Shared(UUID.randomUUID().toString(), text, null, mime)
      }
      mime.startsWith("audio/") || mime.startsWith("video/") -> {
        @Suppress("DEPRECATION")
        val uri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return
        if (uri.scheme != "content" || uri.authority.isNullOrBlank()) return
        if (intent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION == 0) return
        // An external intent cannot turn the app into a reader of its own private providers.
        val provider = context.packageManager.resolveContentProvider(uri.authority!!, 0)
        if (provider?.applicationInfo?.uid == android.os.Process.myUid() || uri.authority!!.startsWith(context.packageName)) return
        Shared(UUID.randomUUID().toString(), null, uri, mime)
      }
      else -> return
    }
    intent.action = null
    if (queue.size < 8) queue.addLast(entry)
    sendEvent("onShareChanged", emptyMap<String, Any>())
  }

  override fun definition() = ModuleDefinition {
    Name("CadenceShare")
    Events("onShareChanged")
    OnNewIntent { intent -> receive(intent) }
    AsyncFunction("peek") {
      receive(appContext.currentActivity?.intent)
      val entry = synchronized(this@CadenceShareModule) { queue.firstOrNull() }
      entry?.let {
        val resolver = appContext.reactContext?.contentResolver
        val label = it.uri?.let { uri ->
          runCatching { resolver?.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0)?.take(240) else null
          } }.getOrNull()
        }
        mapOf("id" to it.id, "text" to it.text, "mime" to it.mime, "name" to label)
      }
    }
    AsyncFunction("dismiss") { id: String ->
      synchronized(this@CadenceShareModule) { queue.removeAll { it.id == id } }
      sendEvent("onShareChanged", emptyMap<String, Any>())
    }
    AsyncFunction("upload") { id: String, url: String, access: String ->
      val entry = synchronized(this@CadenceShareModule) { queue.firstOrNull { it.id == id } } ?: error("Share expired.")
      val uri = entry.uri ?: error("File missing.")
      val resolver = appContext.reactContext?.contentResolver ?: error("App unavailable.")
      val endpoint = url.toHttpUrl()
      require(endpoint.isHttps && endpoint.username.isEmpty() && endpoint.password.isEmpty() &&
        endpoint.encodedPath == "/api/mobile/v1/music-requests/shared/file")
      val size = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
      val body = object : RequestBody() {
        override fun contentType() = entry.mime.toMediaType()
        override fun contentLength() = size
        override fun writeTo(sink: BufferedSink) {
          val input = resolver.openInputStream(uri) ?: error("File unavailable.")
          input.use {
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val bytes = it.read(buffer)
              if (bytes < 0) break
              sink.write(buffer, 0, bytes)
            }
          }
        }
      }
      val request = Request.Builder().url(endpoint).post(body).header("Authorization", "Bearer $access")
        .header("X-Cadence-Album-Provider", "quarry").build()
      http.newCall(request).execute().use {
        mapOf("status" to it.code, "body" to it.peekBody(64 * 1024L).string())
      }
    }
  }
}
