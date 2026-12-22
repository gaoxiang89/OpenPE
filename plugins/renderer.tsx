import type { ComponentType } from 'react';
import SpiceIcon from './spice-simulation/renderer/Icon';
import ThermalIcon from './layout-thermal/renderer/Icon';
import GuidanceIcon from './pe-layout-skill/renderer/Icon';
import ParasiticsIcon from './layout-parasitics/renderer/Icon';
import EmcIcon from './emc-analysis/renderer/Icon';
import PowerIntegrityIcon from './power-integrity/renderer/Icon';
import PowerSimulationIcon from './power-simulation/renderer/Icon';
import RfReviewIcon from './rf-review/renderer/Icon';
import DdrReviewIcon from './ddr-review/renderer/Icon';
import RfMatchIcon from './rf-match/renderer/Icon';
import {
  SPICE_PLUGIN_ID,
  THERMAL_PLUGIN_ID,
  PCB_DESIGN_PLUGIN_ID,
  LAYOUT_PARASITICS_PLUGIN_ID,
  EMC_PLUGIN_ID,
  POWER_INTEGRITY_PLUGIN_ID,
  POWER_SIMULATION_PLUGIN_ID,
  RF_REVIEW_PLUGIN_ID,
  DDR_REVIEW_PLUGIN_ID,
  RF_MATCH_PLUGIN_ID,
} from './catalog.mjs';

export const pluginIcons: Record<string, ComponentType> = {
  [SPICE_PLUGIN_ID]: SpiceIcon,
  [THERMAL_PLUGIN_ID]: ThermalIcon,
  [PCB_DESIGN_PLUGIN_ID]: GuidanceIcon,
  [LAYOUT_PARASITICS_PLUGIN_ID]: ParasiticsIcon,
  [EMC_PLUGIN_ID]: EmcIcon,
  [POWER_INTEGRITY_PLUGIN_ID]: PowerIntegrityIcon,
  [POWER_SIMULATION_PLUGIN_ID]: PowerSimulationIcon,
  [RF_REVIEW_PLUGIN_ID]: RfReviewIcon,
  [DDR_REVIEW_PLUGIN_ID]: DdrReviewIcon,
  [RF_MATCH_PLUGIN_ID]: RfMatchIcon,
};
