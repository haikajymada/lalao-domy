'use strict';

// Places the chain as a snake, in units of half a domino. The opening tile sits at
// (0,0); the right arm winds downward and the left arm upward, so tiles already on
// the table never move relative to each other.
function layoutArm(tiles, start, half, dir, v, limit) {
  const out = [];
  let x = start;        // leading edge of the row
  let y = 0;            // centre line of the row
  let afterCorner = false;
  for (const { near, far, ...rest } of tiles) {
    const double = near === far;
    const len = double ? 1 : 2;
    if (afterCorner) {
      const cx = x + dir;
      out.push({ ...rest, x: cx, y, horizontal: true, a: dir > 0 ? near : far, b: dir > 0 ? far : near });
      x += dir * 2;
      half = 0.5;
      afterCorner = false;
    } else if (x * dir + len > limit) {
      const top = y + v * half;
      out.push({ ...rest, x: x - dir * 0.5, y: top + v, horizontal: false, a: v > 0 ? near : far, b: v > 0 ? far : near });
      y = top + v * 2.5;
      dir = -dir;       // the next row starts flush with this tile's outer side
      afterCorner = true;
    } else {
      out.push({ ...rest, x: x + dir * len / 2, y, horizontal: !double, a: dir > 0 ? near : far, b: dir > 0 ? far : near });
      x += dir * len;
      half = double ? 1 : 0.5;
    }
  }
  return out;
}

// items: [{ l, r, ... }] from left to right; origin: index of the opening tile.
function layoutChain(items, origin, limit) {
  if (!items.length) return [];
  const { l, r, ...rest } = items[origin];
  const double = l === r;
  const half = double ? 1 : 0.5;
  const edge = double ? 0.5 : 1;
  const right = items.slice(origin + 1).map(({ l, r, ...o }) => ({ ...o, near: l, far: r }));
  const left = items.slice(0, origin).reverse().map(({ l, r, ...o }) => ({ ...o, near: r, far: l }));
  return [
    { ...rest, x: 0, y: 0, horizontal: !double, a: l, b: r },
    ...layoutArm(right, edge, half, 1, 1, limit),
    ...layoutArm(left, -edge, half, -1, -1, limit),
  ];
}

if (typeof module !== 'undefined') module.exports = { layoutChain };
