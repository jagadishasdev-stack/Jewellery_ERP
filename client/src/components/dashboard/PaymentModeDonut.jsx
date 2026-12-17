/**
 * Payment-mode split as a donut — a genuine multi-category composition, so
 * (per the data-viz skill) each mode gets its own hue from the validated
 * default categorical palette, in a FIXED assignment that never changes
 * based on which modes happen to appear today (see color-formula.md: "color
 * follows the entity, never its rank").
 */
import React from 'react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Empty, Typography } from 'antd';
import { formatCurrency } from '../../utils/calculations';

const { Text } = Typography;

// Fixed entity -> categorical-slot assignment (validated default palette,
// references/palette.md). Order never changes regardless of which modes
// are present in a given day's data.
const MODE_COLOR = {
  'Cash':     '#2a78d6', // slot 1 blue
  'UPI':      '#eb6834', // slot 2 orange
  'Card':     '#1baf7a', // slot 3 aqua
  'NEFT':     '#eda100', // slot 4 yellow
  'Cheque':   '#e87ba4', // slot 5 magenta
  'Bank Transfer': '#eda100',
};
const FALLBACK_COLOR = '#6250d6'; // slot 7 violet — anything else ("Other")

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div style={{
      background: 'var(--ink-900)', color: '#fff', borderRadius: 8,
      padding: '8px 12px', fontSize: 12, boxShadow: 'var(--shadow-lg)',
    }}>
      <div style={{ fontWeight: 700, marginBottom: 2 }}>{d.Payment_Mode || 'Other'}</div>
      <div style={{ color: 'rgba(255,255,255,.75)' }}>{formatCurrency(d.amount)} · {d.count} bills</div>
    </div>
  );
}

export default function PaymentModeDonut({ data = [] }) {
  const rows = (data || [])
    .map((r) => ({ ...r, amount: parseFloat(r.amount || 0), count: parseInt(r.count || 0), Payment_Mode: r.Payment_Mode || 'Other' }))
    .filter((r) => r.amount > 0);

  if (!rows.length) return <Empty description="No payments recorded today" style={{ padding: '24px 0' }} />;

  const total = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ width: '58%', height: 200, position: 'relative' }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows} dataKey="amount" nameKey="Payment_Mode"
              innerRadius={54} outerRadius={78} paddingAngle={2} stroke="#fff" strokeWidth={2}
            >
              {rows.map((r, i) => <Cell key={i} fill={MODE_COLOR[r.Payment_Mode] || FALLBACK_COLOR} />)}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <Text style={{ fontSize: 10, color: 'var(--ink-500)' }}>Total</Text>
          <Text style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-900)' }}>{formatCurrency(total)}</Text>
        </div>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: MODE_COLOR[r.Payment_Mode] || FALLBACK_COLOR, flexShrink: 0 }} />
            <Text style={{ fontSize: 11.5, color: 'var(--ink-700)', flex: 1 }}>{r.Payment_Mode}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-900)' }}>{total > 0 ? Math.round((r.amount / total) * 100) : 0}%</Text>
          </div>
        ))}
      </div>
    </div>
  );
}
