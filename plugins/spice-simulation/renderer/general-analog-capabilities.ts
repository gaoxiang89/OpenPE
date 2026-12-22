import type { CapabilityHost } from '../../../api/capabilities';
import type { PluginManifest } from '../../../api/plugins';
import { projectSchematicPages } from '../../../lib/kicad-project';
import type { Project } from '../../../lib/project';
import {
  workbenchPluginAvailability,
  workbenchPluginLifecycle,
} from '../../../lib/workbench-plugins';
import { createPluginScope } from '../../runtime/capabilities';
import manifest from '../manifest.json';
import { buildGeneralAnalogDeck, GENERAL_ANALOG_SETTINGS_SCHEMA } from '../domain/general-analog';
import { spiceCircuitForPages } from '../domain/spice';

export const GENERAL_ANALOG_PLUGIN_ID = 'spice-simulation@openpe';

export type GeneralAnalogCapabilityRead = {
  project: Project | null;
  revision: number;
  sourceDraft: string | null;
  editingBlocked: string | null;
};

export function registerGeneralAnalogCapabilities(
  host: CapabilityHost,
  read: () => GeneralAnalogCapabilityRead,
) {
  const scope = createPluginScope(
    host,
    manifest as PluginManifest,
    workbenchPluginLifecycle(GENERAL_ANALOG_PLUGIN_ID),
  );
  function available(state = read()) {
    const plugin = workbenchPluginAvailability(GENERAL_ANALOG_PLUGIN_ID);
    if (plugin !== true) return plugin;
    if (state.editingBlocked) return state.editingBlocked;
    if (state.sourceDraft !== null)
      return 'Apply the Source edits before compiling a general analog circuit.';
    if (!state.project) return 'Open a project before compiling a general analog circuit.';
    return true as const;
  }
  function checked(expectedRevision?: string) {
    const state = read();
    const gate = available(state);
    if (gate !== true) throw new Error(String(gate));
    if (expectedRevision !== undefined && expectedRevision !== String(state.revision))
      throw new Error('The project changed. Compile the current schematic again.');
    return state;
  }
  const unregister = scope.register({
    id: 'simulation.compileGeneralAnalog',
    owner: 'plugin',
    plugin: GENERAL_ANALOG_PLUGIN_ID,
    kind: 'query',
    description:
      'Compile the accepted schematic into an ngspice tran, op or ac netlist for bounded analog primitives (R/C/L, D, NPN/PNP, level-1 MOSFET, linear single-pole op-amp macro, DC/PULSE/SIN sources) with explicit pin numbers. Returns netlist text and instance mapping only; does not execute a solver or load external libraries.',
    inputSchema: GENERAL_ANALOG_SETTINGS_SCHEMA,
    available: () => available(),
    handler: (input, { expectedRevision, signal }) => {
      signal.throwIfAborted();
      const state = checked(expectedRevision);
      const project = state.project!;
      const circuit = spiceCircuitForPages(projectSchematicPages(project));
      const result = buildGeneralAnalogDeck(circuit, input);
      signal.throwIfAborted();
      checked(String(state.revision));
      return { revision: state.revision, ...result };
    },
  });
  return () => {
    unregister();
    scope.dispose();
  };
}
