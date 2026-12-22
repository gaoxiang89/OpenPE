import type { CapabilityHost } from '../../../api/capabilities';
import type { PluginManifest } from '../../../api/plugins';
import type { Project } from '../../../lib/project';
import {
  workbenchPluginAvailability,
  workbenchPluginLifecycle,
} from '../../../lib/workbench-plugins';
import { createPluginScope } from '../../runtime/capabilities';
import {
  DDR_REVIEW_PLUGIN_ID,
  DDR_REVIEW_INPUT_SCHEMA,
  reviewDdrLayout,
  type DdrReviewInput,
} from '../domain/review';
import manifest from '../manifest.json';

export function registerDdrReviewCapabilities(
  host: CapabilityHost,
  read: () => {
    project: Project | null;
    revision: number;
    sourceDraft: string | null;
    editingBlocked: string | null;
  },
  isActive: () => boolean,
) {
  function available(state = read()) {
    const plugin = workbenchPluginAvailability(DDR_REVIEW_PLUGIN_ID);
    if (plugin !== true) return plugin;
    if (state.editingBlocked) return state.editingBlocked;
    if (state.sourceDraft !== null) return 'Apply the Source edits before using DDR Layout Review.';
    if (!state.project) return 'Open a project before using DDR Layout Review.';
    if (!isActive()) return 'Activate this project before using DDR Layout Review.';
    return !!state.project.pcb || 'This project has no PCB layout.';
  }
  const scope = createPluginScope(
    host,
    manifest as PluginManifest,
    workbenchPluginLifecycle(DDR_REVIEW_PLUGIN_ID),
  );
  function checked(expectedRevision?: string) {
    const state = read();
    const gate = available(state);
    if (gate !== true) throw new Error(String(gate));
    if (expectedRevision !== undefined && expectedRevision !== String(state.revision))
      throw new Error('The project changed. Review the current layout again.');
    return state;
  }
  scope.register<DdrReviewInput>({
    id: 'ddr.reviewLayout',
    owner: 'plugin',
    plugin: DDR_REVIEW_PLUGIN_ID,
    kind: 'query',
    description:
      'Review the accepted PCB with explicit DDR-style net groups (length spread), differential pairs (skew, track width and via count comparison) and optional reference copper zone IDs (saved fill coverage sampling). Returns geometric metrics, bounded findings, locating positions, coverage notes and notVerified limits. Coverage is always partial; does not establish timing closure, signal integrity, return-current continuity or JEDEC compliance. No native edits or file writes.',
    inputSchema: DDR_REVIEW_INPUT_SCHEMA,
    available: () => available(),
    handler: (input, { expectedRevision, signal }) => {
      signal.throwIfAborted();
      const state = checked(expectedRevision);
      const board = state.project?.pcb;
      if (!board) throw new Error('This project has no PCB layout.');
      const result = reviewDdrLayout(board, input);
      signal.throwIfAborted();
      checked(String(state.revision));
      return { boardId: board.id, revision: state.revision, result };
    },
  });
  return () => scope.dispose();
}
