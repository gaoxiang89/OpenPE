import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyCircuit,
  createPart,
  pinPositions,
  libraries,
  uid,
  type Circuit,
  type Part,
  type Point,
} from '../lib/circuit';
import { createLibraryPart, unitGraphics } from '../lib/library';
import { child, children, quote, val, type SExpr } from '../lib/sexpr';
import {
  buildGeneralAnalogDeck,
  complexMagnitudeDb,
  complexPhaseDeg,
  formatSpiceNumber,
  parseGeneralAnalogRawAscii,
  GENERAL_ANALOG_SETTINGS_SCHEMA,
  type GeneralAnalogDeck,
  type GeneralAnalogSettings,
} from '../plugins/spice-simulation/domain/general-analog';
import { spiceNets, SPICE_PORT, type SpiceCircuit } from '../plugins/spice-simulation/domain/spice';
import { compileCapabilitySchema } from '../api/capability-schema';

function customLibrary(
  libId: string,
  refPrefix: string,
  pins: Array<[number: string, x: number, y: number]>,
): SExpr {
  const shortName = libId.split(':')[1];
  return [
    'symbol',
    quote(libId),
    ['property', quote('Reference'), quote(refPrefix), ['at', '0', '0', '0']],
    ['property', quote('Value'), quote(shortName), ['at', '0', '0', '0']],
    [
      'symbol',
      quote(`${shortName}_1_1`),
      ...pins.map(([number, x, y]) => [
        'pin',
        'passive',
        'line',
        ['at', String(x), String(y), '0'],
        ['length', '2.54'],
        ['name', quote(''), ['effects', ['font', ['size', '1.27', '1.27']]]],
        ['number', quote(number), ['effects', ['font', ['size', '1.27', '1.27']]]],
      ]),
    ],
  ];
}

function addCustomPart(
  d: Circuit,
  libId: string,
  refPrefix: string,
  pinDefs: Array<[string, number, number]>,
  ref: string,
  x: number,
  y: number,
): Part {
  const lib = customLibrary(libId, refPrefix, pinDefs);
  d.libraries[libId] = lib;
  const part = createLibraryPart(d, lib, x, y, 1);
  part.ref = ref;
  part.value = refPrefix;
  part.excludeFromSimulation = false;
  d.parts.push(part);
  return part;
}

function addStandardPart(
  d: Circuit,
  kind: 'R' | 'C' | 'L' | 'GND' | 'NMOS',
  ref: string,
  value: string,
  x: number,
  y: number,
): Part {
  const part = createPart(d, kind, x, y);
  part.ref = ref;
  part.value = value;
  d.parts.push(part);
  return part;
}

function addSourceSymbol(d: Circuit, ref: string, x: number, y: number): Part {
  const libId = 'Simulation_SPICE:VDC';
  d.libraries[libId] = libraries[libId];
  const part = createLibraryPart(d, libraries[libId], x, y, 1);
  part.ref = ref;
  part.value = '1';
  part.excludeFromSimulation = false;
  d.parts.push(part);
  return part;
}

function pinPoint(d: Circuit, part: Part, pinNumber: string): Point {
  const pins = unitGraphics(d.libraries[part.libId], part.unit || 1).flatMap((s) =>
    children(s, 'pin'),
  );
  const index = pins.findIndex((p) => val(child(p, 'number')) === pinNumber);
  assert.ok(index >= 0, `Fixture symbol ${part.libId} has pin ${pinNumber}`);
  return pinPositions(part, d.libraries[part.libId])[index];
}

function wirePoints(d: Circuit, points: Point[]) {
  for (let i = 1; i < points.length; i++)
    d.wires.push({ id: uid(), a: points[i - 1], b: points[i] });
}

function connectPins(d: Circuit, a: Part, aPin: string, b: Part, bPin: string) {
  wirePoints(d, [pinPoint(d, a, aPin), pinPoint(d, b, bPin)]);
}

function groundAll(d: Circuit, gnd: Part, terminals: Array<[Part, string]>) {
  wirePoints(d, [pinPoint(d, gnd, '1'), ...terminals.map(([p, pin]) => pinPoint(d, p, pin))]);
}

function rcLowPassFixture() {
  const d = emptyCircuit();
  const v1 = addSourceSymbol(d, 'V1', 0, 0);
  const r1 = addStandardPart(d, 'R', 'R1', '1k', 40, 0);
  const c1 = addStandardPart(d, 'C', 'C1', '100nF', 80, 20);
  const gnd = addStandardPart(d, 'GND', '#PWR1', 'GND', 80, 60);
  connectPins(d, v1, '1', r1, '1');
  connectPins(d, r1, '2', c1, '1');
  groundAll(d, gnd, [
    [c1, '2'],
    [v1, '2'],
  ]);
  const settings: GeneralAnalogSettings = {
    analysis: { kind: 'ac', scale: 'dec', points: 20, start: 10, stop: 1e6 },
    devices: [
      {
        partId: v1.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 0 },
        ac: { magnitude: 1 },
      },
    ],
  };
  return { d, v1, r1, c1, gnd, settings };
}

test('schema is accepted by compileCapabilitySchema and RC low-pass builds an AC deck', () => {
  const schemaCheck = compileCapabilitySchema(GENERAL_ANALOG_SETTINGS_SCHEMA);
  assert.deepEqual(schemaCheck({ analysis: { kind: 'op' }, devices: [] }), {
    valid: true,
    error: '',
  });

  const { d, v1, r1, c1, settings } = rcLowPassFixture();
  const result = buildGeneralAnalogDeck(d as SpiceCircuit, settings);
  assert.equal(result.analysisKind, 'ac');
  assert.equal(result.lines[0], 'OpenPE general analog analysis');
  assert.ok(result.lines.includes('.options reltol=0.001'));
  assert.ok(result.lines.includes('.ac dec 20 10 1000000'));
  assert.equal(result.lines.at(-1), '.end');
  assert.ok(result.deck.endsWith('.end\n'));

  const { node } = spiceNets(d);
  const a = node(r1, '1');
  const b = node(r1, '2');
  assert.notEqual(a, b);
  assert.notEqual(a, '0');
  assert.equal(b, node(c1, '1'));
  assert.equal(node(c1, '2'), '0');
  assert.equal(node(v1, '2'), '0');

  const rLine = result.instances.find((i) => i.instanceName === 'R1')!.line;
  const cLine = result.instances.find((i) => i.instanceName === 'C1')!.line;
  assert.equal(rLine, `R1 ${a} ${b} 1000`);
  assert.equal(cLine, `C1 ${b} 0 1e-7`);
  const vLine = result.instances.find((i) => i.instanceName === 'V1')!.line;
  assert.equal(vLine, `V1 ${node(v1, '1')} 0 DC 0 AC 1`);
  assert.ok(result.deck.includes(rLine));
  assert.ok(result.deck.includes(cLine));
  assert.ok(result.deck.includes(vLine));
  assert.ok(result.notSupported.join(' ').includes('not supported'));

  const updated = structuredClone(settings);
  updated.devices[0].waveform = { kind: 'sin', offset: 1.5, amplitude: 2.5, frequency: 2000 };
  const result2 = buildGeneralAnalogDeck(d as SpiceCircuit, updated);
  const vLine2 = result2.instances.find((i) => i.instanceName === 'V1')!.line;
  assert.equal(vLine2, `V1 ${node(v1, '1')} 0 SIN(1.5 2.5 2000) AC 1`);
  assert.notEqual(vLine, vLine2);

  const pulseSettings: GeneralAnalogSettings = {
    analysis: { kind: 'tran', step: 1e-6, stop: 2e-3, start: 1e-4, maxStep: 2e-6 },
    devices: [
      {
        partId: v1.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: {
          kind: 'pulse',
          initial: 0,
          pulsed: 5,
          delay: 1e-5,
          rise: 1e-7,
          fall: 2e-7,
          width: 5e-4,
          period: 1e-3,
        },
      },
    ],
  };
  const tranDeck = buildGeneralAnalogDeck(d as SpiceCircuit, pulseSettings);
  assert.ok(
    tranDeck.lines.includes(
      `.tran ${formatSpiceNumber(1e-6)} ${formatSpiceNumber(2e-3)} ${formatSpiceNumber(1e-4)} ${formatSpiceNumber(2e-6)}`,
    ),
  );
  assert.equal(
    tranDeck.instances.find((i) => i.instanceName === 'V1')!.line,
    `V1 ${node(v1, '1')} 0 PULSE(0 5 ${formatSpiceNumber(1e-5)} 1e-7 2e-7 0.0005 0.001)`,
  );
  assert.equal(tranDeck.lines.at(-1), '.end');

  const defaultAcSource = structuredClone(settings);
  delete defaultAcSource.devices[0].ac;
  defaultAcSource.devices[0].waveform = { kind: 'sin', offset: 0, amplitude: 3, frequency: 50 };
  assert.equal(
    buildGeneralAnalogDeck(d as SpiceCircuit, defaultAcSource).instances.find(
      (i) => i.instanceName === 'V1',
    )!.line,
    `V1 ${node(v1, '1')} 0 SIN(0 3 50) AC 3`,
  );
});

test('BJT bias .op deck emits Q in C/B/E order, model card, and ignores power/port markers', () => {
  const d = emptyCircuit();
  const q1 = addCustomPart(
    d,
    'Transistor_BJT:Q_NPN_BCE',
    'Q',
    [
      ['10', 0, 10],
      ['20', -10, 0],
      ['30', 0, -10],
    ],
    'Q1',
    50,
    50,
  );
  const vcc = addSourceSymbol(d, 'V1', 0, 0);
  const vbb = addSourceSymbol(d, 'V2', -40, 0);
  const rb = addStandardPart(d, 'R', 'R1', '10k', -20, -10);
  const gnd = addStandardPart(d, 'GND', '#PWR1', 'GND', -20, 60);

  const flag = addStandardPart(d, 'GND', '#FLG1', 'PWR_FLAG', 150, 50);
  flag.libId = 'power:PWR_FLAG';
  d.libraries[flag.libId] = libraries[flag.libId];

  const port = createPart(d, 'Port', 180, 50);
  port.excludeFromSimulation = false;
  d.parts.push(port);
  assert.equal(port.libId, SPICE_PORT);

  connectPins(d, vcc, '1', q1, '10');
  connectPins(d, vbb, '1', rb, '1');
  wirePoints(d, [
    pinPoint(d, rb, '2'),
    { x: 10, y: pinPoint(d, rb, '2').y },
    pinPoint(d, q1, '20'),
  ]);
  const busY = 40;
  wirePoints(d, [
    pinPoint(d, q1, '30'),
    { x: pinPoint(d, q1, '30').x, y: busY },
    { x: -40, y: busY },
    pinPoint(d, vbb, '2'),
  ]);
  wirePoints(d, [pinPoint(d, vcc, '2'), { x: 0, y: busY }]);
  wirePoints(d, [{ x: -20, y: busY }, pinPoint(d, gnd, '1')]);

  const result = buildGeneralAnalogDeck(d as SpiceCircuit, {
    analysis: { kind: 'op' },
    devices: [
      { partId: q1.id, kind: 'npn', pins: ['10', '20', '30'], bf: 220 },
      {
        partId: vcc.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 12 },
      },
      {
        partId: vbb.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 5 },
      },
    ],
  } satisfies GeneralAnalogSettings);
  assert.equal(result.analysisKind, 'op');
  assert.ok(result.lines.includes('.op'));
  assert.equal(result.lines.at(-1), '.end');
  const { node } = spiceNets(d);
  const qLine = result.instances.find((i) => i.instanceName === 'Q1')!;
  assert.equal(qLine.line, `Q1 ${node(q1, '10')} ${node(q1, '20')} ${node(q1, '30')} OPENPE_Q1`);
  assert.equal(qLine.deviceKind, 'npn');
  assert.ok(result.lines.includes('.model OPENPE_Q1 NPN(IS=1e-14 BF=220)'));
  assert.equal(
    result.instances.find((i) => i.ref === '#PWR1'),
    undefined,
  );
  assert.equal(
    result.instances.find((i) => i.ref.startsWith('#FLG')),
    undefined,
  );

  const pnpDeck = buildGeneralAnalogDeck(d as SpiceCircuit, {
    analysis: { kind: 'op' },
    devices: [
      { partId: q1.id, kind: 'pnp', pins: ['10', '20', '30'] },
      {
        partId: vcc.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 12 },
      },
      {
        partId: vbb.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 5 },
      },
    ],
  });
  assert.ok(pnpDeck.lines.includes('.model OPENPE_Q1 PNP(IS=1e-14 BF=100)'));
});

test('diode and MOSFET primitives emit fixed model templates and bulk defaults', () => {
  const d = emptyCircuit();
  const diode = addCustomPart(
    d,
    'Device:D_Custom',
    'D',
    [
      ['1', 0, 5],
      ['2', 0, -5],
    ],
    'D1',
    30,
    30,
  );
  const nmos = addCustomPart(
    d,
    'Transistor_FET:Q_NMOS_Test',
    'Q',
    [
      ['1', 0, 10],
      ['2', -10, 0],
      ['3', 0, -10],
      ['4', 10, 0],
    ],
    'M1',
    60,
    60,
  );
  const pmos = addCustomPart(
    d,
    'Transistor_FET:Q_PMOS_Test',
    'Q',
    [
      ['D', 0, 10],
      ['G', -10, 0],
      ['S', 0, -10],
    ],
    'M2',
    120,
    60,
  );
  const gnd = addStandardPart(d, 'GND', '#PWR1', 'GND', 150, 150);
  groundAll(d, gnd, [
    [diode, '2'],
    [nmos, '3'],
    [pmos, 'S'],
  ]);
  // Bulk pin 4 of nmos left distinct from source pin 3.
  const result = buildGeneralAnalogDeck(d as SpiceCircuit, {
    analysis: { kind: 'op' },
    devices: [
      { partId: diode.id, kind: 'diode', pins: ['1', '2'] },
      { partId: nmos.id, kind: 'nmos', pins: ['1', '2', '3', '4'] },
      { partId: pmos.id, kind: 'pmos', pins: ['D', 'G', 'S'] },
    ],
  });
  const { node } = spiceNets(d);
  const dLine = result.instances.find((i) => i.deviceKind === 'diode')!;
  assert.equal(dLine.line, `D1 ${node(diode, '1')} 0 OPENPE_D1`);
  assert.ok(result.lines.includes('.model OPENPE_D1 D(IS=1e-14 N=1)'));

  const mLines = result.instances.filter((i) => i.deviceKind === 'nmos' || i.deviceKind === 'pmos');
  const mN = mLines.find((i) => i.deviceKind === 'nmos')!;
  assert.equal(mN.line, `M1 ${node(nmos, '1')} ${node(nmos, '2')} 0 ${node(nmos, '4')} OPENPE_M1`);
  const mP = mLines.find((i) => i.deviceKind === 'pmos')!;
  const ps = node(pmos, 'S');
  assert.equal(mP.line, `M2 ${node(pmos, 'D')} ${node(pmos, 'G')} ${ps} ${ps} OPENPE_M2`);
  assert.ok(
    result.lines.includes(`.model OPENPE_M2 PMOS(LEVEL=1 KP=${formatSpiceNumber(2e-5)} VTO=-1)`),
  );
});

test('opamp non-inverting stage emits subckt block and X instance with 5 mapped nodes in pin order', () => {
  const d = emptyCircuit();
  const u1 = addCustomPart(
    d,
    'Amplifier_Operational:OPA_Test',
    'U',
    [
      ['3', -15, 5],
      ['2', -15, -5],
      ['7', 0, 15],
      ['4', 0, -15],
      ['6', 15, 0],
    ],
    'U1',
    80,
    80,
  );
  const vIn = addSourceSymbol(d, 'V1', 0, 40);
  const vPos = addSourceSymbol(d, 'V2', 40, 160);
  const vNeg = addSourceSymbol(d, 'V3', 120, 0);
  const rf = addStandardPart(d, 'R', 'R1', '9k', 120, 90);
  const rg = addStandardPart(d, 'R', 'R2', '1k', 40, 40);
  const gnd = addStandardPart(d, 'GND', '#PWR1', 'GND', 160, 160);

  connectPins(d, vIn, '1', u1, '3');
  connectPins(d, vPos, '1', u1, '7');
  connectPins(d, vNeg, '1', u1, '4');
  connectPins(d, u1, '6', rf, '1');
  wirePoints(d, [pinPoint(d, u1, '2'), pinPoint(d, rg, '1'), pinPoint(d, rf, '2')]);
  groundAll(d, gnd, [
    [rg, '2'],
    [vIn, '2'],
    [vPos, '2'],
    [vNeg, '2'],
  ]);

  const result = buildGeneralAnalogDeck(d as SpiceCircuit, {
    analysis: { kind: 'op' },
    devices: [
      { partId: u1.id, kind: 'opamp', pins: ['3', '2', '7', '4', '6'], gain: 2e5, gbwHz: 2e6 },
      {
        partId: vIn.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 0.01 },
      },
      {
        partId: vPos.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 15 },
      },
      {
        partId: vNeg.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: -15 },
      },
    ],
  });
  const { node } = spiceNets(d);
  const expectedNodes = [node(u1, '3'), node(u1, '2'), node(u1, '7'), node(u1, '4'), node(u1, '6')];
  assert.equal(new Set(expectedNodes).size, 5);
  const xInst = result.instances.find((i) => i.deviceKind === 'opamp')!;
  assert.equal(xInst.instanceName, 'X1');
  assert.equal(xInst.line, `X1 ${expectedNodes.join(' ')} OPENPE_OA_1`);
  assert.ok(result.lines.includes('.subckt OPENPE_OA_1 inp inn vp vn out'));
  assert.ok(result.lines.includes('.ends OPENPE_OA_1'));

  const defaults = buildGeneralAnalogDeck(d as SpiceCircuit, {
    analysis: { kind: 'op' },
    devices: [
      { partId: u1.id, kind: 'opamp', pins: ['3', '2', '7', '4', '6'] },
      {
        partId: vIn.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 0 },
      },
      {
        partId: vPos.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: 15 },
      },
      {
        partId: vNeg.id,
        kind: 'voltage-source',
        pins: ['1', '2'],
        waveform: { kind: 'dc', value: -15 },
      },
    ],
  });
  assert.ok(defaults.lines.includes('Rin inp inn 1000000000'));
  assert.ok(defaults.lines.includes('E1 nint 0 inp inn 100000'));
  assert.ok(defaults.lines.includes('Rout nint out 100'));
  const expectedC1 = formatSpiceNumber(1 / (2 * Math.PI * 10 * 100));
  assert.ok(defaults.lines.includes(`C1 nint 0 ${expectedC1}`));
  assert.ok(
    defaults.notices.join(' ').includes('Op-amp') ||
      defaults.notSupported.join(' ').includes('Op-amp'),
  );
});

function currentSourceFixture() {
  const d = emptyCircuit();
  const is1 = addCustomPart(
    d,
    'Simulation_SPICE:ISOURCE_Test',
    'I',
    [
      ['+', 0, 5],
      ['-', 0, -5],
    ],
    'I1',
    20,
    20,
  );
  const r1 = addStandardPart(d, 'R', 'R1', '2k', 50, 20);
  const gnd = addStandardPart(d, 'GND', '#PWR1', 'GND', 80, 50);
  connectPins(d, is1, '+', r1, '1');
  groundAll(d, gnd, [
    [is1, '-'],
    [r1, '2'],
  ]);
  return { d, is1, r1 };
}

test('current source direction convention and passive model selector stamping', () => {
  const { d, is1, r1 } = currentSourceFixture();
  r1.fields = { ...r1.fields, 'OpenPE.PassiveModel': 'R', 'OpenPE.ModelSource': 'basic' };
  r1.value = '4.7k';
  const result: GeneralAnalogDeck = buildGeneralAnalogDeck(d as SpiceCircuit, {
    analysis: { kind: 'op' },
    devices: [
      {
        partId: is1.id,
        kind: 'current-source',
        pins: ['+', '-'],
        waveform: { kind: 'dc', value: 2e-3 },
      },
    ],
  });
  const { node } = spiceNets(d);
  const iLine = result.instances.find((i) => i.deviceKind === 'current-source')!;
  assert.equal(iLine.line, `I1 ${node(is1, '+')} ${node(is1, '-')} DC 0.002`);
  assert.equal(node(is1, '+'), node(r1, '1'));
  assert.equal(
    result.instances.find((i) => i.deviceKind === 'R')!.line,
    `R1 ${node(r1, '1')} 0 4700`,
  );
});

test('settings, topology, passive and mapping errors fail visibly', () => {
  const { d, v1, r1, settings: base } = rcLowPassFixture();

  const runReject = (build: (s: GeneralAnalogSettings) => unknown, pattern: RegExp) => {
    const next = structuredClone(base) as GeneralAnalogSettings;
    const mutated = build(next);
    assert.throws(() => buildGeneralAnalogDeck(d as SpiceCircuit, mutated), pattern);
  };

  runReject(
    (s) => ({ ...s, extra: 1 }) as GeneralAnalogSettings,
    /Invalid general analog settings/,
  );
  runReject((s) => ({ ...s, analysis: { kind: 'tran', stop: 0, step: 1e-5 } }), /stop/i);
  runReject((s) => ({ ...s, analysis: { kind: 'tran', stop: -0.01, step: 1e-5 } }), /stop/i);
  runReject((s) => ({ ...s, analysis: { kind: 'tran', stop: 0.01, step: 0 } }), /step/i);
  runReject(
    (s) => ({ ...s, analysis: { kind: 'tran', stop: 0.01, step: Number.NaN } }),
    /Invalid general analog settings/,
  );
  runReject(
    (s) => ({ ...s, analysis: { kind: 'tran', stop: Number.POSITIVE_INFINITY, step: 1e-5 } }),
    /Invalid general analog settings/,
  );
  runReject(
    (s) => ({ ...s, analysis: { kind: 'tran', stop: 1e-3, step: 1e-4, start: 1e-3 } }),
    /start must be smaller/,
  );
  runReject(
    (s) => ({ ...s, analysis: { kind: 'ac', scale: 'dec', points: 0, start: 1, stop: 10 } }),
    /points/,
  );
  runReject(
    (s) => ({
      ...s,
      analysis: { kind: 'ac', scale: 'lin', points: 2_000_000, start: 1, stop: 10 },
    }),
    /points/,
  );
  runReject(
    (s) => ({ ...s, analysis: { kind: 'ac', scale: 'lin', points: 1.5, start: 1, stop: 10 } }),
    /Invalid general analog settings/,
  );
  runReject(
    (s) => ({ ...s, analysis: { kind: 'ac', scale: 'dec', points: 10, start: 0, stop: 10 } }),
    /start frequency/,
  );
  runReject(
    (s) => ({ ...s, analysis: { kind: 'ac', scale: 'dec', points: 10, start: 10, stop: 5 } }),
    /greater than start/,
  );

  runReject(
    (s) => ({ ...s, devices: [{ partId: 'missing-id', kind: 'diode', pins: ['1', '2'] }] }),
    /does not exist/,
  );
  runReject(
    (s) => ({
      ...s,
      devices: [s.devices[0], structuredClone(s.devices[0])],
    }),
    /more than once/,
  );
  runReject(
    (s) => ({
      ...s,
      devices: [{ partId: r1.id, kind: 'npn', pins: ['1', '2', '1'] }],
    }),
    /cannot be listed|duplicate|npn/,
  );

  // Duplicate pin numbers on a mapped semiconductor.
  runReject(
    (s) => ({
      ...s,
      devices: [{ partId: v1.id, kind: 'nmos', pins: ['1', '1', '2'] }],
    }),
    /duplicate symbol pin numbers/,
  );
  // Passive explicitly listed.
  runReject(
    (s) => ({
      ...s,
      devices: [...s.devices, { partId: r1.id, kind: 'diode', pins: ['1', '2'] }],
    }),
    /passives are stamped|passives/,
  );
  // Missing waveform on source.
  runReject(
    (s) => ({ ...s, devices: [{ partId: v1.id, kind: 'voltage-source', pins: ['1', '2'] }] }),
    /requires a closed numeric waveform/,
  );
  // Wrong parameter family on diode and non-positive values.
  runReject(
    (s) => ({
      ...s,
      devices: [{ partId: v1.id, kind: 'diode', pins: ['1', '2'], bf: 50 }],
    }),
    /field "bf" is not supported/,
  );
  runReject(
    (s) => ({
      ...s,
      devices: [{ partId: v1.id, kind: 'diode', pins: ['1', '2'], is: 0 }],
    }),
    /is must be greater than 0/,
  );
  runReject(
    (s) => ({
      ...s,
      devices: [
        {
          partId: v1.id,
          kind: 'voltage-source',
          pins: ['1', '2'],
          waveform: {
            kind: 'pulse',
            initial: 0,
            pulsed: 5,
            delay: 0,
            rise: 0,
            fall: 1e-6,
            width: 1e-3,
            period: 2e-3,
          },
        },
      ],
    }),
    /rise must be greater than 0/,
  );
  runReject(
    (s) => ({
      ...s,
      devices: [{ partId: v1.id, kind: 'opamp', pins: ['1', '2', '3', '4', '5'], gain: 0.5 }],
    }),
    /gain must be greater than 1/,
  );
});

test('same-net two-pin devices, excluded mappings, unmapped active parts and missing GND fail clearly', () => {
  const { d, v1, settings } = rcLowPassFixture();
  // Short voltage source terminals together so pins 1 and 2 are on the same net.
  connectPins(d, v1, '1', v1, '2');
  assert.throws(
    () => buildGeneralAnalogDeck(d as SpiceCircuit, settings),
    /both device pins resolve to the same net/,
  );

  // Unmapped active NPN transistor is rejected, but excluded one is ignored.
  const clean = rcLowPassFixture();
  const q1 = addCustomPart(
    clean.d,
    'Transistor_BJT:Q_NPN_Unmapped',
    'Q',
    [
      ['1', 0, 5],
      ['2', -5, 0],
      ['3', 0, -5],
    ],
    'Q9',
    200,
    200,
  );
  assert.throws(
    () => buildGeneralAnalogDeck(clean.d as SpiceCircuit, clean.settings),
    /Q9.*no mapping in input\.devices/,
  );
  q1.excludeFromSimulation = true;
  assert.doesNotThrow(() => buildGeneralAnalogDeck(clean.d as SpiceCircuit, clean.settings));
  assert.equal(
    buildGeneralAnalogDeck(clean.d as SpiceCircuit, clean.settings).instances.some(
      (i) => i.ref === 'Q9',
    ),
    false,
  );

  assert.throws(
    () =>
      buildGeneralAnalogDeck(clean.d as SpiceCircuit, {
        ...clean.settings,
        devices: [{ partId: q1.id, kind: 'npn', pins: ['1', '2', '3'] }],
      }),
    /excluded from simulation/,
  );

  // Zero/negative passive values and non-parseable values fail.
  const badR = rcLowPassFixture();
  badR.r1.value = '0';
  assert.throws(() => buildGeneralAnalogDeck(badR.d as SpiceCircuit, badR.settings), /R1/);
  const negL = emptyCircuit();
  addStandardPart(negL, 'GND', '#PWR1', 'GND', 100, 100);
  addStandardPart(negL, 'L', 'L1', '-5mH', 50, 50);
  assert.throws(
    () => buildGeneralAnalogDeck(negL as SpiceCircuit, { analysis: { kind: 'op' }, devices: [] }),
    /L1|Unsupported L value/,
  );

  const noGnd = emptyCircuit();
  addStandardPart(noGnd, 'R', 'R1', '1k', 10, 10);
  assert.throws(
    () => buildGeneralAnalogDeck(noGnd as SpiceCircuit, { analysis: { kind: 'op' }, devices: [] }),
    /GND/,
  );
  assert.throws(() => formatSpiceNumber(Number.NaN), /finite/);
  assert.throws(() => formatSpiceNumber(Number.NEGATIVE_INFINITY), /finite/);
  assert.equal(formatSpiceNumber(-0), '0');
});

test('malicious refs, labels and values never enter the generated deck', () => {
  const { d, r1, settings } = rcLowPassFixture();
  r1.ref = 'R1\n.control\nshell echo UNSAFE_TOKEN\n.endc';
  d.labels.push({
    id: uid(),
    x: pinPoint(d, r1, '1').x,
    y: pinPoint(d, r1, '1').y,
    text: '.include evil.lib UNSAFE_LABEL',
  });
  const result = buildGeneralAnalogDeck(d as SpiceCircuit, settings);
  assert.ok(!result.deck.includes('UNSAFE_TOKEN'));
  assert.ok(!result.deck.includes('UNSAFE_LABEL'));
  assert.ok(!result.deck.includes(r1.ref));
  assert.ok(!result.deck.includes('.control'));
  assert.ok(!result.deck.includes('.include'));
  assert.ok(!result.deck.includes('shell'));
  assert.equal(result.deck.trimEnd().split('\n').at(-1), '.end');
  for (const line of result.lines) assert.ok(!line.includes('\n'));

  const badValue = rcLowPassFixture();
  badValue.r1.value = '1k\n.control\nshell whoami';
  assert.throws(() => buildGeneralAnalogDeck(badValue.d as SpiceCircuit, badValue.settings));
});

test('ASCII raw parser handles real ngspice layout for tran, op and ac plus numeric helpers', () => {
  const tranRaw = [
    'Title: OpenPE general analog analysis',
    'Date: Tue Dec 22 12:00:00 2026',
    'Plotname: Transient Analysis',
    'Flags: real',
    'No. Variables: 4',
    'No. Points: 3',
    'Variables:',
    '\t0\ttime\ttime',
    '\t1\tv(n1)\tvoltage',
    '\t2\tv(n2)\tvoltage',
    '\t3\ti(v1)\tcurrent',
    'Values:',
    ' 0\t0.000000000000000e+00',
    '\t0.000000000000000e+00',
    '\t1.000000000000000e+00',
    '\t2.500000000000000e-03',
    ' 1\t1.000000000000000e-06',
    '\t2.500000000000000e-01',
    '\t9.750000000000000e-01',
    '\t2.000000000000000e-03',
    ' 2\t2.000000000000000e-06',
    '\t4.500000000000000e-01',
    '\t8.000000000000000e-01',
    '\t1.500000000000000e-03',
    'End of raw output. trailing text is ignored 999 garbage',
  ].join('\n');
  const tran = parseGeneralAnalogRawAscii(tranRaw, 'tran');
  assert.equal(tran.kind, 'tran');
  assert.equal(tran.pointCount, 3);
  assert.deepEqual(tran.variables, ['time', 'v(n1)', 'v(n2)', 'i(v1)']);
  if (tran.kind !== 'tran') throw new Error('expected tran');
  assert.deepEqual(tran.realSeries['time'], [0, 1e-6, 2e-6]);
  assert.deepEqual(tran.realSeries['v(n1)'], [0, 0.25, 0.45]);
  assert.deepEqual(tran.realSeries['v(n2)'], [1, 0.975, 0.8]);
  assert.deepEqual(tran.realSeries['i(v1)'], [0.0025, 0.002, 0.0015]);

  const opRaw = [
    'Title: op',
    'Plotname: Operating Point',
    'Flags: real',
    'No. of Variables: 2',
    'No. of Points: 1',
    'Variables:',
    '\t0\tv(out)\tvoltage',
    '\t1\ti(v1)\tcurrent',
    'Values:',
    ' 0\t1.234000000000000e+01\t-5.000000000000000e-01',
  ].join('\n');
  const op = parseGeneralAnalogRawAscii(opRaw, 'op');
  assert.equal(op.kind, 'op');
  assert.equal(op.pointCount, 1);
  if (op.kind !== 'op') throw new Error('expected op');
  assert.deepEqual(op.realSeries['v(out)'], [12.34]);
  assert.deepEqual(op.realSeries['i(v1)'], [-0.5]);

  const acRaw = [
    'Title: ac',
    'Plotname: AC Analysis',
    'Flags: complex',
    'No. Variables: 3',
    'No. Points: 2',
    'Variables:',
    '\t0\tfrequency\tfrequency',
    '\t1\tv(out)\tvoltage',
    '\t2\tv(in)\tvoltage',
    'Values:',
    ' 0\t1.000000000000000e+00,0.000000000000000e+00',
    '\t9.901980000000000e-01,-1.960780000000000e-02',
    '\t1.000000000000000e+00,0.000000000000000e+00',
    ' 1\t1.000000000000000e+03,0.000000000000000e+00',
    '\t5.000000000000000e-01,-5.000000000000000e-01',
    '\t1.000000000000000e+00,0.000000000000000e+00',
  ].join('\n');
  const ac = parseGeneralAnalogRawAscii(acRaw, 'ac');
  assert.equal(ac.kind, 'ac');
  assert.equal(ac.pointCount, 2);
  if (ac.kind !== 'ac') throw new Error('expected ac');
  assert.equal(ac.complexSeries.frequency.length, 2);
  const v1 = ac.complexSeries['v(out)'][0];
  const v2 = ac.complexSeries['v(out)'][1];
  assert.ok(Math.abs(complexMagnitudeDb(v1) - 0) < 0.2);
  assert.ok(Math.abs(complexMagnitudeDb(v2) + 3.0102999566) < 1e-6);
  assert.ok(Math.abs(complexPhaseDeg(v2) + 45) < 1e-9);
  assert.equal(complexMagnitudeDb({ real: 1, imag: 0 }), 0);
  assert.equal(complexPhaseDeg({ real: 0, imag: 1 }), 90);
});

test('ASCII raw parser rejects binary, malformed, non-finite, mismatched and oversized data', () => {
  const validHeader = [
    'Title: t',
    'Plotname: Transient Analysis',
    'No. Variables: 2',
    'No. Points: 2',
    'Variables:',
    '\t0\ttime\ttime',
    '\t1\tv(n1)\tvoltage',
    'Values:',
  ].join('\n');

  assert.throws(
    () => parseGeneralAnalogRawAscii(validHeader + '\n 0\t0.0\t1.0\nBinary:\n00ff', 'tran'),
    /Binary|binary/,
  );
  assert.throws(
    () => parseGeneralAnalogRawAscii(validHeader + '\n 0\t0.0\t1.0\n\x00', 'tran'),
    /Binary|binary/,
  );
  assert.throws(
    () => parseGeneralAnalogRawAscii(validHeader + '\n 0\t0.0\t1.0', 'tran'),
    /Truncated|mismatched/,
  );
  assert.throws(
    () => parseGeneralAnalogRawAscii(validHeader + '\n 0\t0.0\tNaN\n 1\t1.0\t2.0', 'tran'),
    /Invalid numeric token|Non-finite/,
  );
  assert.throws(
    () => parseGeneralAnalogRawAscii(validHeader + '\n 0\t0.0\t1e999\n 1\t1.0\t2.0', 'tran'),
    /Non-finite/,
  );
  assert.throws(
    () =>
      parseGeneralAnalogRawAscii(
        validHeader.replace('No. Points: 2', 'No. Points: -2') + '\n 0\t0.0\t1.0',
        'tran',
      ),
    /No\. Points/,
  );
  assert.throws(
    () =>
      parseGeneralAnalogRawAscii(
        validHeader.replace('No. Points: 2', 'No. Points: 9000000') + '\n 0\t0.0\t1.0',
        'tran',
      ),
    /point count|exceeds/i,
  );
  assert.throws(
    () => parseGeneralAnalogRawAscii(validHeader + '\n 0\t0.0\t1.0\n 2\t1.0\t2.0', 'tran'),
    /expected point index 1/,
  );
  assert.throws(
    () =>
      parseGeneralAnalogRawAscii(
        validHeader.replace('No. Variables: 2', 'No. Variables: 3'),
        'tran',
      ),
    /declares 3 variables/,
  );
  assert.throws(
    () =>
      parseGeneralAnalogRawAscii(
        [
          'Title: t',
          'Plotname: AC Analysis',
          'No. Variables: 1',
          'No. Points: 1',
          'Variables:',
          '\t0\tv(n1)\tvoltage',
          'Values:',
          ' 0\t1.0,2.0,3.0',
        ].join('\n'),
        'ac',
      ),
    /Malformed complex/,
  );
  // Scalar budget check: many variables * moderate point count > 5,000,000 scalars.
  const manyVars = [
    'Title: t',
    'Plotname: AC Analysis',
    'No. Variables: 200',
    'No. Points: 20000',
    'Variables:',
    ...Array.from({ length: 200 }, (_, i) => `\t${i}\tv${i}\tvoltage`),
    'Values:',
  ].join('\n');
  assert.throws(() => parseGeneralAnalogRawAscii(manyVars, 'ac'), /5,000,000 scalar-value limit/);
});
