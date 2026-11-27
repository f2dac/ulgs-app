import type { Locale } from "@/lib/i18n";

/** Small inline flags. Emoji flags don't render on Windows, so these are drawn. 3:2 viewBox. */
const star = (cx: number, cy: number, r: number) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.4 : r;
    return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
  });
  return pts.join(" ");
};

const FLAGS: Record<Locale, React.ReactNode> = {
  en: (
    <>
      <rect width="30" height="20" fill="#fff" />
      {[0, 2, 4, 6, 8, 10, 12].map((i) => (
        <rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />
      ))}
      <rect width="13" height={(20 * 7) / 13} fill="#3c3b6e" />
    </>
  ),
  th: (
    <>
      <rect width="30" height="20" fill="#a51931" />
      <rect y="3.33" width="30" height="13.33" fill="#f4f5f8" />
      <rect y="6.67" width="30" height="6.67" fill="#2d2a4a" />
    </>
  ),
  ja: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <circle cx="15" cy="10" r="6" fill="#bc002d" />
    </>
  ),
  zh: (
    <>
      <rect width="30" height="20" fill="#de2910" />
      <polygon points={star(5, 5, 3)} fill="#ffde00" />
      {[
        [10, 2],
        [12, 4],
        [12, 7],
        [10, 9],
      ].map(([x, y]) => (
        <polygon key={`${x}${y}`} points={star(x!, y!, 1)} fill="#ffde00" />
      ))}
    </>
  ),
  ko: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <path d="M10 10a5 5 0 0 1 10 0z" fill="#cd2e3a" />
      <path d="M10 10a5 5 0 0 0 10 0z" fill="#0047a0" />
      {[
        [4.5, 4.5, 35],
        [25.5, 4.5, -35],
        [4.5, 15.5, -35],
        [25.5, 15.5, 35],
      ].map(([x, y, r]) => (
        <rect key={`${x}${y}`} x={x! - 2} y={y! - 1.2} width="4" height="2.4" fill="#000" transform={`rotate(${r} ${x} ${y})`} />
      ))}
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#aa151b" />
      <rect y="5" width="30" height="10" fill="#f1bf00" />
    </>
  ),
  de: (
    <>
      <rect width="30" height="6.67" fill="#000" />
      <rect y="6.67" width="30" height="6.67" fill="#dd0000" />
      <rect y="13.33" width="30" height="6.67" fill="#ffce00" />
    </>
  ),
  fr: (
    <>
      <rect width="10" height="20" fill="#002395" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#ed2939" />
    </>
  ),
  pt: (
    <>
      <rect width="30" height="20" fill="#009c3b" />
      <polygon points="15,2.5 27,10 15,17.5 3,10" fill="#ffdf00" />
      <circle cx="15" cy="10" r="4.2" fill="#002776" />
    </>
  ),
  vi: (
    <>
      <rect width="30" height="20" fill="#da251d" />
      <polygon points={star(15, 10.5, 6)} fill="#ffcd00" />
    </>
  ),
  id: (
    <>
      <rect width="30" height="10" fill="#ce1126" />
      <rect y="10" width="30" height="10" fill="#fff" />
    </>
  ),
  ms: (
    <>
      {Array.from({ length: 14 }, (_, i) => (
        <rect key={i} y={(i * 20) / 14} width="30" height={20 / 14} fill={i % 2 ? "#fff" : "#cc0001"} />
      ))}
      <rect width="15" height={(20 * 8) / 14} fill="#010066" />
      <circle cx="5.6" cy="5.7" r="3.6" fill="#fc0" />
      <circle cx="6.6" cy="5.7" r="3" fill="#010066" />
      <polygon points={star(11, 5.7, 2.2)} fill="#fc0" />
    </>
  ),
  hi: (
    <>
      <rect width="30" height="6.67" fill="#ff9933" />
      <rect y="6.67" width="30" height="6.67" fill="#fff" />
      <rect y="13.33" width="30" height="6.67" fill="#138808" />
      <circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" strokeWidth="0.6" />
      <circle cx="15" cy="10" r="0.6" fill="#000080" />
    </>
  ),
  tw: (
    <>
      <rect width="30" height="20" fill="#fe0000" />
      <rect width="15" height="10" fill="#000095" />
      <polygon points={star(7.5, 5, 3.4)} fill="#fff" />
      <circle cx="7.5" cy="5" r="1.9" fill="#000095" />
      <circle cx="7.5" cy="5" r="1.5" fill="#fff" />
    </>
  ),
  fil: (
    <>
      <rect width="30" height="10" fill="#0038a8" />
      <rect y="10" width="30" height="10" fill="#ce1126" />
      <polygon points="0,0 17.32,10 0,20" fill="#fff" />
      <circle cx="5.8" cy="10" r="2" fill="#fcd116" />
      {[
        [2, 3.2],
        [2, 16.8],
        [13.6, 10],
      ].map(([x, y]) => (
        <polygon key={`${x}${y}`} points={star(x!, y!, 1)} fill="#fcd116" />
      ))}
    </>
  ),
  ru: (
    <>
      <rect width="30" height="6.67" fill="#fff" />
      <rect y="6.67" width="30" height="6.67" fill="#0039a6" />
      <rect y="13.33" width="30" height="6.67" fill="#d52b1e" />
    </>
  ),
  uk: (
    <>
      <rect width="30" height="10" fill="#0057b7" />
      <rect y="10" width="30" height="10" fill="#ffd700" />
    </>
  ),
  it: (
    <>
      <rect width="10" height="20" fill="#009246" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#ce2b37" />
    </>
  ),
  nl: (
    <>
      <rect width="30" height="6.67" fill="#ae1c28" />
      <rect y="6.67" width="30" height="6.67" fill="#fff" />
      <rect y="13.33" width="30" height="6.67" fill="#21468b" />
    </>
  ),
  pl: (
    <>
      <rect width="30" height="10" fill="#fff" />
      <rect y="10" width="30" height="10" fill="#dc143c" />
    </>
  ),
  tr: (
    <>
      <rect width="30" height="20" fill="#e30a17" />
      <circle cx="11" cy="10" r="5" fill="#fff" />
      <circle cx="12.3" cy="10" r="4" fill="#e30a17" />
      <polygon points={star(18, 10, 2.4)} fill="#fff" transform="rotate(-18 18 10)" />
    </>
  ),
  sv: (
    <>
      <rect width="30" height="20" fill="#006aa7" />
      <rect x="9" width="3.5" height="20" fill="#fecc00" />
      <rect y="8.25" width="30" height="3.5" fill="#fecc00" />
    </>
  ),
};

export function Flag({ locale, className = "" }: { locale: Locale; className?: string }) {
  return (
    <svg viewBox="0 0 30 20" className={`h-[14px] w-[21px] shrink-0 overflow-hidden rounded-[3px] ring-1 ring-black/10 ${className}`} aria-hidden>
      {FLAGS[locale]}
    </svg>
  );
}
