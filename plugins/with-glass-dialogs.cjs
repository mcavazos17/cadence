const { withDangerousMod } = require('expo/config-plugins');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

// React Native presents each transparent Modal in a separate dialog window.
// The compositor can frost the activity behind it without capturing playback frames.
const dialogStyle = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="Theme.FullScreenDialog">
    <item name="android:windowNoTitle">true</item>
    <item name="android:windowIsFloating">false</item>
    <item name="android:windowBackground">@android:color/transparent</item>
    <item name="android:windowDrawsSystemBarBackgrounds">true</item>
    <item name="android:statusBarColor">@android:color/transparent</item>
    <item name="android:windowBlurBehindEnabled">true</item>
    <item name="android:windowBlurBehindRadius">8dp</item>
  </style>
</resources>
`;

module.exports = config => withDangerousMod(config, ['android', async mod => {
  const values = join(mod.modRequest.platformProjectRoot, 'app/src/main/res/values-v31');
  await mkdir(values, { recursive: true });
  await writeFile(join(values, 'cadence_glass_dialog.xml'), dialogStyle);
  return mod;
}]);
