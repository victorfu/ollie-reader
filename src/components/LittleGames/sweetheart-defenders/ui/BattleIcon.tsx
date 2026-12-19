// Source rectangles in the transparent 1254px candy icon sheet.
const icons = {
  cake: [35, 10, 392],
  candy: [420, 0, 400],
  horn: [840, 0, 414],
  ice: [5, 410, 410],
  cocoa: [420, 386, 401],
  heart: [818, 412, 429],
  book: [835, 814, 416],
} as const;

export function BattleIcon({ icon }: { icon: keyof typeof icons }) {
  const [x, y, edge] = icons[icon];
  return (
    <span
      className="td-icon"
      aria-hidden="true"
      style={{
        backgroundSize: `${(1254 / edge) * 100}%`,
        backgroundPosition: `${(100 * x) / (1254 - edge)}% ${(100 * y) / (1254 - edge)}%`,
      }}
    />
  );
}

const devices = {
  "kitchen-cross": [10, 4, 378, 340],
  "cookie-corridor": [409, 5, 300, 347],
  "parlour-hall": [742, 4, 325, 352],
  "stockroom-loop": [1097, 10, 341, 332],
  "jam-falls": [18, 370, 330, 335],
  "candy-factory": [365, 358, 344, 354],
  "chocolate-fountain": [751, 365, 332, 339],
  "honey-swirl": [1103, 356, 320, 352],
  "marshmallow-stairs": [4, 717, 365, 360],
  "candy-cane-pass": [378, 718, 315, 347],
  "cake-hall": [708, 721, 355, 338],
  oven: [1088, 713, 348, 345],
} as const;

export function DeviceIcon({ id }: { id: keyof typeof devices }) {
  const [x, y, w, h] = devices[id];
  return (
    <span
      aria-hidden="true"
      className="td-icon"
      style={{
        backgroundImage: "url(/sweetheart/devices.webp)",
        backgroundSize: `${(1448 / w) * 100}% ${(1086 / h) * 100}%`,
        backgroundPosition: `${(100 * x) / (1448 - w)}% ${(100 * y) / (1086 - h)}%`,
      }}
    />
  );
}
