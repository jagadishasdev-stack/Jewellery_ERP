/**
 * Balance Sheet — Assets vs Liabilities + Capital as of a date, off
 * GET /accounting/balance-sheet. Same previously-orphaned backend as
 * Cash Book/Bank Book/P&L — see CashBookPage.jsx's header comment. This
 * is the REAL, ledger-based balance sheet (sums Dr/Cr per account from
 * tbl_accounting_entries) — not the separate, weaker /reports/financial
 * implementation the older Financial Reports page uses.
 */
import React, { useState } from 'react';
import { Table, DatePicker, Typography, Space, Tag, Row, Col, Card, Alert } from 'antd';
import { AuditOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { accountingApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

export default function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(dayjs());

  const { data, isLoading } = useQuery({
    queryKey: ['balance-sheet', asOf.format('YYYY-MM-DD')],
    queryFn: () => accountingApi.getBalanceSheet({ asOf: asOf.format('YYYY-MM-DD') }).then((r) => r.data.data),
  });

  const cols = [
    { title: 'Account', dataIndex: 'Account_Name' },
    { title: 'Amount', dataIndex: 'Amount', align: 'right', render: (v) => formatCurrency(v) },
  ];

  const tourSteps = [
    { title: '1. As-of Date', description: 'Balance Sheet is a snapshot — everything posted up to (and including) this date.' },
    { title: '2. Assets = Liabilities + Capital', description: 'That equality is the actual proof the books balance. Current Period Profit/Loss rolls into Capital automatically until a real financial-year-end close exists.' },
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
            <AuditOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Balance Sheet</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Assets vs Liabilities + Capital, as of a chosen date</Text>
          </div>
        </Space>
        <DatePicker size="large" value={asOf} onChange={(d) => d && setAsOf(d)} format="DD-MMM-YYYY" />
      </div>

      {data && !data.isBalanced && (
        <Alert
          type="error" showIcon style={{ marginBottom: 12 }}
          message="Balance Sheet does NOT balance"
          description={`Assets ${formatCurrency(data.totalAssets)} vs Liabilities + Capital ${formatCurrency(data.totalLiabilities + data.totalCapital)} — this should never happen since every posted journal is balance-checked before it's written. Please report this.`}
        />
      )}

      <Row gutter={[16, 16]} style={{ marginBottom: 14 }}>
        <KPICard title="Total Assets" value={data?.totalAssets || 0} formatter={formatCurrency} icon={<AuditOutlined />} color="#1890ff" span={{ xs: 24, md: 8 }} animDelay={0} />
        <KPICard title="Total Liabilities" value={data?.totalLiabilities || 0} formatter={formatCurrency} icon={<AuditOutlined />} color="#ff4d4f" span={{ xs: 24, md: 8 }} animDelay={40} />
        <KPICard
          title="Total Capital" value={data?.totalCapital || 0} formatter={formatCurrency} icon={<AuditOutlined />} color="#722ed1"
          span={{ xs: 24, md: 8 }} animDelay={80}
          secondary={data?.isBalanced ? 'Balanced' : undefined}
        />
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <Card className="dash-panel-enter erp-card-elevated" title={<Tag color="blue">Assets</Tag>} bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
            <Table bordered size="middle" columns={cols} dataSource={data?.Assets || []} loading={isLoading} rowKey="Account_Name" pagination={false} />
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            <Card className="erp-card-elevated" style={{ borderRadius: 12, border: '1px solid var(--ink-300, #d1d5db)' }} title={<Tag color="red">Liabilities</Tag>} bodyStyle={{ padding: 0 }}>
              <Table bordered size="middle" columns={cols} dataSource={data?.Liabilities || []} loading={isLoading} rowKey="Account_Name" pagination={false} />
            </Card>
            <Card className="erp-card-elevated" style={{ borderRadius: 12, border: '1px solid var(--ink-300, #d1d5db)' }} title={<Tag color="purple">Capital</Tag>} bodyStyle={{ padding: 0 }}>
              <Table bordered size="middle" columns={cols} dataSource={data?.Capital || []} loading={isLoading} rowKey="Account_Name" pagination={false} />
            </Card>
          </Space>
        </Col>
      </Row>

      <PageTour steps={tourSteps} />
    </div>
  );
}
