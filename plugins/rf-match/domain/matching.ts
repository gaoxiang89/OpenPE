import { compileCapabilitySchema } from '../../../api/capability-schema';
import { parseTouchstoneS1p, TOUCHSTONE_MAX_TEXT_LENGTH } from './touchstone';

export const RF_MATCH_PLUGIN_ID = 'rf-match@openpe';

export type ComplexValue = { real: number; imag: number };

export type MatchingElement =
  | { kind: 'series-l'; henry: number }
  | { kind: 'series-c'; farad: number }
  | { kind: 'shunt-l'; henry: number }
  | { kind: 'shunt-c'; farad: number };

export type MatchingLoad =
  | { kind: 'touchstone-s1p'; text: string }
  | { kind: 'constant-gamma'; gamma: ComplexValue; frequenciesHz: number[] };

export type MatchingAnalysisInput = {
  load: MatchingLoad;
  systemImpedanceOhm: number;
  elements: MatchingElement[];
  returnLossThresholdDb?: number;
};

export type MatchingFrequencyPoint = {
  frequencyHz: number;
  s11Db: number;
  phaseDeg: number;
  vswr: number | null;
};

export type MatchingSummary = {
  minS11Db: number;
  minS11FrequencyHz: number;
  bandStartHz: number;
  bandStopHz: number;
  bandwidthHz: number;
  fractionalBandwidth: number;
};

export type MatchingAnalysisResult = {
  before: MatchingFrequencyPoint[];
  after: MatchingFrequencyPoint[];
  summary: MatchingSummary;
};

const complexSchema = {
  type: 'object',
  required: ['real', 'imag'],
  additionalProperties: false,
  properties: {
    real: { type: 'number' },
    imag: { type: 'number' },
  },
};

export const MATCHING_ANALYSIS_INPUT_SCHEMA = {
  type: 'object',
  required: ['load', 'systemImpedanceOhm', 'elements'],
  additionalProperties: false,
  properties: {
    load: {
      anyOf: [
        {
          type: 'object',
          required: ['kind', 'text'],
          additionalProperties: false,
          properties: {
            kind: { enum: ['touchstone-s1p'] },
            text: { type: 'string', minLength: 1, maxLength: TOUCHSTONE_MAX_TEXT_LENGTH },
          },
        },
        {
          type: 'object',
          required: ['kind', 'gamma', 'frequenciesHz'],
          additionalProperties: false,
          properties: {
            kind: { enum: ['constant-gamma'] },
            gamma: complexSchema,
            frequenciesHz: {
              type: 'array',
              minItems: 1,
              maxItems: 50_000,
              items: { type: 'number' },
            },
          },
        },
      ],
    },
    systemImpedanceOhm: { type: 'number', exclusiveMinimum: 0, maximum: 10_000 },
    elements: {
      type: 'array',
      minItems: 0,
      maxItems: 8,
      items: {
        anyOf: [
          {
            type: 'object',
            required: ['kind', 'henry'],
            additionalProperties: false,
            properties: {
              kind: { enum: ['series-l'] },
              henry: { type: 'number', exclusiveMinimum: 0, maximum: 1e-2 },
            },
          },
          {
            type: 'object',
            required: ['kind', 'farad'],
            additionalProperties: false,
            properties: {
              kind: { enum: ['series-c'] },
              farad: { type: 'number', minimum: 1e-18, maximum: 1e-2 },
            },
          },
          {
            type: 'object',
            required: ['kind', 'henry'],
            additionalProperties: false,
            properties: {
              kind: { enum: ['shunt-l'] },
              henry: { type: 'number', exclusiveMinimum: 0, maximum: 1e-2 },
            },
          },
          {
            type: 'object',
            required: ['kind', 'farad'],
            additionalProperties: false,
            properties: {
              kind: { enum: ['shunt-c'] },
              farad: { type: 'number', minimum: 1e-18, maximum: 1e-2 },
            },
          },
        ],
      },
    },
    returnLossThresholdDb: { type: 'number', exclusiveMinimum: 0, maximum: 60 },
  },
};

const validateInput = compileCapabilitySchema(MATCHING_ANALYSIS_INPUT_SCHEMA);

function divideComplex(a: ComplexValue, b: ComplexValue, context: string): ComplexValue {
  const denominatorMagnitude = Math.hypot(b.real, b.imag);
  if (!Number.isFinite(denominatorMagnitude) || denominatorMagnitude < 1e-12) {
    throw new Error(`${context}: singular or near-zero complex denominator.`);
  }
  const denominatorSquared = denominatorMagnitude * denominatorMagnitude;
  const real = (a.real * b.real + a.imag * b.imag) / denominatorSquared;
  const imag = (a.imag * b.real - a.real * b.imag) / denominatorSquared;
  if (!Number.isFinite(real) || !Number.isFinite(imag)) {
    throw new Error(`${context}: complex division produced a non-finite value.`);
  }
  return { real, imag };
}

function gammaFromImpedance(z: ComplexValue, referenceImpedanceOhm: number): ComplexValue {
  return divideComplex(
    { real: z.real - referenceImpedanceOhm, imag: z.imag },
    { real: z.real + referenceImpedanceOhm, imag: z.imag },
    'Reflection coefficient calculation',
  );
}

function impedanceFromGamma(gamma: ComplexValue, referenceImpedanceOhm: number): ComplexValue {
  return divideComplex(
    {
      real: referenceImpedanceOhm * (1 + gamma.real),
      imag: referenceImpedanceOhm * gamma.imag,
    },
    { real: 1 - gamma.real, imag: -gamma.imag },
    'Load impedance conversion',
  );
}

function pointFromGamma(frequencyHz: number, gamma: ComplexValue): MatchingFrequencyPoint {
  const magnitude = Math.hypot(gamma.real, gamma.imag);
  const s11Db = Math.max(-300, 20 * Math.log10(Math.max(magnitude, 1e-15)));
  const phaseDeg = (Math.atan2(gamma.imag, gamma.real) * 180) / Math.PI;
  const vswr = magnitude >= 1 - 1e-12 ? null : (1 + magnitude) / (1 - magnitude);
  if (
    !Number.isFinite(s11Db) ||
    !Number.isFinite(phaseDeg) ||
    (vswr !== null && !Number.isFinite(vswr))
  ) {
    throw new Error('Matching analysis produced a non-finite frequency point.');
  }
  return { frequencyHz, s11Db, phaseDeg, vswr };
}

/**
 * `elements` are ordered from the source (input port) toward the load. Each
 * frequency starts at Z_load and applies elements from the last array entry
 * back toward the first, stepping toward the source port.
 * `before` is load Γ wrt `systemImpedanceOhm`; `after` is input Γ wrt the same
 * reference impedance. The band in `summary` is the contiguous run of `after`
 * points with s11Db <= -returnLossThresholdDb containing the minimum point.
 * When the minimum does not reach the threshold, or the run is a single point,
 * bandwidth and fractional bandwidth are 0 at the minimum frequency.
 * Lumped quasi-static model only: no SRF/parasitics, trace parasitics or EM coupling.
 */
export function analyzeMatchingNetwork(input: MatchingAnalysisInput): MatchingAnalysisResult {
  const check = validateInput(input);
  if (!check.valid) throw new Error(`RF matching input: ${check.error}`);

  const returnLossThresholdDb = input.returnLossThresholdDb ?? 10;
  const referenceImpedanceOhm = input.systemImpedanceOhm;
  let frequenciesHz: number[];
  let loadImpedances: ComplexValue[];

  if (input.load.kind === 'touchstone-s1p') {
    const parsed = parseTouchstoneS1p(input.load.text);
    frequenciesHz = parsed.frequenciesHz;
    loadImpedances = parsed.s11.map((gamma) =>
      impedanceFromGamma(gamma, parsed.referenceImpedanceOhm),
    );
  } else {
    frequenciesHz = input.load.frequenciesHz.slice();
    for (let i = 0; i < frequenciesHz.length; i++) {
      const frequencyHz = frequenciesHz[i];
      if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) {
        throw new Error('Constant-gamma load frequencies must be positive and finite.');
      }
      if (i > 0 && frequencyHz <= frequenciesHz[i - 1]) {
        throw new Error('Constant-gamma load frequencies must be strictly increasing.');
      }
    }
    const loadGamma = input.load.gamma;
    loadImpedances = frequenciesHz.map(() => impedanceFromGamma(loadGamma, referenceImpedanceOhm));
  }

  const before: MatchingFrequencyPoint[] = [];
  const after: MatchingFrequencyPoint[] = [];
  for (let pointIndex = 0; pointIndex < frequenciesHz.length; pointIndex++) {
    const frequencyHz = frequenciesHz[pointIndex];
    const omega = 2 * Math.PI * frequencyHz;
    let impedance = loadImpedances[pointIndex];
    before.push(pointFromGamma(frequencyHz, gammaFromImpedance(impedance, referenceImpedanceOhm)));

    for (let index = input.elements.length - 1; index >= 0; index--) {
      const element = input.elements[index];
      if (element.kind === 'series-l') {
        impedance = { real: impedance.real, imag: impedance.imag + omega * element.henry };
      } else if (element.kind === 'series-c') {
        const reactance = 1 / (omega * element.farad);
        impedance = { real: impedance.real, imag: impedance.imag - reactance };
      } else if (element.kind === 'shunt-l') {
        const oneOverZ = divideComplex({ real: 1, imag: 0 }, impedance, 'Shunt admittance');
        const oneOverZp = { real: 0, imag: -1 / (omega * element.henry) };
        impedance = divideComplex(
          { real: 1, imag: 0 },
          { real: oneOverZ.real + oneOverZp.real, imag: oneOverZ.imag + oneOverZp.imag },
          'Shunt parallel combination',
        );
      } else {
        const oneOverZ = divideComplex({ real: 1, imag: 0 }, impedance, 'Shunt admittance');
        const oneOverZp = { real: 0, imag: omega * element.farad };
        impedance = divideComplex(
          { real: 1, imag: 0 },
          { real: oneOverZ.real + oneOverZp.real, imag: oneOverZ.imag + oneOverZp.imag },
          'Shunt parallel combination',
        );
      }
      if (!Number.isFinite(impedance.real) || !Number.isFinite(impedance.imag)) {
        throw new Error('Matching network produced a non-finite impedance.');
      }
    }
    after.push(pointFromGamma(frequencyHz, gammaFromImpedance(impedance, referenceImpedanceOhm)));
  }

  let minIndex = 0;
  for (let i = 1; i < after.length; i++) {
    if (after[i].s11Db < after[minIndex].s11Db) minIndex = i;
  }
  const minPoint = after[minIndex];
  const threshold = -returnLossThresholdDb;
  let startIndex = minIndex;
  let stopIndex = minIndex;
  if (minPoint.s11Db <= threshold) {
    while (startIndex > 0 && after[startIndex - 1].s11Db <= threshold) startIndex--;
    while (stopIndex + 1 < after.length && after[stopIndex + 1].s11Db <= threshold) stopIndex++;
  }
  const bandStartHz = after[startIndex].frequencyHz;
  const bandStopHz = after[stopIndex].frequencyHz;
  const bandwidthHz = bandStopHz - bandStartHz;
  const fractionalBandwidth = bandwidthHz / minPoint.frequencyHz;
  if (!Number.isFinite(bandwidthHz) || !Number.isFinite(fractionalBandwidth)) {
    throw new Error('Matching summary produced a non-finite bandwidth.');
  }

  return {
    before,
    after,
    summary: {
      minS11Db: minPoint.s11Db,
      minS11FrequencyHz: minPoint.frequencyHz,
      bandStartHz,
      bandStopHz,
      bandwidthHz,
      fractionalBandwidth,
    },
  };
}

export function toSmithCoordinate(
  impedance: { real: number; imag: number },
  referenceImpedanceOhm: number,
): { x: number; y: number } {
  if (!Number.isFinite(referenceImpedanceOhm) || referenceImpedanceOhm <= 0) {
    throw new Error('Smith chart reference impedance must be positive and finite.');
  }
  if (!Number.isFinite(impedance.real) || !Number.isFinite(impedance.imag)) {
    throw new Error('Impedance must have finite real and imaginary parts.');
  }
  const gamma = divideComplex(
    { real: impedance.real - referenceImpedanceOhm, imag: impedance.imag },
    { real: impedance.real + referenceImpedanceOhm, imag: impedance.imag },
    'Smith coordinate conversion',
  );
  return { x: gamma.real, y: gamma.imag };
}
