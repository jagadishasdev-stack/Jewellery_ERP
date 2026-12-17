/**
 * Reports Hub — Central entry point for all report categories
 * Sales | Inventory | Financial | Customer | Scheme | Management
 */
import React, { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Row, Col, Card, Typography, Tag, Space, Button } from 'antd';
import {
  BarChartOutlined, GoldOutlined, BankOutlined, TeamOutlined,
  LineChartOutlined, DashboardOutlined, FileProtectOutlined,
} from '@ant-design/icons';
import PageTour from '../../components/PageTour';

const { Title, Text } = Typography;

const REPORT_CATEGORIES = [
  {
    key: 'sales', icon: <BarChartOutlined style={{ fontSize: 32, color: '#3FC6E8' }} />,
    title: 'Sales Reports', color: '#3FC6E8', badge: 'Sales', badgeColor: 'gold',
    route: '/reports/sales-reports',
    reports: ['Sales Bill History', 'Daily Sales Report', 'Item Wise Sales', 'Sales Return Report', 'Counter Wise Sales', 'Branch Wise Sales'],
  },
  {
    key: 'inventory', icon: <GoldOutlined style={{ fontSize: 32, color: '#52c41a' }} />,
    title: 'Inventory Reports', color: '#52c41a', badge: 'Stock', badgeColor: 'green',
    route: '/reports/inventory-reports',
    reports: ['Current Stock', 'Dead Stock', 'Fast Moving Stock', 'Slow Moving Stock', 'Item Movement Report', 'Reorder Level Alert', 'Closing Report'],
  },
  {
    key: 'financial', icon: <BankOutlined style={{ fontSize: 32, color: '#1890ff' }} />,
    title: 'Financial Reports', color: '#1890ff', badge: 'Finance', badgeColor: 'blue',
    route: '/reports/financial-reports',
    reports: ['Cash Book', 'Bank Book', 'Day Book', 'Collection by Payment Mode', 'Ledger Report', 'Profit & Loss', 'Balance Sheet'],
  },
  {
    key: 'gst-returns', icon: <FileProtectOutlined style={{ fontSize: 32, color: '#3FC6E8' }} />,
    title: 'GST Returns', color: '#3FC6E8', badge: 'GSTR-1/3B', badgeColor: 'gold',
    route: '/reports/gst-returns',
    reports: ['B2B', 'B2CL', 'B2CS', 'HSN Summary', 'GSTR-3B Summary'],
  },
  {
    key: 'customer', icon: <TeamOutlined style={{ fontSize: 32, color: '#722ed1' }} />,
    title: 'Customer Reports', color: '#722ed1', badge: 'CRM', badgeColor: 'purple',
    route: '/reports/customer-reports',
    reports: ['Customer Ledger', 'Purchase History', 'Customer Outstanding', 'Customer Ageing (Days Db/Cr)', 'Loyalty Card (Members + Day Sheet)'],
  },
  {
    key: 'scheme', icon: <LineChartOutlined style={{ fontSize: 32, color: '#fa8c16' }} />,
    title: 'Scheme Reports', color: '#fa8c16', badge: 'Scheme', badgeColor: 'orange',
    route: '/reports/scheme-reports',
    reports: ['Scheme Collection', 'App Collection', 'Counter Collection', 'Scheme Adjustment', 'Scheme Maturity'],
  },
  {
    key: 'management', icon: <DashboardOutlined style={{ fontSize: 32, color: '#eb2f96' }} />,
    title: 'Management Reports', color: '#eb2f96', badge: 'MIS', badgeColor: 'magenta',
    route: '/reports/management-reports',
    reports: ['Dashboard Analytics', 'Branch Analytics', 'Employee Analytics', 'Sales Target vs Achievement', 'Collection Target vs Achievement'],
  },
];

export default function ReportsHub() {
  const navigate = useNavigate();

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const cardsRef = useRef(null);
  const tourSteps = [
    { title: 'Report Categories', description: 'Click any category to open it. Financial Reports is where all accounting lives — Cash Book, Bank Book, Day Book, Ledger, P&L and Balance Sheet — all posted automatically from your daily sales, purchases and payments, no manual journal entries needed.', target: () => cardsRef.current },
  ];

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
            <BarChartOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Reports & Analytics</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Sales · Inventory · Financial · Customer · Scheme · Management</Text>
          </div>
        </Space>
      </div>
      <Row ref={cardsRef} gutter={[16, 16]}>
        {REPORT_CATEGORIES.map(cat => (
          <Col xs={24} sm={12} lg={8} key={cat.key}>
            <Card hoverable onClick={() => navigate(cat.route)}
              className="dash-panel-enter"
              style={{ borderRadius: 12, border: `2px solid ${cat.color}22`, cursor: 'pointer' }}
              bodyStyle={{ padding: 20 }}>
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  {cat.icon}
                  <Tag color={cat.badgeColor}>{cat.badge}</Tag>
                </div>
                <Title level={5} style={{ margin: 0, color: cat.color }}>{cat.title}</Title>
                <ul style={{ margin: 0, paddingLeft: 16, color: '#888', fontSize: 11, lineHeight: 1.8 }}>
                  {cat.reports.map(r => <li key={r}>{r}</li>)}
                </ul>
                <Button type="primary" block size="small"
                  style={{ background: cat.color, borderColor: cat.color, fontWeight: 600 }}>
                  Open {cat.title}
                </Button>
              </Space>
            </Card>
          </Col>
        ))}
      </Row>

      <PageTour steps={tourSteps} />
    </div>
  );
}
