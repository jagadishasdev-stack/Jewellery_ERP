/**
 * Profit & Loss — Income vs Expenses for a period, off GET /accounting/
 * profit-loss. Same previously-orphaned backend as Cash Book/Bank Book —
 * see CashBookPage.jsx's header comment.
 */
import React, { useState } from 'react';
import { Table, DatePicker, Typography, Space, Tag, Row, Col, Card, Alert } from 'antd';
import { LineChartOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { accountingApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

export default function ProfitLossPage() {
  const [range, setRange] = useState(null); // null = server's own default financial-year window

  const { data, isLoading } = useQuery({
    queryKey: ['profit-loss', range?.[0]?.format('YYYY-MM-DD'), range?.[1]?.format('YYYY-MM-DD')],
    queryFn: () => accountingApi.getProfitLoss(range ? { from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD') } : {}).then((r) => r.data.data),
  });

  const cols = (label) => [
    { title: label, dataIndex: 'Account_Name' },
    { title: 'Amount', dataIndex: 'Amount', align: 'right', render: (v) => formatCurrency(v) },
  ];

  const tourSteps = [
    { title: '1. Income vs Expenses', description: 'Every Income and Expense ledger with real activity in the period — computed straight from the same journal engine every other report reads, so it can never drift from what was actually posted (including Cost of Goods Sold on every sale).' },
    { title: '2. Net Profit', description: 'Income total minus Expense total — this is the actual bottom line for the period.' },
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
            <LineChartOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Profit & Loss</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Income vs Expenses for a period</Text>
          </div>
        </Space>
        <RangePicker size="large" value={range} onChange={(v) => setRange(v)} format="DD-MMM-YYYY" placeholder={['Financial Year Start', 'Today']} />
      </div>

      {data && (
        <Row gutter={[16, 16]} style={{ marginBottom: 14 }}>
          <KPICard title="Total Income" value={data.totalIncome} formatter={formatCurrency} icon={<LineChartOutlined />} color="#52c41a" span={{ xs: 24, md: 8 }} animDelay={0} />
          <KPICard title="Total Expenses" value={data.totalExpense} formatter={formatCurrency} icon={<LineChartOutlined />} color="#ff4d4f" span={{ xs: 24, md: 8 }} animDelay={40} />
          <KPICard
            title={data.netProfit >= 0 ? 'Net Profit' : 'Net Loss'} value={Math.abs(data.netProfit)} formatter={formatCurrency}
            icon={<LineChartOutlined />} color={data.netProfit >= 0 ? '#3FC6E8' : '#ff4d4f'} span={{ xs: 24, md: 8 }} animDelay={80}
          />
        </Row>
      )}

      {data && <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>{dayjs(data.from).format('DD-MMM-YYYY')} to {dayjs(data.to).format('DD-MMM-YYYY')}</Text>}

      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <Card className="dash-panel-enter erp-card-elevated" title={<Tag color="green">Income</Tag>} bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
            <Table bordered size="middle" columns={cols('Account')} dataSource={data?.income || []} loading={isLoading} rowKey="Account_Name" pagination={false} />
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card className="dash-panel-enter erp-card-elevated" title={<Tag color="red">Expenses</Tag>} bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
            <Table bordered size="middle" columns={cols('Account')} dataSource={data?.expenses || []} loading={isLoading} rowKey="Account_Name" pagination={false} />
          </Card>
        </Col>
      </Row>

      {data && !data.income?.length && !data.expenses?.length && (
        <Alert style={{ marginTop: 16 }} type="info" showIcon message="No income or expense activity in this period." />
      )}

      <PageTour steps={tourSteps} />
    </div>
  );
}
