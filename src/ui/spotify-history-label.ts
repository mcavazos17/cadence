export function historyLabel(
  plays: number | undefined,
  minutes: number | undefined,
) {
  const parts: string[] = [];
  if (plays !== undefined)
    parts.push(plays.toLocaleString() + (plays === 1 ? ' play' : ' plays'));
  if (minutes !== undefined)
    parts.push(
      minutes.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' min',
    );
  return parts.join(' · ');
}
export const rediscoveryTitle = 'Haven’t heard this in years';
export function historyDate(utc: string) {
  return new Date(utc).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
