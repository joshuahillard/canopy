import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INSET, SINK, flyIn, nextLeg, sample, takeoff } from './duckPlan.ts';

const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test('a long run visits every pose and stays on the bar', () => {
  const r = seeded(7);
  const width = 700;
  let leg = flyIn(width, r, 'water');
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    seen.add(leg.pose);
    for (let ms = 0; ms <= leg.ms; ms += 50) {
      const f = sample(leg, ms);
      if (f.pose === 'swim' || f.pose === 'dabble') assert.equal(f.y, -SINK);
      if (f.pose === 'waddle') assert.equal(f.y, 0);
      if (['swim', 'waddle', 'dabble'].includes(f.pose)) assert.ok(f.x >= INSET - 0.01 && f.x <= width - INSET + 0.01, `${f.pose} at ${f.x}`);
    }
    const next = nextLeg(leg, width, r);
    if (next.pose !== 'flyin' && next.pose !== 'away') assert.ok(Math.abs(next.x0 - Math.min(Math.max(leg.x1, INSET), width - INSET)) < 0.01, 'legs join up');
    leg = next;
  }
  for (const pose of ['swim', 'dabble', 'hop', 'waddle', 'plop', 'takeoff', 'away', 'flyin']) assert.ok(seen.has(pose), pose);
});

test('fly in lands where it says and ends in a landing pose', () => {
  const water = flyIn(500, seeded(3), 'water');
  assert.equal(sample(water, water.ms).y, -SINK);
  assert.equal(sample(water, water.ms).pose, 'land');
  assert.equal(sample(water, 0).opacity, 0);
  const ledge = flyIn(500, seeded(3), 'ledge');
  assert.equal(sample(ledge, ledge.ms).y, 0);
});

test('takeoff starts where the duck is and fades out high up', () => {
  const leg = takeoff(100, -SINK, 1, 600);
  assert.deepEqual([sample(leg, 0).x, sample(leg, 0).y], [100, -SINK]);
  const end = sample(leg, leg.ms);
  assert.ok(end.y > 60);
  assert.equal(end.opacity, 0);
});

test('turns around near the edge', () => {
  const leg = takeoff(580, 0, 1, 600);
  assert.equal(leg.facing, -1);
});
