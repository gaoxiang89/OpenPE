import type { CapabilityHost } from '../../../api/capabilities';
import type { PluginManifest } from '../../../api/plugins';
import type { Project } from '../../../lib/project';
import {
  workbenchPluginAvailability,
  workbenchPluginLifecycle,
} from '../../../lib/workbench-plugins';
import { createPluginScope } from '../../runtime/capabilities';
import {
  reviewRfLayout,
  RF_REVIEW_INPUT_SCHEMA,
  RF_REVIEW_PLUGIN_ID,
  type RfReviewInput,
} from '../domain/review';
import manifest from '../manifest.json';

/** GUI and Agent review the same accepted PCB with identical user geometric budgets. */
export function registerRfReviewCapabilities(
  host: CapabilityHost,
  read: () => {
    project: Project | null;
    revision: number;
    sourceDraft: string | null;
    editingBlocked: string | null;
  },
  isActive: () => boolean,
) {
  function available(state = read()): true | string {
    const plugin = workbenchPluginAvailability(RF_REVIEW_PLUGIN_ID);
    if (plugin !== true) return plugin;
    if (state.editingBlocked) return state.editingBlocked;
    if (state.sourceDraft !== null) return 'Apply the Source edits before using RF Layout Review.';
    if (!state.project) return 'Open a project before using RF Layout Review.';
    if (!state.project.pcb) return 'This project has no PCB layout.';
    return isActive() || 'Activate this project before using RF Layout Review.';
  }
  const scope = createPluginScope(
    host,
    manifest as PluginManifest,
    workbenchPluginLifecycle(RF_REVIEW_PLUGIN_ID),
  );
  function checked(expectedRevision?: string) {
    const state = read();
    const gate = available(state);
    if (gate !== true) throw new Error(String(gate));
    if (expectedRevision !== undefined && expectedRevision !== String(state.revision))
      throw new Error('The project changed. Review the current layout again.');
    return state;
  }
  scope.register<RfReviewInput>({
    id: 'rf.reviewLayout',
    owner: 'plugin',
    plugin: RF_REVIEW_PLUGIN_ID,
    kind: 'query',
    description:
      'Review the accepted PCB against user-supplied RF geometric budgets: antenna keepout circle intrusions from tracks, vias, pads and saved zone fills, RF-to-aggressor track copper clearance, and RF track distance to reference-net stitching vias. Reference zone IDs must be ground reference copper zones on copper layers. Coverage is partial; results never establish characteristic impedance, antenna matching, RF performance, emissions or regulatory compliance. Read-only; no design edits or file writes.',
    inputSchema: RF_REVIEW_INPUT_SCHEMA,
    available: () => available(),
    handler: (input, { expectedRevision, signal }) => {
      signal.throwIfAborted();
      const state = checked(expectedRevision);
      const board = state.project?.pcb;
      if (!board) throw new Error('This project has no PCB layout.');
      const result = reviewRfLayout(board, input);
      signal.throwIfAborted();
      checked(String(state.revision));
      return { boardId: board.id, revision: state.revision, result };
    },
  });
  return () => scope.dispose();
}
