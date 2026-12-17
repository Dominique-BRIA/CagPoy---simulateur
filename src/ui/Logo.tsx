// Logo CagPoY redessiné en vectoriel d'après l'original (public/logo-cagpoy.jpg) :
// un grain de pollen stylisé sur son socle, entouré d'ondes radio LoRa.

const C = { x: 512, y: 430 };
const pt = (r: number, deg: number) => [C.x + r * Math.cos((deg * Math.PI) / 180), C.y + r * Math.sin((deg * Math.PI) / 180)];
const arc = (r: number, de: number, a: number) => {
  const [x1, y1] = pt(r, de), [x2, y2] = pt(r, a);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 ${a > de ? 1 : 0} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};
// Grain : un point central, deux couronnes de points, de petits points intercalés.
const POINTS: [number, number, number][] = [
  [0, 0, 17],
  ...Array.from({ length: 8 }, (_, i) => [42, i * 45, 9] as [number, number, number]),
  ...Array.from({ length: 8 }, (_, i) => [60, 22.5 + i * 45, 5] as [number, number, number]),
  ...Array.from({ length: 8 }, (_, i) => [80, i * 45, 8.5] as [number, number, number]),
];

export function SymboleCagpoy({ taille = 28, titre = "CagPoY" }: { taille?: number; titre?: string }) {
  return (
    <svg viewBox="315 245 394 330" width={taille * 1.19} height={taille} role="img" aria-label={titre} className="logo-symbole">
      <g fill="none" stroke="currentColor" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round">
        {[115, 152, 189].map(r => <path key={"g" + r} d={arc(r, 232, 152)} />)}
        {[115, 152, 189].map(r => <path key={"d" + r} d={arc(r, -52, 28)} />)}
        <path d="M432 486 L412 498 L412 538 Q412 552 426 552 L598 552 Q612 552 612 538 L612 498 L592 486" />
      </g>
      <g fill="currentColor">
        {POINTS.map(([r, a, t], i) => { const [x, y] = pt(r, a); return <circle key={i} cx={x} cy={y} r={t} />; })}
      </g>
    </svg>
  );
}

export function LogoCagpoy({ taille = 26 }: { taille?: number }) {
  return (
    <span className="logo" aria-label="CagPoY">
      <SymboleCagpoy taille={taille} titre="" />
      <span className="logo-mot" aria-hidden="true"><span>Cag</span><span className="logo-poy">PoY</span></span>
    </span>
  );
}
