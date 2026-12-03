import assert from 'node:assert/strict';
import { test } from 'node:test';
import { albumGridGap, artistAlbumLayout, mediaRailWidth } from '../ui/layout';

test('unfolding gives at least 620 dp to media lists and details beside the rail', () => {
  const width = 1856 / (420 / 160);
  const rail = mediaRailWidth(width, 1);
  assert.ok(rail && width - rail >= 620);
  assert.ok(mediaRailWidth(900, 1.3)! > rail);
});

test('cover, large text and invalid measurements retain bottom media tabs', () => {
  for (const [width, scale] of [[390, 1], [699, 1], [900, 1.5], [900, 0], [NaN, 1], [900, Infinity]] as const)
    assert.equal(mediaRailWidth(width, scale), undefined);
});

test('artist covers fit the measured list pane and leave room for larger album titles', () => {
  for (const [width, fontScale, expected] of [[376, 1, 2], [820, 1, 5], [376, 1.6, 1], [300, 1, 1]] as const) {
    const { columns, size } = artistAlbumLayout(width, fontScale);
    assert.equal(columns, expected);
    const occupied = columns * size + (columns - 1) * albumGridGap + 40;
    assert.ok(occupied <= width && width - occupied < columns);
  }
});
