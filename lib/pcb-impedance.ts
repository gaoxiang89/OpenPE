export type MicrostripImpedanceInput = {
  traceWidthMm: number;
  dielectricHeightMm: number;
  copperThicknessMm: number;
  relativePermittivity: number;
};

export type MicrostripImpedanceResult = {
  impedanceOhm: number;
  effectivePermittivity: number;
  formula: string;
};

export type MicrostripWidthEstimateInput = {
  targetImpedanceOhm: number;
  dielectricHeightMm: number;
  copperThicknessMm: number;
  relativePermittivity: number;
};

export type MicrostripWidthEstimate = {
  traceWidthMm: number;
  impedanceOhm: number;
  formula: string;
};

/**
 * Symmetric stripline between two ground planes. `planeSpacingMm` is the total
 * ground-to-ground dielectric spacing b (not one plane-to-signal distance).
 */
export type StriplineImpedanceInput = {
  traceWidthMm: number;
  planeSpacingMm: number;
  copperThicknessMm: number;
  relativePermittivity: number;
};

export type StriplineImpedanceResult = {
  impedanceOhm: number;
  effectivePermittivity: number;
  formula: string;
};

export type StriplineWidthEstimateInput = {
  targetImpedanceOhm: number;
  planeSpacingMm: number;
  copperThicknessMm: number;
  relativePermittivity: number;
};

export type StriplineWidthEstimate = {
  traceWidthMm: number;
  impedanceOhm: number;
  formula: string;
};

export type DifferentialMicrostripImpedanceInput = MicrostripImpedanceInput & {
  traceGapMm: number;
};

export type DifferentialMicrostripImpedanceResult = {
  differentialImpedanceOhm: number;
  singleEndedImpedanceOhm: number;
  effectivePermittivity: number;
  formula: string;
};

export const MICROSTRIP_WIDTH_TO_HEIGHT_MIN = 0.01;
export const MICROSTRIP_WIDTH_TO_HEIGHT_MAX = 100;
export const STRIPLINE_WIDTH_TO_SPACING_MIN = 0.01;
export const STRIPLINE_WIDTH_TO_SPACING_MAX = 2;

const MICROSTRIP_FORMULA =
  'Hammerstad-Jensen microstrip estimation: u=w/h, a=1+ln((u^4+(u/52)^2)/(u^4+0.432))/49+ln(1+(u/18.1)^3)/18.7, b=0.564*((er-0.9)/(er+3))^0.053, eps_eff=(er+1)/2+(er-1)/2*(1+10/u)^(-a*b); thickness-corrected u_eff=u+(t/h)/pi*ln(1+4e/((t/h)*coth(sqrt(6.517*u))^2)) (u when t=0); Z0=(120*pi/sqrt(eps_eff))/(u_eff+1.393+0.667*ln(u_eff+1.444)). Closed-form estimation only, not a 2D field solver.';

const STRIPLINE_FORMULA =
  'IPC-2141 symmetric stripline estimation (b = total planeSpacingMm between ground planes): Z0=(60/sqrt(er))*ln(1.9*b/(0.8*w+t)), with homogeneous eps_eff=er. Closed-form estimation only; accuracy degrades for very wide traces, not a 2D field solver.';

const DIFFERENTIAL_MICROSTRIP_FORMULA =
  'Coupled microstrip differential estimation: Zdiff = 2*Z0_se*(1 - 0.48*exp(-0.96*s/h)), where Z0_se is Hammerstad-Jensen single-ended microstrip impedance with thickness correction and s is edge-to-edge traceGapMm. Approximation neglects detailed fringe coupling at very narrow gaps and is not a 2D field solver.';

const finiteNumber = (value: number, label: string) => {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error(`${label} must be a finite number.`);
};

const positiveRange = (
  value: number,
  min: number,
  max: number,
  label: string,
  minExclusive = false,
) => {
  finiteNumber(value, label);
  if (minExclusive ? value <= min : value < min)
    throw new Error(`${label} must be ${minExclusive ? '>' : '>='} ${min}.`);
  if (value > max) throw new Error(`${label} must be <= ${max}.`);
};

function checkMicrostripInputs(input: MicrostripImpedanceInput) {
  if (!input || typeof input !== 'object')
    throw new Error('Microstrip impedance input is required.');
  positiveRange(input.dielectricHeightMm, 0, 100, 'dielectricHeightMm', true);
  positiveRange(input.copperThicknessMm, 0, 10, 'copperThicknessMm');
  positiveRange(input.relativePermittivity, 1, 30, 'relativePermittivity');
  finiteNumber(input.traceWidthMm, 'traceWidthMm');
  if (input.traceWidthMm <= 0) throw new Error('traceWidthMm must be > 0.');
  const ratio = input.traceWidthMm / input.dielectricHeightMm;
  if (
    !Number.isFinite(ratio) ||
    ratio <= MICROSTRIP_WIDTH_TO_HEIGHT_MIN ||
    ratio > MICROSTRIP_WIDTH_TO_HEIGHT_MAX
  )
    throw new Error(
      `Microstrip trace width-to-height ratio (w/h) must be > ${MICROSTRIP_WIDTH_TO_HEIGHT_MIN} and <= ${MICROSTRIP_WIDTH_TO_HEIGHT_MAX}; received ${input.traceWidthMm}/${input.dielectricHeightMm}.`,
    );
}

export function computeMicrostripImpedance(
  input: MicrostripImpedanceInput,
): MicrostripImpedanceResult {
  checkMicrostripInputs(input);
  const { traceWidthMm, dielectricHeightMm, copperThicknessMm, relativePermittivity } = input;
  const u = traceWidthMm / dielectricHeightMm;
  const a =
    1 +
    Math.log((u ** 4 + (u / 52) ** 2) / (u ** 4 + 0.432)) / 49 +
    Math.log(1 + (u / 18.1) ** 3) / 18.7;
  const b = 0.564 * ((relativePermittivity - 0.9) / (relativePermittivity + 3)) ** 0.053;
  const effectivePermittivity =
    (relativePermittivity + 1) / 2 + ((relativePermittivity - 1) / 2) * (1 + 10 / u) ** (-a * b);
  const th = copperThicknessMm / dielectricHeightMm;
  const coth = 1 / Math.tanh(Math.sqrt(6.517 * u));
  const du = th === 0 ? 0 : (th / Math.PI) * Math.log(1 + (4 * Math.E) / (th * coth * coth));
  const uEff = u + du;
  const impedanceOhm =
    (120 * Math.PI) /
    Math.sqrt(effectivePermittivity) /
    (uEff + 1.393 + 0.667 * Math.log(uEff + 1.444));
  if (
    !Number.isFinite(impedanceOhm) ||
    impedanceOhm <= 0 ||
    !Number.isFinite(effectivePermittivity) ||
    effectivePermittivity < 1
  )
    throw new Error('Microstrip impedance estimation produced a non-physical result.');
  return { impedanceOhm, effectivePermittivity, formula: MICROSTRIP_FORMULA };
}

function bisectWidth(
  lowerWidthMm: number,
  upperWidthMm: number,
  targetImpedanceOhm: number,
  impedanceAt: (widthMm: number) => number,
  label: string,
): { traceWidthMm: number; impedanceOhm: number } {
  const maxImpedance = impedanceAt(lowerWidthMm);
  const minImpedance = impedanceAt(upperWidthMm);
  if (targetImpedanceOhm > maxImpedance || targetImpedanceOhm < minImpedance)
    throw new Error(
      `${label} target impedance ${targetImpedanceOhm} Ohm is physically unreachable for this stackup within the supported width bounds; reachable impedance is approximately ${minImpedance.toFixed(3)} to ${maxImpedance.toFixed(3)} Ohm.`,
    );
  let low = lowerWidthMm;
  let high = upperWidthMm;
  for (let iteration = 0; iteration < 120; iteration++) {
    const mid = (low + high) / 2;
    const value = impedanceAt(mid);
    if (Math.abs(value - targetImpedanceOhm) < 1e-11)
      return { traceWidthMm: mid, impedanceOhm: value };
    if (value > targetImpedanceOhm) low = mid;
    else high = mid;
  }
  const traceWidthMm = (low + high) / 2;
  const impedanceOhm = impedanceAt(traceWidthMm);
  if (Math.abs(impedanceOhm - targetImpedanceOhm) >= 1e-4)
    throw new Error(`${label} width estimation did not converge on the target impedance.`);
  return { traceWidthMm, impedanceOhm };
}

export function estimateMicrostripWidthForImpedance(
  input: MicrostripWidthEstimateInput,
): MicrostripWidthEstimate {
  positiveRange(input?.targetImpedanceOhm, 0, 1000, 'targetImpedanceOhm', true);
  positiveRange(input?.dielectricHeightMm, 0, 100, 'dielectricHeightMm', true);
  positiveRange(input?.copperThicknessMm, 0, 10, 'copperThicknessMm');
  positiveRange(input?.relativePermittivity, 1, 30, 'relativePermittivity');
  const span = { ...input };
  const widthAtRatio = (ratio: number) => input.dielectricHeightMm * ratio;
  const lowerRatio = MICROSTRIP_WIDTH_TO_HEIGHT_MIN * 1.0001;
  const upperRatio = MICROSTRIP_WIDTH_TO_HEIGHT_MAX * 0.9999;
  const estimate = bisectWidth(
    widthAtRatio(lowerRatio),
    widthAtRatio(upperRatio),
    input.targetImpedanceOhm,
    (widthMm) =>
      computeMicrostripImpedance({
        traceWidthMm: widthMm,
        dielectricHeightMm: span.dielectricHeightMm,
        copperThicknessMm: span.copperThicknessMm,
        relativePermittivity: span.relativePermittivity,
      }).impedanceOhm,
    'Microstrip',
  );
  const verified = computeMicrostripImpedance({
    traceWidthMm: estimate.traceWidthMm,
    dielectricHeightMm: input.dielectricHeightMm,
    copperThicknessMm: input.copperThicknessMm,
    relativePermittivity: input.relativePermittivity,
  });
  return {
    traceWidthMm: estimate.traceWidthMm,
    impedanceOhm: verified.impedanceOhm,
    formula: MICROSTRIP_FORMULA,
  };
}

function checkStriplineInputs(input: StriplineImpedanceInput) {
  if (!input || typeof input !== 'object')
    throw new Error('Stripline impedance input is required.');
  positiveRange(input.planeSpacingMm, 0, 100, 'planeSpacingMm', true);
  positiveRange(input.copperThicknessMm, 0, 10, 'copperThicknessMm');
  positiveRange(input.relativePermittivity, 1, 30, 'relativePermittivity');
  finiteNumber(input.traceWidthMm, 'traceWidthMm');
  if (input.traceWidthMm <= 0) throw new Error('traceWidthMm must be > 0.');
  if (input.copperThicknessMm >= input.planeSpacingMm / 2)
    throw new Error('copperThicknessMm must be less than half of planeSpacingMm.');
  const ratio = input.traceWidthMm / input.planeSpacingMm;
  if (
    !Number.isFinite(ratio) ||
    ratio <= STRIPLINE_WIDTH_TO_SPACING_MIN ||
    ratio > STRIPLINE_WIDTH_TO_SPACING_MAX
  )
    throw new Error(
      `Stripline trace width-to-plane-spacing ratio (w/b) must be > ${STRIPLINE_WIDTH_TO_SPACING_MIN} and <= ${STRIPLINE_WIDTH_TO_SPACING_MAX}; received ${input.traceWidthMm}/${input.planeSpacingMm}.`,
    );
}

export function computeStriplineImpedance(
  input: StriplineImpedanceInput,
): StriplineImpedanceResult {
  checkStriplineInputs(input);
  const { traceWidthMm, planeSpacingMm, copperThicknessMm, relativePermittivity } = input;
  const argument = (1.9 * planeSpacingMm) / (0.8 * traceWidthMm + copperThicknessMm);
  if (argument <= 1)
    throw new Error('Stripline impedance formula argument must exceed 1 for a positive impedance.');
  const effectivePermittivity = relativePermittivity;
  const impedanceOhm = (60 / Math.sqrt(effectivePermittivity)) * Math.log(argument);
  if (!Number.isFinite(impedanceOhm) || impedanceOhm <= 0)
    throw new Error('Stripline impedance estimation produced a non-physical result.');
  return { impedanceOhm, effectivePermittivity, formula: STRIPLINE_FORMULA };
}

export function estimateStriplineWidthForImpedance(
  input: StriplineWidthEstimateInput,
): StriplineWidthEstimate {
  positiveRange(input?.targetImpedanceOhm, 0, 1000, 'targetImpedanceOhm', true);
  positiveRange(input?.planeSpacingMm, 0, 100, 'planeSpacingMm', true);
  positiveRange(input?.copperThicknessMm, 0, 10, 'copperThicknessMm');
  positiveRange(input?.relativePermittivity, 1, 30, 'relativePermittivity');
  if (input.copperThicknessMm >= input.planeSpacingMm / 2)
    throw new Error('copperThicknessMm must be less than half of planeSpacingMm.');
  const lowerWidth = input.planeSpacingMm * STRIPLINE_WIDTH_TO_SPACING_MIN * 1.0001;
  const upperRatio = Math.min(
    STRIPLINE_WIDTH_TO_SPACING_MAX * 0.9999,
    (1.8 * input.planeSpacingMm - input.copperThicknessMm) / (0.8 * input.planeSpacingMm),
  );
  const upperWidth = input.planeSpacingMm * upperRatio;
  if (upperWidth <= lowerWidth)
    throw new Error(
      'Stripline target impedance is physically unreachable because copper thickness leaves no positive-impedance width range for this plane spacing.',
    );
  const impedanceAt = (widthMm: number) =>
    computeStriplineImpedance({
      traceWidthMm: widthMm,
      planeSpacingMm: input.planeSpacingMm,
      copperThicknessMm: input.copperThicknessMm,
      relativePermittivity: input.relativePermittivity,
    }).impedanceOhm;
  const estimate = bisectWidth(
    lowerWidth,
    upperWidth,
    input.targetImpedanceOhm,
    impedanceAt,
    'Stripline',
  );
  return {
    traceWidthMm: estimate.traceWidthMm,
    impedanceOhm: impedanceAt(estimate.traceWidthMm),
    formula: STRIPLINE_FORMULA,
  };
}

export function computeDifferentialMicrostripImpedance(
  input: DifferentialMicrostripImpedanceInput,
): DifferentialMicrostripImpedanceResult {
  if (!input || typeof input !== 'object')
    throw new Error('Differential microstrip impedance input is required.');
  finiteNumber(input.traceGapMm, 'traceGapMm');
  if (input.traceGapMm <= 0) throw new Error('traceGapMm must be > 0.');
  if (input.traceGapMm > 10_000) throw new Error('traceGapMm must be <= 10000.');
  const singleEnded = computeMicrostripImpedance(input);
  const ratio = input.traceGapMm / input.dielectricHeightMm;
  const differentialImpedanceOhm =
    2 * singleEnded.impedanceOhm * (1 - 0.48 * Math.exp(-0.96 * ratio));
  if (!Number.isFinite(differentialImpedanceOhm) || differentialImpedanceOhm <= 0)
    throw new Error('Differential microstrip impedance estimation produced a non-physical result.');
  return {
    differentialImpedanceOhm,
    singleEndedImpedanceOhm: singleEnded.impedanceOhm,
    effectivePermittivity: singleEnded.effectivePermittivity,
    formula: DIFFERENTIAL_MICROSTRIP_FORMULA,
  };
}
