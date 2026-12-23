import { useEffect, useRef, useState } from 'react';
import { NUTRIENT, format, type NutrientKey } from '../shared/nutrients.ts';

export interface Bar {
  id: string;
  /** Under the axis. Left out where labels would crowd. */
  tick?: string;
  title: string;
  value?: number;
  target?: number;
  onClick?: () => void;
}

const HEIGHT = 240;
const TOP = 20;
const BOTTOM = 26;
const LEFT = 52;
/** Room for the target's label, so it never sits on a bar. */
const TARGET_LABEL = 92;

function ticks(max: number): number[] {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}

/** One nutrient over time, with a dashed line where a daily target applies. */
export function BarChart({ bars, nutrient, label }: { bars: Bar[]; nutrient: NutrientKey; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [active, setActive] = useState<number>();
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(300, e!.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const unit = nutrient === 'kcal' ? 'calories' : NUTRIENT[nutrient].unit;
  const scaleTicks = ticks(Math.max(...bars.map((b) => Math.max(b.value ?? 0, b.target ?? 0))) || 1);
  const max = scaleTicks.at(-1)!;
  const lastTarget = bars.findLastIndex((b) => b.target !== undefined);
  const right = width - (lastTarget >= 0 ? TARGET_LABEL : 0);
  const band = (right - LEFT) / bars.length;
  const thick = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / max);
  const x = (i: number) => LEFT + band * i;
  const base = y(0);
  const shown = active === undefined ? undefined : bars[active];

  return (
    <div className="chart" ref={box} data-nutrient={nutrient} onMouseLeave={() => setActive(undefined)}>
      <svg width={width} height={HEIGHT} role="group" aria-label={label}>
        {scaleTicks.map((t) => (
          <g key={t}>
            <line className="grid" x1={LEFT} x2={right} y1={y(t)} y2={y(t)} />
            <text x={LEFT - 8} y={y(t) + 4} textAnchor="end">{format(t, nutrient)}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const h = b.value ? Math.max(1, base - y(b.value)) : 0;
          const r = Math.min(4, h, thick / 2);
          const left = x(i) + (band - thick) / 2;
          return (
            <g key={b.id}>
              {h > 0 && (
                <path
                  className="bar"
                  data-active={i === active || undefined}
                  d={`M${left} ${base}v${r - h}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`}
                />
              )}
              {b.target !== undefined && <line className="target" x1={x(i)} x2={x(i) + band} y1={y(b.target)} y2={y(b.target)} />}
              {b.tick && <text x={x(i) + band / 2} y={HEIGHT - 8} textAnchor="middle">{b.tick}</text>}
              <rect
                x={x(i)}
                y={0}
                width={band}
                height={HEIGHT}
                fill="transparent"
                tabIndex={b.onClick ? 0 : undefined}
                role={b.onClick ? 'link' : undefined}
                aria-label={`${b.title}: ${b.value === undefined ? 'nothing logged' : `${format(b.value, nutrient)} ${unit}`}`}
                style={{ cursor: b.onClick ? 'pointer' : undefined }}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(undefined)}
                onClick={b.onClick}
                onKeyDown={(e) => e.key === 'Enter' && b.onClick?.()}
              />
            </g>
          );
        })}
        {lastTarget >= 0 && (
          <text className="target-label" x={x(lastTarget) + band + 6} y={y(bars[lastTarget]!.target!) + 4}>
            Target {format(bars[lastTarget]!.target, nutrient)}
          </text>
        )}
      </svg>
      {shown && (
        <div
          className="tooltip"
          // Beside the bar, on whichever side has room, so the bar itself stays visible.
          style={
            x(active!) < width / 2
              ? { left: x(active!) + (band + thick) / 2 + 8 }
              : { right: width - x(active!) - (band - thick) / 2 + 8 }
          }
        >
          <strong>{shown.value === undefined ? 'Nothing logged' : `${format(shown.value, nutrient)} ${unit}`}</strong>
          <span>{shown.title}</span>
          {shown.target !== undefined && <span>Target {format(shown.target, nutrient)}</span>}
        </div>
      )}
    </div>
  );
}
