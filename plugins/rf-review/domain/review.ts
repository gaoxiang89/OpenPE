import { compileCapabilitySchema } from '../../../api/capability-schema';
import type { Point } from '../../../lib/circuit';
import { requireSupportedPCBCopper, type BoardZone, type PCB } from '../../../lib/pcb';
import {
  insidePolygon,
  makeBoundsIndex,
  pointSegmentDistance,
  polygonEdges,
  queryBoundsIndex,
  segmentDistance,
  type GeometryBounds,
} from '../../../lib/pcb-collision';
import { padCopperLayers } from '../../../lib/pcb-connectivity';
import {
  filledCopperPolygons,
  padPolygon,
  pcbPadCopperPolygonTolerance,
  polygonResolution,
  worldZones,
  type Polygon,
} from '../../../lib/pcb-polygons';

export const RF_REVIEW_PLUGIN_ID = 'rf-review@openpe' as const;

export const RF_REVIEW_LIMITS = {
  selectedNets: 32,
  keepouts: 16,
  findings: 256,
  boardNets: 10_000,
  boardRecords: 100_000,
  maxBudgetMm: 10_000,
  maxCoordinateMm: 1_000_000,
  workUnits: 10_000_000,
  aggressorPairChecks: 500_000,
} as const;

export const RF_REVIEW_INPUT_SCHEMA = {
  type: 'object',
  required: ['rfNetIds', 'referenceZoneIds', 'referenceViaNetId', 'maxReferenceViaDistanceMm'],
  additionalProperties: false,
  allOf: [
    {
      anyOf: [
        { required: ['aggressorNetIds', 'minAggressorClearanceMm'] },
        {
          not: {
            anyOf: [{ required: ['aggressorNetIds'] }, { required: ['minAggressorClearanceMm'] }],
          },
        },
      ],
    },
  ],
  properties: {
    rfNetIds: {
      type: 'array',
      minItems: 1,
      maxItems: RF_REVIEW_LIMITS.selectedNets,
      uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 200 },
      description: 'Existing PCB net IDs of the RF nets to review.',
    },
    referenceZoneIds: {
      type: 'array',
      minItems: 1,
      maxItems: RF_REVIEW_LIMITS.selectedNets,
      uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 200 },
      description:
        'Existing PCB zone IDs on copper layers. They should be ground reference copper zones; zone outlines are never substituted for saved fills.',
    },
    antennaKeepouts: {
      type: 'array',
      maxItems: RF_REVIEW_LIMITS.keepouts,
      items: {
        type: 'object',
        required: ['id', 'center', 'radiusMm'],
        additionalProperties: false,
        properties: {
          id: { type: 'string', minLength: 1, maxLength: 64 },
          center: {
            type: 'object',
            required: ['x', 'y'],
            additionalProperties: false,
            properties: {
              x: {
                type: 'number',
                minimum: -RF_REVIEW_LIMITS.maxCoordinateMm,
                maximum: RF_REVIEW_LIMITS.maxCoordinateMm,
              },
              y: {
                type: 'number',
                minimum: -RF_REVIEW_LIMITS.maxCoordinateMm,
                maximum: RF_REVIEW_LIMITS.maxCoordinateMm,
              },
            },
          },
          radiusMm: {
            type: 'number',
            exclusiveMinimum: 0,
            maximum: RF_REVIEW_LIMITS.maxBudgetMm,
          },
        },
      },
    },
    aggressorNetIds: {
      type: 'array',
      minItems: 0,
      maxItems: RF_REVIEW_LIMITS.selectedNets,
      uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 200 },
    },
    minAggressorClearanceMm: {
      type: 'number',
      exclusiveMinimum: 0,
      maximum: RF_REVIEW_LIMITS.maxBudgetMm,
    },
    referenceViaNetId: {
      type: 'string',
      minLength: 1,
      maxLength: 200,
      description: 'Existing net ID of the reference ground vias used for stitching checks.',
    },
    maxReferenceViaDistanceMm: {
      type: 'number',
      exclusiveMinimum: 0,
      maximum: RF_REVIEW_LIMITS.maxBudgetMm,
    },
  },
};

export type RfAntennaKeepout = {
  id: string;
  center: { x: number; y: number };
  radiusMm: number;
};

export type RfReviewInput = {
  rfNetIds: string[];
  referenceZoneIds: string[];
  antennaKeepouts?: RfAntennaKeepout[];
  aggressorNetIds?: string[];
  minAggressorClearanceMm?: number;
  referenceViaNetId: string;
  maxReferenceViaDistanceMm: number;
};

export type RfReviewFindingKind =
  'antenna-keepout-intrusion' | 'aggressor-coupling-clearance' | 'reference-via-distance';

export type RfReviewFinding = {
  id: string;
  kind: RfReviewFindingKind;
  severity: 'review';
  message: string;
  netIds: string[];
  objectIds: string[];
  position: Point;
  measuredMm: number;
  budgetMm: number;
};

export type RfReviewCoverage = {
  boardTracksInspected: number;
  rfTracksChecked: number;
  viasInspected: number;
  padsInspected: number;
  zoneFillsChecked: number;
  zoneFillPolygonsChecked: number;
  referenceZonesChecked: number;
  referenceZonesWithSavedFill: number;
  referenceZonesWithoutSavedFillIds: string[];
  referenceZonesNetMismatchCount: number;
  referenceViasFound: number;
  rfSegmentsCheckedForReferenceVia: number;
  arcTracksInspected: number;
  unsupportedShapesInspected: number;
  aggressorPairsEvaluated: number;
  aggressorPairBudgetExceeded: boolean;
};

export type RfReviewResult = {
  completeness: 'partial';
  summary: Record<RfReviewFindingKind, number>;
  findings: RfReviewFinding[];
  findingsTruncated: boolean;
  measuredMinAggressorClearanceMm: number | null;
  coverage: RfReviewCoverage;
  coverageNotes: string[];
  notVerified: string[];
};

const validateInput = compileCapabilitySchema(RF_REVIEW_INPUT_SCHEMA);
const epsilon = 1e-9;

type Track = PCB['tracks'][number];
type Via = PCB['vias'][number];
type PadItem = {
  pad: { id: string; number: string; netId: string | null };
  polygon: Polygon;
  bounds: GeometryBounds;
};

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const finitePoint = (point: Point) =>
  Number.isFinite(point.x) &&
  Number.isFinite(point.y) &&
  Math.abs(point.x) <= RF_REVIEW_LIMITS.maxCoordinateMm &&
  Math.abs(point.y) <= RF_REVIEW_LIMITS.maxCoordinateMm;

const boundsOfSegment = (a: Point, b: Point): GeometryBounds => ({
  minX: Math.min(a.x, b.x),
  minY: Math.min(a.y, b.y),
  maxX: Math.max(a.x, b.x),
  maxY: Math.max(a.y, b.y),
});

const boundsOfRing = (ring: Point[]): GeometryBounds => {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
};

function closestOnSegment(point: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared
    ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared))
    : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

function segmentMidpointBetween(a: Point, b: Point, c: Point, d: Point): Point {
  const options = [
    { from: closestOnSegment(c, a, b), to: c },
    { from: closestOnSegment(d, a, b), to: d },
    { from: a, to: closestOnSegment(a, c, d) },
    { from: b, to: closestOnSegment(b, c, d) },
  ];
  options.sort(
    (left, right) =>
      (left.from.x - left.to.x) ** 2 +
      (left.from.y - left.to.y) ** 2 -
      ((right.from.x - right.to.x) ** 2 + (right.from.y - right.to.y) ** 2),
  );
  const { from, to } = options[0];
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

/** pointSegmentDistance returns squared millimetres in lib/pcb-collision. */
function polygonClearance(
  point: Point,
  polygon: Polygon,
  spend: () => void,
): { distanceMm: number; position: Point } {
  if (insidePolygon(point, polygon, spend))
    return { distanceMm: 0, position: { x: point.x, y: point.y } };
  let distanceSq = Infinity;
  let position: Point = { x: point.x, y: point.y };
  for (const [a, b] of polygonEdges(polygon)) {
    spend();
    const sq = pointSegmentDistance(point, a, b);
    if (sq < distanceSq) {
      distanceSq = sq;
      position = closestOnSegment(point, a, b);
    }
  }
  return { distanceMm: Number.isFinite(distanceSq) ? Math.sqrt(distanceSq) : 0, position };
}

/**
 * Read-only geometric review of the accepted PCB against user budgets. Budgets
 * are geometric review thresholds, never RF design rules or standards limits.
 */
export function reviewRfLayout(board: PCB, input: RfReviewInput): RfReviewResult {
  requireSupportedPCBCopper(board, 'PCB RF review');
  const check = validateInput(input);
  if (!check.valid) throw new Error(`RF layout review input: ${check.error}`);
  if ((input.aggressorNetIds !== undefined) !== (input.minAggressorClearanceMm !== undefined))
    throw new Error('Provide aggressorNetIds and minAggressorClearanceMm together.');

  const limitMessage = 'This PCB exceeds the RF review inspection limit.';
  if (board.nets.length > RF_REVIEW_LIMITS.boardNets) throw new Error(limitMessage);
  let records =
    board.nets.length +
    board.tracks.length +
    (board.arcTracks?.length ?? 0) +
    board.vias.length +
    board.zones.length +
    board.footprints.length;
  for (const footprint of board.footprints)
    records += footprint.pads.length + (footprint.zones?.length ?? 0);
  if (records > RF_REVIEW_LIMITS.boardRecords) throw new Error(limitMessage);

  const netIds = new Set<string>();
  for (const net of board.nets) {
    if (netIds.has(net.id)) throw new Error('The PCB contains duplicate net IDs.');
    netIds.add(net.id);
  }
  for (const netId of input.rfNetIds) {
    if (!netIds.has(netId)) throw new Error(`Unknown RF net ID: ${netId}.`);
  }
  const aggressorIds = input.aggressorNetIds ?? [];
  const aggressorSet = new Set(aggressorIds);
  for (const netId of aggressorIds) {
    if (!netIds.has(netId)) throw new Error(`Unknown aggressor net ID: ${netId}.`);
    if (input.rfNetIds.includes(netId))
      throw new Error(`Aggressor net ID ${netId} overlaps an RF net ID; roles must be disjoint.`);
  }
  if (!netIds.has(input.referenceViaNetId))
    throw new Error(`Unknown reference via net ID: ${input.referenceViaNetId}.`);

  const rawZones = new Map<string, BoardZone>();
  for (const zone of board.zones) rawZones.set(zone.id, zone);
  for (const footprint of board.footprints)
    for (const zone of footprint.zones ?? []) rawZones.set(zone.id, zone);
  const copperLayers = new Set<string>(board.layers);
  for (const zoneId of input.referenceZoneIds) {
    const zone = rawZones.get(zoneId);
    if (!zone) throw new Error(`Unknown reference zone ID: ${zoneId}.`);
    if (!zone.layer.endsWith('.Cu') || !copperLayers.has(zone.layer))
      throw new Error(`Reference zone ${zoneId} is not on an enabled copper layer.`);
  }

  for (const track of board.tracks) {
    if (
      !finitePoint(track.start) ||
      !finitePoint(track.end) ||
      !Number.isFinite(track.width) ||
      track.width <= 0
    )
      throw new Error('The PCB contains an RF review track with invalid geometry.');
  }
  for (const via of board.vias) {
    if (!finitePoint(via) || !Number.isFinite(via.diameter) || via.diameter <= 0)
      throw new Error('The PCB contains a via with invalid geometry.');
  }

  let work = 0;
  const spend = () => {
    if (++work > RF_REVIEW_LIMITS.workUnits)
      throw new Error('RF review exceeds the bounded geometry work limit.');
  };
  const finiteNonNegative = (value: number) => (Number.isFinite(value) && value >= 0 ? value : 0);
  const positionOf = (point: Point): Point => {
    if (!finitePoint(point)) throw new Error('RF review computed a non-finite position.');
    return { x: point.x, y: point.y };
  };

  const rfSet = new Set(input.rfNetIds);
  const summary: Record<RfReviewFindingKind, number> = {
    'antenna-keepout-intrusion': 0,
    'aggressor-coupling-clearance': 0,
    'reference-via-distance': 0,
  };
  const findings: RfReviewFinding[] = [];
  let findingsTruncated = false;
  const pushFinding = (finding: RfReviewFinding) => {
    summary[finding.kind]++;
    if (findings.length < RF_REVIEW_LIMITS.findings) findings.push(finding);
    else findingsTruncated = true;
  };

  const coverage: RfReviewCoverage = {
    boardTracksInspected: board.tracks.length,
    rfTracksChecked: 0,
    viasInspected: board.vias.length,
    padsInspected: 0,
    zoneFillsChecked: 0,
    zoneFillPolygonsChecked: 0,
    referenceZonesChecked: 0,
    referenceZonesWithSavedFill: 0,
    referenceZonesWithoutSavedFillIds: [],
    referenceZonesNetMismatchCount: 0,
    referenceViasFound: 0,
    rfSegmentsCheckedForReferenceVia: 0,
    arcTracksInspected: 0,
    unsupportedShapesInspected: 0,
    aggressorPairsEvaluated: 0,
    aggressorPairBudgetExceeded: false,
  };
  const coverageNotes: string[] = [
    'Antenna keepout circles are tested in board XY across copper layers: tracks use exact capsule clearance (segment distance minus half-width), vias are circles of radius diameter/2, pads use outer land polygons (curved pad outlines tessellated with tolerance bounded by pcbPadCopperPolygonTolerance; drill holes not subtracted), and zone copper uses decoded saved fills only. For keepout findings measuredMm is copper clearance from the circle centre, budgetMm is radiusMm, and intrusion depth is radiusMm - measuredMm.',
    `Pad polygon tessellation tolerance is at most ${round6(maxPadTolerance(board))} mm on this board; saved fill polygons are decoded at ${polygonResolution} mm clipping resolution. Zone keepout intrusion reports at most one finding per intruding zone per keepout (its closest polygon).`,
    'Aggressor clearance is copper-to-copper track spacing: centreline segment-to-segment distance minus both track half-widths (clamped at 0 mm). Only straight tracks are compared between RF and aggressor nets; measuredMinAggressorClearanceMm is the exact minimum across all RF/aggressor track pairs when aggressorPairBudgetExceeded is false.',
    'Reference via distance is the Euclidean distance from the RF track centreline segment to the nearest reference-via centre position (via barrel radius is not subtracted). Flagged segments exceed maxReferenceViaDistanceMm.',
    'Reference zone IDs should identify ground reference copper zones on the reference ground net. Unfilled reference zones and zone outlines are not treated as verified copper, and reference zone copper is never substituted for a stitching via.',
    'All budgets are user-supplied geometric review thresholds, not RF design rules, impedance targets or regulatory limits.',
    'Imported arc tracks, native curved copper, custom pads and connection-dependent pad/via copper are rejected by requireSupportedPCBCopper before review, so arcTracksInspected and unsupportedShapesInspected remain zero.',
  ];

  const savedCopper = filledCopperPolygons(board);
  const copperWorldZones = worldZones(board).filter(
    (zone) => !zone.keepout && zone.fillEnabled !== false && copperLayers.has(zone.layer),
  );

  const keepouts = input.antennaKeepouts ?? [];
  if (keepouts.length) {
    const trackItems = board.tracks.map((track) => {
      const radius = track.width / 2;
      return {
        track,
        bounds: {
          minX: Math.min(track.start.x, track.end.x) - radius,
          minY: Math.min(track.start.y, track.end.y) - radius,
          maxX: Math.max(track.start.x, track.end.x) + radius,
          maxY: Math.max(track.start.y, track.end.y) + radius,
        },
      };
    });
    const viaItems = board.vias.map((via) => ({
      via,
      bounds: {
        minX: via.x - via.diameter / 2,
        minY: via.y - via.diameter / 2,
        maxX: via.x + via.diameter / 2,
        maxY: via.y + via.diameter / 2,
      },
    }));
    const padItems: PadItem[] = [];
    for (const footprint of board.footprints) {
      for (const pad of footprint.pads) {
        if (!padCopperLayers(board, footprint, pad).length) continue;
        const polygon = padPolygon(footprint, pad);
        if (polygon.outer.length < 3) continue;
        for (const point of polygon.outer) {
          if (!finitePoint(point)) throw new Error('The PCB contains a pad with invalid geometry.');
          spend();
        }
        padItems.push({ pad, polygon, bounds: boundsOfRing(polygon.outer) });
      }
    }
    coverage.padsInspected = padItems.length;
    const zoneItems = copperWorldZones
      .filter((zone) => zone.filledPolygons !== undefined)
      .map((zone) => {
        const polygons = savedCopper.get(zone.id) ?? [];
        for (const polygon of polygons)
          for (const point of polygon.outer) {
            if (!finitePoint(point))
              throw new Error('The PCB contains a saved fill polygon with invalid geometry.');
            spend();
          }
        return { zone, polygons };
      });
    coverage.zoneFillsChecked = zoneItems.length;
    coverage.zoneFillPolygonsChecked = zoneItems.reduce(
      (total, item) => total + item.polygons.length,
      0,
    );

    const bboxOutside = (bounds: GeometryBounds, center: Point, radiusMm: number) => {
      const dx = Math.max(bounds.minX - center.x, 0, center.x - bounds.maxX);
      const dy = Math.max(bounds.minY - center.y, 0, center.y - bounds.maxY);
      return Math.hypot(dx, dy) >= radiusMm;
    };

    keepouts.forEach((keepout, keepoutIndex) => {
      for (const item of trackItems) {
        spend();
        if (bboxOutside(item.bounds, keepout.center, keepout.radiusMm)) continue;
        const nearest = closestOnSegment(keepout.center, item.track.start, item.track.end);
        const clearance = Math.max(
          0,
          Math.hypot(keepout.center.x - nearest.x, keepout.center.y - nearest.y) -
            item.track.width / 2,
        );
        if (clearance < keepout.radiusMm - epsilon) {
          const depth = keepout.radiusMm - clearance;
          pushFinding({
            id: `ak:${keepoutIndex}:${item.track.id}`,
            kind: 'antenna-keepout-intrusion',
            severity: 'review',
            message: `Track ${item.track.id} on net ${item.track.netId} intrudes ${round6(depth)} mm into antenna keepout "${keepout.id}" (copper clearance to circle centre ${round6(clearance)} mm, radius ${keepout.radiusMm} mm).`,
            netIds: [item.track.netId],
            objectIds: [item.track.id],
            position: positionOf(nearest),
            measuredMm: finiteNonNegative(clearance),
            budgetMm: keepout.radiusMm,
          });
        }
      }
      for (const item of viaItems) {
        spend();
        if (bboxOutside(item.bounds, keepout.center, keepout.radiusMm)) continue;
        const clearance = Math.max(
          0,
          Math.hypot(keepout.center.x - item.via.x, keepout.center.y - item.via.y) -
            item.via.diameter / 2,
        );
        if (clearance < keepout.radiusMm - epsilon) {
          const depth = keepout.radiusMm - clearance;
          pushFinding({
            id: `ak:${keepoutIndex}:${item.via.id}`,
            kind: 'antenna-keepout-intrusion',
            severity: 'review',
            message: `Via ${item.via.id} on net ${item.via.netId || '(unassigned)'} intrudes ${round6(depth)} mm into antenna keepout "${keepout.id}" (copper clearance to circle centre ${round6(clearance)} mm, radius ${keepout.radiusMm} mm).`,
            netIds: item.via.netId ? [item.via.netId] : [],
            objectIds: [item.via.id],
            position: positionOf({ x: item.via.x, y: item.via.y }),
            measuredMm: finiteNonNegative(clearance),
            budgetMm: keepout.radiusMm,
          });
        }
      }
      for (const item of padItems) {
        spend();
        if (bboxOutside(item.bounds, keepout.center, keepout.radiusMm)) continue;
        const nearest = polygonClearance(keepout.center, item.polygon, spend);
        if (nearest.distanceMm < keepout.radiusMm - epsilon) {
          const depth = keepout.radiusMm - nearest.distanceMm;
          const netId = item.pad.netId ?? '';
          pushFinding({
            id: `ak:${keepoutIndex}:${item.pad.id}`,
            kind: 'antenna-keepout-intrusion',
            severity: 'review',
            message: `Pad ${item.pad.number || item.pad.id} (${item.pad.id}) on net ${netId || '(unassigned)'} intrudes ${round6(depth)} mm into antenna keepout "${keepout.id}" (copper clearance to circle centre ${round6(nearest.distanceMm)} mm, radius ${keepout.radiusMm} mm).`,
            netIds: netId ? [netId] : [],
            objectIds: [item.pad.id],
            position: positionOf(nearest.position),
            measuredMm: finiteNonNegative(nearest.distanceMm),
            budgetMm: keepout.radiusMm,
          });
        }
      }
      for (const item of zoneItems) {
        spend();
        let best: { distanceMm: number; position: Point } | null = null;
        for (const polygon of item.polygons) {
          const nearest = polygonClearance(keepout.center, polygon, spend);
          if (!best || nearest.distanceMm < best.distanceMm) best = nearest;
        }
        if (best && best.distanceMm < keepout.radiusMm - epsilon) {
          const found = best;
          const depth = keepout.radiusMm - found.distanceMm;
          pushFinding({
            id: `ak:${keepoutIndex}:${item.zone.id}`,
            kind: 'antenna-keepout-intrusion',
            severity: 'review',
            message: `Saved fill of zone ${item.zone.id} on net ${item.zone.netId || '(unassigned)'} intrudes ${round6(depth)} mm into antenna keepout "${keepout.id}" (copper clearance to circle centre ${round6(found.distanceMm)} mm, radius ${keepout.radiusMm} mm).`,
            netIds: item.zone.netId ? [item.zone.netId] : [],
            objectIds: [item.zone.id],
            position: positionOf(found.position),
            measuredMm: finiteNonNegative(found.distanceMm),
            budgetMm: keepout.radiusMm,
          });
        }
      }
    });
  }

  const unfilledReference = new Set<string>();
  for (const zoneId of input.referenceZoneIds) {
    const raw = rawZones.get(zoneId)!;
    coverage.referenceZonesChecked++;
    const enabled = !raw.keepout && raw.fillEnabled !== false;
    if (enabled && raw.filledPolygons !== undefined && (savedCopper.get(zoneId)?.length ?? 0) > 0)
      coverage.referenceZonesWithSavedFill++;
    else unfilledReference.add(zoneId);
    if (raw.netId !== input.referenceViaNetId) coverage.referenceZonesNetMismatchCount++;
  }
  coverage.referenceZonesWithoutSavedFillIds = input.referenceZoneIds.filter((id) =>
    unfilledReference.has(id),
  );
  if (coverage.referenceZonesWithoutSavedFillIds.length)
    coverageNotes.push(
      `Reference zone(s) without non-empty enabled saved copper fills: ${coverage.referenceZonesWithoutSavedFillIds.join(', ')}. Zone outlines are not substituted for copper.`,
    );
  if (coverage.referenceZonesNetMismatchCount)
    coverageNotes.push(
      `${coverage.referenceZonesNetMismatchCount} reference zone(s) are assigned to a net other than referenceViaNetId (${input.referenceViaNetId}).`,
    );

  const rfTracks = board.tracks.filter((track) => rfSet.has(track.netId));
  coverage.rfTracksChecked = rfTracks.length;
  const referenceVias = board.vias.filter((via) => via.netId === input.referenceViaNetId);
  coverage.referenceViasFound = referenceVias.length;

  let rfMinX = Infinity,
    rfMinY = Infinity,
    rfMaxX = -Infinity,
    rfMaxY = -Infinity;
  for (const track of rfTracks) {
    rfMinX = Math.min(rfMinX, track.start.x, track.end.x);
    rfMinY = Math.min(rfMinY, track.start.y, track.end.y);
    rfMaxX = Math.max(rfMaxX, track.start.x, track.end.x);
    rfMaxY = Math.max(rfMaxY, track.start.y, track.end.y);
  }
  const rfSpanDiagonal = rfTracks.length ? Math.hypot(rfMaxX - rfMinX, rfMaxY - rfMinY) : 0;

  if (!referenceVias.length) {
    if (rfTracks.length)
      coverageNotes.push(
        `No vias exist on referenceViaNetId (${input.referenceViaNetId}); RF tracks cannot be matched to a nearby reference via.`,
      );
    const tracksByNet = new Map<string, Track[]>();
    for (const track of rfTracks) {
      const list = tracksByNet.get(track.netId) ?? [];
      list.push(track);
      tracksByNet.set(track.netId, list);
    }
    for (const [netId, tracks] of tracksByNet) {
      coverage.rfSegmentsCheckedForReferenceVia += tracks.length;
      const first = tracks[0];
      pushFinding({
        id: `rv-missing:${netId}`,
        kind: 'reference-via-distance',
        severity: 'review',
        message: `Net ${netId} has ${tracks.length} RF track segment(s) but no reference vias exist on net ${input.referenceViaNetId}; measuredMm reports the RF routing bounding-box diagonal (${round6(rfSpanDiagonal)} mm) instead of a via distance.`,
        netIds: [netId, input.referenceViaNetId].filter(
          (id, index, all) => all.indexOf(id) === index,
        ),
        objectIds: tracks.slice(0, 32).map((track) => track.id),
        position: positionOf({
          x: (first.start.x + first.end.x) / 2,
          y: (first.start.y + first.end.y) / 2,
        }),
        measuredMm: finiteNonNegative(rfSpanDiagonal),
        budgetMm: input.maxReferenceViaDistanceMm,
      });
    }
  } else {
    const viaIndex = makeBoundsIndex(
      referenceVias.map((via) => ({
        minX: via.x,
        minY: via.y,
        maxX: via.x,
        maxY: via.y,
        via,
      })),
      spend,
    );
    for (const track of rfTracks) {
      spend();
      coverage.rfSegmentsCheckedForReferenceVia++;
      const bounds = boundsOfSegment(track.start, track.end);
      const state: { via: Via | null; distance: number } = { via: null, distance: Infinity };
      let margin = Math.max(1, Math.min(input.maxReferenceViaDistanceMm, 50));
      for (let round = 0; round < 64; round++) {
        state.via = null;
        state.distance = Infinity;
        queryBoundsIndex(
          viaIndex,
          bounds,
          margin,
          (item) => {
            const via = item.via;
            const nearest = closestOnSegment(via, track.start, track.end);
            const distance = Math.hypot(via.x - nearest.x, via.y - nearest.y);
            if (distance < state.distance) {
              state.distance = distance;
              state.via = via;
            }
          },
          spend,
        );
        if (state.via && state.distance <= margin + epsilon) break;
        margin = state.via ? Math.max(margin * 2, state.distance) : margin * 2;
      }
      if (!state.via || !Number.isFinite(state.distance))
        throw new Error('RF review could not determine a finite nearest reference via distance.');
      if (state.distance > input.maxReferenceViaDistanceMm) {
        const nearestVia: Via = state.via;
        const nearest = closestOnSegment(nearestVia, track.start, track.end);
        pushFinding({
          id: `rv:${track.id}`,
          kind: 'reference-via-distance',
          severity: 'review',
          message: `RF track ${track.id} is ${round6(state.distance)} mm from its nearest reference via ${nearestVia.id} on net ${input.referenceViaNetId}, exceeding the ${input.maxReferenceViaDistanceMm} mm budget.`,
          netIds:
            track.netId === input.referenceViaNetId
              ? [track.netId]
              : [track.netId, input.referenceViaNetId],
          objectIds: [track.id, nearestVia.id],
          position: positionOf(nearest),
          measuredMm: finiteNonNegative(state.distance),
          budgetMm: input.maxReferenceViaDistanceMm,
        });
      }
    }
  }

  let measuredMinAggressorClearanceMm: number | null = null;
  if (aggressorSet.size && input.minAggressorClearanceMm !== undefined) {
    const budget = input.minAggressorClearanceMm;
    const agTracks = board.tracks.filter((track) => aggressorSet.has(track.netId));
    if (agTracks.length) {
      let maxAgHalfWidth = 0;
      const agIndex = makeBoundsIndex(
        agTracks.map((track) => {
          maxAgHalfWidth = Math.max(maxAgHalfWidth, track.width / 2);
          return {
            ...boundsOfSegment(track.start, track.end),
            track,
          };
        }),
        spend,
      );
      for (const rfTrack of rfTracks) {
        if (coverage.aggressorPairBudgetExceeded) break;
        const rfHalfWidth = rfTrack.width / 2;
        const bounds = boundsOfSegment(rfTrack.start, rfTrack.end);
        // Any unvisited aggressor centreline segment lies strictly beyond margin
        // in x or y from the whole RF segment, so its centreline distance exceeds margin.
        let margin = budget + rfHalfWidth + maxAgHalfWidth + 1;
        const state: { track: Track | null; centre: number; clearance: number } = {
          track: null,
          centre: Infinity,
          clearance: Infinity,
        };
        for (let round = 0; round < 64; round++) {
          state.track = null;
          state.centre = Infinity;
          state.clearance = Infinity;
          queryBoundsIndex(
            agIndex,
            bounds,
            margin,
            (item) => {
              if (coverage.aggressorPairBudgetExceeded) return;
              if (coverage.aggressorPairsEvaluated >= RF_REVIEW_LIMITS.aggressorPairChecks) {
                coverage.aggressorPairBudgetExceeded = true;
                return;
              }
              coverage.aggressorPairsEvaluated++;
              const agTrack = item.track;
              const centre = Math.sqrt(
                segmentDistance(rfTrack.start, rfTrack.end, agTrack.start, agTrack.end),
              );
              const clearance = Math.max(0, centre - rfHalfWidth - agTrack.width / 2);
              if (clearance < state.clearance) {
                state.clearance = clearance;
                state.centre = centre;
                state.track = agTrack;
              }
            },
            spend,
          );
          if (coverage.aggressorPairBudgetExceeded) break;
          const unvisitedLowerBound = Math.max(0, margin - rfHalfWidth - maxAgHalfWidth);
          if (state.track && state.clearance <= unvisitedLowerBound + epsilon) break;
          margin = state.track
            ? Math.max(margin * 2, state.clearance + rfHalfWidth + maxAgHalfWidth + 1)
            : margin * 2;
        }
        if (state.track) {
          const agTrack: Track = state.track;
          const clearance = state.clearance;
          if (
            measuredMinAggressorClearanceMm === null ||
            clearance < measuredMinAggressorClearanceMm
          )
            measuredMinAggressorClearanceMm = clearance;
          if (clearance < budget - epsilon) {
            const middle = segmentMidpointBetween(
              rfTrack.start,
              rfTrack.end,
              agTrack.start,
              agTrack.end,
            );
            pushFinding({
              id: `ac:${rfTrack.id}:${agTrack.id}`,
              kind: 'aggressor-coupling-clearance',
              severity: 'review',
              message: `RF track ${rfTrack.id} (net ${rfTrack.netId}) is ${round6(clearance)} mm from aggressor track ${agTrack.id} (net ${agTrack.netId}), below the ${budget} mm minimum copper clearance.`,
              netIds:
                rfTrack.netId === agTrack.netId ? [rfTrack.netId] : [rfTrack.netId, agTrack.netId],
              objectIds: [rfTrack.id, agTrack.id],
              position: positionOf(middle),
              measuredMm: finiteNonNegative(clearance),
              budgetMm: budget,
            });
          }
        }
      }
    }
    if (coverage.aggressorPairBudgetExceeded)
      coverageNotes.push(
        `Aggressor pair evaluation stopped after ${RF_REVIEW_LIMITS.aggressorPairChecks} exact pair checks on this dense board; remaining RF tracks were not compared and measuredMinAggressorClearanceMm covers only evaluated pairs.`,
      );
    if (measuredMinAggressorClearanceMm === null && !coverage.aggressorPairBudgetExceeded)
      coverageNotes.push(
        'No RF-to-aggressor track pair was available to measure (RF or aggressor selection has no routed straight tracks).',
      );
  }

  const notVerified = [
    'Characteristic impedance and antenna matching are not computed.',
    'No electromagnetic field simulation, S-parameter or antenna-pattern extraction, emissions measurement or regulatory compliance verdict is performed.',
    'RF performance, impedance compliance, matching correctness, emissions and certification are never established by this geometric review.',
    'Reference via centre proximity does not establish ground-plane continuity, return-current path quality, stitching-via inductance or low-impedance return paths.',
    'Aggressor clearance is measured only between selected straight tracks; aggressor vias, pads, zone copper, parallel-run length and field coupling are not modelled.',
    'Antenna keepout checks do not model 3D component height, antenna radiation pattern keepouts or non-copper keepout rules.',
  ];

  return {
    completeness: 'partial',
    summary,
    findings,
    findingsTruncated,
    measuredMinAggressorClearanceMm:
      measuredMinAggressorClearanceMm !== null
        ? finiteNonNegative(measuredMinAggressorClearanceMm)
        : null,
    coverage,
    coverageNotes,
    notVerified,
  };
}

function maxPadTolerance(board: PCB): number {
  let tolerance = 0;
  for (const footprint of board.footprints)
    for (const pad of footprint.pads)
      tolerance = Math.max(tolerance, pcbPadCopperPolygonTolerance(pad));
  return tolerance;
}
