import test from 'node:test';
import assert from 'node:assert/strict';
import { createCapabilityHost } from '../api/capabilities';
import { ProjectCore } from '../core/project-core';
import { emptyCircuit, uid } from '../lib/circuit';
import type { BoardZone, PCB } from '../lib/pcb';
import { createEmptyPCB } from '../lib/pcb-layout';
import { createProject, type Project } from '../lib/project';
import { registerWorkbenchPluginCapabilities } from '../lib/workbench-plugins';
import { validatePluginManifest } from '../plugins/runtime/manifest.mjs';
import {
  DDR_REVIEW_PLUGIN_ID,
  reviewDdrLayout,
  type DdrReviewInput,
  type DdrReviewResult,
} from '../plugins/ddr-review/domain/review';
import { registerDdrReviewCapabilities } from '../plugins/ddr-review/renderer/capabilities';
import manifest from '../plugins/ddr-review/manifest.json';

const track = (
  id: string,
  netId: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width = 0.1,
  layer: PCB['tracks'][number]['layer'] = 'F.Cu',
): PCB['tracks'][number] => ({
  id,
  netId,
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  width,
  layer,
});

const zone = (id: string, layer: BoardZone['layer'], outline: [number, number][]): BoardZone => ({
  id,
  netId: null,
  layer,
  outline: outline.map(([x, y]) => ({ x, y })),
  clearance: 0.2,
  minThickness: 0.2,
  thermalGap: 0.2,
  thermalBridge: 0.2,
  filledPolygons: [{ points: outline.map(([x, y]) => ({ x, y })) }],
});

function makeBoard(): PCB {
  const board = createEmptyPCB();
  board.layers = ['F.Cu', 'In1.Cu', 'B.Cu'];
  for (const id of ['net-a', 'net-b', 'net-c', 'net-p', 'net-n', 'net-ref-only'])
    board.nets.push({ id, name: id.toUpperCase() });
  board.tracks.push(
    track('t-a1', 'net-a', 0, 0, 3, 0),
    track('t-a2', 'net-a', 3, 0, 6, 0),
    track('t-b1', 'net-b', 0, 2, 6, 2),
    track('t-p1', 'net-p', 0, 10, 10, 10, 0.1),
    track('t-p2', 'net-p', 10, 10, 12, 10, 0.2),
    track('t-n1', 'net-n', 0, 20, 10, 20, 0.1),
    track('t-ref', 'net-ref-only', 10, 25, 60, 25, 0.1),
  );
  board.arcTracks = [
    {
      id: 'arc-c1',
      netId: 'net-c',
      start: { x: 10, y: 0 },
      mid: { x: 10 * Math.cos(Math.PI / 4), y: 10 * Math.sin(Math.PI / 4) },
      end: { x: 0, y: 10 },
      width: 0.1,
      layer: 'F.Cu',
    },
  ];
  board.vias.push(
    { id: 'v-a1', netId: 'net-a', x: 1, y: 0, diameter: 0.6, drill: 0.3 },
    { id: 'v-a2', netId: 'net-a', x: 4, y: 0, diameter: 0.6, drill: 0.3 },
    { id: 'v-p1', netId: 'net-p', x: 5, y: 10, diameter: 0.6, drill: 0.3 },
  );
  return board;
}

function assertJsonFinite(value: unknown): void {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number found: ${value}`);
  } else if (Array.isArray(value)) {
    for (const item of value) assertJsonFinite(item);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) assertJsonFinite(item);
  }
}

test('DDR review manifest passes built-in validation', () => {
  const validated = validatePluginManifest(manifest, { builtin: true });
  assert.equal(validated.id, DDR_REVIEW_PLUGIN_ID);
  assert.deepEqual(validated.contributes.capabilities, ['ddr.reviewLayout']);
  assert.deepEqual(validated.permissions, []);
});

test('DDR group review measures straight and arc lengths, via counts and spread findings', () => {
  const board = makeBoard();
  const equal = reviewDdrLayout(board, {
    groups: [{ name: 'matched', netIds: ['net-a', 'net-b'], maxSpreadMm: 0.5 }],
  });
  assert.equal(equal.completeness, 'partial');
  assert.equal(equal.referencePlane, null);
  assert.equal(equal.groups.length, 1);
  const [matched] = equal.groups;
  assert.equal(matched.minLengthMm, 6);
  assert.equal(matched.maxLengthMm, 6);
  assert.equal(matched.spreadMm, 0);
  assert.equal(matched.overBudget, false);
  const netA = matched.nets.find((net) => net.netId === 'net-a')!;
  assert.equal(netA.trackCount, 2);
  assert.equal(netA.straightTrackCount, 2);
  assert.equal(netA.arcTrackCount, 0);
  assert.equal(netA.viaCount, 2);
  assert.equal(equal.findings.length, 0);

  const unequal = reviewDdrLayout(board, {
    groups: [{ name: 'addr', netIds: ['net-a', 'net-b', 'net-c'], maxSpreadMm: 5 }],
    differentialPairs: [{ name: 'ck', pNetId: 'net-p', nNetId: 'net-n', maxSkewMm: 1 }],
  });
  const [group] = unequal.groups;
  const netC = group.nets.find((net) => net.netId === 'net-c')!;
  assert.ok(Math.abs(netC.lengthMm - 5 * Math.PI) < 1e-9, String(netC.lengthMm));
  assert.equal(netC.arcTrackCount, 1);
  assert.equal(netC.trackCount, 1);
  assert.ok(Math.abs(group.minLengthMm - 6) < 1e-9);
  assert.ok(Math.abs(group.maxLengthMm - 5 * Math.PI) < 1e-9);
  assert.equal(group.overBudget, true);
  const spreadFinding = unequal.findings.find((finding) => finding.kind === 'group-spread')!;
  assert.equal(spreadFinding.severity, 'review');
  assert.equal(spreadFinding.groupName, 'addr');
  assert.deepEqual(spreadFinding.netIds, ['net-a', 'net-b', 'net-c']);
  assert.ok(spreadFinding.objectIds.length > 0);
  assert.ok(spreadFinding.message.includes('addr'));
  assert.ok(Number.isFinite(spreadFinding.position.x) && Number.isFinite(spreadFinding.position.y));
  assertJsonFinite(unequal);
  assert.deepEqual(JSON.parse(JSON.stringify(unequal)), unequal);
});

test('DDR differential pair review reports skew, width mismatch and via count mismatch', () => {
  const board = makeBoard();
  const result = reviewDdrLayout(board, {
    groups: [{ name: 'g', netIds: ['net-a', 'net-b'], maxSpreadMm: 10 }],
    differentialPairs: [
      { name: 'ddr-ck', pNetId: 'net-p', nNetId: 'net-n', maxSkewMm: 1 },
      { name: 'matched-pair', pNetId: 'net-a', nNetId: 'net-b', maxSkewMm: 1 },
    ],
  });
  const [pair, matched] = result.differentialPairs;
  assert.equal(pair.pLengthMm, 12);
  assert.equal(pair.nLengthMm, 10);
  assert.equal(pair.skewMm, 2);
  assert.equal(pair.overBudget, true);
  assert.deepEqual(pair.pWidthsMm, [0.1, 0.2]);
  assert.deepEqual(pair.nWidthsMm, [0.1]);
  assert.equal(pair.widthMismatch, true);
  assert.equal(pair.pViaCount, 1);
  assert.equal(pair.nViaCount, 0);
  assert.equal(pair.viaCountMismatch, true);
  assert.equal(matched.widthMismatch, false);
  assert.equal(matched.skewMm, 0);
  assert.ok(
    result.findings.some(
      (finding) => finding.kind === 'pair-skew' && finding.severity === 'review',
    ),
  );
  assert.ok(
    result.findings.some(
      (finding) => finding.kind === 'pair-width' && finding.severity === 'review',
    ),
  );
});

test('DDR reference plane review samples saved fills, holes and unfilled zones honestly', () => {
  const board = makeBoard();
  const ref = zone('ref-1', 'In1.Cu', [
    [0, 0],
    [50, 0],
    [50, 50],
    [0, 50],
  ]);
  board.zones.push(ref);
  // A saved fractured contour with a doubled bridge around a 10..30 cutout.
  board.zones.push({
    ...zone('ref-hole', 'In1.Cu', [
      [100, 0],
      [140, 0],
      [140, 40],
      [100, 40],
    ]),
    filledPolygons: [
      {
        points: [
          { x: 100, y: 0 },
          { x: 140, y: 0 },
          { x: 140, y: 40 },
          { x: 100, y: 40 },
          { x: 100, y: 0 },
          { x: 110, y: 10 },
          { x: 110, y: 30 },
          { x: 130, y: 30 },
          { x: 130, y: 10 },
          { x: 110, y: 10 },
          { x: 100, y: 0 },
        ],
      },
    ],
  });
  board.zones.push({
    ...zone('ref-unfilled', 'In1.Cu', [
      [200, 0],
      [240, 0],
      [240, 40],
      [200, 40],
    ]),
    filledPolygons: undefined,
  });
  board.tracks.push(
    track('t-hole-in', 'net-b', 105, 20, 115, 20, 0.1),
    track('t-hole-cut', 'net-c', 115, 20, 125, 20, 0.1),
  );

  const result = reviewDdrLayout(board, {
    groups: [{ name: 'g', netIds: ['net-a', 'net-ref-only'], maxSpreadMm: 100 }],
    differentialPairs: [{ name: 'hole', pNetId: 'net-b', nNetId: 'net-c', maxSkewMm: 100 }],
    referenceZoneIds: ['ref-1', 'ref-hole', 'ref-unfilled'],
  });
  const plane = result.referencePlane!;
  assert.ok(plane);
  assert.deepEqual(plane.zoneIds, ['ref-1', 'ref-hole', 'ref-unfilled']);
  assert.deepEqual(plane.referenceLayers, ['In1.Cu']);
  assert.equal(plane.checkedNetCount, 4);
  assert.equal(
    plane.totalSampleCount,
    plane.nets.reduce((sum, net) => sum + net.sampleCount, 0),
  );
  assert.equal(
    plane.coveredSampleCount,
    plane.nets.reduce((sum, net) => sum + net.coveredSampleCount, 0),
  );

  const crossing = plane.nets.find((net) => net.netId === 'net-ref-only')!;
  assert.ok(
    crossing.unreferencedSampleCount > 0 && crossing.unreferencedSampleCount < crossing.sampleCount,
  );
  assert.ok(crossing.unreferencedSampleFraction > 0 && crossing.unreferencedSampleFraction < 1);
  assert.ok(crossing.representativePosition);
  assert.ok(crossing.representativePosition.x > 50);

  // net-b has t-b1 at y=2 inside ref-1 plus t-hole-in (105..115) outside hole.
  // Isolate a net fully inside solid copper vs one crossing the bridge cutout.
  const bNet = plane.nets.find((net) => net.netId === 'net-b')!;
  assert.ok(bNet.unreferencedSampleCount > 0);
  // net-c has t-hole-cut inside the cutout hole and arc-c1 inside solid ref-1.
  const cNet = plane.nets.find((net) => net.netId === 'net-c')!;
  assert.ok(cNet.unreferencedSampleCount > 0 && cNet.unreferencedSampleCount < cNet.sampleCount);
  assert.ok(
    result.coverageNotes.some(
      (note) => note.includes('ref-unfilled') && note.includes('no completed saved fill'),
    ),
  );
});

test('DDR reference plane hole cutout and full coverage edge cases', () => {
  const board = makeBoard();
  board.nets.push({ id: 'net-d', name: 'NET-D' });
  board.tracks.push(
    track('solid-a', 'net-a', 5, 25, 45, 25, 0.1),
    track('hole-d', 'net-d', 115, 20, 125, 20, 0.1),
  );
  board.tracks = board.tracks.filter((item) => ['solid-a', 'hole-d'].includes(item.id));
  board.arcTracks = [];
  board.zones.push(
    zone('ref-1', 'In1.Cu', [
      [0, 0],
      [50, 0],
      [50, 50],
      [0, 50],
    ]),
  );
  board.zones.push({
    ...zone('ref-hole', 'In1.Cu', [
      [100, 0],
      [140, 0],
      [140, 40],
      [100, 40],
    ]),
    filledPolygons: [
      {
        points: [
          { x: 100, y: 0 },
          { x: 140, y: 0 },
          { x: 140, y: 40 },
          { x: 100, y: 40 },
          { x: 100, y: 0 },
          { x: 110, y: 10 },
          { x: 110, y: 30 },
          { x: 130, y: 30 },
          { x: 130, y: 10 },
          { x: 110, y: 10 },
          { x: 100, y: 0 },
        ],
      },
    ],
  });
  const result = reviewDdrLayout(board, {
    groups: [{ name: 'g', netIds: ['net-a', 'net-d'], maxSpreadMm: 1000 }],
    referenceZoneIds: ['ref-1', 'ref-hole'],
  });
  const [a, d] = [
    result.referencePlane!.nets.find((n) => n.netId === 'net-a')!,
    result.referencePlane!.nets.find((n) => n.netId === 'net-d')!,
  ];
  assert.equal(a.unreferencedSampleCount, 0);
  assert.equal(a.unreferencedSampleFraction, 0);
  assert.equal(a.representativePosition, null);
  assert.equal(d.unreferencedSampleCount, d.sampleCount);
  assert.equal(result.findings.filter((f) => f.kind === 'reference-plane-gap').length, 1);

  const noZones = reviewDdrLayout(board, {
    groups: [{ name: 'g', netIds: ['net-a', 'net-d'], maxSpreadMm: 1000 }],
    referenceZoneIds: [],
  });
  assert.equal(noZones.referencePlane, null);
});

test('DDR review rejects unknown nets/zones, non-copper zones and invalid schemas', () => {
  const board = makeBoard();
  const base: DdrReviewInput = {
    groups: [{ name: 'g', netIds: ['net-a', 'net-b'], maxSpreadMm: 5 }],
  };
  assert.throws(
    () =>
      reviewDdrLayout(board, {
        groups: [{ name: 'g', netIds: ['net-a', 'missing'], maxSpreadMm: 5 }],
      }),
    /Net missing does not exist/,
  );
  assert.throws(
    () =>
      reviewDdrLayout(board, {
        groups: base.groups,
        differentialPairs: [{ name: 'p', pNetId: 'net-a', nNetId: 'missing-n', maxSkewMm: 1 }],
      }),
    /Net missing-n does not exist/,
  );
  assert.throws(
    () =>
      reviewDdrLayout(board, {
        groups: base.groups,
        differentialPairs: [{ name: 'p', pNetId: 'net-a', nNetId: 'net-a', maxSkewMm: 1 }],
      }),
    /distinct/,
  );
  assert.throws(
    () => reviewDdrLayout(board, { ...base, referenceZoneIds: ['missing-zone'] }),
    /Reference zone missing-zone does not exist/,
  );
  board.zones.push({
    ...zone('silk-zone', 'F.Cu', [
      [0, 0],
      [1, 0],
      [1, 1],
    ]),
    layer: 'F.SilkS',
  });
  assert.throws(
    () => reviewDdrLayout(board, { ...base, referenceZoneIds: ['silk-zone'] }),
    /not on a PCB copper layer/,
  );

  const badInputs: unknown[] = [
    { ...base, path: '/tmp/secret' },
    { groups: [] },
    { groups: [{ name: '', netIds: ['net-a', 'net-b'], maxSpreadMm: 5 }] },
    { groups: [{ name: 'x'.repeat(65), netIds: ['net-a', 'net-b'], maxSpreadMm: 5 }] },
    { groups: [{ name: 'g', netIds: ['net-a'], maxSpreadMm: 5 }] },
    { groups: [{ name: 'g', netIds: ['net-a', 'net-a'], maxSpreadMm: 5 }] },
    { groups: [{ name: 'g', netIds: ['net-a', 'net-b'], maxSpreadMm: 0 }] },
    { groups: [{ name: 'g', netIds: ['net-a', 'net-b'], maxSpreadMm: -1 }] },
    { groups: [{ name: 'g', netIds: ['net-a', 'net-b'], maxSpreadMm: NaN }] },
    {
      groups: Array.from({ length: 17 }, (_, index) => ({
        name: `g${index}`,
        netIds: ['net-a', 'net-b'],
        maxSpreadMm: 5,
      })),
    },
    {
      ...base,
      differentialPairs: Array.from({ length: 33 }, (_, index) => ({
        name: `p${index}`,
        pNetId: 'net-a',
        nNetId: 'net-b',
        maxSkewMm: 1,
      })),
    },
    { ...base, referenceZoneIds: ['z1', 'z1'] },
  ];
  for (const bad of badInputs)
    assert.throws(() => reviewDdrLayout(board, bad as DdrReviewInput), /DDR review input/);
});

test('DDR review bounds findings to 256 and reports truncation', () => {
  const board = createEmptyPCB();
  board.nets = [];
  board.tracks = [];
  const netIds: string[] = [];
  for (let index = 0; index < 300; index++) {
    const netId = `n-${index}`;
    netIds.push(netId);
    board.nets.push({ id: netId, name: `N${index}` });
    board.tracks.push(track(`t-${index}`, netId, 0, index, 10, index, 0.1));
  }
  board.zones.push(
    zone('ref', 'F.Cu', [
      [1000, 1000],
      [1010, 1000],
      [1010, 1010],
      [1000, 1010],
    ]),
  );
  const groups = [];
  for (let start = 0; start < netIds.length; start += 60)
    groups.push({ name: `grp-${start}`, netIds: netIds.slice(start, start + 60), maxSpreadMm: 1 });
  const result: DdrReviewResult = reviewDdrLayout(board, { groups, referenceZoneIds: ['ref'] });
  assert.equal(result.findings.length, 256);
  assert.equal(result.findingsTruncated, true);
  assertJsonFinite(result);
});

test('DDR capability registration enforces plugin lifecycle, Source, revision and gates', async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousFetch = globalThis.fetch;
  const plugin = {
    id: DDR_REVIEW_PLUGIN_ID,
    name: 'DDR Layout Review',
    scope: 'application',
    marketplace: 'OpenPE Marketplace',
    description: 'Current PCB DDR geometric review',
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
      assert.equal(id, DDR_REVIEW_PLUGIN_ID);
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
  const pcb = createEmptyPCB();
  const netA = uid();
  const netB = uid();
  pcb.nets.push({ id: netA, name: 'DQ0' }, { id: netB, name: 'DQ1' });
  pcb.tracks.push(track(uid(), netA, 0, 0, 10, 0), track(uid(), netB, 0, 2, 6, 2));
  const core = new ProjectCore({ ...createProject(emptyCircuit()), pcb });
  let projectOverride: Project | null | undefined;
  let active = true;
  const host = createCapabilityHost({ revision: () => String(core.getSnapshot().revision) });
  const removePlugins = registerWorkbenchPluginCapabilities(host);
  const removeDdr = registerDdrReviewCapabilities(
    host,
    () => {
      const state = core.getSnapshot();
      return { ...state, project: projectOverride === undefined ? state.project : projectOverride };
    },
    () => active,
  );
  try {
    await host.query('workbench.plugins.list', { refresh: true });
    const entry = host.catalog().find((row) => row.id === 'ddr.reviewLayout')!;
    assert.equal(entry.owner, 'plugin');
    assert.equal(entry.plugin, DDR_REVIEW_PLUGIN_ID);
    assert.equal(entry.mutation, false);
    assert.equal(entry.review, 'none');
    assert.equal(entry.available, true);
    await assert.rejects(host.execute('ddr.reviewLayout', {}), /Unknown command/);

    const before = core.getSnapshot();
    const files = structuredClone(core.getNativeFiles());
    const input: DdrReviewInput = {
      groups: [{ name: 'dq', netIds: [netA, netB], maxSpreadMm: 3 }],
    };
    const expected = {
      boardId: pcb.id,
      revision: before.revision,
      result: reviewDdrLayout(pcb, input),
    };
    for (const actor of ['human', 'agent'] as const) {
      const options = { actor, expectedRevision: String(before.revision) };
      assert.deepEqual(await host.query('ddr.reviewLayout', input, options), expected);
    }
    for (const bad of [
      { ...input, boardId: pcb.id },
      { groups: [] },
      { groups: [{ name: 'dq', netIds: [netA, netA], maxSpreadMm: 1 }] },
      { groups: [{ name: 'dq', netIds: [netA, netB], maxSpreadMm: 0 }] },
    ])
      await assert.rejects(host.query('ddr.reviewLayout', bad), /Invalid input/);
    await assert.rejects(
      host.query('ddr.reviewLayout', {
        groups: [{ name: 'g', netIds: [netA, 'missing'], maxSpreadMm: 1 }],
      }),
      /does not exist/,
    );
    await assert.rejects(
      host.query('ddr.reviewLayout', input, { expectedRevision: '-1' }),
      /changed/,
    );
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(host.query('ddr.reviewLayout', input, { signal: cancelled.signal }));

    active = false;
    assert.equal(host.catalog().find((row) => row.id === 'ddr.reviewLayout')?.available, false);
    await assert.rejects(host.query('ddr.reviewLayout', input), /Activate this project/);
    active = true;

    projectOverride = { ...before.project!, pcb: null };
    assert.equal(host.catalog().find((row) => row.id === 'ddr.reviewLayout')?.available, false);
    await assert.rejects(host.query('ddr.reviewLayout', input), /no PCB layout/);
    projectOverride = null;
    await assert.rejects(host.query('ddr.reviewLayout', input), /Open a project/);
    projectOverride = undefined;

    core.updateSource('pending native edits');
    await assert.rejects(host.query('ddr.reviewLayout', input), /Source edits/);
    core.updateSource(null);
    core.setEditingBlocked('The project is closing.');
    await assert.rejects(host.query('ddr.reviewLayout', input), /project is closing/);
    core.setEditingBlocked(null);

    await host.execute('workbench.plugins.change', { id: DDR_REVIEW_PLUGIN_ID, action: 'disable' });
    assert.equal(host.catalog().find((row) => row.id === 'ddr.reviewLayout')?.available, false);
    await assert.rejects(host.query('ddr.reviewLayout', input), /Install and enable/);
    await host.execute('workbench.plugins.change', { id: DDR_REVIEW_PLUGIN_ID, action: 'enable' });
    const resumedRevision = core.getSnapshot().revision;
    assert.deepEqual(
      await host.query('ddr.reviewLayout', input, { expectedRevision: String(resumedRevision) }),
      { boardId: pcb.id, revision: resumedRevision, result: expected.result },
    );
    await host.execute('workbench.plugins.change', {
      id: DDR_REVIEW_PLUGIN_ID,
      action: 'uninstall',
    });
    await assert.rejects(host.query('ddr.reviewLayout', input), /Install and enable/);

    assert.deepEqual(core.getNativeFiles(), files);
    assert.equal(core.getSnapshot().revision, resumedRevision);
    assert.equal(core.getSnapshot().undoDepth, before.undoDepth);
    removeDdr();
    await assert.rejects(host.query('ddr.reviewLayout', input), /Unknown query/);
  } finally {
    removeDdr();
    removePlugins();
    host.dispose();
    globalThis.fetch = previousFetch;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
