// Basit, bağımlılıksız SVG grafikleri (muhasebe ekranı). Tutarlar kuruş.
import { tl } from './lib.js';

export const compact = (kurus) => {
  const v = (kurus || 0) / 100; const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' mn';
  if (a >= 1e3) return Math.round(v / 1e3).toLocaleString('tr-TR') + ' bin';
  return Math.round(v).toLocaleString('tr-TR');
};

const W = 640; const H = 210; const L = 46; const R = 8; const T = 10; const B = 26;

function scale(vals, extra = []) {
  const all = [...vals, ...extra, 0];
  let max = Math.max(...all); let min = Math.min(...all);
  if (max === min) max = min + 100;
  const span = max - min; const step = Math.pow(10, Math.floor(Math.log10(span / 4)));
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((s) => span / s <= 5) || step * 10;
  max = Math.ceil(max / nice) * nice; min = Math.floor(min / nice) * nice;
  const ticks = []; for (let v = min; v <= max + 1e-6; v += nice) ticks.push(v);
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  return { y, ticks };
}

function Axes({ sc }) {
  return (
    <g>
      {sc.ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={sc.y(t)} y2={sc.y(t)} className={t === 0 ? 'ax-zero' : 'ax-grid'} />
          <text x={L - 6} y={sc.y(t) + 4} textAnchor="end" className="ax-txt">{compact(t)}</text>
        </g>
      ))}
    </g>
  );
}

// data: [{l, v, v2?, tip?}]; line: kuruş (örn. günlük başabaş); tek ya da iki seri (v, v2).
export function BarChart({ data, line, lineLabel, label, names }) {
  const two = data.some((d) => d.v2 !== undefined);
  const sc = scale(data.flatMap((d) => [d.v, d.v2 ?? 0]), line ? [line] : []);
  const n = Math.max(1, data.length); const inner = W - L - R; const slot = inner / n;
  const bw = Math.max(2, Math.min(two ? 14 : 26, (slot - 3) / (two ? 2 : 1)));
  const every = Math.ceil(n / 16);
  const bar = (v, x, cls, tip) => {
    const y0 = sc.y(0); const y1 = sc.y(v);
    return <rect x={x} y={Math.min(y0, y1)} width={bw} height={Math.max(1, Math.abs(y0 - y1))} rx="2" className={v < 0 ? 'ch-neg' : cls}><title>{tip}</title></rect>;
  };
  return (
    <figure className="chart-svg">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <Axes sc={sc} />
        {data.map((d, i) => {
          const cx = L + slot * i + slot / 2;
          return (
            <g key={i}>
              {two ? <>
                {bar(d.v, cx - bw - 1, 'ch-a', `${d.l}: ${tl(d.v)}`)}
                {bar(d.v2, cx + 1, 'ch-b', `${d.l}: ${tl(d.v2)}`)}
              </> : bar(d.v, cx - bw / 2, 'ch-a', d.tip || `${d.l}: ${tl(d.v)}`)}
              {i % every === 0 && <text x={cx} y={H - 8} textAnchor="middle" className="ax-txt">{d.l}</text>}
            </g>
          );
        })}
        {line ? <g><line x1={L} x2={W - R} y1={sc.y(line)} y2={sc.y(line)} className="ch-line" />
          <text x={W - R} y={sc.y(line) - 4} textAnchor="end" className="ax-txt ax-line-t">{lineLabel}</text></g> : null}
      </svg>
      {two && names ? <figcaption className="legend"><i className="lg-a" />{names[0]}<i className="lg-b" />{names[1]}</figcaption> : null}
    </figure>
  );
}

// points: [{l, v}] (örn. kümülatif kâr)
export function LineChart({ points, label, target }) {
  const sc = scale(points.map((p) => p.v), target ? [target] : []);
  const n = Math.max(2, points.length); const inner = W - L - R;
  const x = (i) => L + (inner * i) / (n - 1);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${sc.y(p.v).toFixed(1)}`).join(' ');
  const every = Math.ceil(n / 16);
  return (
    <figure className="chart-svg">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <Axes sc={sc} />
        {target ? <line x1={L} x2={W - R} y1={sc.y(target)} y2={sc.y(target)} className="ch-line" /> : null}
        <path d={d} className="ch-path" fill="none" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={sc.y(p.v)} r="2.6" className="ch-dot"><title>{`${p.l}: ${tl(p.v)}`}</title></circle>
            {i % every === 0 && <text x={x(i)} y={H - 8} textAnchor="middle" className="ax-txt">{p.l}</text>}
          </g>
        ))}
      </svg>
    </figure>
  );
}

// rows: [{l, v}] yatay çubuk listesi (gider dağılımı); total yüzde için.
export function HBars({ rows, total }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  const tot = total || rows.reduce((a, r) => a + r.v, 0) || 1;
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div className="hb" key={r.l}>
          <span className="hb-l">{r.l}</span>
          <span className="hb-t"><i style={{ width: (r.v / max) * 100 + '%' }} /></span>
          <span className="hb-v">{tl(r.v)} <small>%{Math.round((r.v / tot) * 100)}</small></span>
        </div>
      ))}
    </div>
  );
}
