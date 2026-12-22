'use client';
import { OperationNotice, operationMessage } from './OperationNotice';
import { registerPcbDesignCapability } from '../plugins/pe-layout-skill/renderer/capabilities';
import { registerRuntimePluginCapabilities } from '../plugins/runtime/client';
import PropertyDeleteButton from './PropertyDeleteButton';
import { NumberField } from './LayoutPropertyFields';
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ProjectCore } from '@/core/project-core';
import { scheduleSchematicMotion } from './schematicMotion';
import { prepareBoardSource, prepareSettledPosition } from './projectPreparation';
import { isCommandModifier } from '@/lib/command-modifier';
import PanelFindController, { type PanelFindHandle } from './PanelFindController';
import {
  resolveComponentHighlight,
  type ComponentHighlightOrigin,
  type ComponentMode,
  type ModelComponentFocus,
} from './component-highlight';
import type { CanvasMenuAction } from './CanvasContextMenu';
import { desktopChrome } from '@/lib/desktop-chrome';
import { createNativeProjectDirtyChecker } from '@/lib/native-project-dirty';
import { createBlankProject, DEFAULT_PROJECT_FILENAME } from '@/lib/create-blank-project';
import { modelCadFromProject, MODEL_CAD_EXTENSION } from '@/lib/model-cad';
import { readAssemblyArchive } from '@/lib/assembly-fcstd';
import { readBrowserAssembly, type BrowserAssembly } from './browser-assembly';
import { prepareModelCadObjects } from './model-cad-preparation';
import { createPCBDisplaySession, pcbCalculationPorts } from './pcbCommitFill';
import { preparePCBGeometry } from './pcbGeometryRuntime';
import { createCapabilityHost, type CapabilityActor } from '@/api/capabilities';
import { registerProjectCapabilities } from '@/core/register-project';
import {
  registerWorkbenchCapabilities,
  type WorkbenchCapabilityPorts,
} from '@/lib/workbench-capabilities';
import { registerProviderPluginCapabilities } from '@/lib/provider-plugin-capabilities';
import {
  registerModelCheckCapabilities,
  registerWorkbenchRuleCapabilities,
} from '@/lib/workbench-rule-capabilities';
import {
  registerLibraryCapabilities,
  type LibraryCapabilityPorts,
} from '@/lib/library-capabilities';
import {
  registerProjectFileCapabilities,
  type ProjectFileCapabilityPorts,
} from '@/lib/project-file-capabilities';
import type { AgentThermalContext } from '@/context/agent-thermal-context';
import ThermalField, { ThermalFieldMarkers } from '../plugins/layout-thermal/renderer/ThermalField';
import ThermalComponentHighlight from '../plugins/layout-thermal/renderer/ThermalComponentHighlight';
import {
  ComponentHighlightIcon,
  EditProjectIcon,
  GitIcon,
  GlobalLabelIcon,
  GroundIcon,
  NetLabelIcon,
  NoConnectIcon,
  SheetIcon,
  SymbolIcon,
  WireIcon,
} from './EditorIcons';
import ThermalLayoutResults, {
  type ThermalLayoutPresentation,
} from '../plugins/layout-thermal/renderer/ThermalLayoutResults';
import {
  AlertCircle,
  Blocks,
  ClipboardCheck,
  FolderPlus,
  FolderOpen,
  List,
  PencilRuler,
  Redo2,
  RotateCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react';
import { circuitFingerprint, labelShapes, fmt, type Circuit, type Point } from '@/lib/circuit';
import {
  requestSchematicAction,
  schematicAgentActions,
  type SchematicAgentAction,
} from './schematic-agent-actions';
import { guardButtonActivation } from './button-activation';
import { cachedAgentModel } from './ModelSelect';
import {
  hasSchematicHierarchy,
  maxSchematicPages,
  schematicSheetBlocks,
  schematicSheetPorts,
} from '@/lib/schematic-hierarchy';
import {
  SheetProperties,
  SchematicSheetPath,
  referenceSheetDetails,
  schematicPagePath,
  type SheetDetails,
  type SheetPropertiesDraft,
} from './SchematicSheets';
import { api } from '@/lib/bridge';
import { downloadBytes, downloadText, prepareProjectDownloads } from '@/lib/download';
import { projectExportFormats, type ProjectExportFormat } from '@/lib/export-formats';
import {
  getProjectPadPlacementRules,
  newSubsheetIdentity,
  projectComponentRuleDocument,
  projectComponentTags,
  projectPCBDesignRules,
  projectSchematicPages,
  projectSchematicFingerprint,
  projectSchematicSymbols,
} from '@/lib/kicad-project';
import {
  componentClearance,
  componentRuleParts,
  type ComponentRuleBounds,
} from '@/lib/component-rules';
import type {
  ComponentRuleTargetPicker,
  StartComponentRuleTargetPick,
} from './component-rule-target';
import { pcbFillRuleContext } from '@/lib/pcb-clearance-sources';
import WorkspaceLoading, { type LoadingStatus } from './WorkspaceLoading';
import LoadingSignal from './LoadingSignal';
import {
  importDocument,
  parseProject,
  serializeProject,
  projectNativeFiles,
  projectFilename,
  projectFromNativeFiles,
  findSchematic,
  replaceSchematic,
  type Project,
} from '@/lib/project';
import { applyProposal, type Operation } from '@/lib/proposals';
import { compareProjectFiles, restoreHistoryFile } from '@/lib/project-history';
import {
  selectedField,
  objectPosition,
  moveText,
  duplicateSelection,
  pasteSchematicSelection,
  removeSelection,
  transformSelection,
  prepareSchematicNoteProperties,
  saveLabel,
} from '@/lib/schematic-edit';
import Select from './Select';
import SidebarToggle from './SidebarToggle';
import PluginLogo from './PluginLogo';
import EditorDisplayDrawer from './EditorDisplayDrawer';
import useEditorSidebarSections from './useEditorSidebarSections';
import SchematicSelectionFilters from './SchematicSelectionFilters';
import Canvas, {
  type Tool,
  type CanvasViewport,
  type SchematicMoveRequest,
  type SchematicNavigationRequest,
} from './Canvas';
import CanvasCoordinates, { createCanvasCoordinates } from './CanvasCoordinates';
import ModelSketchCoordinates, { createModelSketchCoordinates } from './ModelSketchCoordinates';
import type { Agent } from './Chat';
import ConversationSession from './ConversationSession';
import {
  createSession,
  openNewSession,
  renameSession,
  sessionTitle,
  updateSession,
  type SessionAction,
  type SessionState,
  type ChatSession,
} from '@/lib/chat-sessions';
import { agentCapabilitiesForHost, type ReasoningEffort } from '@/lib/chat-stream';
import { locateAgentChange, type ChangeTarget } from '@/lib/agent-design-change';
import PartIdentity from './PartIdentity';
import AppHeader from './AppHeader';
import NavigationButton from './NavigationButton';
import DesktopUpdateButton from './DesktopUpdateButton';
import EditorViewSwitch, { editorViewLabels, type EditorView } from './EditorViewSwitch';
import { paintLoading } from '@/lib/paint-loading';
import RevealButton from './RevealButton';
import EditorStatusBar from './EditorStatusBar';
import CanvasModeSwitch, { useCanvasModes } from './CanvasModeSwitch';
import { bindToolbarWheel } from './toolbar-scroll';
import RuleStatus from './RuleStatus';
import type { LayoutAnalysisTerminal } from './LayoutEditor';
const loadLayoutEditor = () => import('./LayoutEditor');
const LayoutEditor = lazy(loadLayoutEditor);
import type { PCB3DViewState } from './PCBModelPreview';
import {
  applyAssemblyRuleSeverities,
  modelCheckObservation,
  type ModelCheckIssue,
  type ModelCheckFocus,
  type ModelCheckReport,
} from './model-checks';
import type { RuleCheckKind } from './RuleCheckPanel';
import type { RuleSettingsDraft, RuleTab } from './RuleSettings';
const PCBModelPreview = lazy(() => import('./PCBModelPreview'));
import { type PCB, type Footprint } from '@/lib/pcb';
import { findPCBGraphic } from '@/lib/pcb-layout';
import { PCBProjectSync, type LayoutSyncStatus, type SyncedProject } from '@/lib/pcb-project-sync';
import { loadLibraryFootprint, prepareSchematicPackage } from '@/lib/library-package';
import { attachOnlineFootprint } from '@/lib/library-project-assets';
import type { FootprintSource } from '@/lib/pcb-sync';
import SchematicLayers from './SchematicLayers';
import SchematicVisualization, { useSchematicNetVisibility } from './SchematicVisualization';
import { PULSIM_TAG, simulationTags, tagMemberIds } from '@/lib/component-tags';
import { ComponentTagProvider } from './TagVisualization';
import { LayoutTagAnalysisProvider } from './LayoutTagAnalysis';
import type { LayoutParasiticsMode } from '../plugins/layout-parasitics/renderer/LayoutParasiticsPanel';
import { schematicOutlineIds, visibleSchematicIds } from '@/lib/schematic-view';
import {
  defaultSchematicSelectionFilters,
  selectableSchematicIds,
  selectableSchematicOutlineIds,
} from '@/lib/schematic-selection-filters';
import GridDensityControl, { editorGridSettings, type GridView } from './GridDensityControl';
import AgentPicker from './AgentPicker';
import Home from './Home';
import { useExampleList } from './useExampleList';
import { homeExampleCatalog, type HomeExampleId as ExampleId } from '@/lib/home-examples';
import { hasOpenOverlay } from './Dialog';
import DeferredDialog from './DeferredDialog';
import type { ComponentDrawingHandle } from './ComponentDrawingEditor';
import { drawingModes, drawingTabForView, type DrawingTab } from './component-drawing-modes';
import { defaultDrawingPresentation } from './component-drawing-presentation';
import DesktopTitlebar, {
  titlebarMenuOptions,
  runTitlebarMenuAction,
  type EditTarget,
  type TitlebarMenu,
} from './DesktopTitlebar';
import {
  dispatchEditKey,
  runTextEdit,
  textEditTarget,
  visibleEditTarget,
  writableText,
} from './edit-commands';
import WorkspaceDivider from './WorkspaceDivider';
import type { useAppearance } from './AppearanceSettings';
import PartsList from './PartsList';
import PropertiesEmptyState, { propertyHints } from './PropertiesEmptyState';
import ConfirmationDialog, { type ConfirmationKind } from './ConfirmationDialog';
import RenameDialog from './RenameDialog';
import type { FootprintDetail } from './LibraryChooser';
import PartProperties from './PartProperties';
import FootprintModels, { UnassignedModelField } from './FootprintModels';
import FieldProperties from './FieldProperties';
import InspectorResize, { editorDockResizeBounds, type InspectorSize } from './InspectorResize';
import BottomPanelResize from './BottomPanelResize';
import type { ProbeTarget } from '@/plugins/spice-simulation/domain/spice';
import SchematicNoteProperties, {
  type SchematicNoteDraft,
  type SchematicNoteTarget,
} from './SchematicNoteProperties';
import { validateAnnotations, type AgentAnnotation } from '@/lib/agent-annotations';
import { captureAgentPresentation } from '@/context/agent-presentation';
import { agentSource, type AgentWorkspaceContext } from '@/context/agent-workspace-context';
import { resolveDesignTargets } from '@/context/agent-reference-context';
import type { DesignReference } from '@/lib/agent-references';
import { captureAgentPadPlacementRules } from '@/context/agent-pad-placement-context';
import {
  agentProject,
  agentWorkspaceProject,
  assertAgentHistoryRestoreSafe,
  assertAgentSourceDraftSafe,
} from '@/lib/agent-project-access';
import type { AgentSimulationContext } from '@/context/agent-simulation-context';
import {
  LAYOUT_PARASITICS_PLUGIN_ID,
  EMC_PLUGIN_ID,
  POWER_INTEGRITY_PLUGIN_ID,
  POWER_SIMULATION_PLUGIN_ID,
  SPICE_PLUGIN_ID,
  THERMAL_PLUGIN_ID,
} from '../plugins/catalog.mjs';
import { useWorkbenchPlugins, registerWorkbenchPluginCapabilities } from '@/lib/workbench-plugins';
import { registerLayoutParasiticsCapability } from '../plugins/layout-parasitics/renderer/capabilities';
import { registerEmcCapabilities } from '../plugins/emc-analysis/renderer/capabilities';
import { registerRfReviewCapabilities } from '../plugins/rf-review/renderer/capabilities';
import { registerDdrReviewCapabilities } from '../plugins/ddr-review/renderer/capabilities';
import { registerRfMatchCapabilities } from '../plugins/rf-match/renderer/capabilities';
import { registerGeneralAnalogCapabilities } from '../plugins/spice-simulation/renderer/general-analog-capabilities';
import {
  registerPowerIntegrityCapability,
  type PowerIntegrityResponse,
} from '../plugins/power-integrity/renderer/capabilities';
import type {
  PowerIntegrityInput,
  PowerIntegrityResult,
} from '../plugins/power-integrity/domain/dc';
import type {
  SpiceImportCatalog,
  SpiceImportedInputs,
  SpiceImportSelection,
} from '../plugins/power-integrity/domain/spice-import';
import { schematicPolylines, schematicTextBoxes, schematicTexts } from '@/lib/schematic-text';
import { createLibraryPart, displayPartValue, onlineFootprintLibrary, partFields, partFootprint } from '@/lib/library';
import { preparePartGeometry, preparePartProperties } from '@/lib/part-properties';
import { child, children, val, type SExpr } from '@/lib/sexpr';
import ProjectNavigation, {
  type ProjectNavigationItem,
  type ProjectFileAction,
  type ProjectAction,
} from './ProjectNavigation';
import { emptyWorkspaceProjects } from './WorkspacePresentation';
import {
  selectAgentProvider,
  type AgentPreferences,
  type DeepSeekReasoningPreference,
  type DocumentState,
} from '@/lib/workspace-state';
import { useProjectDirectory } from './useProjectDirectory';
import { isCloseSnapshotUnsaved, type CloseChoice, type CloseSnapshot } from '@/lib/workspace-close';
import type { DocumentController, DocumentUpdate } from './DesktopWorkspace';
import {
  pcbDesignRuleLimitKeys,
  type AssemblyRuleSeverities,
  type PCBDesignRuleConfig,
  type RuleCheckFocus,
  type RuleCheckIssue,
  type RuleCheckResult,
  type RuleSeveritySettings,
  type SchematicRuleSeverities,
} from '@/lib/design-rule-checks';

const SourceEditor = lazy(() => import('./SourceEditor'));
const SimulationDialog = lazy(
  () => import('../plugins/spice-simulation/renderer/SimulationDialog'),
);
const PowerSimulation = lazy(() => import('../plugins/power-simulation/renderer/PowerSimulation'));
const ThermalSimulation = lazy(
  () => import('../plugins/layout-thermal/renderer/ThermalSimulation'),
);
const LayoutParasiticsPanel = lazy(
  () => import('../plugins/layout-parasitics/renderer/LayoutParasiticsPanel'),
);
const noParasiticsTerminals: readonly LayoutAnalysisTerminal[] = [];
const EmcAnalysisPanel = lazy(() => import('../plugins/emc-analysis/renderer/EmcAnalysisPanel'));
const PowerIntegrityPanel = lazy(
  () => import('../plugins/power-integrity/renderer/PowerIntegrityPanel'),
);
const RuleCheckPanel = lazy(() => import('./RuleCheckPanel'));
const RuleSettings = lazy(() => import('./RuleSettings'));
const LibraryChooser = lazy(() => import('./LibraryChooser'));
const ComponentDrawingEditor = lazy(() => import('./ComponentDrawingEditor'));
const ProjectHistoryView = lazy(() => import('./ProjectHistoryView'));
const PluginsPage = lazy(() => import('./PluginsPage'));
const SettingsDialog = lazy(() => import('./SettingsDialog'));
const AboutDialog = lazy(() => import('./AboutDialog'));
const SchematicCanvas = memo(Canvas);
const RetainedLayoutEditor = memo(LayoutEditor);
const RetainedModelPreview = memo(PCBModelPreview);
const RetainedSourceEditor = memo(SourceEditor);
const RetainedProjectHistory = memo(
  ProjectHistoryView,
  (previous, next) => !previous.visible && !next.visible,
);
const emptySelection: string[] = [];
const emptyAnnotations: AgentAnnotation[] = [];

type StoredRuleReport = {
  result: RuleCheckResult;
  basis: string;
};

type RuleTargetPickSession = {
  view: EditorView;
  documentId: string;
  revision: number;
  picker: ComponentRuleTargetPicker;
};

// Synchronous editor actions read the latest committed workbench state without
// changing their prop identity on unrelated conversation/status updates. Async
// annotation/viewport callbacks remain explicitly bound to their origin below.
function useEditorAction<Args extends unknown[], Result>(action: (...args: Args) => Result) {
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}

const electricalMarkers = [
  { value: 'label', label: 'Net label', icon: <NetLabelIcon size={16} aria-hidden /> },
  { value: 'global-label', label: 'Global label', icon: <GlobalLabelIcon size={16} aria-hidden /> },
  {
    value: 'no-connect',
    label: 'No-connect marker',
    icon: <NoConnectIcon size={16} aria-hidden />,
  },
];

const RetainedSchematicToolbar = memo(
  function RetainedSchematicToolbar({ children }: { visible: boolean; children: () => ReactNode }) {
    return children();
  },
  // The first hidden render deactivates menus. Later hidden design updates do
  // not build toolbar JSX; revealing always receives current props/actions.
  (previous, next) => !previous.visible && !next.visible,
);
type Modal =
  | 'power'
  | 'library'
  | 'settings'
  | 'agent-settings'
  | 'rules'
  | 'about'
  | 'parts'
  | 'history'
  | 'drawing'
  | null;
type DrawingTransition = 'opening' | 'closing';
type Confirmation = {
  kind: ConfirmationKind;
  documentTitle?: string;
  action: (saveFirst?: boolean) => void | Promise<void>;
};
function matchesAssemblyReport(report: ModelCheckReport, project: Project | null) {
  return (
    report.board === project?.pcb &&
    report.schematic === projectSchematicSymbols(project) &&
    report.modelCad === (project.extensions[MODEL_CAD_EXTENSION] ?? null)
  );
}

function ToolButton({
  label,
  hint = label,
  active,
  disabled,
  opensDialog = false,
  buttonRef,
  onKeyDown,
  onKeyUp,
  onPointerDown,
  onClick,
  children,
}: {
  label: string;
  hint?: string;
  active?: boolean;
  disabled?: boolean;
  opensDialog?: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
  onKeyUp?: React.KeyboardEventHandler<HTMLButtonElement>;
  onPointerDown?: React.PointerEventHandler<HTMLButtonElement>;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`tool-button${active ? ' active' : ''}`}
      aria-label={label}
      title={hint}
      aria-pressed={opensDialog ? undefined : active}
      aria-haspopup={opensDialog ? 'dialog' : undefined}
      aria-expanded={opensDialog ? active : undefined}
      disabled={disabled}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export default function Workbench({
  documentId,
  active,
  initialState: providedInitialState,
  getInitialState,
  getInitialProject,
  initialBrowserAssembly,
  fileId,
  initiallyDirty,
  initialNotice,
  projects = emptyWorkspaceProjects,
  getProjects,
  onSelectProject,
  onNewProjectSession,
  projectClosing,
  onProjectSessionAction,
  onSelectFile,
  onSelectExample,
  onAddProject,
  onCloseProject,
  onProjectAction,
  onDocumentChange,
  registerController,
  preferences,
  agents,
  detecting,
  agentError,
  detectAgents,
  setPreferences,
  appearanceSettings,
  startupError,
  draftStatus,
  rawMode = false,
  onEnterRawMode,
}: {
  documentId: string;
  active: boolean;
  initialState?: DocumentState;
  getInitialState?: (id: string) => DocumentState | undefined;
  getInitialProject?: (id: string, source: string) => Project | undefined;
  initialBrowserAssembly?: BrowserAssembly;
  fileId?: string;
  initiallyDirty: boolean;
  initialNotice?: string;
  projects?: readonly ProjectNavigationItem[];
  getProjects?: () => ProjectNavigationItem[];
  onSelectProject: (id: string, sessionId?: string) => void;
  onNewProjectSession: (id: string) => boolean;
  projectClosing: boolean;
  onProjectSessionAction: (projectId: string, sessionId: string, action: SessionAction) => void;
  onSelectFile: (fileId: string) => void;
  onSelectExample: (key: string) => boolean;
  onAddProject: (
    project: Project | (() => Promise<Project>),
    name: string,
    dirty: boolean,
    brief?: string,
    fileId?: string,
    notice?: string,
    openKey?: string,
    reportOpening?: (status: LoadingStatus) => void,
    browserAssembly?: BrowserAssembly,
  ) => Promise<void>;
  onCloseProject: (id: string) => Promise<boolean>;
  onProjectAction: (id: string, action: ProjectAction) => void;
  onDocumentChange: (id: string, state: DocumentUpdate) => void;
  registerController: (id: string, controller: DocumentController | null) => void;
  preferences: AgentPreferences;
  agents: Agent[];
  detecting: boolean;
  agentError: string;
  detectAgents: () => Promise<void>;
  setPreferences: React.Dispatch<React.SetStateAction<AgentPreferences>>;
  appearanceSettings: ReturnType<typeof useAppearance>;
  startupError: string;
  draftStatus?: string;
  rawMode?: boolean;
  onEnterRawMode?: () => Promise<void>;
}) {
  // Workspace supplies a stable accessor so recovery reports do not become
  // render props or retain a second initial conversation/source snapshot.
  const initialState = getInitialState?.(documentId) ?? providedInitialState;
  const prepareProject = useRef<(next: Project, previous: Project | null, retainSchematicPCB: boolean) => Project>(
    (next) => next,
  );
  const [pcbDisplay] = useState(createPCBDisplaySession);
  useEffect(() => {
    void preparePCBGeometry();
  }, []);
  useLayoutEffect(() => pcbDisplay.dispose, [pcbDisplay, active, documentId]);
  const [core] = useState(() => {
    const next = new ProjectCore(
      initialState
        ? (getInitialProject?.(documentId, initialState.source) ??
            importDocument(initialState.source))
        : null,
      {
        draft: initialState?.sourceDraft,
        nativeEntryName: initialState ? projectFilename(initialState.filename) : undefined,
        ...pcbCalculationPorts,
        scheduleBoardSource: (advance, signal, positioning) =>
          prepareBoardSource(
            advance,
            signal,
            positioning && (() => pcbDisplay.position(positioning, signal)),
          ),
        prepare: (next, previous, retainPCB) => prepareProject.current(next, previous, retainPCB),
      },
    );
    if (initialState?.saveBaseline !== undefined)
      next.recordSaveBaseline(importDocument(initialState.saveBaseline));
    else if (initialState && !initiallyDirty) next.recordSaveBaseline();
    return next;
  });
  const coreSnapshot = useSyncExternalStore(
    useCallback((listener) => core.subscribe(listener), [core]),
    () => core.getSnapshot(),
    () => core.getSnapshot(),
  );
  const { project, sourceDraft, sourceError } = coreSnapshot;
  const [renameTarget, setRenameTarget] = useState<
    { kind: 'project'; name: string } | { kind: 'conversation'; id: string; name: string } | null
  >(null);
  const modelCad = useMemo(
    () => (project ? modelCadFromProject(project) : null),
    [project?.extensions[MODEL_CAD_EXTENSION]],
  );
  const [capabilityHost] = useState(() =>
    createCapabilityHost({ revision: () => String(core.getSnapshot().revision) }),
  );
  const resourcePorts = useRef<LibraryCapabilityPorts>({});
  const projectFilePorts = useRef<ProjectFileCapabilityPorts>(null!);
  const listedExampleIds = useRef(new Set(homeExampleCatalog.map((entry) => entry.id)));
  const originRef = useRef({ active, fileId });
  originRef.current = { active, fileId };
  const [schematicFileId, setSchematicFileId] = useState<string | null>(null);
  const pages = useMemo(() => (project ? projectSchematicPages(project) : []), [project]);
  const sheetDetails = useMemo(() => referenceSheetDetails(pages), [pages]);
  const doc =
    pages.find(({ circuit }) => circuit.id === schematicFileId)?.circuit ??
    project?.schematic ??
    null;
  const boardSchematic = project ? projectSchematicSymbols(project) : null;
  const reservedReferences = useMemo(
    () => pages.flatMap(({ circuit }) => (circuit.id === doc?.id ? [] : circuit.parts.map(({ ref }) => ref))),
    [pages, doc?.id],
  );
  useEffect(() => {
    if (schematicFileId && doc?.id !== schematicFileId) setSchematicFileId(null);
  }, [schematicFileId, doc?.id]);
  const current = useRef<Circuit | null>(doc);
  current.current = doc;
  const schematicComposing = useRef(false);
  const editComposing = useRef(false);
  const propertiesPending = useRef(false);
  const notePropertiesDrafts = useRef(new Map<string, SchematicNoteDraft>());
  const sheetPropertiesDrafts = useRef(new Map<string, SheetPropertiesDraft>());
  const onPropertiesPendingChange = useCallback((pending: boolean) => {
    propertiesPending.current = pending;
  }, []);
  const projectRef = useRef(project);
  projectRef.current = project;
  const source = coreSnapshot.source;
  const sourceDraftRef = useRef(sourceDraft);
  sourceDraftRef.current = sourceDraft;
  const sourcePending = sourceDraft !== null && sourceDraft !== source;
  const [selectedSourceFile, setSelectedSourceFile] = useState('');
  const [datasheetReader, setDatasheetReader] = useState<
    typeof import('@/lib/example-datasheets') | null
  >(null);
  const [screen, setScreen] = useState<'home' | 'workspace' | 'plugins'>(
    initialState ? 'workspace' : 'home',
  );
  const openingProject = useRef(false);
  const [projectOpeningStatus, setProjectOpeningStatus] = useState<
    LoadingStatus | 'choosing' | null
  >(null);
  const projectOpening = projectOpeningStatus !== null;
  const exampleList = useExampleList(active, screen);
  const beforePlugins = useRef<'home' | 'workspace'>(initialState ? 'workspace' : 'home');
  const [homeBrief, setHomeBrief] = useState('');
  function openPlugins() {
    cancelPendingNavigation();
    if (screen !== 'plugins') beforePlugins.current = screen;
    setModal(null);
    setScreen('plugins');
  }
  const documentKey = documentId;
  const contextActive = useRef(active);
  contextActive.current = active;
  const [canvasSelection, setSchematicSelection] = useState<string[]>(emptySelection);
  const sheetBlocks = useMemo(() => (doc ? schematicSheetBlocks(doc) : []), [doc]);
  const sheetPinOwners = useMemo(
    () => new Map(sheetBlocks.flatMap((block) => block.pins.map((pin) => [pin.id, block.id] as const))),
    [sheetBlocks],
  );
  const outlineIds = useMemo(() => schematicOutlineIds(doc?.original), [doc?.original]);
  const sheetPortIds = useMemo(
    () => new Set(doc ? schematicSheetPorts(doc).map(({ id }) => id) : []),
    [doc],
  );
  // Outline, pin and port picks are tracked by the canvas. Ordinary selection
  // commands and scoped observations use the supported object types.
  const selection = useMemo(() => {
    const regular = canvasSelection.filter(
      (id) => !outlineIds.has(id) && !sheetPinOwners.has(id) && !sheetPortIds.has(id),
    );
    if (regular.length === canvasSelection.length) return canvasSelection;
    return regular.length ? regular : emptySelection;
  }, [canvasSelection, outlineIds, sheetPinOwners, sheetPortIds]);
  const selectedSheetBlock = sheetBlocks.some(({ id }) => selection.includes(id));
  const setCanvasSelection = useCallback((next: string[] | ((current: string[]) => string[])) => {
    if (!current.current) return;
    setSchematicSelection((previous) => {
      const value = typeof next === 'function' ? next(previous) : next;
      return value === previous ||
        (value.length === previous.length && value.every((item, index) => item === previous[index]))
        ? previous
        : value;
    });
  }, []);
  const [inspectedPartId, setInspectedPartId] = useState<string | null>(null);
  const [explicitPropertiesId, setExplicitPropertiesId] = useState<string | null>(null);
  const [propertiesDismissed, setPropertiesDismissed] = useState(false);
  const canvasModes = useCanvasModes();
  const { annotating, setAnnotating } = canvasModes;
  const [schematicTool, setSchematicTool] = useState<Exclude<Tool, 'annotate'>>('select');
  const tool: Tool = annotating ? 'annotate' : schematicTool;
  const setTool = useCallback((next: Tool) => {
    setAnnotating(next === 'annotate');
    setSchematicTool(next === 'annotate' ? 'select' : next);
  }, [setAnnotating]);
  useEffect(() => {
    if (annotating) setSchematicTool('select');
  }, [annotating]);
  const [modelMode, setModelMode] = useState('Interaction mode');
  const moveRequestSequence = useRef(0);
  const [schematicMoveMode, setSchematicMoveMode] = useState<'move' | 'drag' | null>(null);
  const [schematicMoveRequest, setSchematicMoveRequest] = useState<SchematicMoveRequest | null>(
    null,
  );
  const navigationRequestSequence = useRef(0);
  const [schematicNavigationRequest, setSchematicNavigationRequest] = useState<
    (SchematicNavigationRequest & { revision: number }) | null
  >(null);
  useEffect(() => {
    setSchematicMoveRequest((request) => (request?.schematicId === doc?.id ? request : null));
  }, [doc?.id]);
  const setSelection = useCallback(
    (next: string[] | ((current: string[]) => string[])) => {
      setPropertiesDismissed(false);
      setInspectedPartId(null);
      setExplicitPropertiesId(null);
      setCanvasSelection(next);
    },
    [setCanvasSelection],
  );
  const activeSelection = canvasSelection.at(-1) || null;
  const activePinOwner =
    canvasSelection.length === 1 && activeSelection ? sheetPinOwners.get(activeSelection) : undefined;
  const selectedSheetPort = canvasSelection.some((id) => sheetPortIds.has(id));
  const selected = inspectedPartId || selectedField(activeSelection)?.id || activeSelection;
  const setSelected = useCallback(
    (id: string | null) => setSelection(id ? [id] : emptySelection),
    [setSelection],
  );
  const [clipboard, setClipboard] = useState<{ doc: Circuit; ids: string[] } | null>(null);
  const [probe, setProbe] = useState<ProbeTarget | null>(null);
  const [schematicAnalysis, setSchematicAnalysis] = useState<'spice' | 'power' | null>(null);
  const simulationEnabled = schematicAnalysis === 'spice';
  const workbenchPlugins = useWorkbenchPlugins();
  const spiceAvailable =
    !!workbenchPlugins.catalog?.plugins.some(
      (plugin) => plugin.id === SPICE_PLUGIN_ID && plugin.installed && plugin.enabled,
    );
  const powerSimulationAvailable = !!workbenchPlugins.catalog?.plugins.some(
    (plugin) => plugin.id === POWER_SIMULATION_PLUGIN_ID && plugin.installed && plugin.enabled,
  );
  const thermalAvailable = !!workbenchPlugins.catalog?.plugins.some(
    (plugin) => plugin.id === THERMAL_PLUGIN_ID && plugin.installed && plugin.enabled,
  );
  const parasiticsAvailable = !!workbenchPlugins.catalog?.plugins.some(
    (plugin) => plugin.id === LAYOUT_PARASITICS_PLUGIN_ID && plugin.installed && plugin.enabled,
  );
  const emcAvailable = !!workbenchPlugins.catalog?.plugins.some(
    (plugin) => plugin.id === EMC_PLUGIN_ID && plugin.installed && plugin.enabled,
  );
  const powerIntegrityAvailable = !!workbenchPlugins.catalog?.plugins.some(
    (plugin) => plugin.id === POWER_INTEGRITY_PLUGIN_ID && plugin.installed && plugin.enabled,
  );
  const [layoutAnalysis, setLayoutAnalysis] = useState<
    'thermal' | 'parasitics' | 'emc' | 'power-integrity' | null
  >(null);
  const emcButton = useRef<HTMLButtonElement>(null);
  const powerIntegrityButton = useRef<HTMLButtonElement>(null);
  const [powerIntegrityOpened, setPowerIntegrityOpened] = useState(false);
  const powerIntegrityRun = useRef<(PowerIntegrityResponse & { board: PCB }) | null>(null);
  const [powerIntegrityOverlay, setPowerIntegrityOverlay] = useState(powerIntegrityRun.current);
  const cancelPowerIntegrityRun = useRef<(() => void) | null>(null);
  const emcLocateRef = useRef<((objectId: string) => boolean) | null>(null);
  const [emcSelectedNetId, setEmcSelectedNetId] = useState<string>();
  const thermalEnabled = layoutAnalysis === 'thermal';
  const parasiticsButton = useRef<HTMLButtonElement>(null);
  const layoutParasiticsSelection = useRef<(() => { board: PCB; netId: string } | null) | null>(
    null,
  );
  const layoutParasiticsImportBlock = useRef<(() => string | undefined) | null>(null);
  const layoutChangeBlock = useRef<(() => string | undefined) | null>(null);
  const assemblyChangeBlock = useRef<(() => string | undefined) | null>(null);
  const closeThermal = useCallback(
    () => setLayoutAnalysis((current) => (current === 'thermal' ? null : current)),
    [],
  );
  const [thermalOpened, setThermalOpened] = useState(false);
  const [thermalPresentation, setThermalPresentation] = useState<ThermalLayoutPresentation | null>(
    null,
  );
  const [thermalSelectedFootprint, setThermalSelectedFootprint] = useState<Footprint | null>(null);
  const [layoutAnalysisPanelTarget, setLayoutAnalysisPanelTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const layoutAnalysisPanelMount = useMemo(
    () => <div style={{ display: 'contents' }} ref={setLayoutAnalysisPanelTarget} />,
    [],
  );
  const thermalAgentContext = useRef<((includeResult?: boolean) => AgentThermalContext) | null>(
    null,
  );
  const thermalLocateRef = useRef<((footprintId: string) => boolean) | null>(null);
  useEffect(() => {
    if (!thermalAvailable) closeThermal();
  }, [thermalAvailable, closeThermal]);
  useEffect(() => {
    if (spiceAvailable) return;
    setSchematicAnalysis((current) => current === 'spice' ? null : current);
    setWaveformRequested(false);
    setProbe(null);
  }, [spiceAvailable]);
  // Keep simulation state resident after first use without preparing a netlist on startup.
  const [simulationOpened, setSimulationOpened] = useState(false);
  const [powerSimulationOpened, setPowerSimulationOpened] = useState(false);
  const [powerWaveforms, setPowerWaveforms] = useState(false);
  useEffect(() => {
    if (powerSimulationAvailable) return;
    setSchematicAnalysis((current) => current === 'power' ? null : current);
    setPowerSimulationOpened(false);
    setPowerWaveforms(false);
  }, [powerSimulationAvailable]);
  const simulationAgentContext = useRef<
    ((includeResult?: boolean) => AgentSimulationContext) | null
  >(null);
  const [powerTarget, setPowerTarget] = useState<HTMLDivElement | null>(null);
  useEffect(() => { if (powerTarget) setPowerSimulationOpened(true); }, [powerTarget]);
  const simulationSettingsHost = useRef<HTMLDivElement>(null);
  const waveformHost = useRef<HTMLDivElement>(null);
  const [waveformRequested, setWaveformRequested] = useState(false);
  const simulationProject = spiceAvailable && simulationOpened ? project : null;
  const [placement, setPlacement] = useState<{
    symbol: SExpr;
    unit: number;
    package?: { project: Project; footprint: string; nativeFiles?: Project['nativeFiles'] };
  }>();
  const [modal, setModal] = useState<Modal>(null);
  const drawingOpen = modal === 'drawing';
  const [drawingPending, setDrawingPending] = useState(false);
  const [drawingSavedRevision, setDrawingSavedRevision] = useState<string>();
  const preparingDrawingSave = useRef(false);
  const [drawingTab, setDrawingTab] = useState<DrawingTab>('symbol');
  const [drawingTransition, setDrawingTransition] = useState<DrawingTransition | null>(null);
  const drawingPanelId = useId();
  const drawingEditor = useRef<ComponentDrawingHandle>(null);
  const drawingPresentation = useRef(defaultDrawingPresentation);
  const drawingHost = useRef<HTMLDivElement>(null);
  const drawingTrigger = useRef<HTMLButtonElement>(null);
  const projectEditorVisible = !drawingOpen || drawingTransition !== null;
  const workspaceElement = useRef<HTMLDivElement>(null);
  const panelFindControl = useRef<PanelFindHandle | null>(null);
  const openPanelFind = useCallback(() => panelFindControl.current?.open(), []);
  const [canvasFocus, setCanvasFocus] = useState<
    | (RuleCheckFocus & {
        kind: 'erc' | 'drc';
        revision: number;
        sheetId?: string;
        sessionId?: string;
        netId?: string;
        report?: (text?: string) => void;
        selectOnOpen?: boolean;
      })
    | null
  >(null);
  const [modelComponentFocus, setModelComponentFocus] = useState<
    (ModelComponentFocus & { revision: number; sessionId?: string }) | null
  >(null);
  useEffect(() => {
    if (active && screen === 'workspace') return;
    setCanvasFocus(null);
    setModelComponentFocus(null);
  }, [active, screen]);
  const propertiesInspector = useRef<HTMLElement>(null);
  const propertiesDock = useRef<HTMLDivElement>(null);
  const [propertiesFocusRequest, setPropertiesFocusRequest] = useState<{
    schematicId: string;
    objectId: string;
  } | null>(null);
  const [planarSidebarSize, setPlanarSidebarSize] = useState<InspectorSize>({});
  const [assemblySidebarSize, setAssemblySidebarSize] = useState<InspectorSize>({});
  const planarSidebarSizing = useMemo(
    () => ({ size: planarSidebarSize, onResize: setPlanarSidebarSize }),
    [planarSidebarSize],
  );
  const assemblySidebarSizing = useMemo(
    () => ({ size: assemblySidebarSize, onResize: setAssemblySidebarSize }),
    [assemblySidebarSize],
  );
  const [partsSize, setPartsSize] = useState<InspectorSize>({});
  const [schematicSections, setSchematicSectionOpen] = useEditorSidebarSections(
    simulationEnabled ? SPICE_PLUGIN_ID : schematicAnalysis === 'power' ? POWER_SIMULATION_PLUGIN_ID : null,
  );
  const [selectionFilters, setSelectionFilters] = useState(defaultSchematicSelectionFilters);
  const [hasNativeTitlebar, setHasNativeTitlebar] = useState(true);
  useEffect(() => {
    setHasNativeTitlebar(desktopChrome(window.openpe) !== null);
  }, []);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  useEffect(() => {
    if (!modal && !confirmation) return;
    setCanvasFocus(null);
    setModelComponentFocus(null);
  }, [modal, confirmation]);
  const confirmationRef = useRef(confirmation);
  confirmationRef.current = confirmation;
  const [pendingConfirmationAction, setPendingConfirmationAction] = useState<CloseChoice | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const nativeFileBusy = useRef(false);
  const [savingProject, setSavingProject] = useState(false);
  const browserAssembly = useRef<BrowserAssembly | null>(initialBrowserAssembly ?? null);
  const confirmBusyRef = useRef(false);
  const [view, setView] = useState<EditorView>(sourceDraft !== null ? 'source' : 'canvas');
  const [editorLoading, setEditorLoading] = useState<LoadingStatus | null>(null);
  const canShowParasitics =
    active &&
    screen === 'workspace' &&
    view === 'layout' &&
    parasiticsAvailable &&
    !sourcePending &&
    !coreSnapshot.editingBlocked &&
    Boolean(project?.pcb);
  useEffect(() => {
    if (!canShowParasitics)
      setLayoutAnalysis((current) => (current === 'parasitics' ? null : current));
  }, [canShowParasitics]);
  const canShowEmc =
    active &&
    screen === 'workspace' &&
    view === 'layout' &&
    emcAvailable &&
    !sourcePending &&
    !coreSnapshot.editingBlocked &&
    Boolean(project?.pcb);
  useEffect(() => {
    if (!canShowEmc) setLayoutAnalysis((current) => (current === 'emc' ? null : current));
  }, [canShowEmc]);
  const canShowPowerIntegrity =
    active &&
    screen === 'workspace' &&
    view === 'layout' &&
    powerIntegrityAvailable &&
    sourceDraft === null &&
    !coreSnapshot.editingBlocked &&
    Boolean(project?.pcb);
  useEffect(() => {
    if (!canShowPowerIntegrity)
      setLayoutAnalysis((current) => (current === 'power-integrity' ? null : current));
    if (!active) cancelPowerIntegrityRun.current?.();
    if (!powerIntegrityAvailable) {
      setPowerIntegrityOpened(false);
      powerIntegrityRun.current = null;
      setPowerIntegrityOverlay(null);
    }
  }, [active, canShowPowerIntegrity, powerIntegrityAvailable]);
  // Source stays mounted after first use, retaining its text history across views.
  const [sourceOpened, setSourceOpened] = useState(sourceDraft !== null);
  const [gitOpened, setGitOpened] = useState(false);
  const [gitDestination, setGitDestination] = useState(0);
  const sourceVisible = active && screen === 'workspace' && view === 'source' && !drawingOpen;
  const retainedNativeSource = useRef<ReturnType<ProjectCore['getNativeFiles']>>({
    entry: '',
    files: [],
  });
  const nativeSource = useMemo(() => {
    if (!project) return { entry: '', files: [] };
    if (sourceVisible || sourceDraft !== null) return core.getNativeFiles();
    // Hidden editors keep their presentation snapshot. Reveal reads the current
    // Core synchronously, before CodeMirror's layout-effect synchronization.
    return retainedNativeSource.current;
  }, [core, project, sourceDraft, sourceVisible]);
  useLayoutEffect(() => {
    // An abandoned render cannot publish an uncommitted Source baseline.
    retainedNativeSource.current = nativeSource;
  }, [nativeSource]);
  const sourceFileFrom = (files: ReturnType<ProjectCore['getNativeFiles']>['files']) =>
    files.find((file) => file.name === selectedSourceFile) ?? files[0];
  const [layoutOpened, setLayoutOpened] = useState(false);
  const [objectOpened, setObjectOpened] = useState(false);
  const [modelDrawingBlocked, setModelDrawingBlocked] = useState(false);
  const pcb3DView = useRef<PCB3DViewState | null>(null);
  const layoutAgentContext = useRef<Record<string, unknown> | null>(null);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const toggleSidebar = useCallback(() => setSidebarVisible((value) => !value), []);
  const [rightSidebarVisible, setRightSidebarVisible] = useState(true);
  const showRightSidebar = useCallback(() => setRightSidebarVisible(true), []);
  const toggleRightSidebar = useCallback(() => setRightSidebarVisible((value) => !value), []);
  const drawingSidebarSizing = view === '3d' ? assemblySidebarSizing : planarSidebarSizing;
  const schematicNavigationEligible = Boolean(
    schematicNavigationRequest &&
    active &&
    screen === 'workspace' &&
    view === 'canvas' &&
    !modal &&
    !confirmation &&
    sourceDraft === null &&
    !coreSnapshot.editingBlocked &&
    schematicNavigationRequest.revision === coreSnapshot.revision &&
    schematicNavigationRequest.basis === doc &&
    schematicNavigationRequest.tool === tool,
  );
  useLayoutEffect(() => {
    if (schematicNavigationRequest && !schematicNavigationEligible)
      setSchematicNavigationRequest(null);
  }, [schematicNavigationRequest, schematicNavigationEligible]);
  function queueSchematicNavigation(nextTool: Tool, partId?: string, cancelPending = false) {
    const snapshot = core.getSnapshot();
    const basis = snapshot.project && doc ? findSchematic(snapshot.project, doc.id) : null;
    if (
      !active ||
      screen !== 'workspace' ||
      !basis ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      (partId && !basis.parts.some((part) => part.id === partId))
    )
      return;
    setPropertiesFocusRequest(null);
    setSchematicNavigationRequest({
      id: ++navigationRequestSequence.current,
      basis,
      revision: snapshot.revision,
      tool: nextTool,
      ...(partId ? { partId } : {}),
      ...(cancelPending ? { cancelPending } : {}),
    });
  }
  const rightSidebarAvailable =
    screen === 'workspace' &&
    Boolean(doc) &&
    view !== 'source' &&
    (view !== '3d' || Boolean(project?.pcb));
  const simulationVisible = spiceAvailable && simulationEnabled && view === 'canvas';
  const powerSimulationVisible = powerSimulationAvailable && schematicAnalysis === 'power' && view === 'canvas';
  const waveformVisible = (simulationVisible && waveformRequested) || (powerSimulationVisible && powerWaveforms);
  const thermalVisible = thermalAvailable && thermalEnabled && view === 'layout';
  const parasiticsVisible = canShowParasitics && layoutAnalysis === 'parasitics';
  const parasiticsPicking = parasiticsVisible && rightSidebarVisible;
  const emcVisible = canShowEmc && layoutAnalysis === 'emc';
  const powerIntegrityVisible =
    canShowPowerIntegrity && layoutAnalysis === 'power-integrity' && rightSidebarVisible;
  const powerIntegrityResult =
    powerIntegrityVisible &&
    powerIntegrityOverlay?.board === project?.pcb &&
    powerIntegrityOverlay?.revision === coreSnapshot.revision
      ? powerIntegrityOverlay.result
      : undefined;
  const publishPowerIntegrityOverlay = useCallback((result: PowerIntegrityResult | null) => {
    const solved = powerIntegrityRun.current;
    setPowerIntegrityOverlay(solved?.result === result ? solved : null);
  }, []);
  useEffect(() => {
    const solved = powerIntegrityRun.current;
    if (solved && (solved.board !== project?.pcb || solved.revision !== coreSnapshot.revision))
      powerIntegrityRun.current = null;
  }, [project?.pcb, coreSnapshot.revision]);
  const [parasiticsMode, setParasiticsMode] = useState<LayoutParasiticsMode>('net');
  const [parasiticsNet, setParasiticsNet] = useState<{ boardId: string; netId: string }>();
  const [parasiticsTerminalPick, setParasiticsTerminalPick] = useState<{
    board: PCB;
    terminals: readonly LayoutAnalysisTerminal[];
  }>();
  const parasiticsNetId = useMemo(
    () =>
      parasiticsVisible && parasiticsNet?.boardId === project?.pcb?.id
        ? project?.pcb?.nets.find(({ id }) => id === parasiticsNet?.netId)?.id
        : undefined,
    [parasiticsVisible, parasiticsNet, project?.pcb],
  );
  const parasiticsComposing = useRef(false);
  const parasiticsTerminals =
    parasiticsVisible && parasiticsTerminalPick?.board === project?.pcb
      ? (parasiticsTerminalPick?.terminals ?? noParasiticsTerminals)
      : noParasiticsTerminals;
  const parasiticsTerminalIds = useMemo(
    () => parasiticsTerminals.map(({ id }) => id),
    [parasiticsTerminals],
  );
  useEffect(() => {
    setParasiticsTerminalPick((current) => (current?.board === project?.pcb ? current : undefined));
  }, [project?.pcb]);
  const ruleKind: RuleCheckKind = view === '3d' ? 'model' : view === 'layout' ? 'drc' : 'erc';
  const [openRuleView, setOpenRuleView] = useState<EditorView | null>(null);
  const rulesOpen = openRuleView === view ? ruleKind : null;
  const rulePanelId = useId();
  const ruleStatusButton = useRef<HTMLButtonElement>(null);
  const ruleSettingsOpen = modal === 'rules';
  const [ruleSettingsTab, setRuleSettingsTab] = useState<RuleTab>('schematic');
  const ruleOpenRefresh = useRef<EditorView | null>(null);
  const rulePanelVisible =
    rulesOpen !== null && active && screen === 'workspace' && !modal && !confirmation;
  const [modelCheckReport, setModelCheckReport] = useState<ModelCheckReport | null>(null);
  const [modelCheckFocus, setModelCheckFocus] = useState<ModelCheckFocus | null>(null);
  const modelCheckRecheck = useRef<(() => boolean) | null>(null);
  const onModelChecksChange = useEditorAction((report: ModelCheckReport) => {
    const current = core.getSnapshot().project;
    if (matchesAssemblyReport(report, current)) setModelCheckReport(report);
  });
  const [ruleReports, setRuleReports] = useState<Record<'erc' | 'drc', StoredRuleReport | null>>({
    erc: null,
    drc: null,
  });
  const [ruleBusy, setRuleBusy] = useState<{ kind: 'erc' | 'drc'; automatic: boolean } | null>(
    null,
  );
  const [ruleErrors, setRuleErrors] = useState({ erc: '', drc: '' });
  const ruleFailureBasis = useRef<{ erc: string | null; drc: string | null }>({
    erc: null,
    drc: null,
  });
  const [ruleSeverities, setRuleSeverities] = useState<RuleSeveritySettings>({
    erc: {},
    drc: {},
    arc: {},
  });
  const { erc: ercSeverities, drc: drcSeverities, arc: arcSeverities } = ruleSeverities;
  const appliedRuleSeverities = useRef(ruleSeverities);
  const readRuleSeverities = useCallback(() => appliedRuleSeverities.current, []);
  const currentModelCheckReport = useMemo(
    () =>
      modelCheckReport &&
      matchesAssemblyReport(modelCheckReport, project)
        ? applyAssemblyRuleSeverities(modelCheckReport, arcSeverities)
        : null,
    [modelCheckReport, project, arcSeverities],
  );
  const recheckAssemblyRules = useEditorAction(() => {
    const snapshot = core.getSnapshot();
    if (
      !rulePanelVisible ||
      rulesOpen !== 'model' ||
      !currentModelCheckReport?.canRecheck ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      !matchesAssemblyReport(currentModelCheckReport, snapshot.project)
    )
      return;
    if (modelCheckRecheck.current?.()) setModelCheckFocus(null);
  });
  const nativeFiles = project?.nativeFiles;
  const fillRules = useMemo(() => pcbFillRuleContext({ nativeFiles }), [nativeFiles]);
  const drcSettings = useMemo(
    () => ({ ...projectPCBDesignRules(nativeFiles), severities: drcSeverities }),
    [nativeFiles, drcSeverities],
  );
  const componentRuleBounds = useMemo(
    () => projectComponentRuleDocument(nativeFiles).bounds,
    [nativeFiles],
  );
  const ruleSettingsDraft = useRef<RuleSettingsDraft | null>(null);
  const componentTags = useMemo(() => simulationTags(boardSchematic?.parts ?? [], projectComponentTags(nativeFiles)), [nativeFiles, boardSchematic]);
  const openRuleSettings = useEditorAction(() => {
    const snapshot = core.getSnapshot();
    if (
      !active ||
      screen !== 'workspace' ||
      !snapshot.project ||
      snapshot.editingBlocked ||
      schematicComposing.current ||
      modal ||
      confirmation
    )
      return;
    setRuleSettingsTab(view === '3d' ? 'assembly' : view === 'layout' ? 'layout' : 'schematic');
    setModal('rules');
  });
  const ruleSettingsAvailability = useEditorAction((write: boolean) => {
    const snapshot = core.getSnapshot();
    if (snapshot.editingBlocked) return snapshot.editingBlocked;
    if (!snapshot.project) return 'Open a project before accessing rule settings.';
    if (!write) return true as const;
    if (!active || screen !== 'workspace')
      return 'Activate the originating project before changing rule settings.';
    if (snapshot.sourceDraft !== null) return 'Apply Source edits before changing rule settings.';
    if (modal || confirmation || ruleSettingsDraft.current)
      return 'Finish the current dialog or retained Rule settings draft before changing rules.';
    return true as const;
  });
  const configureRuleSeverities = useCallback((changes: Partial<RuleSeveritySettings>) => {
    const current = appliedRuleSeverities.current;
    const next = {
      erc: changes.erc ?? current.erc,
      drc: changes.drc ?? current.drc,
      arc: changes.arc ?? current.arc,
    };
    appliedRuleSeverities.current = next;
    setRuleSeverities(next);
    return next;
  }, []);
  const ruleBases = useMemo(
    () => ({
      erc: JSON.stringify([coreSnapshot.revision, project?.schematic.id, ercSeverities]),
      drc: JSON.stringify([coreSnapshot.revision, project?.pcb?.id, drcSettings]),
    }),
    [coreSnapshot.revision, project?.schematic.id, ercSeverities, project?.pcb?.id, drcSettings],
  );
  const applyRuleSettings = useEditorAction(
    (
      erc: SchematicRuleSeverities,
      drc: PCBDesignRuleConfig,
      bounds: ComponentRuleBounds,
      arc: AssemblyRuleSeverities,
    ) => {
      const snapshot = core.getSnapshot();
      if (
        !active ||
        screen !== 'workspace' ||
        !snapshot.project ||
        snapshot.sourceDraft !== null ||
        snapshot.editingBlocked
      )
        return false;
      const thresholds = Object.fromEntries(
        pcbDesignRuleLimitKeys
          .filter((key) => drc[key] !== drcSettings[key])
          .map((key) => [key, drc[key]]),
      );
      const boundsChanged = componentClearance(bounds) !== componentClearance(componentRuleBounds);
      if (Object.keys(thresholds).length || boundsChanged) {
        try {
          core.execute('layout.drc.settings', {
            boardId: snapshot.project.pcb?.id,
            thresholds,
            ...(boundsChanged ? { componentRuleBounds: bounds } : {}),
          });
        } catch (error) {
          reportError((error as Error).message);
          return false;
        }
      }
      configureRuleSeverities({ erc, drc: drc.severities, arc });
      return true;
    },
  );
  const [ruleFocus, setRuleFocus] = useState<(RuleCheckFocus & { kind: 'erc' | 'drc'; sheetId?: string }) | null>(
    null,
  );
  const ruleFocusSequence = useRef(0);
  const handledCanvasFocus = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      !active ||
      screen !== 'workspace' ||
      modal ||
      !canvasFocus ||
      canvasFocus.revision !== coreSnapshot.revision ||
      coreSnapshot.editingBlocked ||
      handledCanvasFocus.current === canvasFocus.request
    )
      return;
    if (
      (canvasFocus.kind === 'erc' && (view !== 'canvas' || canvasFocus.sheetId !== doc?.id)) ||
      (canvasFocus.kind === 'drc' && view !== 'layout')
    )
      return;
    handledCanvasFocus.current = canvasFocus.request;
    workspaceElement.current
      ?.querySelector<HTMLElement | SVGSVGElement>(
        canvasFocus.kind === 'erc' ? '.canvas-wrap > svg' : '[data-testid="layout-canvas"]',
      )
      ?.focus({ preventScroll: true });
  }, [
    active,
    screen,
    modal,
    canvasFocus,
    coreSnapshot.revision,
    coreSnapshot.editingBlocked,
    view,
    doc?.id,
  ]);
  const ruleWork = useRef<AbortController | null>(null);
  const ruleInput = useRef({
    lastActivity: -Infinity,
    heldPointers: new Set<number>(),
    resume: null as (() => void) | null,
  });
  useEffect(() => {
    if (!active || screen !== 'workspace') return;
    const input = ruleInput.current;
    const noteActivity = () => {
      input.lastActivity = performance.now();
    };
    const startPointer = (event: PointerEvent) => {
      input.heldPointers.add(event.pointerId);
      noteActivity();
    };
    const endPointer = (event: PointerEvent) => {
      input.heldPointers.delete(event.pointerId);
      noteActivity();
      if (!input.heldPointers.size) input.resume?.();
    };
    const resetPointers = () => {
      input.heldPointers.clear();
      noteActivity();
      input.resume?.();
    };
    const activityEvents = ['pointermove', 'wheel', 'keydown', 'keyup', 'input'] as const;
    for (const event of activityEvents)
      window.addEventListener(event, noteActivity, { capture: true, passive: true });
    window.addEventListener('pointerdown', startPointer, true);
    window.addEventListener('pointerup', endPointer, true);
    window.addEventListener('pointercancel', endPointer, true);
    window.addEventListener('blur', resetPointers);
    return () => {
      for (const event of activityEvents) window.removeEventListener(event, noteActivity, true);
      window.removeEventListener('pointerdown', startPointer, true);
      window.removeEventListener('pointerup', endPointer, true);
      window.removeEventListener('pointercancel', endPointer, true);
      window.removeEventListener('blur', resetPointers);
      resetPointers();
    };
  }, [active, screen]);
  const ruleLifetime = useRef({ active, screen, view, schematicId: project?.schematic.id });
  ruleLifetime.current = { active, screen, view, schematicId: project?.schematic.id };
  useEffect(() => {
    ruleWork.current?.abort();
    ruleWork.current = null;
    setRuleBusy(null);
    if (!active || screen !== 'workspace') {
      ruleOpenRefresh.current = null;
      setOpenRuleView(null);
    }
    return () => ruleWork.current?.abort();
  }, [active, screen, view, project, sourceDraft, coreSnapshot.editingBlocked]);
  useEffect(() => {
    setRuleFocus(null);
    setModelCheckFocus(null);
  }, [active, screen, project, sourceDraft, coreSnapshot.editingBlocked]);
  useEffect(() => {
    if (ruleOpenRefresh.current !== view) ruleOpenRefresh.current = null;
    setOpenRuleView((current) => (current === view ? current : null));
    if (view !== '3d') {
      setModelCheckFocus(null);
    }
    setRuleFocus((focus) =>
      focus && view === (focus.kind === 'erc' ? 'canvas' : 'layout') ? focus : null,
    );
  }, [view]);
  const currentRuleReport = rulesOpen && rulesOpen !== 'model' ? ruleReports[rulesOpen] : null;
  const ruleReportStale =
    rulesOpen && rulesOpen !== 'model'
      ? !!currentRuleReport && currentRuleReport.basis !== ruleBases[rulesOpen]
      : false;
  const closeRuleChecks = useCallback(() => {
    ruleOpenRefresh.current = null;
    ruleWork.current?.abort();
    ruleWork.current = null;
    setRuleBusy(null);
    setOpenRuleView(null);
    setRuleFocus(null);
  }, []);
  const dismissRulePanel = useCallback(() => {
    closeRuleChecks();
    ruleStatusButton.current?.focus({ preventScroll: true });
  }, [closeRuleChecks]);
  useEffect(() => {
    if (rulesOpen && (modal || confirmation)) closeRuleChecks();
  }, [rulesOpen, modal, confirmation, closeRuleChecks]);
  const openRuleChecks = useEditorAction(() => {
    const snapshot = core.getSnapshot();
    if (
      !active ||
      screen !== 'workspace' ||
      modal ||
      confirmation ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      (ruleKind !== 'erc' && !snapshot.project?.pcb)
    )
      return;
    ruleWork.current?.abort();
    ruleWork.current = null;
    setRuleBusy(null);
    ruleOpenRefresh.current = ruleKind === 'model' ? null : view;
    setOpenRuleView(view);
    setRuleFocus(null);
  });
  async function runRuleChecks(kind: 'erc' | 'drc', automatic = false) {
    const snapshot = core.getSnapshot();
    if (!ruleLifetime.current.active || ruleLifetime.current.screen !== 'workspace') return;
    if (!snapshot.project || !doc || ruleWork.current) return;
    if (snapshot.sourceDraft !== null || snapshot.editingBlocked) return;
    const severities = readRuleSeverities();
    const config = {
      ...projectPCBDesignRules(snapshot.project.nativeFiles),
      severities: severities.drc,
    };
    const basis =
      kind === 'erc'
        ? JSON.stringify([snapshot.revision, snapshot.project.schematic.id, severities.erc])
        : JSON.stringify([snapshot.revision, snapshot.project.pcb?.id, config]);
    ruleOpenRefresh.current = null;
    const controller = new AbortController();
    ruleWork.current = controller;
    setRuleBusy({ kind, automatic });
    setRuleErrors((current) => ({ ...current, [kind]: '' }));
    ruleFailureBasis.current[kind] = null;
    if (!automatic) setRuleFocus(null);
    const schematicId = snapshot.project.schematic.id;
    const isCurrent = () => {
      const lifetime = ruleLifetime.current;
      return (
        !controller.signal.aborted &&
        ruleWork.current === controller &&
        lifetime.active &&
        lifetime.screen === 'workspace' &&
        lifetime.view === view &&
        lifetime.schematicId === schematicId &&
        readRuleSeverities()[kind] === severities[kind] &&
        core.getSnapshot().revision === snapshot.revision
      );
    };
    try {
      if (kind === 'drc' && (layoutSyncStatus.pending || layoutSyncStatus.error))
        throw new Error(
          layoutSyncStatus.error || 'Wait for footprint synchronization before running DRC.',
        );
      const result = (await capabilityHost.query(
        kind === 'erc' ? 'schematic.erc' : 'layout.drc',
        kind === 'erc' ? { schematicId } : { boardId: snapshot.project.pcb?.id },
        { signal: controller.signal },
      )) as RuleCheckResult;
      if (!isCurrent()) return;
      setRuleReports((current) => ({
        ...current,
        [kind]: {
          result,
          basis,
        },
      }));
    } catch (error) {
      if (isCurrent()) {
        ruleFailureBasis.current[kind] = basis;
        setRuleErrors((current) => ({ ...current, [kind]: (error as Error).message }));
      }
    } finally {
      if (ruleWork.current === controller) {
        ruleWork.current = null;
        setRuleBusy(null);
      }
    }
  }
  const requestRuleCheck = useEditorAction((kind: 'erc' | 'drc', queuedView: EditorView) => {
    if (view !== queuedView || modal || confirmation) return;
    if (kind === 'drc' && (layoutSyncStatus.pending || layoutSyncStatus.error)) return;
    void runRuleChecks(kind, true);
  });
  async function locateRuleIssue(issue: RuleCheckIssue) {
    if (
      !rulesOpen ||
      rulesOpen === 'model' ||
      ruleReportStale ||
      sourcePending ||
      coreSnapshot.editingBlocked ||
      schematicComposing.current ||
      (rulesOpen === 'erc' && propertiesDraftPending())
    )
      return;
    const kind = rulesOpen;
    const targetView = kind === 'erc' ? 'canvas' : 'layout';
    const panel = document.getElementById(rulePanelId);
    const revision = coreSnapshot.revision;
    const schematicId = doc?.id;
    if (!(await changeView(targetView))) return;
    if (
      core.getSnapshot().revision !== revision ||
      core.getSnapshot().sourceDraft !== null ||
      core.getSnapshot().editingBlocked ||
      current.current?.id !== schematicId ||
      !ruleLifetime.current.active ||
      ruleLifetime.current.screen !== 'workspace' ||
      schematicComposing.current ||
      (kind === 'erc' && propertiesDraftPending())
    )
      return;
    const projectAtLocate = core.getSnapshot().project;
    const target = kind === 'erc' && projectAtLocate
      ? findSchematic(projectAtLocate, issue.schematicId ?? schematicId ?? projectAtLocate.schematic.id)
      : undefined;
    if (kind === 'erc') {
      if (!target) return;
      setTool('select');
      setSchematicFileId(target.id);
      const selectable = selectableSchematicIds(target, layers, selectionFilters);
      setCanvasSelection(issue.objectIds.filter((id) => selectable.has(id)));
      setInspectedPartId(null);
      setExplicitPropertiesId(null);
      setPropertiesDismissed(true);
    }
    setRuleFocus({
      kind,
      ...(target && { sheetId: target.id }),
      request: ++ruleFocusSequence.current,
      objectIds: issue.objectIds,
      occludedWidth: panel ? panel.offsetWidth + panel.offsetLeft : 0,
      ...(issue.location ? { location: issue.location } : {}),
    });
    if (view !== targetView) setOpenRuleView(targetView);
  }
  async function locateModelCheckIssue(issue: ModelCheckIssue, signal?: AbortSignal) {
    const report = currentModelCheckReport;
    const snapshot = core.getSnapshot();
    if (
      (signal ? view !== '3d' : rulesOpen !== 'model') ||
      !active ||
      screen !== 'workspace' ||
      modal ||
      confirmation ||
      !report ||
      report.state !== 'ready' ||
      !report.canLocate ||
      appliedRuleSeverities.current.arc !== arcSeverities ||
      !issue.footprintId ||
      !report.issues.includes(issue) ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      !matchesAssemblyReport(report, snapshot.project)
    )
      return false;
    if (!(await changeView('3d', signal))) return false;
    signal?.throwIfAborted();
    const latest = core.getSnapshot();
    if (
      latest.revision !== snapshot.revision ||
      latest.sourceDraft !== null ||
      latest.editingBlocked ||
      !ruleLifetime.current.active ||
      ruleLifetime.current.screen !== 'workspace' ||
      ruleLifetime.current.view !== '3d' ||
      appliedRuleSeverities.current.arc !== arcSeverities ||
      !matchesAssemblyReport(report, latest.project)
    )
      return false;
    if (signal) setOpenRuleView('3d');
    setModelCheckFocus({
      request: ++ruleFocusSequence.current,
      board: report.board,
      footprintId: issue.footprintId,
    });
    return true;
  }
  const modelChecksAvailability = useCallback((): true | string => {
    const snapshot = core.getSnapshot();
    if (snapshot.editingBlocked) return snapshot.editingBlocked;
    if (snapshot.sourceDraft !== null) return 'Apply Source edits before accessing Assembly checks.';
    return !!snapshot.project?.pcb || 'This project has no PCB layout.';
  }, [core]);
  const readModelChecks = useEditorAction((boardId: string) => {
    const available = modelChecksAvailability();
    if (available !== true) throw new Error(available);
    const current = core.getSnapshot().project!;
    if (current.pcb?.id !== boardId) throw new Error('This PCB layout is no longer in the project.');
    const report =
      modelCheckReport && matchesAssemblyReport(modelCheckReport, current)
        ? applyAssemblyRuleSeverities(modelCheckReport, readRuleSeverities().arc)
        : null;
    return modelCheckObservation(boardId, report);
  });
  const locateModelCheck = useEditorAction(
    (boardId: string, footprintId: string, signal: AbortSignal) => {
      const report = currentModelCheckReport;
      const issue = report?.board.id === boardId
        ? report.issues.find((candidate) => candidate.footprintId === footprintId)
        : undefined;
      return issue ? locateModelCheckIssue(issue, signal) : Promise.resolve(false);
    },
  );

  const [navigation, setNavigation] = useState<{
    documentKey: string;
    entries: { screen: 'home' | 'workspace' | 'plugins'; view: EditorView }[];
    index: number;
  }>({ documentKey, entries: [{ screen: 'home', view: 'canvas' }], index: 0 });
  useEffect(() => {
    setNavigation((current) => {
      const next = { screen, view };
      if (current.documentKey !== documentKey) return { documentKey, entries: [next], index: 0 };
      const entry = current.entries[current.index];
      if (entry.screen === screen && (screen !== 'workspace' || entry.view === view))
        return current;
      const entries = [...current.entries.slice(0, current.index + 1), next].slice(-40);
      return { documentKey, entries, index: entries.length - 1 };
    });
  }, [screen, view, documentKey]);
  async function navigateHistory(delta: number) {
    const index = navigation.index + delta;
    const target = navigation.entries[index];
    if (!target || (target.screen === 'workspace' && (!doc || !(await changeView(target.view)))))
      return;
    if (target.screen !== 'workspace') cancelPendingNavigation();
    setNavigation((current) => ({ ...current, index }));
    setScreen(target.screen);
  }

  const { provider, effort, approvalMode, models, deepseekReasoning } = preferences;
  const setProvider = useCallback(
    (provider: string) => setPreferences((p) => selectAgentProvider(p, provider)),
    [setPreferences],
  );
  const setEffort = useCallback(
    (effort: ReasoningEffort) => setPreferences((p) => ({ ...p, effort })),
    [setPreferences],
  );
  const setDeepSeekReasoning = useCallback(
    (deepseekReasoning: DeepSeekReasoningPreference) =>
      setPreferences((p) => ({ ...p, deepseekReasoning })),
    [setPreferences],
  );
  const setApprovalMode = useCallback(
    (approvalMode: 'review' | 'auto') => setPreferences((p) => ({ ...p, approvalMode })),
    [setPreferences],
  );
  const setModels = useCallback(
    (update: (models: Record<string, string>) => Record<string, string>) =>
      setPreferences((p) => ({ ...p, models: update(p.models) })),
    [setPreferences],
  );
  const [sessionState, setSessionState] = useState<SessionState>(() => {
    const sessions = initialState?.sessions ?? [createSession()];
    return { sessions, activeSessionId: initialState?.activeSessionId ?? sessions[0].id };
  });
  const { sessions, activeSessionId } = sessionState;
  useLayoutEffect(() => {
    const invalidate = (id?: string) =>
      id && (id !== activeSessionId || !sidebarVisible || rawMode);
    setCanvasFocus((focus) => (invalidate(focus?.sessionId) ? null : focus));
    setModelComponentFocus((focus) => (invalidate(focus?.sessionId) ? null : focus));
  }, [activeSessionId, sidebarVisible, rawMode]);
  const setSessions = useCallback((update: React.SetStateAction<ChatSession[]>) => {
    setSessionState((current) => {
      const sessions = typeof update === 'function' ? update(current.sessions) : update;
      return sessions === current.sessions ? current : { ...current, sessions };
    });
  }, []);
  const setActiveSessionId = useCallback((id: string) => {
    setSessionState((current) =>
      current.activeSessionId === id ? current : { ...current, activeSessionId: id },
    );
  }, []);
  const [runningSessions, setRunningSessions] = useState<Record<string, boolean>>({});
  const onRunningChange = useCallback((id: string, running: boolean) => {
    setRunningSessions((current) => {
      if (Boolean(current[id]) === running) return current;
      const next = { ...current };
      if (running) next[id] = true;
      else delete next[id];
      return next;
    });
  }, []);
  const [filename, setFilename] = useState(initialState?.filename ?? DEFAULT_PROJECT_FILENAME);
  const [localExample, setLocalExample] = useState(initialState?.localExample);
  const [cleanSource, setCleanSource] = useState(() => core.getSaveBaselineSource());
  const cleanSourceRef = useRef(cleanSource);
  cleanSourceRef.current = cleanSource;
  const filenameRef = useRef(filename);
  filenameRef.current = filename;
  const directoryObservation = useProjectDirectory(
    fileId,
    filename,
    sourceVisible,
    nativeSource.files.some((file) => file.name === selectedSourceFile) ? '' : selectedSourceFile,
  );
  const sourceFiles = useMemo(() => {
    const nativeNames = new Set(nativeSource.files.map((file) => file.name));
    return [
      ...nativeSource.files.map(file => file.encoding === 'fcstd'
        ? { ...file, readOnly: true, previewStatus: 'Assembly XML · Edit in Assembly' }
        : file),
      ...directoryObservation.files.filter((file) => !nativeNames.has(file.name)),
    ];
  }, [nativeSource.files, directoryObservation.files]);
  const activeSourceFile = sourceFileFrom(sourceFiles);
  const sourceReadOnly =
    !!activeSourceFile && 'readOnly' in activeSourceFile && activeSourceFile.readOnly;
  const diskObservationSelected =
    directoryObservation.files.some((file) => file.name === selectedSourceFile) &&
    !nativeSource.files.some((file) => file.name === selectedSourceFile);
  const selectedSourcePending = diskObservationSelected
    ? directoryObservation.selectedPending && !directoryObservation.saving
    : sourcePending;
  const sourceDraftActionsBlocked =
    Boolean(coreSnapshot.editingBlocked) ||
    (diskObservationSelected && coreSnapshot.sourceDraft !== null);
  const canRefreshProjectFiles = Boolean(fileId && typeof window !== 'undefined' && window.openpe);
  const [nativeProjectDirty] = useState(createNativeProjectDirtyChecker);
  const dirty = useMemo(
    () => nativeProjectDirty(project, cleanSource, filename),
    [project, cleanSource, filename],
  );
  const unsaved = dirty || sourcePending || directoryObservation.pending || drawingPending;
  const [editorReset, setEditorReset] = useState(0);
  const [actionError, reportError] = useState(initialNotice ?? '');
  const netVisibility = useSchematicNetVisibility(pages);
  const displayLayers = useMemo(
    () => ({
      ...appearanceSettings.appearance.schematicLayers,
      symbols: true,
      wires: true,
      labels: true,
      noConnects: true,
    }),
    [appearanceSettings.appearance.schematicLayers],
  );
  const layers = useMemo(
    () => ({ ...displayLayers, hiddenConnections: netVisibility.hiddenConnections }),
    [displayLayers, netVisibility.hiddenConnections],
  );
  const grid = layers.grid;
  const gridSpacing = appearanceSettings.appearance.gridSpacing;
  const layoutGridSpacing = appearanceSettings.appearance.layoutGridSpacing;
  const modelGridSpacing = appearanceSettings.appearance.modelGridSpacing;
  const selectableIds = useMemo(
    () => (doc ? selectableSchematicIds(doc, layers, selectionFilters) : null),
    [doc, layers, selectionFilters],
  );
  const selectableOutlineIds = useMemo(
    () => (doc ? selectableSchematicOutlineIds(doc, layers, selectionFilters) : null),
    [doc, layers, selectionFilters],
  );
  useEffect(() => {
    if (!selectableIds) return;
    const eligible = (id: string) =>
      selectableIds.has(id) || selectableOutlineIds?.has(id) ||
      (layers.symbols && selectionFilters.labels && sheetPinOwners.has(id));
    setCanvasSelection((current) =>
      current.every(eligible) ? current : current.filter(eligible),
    );
  }, [
    selectableIds, selectableOutlineIds, layers.symbols, selectionFilters.labels,
    sheetPinOwners, canvasSelection, setCanvasSelection,
  ]);
  const [fitKey, setFitKey] = useState(1);
  const [coordinates] = useState(createCanvasCoordinates);
  const [modelSketchCoordinates] = useState(createModelSketchCoordinates);
  const [pcbSynchronizer] = useState(() => new PCBProjectSync(project));
  const pcbSync = useRef(pcbSynchronizer);
  const [layoutRetry, setLayoutRetry] = useState(0);
  const [layoutSyncStatus, updateLayoutSyncStatus] = useState<LayoutSyncStatus>({
    pending: false,
    error: '',
    warnings: [],
  });
  const setLayoutSyncStatus = useCallback((update: React.SetStateAction<LayoutSyncStatus>) => {
    updateLayoutSyncStatus((current) => {
      const next = typeof update === 'function' ? update(current) : update;
      return current.pending === next.pending &&
        current.error === next.error &&
        current.warnings.length === next.warnings.length &&
        current.warnings.every((warning, index) => warning === next.warnings[index])
        ? current
        : next;
    });
  }, []);
  prepareProject.current = (next, previous, retainPCB) => {
    try {
      const retained = retainPCB ? pcbSync.current.retainSchematicPCB(next, previous) : null;
      const synced = retained ?? pcbSync.current.prepare(next, previous);
      if (synced) {
        setLayoutSyncStatus({ pending: false, error: '', warnings: synced.warnings });
        return synced.project;
      }
    } catch (error) {
      setLayoutSyncStatus({
        pending: false,
        error: `Layout: ${(error as Error).message}`,
        warnings: [],
      });
    }
    return next;
  };
  const pcbSyncTask = useRef<{
    basis: Project;
    promise: Promise<SyncedProject>;
    controller: AbortController;
  } | null>(null);
  const adoptedLayoutResults = useRef(new WeakMap<SyncedProject, Project>());
  function acceptSyncedProject(basis: Project, result: SyncedProject) {
    if (
      projectRef.current !== basis ||
      sourceDraftRef.current !== null ||
      core.getSnapshot().editingBlocked !== null
    )
      return false;
    const next = result.project;
    if (next !== basis) {
      // Library materialization is part of the originating edit, not a second
      // undo action. Loading a clean document establishes its materialized baseline.
      const wasClean = !nativeProjectDirty(basis, cleanSourceRef.current, filenameRef.current);
      if (!core.materialize(basis, next)) return false;
      if (wasClean) {
        core.recordSaveBaseline();
        const clean = core.getSnapshot().source;
        cleanSourceRef.current = clean;
        setCleanSource(clean);
      }
      const owned = core.getSnapshot().project!;
      projectRef.current = owned;
      current.current =
        findSchematic(owned, current.current?.id ?? owned.schematic.id) ?? owned.schematic;
    }
    adoptedLayoutResults.current.set(result, core.getSnapshot().project!);
    setLayoutSyncStatus({ pending: false, error: '', warnings: result.warnings });
    return true;
  }
  useEffect(() => {
    if (!project || sourceDraft !== null) return;
    const controller = new AbortController();
    try {
      const ready = pcbSync.current.prepare(project);
      if (ready) {
        const promise = Promise.resolve(ready);
        pcbSyncTask.current = { basis: project, promise, controller };
        acceptSyncedProject(project, ready);
        return () => controller.abort();
      }
    } catch (error) {
      pcbSyncTask.current = null;
      setLayoutSyncStatus({
        pending: false,
        error: `Layout: ${(error as Error).message}`,
        warnings: [],
      });
      return () => controller.abort();
    }
    const promise = pcbSync.current.resolve(project, loadLibraryFootprint, controller.signal);
    pcbSyncTask.current = { basis: project, promise, controller };
    setLayoutSyncStatus((s) => ({ ...s, pending: true, error: '' }));
    void promise
      .then((result) => {
        if (!controller.signal.aborted) acceptSyncedProject(project, result);
      })
      .catch((error) => {
        if (!controller.signal.aborted && projectRef.current === project) {
          if (pcbSyncTask.current?.promise === promise) pcbSyncTask.current = null;
          setLayoutSyncStatus({ pending: false, error: `Layout: ${error.message}`, warnings: [] });
        }
      });
    return () => controller.abort();
  }, [project, sourceDraft, layoutRetry]);
  async function completeLayout(snapshot: Project) {
    const task = pcbSyncTask.current;
    const result =
      task?.basis === snapshot && !task.controller.signal.aborted
        ? await task.promise
        : await pcbSync.current.resolve(
            snapshot,
            loadLibraryFootprint,
            new AbortController().signal,
          );
    if (core.getSnapshot().sourceDraft !== null)
      throw new Error('Source changed while loading footprints. Apply it before saving.');
    if (
      projectRef.current !== result.project &&
      adoptedLayoutResults.current.get(result) !== projectRef.current &&
      !acceptSyncedProject(snapshot, result)
    )
      throw new Error('The project changed while loading footprints. Try again.');
    return core.getSnapshot().project!;
  }
  const fileInput = useRef<HTMLInputElement>(null);
  const closingDocument = useRef(false);
  const schematicViewport = useRef<{ id: string; viewport: CanvasViewport } | null>(null);
  const sheetViewports = useRef(new Map<string, CanvasViewport>());
  const activeDrawingId = useRef(doc?.id);
  activeDrawingId.current = doc?.id;
  useLayoutEffect(
    () =>
      core.subscribe((event) => {
        const snapshot = core.getSnapshot();
        projectRef.current = snapshot.project;
        sourceDraftRef.current = snapshot.sourceDraft;
        const id = activeDrawingId.current;
        current.current =
          (snapshot.project && id && findSchematic(snapshot.project, id)) ||
          snapshot.project?.schematic ||
          null;
        if (event.type === 'history.changed' || event.type === 'source.applied') {
          setSelected(null);
          setSchematicTool('select');
        }
      }),
    [core],
  );
  useEffect(() => {
    const disposeCore = registerProjectCapabilities(capabilityHost, core, {
      prepareModelCad: (objects, signal) => prepareModelCadObjects(core, objects, signal),
      ruleSeverities: readRuleSeverities,
    });
    const disposeRules = registerWorkbenchRuleCapabilities(capabilityHost, {
      available: ruleSettingsAvailability,
      get: readRuleSeverities,
      configure: configureRuleSeverities,
    });
    const disposeModelChecks = registerModelCheckCapabilities(capabilityHost, {
      available: modelChecksAvailability,
      read: readModelChecks,
      locate: locateModelCheck,
    });
    const disposePlugins = registerWorkbenchPluginCapabilities(capabilityHost);
    const disposeGuidance = registerPcbDesignCapability(capabilityHost);
    const disposeRuntime = registerRuntimePluginCapabilities(capabilityHost);
    const disposeParasitics = registerLayoutParasiticsCapability(
      capabilityHost,
      core.getSnapshot,
      (project) => core.commitProject(project),
    );
    const disposeEmc = registerEmcCapabilities(
      capabilityHost,
      core.getSnapshot,
      () => originRef.current.active,
    );
    const disposeRfReview = registerRfReviewCapabilities(
      capabilityHost,
      core.getSnapshot,
      () => originRef.current.active,
    );
    const disposeDdrReview = registerDdrReviewCapabilities(
      capabilityHost,
      core.getSnapshot,
      () => originRef.current.active,
    );
    const disposeRfMatch = registerRfMatchCapabilities(
      capabilityHost,
      core.getSnapshot,
      () => originRef.current.active,
    );
    const disposeGeneralAnalog = registerGeneralAnalogCapabilities(
      capabilityHost,
      core.getSnapshot,
    );
    const powerIntegrity = registerPowerIntegrityCapability(
      capabilityHost,
      core,
      () => originRef.current.active,
      () => originRef.current.fileId,
    );
    cancelPowerIntegrityRun.current = powerIntegrity.cancel;
    const disposeProviderPlugins = registerProviderPluginCapabilities(capabilityHost);
    const disposeLibraries = registerLibraryCapabilities(capabilityHost, core, {
      available: () => resourcePorts.current.available?.() ?? false,
      drawingAvailable: () => resourcePorts.current.drawingAvailable?.() ?? false,
      spiceAvailable: () => resourcePorts.current.spiceAvailable?.() ?? false,
      getFileId: () => resourcePorts.current.getFileId?.(),
      stageFootprint: (source) => {
        const previous = pcbSync.current.sources.get(source.id);
        pcbSync.current.sources.set(source.id, source);
        return () => {
          if (previous) pcbSync.current.sources.set(source.id, previous);
          else pcbSync.current.sources.delete(source.id);
        };
      },
      get chooseComponentModel() {
        return resourcePorts.current.chooseComponentModel;
      },
      get chooseSpiceModel() {
        return resourcePorts.current.chooseSpiceModel;
      },
      get inspectSpiceModel() {
        return resourcePorts.current.inspectSpiceModel;
      },
    });
    const disposeFiles = registerProjectFileCapabilities(
      capabilityHost,
      () => projectFilePorts.current,
    );
    return () => {
      disposeFiles();
      disposeLibraries();
      disposeProviderPlugins();
      disposeRuntime();
      disposeGuidance();
      disposeParasitics();
      disposeEmc();
      disposeRfReview();
      disposeDdrReview();
      disposeRfMatch();
      disposeGeneralAnalog();
      cancelPowerIntegrityRun.current = null;
      powerIntegrity.dispose();
      disposePlugins();
      disposeModelChecks();
      disposeRules();
      disposeCore();
    };
  }, [
    core,
    capabilityHost,
    configureRuleSeverities,
    readRuleSeverities,
    ruleSettingsAvailability,
    modelChecksAvailability,
    readModelChecks,
    locateModelCheck,
  ]);
  useEffect(() => {
    const incoming =
      canvasFocus?.kind === 'erc' &&
      canvasFocus.sheetId === doc?.id &&
      canvasFocus.revision === coreSnapshot.revision
        ? canvasFocus
        : null;
    // References carry selectable IDs. Change links already filtered their selection
    // separately from the object they center, which may be hidden.
    if (incoming?.selectOnOpen) setSchematicSelection(incoming.objectIds);
    else if (!incoming?.sessionId) setSchematicSelection(emptySelection);
    setInspectedPartId(null);
    setExplicitPropertiesId(null);
    setPropertiesDismissed(!!incoming?.sessionId);
    setSchematicTool('select');
    setPlacement(undefined);
    setModal(null);
  }, [doc?.id]);
  const cancelAppClose = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (active) setScreen(projectRef.current ? 'workspace' : 'home');
    if (!active) setModal(null);
  }, [active]);
  useEffect(() => {
    if (doc)
      onDocumentChange(documentId, {
        source,
        sourceDraft,
        dirty,
        saveBaseline: dirty ? core.getRecoverySaveBaselineSource() ?? undefined : undefined,
        sessions,
        activeSessionId,
        filename,
        localExample,
        title: project!.name ?? project!.schematic.title,
        unsaved,
      });
  }, [
    source,
    sourceDraft,
    sessions,
    activeSessionId,
    filename,
    localExample,
    unsaved,
    dirty,
    cleanSource,
    core,
    doc?.id,
    documentId,
    onDocumentChange,
  ]);
  const fileActionRef = useRef(handleFileAction);
  fileActionRef.current = handleFileAction;
  const directoryEditorRef = useRef(directoryObservation);
  directoryEditorRef.current = directoryObservation;
  const pendingMotion = useRef<ReturnType<typeof scheduleSchematicMotion> | null>(null);
  const commitMotion = useCallback((pose: Circuit, settled: () => void) => {
    try {
      pendingMotion.current?.finish();
      const advance = core.prepareSchematicMotion(pose);
      pendingMotion.current = scheduleSchematicMotion(advance, (error) => {
        pendingMotion.current = null;
        settled();
        if (error) reportError(error.message);
      });
    } catch (error) {
      settled();
      reportError((error as Error).message);
    }
  }, [core, reportError]);
  useLayoutEffect(
    () => () => pendingMotion.current?.cancel(),
    [core, coreSnapshot.revision, active, screen, view, doc?.id],
  );
  const readCloseSnapshot = useCallback((): CloseSnapshot => {
    pendingMotion.current?.finish();
    const current = core.getSnapshot();
    return {
      native: {
        source: current.source,
        sourceDraft: current.sourceDraft,
        dirty: nativeProjectDirty(current.project, cleanSourceRef.current, filenameRef.current),
      },
      ordinaryDraftRevision: directoryEditorRef.current.pendingRevision(),
      drawingDraftRevision: drawingEditor.current?.draftRevision() ?? null,
    };
  }, [core, nativeProjectDirty]);
  useEffect(() => {
    registerController(documentId, {
      activate: (sessionId) => {
        setScreen('workspace');
        if (sessionId) {
          setActiveSessionId(sessionId);
          setSidebarVisible(true);
        }
      },
      sessionAction: (id, action) => applySessionAction(id, action),
      newConversation: () => {
        newChatSession();
        setSidebarVisible(true);
        setScreen('workspace');
      },
      snapshot: readCloseSnapshot,
      suspendForWorkspace: (reason) => {
        if (nativeFileBusy.current || directoryEditorRef.current.saving || closingDocument.current)
          throw new Error('Wait for the current project file operation to finish.');
        core.setEditingBlocked(reason);
        capabilityHost.suspend(reason);
        return () => {
          core.setEditingBlocked(null);
          capabilityHost.resume();
        };
      },
      reportError,
      fileAction: (action) => fileActionRef.current(action),
      requestClose: (done, cancel) => {
        if (confirmBusyRef.current && confirmationRef.current?.kind !== 'close') {
          cancel();
          return;
        }
        cancelPendingNavigation();
        cancelAppClose.current = cancel;
        setModal(null);
        setScreen('workspace');
        setConfirmError('');
        setConfirmation({
          kind: 'close',
          action: (saveFirst) => done(saveFirst ? 'save' : 'discard', readCloseSnapshot()),
        });
      },
    });
    return () => registerController(documentId, null);
  }, [documentId, registerController, readCloseSnapshot, core, capabilityHost]);
  function commitProject(next: Project) {
    try {
      return core.commitProject(next);
    } catch (error) {
      reportError((error as Error).message);
      return false;
    }
  }
  const commit = useCallback(
    (next: Circuit, nativeFiles?: Project['nativeFiles']) => {
      try {
        return core.replaceSchematic(next, nativeFiles);
      } catch (error) {
        reportError((error as Error).message);
        return false;
      }
    },
    [core, reportError],
  );
  const commitBoard = useCallback(
    (board: PCB) => {
      try {
        return core.replaceBoard(board);
      } catch (error) {
        reportError((error as Error).message);
        return false;
      }
    },
    [core, reportError],
  );
  const preparePosition = useCallback(
    (board: PCB, canRun: () => boolean) =>
      prepareSettledPosition(
        (signal) => core.prepareFootprintPosition(board, signal),
        () => pcbDisplay.position(board),
        () => canRun() && !nativeFileBusy.current && !closingDocument.current,
      ),
    [core, pcbDisplay],
  );
  const pendingBoardCommit = useRef<AbortSignal | null>(null);
  const commitBoardWithFill = useCallback(
    (board: PCB, source: FootprintSource | undefined, edit: 'footprint-position' | undefined, signal: AbortSignal) => {
      const { project } = core.getSnapshot();
      if (!project) return false;
      if (nativeFileBusy.current || closingDocument.current)
        throw new Error('Wait for the current project file operation to finish.');
      const files = source ? attachOnlineFootprint({ ...project, pcb: board }, source).nativeFiles : project.nativeFiles;
      const accepted = core.replaceBoardWithFill(board, files, edit, signal);
      if (!(accepted instanceof Promise)) return accepted;
      pendingBoardCommit.current = signal;
      return accepted.finally(() => {
        if (pendingBoardCommit.current === signal) pendingBoardCommit.current = null;
      });
    },
    [core],
  );
  const sourcePreparation = useRef<AbortController | null>(null);
  const editorPreparation = useRef<AbortController | null>(null);
  const editorProjectTitle = project?.name?.trim() || doc?.title?.trim() || filename;
  const navigationIntent = useRef(0);
  function cancelPendingNavigation() {
    navigationIntent.current++;
    sourcePreparation.current?.abort();
    editorPreparation.current?.abort();
    setSchematicNavigationRequest(null);
    setCanvasFocus(null);
    setModelComponentFocus(null);
    return navigationIntent.current;
  }
  useLayoutEffect(
    () => () => sourcePreparation.current?.abort(),
    [core, sourceDraft, coreSnapshot.revision, active],
  );
  useLayoutEffect(() => () => editorPreparation.current?.abort(), [core, active]);
  async function applySource(signal?: AbortSignal): Promise<Project | null> {
    signal?.throwIfAborted();
    const pending = core.getSnapshot().sourceDraft !== null;
    if (pending) {
      sourcePreparation.current?.abort();
      const control = new AbortController();
      const abort = () => control.abort(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      sourcePreparation.current = control;
      let parsed = false;
      try {
        const candidate = core.previewSource();
        parsed = true;
        if (!candidate) return null;
        const objects = core.pendingModelCadGeometry(candidate);
        if (objects.length) await prepareModelCadObjects(core, objects, control.signal);
        control.signal.throwIfAborted();
      } catch (error) {
        if (control.signal.aborted) {
          signal?.throwIfAborted();
          return null;
        }
        if (!parsed) core.applySource();
        // Applying below retains the normal native Source diagnostics. Kernel
        // failures keep the same drafts and report the actionable host error.
        reportError((error as Error).message);
        setSourceOpened(true);
        setView('source');
        setScreen('workspace');
        return null;
      } finally {
        signal?.removeEventListener('abort', abort);
        if (sourcePreparation.current === control) sourcePreparation.current = null;
      }
    }
    const next = core.applySource();
    if (!next) {
      setSourceOpened(true);
      setView('source');
      setScreen('workspace');
      return null;
    }
    if (pending) {
      setSelected(null);
      setSchematicTool('select');
    }
    return next;
  }
  async function changeView(
    next: EditorView,
    signal?: AbortSignal,
    showLoading = false,
    preserveDrawing = false,
  ) {
    signal?.throwIfAborted();
    if (showLoading && editComposing.current) return false;
    const intent = cancelPendingNavigation();
    const control =
      showLoading && next !== view && active && screen === 'workspace' && !document.hidden
        ? new AbortController()
        : null;
    const navigationSignal = control?.signal ?? signal;
    try {
      if (control) {
        editorPreparation.current = control;
        setEditorLoading({
          label:
            next !== 'source' && sourcePending
              ? `Validating Source edits before opening ${editorViewLabels[next]}`
              : `Preparing the ${editorViewLabels[next]} editor`,
          detail: editorProjectTitle,
        });
        await paintLoading(control.signal);
        const opening = core.getSnapshot();
        if (next === 'layout' && !layoutOpened && opening.sourceDraft === null && opening.project?.pcb) {
          // Read existing pours while the editor module loads. Source and
          // navigation are rechecked below before changing the active view.
          void loadLayoutEditor().catch(() => undefined);
          await pcbDisplay.open(opening.project.pcb, control.signal);
        }
      }
      if (next !== 'source' && !(await applySource(navigationSignal))) return false;
      navigationSignal?.throwIfAborted();
      if (intent !== navigationIntent.current) return false;
      if (next === 'source') setSourceOpened(true);
      if (next === '3d') setObjectOpened(true);
      if (next === 'layout') setLayoutOpened(true);
      if (next === 'layout' || next === '3d') retryLayoutSync();
      if (next !== view && !preserveDrawing) setModal(null);
      setView(next);
      return true;
    } catch (error) {
      if (control?.signal.aborted) return false;
      throw error;
    } finally {
      if (control && editorPreparation.current === control) {
        editorPreparation.current = null;
        setEditorLoading(null);
      }
    }
  }
  function retryLayoutSync() {
    const snapshot = core.getSnapshot();
    if (
      !layoutSyncStatus.error ||
      layoutSyncStatus.pending ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked !== null
    )
      return;
    setLayoutRetry((value) => value + 1);
  }
  async function openProjectHistory(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const intent = cancelPendingNavigation();
    if (!(await applySource(signal))) return false;
    signal?.throwIfAborted();
    if (intent !== navigationIntent.current) return false;
    setGitOpened(true);
    setModal('history');
    return true;
  }
  function selectCommittedSchematicPart(schematicId: string, partId: string) {
    const snapshot = core.getSnapshot();
    const sheet = snapshot.project ? findSchematic(snapshot.project, schematicId) : null;
    const part = sheet?.parts.find((part) => part.id === partId);
    if (!sheet || !part) return false;
    setCanvasSelection([part.id]);
    setPropertiesDismissed(false);
    setInspectedPartId(null);
    setExplicitPropertiesId(null);
    return true;
  }
  async function restoreProjectVersion(
    restored: string,
    signal: AbortSignal,
    file: string | undefined,
    actor: CapabilityActor,
  ) {
    signal.throwIfAborted();
    const basis = core.getSnapshot();
    if (basis.sourceDraft !== null)
      throw new Error('Apply the source edits before restoring a version.');
    if (basis.editingBlocked) throw new Error(basis.editingBlocked);
    if (!basis.project) throw new Error('Open a project before restoring a version.');
    const version = parseProject(restored);
    const candidate = file ? restoreHistoryFile(basis.project, version, file) : version;
    if (actor === 'agent') assertAgentHistoryRestoreSafe(basis.project, candidate);
    if (candidate === basis.project) return;
    const affected = file
      ? [file]
      : compareProjectFiles(projectNativeFiles(basis.project), projectNativeFiles(candidate)).map(
          ({ name }) => name,
        );
    function requireFileReady() {
      if (directoryEditorRef.current.saving)
        throw new Error('Wait for the current project file write to finish.');
      if (affected.some(directoryEditorRef.current.hasPendingFile))
        throw new Error('Save or discard pending edits to files affected by this restore.');
    }
    requireFileReady();
    const intent = cancelPendingNavigation(),
      control = new AbortController();
    const abort = () => control.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    sourcePreparation.current = control;
    try {
      const pending = core.pendingModelCadGeometry(candidate);
      if (pending.length) await prepareModelCadObjects(core, pending, control.signal);
      control.signal.throwIfAborted();
      const current = core.getSnapshot();
      if (
        intent !== navigationIntent.current ||
        current.revision !== basis.revision ||
        current.sourceDraft !== basis.sourceDraft ||
        current.project !== basis.project ||
        current.editingBlocked
      )
        throw new Error('The project changed while the version was prepared. Try again.');
      requireFileReady();
      core.commitHistoryRestore(candidate);
      pcbSync.current.retainNativeSnapshot(core.getSnapshot().project!);
      setSelection([]);
      setSelected(null);
      setTool('select');
    } finally {
      signal.removeEventListener('abort', abort);
      if (sourcePreparation.current === control) sourcePreparation.current = null;
    }
  }
  const undoStep = useCallback(() => {
    try {
      if (core.undo()) setSelected(null);
    } catch (error) {
      reportError((error as Error).message);
    }
  }, [core, setSelected, reportError]);
  const redoStep = useCallback(() => {
    try {
      if (core.redo()) setSelected(null);
    } catch (error) {
      reportError((error as Error).message);
    }
  }, [core, setSelected, reportError]);
  function remove(targets: string[] = selection) {
    if (!doc || sourcePending || !targets.length) return false;
    const ids = targets.filter((id) => !selectedField(id));
    if (!ids.length) {
      reportError('Object names and component text fields cannot be deleted.');
      return false;
    }
    try {
      if (!commit(removeSelection(doc, ids))) return false;
      setSelected(null);
      return true;
    } catch (error) {
      reportError((error as Error).message);
      return false;
    }
  }
  function rotate() {
    if (doc && selection.length) commit(transformSelection(doc, selection, 'rotate'));
  }
  function requestSchematicMove() {
    if (!doc || sourcePending || (!selection.length && !activePinOwner && !selectedSheetPort)) return;
    setTool('select');
    setSchematicMoveRequest({
      id: ++moveRequestSequence.current,
      schematicId: doc.id,
      connected: false,
    });
  }
  function duplicate() {
    if (!doc || !selection.length || selectedSheetBlock) return;
    const result = duplicateSelection(doc, selection, undefined, reservedReferences);
    if (result.selection.length && commit(result.circuit)) setSelection(result.selection);
  }
  function copySelection(cut = false) {
    const snapshot = core.getSnapshot();
    if (!doc || selectedSheetBlock || snapshot.sourceDraft !== null || snapshot.editingBlocked)
      return;
    const ids = selection.filter((id) => !selectedField(id));
    if (!ids.length || (cut && (tool === 'annotate' || propertiesDraftPending()))) return;
    const clip = { doc: structuredClone(doc), ids };
    if (cut && !remove(ids)) return;
    setClipboard(clip);
  }
  function pasteSelection() {
    if (!doc || !clipboard || propertiesDraftPending()) return;
    const clip = clipboard;
    try {
      const result = pasteSchematicSelection(doc, clip.doc, clip.ids, undefined, reservedReferences);
      if (result.selection.length && commit(result.circuit)) setSelection(result.selection);
    } catch (error) {
      reportError((error as Error).message);
    }
  }
  async function save(
    saveAs = false,
    signal?: AbortSignal,
    actor: CapabilityActor = 'human',
  ): Promise<'saved' | 'cancelled' | Error> {
    if (!doc) return 'cancelled';
    pendingMotion.current?.finish();
    if (pendingBoardCommit.current && !pendingBoardCommit.current.aborted)
      return new Error('Wait for the Layout edit to finish or cancel it before saving.');
    if (nativeFileBusy.current || closingDocument.current)
      return new Error('A project file operation is already in progress.');
    const checkOrdinaryDrafts = () => {
      if (actor === 'agent' && directoryEditorRef.current.hasRestrictedDraft())
        throw new Error('Review pending model or log file edits in Source before saving.');
    };
    nativeFileBusy.current = true;
    setSavingProject(true);
    let wroteProject = false;
    try {
      checkOrdinaryDrafts();
      if (actor === 'agent' && drawingEditor.current?.draftRevision() != null)
        throw new Error('Review pending drawings and save them in the project editor.');
      let applied = await applySource(signal);
      if (!applied) throw new Error('Fix the source errors before saving.');
      if (actor === 'human' && drawingEditor.current) {
        preparingDrawingSave.current = true;
        try {
          await drawingEditor.current.prepareProjectSave(signal);
        } finally {
          preparingDrawingSave.current = false;
        }
        applied = core.getSnapshot().project;
        if (!applied) throw new Error('The project closed while preparing the drawings.');
      }
      const snapshot = await completeLayout(applied);
      signal?.throwIfAborted();
      // Carry the complete native Save packet through the private host adapter.
      const saveProject = {
        ...snapshot,
        nativeFiles: projectNativeFiles(snapshot, projectFilename(filename)),
      };
      let savedName = saveProject.nativeFiles.entry;
      const checkSaveBasis = () => {
        signal?.throwIfAborted();
        checkOrdinaryDrafts();
        const current = core.getSnapshot();
        if (current.project !== snapshot || current.sourceDraft !== null || current.editingBlocked)
          throw new Error(
            'The project changed while saving. Save again to include the latest edits.',
          );
      };
      await directoryObservation.save(undefined, { check: checkSaveBasis });
      checkSaveBasis();
      if (window.openpe) {
        const result = await window.openpe.save({
          fileId: fileId!,
          source: serializeProject(saveProject),
          name: filename,
          saveAs,
        });
        if (!result) return 'cancelled';
        wroteProject = true;
        if (saveAs) setGitDestination((current) => current + 1);
        savedName = result.name;
        setFilename(result.name);
        setLocalExample(result.localExample ?? (saveAs ? false : localExample));
      } else {
        const { assembly, primary, support } = prepareProjectDownloads(saveProject.nativeFiles);
        if (assembly) {
          const existing = browserAssembly.current;
          let bytes: Uint8Array;
          if (existing?.source === assembly.source) {
            bytes = new Uint8Array(await existing.archive.arrayBuffer());
          } else {
            const response = await api('model-cad/fcstd', {
              method: 'POST',
              body: JSON.stringify({ model: modelCadFromProject(saveProject) }),
              signal,
            });
            bytes = new Uint8Array(await response.arrayBuffer());
            if (readAssemblyArchive(bytes) !== assembly.source)
              throw new Error('The prepared FreeCAD document does not match the current Assembly.');
          }
          checkSaveBasis();
          downloadBytes(bytes, assembly.name, 'application/x-extension-fcstd');
        }
        for (const file of primary) downloadText(file.source, file.name);
        if (support) downloadBytes(support.bytes, support.name, 'application/zip');
        wroteProject = true;
      }
      if (projectRef.current !== snapshot || sourceDraftRef.current !== null) {
        throw new Error(
          'The project changed while saving. Save again to include the latest edits.',
        );
      }
      // Source follows the files actually written, including a Save as stem.
      const nativeFiles = projectNativeFiles(saveProject, savedName);
      if (!core.materialize(snapshot, { ...snapshot, nativeFiles }))
        throw new Error(
          'The project changed while saving. Save again to include the latest edits.',
        );
      core.setNativeEntryName(savedName);
      core.recordSaveBaseline();
      setDrawingSavedRevision(String(core.getSnapshot().revision));
      const savedSource = core.getSnapshot().source;
      setCleanSource(savedSource);
      cleanSourceRef.current = savedSource;
      directoryObservation.refresh();
      reportError('');
      return 'saved';
    } catch (e) {
      if (wroteProject) {
        core.clearSaveBaseline();
        cleanSourceRef.current = null;
        setCleanSource(null);
      }
      if (!confirmationRef.current) reportError((e as Error).message);
      return e as Error;
    } finally {
      nativeFileBusy.current = false;
      setSavingProject(false);
    }
  }
  async function exportFile(
    format: ProjectExportFormat,
    signal?: AbortSignal,
  ): Promise<'exported' | 'cancelled' | Error> {
    if (!project || !doc) return new Error('A project export is not available.');
    if (nativeFileBusy.current || closingDocument.current) {
      const error = new Error('A project file operation is already in progress.');
      reportError(error.message);
      return error;
    }
    nativeFileBusy.current = true;
    try {
      signal?.throwIfAborted();
      const applied = await applySource(signal);
      if (!applied) throw new Error('Fix the source errors before exporting.');
      const snapshot = format === 'netlist' ? applied : await completeLayout(applied);
      const checkExportBasis = () => {
        signal?.throwIfAborted();
        const current = core.getSnapshot();
        if (current.project !== snapshot || current.sourceDraft !== null || current.editingBlocked)
          throw new Error('The project changed while preparing the export. Try again.');
      };
      if (window.openpe) {
        checkExportBasis();
        const result = await window.openpe.exportProject({
          source: serializeProject(snapshot),
          name: filename,
          format,
        });
        if (!result) return 'cancelled';
      } else {
        const { exportProjectFile } = await import('@/lib/manufacturing-export');
        checkExportBasis();
        const output = exportProjectFile(snapshot, format, filename);
        downloadBytes(output.bytes, output.name, output.mime);
      }
      reportError('');
      return 'exported';
    } catch (e) {
      reportError((e as Error).message);
      return e as Error;
    } finally {
      nativeFileBusy.current = false;
    }
  }
  async function handleFileAction(action: Exclude<ProjectFileAction, 'reveal'>): Promise<boolean> {
    if (nativeFileBusy.current || closingDocument.current || confirmationRef.current) return false;
    if (action === 'close') {
      requestProjectClose();
      return false;
    }
    if (action === 'rename') {
      const current = core.getSnapshot().project;
      if (current)
        setRenameTarget({ kind: 'project', name: current.name ?? current.schematic.title });
      return false;
    }
    return (await save(action === 'save-as')) === 'saved';
  }
  function requestProjectClose() {
    if (confirmationRef.current || closingDocument.current) return;
    cancelPendingNavigation();
    if (!isCloseSnapshotUnsaved(readCloseSnapshot())) {
      void closeProject().catch((e) => {
        onSelectProject(documentId);
        reportError((e as Error).message);
      });
      return;
    }
    setModal(null);
    setConfirmError('');
    setConfirmation({ kind: 'close-project', action: closeProject });
  }
  const mayRevertProject = cleanSource !== null && unsaved && !coreSnapshot.editingBlocked;
  const revertUnavailable = coreSnapshot.editingBlocked ??
    (cleanSource === null ? 'No saved project state is available.' :
      !unsaved ? 'There are no unsaved project changes.' : undefined);
  const requestProjectRevert = useEditorAction(() => {
    if (
      !mayRevertProject ||
      schematicComposing.current ||
      editComposing.current ||
      nativeActionAvailability() !== true ||
      directoryEditorRef.current.saving
    )
      return;
    const revision = core.getSnapshot().revision;
    const baseline = cleanSourceRef.current;
    const destination = filenameRef.current;
    const grant = originRef.current.fileId;
    const { ordinaryDraftRevision, drawingDraftRevision } = readCloseSnapshot();
    setConfirmError('');
    setConfirmation({
      kind: 'revert-project',
      action: async () => {
        const latest = readCloseSnapshot();
        if (
          !originRef.current.active ||
          originRef.current.fileId !== grant ||
          filenameRef.current !== destination ||
          cleanSourceRef.current !== baseline ||
          core.getSnapshot().revision !== revision ||
          latest.ordinaryDraftRevision !== ordinaryDraftRevision ||
          latest.drawingDraftRevision !== drawingDraftRevision ||
          nativeFileBusy.current ||
          directoryEditorRef.current.saving ||
          schematicComposing.current ||
          editComposing.current
        )
          throw new Error('The project changed. Review the current edits and try again.');
        cancelPendingNavigation();
        const previous = core.getSnapshot().project;
        core.revertToSaveBaseline();
        const restored = core.getSnapshot().project;
        if (restored && restored !== previous) pcbSync.current.retainNativeSnapshot(restored);
        directoryEditorRef.current.discard();
        notePropertiesDrafts.current.clear();
        sheetPropertiesDrafts.current.clear();
        propertiesPending.current = false;
        setSchematicMoveRequest(null);
        setSelected(null);
        setTool('select');
        setDrawingPending(false);
        setModelDrawingBlocked(false);
        setEditorReset((current) => current + 1);
        reportError('');
        requestAnimationFrame(() => {
          if (!originRef.current.active || document.activeElement !== document.body) return;
          const target = drawingOpen
            ? drawingHost.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
            : workspaceElement.current?.querySelector<HTMLElement>(
                '.editor-view-switch [aria-pressed="true"]',
              );
          target?.focus({ preventScroll: true });
        });
      },
    });
  });
  const projectRevertAction = useMemo(
    () => (
      <ToolButton
        label="Revert project to last save"
        hint={revertUnavailable}
        disabled={!mayRevertProject}
        opensDialog
        onPointerDown={(event) => {
          if (schematicComposing.current || editComposing.current) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
            event.preventDefault();
        }}
        onKeyUp={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
            event.preventDefault();
        }}
        onClick={requestProjectRevert}
      >
        <RotateCcw size={17} aria-hidden="true" />
      </ToolButton>
    ),
    [mayRevertProject, requestProjectRevert, revertUnavailable],
  );
  async function closeProject() {
    if (closingDocument.current) return;
    if (nativeFileBusy.current || directoryObservation.saving)
      throw new Error('Wait for the project file operation to finish before closing.');
    closingDocument.current = true;
    core.setEditingBlocked('This project is closing.');
    capabilityHost.suspend('This project is closing.');
    try {
      if (!(await onCloseProject(documentId)))
        throw new Error('Another project is closing. Try again.');
    } catch (error) {
      closingDocument.current = false;
      core.setEditingBlocked(null);
      capabilityHost.resume();
      throw error;
    }
  }
  function cancelConfirmation() {
    if (confirmBusyRef.current) return;
    if (confirmation?.kind === 'close') cancelAppClose.current?.();
    setConfirmation(null);
    setConfirmError('');
  }
  async function finishConfirmation(saveFirst = false) {
    if (!confirmation || confirmBusyRef.current) return;
    confirmBusyRef.current = true;
    setPendingConfirmationAction(saveFirst ? 'save' : 'discard');
    setConfirmError('');
    try {
      if (saveFirst) {
        const result = await save();
        if (result !== 'saved') {
          setConfirmError(
            result === 'cancelled' ? 'Save cancelled. Your project is still open.' : result.message,
          );
          return;
        }
      }
      await confirmation.action(saveFirst);
      // A background edit may have queued a fresh review of this same project.
      setConfirmation((current) => (current === confirmation ? null : current));
    } catch (e) {
      setConfirmError((e as Error).message);
    } finally {
      confirmBusyRef.current = false;
      setPendingConfirmationAction(null);
    }
  }
  async function enterDocument(
    loaded: Project | (() => Promise<Project>),
    name: string,
    unsaved: boolean,
    brief = '',
    grant?: string,
    notice?: string,
    openKey?: string,
    reportOpening?: (status: LoadingStatus) => void,
    browserFile?: BrowserAssembly,
  ) {
    await onAddProject(
      loaded,
      name,
      unsaved,
      brief,
      grant,
      notice,
      openKey,
      reportOpening,
      browserFile,
    );
  }
  function open() {
    void openDocument();
  }
  async function runProjectOpen(
    initial: LoadingStatus | 'choosing',
    action: (report: (status: LoadingStatus) => void) => Promise<void>,
  ) {
    if (openingProject.current) return;
    const opener = document.activeElement;
    openingProject.current = true;
    setProjectOpeningStatus(initial);
    try {
      await action((status) =>
        setProjectOpeningStatus((current) => {
          if (!current) return null;
          return current === 'choosing' ? status : { ...current, ...status };
        }),
      );
    } catch (error) {
      reportError((error as Error).message);
    } finally {
      openingProject.current = false;
      setProjectOpeningStatus(null);
      if (opener instanceof HTMLElement || opener instanceof SVGElement)
        requestAnimationFrame(() => {
          if (
            contextActive.current &&
            opener.isConnected &&
            !openingProject.current &&
            document.activeElement === document.body
          )
            opener.focus({ preventScroll: true });
        });
    }
  }
  function openingProjectName(id: string) {
    return exampleList.sections
      .flatMap<{ id: string; title: string }>(({ examples }) => examples)
      .find((entry) => entry.id === id)?.title;
  }
  async function openDocument(recentId?: string) {
    const bridge = window.openpe;
    if (bridge) {
      const recentName = recentId ? openingProjectName(recentId) : undefined;
      await runProjectOpen(
        recentId
          ? {
              label: 'Reading project files',
              detail: recentName,
            }
          : 'choosing',
        async (report) => {
          const result = recentId
            ? await bridge.openRecent(recentId)
            : await bridge.open(({ stage, name }) =>
                report({
                  label: stage === 'reading' ? 'Reading project files' : 'Validating project files',
                  detail: name,
                }),
              );
          if (!result) return;
          if ('fileId' in result) {
            onSelectFile(result.fileId);
            return;
          }
          report({ label: 'Validating project', detail: result.name });
          const loaded = importDocument(result.source);
          report({
            label: 'Opening project',
            detail: loaded.name?.trim() || loaded.schematic.title.trim() || result.name,
          });
          const grant = await bridge.acceptOpen(result.openId);
          await enterDocument(loaded, result.name, false, '', grant);
          setScreen('workspace');
        },
      );
    } else if (!openingProject.current) fileInput.current?.click();
  }
  function newFile(example?: ExampleId, brief = '') {
    if (example?.startsWith('recent:')) {
      void openDocument(example);
      return;
    }
    const exampleTitle = example && homeExampleCatalog.find((entry) => entry.id === example)?.title;
    const name = example ? (exampleTitle ?? 'KiCad project') : DEFAULT_PROJECT_FILENAME;
    void runProjectOpen(
      {
        label: example ? 'Opening project' : 'Creating an empty project',
        detail: example ? (openingProjectName(example) ?? exampleTitle) : name,
      },
      async (report) => {
        if (example && onSelectExample(`example:${example}`)) return;
        const createNext = async () =>
          example
            ? (await import('@/lib/create-home-example')).createHomeExample(example)
            : createBlankProject();
        await enterDocument(
          createNext,
          name,
          false,
          brief,
          undefined,
          undefined,
          example ? `example:${example}` : undefined,
          report,
        );
      },
    );
  }
  async function openProperties(id: string) {
    if (
      !doc ||
      !active ||
      screen !== 'workspace' ||
      schematicComposing.current ||
      propertiesDraftPending()
    )
      return;
    const schematicId = doc.id;
    if (!(await changeView('canvas'))) return;
    const snapshot = core.getSnapshot();
    const sheet = snapshot.project ? findSchematic(snapshot.project, schematicId) : null;
    if (
      !contextActive.current ||
      current.current?.id !== schematicId ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      schematicComposing.current ||
      propertiesDraftPending() ||
      !sheet?.parts.some((part) => part.id === id)
    )
      return;
    showRightSidebar();
    setSchematicSectionOpen('properties', true);
    setCanvasSelection(visibleSchematicIds(sheet, layers).has(id) ? [id] : emptySelection);
    setPropertiesDismissed(false);
    setExplicitPropertiesId(null);
    setInspectedPartId(id);
    setTool('select');
    setModal(null);
    setPropertiesFocusRequest({ schematicId: sheet.id, objectId: id });
  }
  function openObjectProperties(id: string) {
    const outline = selectableOutlineIds?.has(id);
    const pinOwner = sheetPinOwners.get(id);
    if (
      !doc ||
      sourcePending ||
      schematicComposing.current ||
      (id !== activeSelection && propertiesDraftPending()) ||
      (!outline &&
        (pinOwner ? !layers.symbols || !selectionFilters.labels : !selectableIds?.has(id)))
    )
      return;
    const field = selectedField(id);
    const propertyId = field?.field === 'Sheetname' ? field.id : id;
    if (doc.parts.some((part) => part.id === id)) {
      openProperties(id);
      return;
    }
    if (
      !field &&
      !pinOwner &&
      !outline &&
      !sheetBlocks.some((block) => block.id === id) &&
      !doc.labels.some((label) => label.id === id) &&
      !doc.wires.some((wire) => wire.id === id) &&
      !schematicTexts(doc.original).some((note) => note.id === id)
    )
      return;
    setSelection([id]);
    setExplicitPropertiesId(propertyId);
    showRightSidebar();
    setSchematicSectionOpen('properties', true);
    setTool('select');
    setModal(null);
    setPropertiesFocusRequest({ schematicId: doc.id, objectId: propertyId });
  }
  function saveFields(
    ref: string,
    value: string,
    fields: Record<string, string>,
    partId = selected,
    sourceCircuit: Circuit | null = doc,
    footprintDetail?: FootprintDetail,
  ) {
    if (!sourceCircuit) return false;
    const selectedPart = sourceCircuit.parts.find((p) => p.id === partId);
    if (!selectedPart) return false;
    const d = structuredClone(sourceCircuit);
    for (const p of d.parts.filter((p) => p.ref === selectedPart.ref)) {
      p.ref = ref;
      p.value = value;
      p.fields = structuredClone(fields);
      if (p.raw)
        p.raw = p.raw.filter(
          (n) =>
            !Array.isArray(n) ||
            n[0] !== 'property' ||
            ['Reference', 'Value'].includes(val(n)) ||
            Object.hasOwn(fields, val(n)),
        );
    }
    const assignment = (fields.Footprint || '').trim();
    const previousAssignment = (partFields(selectedPart).Footprint || '').trim();
    const commitFields = () => {
      const accepted = commit(d);
      if (accepted && assignment !== previousAssignment && view === 'canvas')
        selectCommittedSchematicPart(sourceCircuit.id, selectedPart.id);
      return accepted;
    };
    if (
      footprintDetail &&
      !onlineFootprintLibrary(assignment) &&
      assignment !== previousAssignment
    ) {
      const latest = core.getSnapshot().project;
      if (!latest || findSchematic(latest, sourceCircuit.id) !== sourceCircuit) return false;
      const previous = pcbSync.current.sources.get(assignment);
      const restore = () => {
        if (previous) pcbSync.current.sources.set(assignment, previous);
        else pcbSync.current.sources.delete(assignment);
      };
      try {
        if (footprintDetail.id !== assignment)
          throw new Error('The selected footprint no longer matches this assignment.');
        pcbSync.current.sources.set(assignment, footprintDetail);
        if (!pcbSync.current.prepare(replaceSchematic(latest, d)))
          throw new Error('Wait for Layout synchronization before assigning this footprint.');
        const accepted = commitFields();
        if (!accepted) restore();
        return accepted;
      } catch (error) {
        restore();
        reportError((error as Error).message);
        return false;
      }
    }
    return commitFields();
  }
  function patchGeometry(
    key: 'x' | 'y' | 'rotation',
    input: string,
  ): { success: boolean; value: number } {
    const existing = doc!.parts.find((p) => p.id === selected)!;
    const limit = key === 'rotation' ? 360 : 100000;
    const value = Number(input);
    if (!input.trim() || !Number.isFinite(value) || Math.abs(value) > limit) {
      reportError(
        `${key === 'rotation' ? 'Rotation' : 'Position'} must be between ${-limit} and ${limit}${key === 'rotation' ? '°' : ' mm'}.`,
      );
      return { success: false, value: existing[key] };
    }
    let next: number;
    try {
      next = preparePartGeometry(key, value);
    } catch (error) {
      reportError((error as Error).message);
      return { success: false, value: existing[key] };
    }
    if (next !== existing[key]) {
      const d = structuredClone(doc!);
      d.parts.find((p) => p.id === selected)![key] = next;
      if (!commit(d)) return { success: false, value: existing[key] };
    }
    return { success: true, value: next };
  }
  function onApply(ops: Operation[], basis?: string) {
    const latest = current.current;
    if (!latest || (basis && circuitFingerprint(latest) !== basis)) {
      reportError('The schematic has changed. Ask your agent for a fresh proposal.');
      return false;
    }
    try {
      const next = applyProposal(latest, ops);
      if (!commit(next)) return false;
      return true;
    } catch (e) {
      reportError((e as Error).message);
      return false;
    }
  }
  const canUseEditCommands = useEditorAction(
    () =>
      active &&
      !editComposing.current &&
      !editorPreparation.current &&
      !modal &&
      !confirmation &&
      !core.getSnapshot().editingBlocked &&
      !hasOpenOverlay(),
  );
  const showSettings = useEditorAction(() => {
    if (canUseEditCommands()) setModal('settings');
  });
  useEffect(() => {
    if (!active) return;
    const start = () => {
      editComposing.current = true;
    };
    const end = () => {
      editComposing.current = false;
    };
    const commandKey = (event: KeyboardEvent) => {
      if (!isCommandModifier(event)) return;
      if (
        (editComposing.current || event.isComposing || event.keyCode === 229) &&
        ['a', 'c', 'f', 'v', 'x', 'y', 'z', ','].includes(event.key.toLowerCase())
      ) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (
        event.key !== ',' ||
        event.defaultPrevented ||
        event.altKey ||
        event.shiftKey ||
        !canUseEditCommands()
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) showSettings();
    };
    window.addEventListener('compositionstart', start, true);
    window.addEventListener('compositionend', end, true);
    window.addEventListener('blur', end);
    window.addEventListener('keydown', commandKey, true);
    return () => {
      end();
      window.removeEventListener('compositionstart', start, true);
      window.removeEventListener('compositionend', end, true);
      window.removeEventListener('blur', end);
      window.removeEventListener('keydown', commandKey, true);
    };
  }, [active, canUseEditCommands, showSettings]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      const input = ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable;
      if (
        !active ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        editComposing.current ||
        editorPreparation.current ||
        hasOpenOverlay()
      )
        return;
      if (isCommandModifier(e) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (screen === 'workspace') void save(e.shiftKey);
        return;
      }
      if (input || screen === 'plugins' || el.closest('.chat-panel')) return;
      if (e.altKey || drawingOpen) return;
      if (e.key === 'Escape') {
        setModal(null);
        if (view === 'canvas') setTool('select');
        setSelected(null);
        return;
      }
      if (modal) return;
      const k = e.key.toLowerCase();
      if (isCommandModifier(e)) {
        if (view === 'canvas' && tool === 'annotate' && !['o', 'a', 'c'].includes(k)) {
          e.preventDefault();
          return;
        }
        if (
          view === 'canvas' &&
          screen === 'workspace' &&
          el.matches('[data-testid="schematic-canvas"]')
        ) {
          if (!e.shiftKey && (k === 'c' || k === 'x')) {
            e.preventDefault();
            if (!e.repeat) copySelection(k === 'x');
            return;
          }
          if (!e.shiftKey && k === 'v') {
            e.preventDefault();
            if (!e.repeat) pasteSelection();
            return;
          }
          if (k === 'd') {
            e.preventDefault();
            duplicate();
            return;
          }
          if (k === 'a' && doc) {
            e.preventDefault();
            const visible = new Set([
              ...(selectableIds ?? []),
              ...(tool === 'annotate' ? [] : (selectableOutlineIds ?? [])),
            ]);
            setSelection(
              [...visible].filter((id) => {
                const field = selectedField(id);
                return !field || !visible.has(field.id);
              }),
            );
            return;
          }
        }
        if ((k === 'z' || (k === 'y' && !e.shiftKey)) && screen === 'workspace') {
          e.preventDefault();
          if (!e.repeat && !parasiticsVisible && canUseEditCommands()) {
            if (k === 'y' || e.shiftKey) redoStep();
            else undoStep();
          }
        }
        if (k === 'o') {
          e.preventDefault();
          void open();
        }
        return;
      }
      if (screen !== 'workspace' || !doc || view !== 'canvas') return;
      if (
        e.code === 'Space' &&
        !e.altKey &&
        !e.shiftKey &&
        view === 'canvas' &&
        el.matches('.canvas-wrap > svg')
      ) {
        e.preventDefault();
        if (!e.repeat) setFitKey((k) => k + 1);
        return;
      }
      if (k === 'v') setTool('select');
      if (tool === 'annotate' && ['r', 'x', 'y', 'delete', 'backspace'].includes(k)) {
        e.preventDefault();
        return;
      }
      if (k === 'h') setTool('hand');
      if (k === 'a') {
        e.preventDefault();
        setModal('library');
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const part = doc?.parts.find((p) => p.id === selected),
    label = doc?.labels.find((l) => l.id === selected),
    wire = doc?.wires.find((w) => w.id === selected);
  const activeField = selectedField(activeSelection);
  const selectedSheetId = activeField?.field === 'Sheetname' ? activeField.id : activeSelection;
  const sheetPropertiesId =
    activePinOwner ?? explicitPropertiesId ?? (canvasSelection.length === 1 ? selectedSheetId : null);
  const inspectedSheet = sheetBlocks.find(({ id }) => id === sheetPropertiesId);
  const inspectedSheetPinId = activePinOwner ? activeSelection ?? undefined : undefined;
  const note = useMemo<SchematicNoteTarget | null>(() => {
    if (!selected || !doc?.original) return null;
    if (!selectableOutlineIds?.has(selected)) {
      if (!selectableIds?.has(selected)) return null;
      const annotation = schematicTexts(doc.original).find((item) => item.id === selected);
      return annotation ? { kind: 'Annotation', shape: annotation } : null;
    }
    const box = schematicTextBoxes(doc.original).find((item) => item.id === selected);
    if (box) return { kind: 'Text box', shape: box };
    const line = schematicPolylines(doc.original).find((item) => item.id === selected);
    if (!line) return null;
    const rectangle = children(doc.original, 'rectangle').some(
      (node) => val(child(node, 'uuid')) === selected,
    );
    return { kind: rectangle ? 'Rectangle' : 'Polyline', shape: line };
  }, [doc?.original, selectableIds, selectableOutlineIds, selected]);
  const inspectedField = inspectedPartId || activeField?.field === 'Sheetname' ? null : activeField;
  const fieldPosition =
    doc && inspectedField && activeSelection ? objectPosition(doc, activeSelection) : null;
  const propertiesMounted =
    tool !== 'annotate' && (!wire || explicitPropertiesId === wire.id) && !propertiesDismissed;
  const propertiesVisible = view === 'canvas' && propertiesMounted;
  const propertiesPresented =
    propertiesVisible && active && screen === 'workspace' && rightSidebarVisible;
  const propertiesActive =
    propertiesPresented &&
    schematicSections.properties &&
    !modal &&
    !confirmation &&
    !sourcePending &&
    !coreSnapshot.editingBlocked;
  const powerMembers = useMemo(() => {
    const tag = componentTags.find(t => t.id === PULSIM_TAG);
    return powerSimulationAvailable && boardSchematic && tag?.componentIds.length
      ? tagMemberIds(boardSchematic.parts, tag)
      : undefined;
  }, [powerSimulationAvailable, boardSchematic, componentTags]);
  const powerMember = part && powerMembers?.has(part.id);
  const canEditProperties = () => propertiesActive && current.current === doc;
  const ruleTargetSheet = view === 'canvas' ? doc : project?.schematic;
  const canPickRuleTarget = Boolean(
    active &&
      screen === 'workspace' &&
      rightSidebarVisible &&
      !modal &&
      !confirmation &&
      sourceDraft === null &&
      !coreSnapshot.editingBlocked &&
      ((view === 'canvas' &&
        propertiesActive &&
        tool === 'select' &&
        !schematicMoveMode &&
        !schematicNavigationEligible) ||
        view === 'layout' ||
        view === '3d'),
  );
  const ruleTargetDocumentId = (kind: ComponentRuleTargetPicker['kind']) =>
    kind === 'pad' ? (view === 'layout' ? project?.pcb?.id : undefined) : ruleTargetSheet?.id;
  const [ruleTargetSession, setRuleTargetSession] = useState<RuleTargetPickSession | null>(null);
  const liveRuleTargetSession = useRef<RuleTargetPickSession | null>(null);
  const isCurrentRuleTargetSession = useEditorAction((session: RuleTargetPickSession) => {
    const snapshot = core.getSnapshot();
    return (
      liveRuleTargetSession.current === session &&
      canPickRuleTarget &&
      snapshot.revision === session.revision &&
      snapshot.sourceDraft === null &&
      !snapshot.editingBlocked &&
      view === session.view &&
      ruleTargetDocumentId(session.picker.kind) === session.documentId
    );
  });
  const startRuleTargetPick: StartComponentRuleTargetPick = useEditorAction((request) => {
    const snapshot = core.getSnapshot();
    const documentId = ruleTargetDocumentId(request.kind);
    if (
      !canPickRuleTarget ||
      !documentId ||
      snapshot.revision !== coreSnapshot.revision ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      editComposing.current ||
      !request.targetIds.length
    )
      return;
    liveRuleTargetSession.current?.picker.cancel();
    const eligible = new Set(request.targetIds);
    const aliases =
      request.kind === 'component' && ruleTargetSheet && componentRuleParts(ruleTargetSheet);
    const targetFor = (hitId: string) => {
      const id = (aliases && aliases.get(hitId)?.id) || hitId;
      return id && eligible.has(id) && isCurrentRuleTargetSession(session) ? id : null;
    };
    const disarm = () => {
      if (liveRuleTargetSession.current !== session) return false;
      liveRuleTargetSession.current = null;
      setRuleTargetSession(null);
      return true;
    };
    const session: RuleTargetPickSession = {
      view,
      documentId,
      revision: snapshot.revision,
      picker: {
        kind: request.kind,
        accepts: (id) => !!targetFor(id),
        select(id) {
          const target = targetFor(id);
          if (!target || editComposing.current || !disarm()) return false;
          request.onPick(target);
          return true;
        },
        cancel() {
          if (disarm()) request.onCancel();
        },
      },
    };
    liveRuleTargetSession.current = session;
    setRuleTargetSession(session);
    return () => {
      disarm();
    };
  });
  const currentRuleTargetPicker =
    canPickRuleTarget &&
    ruleTargetSession?.revision === coreSnapshot.revision &&
    ruleTargetSession.view === view &&
    ruleTargetSession.documentId === ruleTargetDocumentId(ruleTargetSession.picker.kind)
      ? ruleTargetSession.picker
      : undefined;
  useLayoutEffect(() => {
    if (!currentRuleTargetPicker && ruleTargetSession) ruleTargetSession.picker.cancel();
  }, [currentRuleTargetPicker, ruleTargetSession]);
  useEffect(() => {
    if (!currentRuleTargetPicker) return;
    function cancel(event: KeyboardEvent) {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        event.keyCode === 229 ||
        editComposing.current ||
        hasOpenOverlay()
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) currentRuleTargetPicker?.cancel();
    }
    window.addEventListener('keydown', cancel, true);
    return () => window.removeEventListener('keydown', cancel, true);
  }, [currentRuleTargetPicker]);
  function propertiesDraftPending() {
    const inspector = propertiesInspector.current;
    return (
      propertiesPending.current ||
      !!inspector?.querySelector('[data-pending-edit="true"]') ||
      Array.from(
        inspector?.querySelectorAll<HTMLInputElement>('input[aria-label="Net name"]') ?? [],
      ).some((input) => input.value !== input.defaultValue)
    );
  }
  const propertiesDeleteAction = !inspectedSheet && !inspectedField && (!note || note.kind === 'Annotation') ? (
    <PropertyDeleteButton
      text={!part}
      disabled={
        !propertiesActive || (!inspectedPartId && selection.every((id) => !!selectedField(id)))
      }
      onClick={() => remove(inspectedPartId ? [inspectedPartId] : selection)}
    />
  ) : undefined;

  function saveNetName(value: string): boolean {
    if (!canEditProperties() || !doc || !label) return false;
    if (!value.trim()) {
      reportError('Enter a net name.');
      return false;
    }
    if (value === label.text) return true;
    return commit(saveLabel(doc, { id: label.id, text: value }).circuit);
  }
  useEffect(() => {
    if (
      !propertiesFocusRequest ||
      !propertiesActive ||
      propertiesFocusRequest.schematicId !== doc?.id ||
      propertiesFocusRequest.objectId !==
        (inspectedSheetPinId || inspectedSheet?.id || inspectedPartId || activeSelection)
    )
      return;
    const inspector = propertiesInspector.current;
    (
      inspector?.querySelector<HTMLElement>(
        ':is(input:not([disabled]), textarea, select):not([inert] *)',
      ) ??
      inspector?.querySelector<HTMLElement>('button:not([disabled]):not([inert] *)')
    )?.focus({ preventScroll: true });
    setPropertiesFocusRequest(null);
  }, [
    propertiesFocusRequest, propertiesActive, doc?.id, inspectedSheetPinId,
    inspectedSheet?.id, inspectedPartId, activeSelection,
  ]);

  useEffect(() => {
    if (!active || screen !== 'workspace' || !project || datasheetReader) return;
    let cancelled = false;
    void import('@/lib/example-datasheets')
      .then((reader) => {
        if (!cancelled) {
          setDatasheetReader(reader);
        }
      })
      .catch(() => {
        if (!cancelled)
          reportError('Could not load IC datasheet references. Save your work and reload OpenPE.');
      });
    return () => {
      cancelled = true;
    };
  }, [active, screen, project?.id, datasheetReader]);

  async function readProjectDatasheet(signal?: AbortSignal) {
    const before = core.getSnapshot();
    signal?.throwIfAborted();
    const reader = await import('@/lib/example-datasheets');
    signal?.throwIfAborted();
    if (closingDocument.current || core.getSnapshot().revision !== before.revision)
      throw new Error('The project changed while reading IC specifications. Read it again.');
    return reader.projectDatasheetContext(before.project);
  }

  async function readProjectDatasheetPage(page: number, image: boolean, signal: AbortSignal) {
    const before = core.getSnapshot();
    const reference = await readProjectDatasheet(signal);
    if (!reference.record)
      throw new Error('No reviewed datasheet is bound to the current controller.');
    const result = await (
      await api('datasheets/page', {
        method: 'POST',
        body: JSON.stringify({ exampleId: reference.record.example.id, page, image }),
        signal,
      })
    ).json();
    signal.throwIfAborted();
    if (closingDocument.current || core.getSnapshot().revision !== before.revision)
      throw new Error('The project changed while reading the datasheet. Read it again.');
    return { ...result, projectId: reference.projectId, bindings: reference.bindings };
  }

  const preparedChatProject = useRef<{ source: string; project: unknown } | null>(null);
  const prepareChatProject = useCallback(() => {
    const { source } = core.getSnapshot();
    if (preparedChatProject.current?.source !== source) {
      const project = core.getSnapshot().project;
      const needsNativeBacking = project &&
        (hasSchematicHierarchy(project.schematic) || project.pcb?.groupLocks?.length);
      preparedChatProject.current = {
        source,
        project: agentWorkspaceProject(
          core.query('project.get'),
          needsNativeBacking ? core.getNativeFiles() : undefined,
        ),
      };
    }
    return preparedChatProject.current.project;
  }, [core]);
  useEffect(() => {
    // Keep Send current without parsing a whole unused Agent document on each edit.
    if (preparedChatProject.current?.source !== source) preparedChatProject.current = null;
  }, [source]);

  async function readWorkspaceContext(
    signal?: AbortSignal,
    purpose: 'query' | 'submission' | 'progressive' = 'query',
  ): Promise<AgentWorkspaceContext> {
    const state = core.getSnapshot();
    const schematic = state.project &&
      (findSchematic(state.project, current.current?.id ?? '') ?? state.project.schematic);
    if (!schematic) throw new Error('Open a project to read workspace content.');
    signal?.throwIfAborted();
    const reference = purpose === 'query' ? await readProjectDatasheet(signal) : undefined;
    if (
      core.getSnapshot().revision !== state.revision ||
      core.getSnapshot().sourceDraft !== state.sourceDraft ||
      contextActive.current !== active ||
      (current.current && current.current.id !== schematic.id)
    )
      throw new Error(
        'The project changed while preparing Agent context. Submit again.',
      );
    const includeResult = purpose !== 'progressive';
    const simulation =
      spiceAvailable && simulationOpened ? simulationAgentContext.current?.(includeResult) : null;
    const currentSimulation =
      simulation &&
      state.project &&
      simulation.circuitId === state.project.schematic.id &&
      simulation.basis === projectSchematicFingerprint(state.project)
        ? simulation
        : null;
    const board = state.project?.pcb;
    const layout = layoutAgentContext.current;
    const selectedLayoutIds = new Set<string>();
    if (view === 'layout' && board && layout?.boardId === board.id) {
      if (Array.isArray(layout.selection)) {
        for (const item of layout.selection) {
          if (typeof item?.id === 'string') selectedLayoutIds.add(item.id);
        }
      }
      if (typeof layout.inspectedPadId === 'string') selectedLayoutIds.add(layout.inspectedPadId);
    }
    const padPlacementRules =
      state.project && board
        ? captureAgentPadPlacementRules(
            board,
            getProjectPadPlacementRules(state.project).rules,
            selectedLayoutIds,
          )
        : undefined;
    const context: AgentWorkspaceContext = {
      version: 1,
      capturedAt: new Date().toISOString(),
      // The prepared object stays inside Chat's request serialization. Public
      // observations get their own project container from Core.
      project: purpose === 'query' ? agentProject(core.query('project.get')) : prepareChatProject(),
      ...(reference ? { icDatasheet: reference } : {}),
      ...(padPlacementRules ? { padPlacementRules } : {}),
      source: agentSource(state.sourceDraft, state.sourceError),
      ui: {
        active,
        view,
        activeSchematicId: schematic.id,
        selection,
      },
      simulation: !spiceAvailable
        ? { status: 'disabled' }
        : (currentSimulation ?? { status: 'not-opened' }),
      thermal: !thermalAvailable
        ? { status: 'disabled' }
        : (thermalAgentContext.current?.(includeResult) ?? { status: 'not-opened' }),
    };
    // Scoped tools read presentation and results on demand. A bridged Send
    // needs the current overview and never captures those details.
    if (purpose === 'progressive') return context;
    // Explicit observations read live Core files even while Source presentation
    // is hidden, retaining the selected resident filename and reference policy.
    const observedSourceFile = sourceFileFrom(core.getNativeFiles().files);
    return {
      ...context,
      ui: {
        ...context.ui,
        revision: String(state.revision),
        screen,
        mode: tool === 'annotate' ? 'annotation' : 'interaction',
        tool,
        inspectedPartId,
        filename,
        sourceFile: diskObservationSelected ? null : (observedSourceFile?.name ?? null),
        sourceReadOnly:
          diskObservationSelected ||
          observedSourceFile?.encoding === 'fcstd' ||
          (!!observedSourceFile && 'readOnly' in observedSourceFile && observedSourceFile.readOnly),
        dirty: nativeProjectDirty(state.project, cleanSourceRef.current, filenameRef.current),
        layers: displayLayers,
        selectionFilters,
        grid,
        gridSpacing,
        layoutGridSpacing,
        modelGridSpacing,
        viewport: schematicViewport.current?.id === schematic.id
          ? schematicViewport.current.viewport
          : null,
        modelView: pcb3DView.current,
        layoutView: layoutAgentContext.current,
        modal,
        projects: getProjects?.() ?? projects,
        presentation: active
          ? captureAgentPresentation()
          : { text: '', controls: [], drawings: [], truncated: false },
      },
    };
  }
  const capabilityPorts = useRef<WorkbenchCapabilityPorts>(null!);
  const nativeActionAvailability = () => {
    if (!active) return 'Activate the originating project before using project file operations.';
    if (closingDocument.current || core.getSnapshot().editingBlocked)
      return core.getSnapshot().editingBlocked || 'This project is closing.';
    if (nativeFileBusy.current) return 'Wait for the current project file operation to finish.';
    if (confirmationRef.current) return 'Finish the current project confirmation first.';
    return true;
  };
  resourcePorts.current = {
    available: nativeActionAvailability,
    drawingAvailable: () =>
      preparingDrawingSave.current ? active && !closingDocument.current : nativeActionAvailability(),
    spiceAvailable: () =>
      spiceAvailable || 'Install and enable SPICE in Plugins > Marketplace.',
    getFileId: () => (window.openpe ? fileId : undefined),
    chooseComponentModel:
      typeof window !== 'undefined' && typeof window.openpe?.chooseComponentModel === 'function'
        ? (id) => window.openpe!.chooseComponentModel(id)
        : undefined,
    chooseSpiceModel:
      typeof window !== 'undefined' && typeof window.openpe?.chooseSpiceModel === 'function'
        ? (id, library) => window.openpe!.chooseSpiceModel(id, library)
        : undefined,
    inspectSpiceModel:
      typeof window !== 'undefined' && typeof window.openpe?.inspectSpiceModel === 'function'
        ? (id, library) => window.openpe!.inspectSpiceModel(id, library)
        : undefined,
  };
  projectFilePorts.current = {
    revision: () => String(core.getSnapshot().revision),
    available: (write) => {
      const available = nativeActionAvailability();
      if (available !== true) return available;
      if (!window.openpe || !fileId)
        return 'Open the desktop project to access its directory files.';
      if (write && core.getSnapshot().sourceDraft !== null)
        return 'Apply native Source edits before changing project directory files.';
      return true;
    },
    files: directoryObservation.capabilities,
  };
  capabilityPorts.current = {
    revision: () => String(core.getSnapshot().revision),
    beforeAgentCommand: (id, input) => {
      if (id === 'workbench.sourceFile') return;
      const snapshot = core.getSnapshot();
      assertAgentSourceDraftSafe(snapshot);
      if (
        snapshot.sourceDraft !== null &&
        ((id === 'workbench.view' && input.view !== 'source') ||
          (id === 'workbench.panel' && ['layers', 'history'].includes(String(input.panel))) ||
          ['simulation.show', 'powerSimulation.show', 'thermal.show'].includes(id))
      )
        throw new Error('Apply the pending Source edits before changing the workspace view.');
    },
    state: (signal) => (doc ? readWorkspaceContext(signal) : core.query('project.snapshot')),
    datasheet: readProjectDatasheet,
    datasheetPage: readProjectDatasheetPage,
    view: changeView,
    sourceFile: {
      available: () => {
        const available = nativeActionAvailability();
        if (available !== true) return available;
        return (
          (sourceVisible && !modal && !!core.getSnapshot().project) ||
          'Open the active Source editor before selecting a file.'
        );
      },
      select: (name) => {
        if (
          !core.getNativeFiles().files.some((file) => file.name === name) &&
          !directoryObservation.files.some((file) => file.name === name)
        )
          throw new Error('Choose an exact filename from the current Source file list.');
        setSelectedSourceFile(name);
      },
    },
    selection: (ids) => {
      if (!doc) throw new Error('Open a schematic before selecting objects.');
      const visible = selectableSchematicIds(doc, layers, selectionFilters);
      if (ids.some((id) => !visible.has(id)))
        throw new Error(
          'Choose visible objects allowed by the active schematic selection filters.',
        );
      setSelection(ids);
    },
    panel: async (panel, signal) => {
      if (panel === 'layers') {
        if (!(await changeView('canvas', signal)))
          throw new Error('Apply valid Source edits before opening schematic layers.');
        setModal(null);
        showRightSidebar();
        setSchematicSectionOpen('visualization', true);
      } else if (panel === 'history') {
        if (!(await openProjectHistory(signal)))
          throw new Error('Apply valid Source edits before opening Git.');
      } else setModal(panel);
    },
    save: (saveAs, actor, signal) => save(saveAs, signal, actor),
    export: async (format, signal) => {
      const result = await exportFile(format, signal);
      if (result instanceof Error) throw result;
      return result;
    },
    projectActions: {
      available: (action) => {
        const available = nativeActionAvailability();
        if (available !== true) return available;
        if ((action === 'close' || action === 'reveal') && !projectRef.current)
          return 'Open a project before using this file action.';
        if (directoryEditorRef.current.saving) return 'Wait for the project file write to finish.';
        return window.openpe ? true : 'Use the desktop app for project file operations.';
      },
      examples: async (signal) => {
        signal.throwIfAborted();
        const result = await window.openpe!.listExamples();
        signal.throwIfAborted();
        listedExampleIds.current = new Set(result.entries.map((entry) => entry.id));
        return result;
      },
      request: (action, signal, exampleId) => {
        signal.throwIfAborted();
        if (action === 'new') newFile();
        else if (action === 'open') open();
        else if (action === 'close') requestProjectClose();
        else if (action === 'reveal') onProjectAction(documentId, 'reveal');
        else {
          // Host resolves the current identity again before issuing any grant.
          if (!exampleId || !listedExampleIds.current.has(exampleId))
            throw new Error('Choose an example from the current project.examples list.');
          newFile(exampleId);
        }
      },
      failed: reportError,
    },
    enclosureExportAvailable: () => {
      const state = core.getSnapshot();
      if (!state.project?.pcb) return 'Open a PCB layout before exporting STEP.';
      if (state.sourceDraft !== null) return 'Apply Source edits before exporting STEP.';
      if (state.editingBlocked) return state.editingBlocked;
      if (!modelCadFromProject(state.project)?.objects.length)
        return 'Create a CAD solid before exporting STEP.';
      if (!active || screen !== 'workspace' || view !== '3d')
        return 'Open Assembly before exporting STEP.';
      if (!window.openpe) return 'Use the desktop app to export STEP from Assembly.';
      return true;
    },
    enclosureExport: async (signal) => {
      signal.throwIfAborted();
      const availability = capabilityPorts.current.enclosureExportAvailable!();
      if (availability !== true)
        throw new Error(
          typeof availability === 'string' ? availability : 'STEP export is unavailable in Assembly.',
        );
      if (nativeFileBusy.current || closingDocument.current)
        throw new Error('A project file operation is already in progress.');
      const current = core.getSnapshot().project!;
      nativeFileBusy.current = true;
      try {
        signal.throwIfAborted();
        const result = await window.openpe!.exportEnclosure({ source: serializeProject(current) });
        signal.throwIfAborted();
        return result;
      } finally {
        nativeFileBusy.current = false;
      }
    },
    historyList: async (offset) => {
      if (!fileId || !window.openpe)
        throw new Error('Open the desktop project to access local version history.');
      return window.openpe.historyList({ fileId, offset });
    },
    historyRead: async (id) => {
      if (!fileId || !window.openpe)
        throw new Error('Open the desktop project to access local version history.');
      return serializeProject(parseProject(await window.openpe.historyRead({ fileId, id })));
    },
    historyCreate: async (message) => {
      const snapshot = core.getSnapshot();
      if (snapshot.sourceDraft !== null)
        throw new Error('Apply Source edits before creating a version.');
      if (!fileId || !window.openpe)
        throw new Error('Open the desktop project to access local version history.');
      if (nativeFileBusy.current || closingDocument.current)
        throw new Error('A project file operation is already in progress.');
      nativeFileBusy.current = true;
      try {
        return await window.openpe.historyCreate({ fileId, source: snapshot.source, message });
      } finally {
        nativeFileBusy.current = false;
      }
    },
    historyRestore: async (id, signal, file, actor) => {
      signal.throwIfAborted();
      const available = nativeActionAvailability();
      if (available !== true) throw new Error(String(available));
      if (!window.openpe || !fileId)
        throw new Error('Open the desktop project to access local version history.');
      const basis = core.getSnapshot();
      if (basis.sourceDraft !== null)
        throw new Error('Apply Source edits before restoring a version.');
      nativeFileBusy.current = true;
      try {
        const restored = await window.openpe.historyRead({ fileId, id });
        signal.throwIfAborted();
        if (!originRef.current.active || originRef.current.fileId !== fileId)
          throw new Error('The originating project changed while the version was read. Try again.');
        const current = core.getSnapshot();
        if (
          current.revision !== basis.revision ||
          current.sourceDraft !== null ||
          current.editingBlocked
        )
          throw new Error('The project changed while the version was read. Try again.');
        await restoreProjectVersion(restored, signal, file, actor);
      } finally {
        nativeFileBusy.current = false;
      }
    },
    simulation: async (visible, signal) => {
      if (!spiceAvailable)
        throw new Error('Install and enable SPICE in Plugins > Marketplace.');
      if (!active && visible) throw new Error('Activate this project before opening Simulation.');
      if (!visible) {
        setSchematicAnalysis((current) => current === 'spice' ? null : current);
        return { visible: false };
      }
      if (!(await changeView('canvas', signal)))
        throw new Error('Apply valid Source edits before opening Simulation.');
      setScreen('workspace');
      showRightSidebar();
      setSimulationOpened(true);
      setSchematicAnalysis('spice');
      setTool('select');
      setModal(null);
      // Lazy mounting is a presentation boundary. Do not report readiness until
      // the plugin has registered its current visible state and commands.
      const started = performance.now();
      while (true) {
        signal.throwIfAborted();
        if (capabilityHost.catalog().some((item) => item.id === 'simulation.status')) {
          const state = (await capabilityHost.query('simulation.status')) as AgentSimulationContext;
          if (state.settingsVisible) return { visible: true };
        }
        if (performance.now() - started > 15000)
          throw new Error('Simulation could not open. Try again.');
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    },
    powerSimulation: {
      available: () => powerSimulationAvailable || 'Install and enable Pulsim in Plugins > Marketplace.',
      show: async (visible, signal) => {
        if (!visible) {
          setSchematicAnalysis((current) => current === 'power' ? null : current);
          return { visible: false };
        }
        if (!active) throw new Error('Activate this project before opening Pulsim.');
        if (core.getSnapshot().sourceDraft !== null || !(await changeView('canvas', signal)))
          throw new Error('Apply Source edits before opening Pulsim.');
        signal.throwIfAborted();
        setScreen('workspace');
        showRightSidebar();
        setPowerSimulationOpened(true);
        setSchematicAnalysis('power');
        setTool('select');
        setModal(null);
        const started = performance.now();
        while (performance.now() - started < 15000) {
          signal.throwIfAborted();
          if (capabilityHost.catalog().some((item) => item.id === 'powerSimulation.status')) {
            const state = await capabilityHost.query('powerSimulation.status') as { settingsVisible: boolean; loading: boolean };
            if (state.settingsVisible && !state.loading) return { visible: true };
          }
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
        throw new Error('Pulsim could not open. Try again.');
      },
    },
    thermal: async (visible, signal) => {
      if (!thermalAvailable)
        throw new Error('Install and enable Layout Thermal in Plugins > Marketplace.');
      if (!visible) {
        closeThermal();
        return { visible: false };
      }
      if (!active) throw new Error('Activate this project before opening Layout Thermal.');
      if (sourcePending) throw new Error('Apply Source edits before opening Layout Thermal.');
      if (!projectRef.current?.pcb)
        throw new Error('Open a PCB layout before opening Layout Thermal.');
      if (!(await changeView('layout', signal)))
        throw new Error('Apply valid Source edits before opening Layout Thermal.');
      setScreen('workspace');
      showRightSidebar();
      setThermalOpened(true);
      setLayoutAnalysis('thermal');
      setModal(null);
      const started = performance.now();
      while (true) {
        signal.throwIfAborted();
        if (capabilityHost.catalog().some((item) => item.id === 'thermal.status')) {
          const status = (await capabilityHost.query('thermal.status')) as { visible?: boolean };
          if (status.visible) return { visible: true };
        }
        if (performance.now() - started > 15000)
          throw new Error('Layout Thermal could not open. Try again.');
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    },
  };
  useEffect(
    () => registerWorkbenchCapabilities(capabilityHost, () => capabilityPorts.current),
    [capabilityHost],
  );
  useEffect(() => {
    capabilityHost.emit('workbench.changed', {
      revision: String(coreSnapshot.revision),
      screen,
      view,
      activeSchematicId: doc?.id ?? null,
      selected: selection.slice(0, 256),
      selectionCount: selection.length,
      modal,
      sourcePending,
    });
  }, [
    capabilityHost,
    coreSnapshot.revision,
    screen,
    view,
    doc?.id,
    selection,
    modal,
    sourcePending,
  ]);
  const canExportBoard = Boolean(project?.pcb);
  const canExportModel = Boolean(modelCad?.objects.length);
  function editMenu(origin: EditTarget | null, mac: boolean) {
    if (
      !active ||
      modal ||
      confirmation ||
      core.getSnapshot().editingBlocked ||
      editComposing.current
    )
      return [];
    const target = visibleEditTarget(origin) ? origin : null;
    const text = textEditTarget(target);
    const writable = Boolean(text && writableText(text));
    const inConversation = Boolean(target?.closest('.chat-panel'));
    const design = screen === 'workspace' && Boolean(doc) && !text && !inConversation;
    const snapshot = core.getSnapshot();
    const canEditDesign = design && !parasiticsVisible && snapshot.sourceDraft === null;
    const schematic = canEditDesign && view === 'canvas' && tool !== 'annotate';
    const picked = schematic && selection.some((id) => !selectedField(id));
    const mutableSelection = picked && !propertiesDraftPending();
    const drawing = canEditDesign
      ? (workspaceElement.current?.querySelector<EditTarget>(
          '.file-editor-surface:not([hidden]) :is([data-testid="schematic-canvas"], [data-testid="layout-canvas"], .pcb-model-canvas)',
        ) ?? null)
      : null;
    const layoutSelect = view === 'layout' && drawing?.dataset.layoutEdit === 'select';
    const drawingDelete = layoutSelect
      ? Number(drawing?.dataset.layoutSelectionCount) > 0
      : view === '3d' && drawing?.dataset.cadDeleteAvailable === 'true';
    const modifier = mac ? 'Meta' : 'Control';
    function runText(command: Parameters<typeof runTextEdit>[1]) {
      if (!text) return;
      void runTextEdit(text, command, mac, canUseEditCommands).catch(() => {
        if (canUseEditCommands() && document.activeElement === text)
          reportError('Could not access the clipboard.');
      });
    }
    function runDesign(action: () => void) {
      if (!canUseEditCommands() || core.getSnapshot().sourceDraft !== null) return;
      if (visibleEditTarget(drawing)) drawing.focus({ preventScroll: true });
      action();
    }
    function runHistory(redo: boolean) {
      runDesign(() => {
        if (drawing) dispatchEditKey(drawing, redo ? (mac ? 'Z' : 'y') : 'z', mac, mac && redo);
        else if (redo) redoStep();
        else undoStep();
      });
    }
    return [
      {
        label: 'Undo',
        keyShortcuts: `${modifier}+Z`,
        disabled: !writable && !(canEditDesign && (snapshot.canUndo || drawing?.dataset.wireUndo)),
        run: () => (text ? runText('undo') : runHistory(false)),
      },
      {
        label: 'Redo',
        keyShortcuts: mac ? 'Meta+Shift+Z' : 'Control+Y',
        disabled: !writable && !(canEditDesign && (snapshot.canRedo || drawing?.dataset.wireRedo)),
        run: () => (text ? runText('redo') : runHistory(true)),
      },
      {
        label: 'Cut',
        keyShortcuts: `${modifier}+X`,
        separatorBefore: true,
        disabled: !writable && (!mutableSelection || selectedSheetBlock),
        run: () => (text ? runText('cut') : runDesign(() => copySelection(true))),
      },
      {
        label: 'Copy',
        keyShortcuts: `${modifier}+C`,
        disabled: !text && (!picked || selectedSheetBlock),
        run: () => (text ? runText('copy') : runDesign(copySelection)),
      },
      {
        label: 'Paste',
        keyShortcuts: `${modifier}+V`,
        disabled: !writable && !(schematic && clipboard && !propertiesDraftPending()),
        run: () => (text ? runText('paste') : runDesign(pasteSelection)),
      },
      {
        label: 'Delete',
        keyShortcuts: 'Delete',
        disabled: !writable && !mutableSelection && !drawingDelete,
        run: () =>
          text
            ? runText('forwardDelete')
            : runDesign(() => {
                if (view === 'canvas') remove();
                else if (drawing) dispatchEditKey(drawing, 'Delete');
              }),
      },
      {
        label: 'Select all',
        keyShortcuts: `${modifier}+A`,
        separatorBefore: true,
        disabled:
          !text &&
          !(layoutSelect || (schematic && (selectableIds?.size || selectableOutlineIds?.size))),
        run: () =>
          text
            ? runText('selectAll')
            : runDesign(() => {
                if (drawing) dispatchEditKey(drawing, 'a', mac);
              }),
      },
      ...(screen === 'workspace' && doc
        ? [
            {
              label: 'Find',
              keyShortcuts: `${modifier}+F`,
              run: () => {
                if (!canUseEditCommands()) return;
                if (target && target !== document.body) target.focus({ preventScroll: true });
                openPanelFind();
              },
            },
          ]
        : []),
      ...(schematic && selection.length
        ? [
            {
              label: 'Duplicate',
              separatorBefore: true,
              disabled: selectedSheetBlock,
              run: () => runDesign(duplicate),
            },
            { label: 'Move', run: () => runDesign(requestSchematicMove) },
            { label: 'Rotate', disabled: !mutableSelection, run: () => runDesign(rotate) },
            {
              label: 'Mirror horizontally',
              disabled: !mutableSelection,
              run: () => runDesign(() => commit(transformSelection(doc!, selection, 'mirrorY'))),
            },
            {
              label: 'Mirror vertically',
              disabled: !mutableSelection,
              run: () => runDesign(() => commit(transformSelection(doc!, selection, 'mirrorX'))),
            },
          ]
        : []),
      ...(schematic && (activePinOwner || (selectedSheetPort && !selection.length))
        ? [{ label: 'Move', disabled: propertiesDraftPending(), run: () => runDesign(requestSchematicMove) }]
        : []),
      {
        label: 'Settings',
        keyShortcuts: `${modifier}+,`,
        separatorBefore: true,
        run: showSettings,
      },
    ];
  }
  const titlebarMenus: TitlebarMenu[] = [
    {
      label: 'File',
      items: [
        { label: 'New project', run: () => newFile() },
        {
          label: 'Open project',
          run: () => {
            void open();
          },
        },
        ...exampleList.sections
          .filter((section) => section.examples.length > 0)
          .map((section, index) => ({
            label: section.title,
            separatorBefore: index === 0,
            items: section.examples.map((example) => ({
              label: example.title,
              run: () => newFile(example.id),
            })),
          })),
        ...(doc
          ? [
              {
                label: 'Save',
                disabled: savingProject,
                separatorBefore: true,
                run: () => {
                  void save();
                },
              },
              {
                label: 'Save as',
                disabled: savingProject,
                run: () => {
                  void save(true);
                },
              },
              {
                label: 'Export',
                items: projectExportFormats
                  .filter(
                    ({ id }) =>
                      id === 'netlist' || (canExportBoard && (id !== 'scad' || canExportModel)),
                  )
                  .map(({ id, label }) => ({
                    label,
                    run: () => {
                      void exportFile(id);
                    },
                  })),
              },
              {
                label: 'Revert project to last save',
                disabled: !mayRevertProject,
                run: requestProjectRevert,
              },
              ...(sourceVisible
                ? [
                    {
                      label: 'Discard changes',
                      separatorBefore: true,
                      disabled: !selectedSourcePending || sourceDraftActionsBlocked,
                      run: () => onSourceDiscard(),
                    },
                    {
                      label: 'Refresh project files',
                      disabled: !canRefreshProjectFiles,
                      run: () => {
                        if (!editComposing.current) directoryObservation.refresh();
                      },
                    },
                  ]
                : []),
              {
                label: 'Close project',
                separatorBefore: true,
                disabled: savingProject,
                run: requestProjectClose,
              },
            ]
          : []),
      ],
    },
    {
      label: 'View',
      items: [
        {
          label: 'Home',
          run: () => {
            cancelPendingNavigation();
            setScreen('home');
          },
        },
        { label: 'Plugins', run: openPlugins },
        ...(doc
          ? [
              {
                label: editorViewLabels.canvas,
                separatorBefore: true,
                run: async () => {
                  if (await changeView('canvas', undefined, true)) setScreen('workspace');
                },
              },
              {
                label: editorViewLabels.layout,
                run: async () => {
                  if (await changeView('layout', undefined, true)) setScreen('workspace');
                },
              },
              {
                label: editorViewLabels['3d'],
                run: async () => {
                  if (await changeView('3d', undefined, true)) setScreen('workspace');
                },
              },
              {
                label: editorViewLabels.source,
                run: async () => {
                  if (await changeView('source', undefined, true)) setScreen('workspace');
                },
              },
            ]
          : []),
        ...(screen === 'workspace' && doc
          ? [
              ...(view === 'canvas'
                ? [
                    {
                      label: 'Sheet hierarchy',
                      items: pages.map(({ circuit, parentId }) => ({
                        label: parentId
                          ? schematicPagePath(pages, circuit.id)
                              .slice(1)
                              .map(({ name }) => name)
                              .join(' › ')
                          : 'Home',
                        run: () => requestAnimationFrame(() => navigateSheet(circuit.id)),
                      })),
                    },
                  ]
                : []),
              {
                label: sidebarVisible ? 'Hide left panel' : 'Show left panel',
                run: toggleSidebar,
                separatorBefore: true,
              },
              ...(rightSidebarAvailable
                ? [
                    {
                      label: rightSidebarVisible ? 'Hide right panel' : 'Show right panel',
                      run: toggleRightSidebar,
                    },
                  ]
                : []),
            ]
          : []),
      ],
    },
    {
      label: 'Help',
      items: [{ label: 'About OpenPE', run: () => setModal('about') }],
    },
  ];
  const canvasProperties = useEditorAction(openObjectProperties);
  const canvasDelete = useEditorAction(remove);
  const schematicAgentRun = useRef<AbortController | null>(null);
  const [schematicAgentBusy, setSchematicAgentBusy] = useState(false);
  const [schematicAgentStatus, setSchematicAgentStatus] = useState('');
  const [organizationMotion, setOrganizationMotion] = useState<{ from: Circuit; to: Circuit }>();
  useEffect(() => {
    setSchematicAgentStatus('');
    setOrganizationMotion(undefined);
    return () => schematicAgentRun.current?.abort();
  }, [active, screen, view, doc?.id, drawingOpen]);
  useEffect(() => {
    if (!schematicAgentStatus || schematicAgentBusy) return;
    const timer = window.setTimeout(() => setSchematicAgentStatus(''), 2400);
    return () => window.clearTimeout(timer);
  }, [schematicAgentStatus, schematicAgentBusy]);
  const [pendingSheetFocus, setPendingSheetFocus] = useState<{ id: string; fit: boolean } | null>(
    null,
  );
  const canNavigateSheets = useEditorAction(() => {
    const live = core.getSnapshot();
    return (
      active &&
      screen === 'workspace' &&
      view === 'canvas' &&
      !!live.project &&
      !modal &&
      !confirmation &&
      !hasOpenOverlay() &&
      live.sourceDraft === null &&
      !live.editingBlocked &&
      !schematicComposing.current &&
      !editComposing.current
    );
  });
  const navigateSheet = useEditorAction((id: string) => {
    if (!canNavigateSheets() || id === doc?.id || !pages.some((page) => page.circuit.id === id))
      return;
    if (propertiesDraftPending()) {
      reportError('Apply or discard the Properties edits before changing sheets.');
      return;
    }
    cancelPendingNavigation();
    setRuleFocus(null);
    setSchematicMoveRequest(null);
    if (tool === 'place-sheet') setTool('select');
    setPendingSheetFocus({ id, fit: false });
    setSchematicFileId(id);
  });
  const sheetNavigation = {
    pages,
    currentId: doc?.id ?? '',
    disabled: sourcePending || !!coreSnapshot.editingBlocked,
    composing: schematicComposing,
    onNavigate: navigateSheet,
  };
  useLayoutEffect(() => {
    if (!pendingSheetFocus) return;
    setPendingSheetFocus(null);
    if (doc?.id !== pendingSheetFocus.id || !canNavigateSheets()) return;
    const canvas =
      workspaceElement.current?.querySelector<SVGSVGElement>('[data-testid="schematic-canvas"]') ??
      null;
    if (!visibleEditTarget(canvas)) return;
    canvas.focus({ preventScroll: true });
    // A remounted canvas restores its saved viewport before it receives an explicit Fit.
    if (pendingSheetFocus.fit) setFitKey((key) => key + 1);
  }, [pendingSheetFocus, doc?.id, canNavigateSheets]);
  const openSheetBlock = useEditorAction((blockId: string) => {
    const target = pages.find((page) => page.parentId === doc?.id && page.blockId === blockId);
    if (target) navigateSheet(target.circuit.id);
  });
  const runSchematicAgent = useEditorAction(
    async (action: SchematicAgentAction, instructions: string) => {
      if (schematicAgentRun.current) return;
      if (!doc || !boardSchematic || !canNavigateSheets() || propertiesDraftPending())
        throw new Error('Apply pending edits before running an Agent action.');
      if (!agents.some((agent) => agent.id === provider && agent.available))
        throw new Error('Choose an available Agent in Settings to run this action.');
      const control = new AbortController();
      schematicAgentRun.current = control;
      setSchematicAgentBusy(true);
      setSchematicAgentStatus(action.running);
      const sheet = doc;
      const revision = core.getSnapshot().revision;
      const checkCurrent = () => {
        control.signal.throwIfAborted();
        if (
          !canNavigateSheets() ||
          current.current?.id !== sheet.id ||
          core.getSnapshot().revision !== revision ||
          propertiesDraftPending()
        )
          throw new Error('The active schematic changed during the Agent action.');
      };
      try {
        const workspace = await readWorkspaceContext(control.signal, 'progressive');
        checkCurrent();
        const model = cachedAgentModel(provider, models[provider] || '');
        const applied = await requestSchematicAction({
          action,
          instructions,
          sheet,
          parts: boardSchematic.parts,
          tags: componentTags,
          basis: circuitFingerprint(sheet),
          workspace,
          provider,
          model: models[provider] || model?.id,
          effort: model?.efforts?.includes('low') ? 'low' : undefined,
          signal: control.signal,
          query: (name, input) => {
            checkCurrent();
            return chatCapabilities.query(name, input, { signal: control.signal });
          },
          apply: (plan) => {
            checkCurrent();
            const result = core.execute(action.command, plan, {
              expectedRevision: revision,
              signal: control.signal,
            });
            if (action.command === 'schematic.organize') {
              const project = core.getSnapshot().project;
              const next = project && findSchematic(project, sheet.id);
              if (next && next !== sheet) setOrganizationMotion({ from: sheet, to: next });
            }
            return result;
          },
        });
        if (!control.signal.aborted)
          setSchematicAgentStatus(
            applied && core.getSnapshot().revision !== revision
              ? action.complete
              : action.unchanged,
          );
      } catch (error) {
        setSchematicAgentStatus('');
        if (!control.signal.aborted) throw error;
      } finally {
        if (schematicAgentRun.current === control) {
          schematicAgentRun.current = null;
          setSchematicAgentBusy(false);
        }
      }
    },
  );
  const agentMenuActions = useMemo<CanvasMenuAction[]>(
    () =>
      schematicAgentActions.map((action) => ({
        id: action.command,
        group: 'agent',
        label: action.label,
        icon: action.icon,
        run: (prompt = '') => runSchematicAgent(action, prompt),
      })),
    [runSchematicAgent],
  );
  const createSubsheet = useEditorAction((ids: string[]) => {
    if (!doc || !canNavigateSheets() || pages.length >= maxSchematicPages) return;
    if (propertiesDraftPending()) {
      reportError('Apply or discard the Properties edits before creating a subsheet.');
      return;
    }
    const result = core.execute('schematic.sheet.extract', { schematicId: doc.id, ids }) as { blockId: string };
    setSelected(result.blockId);
  });
  const placeSubsheet = useEditorAction((position: Point) => {
    const snapshot = core.getSnapshot();
    if (
      !doc ||
      !snapshot.project ||
      tool !== 'place-sheet' ||
      !canNavigateSheets() ||
      pages.length >= maxSchematicPages ||
      findSchematic(snapshot.project, doc.id) !== doc
    ) return false;
    if (propertiesDraftPending()) {
      reportError('Apply or discard the Properties edits before placing a subsheet.');
      return false;
    }
    const result = core.execute('schematic.sheet.create', {
      schematicId: doc.id,
      ...newSubsheetIdentity(doc),
      position,
      pins: [],
    }, { expectedRevision: snapshot.revision }) as { blockId: string };
    setSelected(result.blockId);
    return true;
  });
  const applySheetEdit = useEditorAction((details: SheetDetails) => {
    if (!doc || !inspectedSheet || !canEditProperties() || schematicComposing.current || editComposing.current)
      throw new Error('Sheet properties are unavailable.');
    core.execute('schematic.sheet.update', { schematicId: doc.id, blockId: inspectedSheet.id, ...details },
      { expectedRevision: core.getSnapshot().revision });
  });
  const addSheetPin = useEditorAction(() => {
    if (!doc || !inspectedSheet || !canEditProperties()) return;
    const sheet = inspectedSheet;
    const childPage = pages.find(({ blockId, parentId }) => blockId === sheet.id && parentId === doc.id);
    const ports = childPage ? schematicSheetPorts(childPage.circuit) : [];
    const names = new Set([...sheet.pins, ...ports].map(({ name }) => name));
    let index = 1;
    while (names.has(`Pin ${index}`)) index++;
    const name = `Pin ${index}`;
    applySheetEdit({
      name: sheet.name,
      pins: [...sheet.pins.map(({ id, name, shape }) => ({ id, name, shape })), { name, shape: 'input' }],
    });
    const project = core.getSnapshot().project;
    const updated = project && findSchematic(project, doc.id);
    const pin = updated && schematicSheetBlocks(updated).find(({ id }) => id === sheet.id)
      ?.pins.find((item) => item.name === name);
    if (pin) setSelected(pin.id);
  });
  const deleteSheetPin = useEditorAction((pinId: string) => {
    if (
      !doc || !canEditProperties() || schematicComposing.current || editComposing.current ||
      !inspectedSheet?.pins.some(({ id }) => id === pinId)
    )
      throw new Error('Sheet pin properties are unavailable.');
    core.execute('schematic.delete', { schematicId: doc.id, ids: [pinId] },
      { expectedRevision: core.getSnapshot().revision });
  });
  const canPlaceCanvasPart = useEditorAction(
    (schematicId: string, snapshot: ReturnType<typeof core.getSnapshot>) => {
      if (
        !active ||
        screen !== 'workspace' ||
        view !== 'canvas' ||
        tool !== 'place' ||
        modal ||
        confirmation ||
        snapshot.sourceDraft !== null ||
        snapshot.editingBlocked ||
        schematicComposing.current ||
        current.current?.id !== schematicId ||
        !snapshot.project ||
        findSchematic(snapshot.project, schematicId) !== doc
      )
        return false;
      if (propertiesDraftPending()) {
        reportError('Apply or discard the Properties edits before placing a component.');
        return false;
      }
      return true;
    },
  );
  const placeCanvasPart = useEditorAction((next: Circuit, id: string) => {
    const basis = core.getSnapshot();
    const part = next.parts.find((item) => item.id === id);
    if (!part || !basis.project || !canPlaceCanvasPart(next.id, basis)) return false;
    const prepared = placement?.package;
    if (prepared && (prepared.project !== basis.project || prepared.footprint !== partFootprint(part))) {
      reportError('The project changed after this component was prepared. Choose the component again.');
      return false;
    }
    if (!commit(next, prepared?.nativeFiles)) return false;
    selectCommittedSchematicPart(next.id, id);
    return true;
  });
  const onCanvasViewportChange = useCallback(
    (viewport: CanvasViewport) => {
      if (doc) {
        schematicViewport.current = { id: doc.id, viewport };
        sheetViewports.current.set(doc.id, viewport);
        if (sheetViewports.current.size > maxSchematicPages)
          sheetViewports.current.delete(sheetViewports.current.keys().next().value!);
      }
    },
    [doc?.id],
  );
  const onMoveRequestHandled = useCallback((id: number) => {
    setSchematicMoveRequest((request) => (request?.id === id ? null : request));
  }, []);
  const onNavigationRequestHandled = useCallback((id: number) => {
    setSchematicNavigationRequest((request) => (request?.id === id ? null : request));
  }, []);
  const annotations =
    sessions.find((session) => session.id === activeSessionId)?.annotations ?? emptyAnnotations;
  const onAnnotationsChange = useCallback(
    (annotations: AgentAnnotation[]) => {
      validateAnnotations(annotations);
      setSessions((items) =>
        items.map((session) =>
          session.id === activeSessionId ? { ...session, annotations } : session,
        ),
      );
    },
    [activeSessionId],
  );
  const onAnnotationAdd = useCallback(() => {
    setSidebarVisible(true);
  }, []);
  const getChatDesign = useCallback(() => {
    const project = projectRef.current;
    if (!project) throw new Error('Open a schematic before sending a message.');
    return {
      doc: findSchematic(project, current.current?.id ?? '') ?? project.schematic,
      pcb: project.pcb,
      pcbSchematic: projectSchematicSymbols(project),
    };
  }, []);
  const getReferencePages = useEditorAction(() => {
    const accepted = core.getSnapshot().project;
    return accepted === project ? pages : accepted ? projectSchematicPages(accepted) : [];
  });
  const canLocateReference = useEditorAction(
    (sessionId: string) =>
      active &&
      screen === 'workspace' &&
      sidebarVisible &&
      activeSessionId === sessionId &&
      !modal &&
      !confirmation &&
      !hasOpenOverlay() &&
      !modelDrawingBlocked &&
      !schematicComposing.current &&
      !editComposing.current &&
      !layoutChangeBlock.current?.() &&
      !assemblyChangeBlock.current?.() &&
      !propertiesDraftPending(),
  );
  const locateReference = useEditorAction(async (ref: DesignReference) => {
    const snapshot = core.getSnapshot();
    if (snapshot.sourceDraft !== null)
      return reportError('Apply or discard Source edits before locating a design reference.');
    if (snapshot.editingBlocked || !canLocateReference(activeSessionId))
      return reportError('Finish pending edits before locating a design reference.');
    try {
      const pages = getReferencePages();
      const [target] = resolveDesignTargets(pages, [ref]);
      const sheet = pages.find((page) => page.circuit.id === ref.sheetId)!.circuit;
      const eligible = selectableSchematicIds(sheet, layers, selectionFilters);
      const objectIds = target.objectIds.filter((id) => eligible.has(id));
      if (ref.kind !== 'sheet' && !objectIds.length)
        return reportError('Show the referenced object and enable its selection first.');
      const opening = changeView('canvas');
      const intent = navigationIntent.current;
      if (
        !(await opening) ||
        intent !== navigationIntent.current ||
        core.getSnapshot() !== snapshot ||
        !canLocateReference(activeSessionId)
      )
        return;
      setRuleFocus(null);
      setSchematicMoveRequest(null);
      setSchematicFileId(sheet.id);
      setSelection(objectIds);
      setTool('select');
      if (ref.kind === 'sheet') {
        setPendingSheetFocus({ id: sheet.id, fit: true });
        return;
      }
      const anchor = objectIds[0];
      const location =
        objectPosition(sheet, anchor) ?? sheet.wires.find((wire) => wire.id === anchor)?.a;
      setCanvasFocus({
        request: ++ruleFocusSequence.current,
        revision: snapshot.revision,
        kind: 'erc',
        sheetId: sheet.id,
        selectOnOpen: true,
        objectIds,
        location,
      });
    } catch (error) {
      reportError((error as Error).message);
    }
  });
  const chatAnnotationDesign = useMemo(
    () => (doc ? { doc, pcb: project?.pcb, pcbSchematic: boardSchematic ?? undefined } : undefined),
    [doc, project?.pcb, boardSchematic],
  );
  const applySessionAction = useEditorAction((id: string, action: SessionAction) => {
    if (action === 'rename') {
      const session = sessions.find((session) => session.id === id);
      if (session) setRenameTarget({ kind: 'conversation', id, name: sessionTitle(session) });
      return;
    }
    if (runningSessions[id] && (action === 'archive' || action === 'delete')) {
      reportError('Stop the conversation before archiving or deleting it.');
      return;
    }
    setSessionState((current) => updateSession(current, id, action));
  });
  const chatCapabilities = useMemo(
    () => agentCapabilitiesForHost(capabilityHost, core.getSnapshot),
    [capabilityHost, core],
  );
  const changeNavigationBlock = useEditorAction((sessionId: string) => {
    if (
      !canUseEditCommands() ||
      rawMode ||
      !sidebarVisible ||
      screen !== 'workspace' ||
      activeSessionId !== sessionId ||
      schematicComposing.current
    )
      return 'The editor is unavailable.';
    if (core.getSnapshot().sourceDraft !== null)
      return 'Apply or discard Source edits before locating this change.';
    const blocked = layoutChangeBlock.current?.() ?? assemblyChangeBlock.current?.();
    if (blocked) return blocked;
    if (modelDrawingBlocked || propertiesDraftPending())
      return 'Finish the current edit before locating this change.';
    if (layoutSyncStatus.pending || layoutSyncStatus.error)
      return 'Finish PCB synchronization before locating this change.';
  });
  const locateChatChange = useEditorAction(
    async (target: ChangeTarget, sessionId: string, report: (text?: string) => void) => {
      const blocked = changeNavigationBlock(sessionId);
      if (blocked) return report(blocked);
      const snapshot = core.getSnapshot();
      const { project, revision } = snapshot;
      const focus = project && locateAgentChange(project, target);
      if (!project || !focus)
        return report(
          target.truncated
            ? 'None of the first eight recorded objects remain. Other objects in this group may still exist.'
            : 'This object is no longer in the design.',
        );
      const opening = changeView(target.view);
      const intent = navigationIntent.current;
      if (
        !(await opening) ||
        intent !== navigationIntent.current ||
        core.getSnapshot() !== snapshot
      )
        return report('The editor changed. Try locating this change again.');
      const afterOpening = changeNavigationBlock(sessionId);
      if (afterOpening) return report(afterOpening);
      // Hiding this conversation must not replay the previous Rule location.
      setRuleFocus(null);
      setModelCheckFocus(null);
      const request = ++ruleFocusSequence.current;
      if (target.view === '3d') {
        setModelComponentFocus({
          request,
          revision,
          sessionId,
          board: project.pcb!,
          solidId: focus.objectIds[0],
          report,
        });
        return;
      }
      if (target.view === 'canvas') {
        const sheet = findSchematic(project, focus.sheetId!)!;
        setSchematicFileId(sheet.id);
        const eligible = selectableSchematicIds(sheet, layers, selectionFilters);
        const outlines = selectableSchematicOutlineIds(sheet, layers, selectionFilters);
        const pins =
          layers.symbols && selectionFilters.labels
            ? schematicSheetBlocks(sheet).flatMap(({ pins }) => pins.map(({ id }) => id))
            : [];
        const selected = focus.objectIds.filter(
          (id) => eligible.has(id) || outlines.has(id) || pins.includes(id),
        );
        if (focus.objectIds.length && !selected.length)
          report('Centered the object. Check visibility and selection filters to select it.');
        setCanvasSelection(selected);
        setInspectedPartId(null);
        setExplicitPropertiesId(null);
        setPropertiesDismissed(true);
        setTool('select');
        if (!focus.location) setFitKey((key) => key + 1);
      }
      setCanvasFocus({
        ...focus,
        request,
        revision,
        sessionId,
        kind: target.view === 'canvas' ? 'erc' : 'drc',
        report,
      });
    },
  );
  const readChatContext = useEditorAction((signal: AbortSignal, bridged: boolean) =>
    readWorkspaceContext(signal, bridged ? 'progressive' : 'submission'),
  );
  const applyChatProposal = useEditorAction(onApply);
  const openChatSettings = useCallback(() => setModal('agent-settings'), []);
  const newSessionOpener = useRef<Element | null>(null);
  const requestNewSession = useEditorAction(() => {
    const opener = document.activeElement;
    if (!onNewProjectSession(documentId)) return false;
    newSessionOpener.current = opener;
    return true;
  });
  useLayoutEffect(() => {
    const opener = newSessionOpener.current;
    newSessionOpener.current = null;
    if (
      !opener ||
      !active ||
      screen !== 'workspace' ||
      !sidebarVisible ||
      (document.activeElement !== opener && document.activeElement !== document.body)
    )
      return;
    const field =
      workspaceElement.current?.querySelector<HTMLTextAreaElement>(
        '.chat-panel:not([hidden]) .composer textarea',
      ) ?? null;
    if (visibleEditTarget(field)) field.focus({ preventScroll: true });
  }, [sessionState, active, screen, sidebarVisible]);
  const newChatSession = useEditorAction(() => {
    const candidate = createSession();
    setSessionState((current) => openNewSession(current, candidate, runningSessions));
  });
  const setChatModel = useEditorAction((value: string) =>
    setModels((current) => ({ ...current, [provider]: value })),
  );
  const modelAnnotationProps = useMemo(
    () => ({
      disabled: sourcePending,
      sessionId: activeSessionId,
      annotations,
      onChange: onAnnotationsChange,
      onAdd: onAnnotationAdd,
    }),
    [sourcePending, activeSessionId, annotations, onAnnotationsChange, onAnnotationAdd],
  );
  const openThermal = useEditorAction(() => {
    void capabilityHost
      .execute(thermalEnabled && rightSidebarVisible ? 'thermal.hide' : 'thermal.show')
      .catch((error: Error) => reportError(error.message));
  });
  const dismissParasitics = useCallback(() => {
    setLayoutAnalysis((current) => (current === 'parasitics' ? null : current));
  }, []);
  const closeParasitics = useCallback(() => {
    dismissParasitics();
    parasiticsButton.current?.focus({ preventScroll: true });
  }, [dismissParasitics]);
  const openParasitics = useEditorAction(() => {
    if (schematicComposing.current || parasiticsComposing.current) return;
    if (layoutAnalysis === 'parasitics') {
      if (rightSidebarVisible) dismissParasitics();
      else showRightSidebar();
      return;
    }
    const board = core.getSnapshot().project?.pcb;
    if (!canShowParasitics || !board) return;
    const selection = layoutParasiticsSelection.current?.();
    setParasiticsMode('net');
    setParasiticsTerminalPick(undefined);
    setParasiticsNet(
      selection?.board === board ? { boardId: board.id, netId: selection.netId } : undefined,
    );
    showRightSidebar();
    setLayoutAnalysis('parasitics');
  });
  function canPickLayoutParasitics(board: PCB) {
    const snapshot = core.getSnapshot();
    return (
      parasiticsPicking &&
      contextActive.current &&
      !modal &&
      !confirmation &&
      !parasiticsComposing.current &&
      snapshot.sourceDraft === null &&
      !snapshot.editingBlocked &&
      snapshot.project?.pcb === board
    );
  }
  const changeParasiticsMode = useEditorAction((mode: LayoutParasiticsMode) => {
    const currentBoard = core.getSnapshot().project?.pcb;
    if (currentBoard && canPickLayoutParasitics(currentBoard)) setParasiticsMode(mode);
  });
  const selectLayoutParasiticsNet = useEditorAction((selection: { board: PCB; netId?: string }) => {
    if (parasiticsMode !== 'net' || !canPickLayoutParasitics(selection.board)) return;
    const { board, netId } = selection;
    if (!netId) {
      setParasiticsNet(undefined);
      return;
    }
    setParasiticsNet((current) =>
      current?.boardId === board.id && current.netId === netId
        ? current
        : { boardId: board.id, netId },
    );
  });
  const selectLayoutParasiticsTerminal = useEditorAction(
    ({ board, terminal }: { board: PCB; terminal?: LayoutAnalysisTerminal }) => {
      if (parasiticsMode !== 'terminal' || !canPickLayoutParasitics(board)) return;
      if (!terminal) {
        setParasiticsTerminalPick(undefined);
        return;
      }
      setParasiticsTerminalPick((current) => {
        const terminals = current?.board === board ? current.terminals : noParasiticsTerminals;
        if (terminals.some(({ id }) => id === terminal.id)) return current;
        if (terminals.length === 1) {
          if (terminals[0].netId !== terminal.netId) return current;
          return { board, terminals: [terminals[0], terminal] };
        }
        return { board, terminals: [terminal] };
      });
    },
  );
  const clearLayoutParasiticsSelection = useEditorAction(() => {
    const board = core.getSnapshot().project?.pcb;
    if (!board) return;
    if (parasiticsMode === 'net') selectLayoutParasiticsNet({ board });
    else if (parasiticsMode === 'terminal') selectLayoutParasiticsTerminal({ board });
  });
  const getParasiticsImportBlock = useEditorAction(() => {
    const snapshot = core.getSnapshot();
    if (!parasiticsVisible || !contextActive.current || snapshot.sourceDraft !== null)
      return 'Return to the current Layout before importing.';
    const availability = nativeActionAvailability();
    if (availability !== true) return availability;
    if (modal || confirmation || document.querySelector('dialog[open]'))
      return 'Close the current dialog before importing.';
    if (parasiticsComposing.current || schematicComposing.current || editComposing.current)
      return 'Finish composing text before importing.';
    if (propertiesDraftPending())
      return 'Apply or discard the Schematic Properties edits before importing.';
    const getLayoutBlock = layoutParasiticsImportBlock.current;
    return getLayoutBlock ? getLayoutBlock() : 'Wait for the Layout editor before importing.';
  });
  const showImportedParasitics = useEditorAction(
    ({
      schematicId,
      bounds,
      revision,
    }: {
      schematicId: string;
      bounds: NonNullable<SchematicNavigationRequest['bounds']>;
      revision: number;
    }) => {
      const snapshot = core.getSnapshot();
      const basis = snapshot.project && findSchematic(snapshot.project, schematicId);
      if (
        !contextActive.current ||
        screen !== 'workspace' ||
        view !== 'layout' ||
        modal ||
        confirmation ||
        basis?.id !== schematicId ||
        snapshot.revision !== revision ||
        snapshot.sourceDraft !== null ||
        snapshot.editingBlocked
      )
        return;
      cancelPendingNavigation();
      setSchematicMoveRequest(null);
      setRuleFocus(null);
      setCanvasFocus(null);
      setPropertiesFocusRequest(null);
      setSelection(emptySelection);
      setTool('select');
      setSchematicFileId(schematicId);
      setView('canvas');
      setSchematicNavigationRequest({
        id: ++navigationRequestSequence.current,
        basis,
        revision: snapshot.revision,
        tool: 'select',
        bounds,
      });
    },
  );
  const openEmc = useEditorAction(() => {
    if (schematicComposing.current) return;
    if (layoutAnalysis === 'emc') {
      if (rightSidebarVisible) setLayoutAnalysis(null);
      else showRightSidebar();
      return;
    }
    const board = core.getSnapshot().project?.pcb;
    if (!canShowEmc || !board) return;
    const context = layoutAgentContext.current;
    const selection = context?.boardId === board.id ? context.selection : null;
    const netIds = new Set<string>();
    if (Array.isArray(selection)) {
      for (const target of selection) {
        const netId =
          target?.kind === 'track'
            ? board.tracks.find((track) => track.id === target.id)?.netId
            : target?.kind === 'via'
              ? board.vias.find((via) => via.id === target.id)?.netId
              : undefined;
        if (netId && board.nets.some((net) => net.id === netId)) netIds.add(netId);
      }
    }
    setEmcSelectedNetId(netIds.size === 1 ? [...netIds][0] : undefined);
    showRightSidebar();
    setLayoutAnalysis('emc');
  });
  const closePowerIntegrity = useCallback(() => {
    setLayoutAnalysis((current) => (current === 'power-integrity' ? null : current));
    powerIntegrityButton.current?.focus({ preventScroll: true });
  }, []);
  const openPowerIntegrity = useEditorAction(() => {
    if (schematicComposing.current || editComposing.current || !canShowPowerIntegrity) return;
    if (layoutAnalysis === 'power-integrity' && rightSidebarVisible) {
      closePowerIntegrity();
      return;
    }
    setPowerIntegrityOpened(true);
    showRightSidebar();
    setLayoutAnalysis('power-integrity');
  });
  const runPowerIntegrity = useEditorAction(
    async (input: PowerIntegrityInput, signal: AbortSignal) => {
      const { project: current, revision } = core.getSnapshot();
      const board = current?.pcb;
      if (!powerIntegrityVisible || !board)
        throw new Error('Open Power Integrity in Layout first.');
      const response = (await capabilityHost.query(
        'powerIntegrity.solveDc',
        { ...input, boardId: board.id, includeField: true },
        { actor: 'human', signal, expectedRevision: String(revision) },
      )) as PowerIntegrityResponse;
      signal.throwIfAborted();
      powerIntegrityRun.current = { ...response, board };
      return response.result;
    },
  );
  const requestPowerIntegritySpice = useEditorAction(
    (selection: SpiceImportSelection | undefined, signal: AbortSignal) => {
      if (!powerIntegrityVisible) throw new Error('Open Power Integrity in Layout first.');
      return capabilityHost.query(
        'powerIntegrity.spiceInputs',
        selection ? { selection } : {},
        { actor: 'human', signal, expectedRevision: String(core.getSnapshot().revision) },
      );
    },
  );
  const powerIntegritySpice = useMemo(
    () => ({
      available: !spiceAvailable
        ? 'Install and enable SPICE before importing its results.'
        : !fileId
          ? 'Save this project before importing SPICE results.'
          : (true as const),
      read: (signal: AbortSignal) =>
        requestPowerIntegritySpice(undefined, signal) as Promise<SpiceImportCatalog>,
      import: (selection: SpiceImportSelection, signal: AbortSignal) =>
        requestPowerIntegritySpice(selection, signal) as Promise<SpiceImportedInputs>,
    }),
    [fileId, requestPowerIntegritySpice, spiceAvailable],
  );
  const leftSidebarAction = useMemo(
    () => <SidebarToggle side="left" visible={sidebarVisible} onToggle={toggleSidebar} />,
    [sidebarVisible, toggleSidebar],
  );
  const rightSidebarAction = useMemo(
    () => (
      <SidebarToggle
        visible={rightSidebarVisible}
        onToggle={toggleRightSidebar}
        className="editor-sidebar-toggle"
      />
    ),
    [rightSidebarVisible, toggleRightSidebar],
  );
  const currentThermalPresentation =
    active &&
    screen === 'workspace' &&
    thermalVisible &&
    rightSidebarVisible &&
    !sourcePending &&
    thermalPresentation?.project === project &&
    thermalPresentation.fileId === fileId
      ? thermalPresentation
      : null;
  const thermalDrawing = useMemo(
    () =>
      currentThermalPresentation?.shown ? (
        <ThermalField
          result={currentThermalPresentation.result}
          surface={currentThermalPresentation.surface}
          probe={currentThermalPresentation.probe}
          markersShown={false}
        />
      ) : null,
    [currentThermalPresentation],
  );
  const thermalReadout = useMemo(
    () =>
      currentThermalPresentation ? (
        <ThermalLayoutResults
          result={currentThermalPresentation.result}
          controls={currentThermalPresentation.controls}
          project={currentThermalPresentation.project}
          resultConfig={currentThermalPresentation.resultConfig}
          onLocateFootprint={currentThermalPresentation.onLocateFootprint}
          probe={currentThermalPresentation.probe}
          surface={currentThermalPresentation.surface}
          selectedFootprint={
            currentThermalPresentation.shown &&
            thermalSelectedFootprint?.side === currentThermalPresentation.surface &&
            currentThermalPresentation.project.pcb?.footprints.includes(thermalSelectedFootprint)
              ? thermalSelectedFootprint
              : null
          }
        />
      ) : null,
    [currentThermalPresentation, thermalSelectedFootprint],
  );
  const thermalComponentDetail = useMemo(() => {
    if (!currentThermalPresentation?.shown) return undefined;
    const presentation = currentThermalPresentation;
    return (
      footprint: import('@/lib/pcb').Footprint,
      layers: import('@/lib/pcb-display').PCBDisplay,
      scale: number,
    ) => (
      <ThermalComponentHighlight
        presentation={presentation}
        footprint={footprint}
        layers={layers}
        scale={scale}
      />
    );
  }, [currentThermalPresentation]);
  const thermalMarkers = useMemo(() => {
    if (!currentThermalPresentation?.shown) return undefined;
    const { result, surface, probe } = currentThermalPresentation;
    return (scale: number) => (
      <ThermalFieldMarkers result={result} surface={surface} probe={probe} scale={scale} />
    );
  }, [currentThermalPresentation]);
  const locateThermalComponent = useEditorAction((id: string) => {
    const snapshot = core.getSnapshot();
    if (
      !active ||
      screen !== 'workspace' ||
      !thermalVisible ||
      modal ||
      confirmation ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked ||
      snapshot.project?.pcb !== project?.pcb
    )
      return false;
    return thermalLocateRef.current?.(id) ?? false;
  });
  const thermalPanel = useMemo(
    () =>
      thermalAvailable && thermalOpened && project ? (
        <Suspense fallback={null}>
          <ThermalSimulation
            project={project}
            fileId={fileId}
            visible={active && screen === 'workspace' && thermalVisible}
            sourcePending={sourcePending}
            spiceAvailable={spiceAvailable}
            capabilityHost={capabilityHost}
            agentContextRef={thermalAgentContext}
            docked
            onPresentationChange={setThermalPresentation}
            onLocateFootprint={locateThermalComponent}
            onClose={closeThermal}
          />
        </Suspense>
      ) : null,
    [
      thermalAvailable,
      thermalOpened,
      project,
      fileId,
      active,
      screen,
      thermalVisible,
      sourcePending,
      spiceAvailable,
      capabilityHost,
      closeThermal,
      locateThermalComponent,
    ],
  );
  const layoutPluginActions = useMemo(
    () =>
      thermalAvailable || parasiticsAvailable || emcAvailable || powerIntegrityAvailable ? (
        <>
          {emcAvailable && (
            <ToolButton
              label="EMC Analysis"
              active={emcVisible}
              buttonRef={emcButton}
              disabled={!canShowEmc}
              onKeyDown={(event) => {
                if (
                  schematicComposing.current ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onPointerDown={(event) => {
                if (schematicComposing.current) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onClick={openEmc}
            >
              <PluginLogo id={EMC_PLUGIN_ID} />
            </ToolButton>
          )}
          {parasiticsAvailable && (
            <ToolButton
              label="Layout Parasitics"
              active={parasiticsVisible}
              buttonRef={parasiticsButton}
              disabled={!canShowParasitics}
              onKeyDown={(event) => {
                if (
                  schematicComposing.current ||
                  parasiticsComposing.current ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onClick={openParasitics}
            >
              <PluginLogo id={LAYOUT_PARASITICS_PLUGIN_ID} />
            </ToolButton>
          )}
          {thermalAvailable && (
            <ToolButton
              label="Layout Thermal"
              active={thermalEnabled}
              disabled={sourcePending || !project?.pcb}
              onClick={openThermal}
            >
              <PluginLogo id={THERMAL_PLUGIN_ID} />
            </ToolButton>
          )}
          {powerIntegrityAvailable && (
            <ToolButton
              label="Power Integrity"
              active={layoutAnalysis === 'power-integrity' && canShowPowerIntegrity}
              buttonRef={powerIntegrityButton}
              disabled={!canShowPowerIntegrity}
              onKeyDown={(event) => {
                if (
                  editComposing.current ||
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onPointerDown={(event) => {
                if (editComposing.current) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onClick={openPowerIntegrity}
            >
              <PluginLogo id={POWER_INTEGRITY_PLUGIN_ID} />
            </ToolButton>
          )}
        </>
      ) : null,
    [
      thermalAvailable,
      thermalEnabled,
      parasiticsAvailable,
      parasiticsVisible,
      canShowParasitics,
      emcAvailable,
      emcVisible,
      canShowEmc,
      powerIntegrityAvailable,
      canShowPowerIntegrity,
      layoutAnalysis,
      sourcePending,
      project?.pcb,
      openThermal,
      openParasitics,
      openEmc,
      openPowerIntegrity,
    ],
  );
  const ruleStatus = useMemo(() => {
    const disabled =
      !active ||
      screen !== 'workspace' ||
      sourcePending ||
      Boolean(coreSnapshot.editingBlocked) ||
      (ruleKind !== 'erc' && !project?.pcb);
    if (ruleKind === 'model') {
      const report = currentModelCheckReport;
      const state =
        report?.state === 'ready'
          ? 'ready'
          : report?.state === 'error'
            ? 'failed'
            : report
              ? 'checking'
              : 'unchecked';
      return (
        <RuleStatus
          kind="model"
          state={state}
          report={
            report && report.state !== 'loading'
              ? report
              : null
          }
          expanded={rulePanelVisible}
          disabled={disabled}
          panelId={rulePanelId}
          buttonRef={ruleStatusButton}
          onToggle={() => (rulePanelVisible ? dismissRulePanel() : openRuleChecks())}
        />
      );
    }
    const kind = ruleKind;
    const stored = ruleReports[kind];
    const stale =
      (!!stored && stored.basis !== ruleBases[kind]) ||
      (kind === 'drc' && layoutSyncStatus.pending);
    const failed =
      (doc && ruleFailureBasis.current[kind] === ruleBases[kind]) ||
      (kind === 'drc' && layoutSyncStatus.error);
    const state =
      ruleBusy?.kind === kind && (!ruleBusy.automatic || !stored)
        ? 'checking'
        : failed
          ? 'failed'
          : stale
            ? 'stale'
            : stored
              ? 'ready'
              : 'unchecked';
    return (
      <RuleStatus
        kind={kind}
        report={state === 'ready' ? (stored?.result ?? null) : null}
        state={state}
        expanded={rulePanelVisible}
        disabled={disabled}
        panelId={rulePanelId}
        buttonRef={ruleStatusButton}
        onToggle={() => (rulePanelVisible ? dismissRulePanel() : openRuleChecks())}
      />
    );
  }, [
    ruleKind,
    project?.pcb,
    ruleReports,
    coreSnapshot.revision,
    doc?.id,
    ruleBases,
    layoutSyncStatus.pending,
    layoutSyncStatus.error,
    ruleBusy,
    ruleErrors,
    currentModelCheckReport,
    rulePanelVisible,
    rulePanelId,
    dismissRulePanel,
    active,
    screen,
    sourcePending,
    coreSnapshot.editingBlocked,
    openRuleChecks,
    requestRuleCheck,
  ]);
  useEffect(() => {
    if (
      !active ||
      screen !== 'workspace' ||
      !project ||
      !doc ||
      sourcePending ||
      coreSnapshot.editingBlocked ||
      modal ||
      confirmation ||
      ruleBusy ||
      ruleWork.current ||
      ruleKind === 'model'
    )
      return;
    const kind = ruleKind;
    if (kind === 'drc' && (!project.pcb || layoutSyncStatus.pending || layoutSyncStatus.error))
      return;
    const stored = ruleReports[kind];
    const opening = rulesOpen === kind && ruleOpenRefresh.current === view;
    if (!opening) {
      if (stored?.basis === ruleBases[kind]) return;
      const basis = ruleBases[kind];
      if (ruleFailureBasis.current[kind] === basis) return;
    }
    const first = !stored;
    const quietMs = first ? 50 : opening ? 250 : kind === 'drc' ? 150 : 650;
    const earliest = performance.now() + (first ? 0 : quietMs);
    const input = ruleInput.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    const waitForIdle = () => {
      timer = undefined;
      if (input.heldPointers.size) return;
      const remaining = Math.max(earliest, input.lastActivity + quietMs) - performance.now();
      if (remaining > 0) {
        timer = setTimeout(waitForIdle, Math.ceil(remaining));
        return;
      }
      idle = window.requestIdleCallback(() => {
        idle = undefined;
        if (input.heldPointers.size || performance.now() - input.lastActivity < quietMs) {
          waitForIdle();
          return;
        }
        input.resume = null;
        requestRuleCheck(kind, view);
      });
    };
    input.resume = () => {
      if (timer === undefined && idle === undefined) waitForIdle();
    };
    waitForIdle();
    return () => {
      input.resume = null;
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [
    active,
    screen,
    view,
    ruleKind,
    project,
    doc?.id,
    sourcePending,
    coreSnapshot.revision,
    coreSnapshot.editingBlocked,
    modal,
    confirmation,
    rulesOpen,
    ruleBusy,
    ruleReports,
    ruleErrors,
    ruleBases,
    layoutSyncStatus.pending,
    layoutSyncStatus.error,
    requestRuleCheck,
  ]);
  const undoAction = useMemo(
    () => (
      <>
        {projectRevertAction}
        <ToolButton
          label="Undo"
          disabled={parasiticsVisible || !coreSnapshot.canUndo}
          onClick={undoStep}
        >
          <Undo2 size={16} />
        </ToolButton>
        <ToolButton
          label="Redo"
          disabled={parasiticsVisible || !coreSnapshot.canRedo}
          onClick={redoStep}
        >
          <Redo2 size={16} />
        </ToolButton>
      </>
    ),
    [coreSnapshot.canUndo, coreSnapshot.canRedo, parasiticsVisible, projectRevertAction, undoStep, redoStep],
  );
  const onSourceChange = useCallback(
    (value: string) => {
      if (!activeSourceFile || sourceReadOnly || core.getSnapshot().editingBlocked) return;
      if (diskObservationSelected) directoryObservation.change(activeSourceFile.name, value);
      else core.updateNativeSource(activeSourceFile.name, value);
    },
    [
      core,
      activeSourceFile?.name,
      sourceReadOnly,
      diskObservationSelected,
      directoryObservation.change,
    ],
  );
  const onSourceApply = useEditorAction(async () => {
    if (nativeActionAvailability() !== true || editComposing.current) return;
    if (diskObservationSelected && activeSourceFile) {
      try {
        await directoryObservation.save(activeSourceFile.name, {
          check: () => {
            if (core.getSnapshot().sourceDraft !== null)
              throw new Error('Apply native Source edits before saving project directory files.');
          },
        });
      } catch (error) {
        reportError((error as Error).message);
      }
    } else await applySource();
  });
  const onSourceDiscard = useEditorAction(() => {
    if (!sourceVisible || nativeActionAvailability() !== true || editComposing.current) return;
    const basis = core.getSnapshot();
    const name = diskObservationSelected ? activeSourceFile?.name : undefined;
    const fileRevision = directoryObservation.pendingRevision();
    if (
      name
        ? basis.sourceDraft !== null || !directoryObservation.hasPendingFile(name)
        : basis.sourceDraft === null
    )
      return;
    setConfirmError('');
    setConfirmation({
      kind: name ? 'discard-file' : 'discard-source',
      documentTitle: name,
      action: async () => {
        if (!originRef.current.active || core.getSnapshot().revision !== basis.revision)
          throw new Error('The project changed. Review the current Source drafts and try again.');
        if (name) {
          if (
            directoryEditorRef.current.saving ||
            directoryEditorRef.current.pendingRevision() !== fileRevision
          )
            throw new Error('The file draft changed. Review the current edits and try again.');
          directoryEditorRef.current.discard(name);
        } else {
          await capabilityHost.execute(
            'source.discard',
            {},
            { expectedRevision: String(basis.revision) },
          );
        }
      },
    });
  });
  const onSourceCopy = useEditorAction(
    () =>
      void navigator.clipboard
        .writeText(activeSourceFile?.source ?? '')
        .catch(() => reportError('Clipboard access is unavailable.')),
  );
  const editorGrids = useMemo(() => {
    const settings = (gridView: GridView) => ({
      ...editorGridSettings(gridView, appearanceSettings.appearance, appearanceSettings.update),
      active: active && screen === 'workspace',
      disabled: !appearanceSettings.ready,
    });
    return { canvas: settings('canvas'), layout: settings('layout'), '3d': settings('3d') };
  }, [active, appearanceSettings, screen]);
  const gridDensityControl = useMemo(
    () => (
      <GridDensityControl {...editorGrids[view === 'source' ? 'canvas' : view]}>
        {appearanceSettings.error && (
          <ToolButton
            label={appearanceSettings.error}
            hint="Appearance settings"
            onClick={() => reportError(appearanceSettings.error)}
          >
            <AlertCircle size={14} aria-hidden="true" />
          </ToolButton>
        )}
      </GridDensityControl>
    ),
    [appearanceSettings.error, editorGrids, reportError, view],
  );
  const highlightComponent = useEditorAction(
    async (origin: ComponentHighlightOrigin, mode: ComponentMode) => {
      const snapshot = core.getSnapshot();
      if (
        !active ||
        screen !== 'workspace' ||
        !snapshot.project ||
        snapshot.sourceDraft !== null ||
        snapshot.editingBlocked ||
        modelDrawingBlocked ||
        layoutSyncStatus.pending ||
        layoutSyncStatus.error ||
        schematicComposing.current ||
        propertiesDraftPending()
      )
        return;
      const target = resolveComponentHighlight(snapshot.project, origin, mode);
      setModelCheckFocus(null);
      if (!(await changeView(target.view))) return;
      const current = core.getSnapshot();
      if (
        !contextActive.current ||
        current.revision !== snapshot.revision ||
        current.sourceDraft !== null ||
        current.editingBlocked ||
        schematicComposing.current ||
        propertiesDraftPending()
      )
        return;
      if (target.view === '3d') {
        setModelComponentFocus({
          request: ++ruleFocusSequence.current,
          revision: snapshot.revision,
          board: target.board,
          footprintId: target.footprintId,
          footprintIds: target.footprintIds,
        });
        return;
      }
      if (target.view === 'canvas') {
        const sheet = findSchematic(current.project!, target.sheetId);
        if (!sheet) return;
        setSchematicFileId(sheet.id);
        const eligible = selectableSchematicIds(sheet, layers, selectionFilters);
        setCanvasSelection(eligible.has(target.partId) ? [target.partId] : emptySelection);
        setInspectedPartId(null);
        setExplicitPropertiesId(null);
        setPropertiesDismissed(true);
        setTool('select');
      }
      setCanvasFocus({
        request: ++ruleFocusSequence.current,
        revision: snapshot.revision,
        kind: target.view === 'canvas' ? 'erc' : 'drc',
        objectIds: target.view === 'canvas' ? [target.partId] : target.footprintIds ?? [target.footprintId],
        location: target.location,
        ...(target.view === 'canvas' ? { sheetId: target.sheetId } : { bounds: target.bounds }),
      });
    },
  );
  const componentActions = useCallback(
    (origin: ComponentHighlightOrigin): CanvasMenuAction[] => {
      const snapshot = core.getSnapshot();
      if (!snapshot.project) return [];
      return (['canvas', 'layout', '3d'] as const)
        .filter((mode) => mode !== origin.view)
        .map((mode) => {
          let reason =
            !active || screen !== 'workspace' || snapshot.editingBlocked
              ? 'The project is not available for navigation.'
              : snapshot.sourceDraft !== null
                ? 'Apply or discard Source drafts before highlighting a component.'
                : schematicComposing.current
                  ? 'Finish composing text before highlighting a component.'
                  : propertiesDraftPending()
                    ? 'Apply or discard the Properties edits before highlighting a component.'
                    : modelDrawingBlocked
                      ? 'Finish the Assembly draft before highlighting a component.'
                      : layoutSyncStatus.pending || layoutSyncStatus.error
                        ? 'Wait for PCB synchronization before highlighting a component.'
                        : '';
          if (!reason) {
            try {
              resolveComponentHighlight(snapshot.project!, origin, mode);
            } catch (error) {
              reason =
                error instanceof Error ? error.message : 'The linked component is unavailable.';
            }
          }
          return {
            id: `highlight-${mode}`,
            group: 'navigate',
            label: `Highlight in ${editorViewLabels[mode]}`,
            icon: ComponentHighlightIcon,
            disabled: !!reason,
            description: reason || undefined,
            run: async () => {
              await highlightComponent(origin, mode);
            },
          };
        });
    },
    [
      core,
      project,
      coreSnapshot.sourceDraft !== null,
      coreSnapshot.editingBlocked,
      active,
      screen,
      modelDrawingBlocked,
      layoutSyncStatus.pending,
      layoutSyncStatus.error,
      highlightComponent,
    ],
  );
  const schematicComponentActions = useCallback(
    (id: string) => componentActions({ view: 'canvas', sheetId: doc?.id ?? '', id }),
    [componentActions, doc?.id],
  );
  const layoutComponentActions = useCallback(
    (id: string) => componentActions({ view: 'layout', id }),
    [componentActions],
  );
  const modelComponentActions = useCallback(
    (id: string) => componentActions({ view: '3d', id }),
    [componentActions],
  );
  const openPartsList = useEditorAction(async () => {
    if (!(await applySource())) return;
    setPropertiesDismissed(true);
    setModal('parts');
  });
  const openHistory = useEditorAction(() => openProjectHistory());
  const guardRuleSettingsKey = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (
      schematicComposing.current ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);
  const projectWindowActions = useMemo(
    () => (
      <>
        <ToolButton label="List" opensDialog active={modal === 'parts'} onClick={openPartsList}>
          <List size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton label="Git" opensDialog active={modal === 'history'} onClick={openHistory}>
          <GitIcon size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label="Rules"
          opensDialog
          active={ruleSettingsOpen}
          disabled={Boolean(coreSnapshot.editingBlocked)}
          onKeyDown={guardRuleSettingsKey}
          onKeyUp={guardRuleSettingsKey}
          onPointerDown={(event) => {
            if (schematicComposing.current) event.preventDefault();
          }}
          onClick={() => openRuleSettings()}
        >
          <ClipboardCheck size={17} aria-hidden="true" />
        </ToolButton>
      </>
    ),
    [
      modal,
      openPartsList,
      openHistory,
      ruleSettingsOpen,
      coreSnapshot.editingBlocked,
      guardRuleSettingsKey,
      openRuleSettings,
    ],
  );
  const activateSchematicTool = useEditorAction(async (next: Tool) => {
    if (next === 'place-sheet' && !canNavigateSheets()) return;
    if (!(await changeView('canvas'))) return;
    setTool(next);
    queueSchematicNavigation(next, undefined, next === 'select');
  });
  const activateSchematicWire = useEditorAction(async () => {
    if (!(await changeView('canvas'))) return;
    setTool('wire');
    queueSchematicNavigation('wire');
  });
  const openSchematicLibrary = useCallback(() => setModal('library'), []);
  const openSchematicPower = useEditorAction(async () => {
    if (await changeView('canvas')) setModal('power');
  });
  const powerChooserOpen = modal === 'power';
  const schematicCanvasView = view === 'canvas';
  const sheetPlacementDisabled =
    sourcePending || Boolean(coreSnapshot.editingBlocked) || pages.length >= maxSchematicPages;
  // These groups have no design/selection/history dependency. Retain their JSX
  // and icons while stable actions read current Source/view state on activation.
  const schematicModeActions = useMemo(
    () => (
      <CanvasModeSwitch
        interacting={tool === 'select'}
        annotating={tool === 'annotate'}
        annotationDisabled={sourcePending}
        onInteraction={() => activateSchematicTool('select')}
        onAnnotation={() => activateSchematicTool('annotate')}
      />
    ),
    [tool, sourcePending, activateSchematicTool],
  );
  const activeMarker = schematicCanvasView
    ? electricalMarkers.find((marker) => marker.value === tool)
    : undefined;
  const schematicPlaceActions = useMemo(
    () => (
      <div className="editor-tool-group" role="group" aria-label="Place and connect">
        <ToolButton label="Add component" onClick={openSchematicLibrary}>
          <SymbolIcon size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label="Wire"
          active={schematicCanvasView && tool === 'wire'}
          onClick={activateSchematicWire}
        >
          <WireIcon size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label="Power and ground"
          opensDialog
          active={powerChooserOpen}
          onClick={openSchematicPower}
        >
          <GroundIcon size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label="Place subsheet"
          active={schematicCanvasView && tool === 'place-sheet'}
          disabled={sheetPlacementDisabled}
          onClick={() => activateSchematicTool('place-sheet')}
        >
          <SheetIcon width={17} height={17} strokeWidth={(2 * 16) / 24} />
        </ToolButton>
        <div className={activeMarker ? 'tool-menu active' : 'tool-menu'}>
          <Select
            label="Place electrical marker"
            value={activeMarker?.value ?? ''}
            placeholder="Choose a marker"
            icon={activeMarker?.icon ?? electricalMarkers[0].icon}
            compact
            iconOnly
            showChevron={false}
            options={electricalMarkers}
            onChange={(value) => activateSchematicTool(value as Tool)}
          />
        </div>
      </div>
    ),
    [
      schematicCanvasView,
      tool,
      sheetPlacementDisabled,
      powerChooserOpen,
      activeMarker,
      openSchematicLibrary,
      openSchematicPower,
      activateSchematicWire,
      activateSchematicTool,
    ],
  );
  const selectEditorView = useEditorAction((next: EditorView) => changeView(next, undefined, true));
  const closeHistory = useCallback(() => setModal(null), []);
  const saveCurrentProject = useEditorAction((saveAs?: boolean) => save(saveAs));
  const runHeaderFileAction = useEditorAction((value: string) =>
    runTitlebarMenuAction(titlebarMenus[0].items, value),
  );
  const closeHeaderProject = useEditorAction(requestProjectClose);
  const drawingDisabled =
    sourcePending || Boolean(coreSnapshot.editingBlocked) || modelDrawingBlocked;
  const finishClosingDrawing = useCallback(() => {
    setModal((current) => (current === 'drawing' ? null : current));
    drawingTrigger.current?.focus({ preventScroll: true });
  }, []);
  const drawingEntryTab = project?.pcb ? drawingTabForView[view] : 'symbol';
  const closeComponentDrawing = useEditorAction(async (target?: EditorView) => {
    if (target && target !== view) {
      if (!(await changeView(target, undefined, false, true))) return;
    }
    setDrawingTransition('closing');
  });
  const toggleComponentDrawing = useEditorAction(() => {
    if (editComposing.current) return;
    if (drawingOpen) {
      if (drawingEditor.current) drawingEditor.current.switchToProjectView();
      else void closeComponentDrawing(drawingModes[drawingTab].editor);
    } else if (!drawingDisabled && !modal && !confirmation && !editorPreparation.current) {
      setDrawingTab(drawingEntryTab);
      setDrawingTransition('opening');
      setModal('drawing');
    }
  });
  useLayoutEffect(() => {
    if (!drawingTransition) return;
    const host = drawingHost.current;
    if (!drawingOpen || !active || screen !== 'workspace' || !host) {
      setDrawingTransition(null);
      return;
    }

    let current = true;
    const finish = () => {
      if (!current) return;
      setDrawingTransition(null);
      if (drawingTransition === 'closing') finishClosingDrawing();
    };
    const surfaces = host.parentElement?.querySelectorAll(
      ':scope > :is(.editor-mode-bar, .editor-body, .component-drawing-host)',
    );
    const transitions = Array.from(surfaces ?? [host])
      .flatMap((surface) => surface.getAnimations())
      .filter(
        (animation) =>
          animation instanceof CSSTransition && animation.transitionProperty === 'translate',
      );
    if (transitions.length)
      void Promise.allSettled(transitions.map((transition) => transition.finished)).then(finish);
    else finish();
    return () => {
      current = false;
    };
  }, [drawingOpen, drawingTransition, active, screen, finishClosingDrawing]);
  const hasDocument = Boolean(doc);
  const headerProjectTitle = project?.name ?? project?.schematic.title;
  // Keep fallback labels aligned with the latest menu indices used by the guarded actions.
  const headerFileOptions = useMemo(
    () => titlebarMenuOptions(titlebarMenus[0].items),
    [
      hasDocument,
      savingProject,
      canExportBoard,
      canExportModel,
      exampleList.sections,
      sourcePending,
      coreSnapshot.editingBlocked,
      sourceVisible,
      selectedSourcePending,
      sourceDraftActionsBlocked,
      canRefreshProjectFiles,
      mayRevertProject,
    ],
  );
  const openWorkspaceHome = useCallback(() => {
    if (editComposing.current) return;
    cancelPendingNavigation();
    setModal(null);
    setScreen('home');
  }, []);
  const appHeader = useMemo(
    () => (
      <AppHeader
        title={screen === 'workspace' && hasDocument ? headerProjectTitle : undefined}
        home={screen === 'home'}
        inert={projectOpening}
        onHome={openWorkspaceHome}
      >
        {!hasNativeTitlebar && (
          <nav className="header-file-menu" aria-label="Application menus">
            <Select
              label="File"
              value=""
              placeholder="File"
              compact
              showChevron={false}
              popupClassName="application-menu"
              popupMatchWidth="content"
              options={headerFileOptions}
              onChange={runHeaderFileAction}
            />
          </nav>
        )}
        {screen === 'workspace' && hasDocument && (
          <>
            <RevealButton
              className="header-project-draw"
              icon={drawingOpen ? EditProjectIcon : PencilRuler}
              label={drawingOpen ? 'Edit project' : 'Draw component'}
              ref={drawingTrigger}
              controls={drawingOpen ? drawingPanelId : undefined}
              expanded={drawingOpen}
              disabled={!drawingOpen && drawingDisabled}
              onClick={toggleComponentDrawing}
            />
            <RevealButton
              className="header-project-close"
              icon={X}
              label="Close project"
              disabled={savingProject}
              onClick={closeHeaderProject}
            />
          </>
        )}
      </AppHeader>
    ),
    [
      screen,
      projectOpening,
      openWorkspaceHome,
      hasDocument,
      savingProject,
      headerProjectTitle,
      hasNativeTitlebar,
      headerFileOptions,
      runHeaderFileAction,
      drawingOpen,
      drawingDisabled,
      drawingPanelId,
      toggleComponentDrawing,
      closeHeaderProject,
    ],
  );
  const operationNotice = active && !projectOpening && actionError && (
    <OperationNotice message={actionError} composing={editComposing} onDismiss={() => reportError('')} />
  );
  const createWorkspaceProject = useEditorAction(() => newFile());
  const openWorkspaceProject = useEditorAction(() => void open());
  const openWorkspacePlugins = useEditorAction(openPlugins);
  const workspaceNavigationActions = useMemo(
    () => (
      <>
        <NavigationButton
          compact
          icon={FolderPlus}
          label="New project"
          onClick={createWorkspaceProject}
        />
        <NavigationButton
          compact
          icon={FolderOpen}
          label="Open project"
          onClick={openWorkspaceProject}
        />
        <NavigationButton compact icon={Blocks} label="Plugins" onClick={openWorkspacePlugins} />
      </>
    ),
    [createWorkspaceProject, openWorkspaceProject, openWorkspacePlugins],
  );
  const openWorkspaceSettings = useCallback(() => setModal('settings'), []);
  const providerBusy = Boolean(runningSessions[activeSessionId]);
  const workspaceNavigationSettings = useMemo(
    () => (
      <>
        <div className="rail-spacer" />
        {active && screen === 'workspace' && <DesktopUpdateButton />}
        <AgentPicker
          compact
          provider={provider}
          agents={agents}
          onChange={setProvider}
          disabled={providerBusy}
        />
        <NavigationButton
          compact
          icon={Settings}
          label="Settings"
          onClick={openWorkspaceSettings}
        />
      </>
    ),
    [provider, agents, setProvider, providerBusy, active, screen, openWorkspaceSettings],
  );
  const requestPropertiesSave = useEditorAction((saveAs: boolean) => {
    // The property commit has already advanced Core beyond this render's doc.
    // Save reads that live Core through applySource(), preserving its guards.
    void save(saveAs);
  });
  const saveCurrentPartProperties = useEditorAction(
    (
      id: string,
      ref: string,
      value: string,
      fields: Record<string, string>,
      footprintDetail?: FootprintDetail,
    ) =>
      canEditProperties() && part?.id === id
        ? saveFields(ref, value, fields, id, doc, footprintDetail)
        : false,
  );
  const editFootprintText = useEditorAction(
    (board: PCB, schematic: Circuit, id: string, value: string) => {
      const snapshot = core.getSnapshot();
      if (
        !active ||
        screen !== 'workspace' ||
        view !== 'layout' ||
        !rightSidebarVisible ||
        modal ||
        confirmation ||
        snapshot.project?.pcb !== board ||
        projectSchematicSymbols(snapshot.project) !== schematic
      )
        return false;
      const item = findPCBGraphic(board, id);
      const property = item?.graphic.text?.property;
      if (!item?.owner || item.owner.locked || item.graphic.locked) return false;
      if (property !== 'Reference' && property !== 'Value') return false;
      const changes = property === 'Reference' ? { reference: value } : { value };
      try {
        if (item.owner.symbolId) {
          const sheet = projectSchematicPages(snapshot.project).find(({ circuit }) =>
            circuit.parts.some((part) => part.id === item.owner!.symbolId),
          );
          if (!sheet) return false;
          core.execute('part.properties', {
            schematicId: sheet.circuit.id,
            partId: item.owner.symbolId,
            ...changes,
          });
        } else {
          core.execute('layout.footprint.properties', {
            boardId: board.id,
            footprintId: item.owner.id,
            changes,
          });
        }
        return true;
      } catch (error) {
        reportError((error as Error).message);
        return false;
      }
    },
  );
  const propertiesPartId = part?.id;
  const propertiesBoard = project?.pcb;
  const propertiesFootprint = propertiesBoard?.footprints.find((f) => f.symbolId === part?.id);
  const getPropertiesRevision = useCallback(() => core.getSnapshot().revision, [core]);
  const saveSelectedPartProperties = useCallback(
    (
      ref: string,
      value: string,
      fields: Record<string, string>,
      footprintDetail?: FootprintDetail,
    ) =>
      propertiesPartId
        ? saveCurrentPartProperties(propertiesPartId, ref, value, fields, footprintDetail)
        : false,
    [propertiesPartId, saveCurrentPartProperties],
  );
  const saveModelBoardThickness = useEditorAction((basis: PCB, thickness: number) => {
    const snapshot = core.getSnapshot();
    if (
      !active ||
      screen !== 'workspace' ||
      view !== '3d' ||
      modal ||
      confirmation ||
      snapshot.sourceDraft !== null ||
      snapshot.editingBlocked !== null ||
      snapshot.project?.pcb !== basis
    )
      return false;
    return commitBoard({ ...basis, thickness });
  });
  const saveComponentFootprint = useEditorAction((basis: PCB, next: PCB['footprints'][number]) => {
    const current = core.getSnapshot();
    if (
      !active ||
      screen !== 'workspace' ||
      !['canvas', 'layout', '3d'].includes(view) ||
      !rightSidebarVisible ||
      modal ||
      confirmation ||
      current.sourceDraft !== null ||
      current.editingBlocked !== null ||
      current.project?.pcb !== basis ||
      !basis.footprints.some((f) => f.id === next.id)
    )
      return false;
    return commitBoard({
      ...basis,
      footprints: basis.footprints.map((f) => (f.id === next.id ? next : f)),
    });
  });
  const saveLayoutPartProperties = useEditorAction(
    (
      schematicBasis: Circuit,
      partId: string,
      ref: string,
      value: string,
      fields: Record<string, string>,
      footprintDetail?: FootprintDetail,
    ) => {
      const snapshot = core.getSnapshot();
      if (
        !active ||
        screen !== 'workspace' ||
        !['canvas', 'layout', '3d'].includes(view) ||
        !rightSidebarVisible ||
        modal ||
        confirmation ||
        snapshot.sourceDraft !== null ||
        snapshot.editingBlocked !== null ||
        !snapshot.project ||
        projectSchematicSymbols(snapshot.project) !== schematicBasis ||
        !snapshot.project.pcb?.footprints.some((footprint) => footprint.symbolId === partId)
      )
        return false;
      const sheet = projectSchematicPages(snapshot.project).find(({ circuit }) =>
        circuit.parts.some((part) => part.id === partId),
      );
      return sheet ? saveFields(ref, value, fields, partId, sheet.circuit, footprintDetail) : false;
    },
  );

  const drawingStatusBar = useMemo(
    () => (
      <EditorStatusBar
        className={view === '3d' ? 'model-editor-status' : 'schematic-editor-status'}
        hidden={view !== 'canvas' && view !== '3d'}
        active={active && screen === 'workspace'}
        ruleStatus={ruleStatus}
        modeActions={view === 'canvas' && schematicModeActions}
        centerCoordinates
        mode={
          view === '3d'
            ? project?.pcb
              ? modelMode
              : 'Interaction mode'
            : schematicMoveMode
              ? schematicMoveMode === 'drag'
                ? 'Click to place · Keep connections'
                : 'Click to place selection'
              : {
                  select: 'Interaction mode',
                  hand: 'Pan',
                  annotate: 'Annotation mode',
                  wire: 'Click to route · Connect to finish',
                  place: 'Click to place component',
                  'place-sheet': 'Click to place subsheet',
                  label: 'Click to place label',
                  'global-label': 'Click to place global label',
                  'no-connect': 'Click a pin to mark unconnected',
                  drag: 'Drag with connections',
                }[tool]
        }
        coordinates={
          view === 'canvas' ? (
            <CanvasCoordinates coordinates={coordinates} />
          ) : view === '3d' && modelMode === 'Draw sketch' ? (
            <ModelSketchCoordinates coordinates={modelSketchCoordinates} />
          ) : undefined
        }
        status={draftStatus || undefined}
        actions={gridDensityControl}
      />
    ),
    [
      active,
      screen,
      view,
      project?.pcb,
      modelMode,
      schematicMoveMode,
      tool,
      coordinates,
      modelSketchCoordinates,
      gridDensityControl,
      draftStatus,
      ruleStatus,
      schematicModeActions,
    ],
  );
  const schematicViewFocus =
    canvasFocus?.kind === 'erc' &&
    canvasFocus.revision === coreSnapshot.revision &&
    (!ruleFocus || canvasFocus.request > ruleFocus.request) &&
    canvasFocus.sheetId === doc?.id
      ? canvasFocus
      : ruleFocus?.kind === 'erc' && ruleFocus.sheetId === doc?.id && !ruleReportStale
        ? ruleFocus
        : null;
  const layoutViewFocus =
    canvasFocus?.kind === 'drc' &&
    canvasFocus.revision === coreSnapshot.revision &&
    (!ruleFocus || canvasFocus.request > ruleFocus.request)
      ? canvasFocus
      : ruleFocus?.kind === 'drc' && !ruleReportStale
        ? ruleFocus
        : null;
  const rulePanel = rulesOpen && rulePanelVisible && (
    <Suspense fallback={null}>
      <RuleCheckPanel
        panelId={rulePanelId}
        kind={rulesOpen}
        report={currentRuleReport?.result ?? null}
        busy={ruleBusy?.kind === rulesOpen}
        quietRefresh={ruleBusy?.automatic && !!currentRuleReport}
        error={rulesOpen === 'model' ? '' : ruleErrors[rulesOpen]}
        stale={ruleReportStale}
        sourcePending={sourcePending}
        blockedReason={coreSnapshot.editingBlocked ?? ''}
        drcSource={rulesOpen === 'drc' ? project : undefined}
        onRun={() => {
          if (rulesOpen === 'model') recheckAssemblyRules();
          else void runRuleChecks(rulesOpen);
        }}
        onSelectIssue={locateRuleIssue}
        modelReport={currentModelCheckReport}
        onSelectModelCheckIssue={locateModelCheckIssue}
        onClose={dismissRulePanel}
      />
    </Suspense>
  );
  return (
    <>
      <PanelFindController
        workspace={workspaceElement}
        control={panelFindControl}
        active={
          active &&
          screen === 'workspace' &&
          !projectOpening &&
          !coreSnapshot.editingBlocked &&
          !modal &&
          !confirmation
        }
        scopeKey={`${activeSessionId}:${view}:${sidebarVisible}`}
      />
      <DesktopTitlebar
        sidebarToggle={
          screen === 'workspace' && hasDocument && !projectOpening && leftSidebarAction
        }
        menus={projectOpening ? undefined : titlebarMenus}
        editMenu={projectOpening ? undefined : editMenu}
        composing={editComposing}
        onBack={!projectOpening && navigation.index > 0 ? () => navigateHistory(-1) : undefined}
        onForward={
          !projectOpening && navigation.index < navigation.entries.length - 1
            ? () => navigateHistory(1)
            : undefined
        }
      />
      <main className={'app-shell' + (sidebarVisible ? '' : ' sidebar-hidden')}>
        {appHeader}
        {screen === 'home' && operationNotice}
        {screen === 'home' && (
          <Home
            exampleList={exampleList}
            active={active && !projectOpening}
            inert={projectOpening}
            brief={homeBrief}
            setBrief={setHomeBrief}
            projects={projects}
            onProjectAction={onProjectAction}
            error={startupError}
            onNew={(brief) => newFile(undefined, brief)}
            onOpen={() => void open()}
            onExample={(id) => newFile(id)}
            onResume={onSelectProject}
            onNewSession={onNewProjectSession}
            onSettings={() => setModal('settings')}
            onPlugins={openPlugins}
            agentPicker={{
              provider,
              agents,
              onChange: setProvider,
              disabled: Boolean(runningSessions[activeSessionId]),
            }}
            composer={{
              provider,
              available: Boolean(agents.find((a) => a.id === provider)?.available),
              effort,
              setEffort,
              deepseekReasoning,
              setDeepSeekReasoning,
              approvalMode,
              setApprovalMode,
              model: models[provider] || '',
              setModel: (value) => setModels((current) => ({ ...current, [provider]: value })),
              observedModel: (
                sessions
                  .find((session) => session.id === activeSessionId)
                  ?.messages.slice()
                  .reverse()
                  .find((message) => message.provider === provider && message.model)?.model || ''
              ).split(' · ')[0],
            }}
          />
        )}
        {projectOpeningStatus && projectOpeningStatus !== 'choosing' && (
          <div className="project-opening-screen" data-project-opening>
            <WorkspaceLoading {...projectOpeningStatus} />
          </div>
        )}
        {doc && (
          <div
            ref={workspaceElement}
            className="workspace"
            hidden={screen !== 'workspace'}
            inert={projectOpening}
            onCompositionStartCapture={() => {
              schematicComposing.current = true;
            }}
            onCompositionEndCapture={() => {
              schematicComposing.current = false;
            }}
          >
            <nav className="nav-rail" aria-label="Workspace navigation">
              {!hasNativeTitlebar && leftSidebarAction}
              {workspaceNavigationActions}
              <ProjectNavigation
                projects={projects}
                active={active && screen === 'workspace'}
                activeId={documentId}
                onAction={onProjectAction}
                onSessionAction={onProjectSessionAction}
                activeSessionId={activeSessionId}
                onSelectSession={(id, sessionId) => {
                  setSidebarVisible(true);
                  onSelectProject(id, sessionId);
                }}
                onSelect={onSelectProject}
                onNewSession={onNewProjectSession}
              />
              {workspaceNavigationSettings}
            </nav>
            {sessions.map((session) => (
              <ConversationSession
                key={documentKey + ':' + session.id}
                active={active && screen === 'workspace' && session.id === activeSessionId}
                workbenchSuspended={rawMode}
                onRunningChange={onRunningChange}
                session={session}
                setSessions={setSessions}
                getDesign={getChatDesign}
                getReferencePages={getReferencePages}
                sheetDetails={sheetDetails}
                onLocateReference={locateReference}
                onNewSession={requestNewSession}
                projectClosing={projectClosing}
                hasDesign={Boolean(boardSchematic?.parts.length || project?.pcb?.footprints.length)}
                annotationDesign={session.annotations?.length ? chatAnnotationDesign : undefined}
                sidebarVisible={sidebarVisible}
                getWorkspaceContext={readChatContext}
                capabilities={chatCapabilities}
                onLocateChange={locateChatChange}
                agents={agents}
                provider={provider}
                effort={effort}
                deepseekReasoning={deepseekReasoning}
                setDeepSeekReasoning={setDeepSeekReasoning}
                approvalMode={approvalMode}
                setApprovalMode={setApprovalMode}
                setEffort={setEffort}
                model={models[provider] || ''}
                setModel={setChatModel}
                onSettings={openChatSettings}
                onApply={applyChatProposal}
              />
            ))}
            <WorkspaceDivider active={active && screen === 'workspace'} />
            <section
              className="editor"
              aria-busy={savingProject}
              data-editor-view={view}
              data-drawing-open={drawingOpen || undefined}
              data-drawing-transition={drawingTransition ?? undefined}
            >
              <div className="editor-mode-bar" hidden={!projectEditorVisible} inert={drawingOpen}>
                <EditorViewSwitch view={view} onChange={selectEditorView} />
                <div className="editor-mode-actions" role="group" aria-label="Project actions">
                  {projectWindowActions}
                  {(view === 'canvas' ||
                    ((view === 'layout' || view === '3d') && Boolean(project?.pcb))) &&
                    rightSidebarAction}
                </div>
              </div>
              <div
                key={editorReset}
                className="editor-body"
                data-view={view}
                hidden={!projectEditorVisible}
                inert={drawingOpen}
              >
                <ComponentTagProvider
                  tags={componentTags}
                  parts={boardSchematic?.parts}
                  editing={{
                    host: capabilityHost,
                    revision: coreSnapshot.revision,
                    netDeleteBlock: () =>
                      schematicComposing.current || propertiesDraftPending()
                        ? 'Finish editing Properties before deleting a net.'
                        : layoutSyncStatus.pending || layoutSyncStatus.error
                          ? 'Complete PCB synchronization before deleting a net.'
                          : '',
                    disabled:
                      !active || screen !== 'workspace' || !rightSidebarVisible ||
                      !!modal || !!confirmation || sourceDraft !== null || drawingDisabled,
                  }}
                >
                <SchematicVisualization pages={pages} boardNets={project?.pcb?.nets} visibility={netVisibility}>
                <div
                  className="file-editor-surface schematic-surface"
                  hidden={view !== 'canvas'}
                  inert={Boolean(editorLoading)}
                >
                  <div className="schematic-drawing editor-drawing-region">
                    <RetainedSchematicToolbar
                      visible={
                        active && screen === 'workspace' && view === 'canvas' && projectEditorVisible
                      }
                    >
                      {() => (
                        <div
                          ref={bindToolbarWheel}
                          className="editor-toolbar"
                          role="group"
                          aria-label="Schematic tools"
                          hidden={view !== 'canvas'}
                        >
                          <div className="editor-primary-actions">
                            {schematicPlaceActions}
                            <div
                              className="editor-tool-group editor-history-actions"
                              role="group"
                              aria-label="History"
                            >
                              {projectRevertAction}
                              <ToolButton
                                label="Undo"
                                disabled={!coreSnapshot.canUndo}
                                onClick={undoStep}
                              >
                                <Undo2 size={16} />
                              </ToolButton>
                              <ToolButton
                                label="Redo"
                                disabled={!coreSnapshot.canRedo}
                                onClick={redoStep}
                              >
                                <Redo2 size={16} />
                              </ToolButton>
                            </div>
                          </div>
                          {(spiceAvailable || powerSimulationAvailable) && (
                            <div
                              className="editor-tool-group editor-plugin-actions"
                              role="group"
                              aria-label="Plugins"
                            >
                              {powerSimulationAvailable && (
                                <ToolButton
                                  label="Pulsim"
                                  active={schematicAnalysis === 'power'}
                                  disabled={sourcePending}
                                  onClick={() => {
                                    void capabilityHost.execute('powerSimulation.show', {}, { actor: 'human' })
                                      .catch((error) => reportError((error as Error).message));
                                  }}
                                >
                                  <PluginLogo id={POWER_SIMULATION_PLUGIN_ID} />
                                </ToolButton>
                              )}
                              {spiceAvailable && <ToolButton
                                label="SPICE"
                                active={simulationEnabled}
                                disabled={sourcePending}
                                onClick={() => {
                                  setModal(null);
                                  showRightSidebar();
                                  setSimulationOpened(true);
                                  setSchematicAnalysis('spice');
                                }}
                              >
                                <PluginLogo id={SPICE_PLUGIN_ID} />
                              </ToolButton>}
                            </div>
                          )}
                        </div>
                      )}
                    </RetainedSchematicToolbar>
                    <SchematicSheetPath {...sheetNavigation} />
                    <div className="schematic-viewport">
                      <div className="schematic-canvas-area">
                        <SchematicCanvas
                          reservedReferences={reservedReferences}
                          capabilityHost={capabilityHost}
                          getComponentActions={schematicComponentActions}
                          ruleFocus={schematicViewFocus}
                          showRuleMarker={schematicViewFocus !== canvasFocus}
                          active={active && screen === 'workspace' && view === 'canvas' && !drawingOpen}
                          editingBlocked={sourcePending || Boolean(coreSnapshot.editingBlocked)}
                          moveRequest={schematicMoveRequest}
                          onMoveStateChange={setSchematicMoveMode}
                          onMoveRequestHandled={onMoveRequestHandled}
                          navigationRequest={
                            schematicNavigationEligible ? schematicNavigationRequest : null
                          }
                          onNavigationRequestHandled={onNavigationRequestHandled}
                          key={doc.id}
                          onViewportChange={onCanvasViewportChange}
                          initialViewport={sheetViewports.current.get(doc.id)}
                          onOpenSheet={openSheetBlock}
                          onCreateSubsheet={createSubsheet}
                          onPlaceSheet={placeSubsheet}
                          agentActions={schematicAgentBusy ? undefined : agentMenuActions}
                          organizationMotion={organizationMotion}
                          doc={doc}
                          pages={pages}
                          selection={canvasSelection}
                          onSelection={setSelection}
                          onSelect={setSelected}
                          tool={tool}
                          probing={simulationVisible && rightSidebarVisible && !sourcePending}
                          onProbe={setProbe}
                          kind="R"
                          placement={placement}
                          onProperties={canvasProperties}
                          onDelete={canvasDelete}
                          annotationSessionId={activeSessionId}
                          annotations={annotations}
                          onAnnotationsChange={onAnnotationsChange}
                          onAnnotationAdd={onAnnotationAdd}
                          onCommit={commit}
                          onCommitMotion={commitMotion}
                          getRevision={getPropertiesRevision}
                          onPlacePart={placeCanvasPart}
                          setTool={setTool}
                          fitKey={fitKey}
                          onPosition={coordinates.update}
                          ruleTargetPicker={view === 'canvas' ? currentRuleTargetPicker : undefined}
                          grid={grid}
                          gridSpacing={gridSpacing}
                          layers={layers}
                          selectionFilters={selectionFilters}
                          leftButtonDrag={appearanceSettings.appearance.leftButtonDrag}
                          onError={reportError}
                        />
                        {schematicAgentStatus && (
                          <div className="schematic-agent-status">
                            {schematicAgentBusy && <LoadingSignal />}
                            <span role="status">{schematicAgentStatus}</span>
                            {schematicAgentBusy && (
                              <button
                                type="button"
                                className="icon-button"
                                aria-label="Cancel Agent action"
                                title="Cancel Agent action"
                                onKeyDown={guardButtonActivation}
                                onKeyUp={guardButtonActivation}
                                onClick={() => schematicAgentRun.current?.abort()}
                              >
                                <X size={15} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      <div
                        ref={waveformHost}
                        className="simulation-host"
                        hidden={!waveformVisible}
                      >
                        <BottomPanelResize
                          label="Resize waveform panel"
                          target={waveformHost}
                          visible={waveformVisible}
                        />
                      </div>
                    </div>
                    {view === 'canvas' && rulePanel}
                    {view === 'canvas' && drawingStatusBar}
                  </div>
                  <InspectorResize
                    target={propertiesDock}
                    {...planarSidebarSizing}
                    axes={['width']}
                    gutter
                    hidden={!rightSidebarVisible}
                    minWidth={280}
                    bounds={() => editorDockResizeBounds(propertiesDock.current?.parentElement)}
                  />
                  <div
                    ref={propertiesDock}
                    className="schematic-properties-dock editor-sidebar-sections"
                    role="complementary"
                    aria-label="Schematic sidebar"
                    data-testid="schematic-properties-panel"
                    data-analysis-open={simulationVisible || powerSimulationVisible || undefined}
                    hidden={!rightSidebarVisible}
                    style={{ width: planarSidebarSize.width }}
                  >
                    <div
                      ref={simulationSettingsHost}
                      className="simulation-settings-host editor-sidebar-plugin"
                      hidden={!simulationVisible && !powerSimulationVisible}
                    />
                    <EditorDisplayDrawer
                      label="Properties"
                      className="editor-properties-drawer"
                      open={schematicSections.properties}
                      onOpenChange={(open) => setSchematicSectionOpen('properties', open)}
                      headerActions={
                        inspectedField && part ? (
                          <button
                            className="icon-button"
                            aria-label="Component properties"
                            title="Component properties"
                            disabled={!propertiesActive}
                            onClick={() => openProperties(part.id)}
                          >
                            <SlidersHorizontal size={17} />
                          </button>
                        ) : undefined
                      }
                    >
                      {propertiesMounted && (part || label || wire || note || inspectedSheet) ? (
                        <aside
                          ref={propertiesInspector}
                          inert={!propertiesPresented}
                          className={
                            'inspector' +
                            (part ? ' part-inspector' : '') +
                            (inspectedField ? ' field-inspector' : '')
                          }
                          aria-label="Object properties"
                          key={
                            inspectedSheetPinId ?? inspectedSheet?.id ??
                            (inspectedField ? activeSelection : selected)
                          }
                        >
                          <div className="inspector-body">
                            {inspectedSheet ? (
                              <SheetProperties
                                sheet={inspectedSheet}
                                pinId={inspectedSheetPinId}
                                drafts={sheetPropertiesDrafts.current}
                                active={propertiesActive}
                                onApply={applySheetEdit}
                                onDelete={() => {
                                  if (canEditProperties()) remove([inspectedSheet.id]);
                                }}
                                onDeletePin={deleteSheetPin}
                                onAddPin={addSheetPin}
                                onRequestSave={requestPropertiesSave}
                              />
                            ) : part ? (
                              <>
                                {!inspectedField && (
                                  <PartIdentity part={part} library={doc.libraries[part.libId]} />
                                )}
                                {inspectedField && fieldPosition && activeSelection ? (
                                  <FieldProperties
                                    active={propertiesActive}
                                    onRequestSave={requestPropertiesSave}
                                    field={inspectedField.field}
                                    text={
                                      inspectedField.field === 'Reference'
                                        ? part.ref
                                        : inspectedField.field === 'Value'
                                          ? displayPartValue(part)
                                          : partFields(part)[inspectedField.field] || ''
                                    }
                                    position={fieldPosition}
                                    onText={(text) => {
                                      if (!canEditProperties()) return false;
                                      const change = preparePartProperties(
                                        part,
                                        inspectedField.field === 'Reference' ? text : part.ref,
                                        inspectedField.field === 'Value'
                                          ? text
                                          : displayPartValue(part),
                                        Object.entries(partFields(part)).map(([name, value]) => ({
                                          name,
                                          value: name === inspectedField.field ? text : value,
                                        })),
                                      );
                                      return (
                                        !change ||
                                        saveFields(change.ref, change.value, change.fields, part.id)
                                      );
                                    }}
                                    onPosition={(position) =>
                                      canEditProperties() &&
                                      commit(moveText(doc, activeSelection, position))
                                    }
                                  />
                                ) : (
                                  <>
                                    <PartProperties
                                      circuit={doc}
                                      active={propertiesActive}
                                      onPickRuleTarget={
                                        canPickRuleTarget ? startRuleTargetPick : undefined
                                      }
                                      spiceAvailable={spiceAvailable}
                                      powerTarget={powerMember ? setPowerTarget : undefined}
                                      fileId={fileId}
                                      projectSource={source}
                                      getRevision={getPropertiesRevision}
                                      onRequestSave={requestPropertiesSave}
                                      capabilityHost={capabilityHost}
                                      onDraftPendingChange={onPropertiesPendingChange}
                                      key={part.id}
                                      part={part}
                                      tabAction={propertiesDeleteAction}
                                      modelFields={
                                        propertiesFootprint && propertiesBoard ? (
                                          <FootprintModels
                                            key={propertiesFootprint.id}
                                            footprint={propertiesFootprint}
                                            projectSource={source}
                                            active={propertiesActive}
                                            fileId={fileId}
                                            getRevision={getPropertiesRevision}
                                            capabilityHost={capabilityHost}
                                            onChange={(models) =>
                                              saveComponentFootprint(propertiesBoard, {
                                                ...propertiesFootprint,
                                                models,
                                              })
                                            }
                                          />
                                        ) : (
                                          <UnassignedModelField />
                                        )
                                      }
                                      geometryFields={
                                        <div className="geometry-fields component-geometry">
                                          {(['x', 'y', 'rotation'] as const).map((key) => (
                                            <NumberField
                                              key={part.id + key}
                                              label={
                                                key === 'rotation'
                                                  ? 'Rotation (°)'
                                                  : key.toUpperCase() + ' (mm)'
                                              }
                                              accessibleLabel={
                                                key === 'rotation'
                                                  ? 'Component rotation'
                                                  : 'Component ' + key.toUpperCase() + ' position'
                                              }
                                              value={part[key]}
                                              format={fmt}
                                              step={key === 'rotation' ? 'any' : '1.27'}
                                              min={key === 'rotation' ? -360 : -100000}
                                              max={key === 'rotation' ? 360 : 100000}
                                              active={propertiesActive}
                                              onCommit={(value) =>
                                                canEditProperties() &&
                                                patchGeometry(key, String(value)).success
                                              }
                                              onRequestSave={requestPropertiesSave}
                                            />
                                          ))}
                                        </div>
                                      }
                                      onSave={saveSelectedPartProperties}
                                    />
                                  </>
                                )}
                              </>
                            ) : note ? (
                              <SchematicNoteProperties
                                key={note.kind}
                                note={note}
                                drafts={notePropertiesDrafts.current}
                                active={propertiesActive}
                                onCommit={(changes) => {
                                  if (!canEditProperties() || schematicComposing.current)
                                    return false;
                                  const snapshot = core.getSnapshot();
                                  if (
                                    snapshot.sourceDraft !== null ||
                                    snapshot.editingBlocked ||
                                    !snapshot.project ||
                                    findSchematic(snapshot.project, doc.id) !== doc
                                  )
                                    return false;
                                  const next = prepareSchematicNoteProperties(doc, note.shape.id, changes);
                                  return next === doc || commit(next);
                                }}
                                onRequestSave={requestPropertiesSave}
                              />
                            ) : label ? (
                              <div className="layout-property-section">
                                <label className="layout-field">
                                  Net name
                                  <input
                                    aria-label="Net name"
                                    key={`${label.id}:${label.text}`}
                                    defaultValue={label.text}
                                    disabled={!propertiesActive}
                                    onBlur={(e) => {
                                      saveNetName(e.currentTarget.value);
                                    }}
                                    onKeyDown={(e) => {
                                      if (
                                        !propertiesActive ||
                                        e.nativeEvent.isComposing ||
                                        e.nativeEvent.keyCode === 229
                                      ) {
                                        e.stopPropagation();
                                        return;
                                      }
                                      if (isCommandModifier(e) && e.key.toLowerCase() === 's') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (saveNetName(e.currentTarget.value))
                                          requestPropertiesSave(e.shiftKey);
                                        return;
                                      }
                                      if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        e.currentTarget.value = label.text;
                                      }
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        e.currentTarget.blur();
                                      }
                                    }}
                                  />
                                </label>
                                {label.scope === 'global' && (
                                  <div className="layout-property-select">
                                    <span>Shape</span>
                                    <Select
                                      label="Global label shape"
                                      disabled={!propertiesActive}
                                      value={label.shape || 'input'}
                                      options={labelShapes.map((value) => ({
                                        value,
                                        label: value.replace('_', ' '),
                                      }))}
                                      onChange={(shape) => {
                                        if (!canEditProperties()) return;
                                        commit(
                                          saveLabel(doc, {
                                            id: label.id,
                                            shape: shape as (typeof labelShapes)[number],
                                          }).circuit,
                                        );
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="wire-properties layout-property-section">
                                <strong>Wire</strong>
                                <div className="layout-property-readout">
                                  <span>Length</span>
                                  <output>
                                    {Math.hypot(
                                      wire!.a.x - wire!.b.x,
                                      wire!.a.y - wire!.b.y,
                                    ).toFixed(2)}{' '}
                                    mm
                                  </output>
                                </div>
                              </div>
                            )}
                          </div>
                          {!part && propertiesDeleteAction && (
                            <footer className="inspector-footer">{propertiesDeleteAction}</footer>
                          )}
                        </aside>
                      ) : (
                        <section className="schematic-properties-empty">
                          <PropertiesEmptyState icon={SymbolIcon}>
                            {tool === 'annotate'
                              ? propertyHints.annotate
                              : wire
                                ? propertyHints.wire
                                : propertyHints.schematic}
                          </PropertiesEmptyState>
                        </section>
                      )}
                    </EditorDisplayDrawer>
                    <div className="editor-display-drawers">
                      <EditorDisplayDrawer
                        label="Visualization"
                        className="editor-visualization-drawer"
                        open={schematicSections.visualization}
                        onOpenChange={(open) => setSchematicSectionOpen('visualization', open)}
                      >
                        <SchematicLayers
                          layers={displayLayers}
                          onChange={(schematicLayers) =>
                            appearanceSettings.update({
                              ...appearanceSettings.appearance,
                              schematicLayers,
                            })
                          }
                          disabled={!appearanceSettings.ready}
                          error={appearanceSettings.error}
                        />
                      </EditorDisplayDrawer>
                      <EditorDisplayDrawer
                        label="Selection"
                        className="editor-filters-drawer"
                        open={schematicSections.selection}
                        onOpenChange={(open) => setSchematicSectionOpen('selection', open)}
                      >
                        <SchematicSelectionFilters
                          filters={selectionFilters}
                          onChange={setSelectionFilters}
                        />
                      </EditorDisplayDrawer>
                    </div>
                  </div>
                </div>
                </SchematicVisualization>
                {layoutOpened && project && (
                  <LayoutTagAnalysisProvider
                    board={project.pcb ?? undefined}
                    open={parasiticsVisible}
                    enabled={parasiticsPicking && parasiticsMode === 'tags'}
                  >
                    <div
                      className="file-editor-surface"
                      hidden={view !== 'layout'}
                      inert={Boolean(editorLoading)}
                    >
                      <Suspense
                        fallback={
                          <WorkspaceLoading
                            panel
                            detail={editorProjectTitle}
                            label="Loading the PCB layout editor"
                          />
                        }
                      >
                        <RetainedLayoutEditor
                          canvasModes={canvasModes}
                          fillRules={fillRules}
                          getComponentActions={layoutComponentActions}
                          visible={
                            active &&
                            screen === 'workspace' &&
                            view === 'layout' &&
                            projectEditorVisible
                          }
                          sidebarVisible={rightSidebarVisible}
                          sidebarSizing={planarSidebarSizing}
                          onShowSidebar={showRightSidebar}
                          ruleFocus={layoutViewFocus}
                          changeBlockRef={layoutChangeBlock}
                          showRuleMarker={layoutViewFocus !== canvasFocus}
                          capabilityHost={capabilityHost}
                          agentContextRef={layoutAgentContext}
                          board={project.pcb ?? undefined}
                          schematic={boardSchematic!}
                          grid={grid}
                          gridSpacing={layoutGridSpacing}
                          placementSuggestionRevision={
                            appearanceSettings.layoutPreferences.enabled &&
                            !sourcePending &&
                            !coreSnapshot.editingBlocked
                              ? coreSnapshot.revision
                              : undefined
                          }
                          leftButtonDrag={appearanceSettings.appearance.leftButtonDrag}
                          gridControl={view === 'layout' ? gridDensityControl : undefined}
                          ruleStatus={view === 'layout' ? ruleStatus : undefined}
                          rulePanel={view === 'layout' ? rulePanel : undefined}
                          draftStatus={draftStatus || undefined}
                          imageExportBlocked={sourcePending || Boolean(coreSnapshot.editingBlocked)}
                          active={
                            active &&
                            screen === 'workspace' &&
                            view === 'layout' &&
                            !modal &&
                            !confirmation
                          }
                          onPreparePosition={preparePosition}
                          onCommit={commitBoardWithFill}
                          fileId={fileId}
                          projectSource={source}
                          getRevision={getPropertiesRevision}
                          onPickRuleTarget={
                            view === 'layout' && canPickRuleTarget ? startRuleTargetPick : undefined
                          }
                          ruleTargetPicker={view === 'layout' ? currentRuleTargetPicker : undefined}
                          onSavePartProperties={saveLayoutPartProperties}
                          onEditFootprintText={editFootprintText}
                          onRequestSave={requestPropertiesSave}
                          syncStatus={layoutSyncStatus}
                          undoAction={undoAction}
                          analysisAction={layoutPluginActions}
                          analysisDrawing={thermalDrawing}
                          analysisComponentSurface={currentThermalPresentation?.surface}
                          analysisComponentDetail={thermalComponentDetail}
                          analysisMarkers={thermalMarkers}
                          onAnalysisComponentChange={setThermalSelectedFootprint}
                          analysisOutlineSurface={
                            currentThermalPresentation?.shown &&
                            currentThermalPresentation.outlinesShown
                              ? currentThermalPresentation.surface
                              : undefined
                          }
                          analysisReadout={thermalReadout}
                          analysisPanel={layoutAnalysisPanelMount}
                          analysisPanelMode={layoutAnalysis}
                          powerIntegrityResult={powerIntegrityResult}
                          analysisLocateRef={thermalLocateRef}
                          analysisObjectLocateRef={emcLocateRef}
                          onAnalysisProbe={
                            currentThermalPresentation?.probing
                              ? currentThermalPresentation.probeAt
                              : undefined
                          }
                          analysisComposing={
                            powerIntegrityVisible
                              ? editComposing
                              : parasiticsPicking
                                ? parasiticsComposing
                                : undefined
                          }
                          analysisNetId={parasiticsNetId}
                          analysisNetSelectionRef={layoutParasiticsSelection}
                          onAnalysisNetSelection={
                            parasiticsPicking && parasiticsMode === 'net'
                              ? selectLayoutParasiticsNet
                              : undefined
                          }
                          analysisTerminals={parasiticsTerminals}
                          onAnalysisTerminalSelection={
                            parasiticsPicking && parasiticsMode === 'terminal'
                              ? selectLayoutParasiticsTerminal
                              : undefined
                          }
                          analysisImportBlockRef={
                            parasiticsPicking ? layoutParasiticsImportBlock : undefined
                          }
                          annotationSessionId={activeSessionId}
                          annotations={annotations}
                          onAnnotationsChange={onAnnotationsChange}
                          annotationDisabled={sourcePending}
                          onAnnotationAdd={onAnnotationAdd}
                        />
                      </Suspense>
                      {/* Keep plugin lifecycle updates outside the retained editor's hidden tree. */}
                      {layoutAnalysisPanelTarget &&
                        createPortal(
                          <>
                            {thermalPanel}
                            {powerIntegrityOpened && powerIntegrityAvailable && project.pcb && (
                              <Suspense fallback={null}>
                                <PowerIntegrityPanel
                                  key={project.pcb.id}
                                  board={project.pcb}
                                  schematic={boardSchematic!}
                                  revision={coreSnapshot.revision}
                                  visible={powerIntegrityVisible}
                                  onClose={closePowerIntegrity}
                                  onRun={runPowerIntegrity}
                                  onResult={publishPowerIntegrityOverlay}
                                  spiceImport={powerIntegritySpice}
                                />
                              </Suspense>
                            )}
                            {emcVisible && project.pcb && (
                              <Suspense fallback={null}>
                                <EmcAnalysisPanel
                                  host={capabilityHost}
                                  revision={coreSnapshot.revision}
                                  board={project.pcb}
                                  selectedNetId={emcSelectedNetId}
                                  onLocate={(objectId) => {
                                    const current = core.getSnapshot();
                                    if (
                                      !emcVisible ||
                                      !contextActive.current ||
                                      modal ||
                                      confirmation ||
                                      current.sourceDraft !== null ||
                                      current.editingBlocked ||
                                      current.revision !== coreSnapshot.revision ||
                                      current.project?.pcb !== project.pcb ||
                                      schematicComposing.current ||
                                      propertiesDraftPending()
                                    )
                                      return false;
                                    return emcLocateRef.current?.(objectId) ?? false;
                                  }}
                                  onClose={() => {
                                    setLayoutAnalysis((current) =>
                                      current === 'emc' ? null : current,
                                    );
                                    emcButton.current?.focus({ preventScroll: true });
                                  }}
                                />
                              </Suspense>
                            )}
                            {parasiticsVisible && project.pcb && (
                              <Suspense fallback={null}>
                                <LayoutParasiticsPanel
                                  board={project.pcb}
                                  schematic={boardSchematic!}
                                  pages={pages}
                                  parentSchematicId={doc?.id ?? project.schematic.id}
                                  host={capabilityHost}
                                  revision={coreSnapshot.revision}
                                  mode={parasiticsMode}
                                  onModeChange={changeParasiticsMode}
                                  terminalIds={parasiticsTerminalIds}
                                  onClearSelection={clearLayoutParasiticsSelection}
                                  selectedNetId={parasiticsNetId}
                                  onSelectNet={setParasiticsNet}
                                  composing={parasiticsComposing}
                                  onClose={closeParasitics}
                                  getImportBlock={getParasiticsImportBlock}
                                  onImported={showImportedParasitics}
                                />
                              </Suspense>
                            )}
                          </>,
                          layoutAnalysisPanelTarget,
                        )}
                    </div>
                  </LayoutTagAnalysisProvider>
                )}
                {objectOpened && project && (
                  <div
                    className="file-editor-surface pcb-3d-surface"
                    hidden={view !== '3d'}
                    inert={Boolean(editorLoading)}
                  >
                    {(layoutSyncStatus.pending || layoutSyncStatus.error) && (
                      <div
                        className="layout-sync-status model-sync-status"
                        role={layoutSyncStatus.error ? 'alert' : 'status'}
                      >
                        <span>
                          {layoutSyncStatus.pending
                            ? 'Loading assigned footprints…'
                            : layoutSyncStatus.error}
                        </span>
                        {layoutSyncStatus.error && (
                          <button
                            className="secondary"
                            aria-label="Retry footprint synchronization"
                            disabled={sourceDraft !== null || Boolean(coreSnapshot.editingBlocked)}
                            onKeyDown={(event) => {
                              if (
                                event.nativeEvent.isComposing ||
                                event.nativeEvent.keyCode === 229
                              ) {
                                event.preventDefault();
                                event.stopPropagation();
                              }
                            }}
                            onClick={retryLayoutSync}
                          >
                            <RotateCw size={16} aria-hidden="true" />
                            Retry
                          </button>
                        )}
                      </div>
                    )}
                    <div className="pcb-3d-preview-surface">
                      {project.pcb ? (
                        <Suspense
                          fallback={
                            <WorkspaceLoading
                              panel
                              detail={editorProjectTitle}
                              label="Loading the Assembly editor"
                            />
                          }
                        >
                          <RetainedModelPreview
                            canvasModes={canvasModes}
                            projectTitle={editorProjectTitle}
                            revertAction={projectRevertAction}
                            getComponentActions={modelComponentActions}
                            componentFocus={
                              modelComponentFocus?.revision === coreSnapshot.revision
                                ? modelComponentFocus
                                : null
                            }
                            visible={
                              active &&
                              screen === 'workspace' &&
                              view === '3d' &&
                              projectEditorVisible
                            }
                            sidebarVisible={rightSidebarVisible}
                            sidebarSizing={assemblySidebarSizing}
                            onShowSidebar={showRightSidebar}
                            active={
                              active &&
                              screen === 'workspace' &&
                              view === '3d' &&
                              !modal &&
                              !confirmation
                            }
                            board={project.pcb}
                            fileId={fileId}
                            projectSource={source}
                            getRevision={getPropertiesRevision}
                            onPickRuleTarget={
                              view === '3d' && canPickRuleTarget ? startRuleTargetPick : undefined
                            }
                            ruleTargetPicker={view === '3d' ? currentRuleTargetPicker : undefined}
                            onSavePartProperties={saveLayoutPartProperties}
                            onFootprintChange={saveComponentFootprint}
                            onRequestSave={requestPropertiesSave}
                            onBoardThicknessChange={saveModelBoardThickness}
                            onModeChange={setModelMode}
                            onSketchPointerChange={modelSketchCoordinates.update}
                            onEditingDraftChange={setModelDrawingBlocked}
                            changeBlockRef={assemblyChangeBlock}
                            schematic={boardSchematic!}
                            grid={grid}
                            gridSpacing={modelGridSpacing}
                            gridSettings={editorGrids['3d']}
                            viewState={pcb3DView}
                            statusBar={view === '3d' ? drawingStatusBar : undefined}
                            rulePanel={view === '3d' ? rulePanel : undefined}
                            annotationProps={modelAnnotationProps}
                            modelCad={modelCad}
                            undoDepth={coreSnapshot.undoDepth}
                            redoDepth={coreSnapshot.redoDepth}
                            capabilityHost={capabilityHost}
                            revision={String(coreSnapshot.revision)}
                            sourcePending={sourcePending || Boolean(coreSnapshot.editingBlocked)}
                            onModelChecksChange={onModelChecksChange}
                            modelCheckFocus={modelCheckFocus}
                            modelCheckRecheck={modelCheckRecheck}
                          />
                        </Suspense>
                      ) : (
                        <div className="pcb-model-preview">
                          <div className="pcb-3d-empty">
                            <p>No PCB layout in this project.</p>
                            <button className="secondary" onClick={() => changeView('layout')}>
                              Open Layout
                            </button>
                          </div>
                          {view === '3d' && rulePanel}
                          {view === '3d' && drawingStatusBar}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                </ComponentTagProvider>
                <div
                  className="file-editor-surface"
                  hidden={view !== 'source'}
                  inert={Boolean(editorLoading)}
                >
                  {sourceOpened && (
                    <Suspense
                      fallback={
                        <WorkspaceLoading
                          panel
                          detail={editorProjectTitle}
                          label="Loading the native Source editor"
                        />
                      }
                    >
                      <RetainedSourceEditor
                        trailingAction={projectRevertAction}
                        ruleStatus={view === 'source' ? ruleStatus : undefined}
                        rulePanel={view === 'source' ? rulePanel : undefined}
                        visible={sourceVisible}
                        active={
                          active &&
                          screen === 'workspace' &&
                          view === 'source' &&
                          !modal &&
                          !confirmation
                        }
                        status={
                          diskObservationSelected && directoryObservation.selectedPending
                            ? 'Unsaved changes'
                            : draftStatus || undefined
                        }
                        files={sourceFiles}
                        directories={directoryObservation.directories}
                        fileError={directoryObservation.error}
                        activeFile={activeSourceFile?.name}
                        onSelectFile={setSelectedSourceFile}
                        value={activeSourceFile?.source ?? ''}
                        pending={selectedSourcePending}
                        applyLabel={diskObservationSelected ? 'Save file' : 'Apply'}
                        draftActionsBlocked={sourceDraftActionsBlocked}
                        error={sourceError}
                        onChange={onSourceChange}
                        onApply={onSourceApply}
                        onCopy={onSourceCopy}
                      />
                    </Suspense>
                  )}
                </div>
                {gitOpened && project && (
                  <Suspense fallback={null}>
                    <RetainedProjectHistory
                      key={`${fileId}:${filename}:${gitDestination}`}
                      visible={active && screen === 'workspace' && modal === 'history'}
                      onClose={closeHistory}
                      capabilityHost={capabilityHost}
                      fileId={fileId}
                      source={source}
                      sourcePending={sourcePending || Boolean(coreSnapshot.editingBlocked)}
                      onSave={saveCurrentProject}
                    />
                  </Suspense>
                )}
                {editorLoading && (
                  <div className="editor-mode-loading" data-editor-mode-loading>
                    <WorkspaceLoading panel {...editorLoading} />
                  </div>
                )}
              </div>
              {(drawingOpen || drawingPending) && project && doc && (
                <div
                  className="component-drawing-host"
                  id={drawingPanelId}
                  ref={drawingHost}
                  hidden={!drawingOpen}
                  inert={!drawingOpen || drawingTransition === 'closing'}
                >
                  <Suspense fallback={<WorkspaceLoading panel label="Loading the drawing editor" />}>
                    <ComponentDrawingEditor
                      key={editorReset}
                      ref={drawingEditor}
                      project={project}
                      schematic={doc}
                      fileId={fileId}
                      capabilityHost={capabilityHost}
                      revision={String(coreSnapshot.revision)}
                      initialTab={drawingTab}
                      visible={active && drawingOpen}
                      savedRevision={drawingSavedRevision}
                      onPendingChange={setDrawingPending}
                      onSaveProject={saveCurrentProject}
                      onRevertProject={requestProjectRevert}
                      canRevertProject={mayRevertProject}
                      onTabChange={setDrawingTab}
                      gridSettings={editorGrids}
                      presentationRef={drawingPresentation}
                      sidebar={{
                        visible: rightSidebarVisible,
                        onToggle: toggleRightSidebar,
                        sizing: { ...drawingSidebarSizing, minWidth: 280 },
                      }}
                      onClose={closeComponentDrawing}
                      onApplied={(kind, id) => {
                        if (kind === 'symbol' && id) {
                          selectCommittedSchematicPart(doc.id, id);
                          setTool('select');
                        }
                        void closeComponentDrawing('canvas');
                      }}
                    />
                  </Suspense>
                </div>
              )}
              {screen === 'workspace' && operationNotice}
            </section>
          </div>
        )}
        {renameTarget && (
          <RenameDialog
            kind={renameTarget.kind}
            initialName={renameTarget.name}
            onClose={() => setRenameTarget(null)}
            onRename={(name) => {
              if (closingDocument.current) throw new Error('This project is closing.');
              if (renameTarget.kind === 'project') {
                const current = core.getSnapshot().project;
                if (!current) throw new Error('The project is no longer open.');
                core.execute('project.rename', { name });
              } else {
                const id = renameTarget.id;
                if (!sessions.some((session) => session.id === id))
                  throw new Error('The conversation is no longer available.');
                setSessionState((current) => renameSession(current, id, name));
              }
              setRenameTarget(null);
            }}
          />
        )}
        <input
          ref={fileInput}
          type="file"
          hidden
          multiple
          accept=".kicad_pro,.kicad_sch,.kicad_pcb,.FCStd"
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            const f = selected.find((file) => /\.kicad_pro$/i.test(file.name)) ??
              selected.find((file) => /\.kicad_(pcb|sch)$/i.test(file.name)) ?? selected[0];
            event.currentTarget.value = '';
            if (!f) return;
            void runProjectOpen(
              { label: 'Reading selected files', detail: f.name },
              async (report) => {
                const companions = selected.filter((file) => /\.fcstd$/i.test(file.name));
                if (companions.length > 1) throw new Error('Choose just one matching .FCStd file.');
                const browserFile = companions.length
                  ? await readBrowserAssembly(companions[0])
                  : undefined;
                const files = await Promise.all(
                  selected.map(async (file) => {
                    if (browserFile && file === companions[0])
                      return {
                        name: file.name,
                        source: browserFile.source,
                        encoding: 'fcstd' as const,
                      };
                    return { name: file.name, source: await file.text() };
                  }),
                );
                report({ label: 'Validating selected files', detail: f.name });
                const d = projectFromNativeFiles({ entry: f.name, files });
                await enterDocument(
                  d,
                  f.name,
                  false,
                  '',
                  undefined,
                  undefined,
                  `browser:${f.name}:${d.id}`,
                  report,
                  browserFile,
                );
              },
            );
          }}
        />
        {screen === 'plugins' && (
          <div className="plugins-layout" inert={projectOpening}>
            <nav className="home-sidebar" aria-label="Plugin page navigation">
              <NavigationButton
                compact
                icon={FolderPlus}
                label="New project"
                onClick={() => newFile()}
              />
              <NavigationButton
                compact
                icon={FolderOpen}
                label="Open project"
                onClick={() => void open()}
              />
              <NavigationButton
                compact
                icon={Blocks}
                label="Plugins"
                active
                onClick={openPlugins}
              />
              <ProjectNavigation
                projects={projects}
                active={active && screen === 'plugins'}
                onAction={onProjectAction}
                onSessionAction={onProjectSessionAction}
                activeSessionId={activeSessionId}
                onSelectSession={(id, sessionId) => onSelectProject(id, sessionId)}
                onSelect={onSelectProject}
                onNewSession={onNewProjectSession}
              />
              <div className="rail-spacer" />
              {active && <DesktopUpdateButton />}
              <AgentPicker
                compact
                provider={provider}
                agents={agents}
                onChange={setProvider}
                disabled={Boolean(runningSessions[activeSessionId])}
              />
              <NavigationButton
                compact
                icon={Settings}
                label="Settings"
                onClick={() => setModal('settings')}
              />
            </nav>
            <Suspense fallback={<WorkspaceLoading panel label="Loading plugins" />}>
              <PluginsPage
                capabilityHost={capabilityHost}
                onBack={() => setScreen(beforePlugins.current)}
              />
            </Suspense>
          </div>
        )}
        {(modal === 'library' || modal === 'power') && doc && (
          <DeferredDialog title="Choose symbol" onClose={() => setModal(null)}>
            <LibraryChooser
              capabilityHost={capabilityHost}
              kind="symbols"
              initialLibrary={modal === 'power' ? 'power' : ''}
              onClose={() => setModal(null)}
              onChoose={async (detail, unit, _model, signal) => {
                if (!('symbol' in detail) || detail.error) return;
                if (!(await changeView('canvas', signal, false, true)))
                  throw new Error('Finish the pending editor changes before placing a component.');
                const basis = core.getSnapshot();
                const project = basis.project;
                const schematic = project && findSchematic(project, doc.id);
                if (!project || !schematic || basis.editingBlocked || basis.sourceDraft !== null)
                  throw new Error('The target schematic is unavailable.');
                if (propertiesDraftPending())
                  throw new Error('Apply or discard the Properties edits before placing a component.');
                const footprint = partFootprint(createLibraryPart(schematic, detail.symbol, 0, 0, unit));
                let preparedPackage;
                if (onlineFootprintLibrary(footprint)) {
                  const unavailable =
                    detail.footprintPreview === 'unavailable' && detail.footprint === footprint;
                  const nativeFiles = unavailable
                    ? undefined
                    : await prepareSchematicPackage(project, footprint, signal);
                  preparedPackage = { project, footprint, nativeFiles };
                }
                signal.throwIfAborted();
                if (!contextActive.current || current.current?.id !== schematic.id || core.getSnapshot() !== basis)
                  throw new Error('The project changed while preparing this component. Try again.');
                setPlacement({ symbol: detail.symbol, unit, package: preparedPackage });
                setModal(null);
                setTool('place');
                queueSchematicNavigation('place');
              }}
            />
          </DeferredDialog>
        )}
        {modal === 'parts' && doc && (
          <PartsList
            size={partsSize}
            onResize={setPartsSize}
            parts={doc.parts}
            selected={selected}
            onEdit={openProperties}
            onLocate={async (id) => {
              if (schematicComposing.current || propertiesDraftPending()) return;
              const schematicId = doc.id;
              // A newer view can start preparing after changeView resolves
              // but before this continuation runs. Never queue its stale fit.
              const opening = changeView('canvas');
              const intent = navigationIntent.current;
              if (!(await opening) || intent !== navigationIntent.current) return;
              const snapshot = core.getSnapshot();
              const sheet = snapshot.project ? findSchematic(snapshot.project, schematicId) : null;
              if (
                !contextActive.current ||
                current.current?.id !== schematicId ||
                snapshot.sourceDraft !== null ||
                snapshot.editingBlocked ||
                schematicComposing.current ||
                propertiesDraftPending() ||
                !sheet?.parts.some((part) => part.id === id)
              )
                return;
              const selectable = selectableSchematicIds(sheet, layers, selectionFilters);
              setCanvasSelection(selectable.has(id) ? [id] : emptySelection);
              setPropertiesDismissed(false);
              setInspectedPartId(null);
              setExplicitPropertiesId(null);
              setTool('select');
              setModal(null);
              queueSchematicNavigation('select', id);
            }}
            onClose={() => setModal(null)}
          />
        )}
        {powerSimulationAvailable && powerSimulationOpened && project && (
          <Suspense fallback={null}>
            <PowerSimulation
              key={project.schematic.id}
              host={capabilityHost}
              project={project}
              fileId={fileId}
              destinationRevision={gitDestination}
              sourcePending={sourcePending}
              componentTarget={powerMember && powerTarget?.dataset.part === part?.id ? powerTarget : null}
              componentRef={part?.ref}
              componentActive={propertiesActive}
              visible={active && powerSimulationVisible && screen === 'workspace'}
              current={() => {
                const snapshot = core.getSnapshot();
                return snapshot.project === project && snapshot.sourceDraft === null &&
                  !snapshot.editingBlocked && !closingDocument.current;
              }}
              settingsHost={simulationSettingsHost}
              waveformHost={waveformHost}
              onWaveformVisibilityChange={setPowerWaveforms}
            />
          </Suspense>
        )}
        {spiceAvailable && simulationProject && (
          <Suspense fallback={null}>
            <SimulationDialog
              capabilityHost={capabilityHost}
              project={simulationProject}
              agentContextRef={simulationAgentContext}
              fileId={fileId}
              visible={active && simulationVisible && screen === 'workspace'}
              onCloseSettings={() => {
                setSchematicAnalysis((current) => current === 'spice' ? null : current);
              }}
              settingsHost={simulationSettingsHost}
              sourcePending={sourcePending}
              probe={probe}
              waveformHost={waveformHost}
              onWaveformVisibilityChange={setWaveformRequested}
              onStoreModels={(models, expectedSource) => {
                if (!window.openpe) return true;
                const latest = projectRef.current;
                if (
                  !latest ||
                  sourceDraftRef.current !== null ||
                  latest.schematic.id !== simulationProject.schematic.id
                )
                  return false;
                if (serializeProject(latest) !== expectedSource) return false;
                return commitProject({ ...latest, simulationModels: models });
              }}
            />
          </Suspense>
        )}
        {modal === 'about' && (
          <DeferredDialog title="About OpenPE" onClose={() => setModal(null)} compact wide>
            <AboutDialog onClose={() => setModal(null)} />
          </DeferredDialog>
        )}
        {ruleSettingsOpen && project && (
          <DeferredDialog
            title="Rules"
            icon={<ClipboardCheck size={20} />}
            onClose={() => setModal(null)}
          >
            <RuleSettings
              erc={ercSeverities}
              drc={drcSettings}
              arc={arcSeverities}
              componentBounds={componentRuleBounds}
              retainedDraft={ruleSettingsDraft}
              initialTab={ruleSettingsTab}
              blockedReason={
                coreSnapshot.editingBlocked ??
                (sourcePending ? 'Apply Source edits before changing rules.' : '')
              }
              onApply={applyRuleSettings}
              onClose={() => setModal(null)}
            />
          </DeferredDialog>
        )}
        {(modal === 'settings' || modal === 'agent-settings') && (
          <DeferredDialog title="Settings" onClose={() => setModal(null)}>
            <SettingsDialog
              initialSection={modal === 'agent-settings' ? 'agents' : 'appearance'}
              appearance={appearanceSettings}
              agents={agents}
              detecting={detecting}
              error={agentError}
              onDetect={detectAgents}
              onEnterRawMode={onEnterRawMode}
              onClose={() => setModal(null)}
            />
          </DeferredDialog>
        )}
        {confirmation && (
          <ConfirmationDialog
            key={confirmation.kind}
            kind={confirmation.kind}
            documentTitle={confirmation.documentTitle ?? project?.name ?? project?.schematic.title}
            pendingAction={pendingConfirmationAction}
            error={operationMessage(confirmError)}
            onCancel={cancelConfirmation}
            onConfirm={finishConfirmation}
          />
        )}
      </main>
    </>
  );
}
