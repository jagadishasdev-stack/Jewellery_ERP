/**
 * Accounting Dashboard — the KPI strip from the design doc (today's
 * sales/purchase, receivables, payables, cash, bank, GST payable, stock
 * value), plus quick links into the rest of the Accounting module. Every
 * number here is a live read off the same ledger everything else posts
 * through (GET /accounting/dashboard) — nothing is precomputed or cached.
 */
import React, { useRef } from 'react';
import { Row, Col, Card, Typography, Space } from 'antd';
import { useNavigate } from 'react-router-dom';
import {
  DollarCircleOutlined, BankOutlined, RiseOutlined, FallOutlined,
  WalletOutlined, GoldOutlined, PercentageOutlined, BookOutlined,
  AuditOutlined, CalendarOutlined, LineChartOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { accountingApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';

const { Title, Text } = Typography;

const KPI_CARDS = [
  { key: 'todaySales', title: "Today's Sales", icon: <RiseOutlined />, color: '#52c41a' },
  { key: 'todayPurchase', title: "Today's Purchase", icon: <FallOutlined />, color: '#fa8c16' },
  { key: 'cashBalance', title: 'Cash in Hand', icon: <WalletOutlined />, color: '#1890ff' },
  { key: 'bankBalance', title: 'Bank Balance (All Banks)', icon: <BankOutlined />, color: '#1890ff' },
  { key: 'receivables', title: 'Customer Receivables', icon: <DollarCircleOutlined />, color: '#722ed1' },
  { key: 'payables', title: 'Supplier Payables', icon: <DollarCircleOutlined />, color: '#eb2f96' },
  { key: 'gstPayable', title: 'Net GST Payable', icon: <PercentageOutlined />, color: '#3FC6E8' },
  { key: 'stockValue', title: 'Stock Value (Cost)', icon: <GoldOutlined />, color: '#faad14' },
];

const QUICK_LINKS = [
  { title: 'Chart of Accounts', desc: 'Every ledger, grouped by type', icon: <BookOutlined style={{ fontSize: 28, color: '#1890ff' }} />, route: '/accounting/chart-of-accounts', color: '#1890ff' },
  { title: 'Ledger', desc: 'Any account, full history', icon: <BookOutlined style={{ fontSize: 28, color: '#52c41a' }} />, route: '/accounting/ledger', color: '#52c41a' },
  { title: 'Trial Balance', desc: 'Every account, net Dr/Cr', icon: <AuditOutlined style={{ fontSize: 28, color: '#3FC6E8' }} />, route: '/accounting/trial-balance', color: '#3FC6E8' },
  { title: 'Day Book', desc: 'All vouchers for a day', icon: <CalendarOutlined style={{ fontSize: 28, color: '#722ed1' }} />, route: '/accounting/day-book', color: '#722ed1' },
  { title: 'Voucher Entry', desc: 'Receipt / Payment / Contra / Journal', icon: <WalletOutlined style={{ fontSize: 28, color: '#eb2f96' }} />, route: '/accounting/vouchers', color: '#eb2f96' },
  { title: 'Cash Book', desc: 'Cash Account, full history + running balance', icon: <WalletOutlined style={{ fontSize: 28, color: '#52c41a' }} />, route: '/accounting/cash-book', color: '#52c41a' },
  { title: 'Bank Book', desc: 'One book per real bank ledger', icon: <BankOutlined style={{ fontSize: 28, color: '#1890ff' }} />, route: '/accounting/bank-book', color: '#1890ff' },
  { title: 'Profit & Loss', desc: 'Income vs Expenses for a period', icon: <LineChartOutlined style={{ fontSize: 28, color: '#3FC6E8' }} />, route: '/accounting/profit-loss', color: '#3FC6E8' },
  { title: 'Balance Sheet', desc: 'Assets vs Liabilities + Capital', icon: <AuditOutlined style={{ fontSize: 28, color: '#722ed1' }} />, route: '/accounting/balance-sheet', color: '#722ed1' },
];

export default function AccountingDashboardPage() {
  const navigate = useNavigate();
  const kpiRef = useRef(null);

  const { data, isLoading } = useQuery({
    queryKey: ['accounting-dashboard'],
    queryFn: () => accountingApi.getDashboard().then((r) => r.data.data),
    refetchInterval: 60000,
  });

  const tourSteps = [
    { title: '1. Live Numbers', description: 'Every figure here is read straight off the ledger the moment you load this page — nothing is cached or precomputed, so it is always current.', target: () => kpiRef.current },
    { title: '2. Jump Into Any Book', description: 'Chart of Accounts, Ledger, Trial Balance, Day Book, and manual Voucher Entry are all one click away below.' },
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
            <BankOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Accounting Dashboard</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Real double-entry books — every number below traces back to a posted voucher</Text>
          </div>
        </Space>
      </div>

      <Row ref={kpiRef} gutter={[16, 16]} style={{ marginBottom: 24 }}>
        {KPI_CARDS.map((k, i) => (
          <KPICard
            key={k.key}
            title={k.title}
            value={data?.[k.key] || 0}
            formatter={formatCurrency}
            icon={k.icon}
            color={k.color}
            span={{ xs: 12, sm: 8, md: 6 }}
            animDelay={i * 40}
          />
        ))}
      </Row>

      <Title level={5} style={{ marginBottom: 12 }}>Books &amp; Reports</Title>
      <Row gutter={[16, 16]}>
        {QUICK_LINKS.map((l) => (
          <Col xs={24} sm={12} lg={8} key={l.title}>
            <Card hoverable onClick={() => navigate(l.route)} style={{ borderRadius: 12, border: `2px solid ${l.color}22`, cursor: 'pointer' }} bodyStyle={{ padding: 18 }}>
              <Space align="start">
                {l.icon}
                <div>
                  <Text strong style={{ color: l.color, fontSize: 15 }}>{l.title}</Text>
                  <div><Text type="secondary" style={{ fontSize: 12 }}>{l.desc}</Text></div>
                </div>
              </Space>
            </Card>
          </Col>
        ))}
      </Row>

      <PageTour steps={tourSteps} />
    </div>
  );
}
