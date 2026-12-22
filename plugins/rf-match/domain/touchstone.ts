export type TouchstoneComplex = { real: number; imag: number };
export type TouchstoneFormat = 'RI' | 'MA' | 'DB';

export type TouchstoneS1pResult = {
  frequenciesHz: number[];
  s11: TouchstoneComplex[];
  referenceImpedanceOhm: number;
  format: TouchstoneFormat;
};

export const TOUCHSTONE_MAX_TEXT_LENGTH = 4_000_000;
export const TOUCHSTONE_MAX_POINTS = 100_000;

const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const UNITS: Record<string, number> = { hz: 1, khz: 1e3, mhz: 1e6, ghz: 1e9 };

function numericToken(token: string, context: string): number {
  if (!NUMBER_PATTERN.test(token)) {
    throw new Error(`Invalid Touchstone numeric token "${token}" for ${context}.`);
  }
  const value = Number(token);
  if (!Number.isFinite(value)) {
    throw new Error(`Touchstone value "${token}" for ${context} is not finite.`);
  }
  return value;
}

function positiveIntegerToken(token: string, context: string): number {
  if (!/^\d+$/.test(token)) {
    throw new Error(`Expected an integer for Touchstone ${context}, received "${token}".`);
  }
  const value = Number(token);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Touchstone ${context} must be a positive integer.`);
  }
  return value;
}

/**
 * Parse Touchstone 1.0 single-port S-parameter text.
 * Defaults when the `#` option line omits them: frequency in Hz, S parameters,
 * MA (magnitude/angle in degrees) data format, and 50 ohm reference impedance.
 * Only S parameters, one port, and at most 100,000 points are supported.
 */
export function parseTouchstoneS1p(text: string): TouchstoneS1pResult {
  if (typeof text !== 'string') throw new Error('Touchstone input must be text.');
  if (text.length > TOUCHSTONE_MAX_TEXT_LENGTH) {
    throw new Error('Touchstone text exceeds the 4,000,000 character limit.');
  }

  let frequencyScale = 1;
  let unitSeen = false;
  let format: TouchstoneFormat = 'MA';
  let formatSeen = false;
  let parameterSeen = false;
  let referenceImpedanceOhm = 50;
  let optionLineSeen = false;
  let expectedFrequencies: number | null = null;
  let versionSeen = false;
  let networkDataSeen = false;
  const tokens: string[] = [];

  const lines = text.split(/\r\n|\n|\r/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const commentAt = lines[lineIndex].indexOf('!');
    const withoutComment = (
      commentAt >= 0 ? lines[lineIndex].slice(0, commentAt) : lines[lineIndex]
    ).trim();
    if (!withoutComment) continue;

    if (withoutComment.startsWith('[')) {
      const match = /^\[([^\]]+)\]\s*(.*)$/.exec(withoutComment);
      if (!match) throw new Error(`Malformed Touchstone keyword on line ${lineIndex + 1}.`);
      const keyword = match[1].trim().toLowerCase().replace(/\s+/g, ' ');
      const rest = match[2].trim();
      const lineTokens = rest ? rest.split(/\s+/) : [];
      if (keyword === 'version') {
        if (versionSeen) throw new Error('Duplicate [Version] keyword in Touchstone data.');
        if (lineTokens.length !== 1 || !/^1\.\d+$/.test(lineTokens[0])) {
          throw new Error('Only Touchstone [Version] 1.x is supported.');
        }
        versionSeen = true;
      } else if (keyword === 'number of ports') {
        if (lineTokens.length !== 1 || lineTokens[0] !== '1') {
          throw new Error('Only [Number of Ports] 1 is supported by this single-port parser.');
        }
      } else if (keyword === 'number of frequencies') {
        if (expectedFrequencies !== null) {
          throw new Error('Duplicate [Number of Frequencies] keyword in Touchstone data.');
        }
        if (lineTokens.length !== 1) {
          throw new Error('[Number of Frequencies] requires one integer value.');
        }
        expectedFrequencies = positiveIntegerToken(lineTokens[0], 'number of frequencies');
      } else if (keyword === 'network data') {
        if (networkDataSeen)
          throw new Error('Duplicate [Network Data] keyword in Touchstone data.');
        if (lineTokens.length !== 0) {
          throw new Error('[Network Data] must not share its line with data tokens.');
        }
        networkDataSeen = true;
      } else {
        throw new Error(`Unsupported Touchstone keyword [${match[1].trim()}].`);
      }
      continue;
    }

    if (withoutComment.startsWith('#')) {
      if (optionLineSeen) throw new Error('Duplicate Touchstone # option line.');
      if (tokens.length > 0) throw new Error('Touchstone # option line must precede network data.');
      optionLineSeen = true;
      const optionTokens = withoutComment.slice(1).trim().split(/\s+/).filter(Boolean);
      for (let i = 0; i < optionTokens.length; i++) {
        const option = optionTokens[i].toLowerCase();
        if (Object.hasOwn(UNITS, option)) {
          if (unitSeen) throw new Error('Duplicate frequency unit in Touchstone option line.');
          unitSeen = true;
          frequencyScale = UNITS[option];
        } else if (option === 's') {
          if (parameterSeen) throw new Error('Duplicate parameter type in Touchstone option line.');
          parameterSeen = true;
        } else if (option === 'y' || option === 'z') {
          throw new Error(
            `Unsupported Touchstone parameter type ${option.toUpperCase()}; only S is supported.`,
          );
        } else if (option === 'ri' || option === 'ma' || option === 'db') {
          if (formatSeen) throw new Error('Duplicate data format in Touchstone option line.');
          formatSeen = true;
          format = option.toUpperCase() as TouchstoneFormat;
        } else if (option === 'r') {
          if (i + 1 >= optionTokens.length) {
            throw new Error('Touchstone option R requires a positive reference impedance value.');
          }
          referenceImpedanceOhm = numericToken(optionTokens[++i], 'reference impedance');
          if (!(referenceImpedanceOhm > 0)) {
            throw new Error('Touchstone reference impedance R must be positive and finite.');
          }
        } else {
          throw new Error(`Unsupported Touchstone option token "${optionTokens[i]}".`);
        }
      }
      continue;
    }

    tokens.push(...withoutComment.split(/\s+/));
  }

  if (tokens.length === 0) throw new Error('Touchstone file contains no network data points.');
  if (tokens.length % 3 !== 0) {
    throw new Error('Touchstone network data token count is not divisible by 3.');
  }
  const pointCount = tokens.length / 3;
  if (pointCount < 1 || pointCount > TOUCHSTONE_MAX_POINTS) {
    throw new Error(`Touchstone point count must be between 1 and ${TOUCHSTONE_MAX_POINTS}.`);
  }
  if (expectedFrequencies !== null && expectedFrequencies !== pointCount) {
    throw new Error(
      `Touchstone [Number of Frequencies] declares ${expectedFrequencies} points but ${pointCount} were parsed.`,
    );
  }

  const frequenciesHz: number[] = [];
  const s11: TouchstoneComplex[] = [];
  for (let point = 0; point < pointCount; point++) {
    const offset = point * 3;
    const rawFrequency = numericToken(tokens[offset], 'frequency');
    const frequencyHz = rawFrequency * frequencyScale;
    if (!Number.isFinite(frequencyHz)) {
      throw new Error('Touchstone frequencies must be finite after unit scaling.');
    }
    if (frequenciesHz.length > 0 && frequencyHz <= frequenciesHz[frequenciesHz.length - 1]) {
      throw new Error('Touchstone frequencies must be strictly increasing.');
    }
    frequenciesHz.push(frequencyHz);

    const first = numericToken(tokens[offset + 1], 'S11 value 1');
    const second = numericToken(tokens[offset + 2], 'S11 value 2');
    let real: number;
    let imag: number;
    if (format === 'RI') {
      real = first;
      imag = second;
    } else {
      if (format === 'MA' && first < 0) {
        throw new Error('Touchstone MA magnitude must be non-negative.');
      }
      const magnitude = format === 'DB' ? 10 ** (first / 20) : first;
      const radians = (second * Math.PI) / 180;
      real = magnitude * Math.cos(radians);
      imag = magnitude * Math.sin(radians);
    }
    if (!Number.isFinite(real) || !Number.isFinite(imag)) {
      throw new Error('Touchstone S11 conversion produced a non-finite value.');
    }
    s11.push({ real, imag });
  }

  return { frequenciesHz, s11, referenceImpedanceOhm, format };
}

export function renormalizeS11(
  s11: { real: number; imag: number },
  fromZ: number,
  toZ: number,
): { real: number; imag: number } {
  if (!Number.isFinite(fromZ) || fromZ <= 0 || !Number.isFinite(toZ) || toZ <= 0) {
    throw new Error('Renormalization reference impedances must be positive and finite.');
  }
  if (!Number.isFinite(s11.real) || !Number.isFinite(s11.imag)) {
    throw new Error('S11 must have finite real and imaginary parts.');
  }
  const dr1 = 1 - s11.real;
  const di1 = -s11.imag;
  const den1 = Math.hypot(dr1, di1);
  if (den1 < 1e-12 || !Number.isFinite(den1)) {
    throw new Error('Cannot renormalize S11: denominator (1 - Γ) is singular or too small.');
  }
  const nr1 = fromZ * (1 + s11.real);
  const ni1 = fromZ * s11.imag;
  const zReal = (nr1 * dr1 + ni1 * di1) / (den1 * den1);
  const zImag = (ni1 * dr1 - nr1 * di1) / (den1 * den1);

  const nr2 = zReal - toZ;
  const ni2 = zImag;
  const dr2 = zReal + toZ;
  const di2 = zImag;
  const den2 = Math.hypot(dr2, di2);
  if (
    !Number.isFinite(zReal) ||
    !Number.isFinite(zImag) ||
    den2 < 1e-12 ||
    !Number.isFinite(den2)
  ) {
    throw new Error(
      'Cannot renormalize S11: impedance conversion produced a singular denominator.',
    );
  }
  const real = (nr2 * dr2 + ni2 * di2) / (den2 * den2);
  const imag = (ni2 * dr2 - nr2 * di2) / (den2 * den2);
  if (!Number.isFinite(real) || !Number.isFinite(imag)) {
    throw new Error('Renormalization produced a non-finite S11 value.');
  }
  return { real, imag };
}
