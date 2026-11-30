export type Appearance = 'light' | 'dark';
export interface CadenceColors {
  background: string; surface: string; raised: string; text: string; secondary: string;
  accent: string; onAccent: string; border: string; soft: string; error: string; highlight: string;
}
interface Palette { name: string; appearance: Appearance; colors: CadenceColors }
function palette(name: string, appearance: Appearance, colors: CadenceColors): Palette {
  return { name, appearance, colors };
}
export const palettes = {
  dark: palette('Midnight Signal', 'dark', {background:'#0D151D',surface:'#19242E',raised:'#21313C',text:'#F3F6F7',secondary:'#AEBCC7',accent:'#5CE0D4',onAccent:'#082C2B',border:'#30414D',soft:'#213B3E',error:'#FFB4A5',highlight:'#5CE0D4'}),
  light: palette('Daylight', 'light', {background:'#F7FAF9',surface:'#E9F0EF',raised:'#DCE9E6',text:'#14272C',secondary:'#4F646B',accent:'#006E66',onAccent:'#FFFFFF',border:'#CEDCDB',soft:'#D8EFEA',error:'#A23424',highlight:'#006E66'}),
  cyberpunk: palette('Cyberpunk 2077', 'dark', {background:'#0D0E16',surface:'#181923',raised:'#242530',text:'#FAF6E9',secondary:'#B9B8C7',accent:'#FCEE0A',onAccent:'#15130A',border:'#454655',soft:'#262839',error:'#FF838C',highlight:'#68EBF4'}),
  apricot: palette('Apricot', 'light', {background:'#FFF2E7',surface:'#F6E2D2',raised:'#FFD3B4',text:'#172E2F',secondary:'#5C615D',accent:'#863D21',onAccent:'#FFF6E9',border:'#D7B8A2',soft:'#F7D6BE',error:'#A32B34',highlight:'#275E5B'}),
  dusk: palette('Afterglow', 'dark', {background:'#1A1424',surface:'#292038',raised:'#392D49',text:'#F8F0FF',secondary:'#C7B6D4',accent:'#E8ADFF',onAccent:'#301437',border:'#554462',soft:'#422A4E',error:'#FFAAA4',highlight:'#FFBB93'}),
  pine: palette('Evergreen', 'dark', {background:'#101E19',surface:'#1A2B23',raised:'#293C31',text:'#F2F3E5',secondary:'#B6C6B8',accent:'#B4DE99',onAccent:'#172818',border:'#3B5143',soft:'#2E4434',error:'#FFB1A3',highlight:'#F1CB92'}),
  ink: palette('Vinyl', 'dark', {background:'#080808',surface:'#171717',raised:'#282828',text:'#FAF8F2',secondary:'#BBB9B1',accent:'#F4F1E5',onAccent:'#111110',border:'#42423E',soft:'#30302C',error:'#FFA698',highlight:'#DEB171'}),
} as const;
export type ThemePreference = 'system' | keyof typeof palettes;
export const themeChoices: ThemePreference[] = ['system','dark','light','cyberpunk','apricot','dusk','pine','ink'];
export function validTheme(value: unknown): value is ThemePreference {
  return typeof value === 'string' && themeChoices.includes(value as ThemePreference);
}
export function selectedTheme(choice: ThemePreference, system: string | null | undefined): Palette {
  return palettes[choice === 'system' ? system === 'light' ? 'light' : 'dark' : choice];
}
