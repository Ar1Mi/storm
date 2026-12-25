/** Все настраиваемые константы. Метры, секунды, радианы. x — вправо, z — назад от моря (выход в море — к −z). */
export const KNOT = 0.514444;

export const SEA = {
  g: 9.81,
  /** Куда бежит волна (и куда дует ветер): на выходе из гавани почти в лоб, на обратном пути — в корму. */
  dir: [0.5, 0.866] as const,
  /** Составляющие: угол от ветра (градусы), длина, высота гребня, фаза. */
  waves: [
    [-9, 96, 2.35, 0.0], [16, 63, 1.55, 1.7], [-31, 41, 0.95, 4.1], [38, 27, 0.55, 2.6], [-58, 17, 0.30, 5.2], [8, 11.5, 0.19, 0.9],
  ] as const,
  /** Острота гребней: 0 — синусоида, около 1 — ломаются. */
  sharp: 0.92,
  /** За молом тихо: высота волны растёт между этими расстояниями от причала. */
  calm: 0.10, calmFrom: 48, calmTo: 300,
};

export const TUG = {
  half: 12, beam: 4.1, thrust: 1.15, drag: 0.0155, asternFactor: 0.6,
  yawMax: 0.52, yawTau: 1.1,
  /** Доля тяжести, с которой волна толкает судно по склону. */
  slope: 0.26,
};
export const TRAWLER = { half: 14, beam: 4.3, drag: 0.03, mass: 1.35 };

export const TOW = {
  length: 34, stiffness: 0.35, damping: 0.55,
  /** Натяжение (ускорение буксира, м/с²), выше которого трос начинает сдавать. */
  limit: 1.02,
  /** Сколько секунд при двойной перегрузке до обрыва. */
  life: 1.5,
  /** Подать трос: ближе этого и медленнее этого. */
  reach: 30, reachSpeed: 3.4, rigTime: 3.2,
};

export const STORY = {
  trawlerZ: -960,
  /** Две гряды скал поперёк пути, в каждой проход между буями. */
  reefs: [-340, -660] as const, gate: 27,
  flareEvery: 15, flareLife: 10,
  /** Траулер ближе этого к причалу — дома. */
  home: 62,
  /** Сила шторма: в начале, у траулера, на обратном пути. */
  storm: [0.72, 1.0, 1.12] as const,
};

export const CAMERA = {
  /** Длинный фокус издалека: перспектива почти плоская, всё кажется макетом. */
  dist: 300, pitch: 0.70, fovPortrait: 31, fovLandscape: 17.5,
  /** Разворот камеры: наружу и домой. */
  yawOut: 0.44, yawHome: 0.44 + Math.PI, swing: 15,
  zoomMin: 0.55, zoomMax: 1.6,
};

export const LIGHT = {
  /** Прожектор буксира: вправо, вверх, вперёд от центра. Пересечение осей, то же число в tools/tug/tug.py. */
  spotLocal: [0, 8.7, 1.6] as const,
  spotInner: 0.07, spotOuter: 0.27, spotIntensity: 9, spotRange: 54,
  turn: 2.6, pitchMin: -0.62, pitchMax: -0.03,
  exposure: 1.25,
};

export const MINIATURE = {
  /** Полоса резкости: половина высоты кадра, полная размытость, сила. */
  band: 0.13, soft: 0.38, blur: 1.0,
  saturation: 1.16, contrast: 1.08,
};

export interface QualityPreset {
  name: 'low' | 'mid' | 'high'; pixelRatio: number; msaa: number; shadow: number; snow: number; beamSteps: number; gridX: number; gridY: number; bloomLevels: number; bokeh: number;
}
export const QUALITY: readonly QualityPreset[] = [
  { name: 'low', pixelRatio: 1.1, msaa: 0, shadow: 0, snow: 2600, beamSteps: 6, gridX: 90, gridY: 110, bloomLevels: 4, bokeh: 10 },
  { name: 'mid', pixelRatio: 1.5, msaa: 2, shadow: 768, snow: 5200, beamSteps: 9, gridX: 120, gridY: 150, bloomLevels: 5, bokeh: 16 },
  { name: 'high', pixelRatio: 2, msaa: 4, shadow: 1280, snow: 9000, beamSteps: 13, gridX: 160, gridY: 190, bloomLevels: 5, bokeh: 30 },
];
export const AUTO_QUALITY = { minFps: 50, seconds: 4, warmup: 5 };
export const AUDIO = { volume: 0.8 };
