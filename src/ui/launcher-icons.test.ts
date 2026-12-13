import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import icons from '../../assets/launcher-icons.json';

const plugin = createRequire(import.meta.url)('../../plugins/with-launcher-icons.cjs') as {
  installAliases(application: Record<string, unknown>): void;
  writeIcons(root: string): Promise<void>;
};
const tag = (name: string) => ({ $: {'android:name':name} });
function intent(action: string, category: string) {
  return {action:[tag('android.intent.action.' + action)], category:[tag('android.intent.category.' + category)]};
}
test('prebuild supplies one default launcher, preserves shares and links and keeps alias identities across upgrades', () => {
  const view = intent('VIEW','BROWSABLE'), send = intent('SEND','DEFAULT');
  const main = {...tag('.MainActivity'), 'intent-filter':[intent('MAIN','LAUNCHER'),view,send]};
  const car = tag('com.cadence.auto.CadenceCarBrowser');
  const other = tag('.ExternalShortcut');
  const application = {activity:[main],service:[car],'activity-alias':[other]} as Record<string,any>;
  plugin.installAliases(application);
  const first = structuredClone(application);
  plugin.installAliases(application);
  assert.deepEqual(application,first);
  assert.deepEqual(main['intent-filter'],[view,send]);
  assert.ok(!('android:enabled' in main.$));
  assert.deepEqual(application.service,[car]);
  assert.equal(application['activity-alias'][0],other);
  const aliases = application['activity-alias'].slice(1) as Record<string,any>[];
  assert.deepEqual(aliases.map(a => a.$['android:name']),icons.map(i=>'.launcher.'+i.id));
  assert.deepEqual(aliases.filter(a=>a.$['android:enabled']==='true').map(a=>a.$['android:name']),['.launcher.Pulse']);
  for (const [i,alias] of aliases.entries()) {
    assert.equal(alias.$['android:targetActivity'],'.MainActivity');
    assert.equal(alias.$['android:exported'],'true');
    assert.equal(alias['meta-data'][0].$['android:value'],icons[i]!.id);
    assert.deepEqual(alias['intent-filter'],[intent('MAIN','LAUNCHER')]);
  }
});

test('every alternative has complete legacy, adaptive and Android themed icon resources',async () => {
  const temp=await mkdtemp(join(tmpdir(),'cadence-icons-'));
  try {
    await plugin.writeIcons(temp);
    const res=join(temp,'app','src','main','res');
    for (const icon of icons.slice(1)) {
      const key='cadence_icon_'+icon.id.toLowerCase();
      const maskName=icon.layers?key+'_mask':'cadence_icon_mask';
      const [old,adaptive,themed,background,foreground,mask]=await Promise.all([
        'mipmap-anydpi/'+key, 'mipmap-anydpi-v26/'+key, 'mipmap-anydpi-v33/'+key,
        'drawable/'+key+'_bg','drawable/'+key+'_fg','drawable/'+maskName,
      ].map(part=>readFile(join(res,part+'.xml'),'utf8')));
      assert.ok(old!.includes(icon.ink) && old!.includes(icon.start) && old!.includes('<clip-path'));
      for(const xml of [adaptive!,themed!]) {
        assert.ok(xml.includes('@drawable/'+key+'_fg') && xml.includes('@drawable/'+key+'_bg'));
      }
      assert.ok(!adaptive!.includes('monochrome')); assert.ok(themed!.includes('@drawable/'+maskName));
      assert.ok(background!.includes(icon.start) && background!.includes(icon.end));
      assert.ok(foreground!.includes(icon.ink)); assert.ok(mask!.includes('#FFFFFF'));
      if (icon.layers) {
        for (const layer of icon.layers) {
          assert.ok(old!.includes(layer.path) && foreground!.includes(layer.path));
          assert.ok(foreground!.includes(layer.fill ?? icon.ink));
        }
        assert.ok(mask!.includes(icon.mask ?? icon.layers[0]!.path));
      }
    }
  } finally { await rm(temp,{recursive:true,force:true}); }
});
