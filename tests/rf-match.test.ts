import test from 'node:test';
import assert from 'node:assert/strict';
import { createCapabilityHost } from '../api/capabilities';
import { compileCapabilitySchema } from '../api/capability-schema';
import { ProjectCore } from '../core/project-core';
import { emptyCircuit } from '../lib/circuit';
import { createProject, type Project } from '../lib/project';
import { registerWorkbenchPluginCapabilities } from '../lib/workbench-plugins';
import {
  analyzeMatchingNetwork,
  MATCHING_ANALYSIS_INPUT_SCHEMA,
  RF_MATCH_PLUGIN_ID,
  toSmithCoordinate,
  type MatchingAnalysisInput,
  type MatchingElement,
} from '../plugins/rf-match/domain/matching';
import { parseTouchstoneS1p, renormalizeS11 } from '../plugins/rf-match/domain/touchstone';
import { registerRfMatchCapabilities } from '../plugins/rf-match/renderer/capabilities';
import manifest from '../plugins/rf-match/manifest.json';
import { validatePluginManifest } from '../plugins/runtime/manifest.mjs';

function assertClose(actual: number, expected: number, tolerance = 1e-12) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

function gammaOfImpedance(real: number, imag: number, z0 = 50) {
  const realPart = real - z0;
  const imagPart = imag;
  const denominatorReal = real + z0;
  const denominatorImag = imag;
  const denominatorSquared = denominatorReal ** 2 + denominatorImag ** 2;
  return {
    real: (realPart * denominatorReal + imagPart * denominatorImag) / denominatorSquared,
    imag: (imagPart * denominatorReal - realPart * denominatorImag) / denominatorSquared,
  };
}

test('rf-match manifest validates as a built-in plugin manifest', () => {
  const validated = validatePluginManifest(manifest, { builtin: true });
  assert.equal(validated.id, 'rf-match@openpe');
  assert.deepEqual(validated.contributes.capabilities, ['rf.analyzeMatching']);
});

test('Touchstone parser handles RI, MA and DB equivalence, MHz scaling and option order', () => {
  const ri = parseTouchstoneS1p(
    '# Hz S RI R 75\n1000000 0.25 0.4330127018922193\n2000000 -0.2 0.1',
  );
  assert.equal(ri.format, 'RI');
  assert.equal(ri.referenceImpedanceOhm, 75);
  assert.deepEqual(ri.frequenciesHz, [1_000_000, 2_000_000]);
  assertClose(ri.s11[0].imag, Math.sqrt(3) / 4);

  const ma = parseTouchstoneS1p('# MHz MA S\n1 0.5 60\n2 0.25 -120');
  const db = parseTouchstoneS1p(
    '# DB MHz S R 50\n1 -6.020599913279624 60\n2 -12.041199826559248 -120',
  );
  assert.equal(ma.format, 'MA');
  assert.equal(db.format, 'DB');
  assert.equal(db.referenceImpedanceOhm, 50);
  assert.deepEqual(ma.frequenciesHz, [1e6, 2e6]);
  for (let i = 0; i < ma.s11.length; i++) {
    assertClose(db.s11[i].real, ma.s11[i].real, 1e-14);
    assertClose(db.s11[i].imag, ma.s11[i].imag, 1e-14);
  }

  const reordered = parseTouchstoneS1p('# r 75 db Ghz s\n1 -6.020599913279624 60');
  assert.equal(reordered.format, 'DB');
  assert.equal(reordered.referenceImpedanceOhm, 75);
  assert.deepEqual(reordered.frequenciesHz, [1e9]);
  assertClose(reordered.s11[0].real, 0.25, 1e-14);

  const defaults = parseTouchstoneS1p('1000000000 0.5 0');
  assert.equal(defaults.format, 'MA');
  assert.equal(defaults.referenceImpedanceOhm, 50);
  assertClose(defaults.s11[0].imag, 0.5 * Math.sin(0), 1e-15);
  assertClose(defaults.s11[0].real, 0.5);

  const scientific = parseTouchstoneS1p('# Hz S RI R 50\n1e9 1e-1 +2.5e-1');
  assert.deepEqual(scientific.frequenciesHz, [1e9]);
  assert.deepEqual(scientific.s11[0], { real: 0.1, imag: 0.25 });
});

test('Touchstone parser handles comments, wrapped points, shared lines and bracket keywords', () => {
  const parsed = parseTouchstoneS1p(`
! full line comment
# GHz S RI R 50 ! trailing option comment
[version] 1.0
[NUMBER   OF PORTS] 1
[Number of Frequencies] 3
[Network Data]
1.0 0.1 0.2 2.0 0.3 ! trailing data comment
  0.4 3.0
  0.5 0.6 ! final point
`);
  assert.deepEqual(parsed.frequenciesHz, [1e9, 2e9, 3e9]);
  assert.deepEqual(parsed.s11, [
    { real: 0.1, imag: 0.2 },
    { real: 0.3, imag: 0.4 },
    { real: 0.5, imag: 0.6 },
  ]);
});

test('Touchstone parser rejects unsupported, malformed or non-finite data', () => {
  assert.throws(
    () => parseTouchstoneS1p('# Hz S RI R 50\n[Number of Ports] 2\n1 0.1 0.2'),
    /Ports\] 1/,
  );
  assert.throws(() => parseTouchstoneS1p('# Hz Y RI R 50\n1 0.1 0.2'), /only S is supported/);
  assert.throws(() => parseTouchstoneS1p('# Hz Z RI\n1 0.1 0.2'), /only S is supported/);
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n1 NaN 0.2'), /numeric token/);
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n1 Infinity 0.2'), /numeric token/);
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n1 abc 0.2'), /numeric token/);
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n0x10 0.1 0.2'), /numeric token/);
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n2 0.1 0.2\n1 0.2 0.3'), /strictly increasing/);
  assert.throws(
    () => parseTouchstoneS1p('# Hz S RI\n1 0.1 0.2\n[Noise Data]\n1 1 0 0'),
    /Unsupported Touchstone keyword/,
  );
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n1 0.1 0.2 2'), /divisible by 3/);
  assert.throws(
    () => parseTouchstoneS1p('[Number of Frequencies] 2\n# Hz S RI\n1 0.1 0.2'),
    /declares 2 points but 1/,
  );
  assert.throws(() => parseTouchstoneS1p('# Hz S RI R 0\n1 0.1 0.2'), /must be positive/);
  assert.throws(() => parseTouchstoneS1p('# Hz S RI\n1 1e999 0.2'), /not finite/);
});

test('renormalizeS11 round-trips 50 to 75 to 50 and rejects singular Gamma = 1', () => {
  const original = { real: 0.25, imag: -0.35 };
  const at75 = renormalizeS11(original, 50, 75);
  const roundTrip = renormalizeS11(at75, 75, 50);
  assertClose(roundTrip.real, original.real, 1e-14);
  assertClose(roundTrip.imag, original.imag, 1e-14);
  assert.throws(() => renormalizeS11({ real: 1, imag: 0 }, 50, 75), /singular or too small/);
});

test('matching schema accepts all four element kinds and rejects invalid unions', () => {
  const validate = compileCapabilitySchema(MATCHING_ANALYSIS_INPUT_SCHEMA);
  const base: MatchingAnalysisInput = {
    load: {
      kind: 'constant-gamma',
      gamma: { real: 0.2, imag: 0.1 },
      frequenciesHz: [1e9],
    },
    systemImpedanceOhm: 50,
    elements: [
      { kind: 'series-l', henry: 2e-9 },
      { kind: 'series-c', farad: 1e-12 },
      { kind: 'shunt-l', henry: 5e-9 },
      { kind: 'shunt-c', farad: 2e-12 },
    ],
  };
  assert.equal(validate(base).valid, true);
  assert.equal(analyzeMatchingNetwork(base).after.length, 1);

  const badInputs: unknown[] = [
    { ...base, elements: [{ kind: 'series-l' }] },
    { ...base, elements: [{ kind: 'series-l', henry: 1e-9, extra: 1 }] },
    { ...base, elements: [{ kind: 'series-l', henry: 0 }] },
    { ...base, elements: [{ kind: 'series-l', henry: -1e-9 }] },
    { ...base, elements: [{ kind: 'series-c', farad: 1e-20 }] },
    { ...base, load: { kind: 'unknown', gamma: { real: 0, imag: 0 }, frequenciesHz: [1e9] } },
    { ...base, systemImpedanceOhm: 0 },
    { ...base, returnLossThresholdDb: 61 },
  ];
  for (const bad of badInputs) {
    assert.equal(validate(bad).valid, false);
    assert.throws(() => analyzeMatchingNetwork(bad as MatchingAnalysisInput), /RF matching input/);
  }
});

test('matching with empty elements leaves load unchanged and computes return-loss band', () => {
  const input: MatchingAnalysisInput = {
    load: {
      kind: 'constant-gamma',
      gamma: { real: 0.1, imag: 0.05 },
      frequenciesHz: [1e9, 2e9, 3e9],
    },
    systemImpedanceOhm: 50,
    elements: [],
    returnLossThresholdDb: 6,
  };
  const result = analyzeMatchingNetwork(input);
  assert.deepEqual(result.before, result.after);
  assert.deepEqual(result.summary, analyzeMatchingNetwork(input).summary);
  assert.ok(Number.isFinite(result.summary.minS11Db));
  assert.ok(Number.isFinite(result.summary.bandwidthHz));
  assert.ok(Number.isFinite(result.summary.fractionalBandwidth));
});

test('series C cancels an inductive load at f0 and collapses the return loss', () => {
  const f0 = 2.4e9;
  const omega0 = 2 * Math.PI * f0;
  const inductance = 2e-9;
  const reactance = omega0 * inductance;
  const gamma = gammaOfImpedance(50, reactance, 50);
  const capacitance = 1 / (omega0 ** 2 * inductance);
  const frequenciesHz = [2.35e9, f0, 2.45e9];
  const result = analyzeMatchingNetwork({
    load: { kind: 'constant-gamma', gamma, frequenciesHz },
    systemImpedanceOhm: 50,
    elements: [{ kind: 'series-c', farad: capacitance }],
    returnLossThresholdDb: 10,
  });
  const atF0 = result.after[1];
  assert.equal(result.summary.minS11FrequencyHz, f0);
  assert.ok(atF0.s11Db < -40, `Expected deep null at f0, got ${atF0.s11Db} dB`);
  assert.ok(result.summary.bandwidthHz >= 0);
  assert.ok(Number.isFinite(result.summary.fractionalBandwidth));
});

test('Touchstone loads use file reference impedance and source-to-load ladder order', () => {
  const inductance = 2e-9;
  const capacitance = 1e-12;
  const text = '# Hz S RI R 50\n1000000000 0.3 0.2';
  const fromFile = analyzeMatchingNetwork({
    load: { kind: 'touchstone-s1p', text },
    systemImpedanceOhm: 75,
    elements: [
      { kind: 'series-l', henry: inductance },
      { kind: 'shunt-c', farad: capacitance },
    ],
  });
  const parsedGamma = { real: 0.3, imag: 0.2 };
  const fromConstant = analyzeMatchingNetwork({
    load: {
      kind: 'constant-gamma',
      gamma: parsedGamma,
      frequenciesHz: [1e9],
    },
    systemImpedanceOhm: 50,
    elements: [
      { kind: 'series-l', henry: inductance },
      { kind: 'shunt-c', farad: capacitance },
    ],
  });
  assert.notDeepEqual(fromFile.after[0].s11Db, fromConstant.after[0].s11Db);
  assert.ok(Number.isFinite(fromFile.after[0].s11Db));

  const reverseOrder = analyzeMatchingNetwork({
    load: { kind: 'touchstone-s1p', text },
    systemImpedanceOhm: 75,
    elements: [
      { kind: 'shunt-c', farad: capacitance },
      { kind: 'series-l', henry: inductance },
    ],
  });
  assert.notDeepEqual(fromFile.after[0], reverseOrder.after[0]);
});

test('lossless reactive networks on purely reactive loads conserve unit |Gamma| and null VSWR', () => {
  const loadReactance = 30;
  const gamma = gammaOfImpedance(0, loadReactance, 50);
  const elements: MatchingElement[] = [
    { kind: 'series-l', henry: 3e-9 },
    { kind: 'shunt-c', farad: 0.8e-12 },
    { kind: 'shunt-l', henry: 8e-9 },
  ];
  const result = analyzeMatchingNetwork({
    load: { kind: 'constant-gamma', gamma, frequenciesHz: [1e9, 2e9, 3e9] },
    systemImpedanceOhm: 50,
    elements,
  });
  for (const point of result.after) {
    assert.ok(Number.isFinite(point.s11Db));
    assert.ok(Math.abs(point.s11Db) < 1e-8, `Expected |S11| near 1, got ${point.s11Db} dB`);
    assert.equal(point.vswr, null);
  }
});

test('toSmithCoordinate maps matched load to origin and short to (-1, 0)', () => {
  assert.deepEqual(toSmithCoordinate({ real: 50, imag: 0 }, 50), { x: 0, y: 0 });
  const shortPoint = toSmithCoordinate({ real: 0, imag: 0 }, 50);
  assert.equal(shortPoint.x, -1);
  assert.equal(shortPoint.y, 0);
  assert.throws(() => toSmithCoordinate({ real: -50, imag: 0 }, 50), /singular/);
});

test('rf.analyzeMatching capability obeys plugin availability and project lifecycle gates', async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousFetch = globalThis.fetch;
  const plugin = {
    id: RF_MATCH_PLUGIN_ID,
    name: 'RF Matching',
    scope: 'application',
    marketplace: 'OpenPE Marketplace',
    description: 'Lumped RF matching analysis',
    version: '0.1.0',
    installed: true,
    enabled: true,
    origin: 'openpe',
    managed: false,
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { openpe: { connection: async () => ({ base: 'http://localhost', token: 'fixture' }) } },
  });
  globalThis.fetch = async (_url, options) => {
    if (options?.method === 'POST') {
      const { action, id } = JSON.parse(String(options.body));
      assert.equal(id, RF_MATCH_PLUGIN_ID);
      plugin.enabled = action === 'enable' || action === 'install';
      plugin.installed = action !== 'uninstall';
      return Response.json({ ok: true });
    }
    return Response.json({
      controlsVersion: 1,
      browse: true,
      actions: ['install', 'uninstall', 'enable', 'disable'],
      plugins: [plugin],
      warning: '',
      updatedAt: Date.now(),
    });
  };

  const core = new ProjectCore(createProject(emptyCircuit()));
  let projectOverride: Project | null | undefined;
  let active = true;
  const host = createCapabilityHost({ revision: () => String(core.getSnapshot().revision) });
  const removePlugins = registerWorkbenchPluginCapabilities(host);
  const removeRfMatch = registerRfMatchCapabilities(
    host,
    () => {
      const state = core.getSnapshot();
      return { ...state, project: projectOverride === undefined ? state.project : projectOverride };
    },
    () => active,
  );
  const input: MatchingAnalysisInput = {
    load: {
      kind: 'constant-gamma',
      gamma: { real: 0.2, imag: 0.1 },
      frequenciesHz: [1e9, 2e9],
    },
    systemImpedanceOhm: 50,
    elements: [{ kind: 'series-c', farad: 1e-12 }],
  };
  try {
    await host.query('workbench.plugins.list', { refresh: true });
    const entry = host.catalog().find((row) => row.id === 'rf.analyzeMatching');
    assert.ok(entry);
    assert.equal(entry.owner, 'plugin');
    assert.equal(entry.plugin, RF_MATCH_PLUGIN_ID);
    assert.equal(entry.kind, 'query');
    assert.equal(entry.mutation, false);
    assert.equal(entry.review, 'none');
    assert.equal(entry.available, true);

    const result = await host.query('rf.analyzeMatching', input);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
    assert.deepEqual(result, analyzeMatchingNetwork(input));

    active = false;
    assert.deepEqual(await host.query('rf.analyzeMatching', input), result);
    active = true;

    await assert.rejects(
      host.query('rf.analyzeMatching', { ...input, elements: [{ kind: 'series-l' }] }),
      /Invalid input/,
    );
    await assert.rejects(
      host.query('rf.analyzeMatching', { ...input, extra: true }),
      /Invalid input/,
    );
    await assert.rejects(
      host.query('rf.analyzeMatching', input, { expectedRevision: '-1' }),
      /changed/,
    );

    projectOverride = null;
    assert.equal(host.catalog().find((row) => row.id === 'rf.analyzeMatching')?.available, false);
    await assert.rejects(host.query('rf.analyzeMatching', input), /Open a project/);
    projectOverride = undefined;

    core.updateSource('pending edits');
    await assert.rejects(host.query('rf.analyzeMatching', input), /Source edits/);
    core.updateSource(null);

    core.setEditingBlocked('The project is closing.');
    await assert.rejects(host.query('rf.analyzeMatching', input), /project is closing/);
    core.setEditingBlocked(null);

    await host.execute('workbench.plugins.change', { id: RF_MATCH_PLUGIN_ID, action: 'disable' });
    assert.equal(host.catalog().find((row) => row.id === 'rf.analyzeMatching')?.available, false);
    await assert.rejects(host.query('rf.analyzeMatching', input), /Install and enable/);
    await host.execute('workbench.plugins.change', { id: RF_MATCH_PLUGIN_ID, action: 'enable' });
    await host.query('rf.analyzeMatching', input);

    removeRfMatch();
    await assert.rejects(host.query('rf.analyzeMatching', input), /Unknown query/);
  } finally {
    removeRfMatch();
    removePlugins();
    host.dispose();
    globalThis.fetch = previousFetch;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
