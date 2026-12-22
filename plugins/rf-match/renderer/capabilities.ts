import type { CapabilityHost } from '../../../api/capabilities';
import type { PluginManifest } from '../../../api/plugins';
import type { Project } from '../../../lib/project';
import {
  workbenchPluginAvailability,
  workbenchPluginLifecycle,
} from '../../../lib/workbench-plugins';
import { createPluginScope } from '../../runtime/capabilities';
import {
  analyzeMatchingNetwork,
  MATCHING_ANALYSIS_INPUT_SCHEMA,
  RF_MATCH_PLUGIN_ID,
  type MatchingAnalysisInput,
} from '../domain/matching';
import manifest from '../manifest.json';

export { RF_MATCH_PLUGIN_ID };

type RfMatchReadState = {
  project: Project | null;
  revision?: number;
  sourceDraft?: string | null;
  editingBlocked?: string | null;
};

/** Read-only matching analysis shared by GUI and Agent callers on an open project. */
export function registerRfMatchCapabilities(
  host: CapabilityHost,
  read: () => RfMatchReadState,
  isActive: () => boolean,
) {
  void isActive;
  function available(state = read()): true | string {
    const plugin = workbenchPluginAvailability(RF_MATCH_PLUGIN_ID);
    if (plugin !== true) return plugin;
    if (state.editingBlocked) return state.editingBlocked;
    if (state.sourceDraft !== null && state.sourceDraft !== undefined) {
      return 'Apply the Source edits before using RF Matching.';
    }
    if (!state.project) return 'Open a project before using RF Matching.';
    return true;
  }
  const scope = createPluginScope(
    host,
    manifest as PluginManifest,
    workbenchPluginLifecycle(RF_MATCH_PLUGIN_ID),
  );
  scope.register<MatchingAnalysisInput>({
    id: 'rf.analyzeMatching',
    owner: 'plugin',
    plugin: RF_MATCH_PLUGIN_ID,
    kind: 'query',
    description:
      'Evaluate a quasi-static lumped L/C matching network (up to 8 elements ordered from source toward load) against a single-port Touchstone S11 file or constant load reflection coefficient. Returns per-frequency before/after S11 in dB, phase, VSWR and the return-loss band around the minimum. Does not model component SRF/parasitics, PCB trace parasitics or EM coupling, and does not guarantee RF compliance.',
    inputSchema: MATCHING_ANALYSIS_INPUT_SCHEMA,
    available: () => available(),
    handler: (input, { expectedRevision, signal }) => {
      signal.throwIfAborted();
      const state = read();
      const gate = available(state);
      if (gate !== true) throw new Error(gate);
      if (
        expectedRevision !== undefined &&
        state.revision !== undefined &&
        expectedRevision !== String(state.revision)
      ) {
        throw new Error('The project changed. Run the matching analysis again.');
      }
      const result = analyzeMatchingNetwork(input);
      signal.throwIfAborted();
      return result;
    },
  });
  return () => scope.dispose();
}
