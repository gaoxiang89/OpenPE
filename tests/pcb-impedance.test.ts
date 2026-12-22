import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDifferentialMicrostripImpedance,
  computeMicrostripImpedance,
  computeStriplineImpedance,
  estimateMicrostripWidthForImpedance,
  estimateStriplineWidthForImpedance,
} from '../lib/pcb-impedance';

test('microstrip impedance matches textbook ballpark and follows physical monotonicity', () => {
  const stack = { dielectricHeightMm: 0.2, copperThicknessMm: 0.035, relativePermittivity: 4.2 };
  const textbook = computeMicrostripImpedance({ ...stack, traceWidthMm: 0.38 });
  assert.ok(
    textbook.impedanceOhm > 45 && textbook.impedanceOhm < 53,
    String(textbook.impedanceOhm),
  );
  assert.ok(Math.abs(textbook.impedanceOhm - 50) < 4);
  assert.ok(
    textbook.effectivePermittivity > 1 &&
      textbook.effectivePermittivity < stack.relativePermittivity,
  );
  assert.match(textbook.formula, /Hammerstad-Jensen/);

  const widths = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
  for (let index = 1; index < widths.length; index++) {
    const previous = computeMicrostripImpedance({
      ...stack,
      traceWidthMm: widths[index - 1],
    }).impedanceOhm;
    const current = computeMicrostripImpedance({
      ...stack,
      traceWidthMm: widths[index],
    }).impedanceOhm;
    assert.ok(current < previous, `wider trace should lower Z (${current} !< ${previous})`);
  }
  const heights = [0.02, 0.05, 0.1, 0.5, 1, 5, 10, 20];
  for (let index = 1; index < heights.length; index++) {
    const previous = computeMicrostripImpedance({
      ...stack,
      dielectricHeightMm: heights[index - 1],
      traceWidthMm: 1,
    }).impedanceOhm;
    const current = computeMicrostripImpedance({
      ...stack,
      dielectricHeightMm: heights[index],
      traceWidthMm: 1,
    }).impedanceOhm;
    assert.ok(current > previous, `taller dielectric should raise Z (${current} !> ${previous})`);
  }
  const zeroCopper = computeMicrostripImpedance({
    ...stack,
    traceWidthMm: 0.38,
    copperThicknessMm: 0,
  });
  assert.ok(Number.isFinite(zeroCopper.impedanceOhm) && zeroCopper.impedanceOhm > 0);
  assert.ok(zeroCopper.impedanceOhm > textbook.impedanceOhm);
});

test('stripline impedance and inverse width estimation are monotonic and accurate', () => {
  const stack = { planeSpacingMm: 0.4, copperThicknessMm: 0.035, relativePermittivity: 4.2 };
  const narrow = computeStriplineImpedance({ ...stack, traceWidthMm: 0.05 });
  const wide = computeStriplineImpedance({ ...stack, traceWidthMm: 0.2 });
  assert.ok(wide.impedanceOhm < narrow.impedanceOhm);
  assert.ok(wide.effectivePermittivity === stack.relativePermittivity);
  const thickerPlaneGap = computeStriplineImpedance({
    traceWidthMm: 0.2,
    planeSpacingMm: 0.6,
    copperThicknessMm: 0.035,
    relativePermittivity: 4.2,
  });
  assert.ok(thickerPlaneGap.impedanceOhm > wide.impedanceOhm);
  assert.match(wide.formula, /planeSpacingMm/);

  for (const targetImpedanceOhm of [40, 50, 75]) {
    const estimate = estimateStriplineWidthForImpedance({ ...stack, targetImpedanceOhm });
    assert.ok(Math.abs(estimate.impedanceOhm - targetImpedanceOhm) < 1e-4);
    const roundTrip = computeStriplineImpedance({ ...stack, traceWidthMm: estimate.traceWidthMm });
    assert.ok(Math.abs(roundTrip.impedanceOhm - targetImpedanceOhm) < 1e-4);
  }
});

test('differential microstrip impedance decreases with smaller gap and stays below 2*Zse', () => {
  const stack = {
    traceWidthMm: 0.2,
    dielectricHeightMm: 0.2,
    copperThicknessMm: 0.035,
    relativePermittivity: 4.2,
  };
  const gaps = [0.03, 0.1, 0.2, 0.5, 1, 2];
  let previousZdiff = 0;
  for (const traceGapMm of gaps) {
    const result = computeDifferentialMicrostripImpedance({ ...stack, traceGapMm });
    assert.ok(result.differentialImpedanceOhm < 2 * result.singleEndedImpedanceOhm);
    if (previousZdiff) assert.ok(result.differentialImpedanceOhm > previousZdiff);
    previousZdiff = result.differentialImpedanceOhm;
  }
  const wideGap = computeDifferentialMicrostripImpedance({ ...stack, traceGapMm: 20 });
  assert.ok(Math.abs(wideGap.differentialImpedanceOhm - 2 * wideGap.singleEndedImpedanceOhm) < 0.5);
});

test('microstrip width inversion round-trips within 1e-4 Ohm and rejects unreachable targets', () => {
  const stack = { dielectricHeightMm: 0.2, copperThicknessMm: 0.035, relativePermittivity: 4.2 };
  for (const targetImpedanceOhm of [30, 50, 75]) {
    const estimate = estimateMicrostripWidthForImpedance({ ...stack, targetImpedanceOhm });
    assert.ok(Math.abs(estimate.impedanceOhm - targetImpedanceOhm) < 1e-4);
    const roundTrip = computeMicrostripImpedance({ ...stack, traceWidthMm: estimate.traceWidthMm });
    assert.ok(Math.abs(roundTrip.impedanceOhm - targetImpedanceOhm) < 1e-4);
  }
  assert.throws(
    () => estimateMicrostripWidthForImpedance({ ...stack, targetImpedanceOhm: 200 }),
    /unreachable/,
  );
  assert.throws(
    () => estimateMicrostripWidthForImpedance({ ...stack, targetImpedanceOhm: 0.01 }),
    /unreachable/,
  );
});

test('impedance helpers reject invalid, non-finite and out-of-range inputs', () => {
  const valid = {
    traceWidthMm: 0.38,
    dielectricHeightMm: 0.2,
    copperThicknessMm: 0.035,
    relativePermittivity: 4.2,
  };
  for (const traceWidthMm of [0, -0.1, NaN, Infinity]) {
    assert.throws(() => computeMicrostripImpedance({ ...valid, traceWidthMm }));
  }
  for (const dielectricHeightMm of [0, -1, NaN, Infinity, 101]) {
    assert.throws(() => computeMicrostripImpedance({ ...valid, dielectricHeightMm }));
  }
  for (const copperThicknessMm of [-0.01, NaN, Infinity, 11]) {
    assert.throws(() => computeMicrostripImpedance({ ...valid, copperThicknessMm }));
  }
  for (const relativePermittivity of [0.9, 0, -1, NaN, Infinity, 31]) {
    assert.throws(() => computeMicrostripImpedance({ ...valid, relativePermittivity }));
  }
  assert.throws(() => computeMicrostripImpedance({ ...valid, traceWidthMm: 0.001 }));
  assert.throws(() => computeMicrostripImpedance({ ...valid, traceWidthMm: 25 }));

  for (const traceGapMm of [0, -0.05, NaN, Infinity]) {
    assert.throws(() => computeDifferentialMicrostripImpedance({ ...valid, traceGapMm }));
  }
  for (const planeSpacingMm of [0, -0.2, NaN, Infinity, 101]) {
    assert.throws(() =>
      computeStriplineImpedance({
        traceWidthMm: 0.1,
        planeSpacingMm,
        copperThicknessMm: 0.01,
        relativePermittivity: 4.2,
      }),
    );
  }
  assert.throws(() =>
    computeStriplineImpedance({
      traceWidthMm: 0.1,
      planeSpacingMm: 0.06,
      copperThicknessMm: 0.04,
      relativePermittivity: 4.2,
    }),
  );
  assert.throws(() =>
    estimateStriplineWidthForImpedance({
      targetImpedanceOhm: NaN,
      planeSpacingMm: 0.4,
      copperThicknessMm: 0.035,
      relativePermittivity: 4.2,
    }),
  );
  assert.throws(() =>
    estimateMicrostripWidthForImpedance({
      targetImpedanceOhm: Infinity,
      dielectricHeightMm: 0.2,
      copperThicknessMm: 0.035,
      relativePermittivity: 4.2,
    }),
  );
});
