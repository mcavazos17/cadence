package com.cadence.launcher

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CadenceLauncherModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CadenceLauncher")
    AsyncFunction("getIcon") { select(null) }
    AsyncFunction("setIcon") { id: String -> select(id) }
  }

  @Suppress("DEPRECATION")
  @Synchronized private fun select(requested: String?): String? {
    val context = requireNotNull(appContext.reactContext)
    val pm = context.packageManager
    val selector = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(context.packageName)
    val choices = pm.queryIntentActivities(selector, PackageManager.GET_META_DATA or PackageManager.MATCH_DISABLED_COMPONENTS)
      .mapNotNull { result ->
        val info = result.activityInfo
        val id = info.metaData?.getString("com.cadence.LAUNCHER_ICON") ?: return@mapNotNull null
        id to ComponentName(info.packageName, info.name)
      }.toMap()
    if (choices.isEmpty() && requested == null) return null
    require("Pulse" in choices && (requested == null || requested in choices)) { "Unknown Cadence launcher icon" }
    val enabled = choices.filter { (id, component) ->
      when (pm.getComponentEnabledSetting(component)) {
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
        PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> id == "Pulse"
        else -> false
      }
    }
    val prefs = context.getSharedPreferences("cadence.launcher", Context.MODE_PRIVATE)
    val target = requested ?: enabled.keys.singleOrNull() ?: prefs.getString("choice", "Pulse")?.takeIf { it in choices } ?: "Pulse"
    if (enabled.keys == setOf(target)) return target
    // In case an older system interrupts the two-step switch, the next read can repair duplicate aliases.
    if (Build.VERSION.SDK_INT < 33) check(prefs.edit().putString("choice", target).commit())
    val changes = choices.mapNotNull { (id, component) ->
      val state = when (id) {
        "Pulse" -> if (target == "Pulse") PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        target -> PackageManager.COMPONENT_ENABLED_STATE_ENABLED
        else -> PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
      }
      if (pm.getComponentEnabledSetting(component) == state) null else component to state
    }.sortedBy { (component, _) -> component != choices[target] }
    if (Build.VERSION.SDK_INT >= 33) {
      pm.setComponentEnabledSettings(changes.map { (component, state) ->
        PackageManager.ComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
      })
    } else {
      // Enable the replacement before removing the previous launcher entry.
      changes.forEach { (component, state) -> pm.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP) }
    }
    return target
  }
}
