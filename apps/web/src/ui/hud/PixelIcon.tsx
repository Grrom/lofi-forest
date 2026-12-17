import { ART_PALETTE } from '@lofi/shared';

/** Small icons drawn as character grids, like the rest of the code-drawn art. One char is one art pixel. */
export const ICON_COLORS: Record<string, string> = {
  o: ART_PALETTE.wood.deep,
  w: ART_PALETTE.swatch.cream,
  s: ART_PALETTE.stone.highlight,
  y: ART_PALETTE.swatch.mustard,
  r: ART_PALETTE.swatch.rust,
  g: ART_PALETTE.foliage.highlight,
  b: ART_PALETTE.water.shimmer,
  d: ART_PALETTE.skin.highlight,
};

export const ICON_SIZE = 12;

export const ICONS = {
  sound: ['............', '.....w......', '....ww...w..', '.wwwww....w.', '.wwwww..w.w.', '.wwwww..w.w.', '.wwwww..w.w.', '.wwwww....w.', '....ww...w..', '.....w......', '............', '............'],
  settings: ['............', '.....ss.....', '..s.ssss.s..', '..ssssssss..', '...ss..ss...', '.sss....sss.', '.sss....sss.', '...ss..ss...', '..ssssssss..', '..s.ssss.s..', '.....ss.....', '............'],
  wardrobe: ['............', '............', '..rr.ww.rr..', '.rrrr..rrrr.', 'rrrrrrrrrrrr', 'rr.rrrrrr.rr', '...rrrrrr...', '...rrrrrr...', '...rrrrrr...', '...rrrrrr...', '............', '............'],
  map: ['............', '.www....www.', '.wgwwwwwwww.', '.wggwbbwwww.', '.wgwwbbwrwr.', '.wwwwbwwwrw.', '.wwwbbwwrwr.', '.wwbbwwwwww.', '.wwwwwgggww.', '.www....www.', '............', '............'],
  friends: ['............', '..dd....dd..', '.dddd..dddd.', '.dddd..dddd.', '..dd....dd..', '.gggg..yyyy.', 'gggggg.yyyyy', 'gggggg.yyyyy', 'gggggg.yyyyy', '............', '............', '............'],
  stroll: ['............', '...yyy......', '...yyy......', '...yyy......', '...yyy......', '...yyyy.....', '...yyyyyyy..', '...yyyyyyyy.', '...oooooooo.', '............', '............', '............'],
  actions: ['............', '..wwwwwwww..', '.wwwwwwwwww.', '.wwwo..owww.', '.wwwo..owww.', '.wwwwwwwwww.', '.wwwo..owww.', '.www.oo.www.', '..wwwwwwww..', '..www.......', '..ww........', '............'],
  vibe: ['............', '....wwww....', '...w....w...', '..w......w..', '..w......w..', '.yy......yy.', '.yy......yy.', '.yy......yy.', '............', '............', '............', '............'],
  sit: ['............', '..yy........', '..yy........', '..yy........', '..yy........', '..yyyyyyyy..', '..oooooooo..', '..yy....yy..', '..yy....yy..', '..oo....oo..', '............', '............'],
  celebrate: ['.y........b.', '...y.dd.r...', '.d..dddd..d.', '..d..dd..d..', '...gggggg...', '....gggg....', '....gggg....', '....oooo....', '...oo..oo...', '...oo..oo...', '............', '............'],
  nap: ['............', '....yyyy....', '..yyyyy.....', '.yyyy.......', '.yyy.....w..', '.yyy....www.', '.yyy.....w..', '.yyyy.......', '..yyyyy.....', '...yyyyyy...', '.....yyyy...', '............'],
  heart: ['............', '..rr....rr..', '.rwrr..rrrr.', '.rwrrrrrrrr.', '.rrrrrrrrrr.', '.rrrrrrrrrr.', '..rrrrrrrr..', '...rrrrrr...', '....rrrr....', '.....rr.....', '............', '............'],
  coffee: ['....s..s....', '...s..s.....', '....s..s....', '............', '.wwwwwwww...', '.wwwwwwwwww.', '.wwwwwwww.w.', '.wwwwwwwwww.', '..wwwwww....', '.ssssssssss.', '............', '............'],
  music: ['............', '....wwwwwww.', '....wwwwwww.', '....w.....w.', '....w.....w.', '....w.....w.', '....w.....w.', '..www...www.', '.wwww..wwww.', '..ww....ww..', '............', '............'],
  wave: ['............', '....d.d.....', '..d.d.d.d...', '..d.d.d.d...', '..d.d.d.d...', '..ddddddd.d.', '..ddddddd.d.', '..dddddddd..', '...ddddddd..', '....ddddd...', '............', '............'],
  zzz: ['............', '......bbbbb.', '.........b..', '........b...', '.......b....', '......bbbbb.', '.bbbb.......', '...b........', '..b.........', '.bbbb.......', '............', '............'],
  sparkle: ['............', '.....y......', '.....y...y..', '....yyy.yyy.', '..yyyyyyyy..', '....yyy.....', '.....y......', '.....y......', '..y.........', '.yyy........', '..y.........', '............'],
  play: ['............', '...ww.......', '...wwww.....', '...wwwwww...', '...wwwwwwww.', '...wwwwwwww.', '...wwwwww...', '...wwww.....', '...ww.......', '............', '............', '............'],
  pause: ['............', '..www..www..', '..www..www..', '..www..www..', '..www..www..', '..www..www..', '..www..www..', '..www..www..', '..www..www..', '............', '............', '............'],
  reset: ['............', '....wwww....', '..ww....ww..', '..w......w..', '.w..........', '.w.....wwwww', '.w......www.', '..w......w..', '..ww....ww..', '....wwww....', '............', '............'],
  skip: ['............', '.ww......ww.', '.wwww....ww.', '.wwwwww..ww.', '.wwwwwwwwww.', '.wwwwwwwwww.', '.wwwwww..ww.', '.wwww....ww.', '.ww......ww.', '............', '............', '............'],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;

export function PixelIcon({ name, size = 2 }: { name: IconName; size?: number }) {
  return (
    <svg
      className={`pixel-icon pixel-icon-${name}`}
      width={ICON_SIZE * size}
      height={ICON_SIZE * size}
      viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name].flatMap((row, y) =>
        [...row].map((char, x) =>
          char === '.' ? null : <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={ICON_COLORS[char]} />
        )
      )}
    </svg>
  );
}
