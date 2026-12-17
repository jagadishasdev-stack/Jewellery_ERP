/**
 * Rate Entry — a genuine standalone location for setting today's metal
 * rate. MetalRateDashboard has lived on the main Dashboard since it was
 * built, which works, but it had no menu entry or dedicated URL of its
 * own — the Master-menu audit flagged this as "buried" (Transaction →
 * Utility in the reference software has it as its own item). This is a
 * thin wrapper, not a rebuild: the widget itself, its data, and its logic
 * are unchanged and still show on the Dashboard too.
 */
import React from 'react';
import { Typography, Space } from 'antd';
import { DollarCircleOutlined } from '@ant-design/icons';
import MetalRateDashboard from '../../components/MetalRateDashboard';

const { Title, Text } = Typography;

export default function RateEntryPage() {
  return (
    <div className="page-wrapper">
      <div style={{
        background: 'linear-gradient(135deg, #3FC6E8, #3FC6E8cc)',
        borderRadius: 14, padding: '20px 28px', marginBottom: 20,
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        flexWrap: 'wrap', gap: 16,
        boxShadow: '0 6px 24px rgba(63,198,232,0.28)',
      }}>
        <Space size={14} align="center">
          <div style={{
            width: 48, height: 48, borderRadius: 12, flexShrink: 0,
            background: 'rgba(255,255,255,0.22)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', fontSize: 24, color: '#fff',
          }}>
            <DollarCircleOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Rate Entry</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Set today's Gold/Silver rate — also shown on the Dashboard</Text>
          </div>
        </Space>
      </div>
      <MetalRateDashboard />
    </div>
  );
}
