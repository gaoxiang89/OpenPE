import test from 'node:test';
import assert from 'node:assert/strict';
import { createCapabilityHost } from '../api/capabilities';
import { ProjectCore } from '../core/project-core';
import { emptyCircuit } from '../lib/circuit';
import { createEmptyPCB } from '../lib/pcb-layout';
import type { BoardZone, Footprint, Pad, PCB } from '../lib/pcb';
import { createProject, type Project } from '../lib/project';
import { registerWorkbenchPluginCapabilities } from '../lib/workbench-plugins';
import { validatePluginManifest } from '../plugins/runtime/manifest.mjs';
import manifest from '../plugins/rf-review/manifest.json';
import {
  reviewRfLayout,
  RF_REVIEW_PLUGIN_ID,
  type RfReviewInput,
} from '../plugins/rf-review/domain/review';
import { registerRfReviewCapabilities } from '../plugins/rf-review/renderer/capabilities';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = {
  rf: uuid(1),
  gnd: uuid(2),
  ag: uuid(3),
  other: uuid(4),
};
const TRACK_RF = uuid(101);
const TRACK_AG = uuid(102);
const VIA_GND = uuid(201);
const ZONE_REF = uuid(301);

function makeZone(overrides: Partial<BoardZone> & { id: string }): BoardZone {
  return {
    netId: ids.gnd,
    layer: 'F.Cu',
    outline: [
      { x: 60, y: 60 },
      { x: 70, y: 60 },
      { x: 70, y: 70 },
      { x: 60, y: 70 },
    ],
    filledPolygons: [
      {
        points: [
          { x: 60, y: 60 },
          { x: 70, y: 60 },
          { x: 70, y: 70 },
          { x: 60, y: 70 },
        ],
      },
    ],
    clearance: 0.2,
    minThickness: 0.2,
    thermalGap: 0.3,
    thermalBridge: 0.3,
    ...overrides,
  };
}

function makePad(overrides: Partial<Pad> & { id: string }): Pad {
  return {
    number: '1',
    x: 30,
    y: 0,
    rotation: 0,
    type: 'smd',
    shape: 'rect',
    size: { x: 2, y: 2 },
    netId: ids.other,
    layers: ['F.Cu'],
    ...overrides,
  };
}

function makeFootprint(pads: Pad[]): Footprint {
  return {
    id: uuid(401),
    symbolId: null,
    libraryId: 'test:TestFP',
    x: 0,
    y: 0,
    rotation: 0,
    side: 'front',
    pads,
    graphics: [],
  };
}

function fixtureBoard(): PCB {
  const pcb = createEmptyPCB();
  pcb.nets.push(
    { id: ids.rf, name: 'RF_OUT' },
    { id: ids.gnd, name: 'GND' },
    { id: ids.ag, name: 'CLK' },
    { id: ids.other, name: 'IO' },
  );
  pcb.tracks.push(
    {
      id: TRACK_RF,
      start: { x: 0, y: 0 },
      end: { x: 20, y: 0 },
      width: 0.5,
      layer: 'F.Cu',
      netId: ids.rf,
    },
    {
      id: TRACK_AG,
      start: { x: 0, y: 1 },
      end: { x: 20, y: 1 },
      width: 0.4,
      layer: 'F.Cu',
      netId: ids.ag,
    },
  );
  pcb.vias.push({
    id: VIA_GND,
    x: 2,
    y: 1,
    diameter: 0.6,
    drill: 0.3,
    netId: ids.gnd,
  });
  pcb.zones.push(makeZone({ id: ZONE_REF }));
  return pcb;
}

function baseInput(overrides: Partial<RfReviewInput> = {}): RfReviewInput {
  return {
    rfNetIds: [ids.rf],
    referenceZoneIds: [ZONE_REF],
    referenceViaNetId: ids.gnd,
    maxReferenceViaDistanceMm: 2,
    ...overrides,
  };
}

test('rf-review manifest passes builtin validation and states geometric-only scope', () => {
  const validated = validatePluginManifest(manifest, { builtin: true });
  assert.equal(validated.id, 'rf-review@openpe');
  assert.equal(validated.runtime, 'builtin');
  assert.deepEqual(validated.contributes.capabilities, ['rf.reviewLayout']);
  assert.equal(validated.projectDirectory, 'rf-review');
  assert.match(validated.detail ?? '', /geometric layout review/i);
  assert.match(validated.detail ?? '', /never claims RF performance/i);
});

test('rf-review antenna keepout intrusion by track, via, pad and saved zone fill', () => {
  const pcb = fixtureBoard();
  const pad = makePad({ id: uuid(402) });
  pcb.footprints.push(makeFootprint([pad]));
  const zone = makeZone({
    id: uuid(302),
    netId: ids.other,
    layer: 'B.Cu',
    outline: [
      { x: 40, y: 40 },
      { x: 50, y: 40 },
      { x: 50, y: 50 },
      { x: 40, y: 50 },
    ],
    filledPolygons: [
      {
        points: [
          { x: 40, y: 40 },
          { x: 50, y: 40 },
          { x: 50, y: 50 },
          { x: 40, y: 50 },
        ],
      },
    ],
  });
  const unfilled = makeZone({
    id: uuid(303),
    netId: ids.other,
    outline: [
      { x: -20, y: 40 },
      { x: -10, y: 40 },
      { x: -10, y: 50 },
      { x: -20, y: 50 },
    ],
    filledPolygons: undefined,
  });
  pcb.zones.push(zone, unfilled);

  const keepoutResult = reviewRfLayout(
    pcb,
    baseInput({
      maxReferenceViaDistanceMm: 10,
      antennaKeepouts: [
        { id: 'k-track', center: { x: 10, y: 0.6 }, radiusMm: 1 },
        { id: 'k-track-far', center: { x: 10, y: 30 }, radiusMm: 2 },
        { id: 'k-pad', center: { x: 31.5, y: 0 }, radiusMm: 1 },
        { id: 'k-pad-far', center: { x: 34, y: 0 }, radiusMm: 1 },
        { id: 'k-zone', center: { x: 39, y: 45 }, radiusMm: 3 },
        { id: 'k-zone-far', center: { x: 35, y: 45 }, radiusMm: 3 },
        { id: 'k-unfilled', center: { x: -15, y: 45 }, radiusMm: 1 },
      ],
    }),
  );
  const keepoutFindings = keepoutResult.findings.filter(
    (finding) => finding.kind === 'antenna-keepout-intrusion',
  );
  const byObject = new Map(keepoutFindings.map((finding) => [finding.objectIds[0], finding]));
  assert.equal(keepoutFindings.length, 4);
  const trackFinding = byObject.get(TRACK_RF)!;
  assert.ok(trackFinding);
  assert.equal(trackFinding.budgetMm, 1);
  assert.ok(Math.abs(trackFinding.measuredMm - 0.35) < 1e-6);
  assert.ok(trackFinding.message.includes('intrudes 0.65 mm'));

  const padFinding = byObject.get(uuid(402))!;
  assert.ok(padFinding);
  assert.deepEqual(padFinding.netIds, [ids.other]);
  assert.ok(Math.abs(padFinding.measuredMm - 0.5) < 1e-6);

  const zoneFinding = byObject.get(uuid(302))!;
  assert.ok(zoneFinding);
  assert.ok(Math.abs(zoneFinding.measuredMm - 1) < 1e-4);

  const pcbVia = fixtureBoard();
  pcbVia.vias.push({ id: uuid(202), x: 12, y: 12, diameter: 1, drill: 0.4, netId: ids.other });
  const viaResult = reviewRfLayout(
    pcbVia,
    baseInput({
      maxReferenceViaDistanceMm: 10,
      antennaKeepouts: [{ id: 'k-via', center: { x: 12.8, y: 12 }, radiusMm: 1.5 }],
    }),
  );
  const viaFindings = viaResult.findings.filter(
    (finding) => finding.kind === 'antenna-keepout-intrusion',
  );
  assert.equal(viaFindings.length, 1);
  assert.deepEqual(viaFindings[0].objectIds, [uuid(202)]);
  assert.ok(Math.abs(viaFindings[0].measuredMm - 0.3) < 1e-6);
});

test('rf-review aggressor copper clearance violation, pass and global minimum', () => {
  const pcb = fixtureBoard();
  const violating = reviewRfLayout(
    pcb,
    baseInput({
      aggressorNetIds: [ids.ag],
      minAggressorClearanceMm: 1,
    }),
  );
  const agFindings = violating.findings.filter(
    (finding) => finding.kind === 'aggressor-coupling-clearance',
  );
  assert.equal(agFindings.length, 1);
  assert.deepEqual(agFindings[0].objectIds, [TRACK_RF, TRACK_AG]);
  assert.deepEqual(agFindings[0].netIds, [ids.rf, ids.ag]);
  assert.ok(Math.abs(agFindings[0].measuredMm - 0.55) < 1e-6);
  assert.equal(agFindings[0].budgetMm, 1);
  assert.ok(violating.measuredMinAggressorClearanceMm !== null);
  assert.ok(Math.abs(violating.measuredMinAggressorClearanceMm - 0.55) < 1e-6);

  const passing = reviewRfLayout(
    pcb,
    baseInput({
      aggressorNetIds: [ids.ag],
      minAggressorClearanceMm: 0.5,
    }),
  );
  assert.equal(passing.summary['aggressor-coupling-clearance'], 0);
  assert.ok(passing.measuredMinAggressorClearanceMm !== null);
  assert.ok(Math.abs(passing.measuredMinAggressorClearanceMm - 0.55) < 1e-6);

  assert.throws(
    () =>
      reviewRfLayout(pcb, baseInput({ aggressorNetIds: [ids.rf], minAggressorClearanceMm: 0.5 })),
    /overlap/,
  );
});

test('rf-review reference via distance uses nearest reference via and handles missing vias', () => {
  const pcb = fixtureBoard();
  const pass = reviewRfLayout(pcb, baseInput({ maxReferenceViaDistanceMm: 1.1 }));
  assert.equal(pass.summary['reference-via-distance'], 0);

  const fail = reviewRfLayout(pcb, baseInput({ maxReferenceViaDistanceMm: 0.8 }));
  assert.equal(fail.summary['reference-via-distance'], 1);
  assert.equal(fail.findings[0].kind, 'reference-via-distance');
  assert.ok(Math.abs(fail.findings[0].measuredMm - 1) < 1e-6);
  assert.deepEqual(fail.findings[0].objectIds, [TRACK_RF, VIA_GND]);

  pcb.vias.push(
    { id: uuid(203), x: 15, y: 0.4, diameter: 0.6, drill: 0.3, netId: ids.gnd },
    { id: uuid(204), x: 10, y: 0.05, diameter: 0.6, drill: 0.3, netId: ids.other },
  );
  const nearer = reviewRfLayout(pcb, baseInput({ maxReferenceViaDistanceMm: 0.2 }));
  assert.equal(nearer.summary['reference-via-distance'], 1);
  assert.deepEqual(nearer.findings[0].objectIds, [TRACK_RF, uuid(203)]);
  assert.ok(Math.abs(nearer.findings[0].measuredMm - 0.4) < 1e-6);

  const missing = reviewRfLayout(
    fixtureBoard(),
    baseInput({ referenceViaNetId: ids.ag, maxReferenceViaDistanceMm: 0.8 }),
  );
  const missingFindings = missing.findings.filter(
    (finding) => finding.kind === 'reference-via-distance',
  );
  assert.equal(missingFindings.length, 1);
  assert.match(missingFindings[0].message, /no reference vias exist/);
  assert.ok(Number.isFinite(missingFindings[0].measuredMm));
});

test('rf-review rejects unknown IDs, overlap, bad zones and invalid schema inputs', () => {
  const pcb = fixtureBoard();
  assert.throws(
    () => reviewRfLayout(pcb, baseInput({ rfNetIds: ['missing'] })),
    /Unknown RF net ID/,
  );
  assert.throws(
    () =>
      reviewRfLayout(
        pcb,
        baseInput({ aggressorNetIds: ['missing-ag'], minAggressorClearanceMm: 0.5 }),
      ),
    /Unknown aggressor net ID/,
  );
  assert.throws(
    () => reviewRfLayout(pcb, baseInput({ referenceViaNetId: 'missing-gnd' })),
    /Unknown reference via net ID/,
  );
  assert.throws(
    () => reviewRfLayout(pcb, baseInput({ referenceZoneIds: ['missing-zone'] })),
    /Unknown reference zone ID/,
  );
  pcb.zones.push(
    makeZone({
      id: uuid(304),
      layer: 'F.Mask',
      filledPolygons: undefined,
    }),
  );
  assert.throws(
    () => reviewRfLayout(pcb, baseInput({ referenceZoneIds: [uuid(304)] })),
    /not on an enabled copper layer/,
  );

  const tooManyNets = Array.from({ length: 33 }, (_, i) => `net-${i}`);
  const tooManyKeepouts = Array.from({ length: 17 }, (_, i) => ({
    id: `k-${i}`,
    center: { x: 0, y: 0 },
    radiusMm: 1,
  }));
  const invalid: unknown[] = [
    {},
    { ...baseInput(), extra: 1 },
    { ...baseInput(), path: 'board.kicad_pcb' },
    { ...baseInput(), maxReferenceViaDistanceMm: NaN },
    { ...baseInput(), maxReferenceViaDistanceMm: Infinity },
    { ...baseInput(), maxReferenceViaDistanceMm: -Infinity },
    { ...baseInput(), maxReferenceViaDistanceMm: 0 },
    { ...baseInput(), maxReferenceViaDistanceMm: 10_001 },
    { ...baseInput(), rfNetIds: [] },
    { ...baseInput(), rfNetIds: [ids.rf, ids.rf] },
    { ...baseInput(), rfNetIds: tooManyNets },
    { ...baseInput(), rfNetIds: [''] },
    { ...baseInput(), referenceZoneIds: [] },
    {
      ...baseInput(),
      antennaKeepouts: [{ id: 'k', center: { x: NaN, y: 0 }, radiusMm: 1 }],
    },
    {
      ...baseInput(),
      antennaKeepouts: [{ id: 'k', center: { x: 0, y: Infinity }, radiusMm: 1 }],
    },
    {
      ...baseInput(),
      antennaKeepouts: [{ id: 'k', center: { x: 0, y: 0 }, radiusMm: 0 }],
    },
    {
      ...baseInput(),
      antennaKeepouts: [{ id: 'k', center: { x: 0, y: 0 }, radiusMm: 1, layer: 'F.Cu' }],
    },
    {
      ...baseInput(),
      antennaKeepouts: [{ id: 'x'.repeat(65), center: { x: 0, y: 0 }, radiusMm: 1 }],
    },
    { ...baseInput(), antennaKeepouts: tooManyKeepouts },
    { ...baseInput(), aggressorNetIds: [ids.ag] },
    { ...baseInput(), minAggressorClearanceMm: 0.5 },
  ];
  for (const bad of invalid) {
    assert.throws(() => reviewRfLayout(pcb, bad as RfReviewInput), Error, JSON.stringify(bad));
  }
});

test('rf-review results are finite, JSON-safe, bounded and deterministic', () => {
  const pcb = fixtureBoard();
  for (let index = 0; index < 300; index++) {
    pcb.tracks.push({
      id: uuid(10_000 + index),
      start: { x: -10, y: 50 + index * 0.001 },
      end: { x: 10, y: 50 + index * 0.001 },
      width: 0.2,
      layer: 'B.Cu',
      netId: ids.rf,
    });
  }
  const input = baseInput({
    maxReferenceViaDistanceMm: 0.01,
    antennaKeepouts: [{ id: 'k-dense', center: { x: 0, y: 50 }, radiusMm: 5 }],
    aggressorNetIds: [ids.ag],
    minAggressorClearanceMm: 100,
  });
  const first = reviewRfLayout(pcb, input);
  const second = reviewRfLayout(pcb, input);
  assert.deepEqual(first, second);
  assert.equal(first.completeness, 'partial');
  assert.equal(first.findings.length, 256);
  assert.equal(first.findingsTruncated, true);
  assert.equal(
    first.summary['antenna-keepout-intrusion'] +
      first.summary['aggressor-coupling-clearance'] +
      first.summary['reference-via-distance'],
    Object.values(first.summary).reduce((a, b) => a + b, 0),
  );
  assert.ok(first.summary['antenna-keepout-intrusion'] > 256);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
  for (const finding of first.findings) {
    assert.equal(finding.severity, 'review');
    assert.ok(Number.isFinite(finding.measuredMm) && finding.measuredMm >= 0);
    assert.ok(Number.isFinite(finding.budgetMm));
    assert.ok(Number.isFinite(finding.position.x) && Number.isFinite(finding.position.y));
  }
  assert.ok(first.notVerified.some((note) => /Characteristic impedance/.test(note)));
  assert.ok(first.coverageNotes.some((note) => /Reference via distance/.test(note)));
  assert.ok(first.coverageNotes.some((note) => /never|not/i.test(note)));
});

test('rf.reviewLayout capability registers as plugin query and respects lifecycle gates', async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousFetch = globalThis.fetch;
  const plugin = {
    id: RF_REVIEW_PLUGIN_ID,
    name: 'RF Layout Review',
    scope: 'application',
    marketplace: 'OpenPE Marketplace',
    description: 'Geometric RF layout review against user budgets',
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
      assert.equal(id, RF_REVIEW_PLUGIN_ID);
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
  const pcb = fixtureBoard();
  const core = new ProjectCore({ ...createProject(emptyCircuit()), pcb });
  let projectOverride: Project | null | undefined;
  let active = true;
  const host = createCapabilityHost({ revision: () => String(core.getSnapshot().revision) });
  const removePlugins = registerWorkbenchPluginCapabilities(host);
  const removeRf = registerRfReviewCapabilities(
    host,
    () => {
      const state = core.getSnapshot();
      return {
        project: projectOverride === undefined ? state.project : projectOverride,
        revision: state.revision,
        sourceDraft: state.sourceDraft,
        editingBlocked: state.editingBlocked,
      };
    },
    () => active,
  );
  try {
    await host.query('workbench.plugins.list', { refresh: true });
    const entry = host.catalog().find((row) => row.id === 'rf.reviewLayout')!;
    assert.ok(entry);
    assert.equal(entry.owner, 'plugin');
    assert.equal(entry.plugin, RF_REVIEW_PLUGIN_ID);
    assert.equal(entry.mutation, false);
    assert.equal(entry.review, 'none');
    assert.equal(entry.available, true);

    const before = core.getSnapshot();
    const files = structuredClone(core.getNativeFiles());
    const input = baseInput({
      maxReferenceViaDistanceMm: 0.8,
      antennaKeepouts: [{ id: 'k', center: { x: 10, y: 0.6 }, radiusMm: 1 }],
      aggressorNetIds: [ids.ag],
      minAggressorClearanceMm: 1,
    });
    const expected = reviewRfLayout(pcb, input);
    for (const actor of ['human', 'agent'] as const) {
      assert.deepEqual(
        await host.query('rf.reviewLayout', input, {
          actor,
          expectedRevision: String(before.revision),
        }),
        { boardId: pcb.id, revision: before.revision, result: expected },
      );
    }
    assert.deepEqual(core.getNativeFiles(), files);
    assert.equal(core.getSnapshot().revision, before.revision);
    assert.equal(core.getSnapshot().undoDepth, before.undoDepth);

    const { minAggressorClearanceMm: _unusedBudget, ...aggressorOnly } = input;
    const { aggressorNetIds: _unusedIds, ...budgetOnly } = input;
    void _unusedBudget;
    void _unusedIds;
    for (const bad of [
      { ...input, extra: true },
      { ...input, rfNetIds: [] },
      { ...input, maxReferenceViaDistanceMm: 0 },
      aggressorOnly,
      budgetOnly,
    ])
      await assert.rejects(host.query('rf.reviewLayout', bad), /Invalid input/);
    await assert.rejects(
      host.query('rf.reviewLayout', { ...input, rfNetIds: ['nope'] }),
      /Unknown RF net ID/,
    );
    await assert.rejects(
      host.query('rf.reviewLayout', input, { expectedRevision: '-1' }),
      /changed/,
    );
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(host.query('rf.reviewLayout', input, { signal: cancelled.signal }));

    active = false;
    assert.equal(host.catalog().find((row) => row.id === 'rf.reviewLayout')?.available, false);
    await assert.rejects(host.query('rf.reviewLayout', input), /Activate this project/);
    active = true;

    projectOverride = { ...before.project!, pcb: null };
    assert.equal(host.catalog().find((row) => row.id === 'rf.reviewLayout')?.available, false);
    await assert.rejects(host.query('rf.reviewLayout', input), /no PCB layout/);
    projectOverride = null;
    await assert.rejects(host.query('rf.reviewLayout', input), /Open a project/);
    projectOverride = undefined;

    core.updateSource('pending native edits');
    await assert.rejects(host.query('rf.reviewLayout', input), /Source edits/);
    core.updateSource(null);

    core.setEditingBlocked('The project is closing.');
    await assert.rejects(host.query('rf.reviewLayout', input), /project is closing/);
    core.setEditingBlocked(null);

    await host.execute('workbench.plugins.change', { id: RF_REVIEW_PLUGIN_ID, action: 'disable' });
    assert.equal(host.catalog().find((row) => row.id === 'rf.reviewLayout')?.available, false);
    await assert.rejects(host.query('rf.reviewLayout', input), /Install and enable/);
    await host.execute('workbench.plugins.change', { id: RF_REVIEW_PLUGIN_ID, action: 'enable' });
    await host.query('rf.reviewLayout', input);
    await host.execute('workbench.plugins.change', {
      id: RF_REVIEW_PLUGIN_ID,
      action: 'uninstall',
    });
    await assert.rejects(host.query('rf.reviewLayout', input), /Install and enable/);

    assert.deepEqual(core.getNativeFiles(), files);
    removeRf();
    await assert.rejects(host.query('rf.reviewLayout', input), /Unknown query/);
  } finally {
    removeRf();
    removePlugins();
    host.dispose();
    globalThis.fetch = previousFetch;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
