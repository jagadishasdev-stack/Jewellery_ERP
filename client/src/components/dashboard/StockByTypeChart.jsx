/**
 * Stock-by-item-type as a horizontal bar chart — single series (one measure,
 * MRP value, across item-type categories), so per the data-viz skill's rule
 * this stays ONE hue throughout. Position already encodes the category;
 * a different color per bar would just be redundant identity-coding.
 */
import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Empty } from 'antd';
import { formatCurrency } from '../../utils/calculations';

const BAR_COLOR = '#3FC6E8';

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div style={{
      background: 'var(--ink-900)', color: '#fff', borderRadius: 8,
      padding: '8px 12px', fontSize: 12, boxShadow: 'var(--shadow-lg)',
    }}>
      <div style={{ fontWeight: 700, marginBottom: 2 }}>{d.Type_Name}</div>
      <div style={{ color: 'rgba(255,255,255,.75)' }}>{formatCurrency(d.total_mrp)} · {d.count} pcs</div>
    </div>
  );
}

export default function StockByTypeChart({ data = [] }) {
  const rows = [...data]
    .map((r) => ({ ...r, total_mrp: parseFloat(r.total_mrp || 0), count: parseInt(r.count || 0) }))
    .sort((a, b) => b.total_mrp - a.total_mrp)
    .slice(0, 6)
    .reverse(); // reversed so the highest value renders at the TOP of the horizontal chart

  if (!rows.length) return <Empty description="No stock data yet" style={{ padding: '24px 0' }} />;

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 28, left: 4, bottom: 4 }}>
        <XAxis type="number" hide />
        <YAxis
          type="category" dataKey="Type_Name" width={92}
          tick={{ fontSize: 11, fill: 'var(--ink-700)' }}
          axisLine={false} tickLine={false}
        />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--ink-100)' }} />
        <Bar dataKey="total_mrp" radius={[0, 4, 4, 0]} maxBarSize={18}>
          {rows.map((_, i) => <Cell key={i} fill={BAR_COLOR} fillOpacity={0.55 + (0.45 * i) / Math.max(1, rows.length - 1)} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
