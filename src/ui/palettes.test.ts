import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glassMaterial } from './glass';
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

test('saved cyberpunk preferences keep their key and use the city player treatment only in glass mode', () => {
  const city = selectedTheme('cyberpunk', 'light');
  assert.equal(city.name, 'Cyberpunk 2077');
  assert.equal(city.appearance, 'dark');
  const glass = glassMaterial(city.colors, city.appearance);
  const night = glassMaterial(palettes.dark.colors, 'dark');
  assert.notEqual(glass.playerGradient, night.playerGradient);
  assert.notEqual(glass.panel.borderTopLeftRadius, glass.panel.borderRadius);
  assert.equal(night.panel.borderTopLeftRadius, undefined);
  assert.equal(glassMaterial(city.colors, city.appearance, true).playerGradient, undefined);
});

function composite(foreground: string, background: string) {
  const alpha = foreground.length === 9 ? parseInt(foreground.slice(-2), 16) / 255 : 1;
  return '#' + [1, 3, 5].map(start => {
    const front = parseInt(foreground.slice(start, start + 2), 16);
    const back = parseInt(background.slice(start, start + 2), 16);
    return Math.round(front * alpha + back * (1 - alpha)).toString(16).padStart(2, '0');
  }).join('');
}

test('glass controls remain readable over artwork and become solid in accessible mode', () => {
  for (const { colors, appearance, name } of Object.values(palettes)) {
    const glass = glassMaterial(colors, appearance);
    for (const [fill, style, ink] of [
      [glass.surface, glass.panel, colors.secondary],
      [glass.control, glass.pill, colors.secondary],
      [colors.accent, glass.selectedPill, glass.selectedText],
    ] as const) {
      const stops = String(style.backgroundImage).match(/#[0-9A-Fa-f]{8}/g) ?? [];
      for (const art of ['#000000', '#FFFFFF']) {
        const base = composite(fill, art);
        for (const stop of ['#00000000', ...stops]) {
          assert.ok(contrast(ink, composite(stop, base)) >= 4.5, `${name} label on ${fill} over ${art}`);
        }
      }
    }
    const solid = glassMaterial(colors, appearance, true);
    assert.equal(solid.playerGradient, undefined);
    assert.equal(glass.selectedPill.backgroundColor, colors.accent);
    assert.equal(glass.selectedText, colors.onAccent);
    for (const style of [solid.panel, solid.pill, solid.selectedPill, solid.backdrop]) {
      assert.match(String(style.backgroundColor), /^#[0-9A-Fa-f]{6}$/);
      assert.equal(style.backgroundImage, undefined);
    }
    assert.equal(solid.sheet, colors.surface);
  }
});
