import type { useSpokenProgress } from '../listening/use-spoken-progress';
type Controls = ReturnType<typeof useSpokenProgress>;
let current: Controls | undefined;
/** The visible phone screen owns its conflict chooser and listening recorder. */
export function attachPhoneProgress(controls: Controls) {
  current = controls;
  return () => { if (current === controls) current = undefined; };
}
export const phoneProgress = () => current;
