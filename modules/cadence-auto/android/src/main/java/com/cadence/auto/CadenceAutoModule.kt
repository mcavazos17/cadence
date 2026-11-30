package com.cadence.auto

import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CadenceAutoModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("CadenceAuto")
    Function("artworkKey") { identity: String -> CarArtwork.key(identity) }
    Function("reply") { request: String, response: String ->
      main.post { CadenceCarBrowser.bound?.reply(request, response) }
      Unit
    }
    Function("publish") { state: String ->
      val browser = CadenceCarBrowser.bound
      if (browser != null) main.post { if (CadenceCarBrowser.bound === browser) browser.publish(state) }
      browser != null
    }
  }
}
