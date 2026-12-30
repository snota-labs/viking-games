export const PALETTE = {
  skyTop: '#4FA3D1',
  skyMid: '#7BC3E6',
  fjordDeep: '#2B6CB0',
  fjordMid: '#3B82C4',
  fjordFoam: '#D8F1FC',
  glacierIce: '#AEE2F5',
  glacierLight: '#DDF3FC',
  snow: '#F4FAFD',
  woodBirch: '#D99B52',
  woodPine: '#9C5E2B',
  woodDark: '#6B3D1C',
  parchment: '#FFF7E6',
  parchmentBorder: '#E7CFA3',
  gold: '#F6C343',
  goldLight: '#FFE89E',
  goldDark: '#B98014',
  outline: '#2C2230',
  shadow: 'rgba(28, 36, 56, 0.22)',
  hazardBase: '#4A3F55',
  hazardRing: '#E05A47',
  berryRed: '#D93B58',
  berryPurple: '#6B46C1',
  cheese: '#F7C948',
  apple: '#DC2626',
  leafGreen: '#2F9E44',
  fishSilver: '#74C0FC',
  honey: '#F59F00',
  skinWarm: '#FFD8B5',
  skinBlush: '#F4A29E',
} as const;

export type VikingHelmetStyle = 'horns' | 'wings' | 'beanie' | 'antlers';
export type VikingEmblem = 'star' | 'triangle' | 'diamond' | 'circle';

export interface VikingCharacterSpec {
  readonly seatIndex: number;
  readonly name: string;
  readonly color: string;
  readonly accent: string;
  readonly textOnColor: string;
  readonly hairColor: string;
  readonly helmet: VikingHelmetStyle;
  readonly emblem: VikingEmblem;
  readonly emblemSymbol: string;
}

export const VIKING_CHARACTERS: readonly VikingCharacterSpec[] = [
  {
    seatIndex: 0,
    name: 'Astrid',
    color: '#E5484D',
    accent: '#FCA5A5',
    textOnColor: '#FFF7E6',
    hairColor: '#F6C343',
    helmet: 'horns',
    emblem: 'star',
    emblemSymbol: '★',
  },
  {
    seatIndex: 1,
    name: 'Bjorn',
    color: '#2563EB',
    accent: '#93C5FD',
    textOnColor: '#FFF7E6',
    hairColor: '#D97706',
    helmet: 'wings',
    emblem: 'triangle',
    emblemSymbol: '▲',
  },
  {
    seatIndex: 2,
    name: 'Freja',
    color: '#EAB308',
    accent: '#FEF08A',
    textOnColor: '#2C2230',
    hairColor: '#8B4513',
    helmet: 'beanie',
    emblem: 'diamond',
    emblemSymbol: '◆',
  },
  {
    seatIndex: 3,
    name: 'Olaf',
    color: '#0D9488',
    accent: '#5EEAD4',
    textOnColor: '#FFF7E6',
    hairColor: '#3E2C27',
    helmet: 'antlers',
    emblem: 'circle',
    emblemSymbol: '●',
  },
] as const;

export function getVikingSpec(seatIndex: number): VikingCharacterSpec {
  const idx = ((seatIndex % VIKING_CHARACTERS.length) + VIKING_CHARACTERS.length) % VIKING_CHARACTERS.length;
  return VIKING_CHARACTERS[idx] ?? VIKING_CHARACTERS[0]!;
}
