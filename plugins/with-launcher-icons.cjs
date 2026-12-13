const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const icons = require('../assets/launcher-icons.json');
const pulse = require('../assets/pulse.json');
const KEY = 'com.cadence.LAUNCHER_ICON';
const MAIN = 'android.intent.action.MAIN', LAUNCHER = 'android.intent.category.LAUNCHER';
const name = value => value.$['android:name'];
const contains = (elements, value) => elements?.some(element => name(element) === value);
const launcherFilter = () => ({action:[{$:{'android:name':MAIN}}], category:[{$:{'android:name':LAUNCHER}}]});

function installAliases(application) {
  const activity = application.activity.find(entry => name(entry).endsWith('.MainActivity'));
  if (!activity) throw new Error('Cadence launcher target is missing.');
  // Keep the real activity enabled for explicit intents, shares and deep links.
  activity['intent-filter'] = (activity['intent-filter'] ?? []).filter(filter => !(contains(filter.action, MAIN) && contains(filter.category, LAUNCHER)));
  const existing = (application['activity-alias'] ?? []).filter(alias => !contains(alias['meta-data'], KEY));
  application['activity-alias'] = existing.concat(icons.map(({id}) => {
    const original = id === 'Pulse';
    const icon = original ? '@mipmap/ic_launcher' : '@mipmap/cadence_icon_' + id.toLowerCase();
    return {
      $:{'android:name':'.launcher.' + id, 'android:targetActivity':name(activity), 'android:enabled':String(original),
        'android:exported':'true', 'android:label':'@string/app_name', 'android:icon':icon,
        'android:roundIcon': original ? '@mipmap/ic_launcher_round' : icon},
      'intent-filter':[launcherFilter()], 'meta-data':[{$:{'android:name':KEY,'android:value':id}}],
    };
  }));
}

const ns = 'xmlns:android="http://schemas.android.com/apk/res/android"';
const vector = body => `<vector ${ns} xmlns:aapt="http://schemas.android.com/aapt" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">${body}</vector>\n`;
const motif = color => `<group android:translateX="30.5" android:translateY="32.6" android:scaleX="0.092" android:scaleY="0.092"><path android:fillColor="${color}" android:pathData="${pulse.path}"/></group>`;
function foreground(icon, monochrome = false) {
  if (!icon.layers) return motif(monochrome ? '#FFFFFF' : icon.ink);
  const paths = monochrome && icon.mask ? [{path:icon.mask}] : icon.layers;
  return paths.map(layer => {
    const color = monochrome ? '#FFFFFF' : layer.fill || icon.ink;
    return `<path android:fillColor="${color}" android:fillType="evenOdd" android:pathData="${layer.path}"/>`;
  }).join('');
}
function backdrop(icon) {
  const color = `<aapt:attr name="android:fillColor"><gradient android:type="linear" android:startX="16" android:startY="14" android:endX="88" android:endY="94" android:startColor="${icon.start}" android:endColor="${icon.end}"/></aapt:attr>`;
  const rings = icon.grooves ? [28,32,36].map(r => `<path android:strokeColor="${icon.grooves}" android:strokeWidth="0.8" android:pathData="M${54-r},54a${r},${r} 0,1 0,${2*r},0a${r},${r} 0,1 0,-${2*r},0Z"/>`).join('') : '';
  return `<path android:pathData="M0,0h108v108H0Z">${color}</path>${rings}`;
}
async function writeIcons(projectRoot) {
  const res = join(projectRoot,'app','src','main','res');
  async function resource(dir, file, xml) {
    await mkdir(join(res, dir), {recursive:true});
    await writeFile(join(res,dir,file + '.xml'), xml);
  }
  await resource('drawable','cadence_icon_mask',vector(motif('#FFFFFF')));
  for (const icon of icons.filter(icon => icon.id !== 'Pulse')) {
    const key = 'cadence_icon_' + icon.id.toLowerCase();
    await resource('drawable',key + '_bg',vector(backdrop(icon)));
    await resource('drawable',key + '_fg',vector(foreground(icon)));
    const mask = icon.layers ? key + '_mask' : 'cadence_icon_mask';
    if (icon.layers) await resource('drawable',mask,vector(foreground(icon,true)));
    const adaptive = mono => `<adaptive-icon ${ns}><background android:drawable="@drawable/${key}_bg"/><foreground android:drawable="@drawable/${key}_fg"/>${mono ? `<monochrome android:drawable="@drawable/${mask}"/>` : ''}</adaptive-icon>\n`;
    await resource('mipmap-anydpi-v26',key,adaptive(false));
    await resource('mipmap-anydpi-v33',key,adaptive(true));
    // API 24–25 launchers receive a complete icon with its own silhouette.
    const clip = '<clip-path android:pathData="M24,4h60a20,20 0,0 1,20,20v60a20,20 0,0 1,-20,20H24A20,20 0,0 1,4,84V24A20,20 0,0 1,24,4Z"/>';
    await resource('mipmap-anydpi',key,vector(`<group>${clip}<group android:pivotX="54" android:pivotY="54" android:scaleX="1.4" android:scaleY="1.4">${backdrop(icon)}${foreground(icon)}</group></group>`));
  }
}

module.exports = config => {
  config = withAndroidManifest(config, mod => { installAliases(mod.modResults.manifest.application[0]); return mod; });
  return withDangerousMod(config, ['android', async mod => { await writeIcons(mod.modRequest.platformProjectRoot); return mod; }]);
};
module.exports.installAliases = installAliases;
module.exports.writeIcons = writeIcons;
