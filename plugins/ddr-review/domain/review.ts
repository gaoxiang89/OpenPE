import { compileCapabilitySchema } from '../../../api/capability-schema';
import type { Point } from '../../../lib/circuit';
import { insidePolygon, pointSegmentDistance, polygonEdges } from '../../../lib/pcb-collision';
import { pcbArc } from '../../../lib/pcb-geometry';
import {
  requireSupportedPCBCopper,
  type BoardZone,
  type CopperLayer,
  type PCB,
} from '../../../lib/pcb';
import type { Polygon } from '../../../lib/pcb-polygons';

export const DDR_REVIEW_PLUGIN_ID = 'ddr-review@openpe';

export const DDR_REVIEW_LIMITS = {
  groups: 16,
  groupNets: 64,
  differentialPairs: 32,
  referenceZones: 32,
  boardNets: 10_000,
  boardRecords: 100_000,
  boardVertices: 2_000_000,
  samplePitchMm: 0.5,
  maxIntervalsPerTrack: 32,
  maxSamplesPerTrack: 33,
  maxTotalSamples: 200_000,
  maxFindings: 256,
  maxObjectIdsPerFinding: 64,
  workOperations: 20_000_000,
  boundaryToleranceMm: 1e-7,
} as const;

const netIdSchema = { type: 'string', minLength: 1, maxLength: 200 };

export const DDR_REVIEW_INPUT_SCHEMA = {
  type: 'object',
  required: ['groups'],
  additionalProperties: false,
  properties: {
    groups: {
      type: 'array',
      minItems: 1,
      maxItems: DDR_REVIEW_LIMITS.groups,
      items: {
        type: 'object',
        required: ['name', 'netIds', 'maxSpreadMm'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 64 },
          netIds: {
            type: 'array',
            minItems: 2,
            maxItems: DDR_REVIEW_LIMITS.groupNets,
            uniqueItems: true,
            items: netIdSchema,
          },
          maxSpreadMm: { type: 'number', exclusiveMinimum: 0, maximum: 100_000 },
        },
      },
    },
    differentialPairs: {
      type: 'array',
      minItems: 0,
      maxItems: DDR_REVIEW_LIMITS.differentialPairs,
      items: {
        type: 'object',
        required: ['name', 'pNetId', 'nNetId', 'maxSkewMm'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 64 },
          pNetId: netIdSchema,
          nNetId: netIdSchema,
          maxSkewMm: { type: 'number', exclusiveMinimum: 0, maximum: 100_000 },
        },
      },
    },
    referenceZoneIds: {
      type: 'array',
      minItems: 0,
      maxItems: DDR_REVIEW_LIMITS.referenceZones,
      uniqueItems: true,
      items: netIdSchema,
    },
  },
};

export type DdrReviewInput = {
  groups: { name: string; netIds: string[]; maxSpreadMm: number }[];
  differentialPairs?: { name: string; pNetId: string; nNetId: string; maxSkewMm: number }[];
  referenceZoneIds?: string[];
};

export type DdrReviewNetLength = {
  netId: string;
  netName: string;
  /** Sum of straight track centreline lengths plus exact arc sweep lengths in mm. */
  lengthMm: number;
  trackCount: number;
  straightTrackCount: number;
  arcTrackCount: number;
  viaCount: number;
};

export type DdrReviewGroupResult = {
  name: string;
  maxSpreadMm: number;
  netIds: string[];
  minLengthMm: number;
  maxLengthMm: number;
  spreadMm: number;
  overBudget: boolean;
  nets: DdrReviewNetLength[];
};

export type DdrReviewDifferentialPairResult = {
  name: string;
  pNetId: string;
  nNetId: string;
  maxSkewMm: number;
  pLengthMm: number;
  nLengthMm: number;
  skewMm: number;
  overBudget: boolean;
  /** Sorted distinct track widths present on P and N in mm. */
  pWidthsMm: number[];
  nWidthsMm: number[];
  widthMismatch: boolean;
  pViaCount: number;
  nViaCount: number;
  viaCountMismatch: boolean;
};

export type DdrReviewReferenceNetCoverage = {
  netId: string;
  sampleCount: number;
  coveredSampleCount: number;
  unreferencedSampleCount: number;
  /** unreferencedSampleCount / sampleCount; 0 when sampleCount is 0. */
  unreferencedSampleFraction: number;
  representativePosition: Point | null;
};

export type DdrReviewReferencePlaneResult = {
  zoneIds: string[];
  referenceLayers: CopperLayer[];
  checkedNetCount: number;
  coveredSampleCount: number;
  totalSampleCount: number;
  nets: DdrReviewReferenceNetCoverage[];
};

export type DdrReviewFindingKind =
  'group-spread' | 'pair-skew' | 'pair-width' | 'reference-plane-gap';

export type DdrReviewFinding = {
  id: string;
  kind: DdrReviewFindingKind;
  severity: 'review';
  title: string;
  message: string;
  groupName?: string;
  netIds: string[];
  objectIds: string[];
  position: Point;
};

export type DdrReviewResult = {
  completeness: 'partial';
  groups: DdrReviewGroupResult[];
  differentialPairs: DdrReviewDifferentialPairResult[];
  referencePlane: DdrReviewReferencePlaneResult | null;
  findings: DdrReviewFinding[];
  findingsTruncated: boolean;
  coverageNotes: string[];
  notVerified: string[];
};

type ArcShape = { center: Point; radius: number; start: number; delta: number };

type MeasuredTrack = {
  id: string;
  netId: string;
  width: number;
  lengthMm: number;
  isArc: boolean;
  start: Point;
  mid?: Point;
  end: Point;
  arc: ArcShape | null;
};

type NetMeasure = {
  netId: string;
  netName: string;
  lengthMm: number;
  trackCount: number;
  straightTrackCount: number;
  arcTrackCount: number;
  viaCount: number;
  tracks: MeasuredTrack[];
};

const validateInput = compileCapabilitySchema(DDR_REVIEW_INPUT_SCHEMA);
const limitMessage = 'This PCB exceeds the DDR review inspection limit.';

function checkPoint(point: Point): void {
  if (
    !point ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    Math.max(Math.abs(point.x), Math.abs(point.y)) > 10_000_000
  )
    throw new Error('DDR review contains invalid or out-of-range PCB coordinates.');
}

function trackPoint(track: MeasuredTrack, fraction: number): Point {
  if (track.arc) {
    const angle = track.arc.start + track.arc.delta * fraction;
    return {
      x: track.arc.center.x + track.arc.radius * Math.cos(angle),
      y: track.arc.center.y + track.arc.radius * Math.sin(angle),
    };
  }
  return {
    x: track.start.x + (track.end.x - track.start.x) * fraction,
    y: track.start.y + (track.end.y - track.start.y) * fraction,
  };
}

function distinctSorted(values: number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

function longestTrack(net: NetMeasure): MeasuredTrack | undefined {
  let best: MeasuredTrack | undefined;
  for (const track of net.tracks) if (!best || track.lengthMm > best.lengthMm) best = track;
  return best;
}

function netMidpointPosition(net: NetMeasure): Point {
  const longest = longestTrack(net);
  return longest ? trackPoint(longest, 0.5) : { x: 0, y: 0 };
}

function cappedIds(values: string[]): string[] {
  return values.slice(0, DDR_REVIEW_LIMITS.maxObjectIdsPerFinding);
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Inspect accepted PCB centreline geometry and saved zone fill contours against
 * explicit user DDR review budgets. Read-only and always partial coverage.
 */
export function reviewDdrLayout(board: PCB, input: DdrReviewInput): DdrReviewResult {
  requireSupportedPCBCopper(board, 'DDR layout review', 'inspection');
  const check = validateInput(input);
  if (!check.valid) throw new Error(`DDR review input: ${check.error}`);
  if (board.nets.length > DDR_REVIEW_LIMITS.boardNets) throw new Error(limitMessage);

  let records =
    board.nets.length +
    board.tracks.length +
    (board.arcTracks?.length ?? 0) +
    board.vias.length +
    board.zones.length +
    board.footprints.length;
  const boundRecords = () => {
    if (records > DDR_REVIEW_LIMITS.boardRecords) throw new Error(limitMessage);
  };
  boundRecords();
  for (const footprint of board.footprints) {
    records += footprint.pads.length + (footprint.zones?.length ?? 0);
    boundRecords();
  }

  const netNames = new Map<string, string>();
  for (const net of board.nets) {
    if (netNames.has(net.id)) throw new Error('The PCB contains duplicate net IDs.');
    netNames.set(net.id, net.name);
  }
  const netMeasure = new Map<string, NetMeasure>();
  const requireNet = (netId: string): NetMeasure => {
    const name = netNames.get(netId);
    if (name === undefined) throw new Error(`Net ${netId} does not exist on this PCB.`);
    let measure = netMeasure.get(netId);
    if (!measure) {
      measure = {
        netId,
        netName: name,
        lengthMm: 0,
        trackCount: 0,
        straightTrackCount: 0,
        arcTrackCount: 0,
        viaCount: 0,
        tracks: [],
      };
      netMeasure.set(netId, measure);
    }
    return measure;
  };
  for (const group of input.groups) for (const netId of group.netIds) requireNet(netId);
  for (const pair of input.differentialPairs ?? []) {
    if (pair.pNetId === pair.nNetId)
      throw new Error(`Differential pair ${pair.name} requires distinct P and N nets.`);
    requireNet(pair.pNetId);
    requireNet(pair.nNetId);
  }

  const measureTrack = (track: {
    id: string;
    netId: string;
    width: number;
    start: Point;
    end: Point;
    mid?: Point;
  }) => {
    const measure = netMeasure.get(track.netId);
    if (!measure) return;
    checkPoint(track.start);
    checkPoint(track.end);
    if (track.mid) checkPoint(track.mid);
    if (!Number.isFinite(track.width) || track.width <= 0)
      throw new Error(`Track ${track.id} has an invalid copper width.`);
    const isArc = track.mid !== undefined;
    const arc = isArc ? pcbArc({ start: track.start, mid: track.mid!, end: track.end }) : null;
    const chord = Math.hypot(track.end.x - track.start.x, track.end.y - track.start.y);
    const lengthMm = arc ? arc.radius * Math.abs(arc.delta) : chord;
    if (!Number.isFinite(lengthMm) || (arc && !Number.isFinite(arc.delta)))
      throw new Error(`Track ${track.id} has invalid track geometry.`);
    measure.lengthMm += lengthMm;
    if (!Number.isFinite(measure.lengthMm)) throw new Error('Track length sum is not finite.');
    measure.trackCount++;
    if (isArc) measure.arcTrackCount++;
    else measure.straightTrackCount++;
    measure.tracks.push({
      id: track.id,
      netId: track.netId,
      width: track.width,
      lengthMm,
      isArc,
      start: { ...track.start },
      ...(track.mid ? { mid: { ...track.mid } } : {}),
      end: { ...track.end },
      arc: arc
        ? {
            center: { ...arc.center },
            radius: arc.radius,
            start: arc.start,
            delta: arc.delta,
          }
        : null,
    });
  };
  for (const track of board.tracks) measureTrack(track);
  for (const track of board.arcTracks ?? []) measureTrack(track);
  for (const via of board.vias) {
    const measure = netMeasure.get(via.netId);
    if (measure) measure.viaCount++;
  }

  const coverageNotes: string[] = [
    'Straight track lengths are exact Euclidean centreline lengths of board.tracks; imported arc tracks (board.arcTracks) use exact circular sweep length radius*|sweep angle| through start/mid/end, with chord fallback only for collinear degenerate arcs. Track totals sum all branches and stubs on each net; via barrels, pads and copper pours are excluded from length.',
    'Group spreadMm = maxLengthMm - minLengthMm over member net track totals and overBudget means spreadMm > maxSpreadMm. Differential skewMm = |pLengthMm - nLengthMm| and overBudget means skewMm > maxSkewMm. All mm budgets are user review intent, not JEDEC limits.',
    'widthsMm entries are sorted distinct track widths in mm. widthMismatch is true when P and N have different width sets or either net uses more than one distinct track width (an unrouted side with 0 widths mismatches a side with widths). viaCountMismatch compares pViaCount and nViaCount but is reported as a metric rather than a finding.',
    'Checks are read-only and use current accepted geometry without refilling zones, editing files, saving or creating undo history.',
  ];
  const notVerified: string[] = [
    'Timing closure, setup/hold windows, signal integrity, jitter, eye margins, insertion/return loss, crosstalk, return-current continuity, propagation delay and JEDEC compliance are not verified by geometric review.',
    'Net-wide track totals include branches and stubs and are not source-to-load path lengths or electrical flight times.',
  ];

  const allFindings: DdrReviewFinding[] = [];
  const groupResults: DdrReviewGroupResult[] = input.groups.map((group, groupIndex) => {
    const nets = group.netIds.map((netId) => netMeasure.get(netId)!);
    const lengths = nets.map((net) => net.lengthMm);
    const minLengthMm = Math.min(...lengths);
    const maxLengthMm = Math.max(...lengths);
    const spreadMm = maxLengthMm - minLengthMm;
    if (![minLengthMm, maxLengthMm, spreadMm].every(Number.isFinite))
      throw new Error('Group length spread could not be computed as finite numbers.');
    const overBudget = spreadMm > group.maxSpreadMm;
    if (overBudget) {
      const extremeIds = nets
        .filter((net) => net.lengthMm === minLengthMm || net.lengthMm === maxLengthMm)
        .flatMap((net) => net.tracks.map((track) => track.id));
      const longestNet = nets.find((net) => net.lengthMm === maxLengthMm)!;
      allFindings.push({
        id: `group-spread-${groupIndex}`,
        kind: 'group-spread',
        severity: 'review',
        title: `Length group "${group.name}" exceeds its spread budget`,
        message: `Group ${group.name} routed length spread ${round4(spreadMm)} mm exceeds budget ${group.maxSpreadMm} mm (min ${round4(minLengthMm)} mm, max ${round4(maxLengthMm)} mm). Member tracks of the shortest and longest nets are referenced.`,
        groupName: group.name,
        netIds: [...group.netIds],
        objectIds: cappedIds(extremeIds),
        position: netMidpointPosition(longestNet),
      });
    }
    return {
      name: group.name,
      maxSpreadMm: group.maxSpreadMm,
      netIds: [...group.netIds],
      minLengthMm,
      maxLengthMm,
      spreadMm,
      overBudget,
      nets: nets.map((net) => ({
        netId: net.netId,
        netName: net.netName,
        lengthMm: net.lengthMm,
        trackCount: net.trackCount,
        straightTrackCount: net.straightTrackCount,
        arcTrackCount: net.arcTrackCount,
        viaCount: net.viaCount,
      })),
    };
  });

  const pairResults: DdrReviewDifferentialPairResult[] = (input.differentialPairs ?? []).map(
    (pair, pairIndex) => {
      const p = netMeasure.get(pair.pNetId)!;
      const n = netMeasure.get(pair.nNetId)!;
      const skewMm = Math.abs(p.lengthMm - n.lengthMm);
      const overBudget = skewMm > pair.maxSkewMm;
      const pWidthsMm = distinctSorted(p.tracks.map((track) => track.width));
      const nWidthsMm = distinctSorted(n.tracks.map((track) => track.width));
      const allWidths = distinctSorted([...pWidthsMm, ...nWidthsMm]);
      const widthMismatch =
        (pWidthsMm.length === 0) !== (nWidthsMm.length === 0) || allWidths.length > 1;
      const viaCountMismatch = p.viaCount !== n.viaCount;
      const objectIds = cappedIds([
        ...p.tracks.map((track) => track.id),
        ...n.tracks.map((track) => track.id),
      ]);
      const position = netMidpointPosition(p.lengthMm >= n.lengthMm ? p : n);
      if (overBudget)
        allFindings.push({
          id: `pair-skew-${pairIndex}`,
          kind: 'pair-skew',
          severity: 'review',
          title: `Differential pair "${pair.name}" exceeds its skew budget`,
          message: `Differential pair ${pair.name} skew ${round4(skewMm)} mm (P ${round4(p.lengthMm)} mm, N ${round4(n.lengthMm)} mm) exceeds budget ${pair.maxSkewMm} mm.`,
          groupName: pair.name,
          netIds: [pair.pNetId, pair.nNetId],
          objectIds,
          position,
        });
      if (widthMismatch)
        allFindings.push({
          id: `pair-width-${pairIndex}`,
          kind: 'pair-width',
          severity: 'review',
          title: `Differential pair "${pair.name}" has mismatched track widths`,
          message: `Differential pair ${pair.name} track widths differ (P widths: ${pWidthsMm.join(', ') || 'none'} mm; N widths: ${nWidthsMm.join(', ') || 'none'} mm). Uniform, matched trace widths are recommended.`,
          groupName: pair.name,
          netIds: [pair.pNetId, pair.nNetId],
          objectIds,
          position,
        });
      return {
        name: pair.name,
        pNetId: pair.pNetId,
        nNetId: pair.nNetId,
        maxSkewMm: pair.maxSkewMm,
        pLengthMm: p.lengthMm,
        nLengthMm: n.lengthMm,
        skewMm,
        overBudget,
        pWidthsMm,
        nWidthsMm,
        widthMismatch,
        pViaCount: p.viaCount,
        nViaCount: n.viaCount,
        viaCountMismatch,
      };
    },
  );

  for (const net of netMeasure.values())
    if (!net.trackCount)
      notVerified.push(
        `Net ${net.netId} has no routed track segments; routed length and spread checks for this net are not verified.`,
      );

  const zoneById = new Map<string, BoardZone>();
  for (const zone of board.zones) {
    if (zoneById.has(zone.id)) throw new Error('The PCB contains duplicate zone IDs.');
    zoneById.set(zone.id, zone);
  }

  let referencePlane: DdrReviewReferencePlaneResult | null = null;
  const referenceZoneIds = input.referenceZoneIds ?? [];
  if (referenceZoneIds.length) {
    let operations = 0;
    const spend = () => {
      if (++operations > DDR_REVIEW_LIMITS.workOperations)
        throw new Error('DDR review exceeds the bounded geometry work limit.');
    };
    const contours: { polygon: Polygon; edges: [Point, Point][] }[] = [];
    const referenceLayers = new Set<CopperLayer>();
    const skippedNotes: string[] = [];
    let vertices = 0;
    for (const zoneId of referenceZoneIds) {
      const zone = zoneById.get(zoneId);
      if (!zone) throw new Error(`Reference zone ${zoneId} does not exist on this PCB.`);
      if (!board.layers.includes(zone.layer as CopperLayer))
        throw new Error(`Reference zone ${zoneId} is not on a PCB copper layer.`);
      if (zone.keepout) {
        skippedNotes.push(
          `Reference zone ${zoneId} is a keepout and was excluded from reference copper.`,
        );
        continue;
      }
      if (zone.fillEnabled === false) {
        skippedNotes.push(
          `Reference zone ${zoneId} has filling disabled and was excluded from reference copper.`,
        );
        continue;
      }
      if (zone.filledPolygons === undefined) {
        skippedNotes.push(
          `Reference zone ${zoneId} has no completed saved fill; refilling in Layout is required before its copper can be checked.`,
        );
        continue;
      }
      if (!zone.filledPolygons.length) {
        skippedNotes.push(
          `Reference zone ${zoneId} has a completed but empty saved fill and contributes no reference copper.`,
        );
        continue;
      }
      referenceLayers.add(zone.layer as CopperLayer);
      for (const contour of zone.filledPolygons) {
        if (contour.points.length < 3) continue;
        for (const point of contour.points) {
          checkPoint(point);
          vertices++;
          if (vertices > DDR_REVIEW_LIMITS.boardVertices) throw new Error(limitMessage);
          spend();
        }
        const polygon: Polygon = { outer: contour.points, holes: [] };
        contours.push({ polygon, edges: polygonEdges(polygon) });
      }
    }
    const withinReference = (point: Point): boolean => {
      for (const { polygon } of contours) if (insidePolygon(point, polygon, spend)) return true;
      const toleranceSquared = DDR_REVIEW_LIMITS.boundaryToleranceMm ** 2;
      for (const { edges } of contours)
        for (const [a, b] of edges) {
          spend();
          if (pointSegmentDistance(point, a, b) <= toleranceSquared) return true;
        }
      return false;
    };

    const orderedNets = [...netMeasure.values()].sort((left, right) =>
      left.netId.localeCompare(right.netId),
    );
    let coveredSampleCount = 0;
    let totalSampleCount = 0;
    let totalSamplesIssued = 0;
    const netCoverage: DdrReviewReferenceNetCoverage[] = orderedNets.map((net) => {
      let sampleCount = 0;
      let coveredCount = 0;
      let firstUncovered: Point | null = null;
      const uncoveredTrackIds: string[] = [];
      for (const track of net.tracks) {
        const intervals =
          track.lengthMm === 0
            ? 0
            : (() => {
                const wanted = Math.min(
                  DDR_REVIEW_LIMITS.maxIntervalsPerTrack,
                  Math.max(2, Math.ceil(track.lengthMm / DDR_REVIEW_LIMITS.samplePitchMm)),
                );
                return wanted % 2 === 0
                  ? wanted
                  : Math.min(DDR_REVIEW_LIMITS.maxIntervalsPerTrack, wanted + 1);
              })();
        let trackUncovered = false;
        for (let index = 0; index <= intervals; index++) {
          const point = trackPoint(track, intervals === 0 ? 0 : index / intervals);
          if (![point.x, point.y].every(Number.isFinite))
            throw new Error('DDR review produced a non-finite sample position.');
          totalSamplesIssued++;
          if (totalSamplesIssued > DDR_REVIEW_LIMITS.maxTotalSamples)
            throw new Error('DDR review exceeds the bounded reference sample budget.');
          sampleCount++;
          if (withinReference(point)) coveredCount++;
          else {
            trackUncovered = true;
            if (!firstUncovered) firstUncovered = point;
          }
        }
        if (trackUncovered && uncoveredTrackIds.length < DDR_REVIEW_LIMITS.maxObjectIdsPerFinding)
          uncoveredTrackIds.push(track.id);
      }
      const unreferencedSampleCount = sampleCount - coveredCount;
      const unreferencedSampleFraction =
        sampleCount > 0 ? unreferencedSampleCount / sampleCount : 0;
      coveredSampleCount += coveredCount;
      totalSampleCount += sampleCount;
      if (unreferencedSampleCount > 0) {
        allFindings.push({
          id: `reference-plane-${net.netId}`,
          kind: 'reference-plane-gap',
          severity: 'review',
          title: `Net ${net.netId} crosses outside selected reference plane fills`,
          message: `Net ${net.netId} has ${unreferencedSampleCount} of ${sampleCount} centreline samples (${round4(unreferencedSampleFraction * 100)}%) outside the saved fills of selected reference zones. Representative uncovered position (${round4(firstUncovered!.x)}, ${round4(firstUncovered!.y)}) mm.`,
          netIds: [net.netId],
          objectIds: uncoveredTrackIds,
          position: { x: firstUncovered!.x, y: firstUncovered!.y },
        });
      }
      return {
        netId: net.netId,
        sampleCount,
        coveredSampleCount: coveredCount,
        unreferencedSampleCount,
        unreferencedSampleFraction,
        representativePosition: firstUncovered
          ? { x: firstUncovered.x, y: firstUncovered.y }
          : null,
      };
    });

    coverageNotes.push(
      `Reference-plane coverage uses the union of completed, non-empty saved fill contours of selected enabled non-keepout zones on reference layers ${[...referenceLayers].sort().join(', ') || 'none'} (board.zones only; footprint zones are not reference candidates). Saved contours are tested geometrically with even-odd containment, which excludes zero-width bridge cutouts, plus boundary contact tolerance ${DDR_REVIEW_LIMITS.boundaryToleranceMm} mm. Fill contours are projected in 2D onto the track centreline regardless of signal layer and relative layer spacing/stackup adjacency is not checked.`,
      `Each straight or arc track is sampled at endpoints, midpoint and interior points using interval count min(${DDR_REVIEW_LIMITS.maxIntervalsPerTrack}, max(2, ceil(lengthMm / ${DDR_REVIEW_LIMITS.samplePitchMm} mm))) rounded up to an even number (3 to ${DDR_REVIEW_LIMITS.maxSamplesPerTrack} samples per track). Long tracks therefore sample at an effective pitch larger than ${DDR_REVIEW_LIMITS.samplePitchMm} mm. unreferencedSampleFraction = unreferencedSampleCount / sampleCount is a sample ratio, not an exact uncovered length fraction; representativePosition is the first uncovered sample. Total sample budget is ${DDR_REVIEW_LIMITS.maxTotalSamples}.`,
      ...skippedNotes,
    );
    notVerified.push(
      'Reference-plane findings are geometric sample checks against saved fill contours, not return-current simulation or proof of a continuous low-impedance return path; narrow plane slots between samples may be missed and cross-zone stitching/via return transitions are not verified.',
    );
    if (!contours.length)
      notVerified.push(
        'None of the selected reference zones supplied usable completed fill contours; all samples on checked nets are reported uncovered.',
      );

    referencePlane = {
      zoneIds: [...referenceZoneIds],
      referenceLayers: [...referenceLayers].sort(),
      checkedNetCount: netCoverage.length,
      coveredSampleCount,
      totalSampleCount,
      nets: netCoverage,
    };
  }

  const findings = allFindings.slice(0, DDR_REVIEW_LIMITS.maxFindings);
  return {
    completeness: 'partial',
    groups: groupResults,
    differentialPairs: pairResults,
    referencePlane,
    findings,
    findingsTruncated: allFindings.length > findings.length,
    coverageNotes,
    notVerified,
  };
}
