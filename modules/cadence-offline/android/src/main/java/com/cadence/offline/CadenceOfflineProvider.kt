package com.cadence.offline

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.ParcelFileDescriptor
import android.os.Process
import java.io.FileNotFoundException

/** No exported or URI-granted access; only the app's guarded audio source can read files. */
class CadenceOfflineProvider : ContentProvider() {
  override fun onCreate() = true
  private fun id(uri: Uri): String {
    val app = context ?: throw FileNotFoundException("Download unavailable.")
    if (Binder.getCallingUid() != Process.myUid() || uri.scheme != "content" || uri.authority != app.packageName + ".offline" ||
      uri.query != null || uri.fragment != null || !Regex("^/media/[0-9a-f]{64}$").matches(uri.path ?: "")) {
      throw FileNotFoundException("Download unavailable.")
    }
    return uri.lastPathSegment!!
  }
  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw FileNotFoundException("Read only.")
    return try {
      ParcelFileDescriptor.open(OfflineStore.get(context!!).verifiedFile(id(uri)), ParcelFileDescriptor.MODE_READ_ONLY)
    } catch (_: Exception) { throw FileNotFoundException("Download unavailable.") }
  }
  override fun getType(uri: Uri): String? = try { OfflineStore.get(context!!).get(id(uri))?.mimeType } catch (_: Exception) { null }
  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException()
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException()
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException()
}
