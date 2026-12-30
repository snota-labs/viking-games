import {
  PALETTE,
  VIKING_CHARACTERS,
  getVikingSpec,
  type VikingCharacterSpec,
  type VikingEmblem,
  type VikingHelmetStyle,
} from './palette.ts';
import {
  drawFjordBackdrop,
  drawGlacierPlatform,
  drawVikingFood,
  drawWoodenPanel,
  drawWoodenShield,
  type FoodKind,
} from './props.ts';
import {
  drawEmblem,
  drawVikingAvatar,
  type DrawVikingOptions,
  type VikingMood,
} from './vikings.ts';

export interface NorseArt {
  readonly palette: typeof PALETTE;
  readonly vikings: readonly VikingCharacterSpec[];
  getVikingSpec: typeof getVikingSpec;
  drawVikingAvatar: typeof drawVikingAvatar;
  drawEmblem: typeof drawEmblem;
  drawFjordBackdrop: typeof drawFjordBackdrop;
  drawWoodenPanel: typeof drawWoodenPanel;
  drawWoodenShield: typeof drawWoodenShield;
  drawGlacierPlatform: typeof drawGlacierPlatform;
  drawVikingFood: typeof drawVikingFood;
}

export const NORSE_ART: NorseArt = {
  palette: PALETTE,
  vikings: VIKING_CHARACTERS,
  getVikingSpec,
  drawVikingAvatar,
  drawEmblem,
  drawFjordBackdrop,
  drawWoodenPanel,
  drawWoodenShield,
  drawGlacierPlatform,
  drawVikingFood,
};

export {
  PALETTE,
  VIKING_CHARACTERS,
  getVikingSpec,
  drawVikingAvatar,
  drawEmblem,
  drawFjordBackdrop,
  drawWoodenPanel,
  drawWoodenShield,
  drawGlacierPlatform,
  drawVikingFood,
};
export type {
  VikingCharacterSpec,
  VikingEmblem,
  VikingHelmetStyle,
  DrawVikingOptions,
  VikingMood,
  FoodKind,
};
