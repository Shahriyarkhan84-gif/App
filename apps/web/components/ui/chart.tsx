/** Lightweight dependency-free bar chart (SVG) for small stat trends. */
export function BarChart({ data, height = 80 }: { data: number[]; height?: number }) {
  const max = Math.max(...data, 1);
  const barWidth = 100 / data.length;
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label="Trend chart">
      {data.map((v, i) => {
        const h = (v / max) * (height - 4);
        return (
          <rect
            key={i}
            x={i * barWidth + barWidth * 0.15}
            y={height - h}
            width={barWidth * 0.7}
            height={h}
            rx={1.5}
            fill="#FF7A1A"
            opacity={0.35 + 0.65 * (v / max)}
          />
        );
      })}
    </svg>
  );
}
