import spice from './spice-simulation/manifest.json' with { type: 'json' };
import thermal from './layout-thermal/manifest.json' with { type: 'json' };
import guidance from './pe-layout-skill/manifest.json' with { type: 'json' };
import parasitics from './layout-parasitics/manifest.json' with { type: 'json' };
import emc from './emc-analysis/manifest.json' with { type: 'json' };
import powerIntegrity from './power-integrity/manifest.json' with { type: 'json' };
import powerSimulation from './power-simulation/manifest.json' with { type: 'json' };
import rfReview from './rf-review/manifest.json' with { type: 'json' };
import ddrReview from './ddr-review/manifest.json' with { type: 'json' };
import rfMatch from './rf-match/manifest.json' with { type: 'json' };
import { createPluginCatalog } from './runtime/manifest.mjs';

export const bundledPluginSettings = [
  { filename: 'workbench-plugins-v1.json', plugins: [spice, thermal, guidance, parasitics, emc] },
  { filename: 'workbench-power-integrity-v1.json', plugins: [powerIntegrity] },
  { filename: 'workbench-power-simulation-v1.json', plugins: [powerSimulation] },
  { filename: 'workbench-rf-review-v1.json', plugins: [rfReview] },
  { filename: 'workbench-ddr-review-v1.json', plugins: [ddrReview] },
  { filename: 'workbench-rf-match-v1.json', plugins: [rfMatch] },
];
export const bundledPlugins = createPluginCatalog(
  bundledPluginSettings.flatMap(({ plugins }) => plugins),
);
export const SPICE_PLUGIN_ID = spice.id;
export const THERMAL_PLUGIN_ID = thermal.id;
export const PCB_DESIGN_PLUGIN_ID = guidance.id;
export const LAYOUT_PARASITICS_PLUGIN_ID = parasitics.id;
export const EMC_PLUGIN_ID = emc.id;
export const POWER_INTEGRITY_PLUGIN_ID = powerIntegrity.id;
export const POWER_SIMULATION_PLUGIN_ID = powerSimulation.id;
export const RF_REVIEW_PLUGIN_ID = rfReview.id;
export const DDR_REVIEW_PLUGIN_ID = ddrReview.id;
export const RF_MATCH_PLUGIN_ID = rfMatch.id;
