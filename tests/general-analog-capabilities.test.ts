import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCapabilityHost } from '../api/capabilities';
import { ProjectCore } from '../core/project-core';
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
import { child, children, val } from '../lib/sexpr';
import { createProject } from '../lib/project';
import { registerWorkbenchPluginCapabilities } from '../lib/workbench-plugins';
import {
  GENERAL_ANALOG_PLUGIN_ID,
  registerGeneralAnalogCapabilities,
} from '../plugins/spice-simulation/renderer/general-analog-capabilities';

function pinPoint(d: Circuit, part: Part, pinNumber: string): Point {
  const pins = unitGraphics(d.libraries[part.libId], part.unit || 1).flatMap((s) =>
    children(s, 'pin'),
  );
  const index = pins.findIndex((p) => val(child(p, 'number')) === pinNumber);
  assert.ok(index >= 0, `Symbol ${part.libId} has pin ${pinNumber}`);
  return pinPositions(part, d.libraries[part.libId])[index];
}

function connectPins(d: Circuit, a: Part, aPin: string, b: Part, bPin: string) {
  d.wires.push({ id: uid(), a: pinPoint(d, a, aPin), b: pinPoint(d, b, bPin) });
}

function rcFixture() {
  const d = emptyCircuit();
  const libId = 'Simulation_SPICE:VDC';
  d.libraries[libId] = libraries[libId];
  const v1 = createLibraryPart(d, libraries[libId], 0, 0, 1);
  v1.ref = 'V1';
  v1.value = '1';
  v1.excludeFromSimulation = false;
  d.parts.push(v1);
  const r1 = createPart(d, 'R', 40, 0);
  r1.ref = 'R1';
  r1.value = '1k';
  d.parts.push(r1);
  const c1 = createPart(d, 'C', 80, 20);
  c1.ref = 'C1';
  c1.value = '100nF';
  d.parts.push(c1);
  const gnd = createPart(d, 'GND', 80, 60);
  gnd.ref = '#PWR1';
  gnd.value = 'GND';
  d.parts.push(gnd);
  connectPins(d, v1, '1', r1, '1');
  connectPins(d, r1, '2', c1, '1');
  d.wires.push(
    { id: uid(), a: pinPoint(d, gnd, '1'), b: pinPoint(d, c1, '2') },
    { id: uid(), a: pinPoint(d, c1, '2'), b: pinPoint(d, v1, '2') },
  );
  const settings = {
    analysis: { kind: 'ac', scale: 'dec' as const, points: 20, start: 10, stop: 1e6 },
    devices: [
      {
        partId: v1.id,
        kind: 'voltage-source' as const,
        pins: ['1', '2'],
        waveform: { kind: 'dc' as const, value: 0 },
        ac: { magnitude: 1 },
      },
    ],
  };
  return { d, settings };
}

test('simulation.compileGeneralAnalog compiles accepted pages under SPICE lifecycle gates', async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousFetch = globalThis.fetch;
  const plugin = {
    id: GENERAL_ANALOG_PLUGIN_ID,
    name: 'SPICE',
    scope: 'application',
    marketplace: 'OpenPE Marketplace',
    description: 'SPICE simulation',
    version: '1',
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
      assert.equal(id, GENERAL_ANALOG_PLUGIN_ID);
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
  const { d, settings } = rcFixture();
  const core = new ProjectCore(createProject(d));
  let projectOverride = core.getSnapshot().project;
  let sourceDraft: string | null = null;
  let editingBlocked: string | null = null;
  const host = createCapabilityHost({ revision: () => String(core.getSnapshot().revision) });
  const removePlugins = registerWorkbenchPluginCapabilities(host);
  const disposeGeneral = registerGeneralAnalogCapabilities(host, () => ({
    ...core.getSnapshot(),
    project: projectOverride,
    sourceDraft,
    editingBlocked,
  }));
  try {
    await host.query('workbench.plugins.list', { refresh: true });
    const entry = host.catalog().find((row) => row.id === 'simulation.compileGeneralAnalog')!;
    assert.equal(entry.owner, 'plugin');
    assert.equal(entry.plugin, GENERAL_ANALOG_PLUGIN_ID);
    assert.equal(entry.available, true);

    const result = (await host.query('simulation.compileGeneralAnalog', settings)) as {
      analysisKind: string;
      deck: string;
      instances: unknown[];
    };
    assert.equal(result.analysisKind, 'ac');
    assert.ok(result.deck.includes('.ac dec 20 10 1000000'));
    assert.ok(result.deck.endsWith('.end\n'));
    assert.equal(result.instances.length, 3);

    await assert.rejects(
      host.query('simulation.compileGeneralAnalog', settings, { expectedRevision: '-1' }),
      /project changed/,
    );
    sourceDraft = 'draft';
    await assert.rejects(
      host.query('simulation.compileGeneralAnalog', settings),
      /Apply the Source edits/,
    );
    sourceDraft = null;
    editingBlocked = 'Project is closing.';
    await assert.rejects(host.query('simulation.compileGeneralAnalog', settings), /closing/);
    editingBlocked = null;
    projectOverride = null;
    await assert.rejects(host.query('simulation.compileGeneralAnalog', settings), /Open a project/);
    projectOverride = core.getSnapshot().project;

    plugin.enabled = false;
    await host.query('workbench.plugins.list', { refresh: true });
    assert.equal(
      host.catalog().find((row) => row.id === 'simulation.compileGeneralAnalog')?.available,
      false,
    );
    await assert.rejects(
      host.query('simulation.compileGeneralAnalog', settings),
      /Install and enable SPICE/,
    );
  } finally {
    disposeGeneral();
    removePlugins();
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete (globalThis as { window?: unknown }).window;
    globalThis.fetch = previousFetch;
  }
  assert.equal(
    host.catalog().some((row) => row.id === 'simulation.compileGeneralAnalog'),
    false,
  );
});
