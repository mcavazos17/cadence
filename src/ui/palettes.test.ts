import { test } from 'node:test';
import assert from 'node:assert/strict';
import { palettes, selectedTheme, themeChoices, validTheme } from './palettes';
function luminance(hex: string) {
  const channels = [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
    .map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  return channels[0]!*0.2126+channels[1]!*0.7152+channels[2]!*0.0722;
}
function contrast(a:string,b:string) {
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
test('all theme choices restore and keep readable text, actions, and selections', () => {
  assert.equal(selectedTheme('system','light'),palettes.light);
  assert.equal(selectedTheme('system',null),palettes.dark);
  assert.equal(validTheme('constructor'),false);
  for (const key of themeChoices) {
    assert.ok(validTheme(key));
    const {colors:c}=selectedTheme(key,'dark');
    for(const surface of [c.background,c.surface,c.raised,c.soft]) for(const text of [c.text,c.secondary,c.accent]) {
      assert.ok(contrast(text,surface)>=4.5,key+' '+text+' on '+surface);
    }
    assert.ok(contrast(c.onAccent,c.accent)>=4.5,key+' button contrast');
  }
});
