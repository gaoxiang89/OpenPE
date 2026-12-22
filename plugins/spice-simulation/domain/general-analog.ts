import { compileCapabilitySchema } from '../../../api/capability-schema';
import { passiveValue } from '../../../lib/passive-value';
import { displayPartValue, partFields } from '../../../lib/library';
import { child } from '../../../lib/sexpr';
import { participatesInSimulation, simulationParts } from '../../../lib/simulation-participation';
import { activePassiveModel } from '../../../lib/simulation-model-source';
import { spiceLibrary, spiceNets, SPICE_PORT, type SpiceCircuit } from './spice';
import type { Part } from '../../../lib/circuit';

export const GENERAL_ANALOG_DEVICE_KINDS = [
  'diode',
  'npn',
  'pnp',
  'nmos',
  'pmos',
  'opamp',
  'voltage-source',
  'current-source',
] as const;
export type GeneralAnalogDeviceKind = (typeof GENERAL_ANALOG_DEVICE_KINDS)[number];

export type GeneralAnalogAnalysis =
  | { kind: 'tran'; stop: number; step: number; start?: number; maxStep?: number }
  | { kind: 'op' }
  | { kind: 'ac'; scale: 'dec' | 'lin'; points: number; start: number; stop: number };

export type GeneralAnalogWaveform =
  | { kind: 'dc'; value: number }
  | {
      kind: 'pulse';
      initial: number;
      pulsed: number;
      delay: number;
      rise: number;
      fall: number;
      width: number;
      period: number;
    }
  | { kind: 'sin'; offset: number; amplitude: number; frequency: number };

export type GeneralAnalogDeviceInput = {
  partId: string;
  kind: GeneralAnalogDeviceKind;
  pins: string[];
  is?: number;
  n?: number;
  bf?: number;
  kp?: number;
  vt0?: number;
  gain?: number;
  gbwHz?: number;
  inputResistance?: number;
  outputResistance?: number;
  waveform?: GeneralAnalogWaveform;
  ac?: { magnitude: number; phase?: number };
};

export type GeneralAnalogSettings = {
  analysis: GeneralAnalogAnalysis;
  devices: GeneralAnalogDeviceInput[];
};

export type GeneralAnalogInstance = {
  ref: string;
  partId: string;
  instanceName: string;
  deviceKind: string;
  nodes: string[];
  line: string;
};

export type GeneralAnalogDeck = {
  deck: string;
  analysisKind: 'tran' | 'op' | 'ac';
  lines: string[];
  instances: GeneralAnalogInstance[];
  notices: string[];
  notSupported: string[];
};

export type GeneralAnalogRawRealResult = {
  kind: 'tran' | 'op';
  variables: string[];
  pointCount: number;
  realSeries: Record<string, number[]>;
};

export type GeneralAnalogRawComplexResult = {
  kind: 'ac';
  variables: string[];
  pointCount: number;
  complexSeries: Record<string, Array<{ real: number; imag: number }>>;
};

export type GeneralAnalogRawResult = GeneralAnalogRawRealResult | GeneralAnalogRawComplexResult;

const strictObject = (
  required: string[],
  properties: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties,
  ...extra,
});

const sourceWaveformSchema = {
  anyOf: [
    strictObject(['kind', 'value'], { kind: { const: 'dc' }, value: { type: 'number' } }),
    strictObject(['kind', 'initial', 'pulsed', 'delay', 'rise', 'fall', 'width', 'period'], {
      kind: { const: 'pulse' },
      initial: { type: 'number' },
      pulsed: { type: 'number' },
      delay: { type: 'number' },
      rise: { type: 'number' },
      fall: { type: 'number' },
      width: { type: 'number' },
      period: { type: 'number' },
    }),
    strictObject(['kind', 'offset', 'amplitude', 'frequency'], {
      kind: { const: 'sin' },
      offset: { type: 'number' },
      amplitude: { type: 'number' },
      frequency: { type: 'number' },
    }),
  ],
};

const deviceSchema = strictObject(['partId', 'kind', 'pins'], {
  partId: { type: 'string', minLength: 1, maxLength: 128 },
  kind: { enum: [...GENERAL_ANALOG_DEVICE_KINDS] },
  pins: {
    type: 'array',
    minItems: 2,
    maxItems: 5,
    items: { type: 'string', minLength: 1, maxLength: 64 },
  },
  is: { type: 'number' },
  n: { type: 'number' },
  bf: { type: 'number' },
  kp: { type: 'number' },
  vt0: { type: 'number' },
  gain: { type: 'number' },
  gbwHz: { type: 'number' },
  inputResistance: { type: 'number' },
  outputResistance: { type: 'number' },
  waveform: sourceWaveformSchema,
  ac: strictObject(['magnitude'], { magnitude: { type: 'number' }, phase: { type: 'number' } }),
});

export const GENERAL_ANALOG_SETTINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['analysis', 'devices'],
  properties: {
    analysis: {
      anyOf: [
        strictObject(['kind', 'stop', 'step'], {
          kind: { const: 'tran' },
          stop: { type: 'number' },
          step: { type: 'number' },
          start: { type: 'number' },
          maxStep: { type: 'number' },
        }),
        strictObject(['kind'], { kind: { const: 'op' } }),
        strictObject(['kind', 'scale', 'points', 'start', 'stop'], {
          kind: { const: 'ac' },
          scale: { enum: ['dec', 'lin'] },
          points: { type: 'integer' },
          start: { type: 'number' },
          stop: { type: 'number' },
        }),
      ],
    },
    devices: {
      type: 'array',
      minItems: 0,
      maxItems: 256,
      items: deviceSchema,
    },
  },
};

const validateSettingsSchema = compileCapabilitySchema(GENERAL_ANALOG_SETTINGS_SCHEMA);

export function formatSpiceNumber(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n))
    throw new Error('SPICE netlist numbers must be finite.');
  if (n === 0) return '0';
  return String(Number(n.toPrecision(15)));
}

function boundedNumber(
  value: unknown,
  fallback: number,
  label: string,
  bounds: { min: number; minExclusive?: boolean; max?: number },
): number {
  const v = value === undefined ? fallback : value;
  if (typeof v !== 'number' || !Number.isFinite(v))
    throw new Error(`${label} must be a finite number.`);
  if (bounds.minExclusive ? v <= bounds.min : v < bounds.min)
    throw new Error(
      `${label} must be ${bounds.minExclusive ? 'greater than' : 'at least'} ${bounds.min}.`,
    );
  if (bounds.max !== undefined && v > bounds.max)
    throw new Error(`${label} must be at most ${bounds.max}.`);
  return v;
}

function passiveKind(part: Part): 'R' | 'C' | 'L' | null {
  const selected = activePassiveModel(partFields(part));
  if (selected) return selected;
  if (part.libId === 'Device:R') return 'R';
  if (part.libId === 'Device:C') return 'C';
  if (part.libId === 'Device:L') return 'L';
  return null;
}

function isNonStampedMarker(circuit: SpiceCircuit, part: Part): boolean {
  if (part.libId === SPICE_PORT || part.value === 'PWR_FLAG') return true;
  if (part.libId.startsWith('power:') || part.libId === 'Simulation_SPICE:0') return true;
  const library = spiceLibrary(circuit, part);
  return !!library && !!child(library, 'power');
}

const NUMERIC_FIELDS_FOR_KIND: Record<GeneralAnalogDeviceKind, readonly string[]> = {
  diode: ['is', 'n'],
  npn: ['is', 'bf'],
  pnp: ['is', 'bf'],
  nmos: ['kp', 'vt0'],
  pmos: ['kp', 'vt0'],
  opamp: ['gain', 'gbwHz', 'inputResistance', 'outputResistance'],
  'voltage-source': [],
  'current-source': [],
};

function expectedPinCount(kind: GeneralAnalogDeviceKind, count: number): boolean {
  if (kind === 'diode' || kind === 'voltage-source' || kind === 'current-source')
    return count === 2;
  if (kind === 'npn' || kind === 'pnp') return count === 3;
  if (kind === 'nmos' || kind === 'pmos') return count === 3 || count === 4;
  return count === 5;
}

function pinCountDescription(kind: GeneralAnalogDeviceKind): string {
  if (kind === 'nmos' || kind === 'pmos') return '3 or 4';
  return kind === 'diode' || kind === 'voltage-source' || kind === 'current-source'
    ? '2'
    : kind === 'npn' || kind === 'pnp'
      ? '3'
      : '5';
}

function formatSourceWaveform(waveform: GeneralAnalogWaveform, label: string): string {
  if (waveform.kind === 'dc')
    return `DC ${formatSpiceNumber(boundedNumber(waveform.value, 0, `${label} value`, { min: -1e12, max: 1e12 }))}`;
  if (waveform.kind === 'pulse') {
    const initial = boundedNumber(waveform.initial, 0, `${label} initial`, {
      min: -1e12,
      max: 1e12,
    });
    const pulsed = boundedNumber(waveform.pulsed, 0, `${label} pulsed`, { min: -1e12, max: 1e12 });
    const delay = boundedNumber(waveform.delay, 0, `${label} delay`, { min: 0, max: 1e6 });
    const rise = boundedNumber(waveform.rise, 0, `${label} rise`, {
      min: 0,
      minExclusive: true,
      max: 1e6,
    });
    const fall = boundedNumber(waveform.fall, 0, `${label} fall`, {
      min: 0,
      minExclusive: true,
      max: 1e6,
    });
    const width = boundedNumber(waveform.width, 0, `${label} width`, { min: 0, max: 1e6 });
    const period = boundedNumber(waveform.period, 0, `${label} period`, {
      min: 0,
      minExclusive: true,
      max: 1e6,
    });
    return `PULSE(${[initial, pulsed, delay, rise, fall, width, period].map(formatSpiceNumber).join(' ')})`;
  }
  const offset = boundedNumber(waveform.offset, 0, `${label} offset`, { min: -1e12, max: 1e12 });
  const amplitude = boundedNumber(waveform.amplitude, 0, `${label} amplitude`, {
    min: 0,
    max: 1e12,
  });
  const frequency = boundedNumber(waveform.frequency, 0, `${label} frequency`, {
    min: 0,
    minExclusive: true,
    max: 1e12,
  });
  return `SIN(${[offset, amplitude, frequency].map(formatSpiceNumber).join(' ')})`;
}

export const GENERAL_ANALOG_NOTICES: readonly string[] = [
  'Supported device set: two-terminal Device:R, Device:C, Device:L (or basic R/C/L passive model selection on supported two-pin connectors) from native values; explicitly pin-mapped diode, npn, pnp, nmos (level 1), pmos (level 1), opamp, voltage-source and current-source devices; analyses tran, op and ac only.',
  'SPICE voltage sources emit V+ at pins[0] and V- at pins[1]; current sources emit positive current flowing from pins[0] through the source to pins[1]; diode pins are [anode, cathode]; npn/pnp pins are [collector, base, emitter]; nmos/pmos pins are [drain, gate, source] or [drain, gate, source, bulk] with bulk defaulting to source; opamp pins are [nonInverting, inverting, positiveSupply, negativeSupply, output].',
  'Node names (0, n1, ...) and all instance/model/subcircuit names are compiler-generated; no schematic reference, label, model library or user string is written into the netlist. External Sim.Library / .lib bindings and custom SPICE fields are not emitted.',
  'Sources emit DC <value>, PULSE(initial pulsed delay rise fall width period) or SIN(offset amplitude frequency). Optional source ac emits AC magnitude [phase]. In ac analysis, an unoverridden sin source adds AC <amplitude> and other waveforms add AC 0.',
];

export const GENERAL_ANALOG_NOT_SUPPORTED: readonly string[] = [
  'General KiCad schematic import, arbitrary symbols or arbitrary SPICE .model/.subckt/vendor .lib execution is not supported; no KiCad ERC/DRC parity or production qualification is claimed.',
  'Op-amp model is a linear single-pole VCVS subcircuit (A0 gain, Rin input resistance, fixed pole f = GBW / A0 via Rout and C1): positiveSupply and negativeSupply pins are mapped to instance ports but the linear model does not model supply-rail saturation, clipping, input offset or common-mode limits.',
  'Semiconductor models use fixed primitive templates only (diode IS/N; BJT IS/BF with default junction behavior; MOSFET LEVEL=1 KP/VTO without lambda/channel-length modulation, body effect or breakdown parameters). No temperature sweeps, noise analysis, sensitivity or pole-zero analyses are emitted.',
  'Executable directives (.control, .include, .param, shell or script commands) and user-supplied netlist text are never emitted.',
];

export function buildGeneralAnalogDeck(circuit: SpiceCircuit, input: unknown): GeneralAnalogDeck {
  const checked = validateSettingsSchema(input);
  if (!checked.valid) throw new Error(`Invalid general analog settings: ${checked.error}`);
  const settings = input as GeneralAnalogSettings;
  const analysis = settings.analysis;
  if (analysis.kind === 'tran') {
    boundedNumber(analysis.stop, 0, 'Transient stop (s)', { min: 0, minExclusive: true, max: 1e6 });
    boundedNumber(analysis.step, 0, 'Transient step (s)', { min: 0, minExclusive: true, max: 1e6 });
    if (analysis.start !== undefined) {
      boundedNumber(analysis.start, 0, 'Transient start (s)', { min: 0, max: 1e6 });
      if (analysis.start >= analysis.stop)
        throw new Error('Transient start must be smaller than stop.');
    }
    if (analysis.maxStep !== undefined)
      boundedNumber(analysis.maxStep, 0, 'Transient maxStep (s)', {
        min: 0,
        minExclusive: true,
        max: 1e6,
      });
  } else if (analysis.kind === 'ac') {
    if (
      !Number.isSafeInteger(analysis.points) ||
      analysis.points < 1 ||
      analysis.points > 1_000_000
    )
      throw new Error('AC points must be an integer between 1 and 1000000.');
    boundedNumber(analysis.start, 0, 'AC start frequency (Hz)', {
      min: 0,
      minExclusive: true,
      max: 1e15,
    });
    boundedNumber(analysis.stop, 0, 'AC stop frequency (Hz)', {
      min: 0,
      minExclusive: true,
      max: 1e15,
    });
    if (analysis.stop <= analysis.start)
      throw new Error('AC stop frequency must be greater than start frequency.');
  }

  const { node } = spiceNets(circuit);
  const partById = new Map(circuit.parts.map((part) => [part.id, part]));
  const deviceByPartId = new Map<string, GeneralAnalogDeviceInput>();
  const preparedNodes = new Map<string, string[]>();

  for (const entry of settings.devices) {
    if (deviceByPartId.has(entry.partId))
      throw new Error(`Device partId "${entry.partId}" is listed more than once in devices.`);
    const part = partById.get(entry.partId);
    if (!part) throw new Error(`Device partId "${entry.partId}" does not exist in the circuit.`);
    if (!participatesInSimulation(part))
      throw new Error(`${part.ref}: mapped device is excluded from simulation (exclude_from_sim).`);
    if (passiveKind(part))
      throw new Error(
        `${part.ref}: R, C and L passives are stamped from native values and cannot be listed in devices.`,
      );
    if (!expectedPinCount(entry.kind, entry.pins.length))
      throw new Error(
        `${part.ref}: kind ${entry.kind} requires ${pinCountDescription(entry.kind)} pin numbers, got ${entry.pins.length}.`,
      );
    if (new Set(entry.pins).size !== entry.pins.length)
      throw new Error(`${part.ref}: duplicate symbol pin numbers in device pins mapping.`);

    const allowedNumeric = NUMERIC_FIELDS_FOR_KIND[entry.kind];
    const baseAllowed = new Set(['partId', 'kind', 'pins', ...allowedNumeric]);
    const isSource = entry.kind === 'voltage-source' || entry.kind === 'current-source';
    if (isSource) {
      baseAllowed.add('waveform');
      baseAllowed.add('ac');
    }
    for (const key of Object.keys(entry)) {
      if (!baseAllowed.has(key))
        throw new Error(
          `${part.ref}: field "${key}" is not supported for device kind ${entry.kind}.`,
        );
      if (key === 'waveform' && !isSource)
        throw new Error(`${part.ref}: waveform is only supported on independent sources.`);
    }
    if (isSource && !entry.waveform)
      throw new Error(`${part.ref}: ${entry.kind} requires a closed numeric waveform.`);

    const label = `${part.ref} (${entry.kind})`;
    switch (entry.kind) {
      case 'diode':
        boundedNumber(entry.is, 1e-14, `${label} is`, { min: 0, minExclusive: true, max: 1 });
        boundedNumber(entry.n, 1, `${label} n`, { min: 0, minExclusive: true, max: 100 });
        break;
      case 'npn':
      case 'pnp':
        boundedNumber(entry.is, 1e-14, `${label} is`, { min: 0, minExclusive: true, max: 1 });
        boundedNumber(entry.bf, 100, `${label} bf`, { min: 0, minExclusive: true, max: 1e7 });
        break;
      case 'nmos':
      case 'pmos':
        boundedNumber(entry.kp, 2e-5, `${label} kp`, { min: 0, minExclusive: true, max: 1 });
        boundedNumber(entry.vt0, entry.kind === 'nmos' ? 1 : -1, `${label} vt0`, {
          min: -1e4,
          max: 1e4,
        });
        break;
      case 'opamp': {
        const gain = boundedNumber(entry.gain, 1e5, `${label} gain`, {
          min: 1,
          minExclusive: true,
          max: 1e12,
        });
        const gbwHz = boundedNumber(entry.gbwHz, 1e6, `${label} gbwHz`, {
          min: 0,
          minExclusive: true,
          max: 1e12,
        });
        boundedNumber(entry.inputResistance, 1e9, `${label} inputResistance`, {
          min: 0,
          minExclusive: true,
          max: 1e15,
        });
        const rout = boundedNumber(entry.outputResistance, 100, `${label} outputResistance`, {
          min: 0,
          minExclusive: true,
          max: 1e9,
        });
        const cValue = 1 / (2 * Math.PI * (gbwHz / gain) * rout);
        if (!Number.isFinite(cValue) || cValue <= 0)
          throw new Error(
            `${label}: gain, GBW and output resistance produce an invalid pole capacitance.`,
          );
        break;
      }
      default:
        break;
    }

    if (entry.ac) {
      boundedNumber(entry.ac.magnitude, 0, `${label} ac.magnitude`, { min: 0, max: 1e12 });
      if (entry.ac.phase !== undefined)
        boundedNumber(entry.ac.phase, 0, `${label} ac.phase`, { min: -360, max: 360 });
    }

    const nodes = entry.pins.map((pin) => node(part, pin));
    if ((entry.kind === 'diode' || isSource) && nodes[0] === nodes[1])
      throw new Error(`${part.ref}: both device pins resolve to the same net (${nodes[0]}).`);
    deviceByPartId.set(entry.partId, entry);
    preparedNodes.set(entry.partId, nodes);
  }

  const lines: string[] = ['OpenPE general analog analysis', '.options reltol=0.001'];
  const modelAndSubcktLines: string[] = [];
  const instances: GeneralAnalogInstance[] = [];
  const counters: Record<string, number> = {};
  const nextInstance = (prefix: string) => {
    const index = (counters[prefix] ?? 0) + 1;
    counters[prefix] = index;
    return `${prefix}${index}`;
  };

  for (const part of simulationParts(circuit)) {
    const pk = passiveKind(part);
    const entry = deviceByPartId.get(part.id);
    if (!entry) {
      if (pk) {
        const a = node(part, '1');
        const b = node(part, '2');
        if (a === b) throw new Error(`${part.ref}: both passive pins are on the same net (${a}).`);
        const rawText =
          activePassiveModel(partFields(part)) || partFields(part)['OpenPE.ModelSource'] === 'basic'
            ? displayPartValue(part)
            : part.value;
        let value: number;
        try {
          value = passiveValue(rawText, pk);
        } catch (error) {
          throw new Error(`${part.ref}: ${(error as Error).message}`);
        }
        if (!Number.isFinite(value) || value <= 0)
          throw new Error(`${part.ref}: ${pk} value must be positive and finite.`);
        const instanceName = nextInstance(pk);
        const line = `${instanceName} ${a} ${b} ${formatSpiceNumber(value)}`;
        lines.push(line);
        instances.push({
          ref: part.ref,
          partId: part.id,
          instanceName,
          deviceKind: pk,
          nodes: [a, b],
          line,
        });
        continue;
      }
      if (isNonStampedMarker(circuit, part)) continue;
      throw new Error(
        `${part.ref} (${part.libId}): participating non-passive part has no mapping in input.devices. Map its symbol pins explicitly or exclude it with exclude_from_sim.`,
      );
    }

    const nodes = preparedNodes.get(entry.partId)!;
    const label = `${part.ref} (${entry.kind})`;
    let instanceName = '';
    let line = '';
    switch (entry.kind) {
      case 'diode': {
        instanceName = nextInstance('D');
        const modelName = `OPENPE_${instanceName}`;
        line = `${instanceName} ${nodes[0]} ${nodes[1]} ${modelName}`;
        const is = boundedNumber(entry.is, 1e-14, `${label} is`, {
          min: 0,
          minExclusive: true,
          max: 1,
        });
        const n = boundedNumber(entry.n, 1, `${label} n`, { min: 0, minExclusive: true, max: 100 });
        modelAndSubcktLines.push(
          `.model ${modelName} D(IS=${formatSpiceNumber(is)} N=${formatSpiceNumber(n)})`,
        );
        break;
      }
      case 'npn':
      case 'pnp': {
        instanceName = nextInstance('Q');
        const modelName = `OPENPE_${instanceName}`;
        line = `${instanceName} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${modelName}`;
        const is = boundedNumber(entry.is, 1e-14, `${label} is`, {
          min: 0,
          minExclusive: true,
          max: 1,
        });
        const bf = boundedNumber(entry.bf, 100, `${label} bf`, {
          min: 0,
          minExclusive: true,
          max: 1e7,
        });
        const polarity = entry.kind === 'npn' ? 'NPN' : 'PNP';
        modelAndSubcktLines.push(
          `.model ${modelName} ${polarity}(IS=${formatSpiceNumber(is)} BF=${formatSpiceNumber(bf)})`,
        );
        break;
      }
      case 'nmos':
      case 'pmos': {
        instanceName = nextInstance('M');
        const modelName = `OPENPE_${instanceName}`;
        const bulk = nodes.length === 4 ? nodes[3] : nodes[2];
        line = `${instanceName} ${nodes[0]} ${nodes[1]} ${nodes[2]} ${bulk} ${modelName}`;
        const kp = boundedNumber(entry.kp, 2e-5, `${label} kp`, {
          min: 0,
          minExclusive: true,
          max: 1,
        });
        const vt0 = boundedNumber(entry.vt0, entry.kind === 'nmos' ? 1 : -1, `${label} vt0`, {
          min: -1e4,
          max: 1e4,
        });
        const polarity = entry.kind === 'nmos' ? 'NMOS' : 'PMOS';
        modelAndSubcktLines.push(
          `.model ${modelName} ${polarity}(LEVEL=1 KP=${formatSpiceNumber(kp)} VTO=${formatSpiceNumber(vt0)})`,
        );
        break;
      }
      case 'opamp': {
        const index = (counters.X ?? 0) + 1;
        instanceName = nextInstance('X');
        const subcktName = `OPENPE_OA_${index}`;
        const gain = boundedNumber(entry.gain, 1e5, `${label} gain`, {
          min: 1,
          minExclusive: true,
          max: 1e12,
        });
        const gbwHz = boundedNumber(entry.gbwHz, 1e6, `${label} gbwHz`, {
          min: 0,
          minExclusive: true,
          max: 1e12,
        });
        const rin = boundedNumber(entry.inputResistance, 1e9, `${label} inputResistance`, {
          min: 0,
          minExclusive: true,
          max: 1e15,
        });
        const rout = boundedNumber(entry.outputResistance, 100, `${label} outputResistance`, {
          min: 0,
          minExclusive: true,
          max: 1e9,
        });
        const poleHz = gbwHz / gain;
        const cValue = 1 / (2 * Math.PI * poleHz * rout);
        line = `${instanceName} ${nodes.join(' ')} ${subcktName}`;
        modelAndSubcktLines.push(
          `.subckt ${subcktName} inp inn vp vn out`,
          `Rin inp inn ${formatSpiceNumber(rin)}`,
          `E1 nint 0 inp inn ${formatSpiceNumber(gain)}`,
          `Rout nint out ${formatSpiceNumber(rout)}`,
          `C1 nint 0 ${formatSpiceNumber(cValue)}`,
          `.ends ${subcktName}`,
        );
        break;
      }
      case 'voltage-source':
      case 'current-source': {
        const prefix = entry.kind === 'voltage-source' ? 'V' : 'I';
        instanceName = nextInstance(prefix);
        const wave = formatSourceWaveform(entry.waveform!, label);
        let acText = '';
        if (entry.ac) {
          acText = ` AC ${formatSpiceNumber(entry.ac.magnitude)}${
            entry.ac.phase !== undefined ? ` ${formatSpiceNumber(entry.ac.phase)}` : ''
          }`;
        } else if (analysis.kind === 'ac') {
          acText =
            entry.waveform!.kind === 'sin'
              ? ` AC ${formatSpiceNumber(entry.waveform!.amplitude)}`
              : ' AC 0';
        }
        line = `${instanceName} ${nodes[0]} ${nodes[1]} ${wave}${acText}`;
        break;
      }
    }
    lines.push(line);
    instances.push({
      ref: part.ref,
      partId: part.id,
      instanceName,
      deviceKind: entry.kind,
      nodes: [...nodes],
      line,
    });
  }

  lines.push(...modelAndSubcktLines);
  if (analysis.kind === 'tran') {
    const step = formatSpiceNumber(analysis.step);
    const stop = formatSpiceNumber(analysis.stop);
    const extra: string[] = [];
    if (analysis.start !== undefined || analysis.maxStep !== undefined)
      extra.push(formatSpiceNumber(analysis.start ?? 0));
    if (analysis.maxStep !== undefined) extra.push(formatSpiceNumber(analysis.maxStep));
    lines.push(`.tran ${[step, stop, ...extra].join(' ')}`);
  } else if (analysis.kind === 'op') {
    lines.push('.op');
  } else {
    lines.push(
      `.ac ${analysis.scale} ${analysis.points} ${formatSpiceNumber(analysis.start)} ${formatSpiceNumber(analysis.stop)}`,
    );
  }
  lines.push('.end');

  const notices = [...GENERAL_ANALOG_NOTICES];
  if (analysis.kind === 'ac')
    notices.push(
      'AC analysis uses linearized small-signal behavior around the DC operating point.',
    );
  return {
    deck: `${lines.join('\n')}\n`,
    analysisKind: analysis.kind,
    lines,
    instances,
    notices,
    notSupported: [...GENERAL_ANALOG_NOT_SUPPORTED],
  };
}

const REAL_NUMBER_TOKEN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function parseRawRealToken(token: string): number {
  if (!REAL_NUMBER_TOKEN.test(token))
    throw new Error(`Invalid numeric token "${token.slice(0, 80)}" in raw values.`);
  const value = Number(token);
  if (!Number.isFinite(value))
    throw new Error(`Non-finite numeric value "${token.slice(0, 80)}" in raw values.`);
  return value;
}

function parseRawPointValue(token: string): { real: number; imag: number } {
  const parts = token.split(',');
  if (parts.length === 1) return { real: parseRawRealToken(token), imag: 0 };
  if (parts.length !== 2 || !parts[0] || !parts[1])
    throw new Error(`Malformed complex raw token "${token.slice(0, 80)}"; expected re,im.`);
  return { real: parseRawRealToken(parts[0]), imag: parseRawRealToken(parts[1]) };
}

export function parseGeneralAnalogRawAscii(
  text: string,
  analysis: 'tran' | 'op' | 'ac',
): GeneralAnalogRawResult {
  if (analysis !== 'tran' && analysis !== 'op' && analysis !== 'ac')
    throw new Error(`Unsupported general analog analysis kind "${String(analysis)}".`);
  if (typeof text !== 'string' || !text.length)
    throw new Error('Raw input must be a non-empty ASCII string.');
  if (text.includes('\0'))
    throw new Error('Binary ngspice raw data is not supported; expected ASCII raw text.');

  const lines = text.split(/\r?\n/);
  if (lines.some((line) => /^Binary:\s*$/.test(line.trim())))
    throw new Error('Binary ngspice raw data is not supported; expected ASCII raw text.');

  const variablesIndex = lines.findIndex((line) => /^Variables:\s*$/.test(line.trim()));
  const valuesIndex =
    variablesIndex < 0
      ? -1
      : lines.findIndex((line, i) => i > variablesIndex && /^Values:\s*$/.test(line.trim()));
  if (variablesIndex < 0 || valuesIndex < 0)
    throw new Error('ASCII raw input must contain Variables: followed by Values: sections.');

  let headerVariableCount: number | undefined;
  let pointCount: number | undefined;
  for (let i = 0; i < variablesIndex; i++) {
    const trimmed = lines[i].trim();
    const vMatch = trimmed.match(/^No\.\s+(?:of\s+)?Variables:\s*(\S+)\s*$/);
    if (vMatch) {
      if (!/^\d+$/.test(vMatch[1])) throw new Error(`Invalid No. Variables count "${vMatch[1]}".`);
      headerVariableCount = Number(vMatch[1]);
    }
    const pMatch = trimmed.match(/^No\.\s+(?:of\s+)?Points:\s*(\S+)\s*$/);
    if (pMatch) {
      if (!/^\d+$/.test(pMatch[1]))
        throw new Error(
          `Invalid No. Points count "${pMatch[1]}"; expected a non-negative integer.`,
        );
      pointCount = Number(pMatch[1]);
      if (!Number.isSafeInteger(pointCount) || pointCount > 5_000_000)
        throw new Error(`Raw point count ${pMatch[1]} exceeds the supported limit.`);
    }
  }
  if (pointCount === undefined)
    throw new Error('ASCII raw input is missing a valid No. Points: header.');

  const variableNames: string[] = [];
  const seenNames = new Set<string>();
  for (let i = variablesIndex + 1; i < valuesIndex; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const expectedIndex = variableNames.length;
    if (tokens.length < 3 || !/^\d+$/.test(tokens[0]) || Number(tokens[0]) !== expectedIndex)
      throw new Error(`Malformed Variables: row "${trimmed.slice(0, 120)}".`);
    const name = tokens[1];
    if (seenNames.has(name))
      throw new Error(`Duplicate variable name "${name}" in raw Variables: section.`);
    seenNames.add(name);
    variableNames.push(name);
  }
  const nvars = variableNames.length;
  if (!nvars) throw new Error('ASCII raw Variables: section contains no variables.');
  if (headerVariableCount !== undefined && headerVariableCount !== nvars)
    throw new Error(
      `Raw header declares ${headerVariableCount} variables but Variables: lists ${nvars}.`,
    );
  const scalarValuesPerPoint = nvars * (analysis === 'ac' ? 2 : 1);
  if (pointCount * scalarValuesPerPoint > 5_000_000)
    throw new Error('Raw data exceeds the 5,000,000 scalar-value limit.');

  const rawPoints: string[][] = [];
  let current: string[] = [];
  let expectingPointStart = true;
  let nextPointIndex = 0;
  for (let i = valuesIndex + 1; i < lines.length && rawPoints.length < pointCount; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    if (expectingPointStart) {
      if (!/^\d+$/.test(tokens[0]) || Number(tokens[0]) !== nextPointIndex)
        throw new Error(
          `Malformed raw Values: expected point index ${nextPointIndex}, got "${tokens[0].slice(0, 80)}".`,
        );
      current = tokens.slice(1);
      expectingPointStart = false;
      if (current.length > nvars)
        throw new Error(`Point ${nextPointIndex} has more than ${nvars} values.`);
    } else {
      current.push(...tokens);
      if (current.length > nvars)
        throw new Error(`Point ${nextPointIndex} has more than ${nvars} values.`);
    }
    if (current.length === nvars) {
      rawPoints.push(current);
      nextPointIndex++;
      current = [];
      expectingPointStart = true;
    }
  }
  if (rawPoints.length !== pointCount || current.length !== 0)
    throw new Error(
      `Truncated or mismatched raw Values: expected ${pointCount} points of ${nvars} values, read ${rawPoints.length} complete points and ${current.length} partial values.`,
    );

  if (analysis === 'ac') {
    const series = Object.fromEntries(
      variableNames.map((name) => [name, [] as Array<{ real: number; imag: number }>]),
    );
    for (const row of rawPoints)
      for (let v = 0; v < nvars; v++) series[variableNames[v]].push(parseRawPointValue(row[v]));
    return {
      kind: 'ac',
      variables: variableNames,
      pointCount,
      complexSeries: series,
    };
  }

  const series = Object.fromEntries(variableNames.map((name) => [name, [] as number[]]));
  for (const row of rawPoints)
    for (let v = 0; v < nvars; v++) series[variableNames[v]].push(parseRawRealToken(row[v]));
  return { kind: analysis, variables: variableNames, pointCount, realSeries: series };
}

export function complexMagnitudeDb(c: { real: number; imag: number }): number {
  return 20 * Math.log10(Math.hypot(c.real, c.imag));
}

export function complexPhaseDeg(c: { real: number; imag: number }): number {
  return (Math.atan2(c.imag, c.real) * 180) / Math.PI;
}
