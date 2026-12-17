/**
 * Cash Book — the Cash Account's full ledger with a running balance, off
 * GET /accounting/cash-book. The backend for this has existed since the
 * accounting module was built; this page (and the API wrapper that calls
 * it) never had anywhere to be reached from — found via audit alongside
 * Bank Book/P&L/Balance Sheet, all four in the same state.
 */
import React, { useState } from 'react';
import { Table, DatePicker, Typography, Space, Tag, Button, Card, Row, Col } from 'antd';
import { WalletOutlined, DownloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { accountingApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

const exportCSV = (rows, filename) => {
  if (!rows?.length) return;
  const csv = [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map((v) => `"${v ?? ''}"`).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `${filename}_${dayjs().format('YYYYMMDD')}.csv`;
  a.click();
};

export default function CashBookPage() {
  const [range, setRange] = useState([dayjs().startOf('month'), dayjs()]);

  const { data, isLoading } = useQuery({
    queryKey: ['cash-book', range[0]?.format('YYYY-MM-DD'), range[1]?.format('YYYY-MM-DD')],
    queryFn: () => accountingApi.getCashBook({ from: range[0]?.format('YYYY-MM-DD'), to: range[1]?.format('YYYY-MM-DD') }).then((r) => r.data.data),
  });

  const columns = [
    { title: 'Date', dataIndex: 'Entry_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Voucher #', dataIndex: 'Journal_Number', render: (v) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Type', dataIndex: 'Source_Type', render: (v) => <Tag>{v}</Tag> },
    { title: 'Narration', dataIndex: 'Narration' },
    { title: 'Debit', render: (_, r) => r.Entry_Type === 'Dr' ? formatCurrency(r.Amount) : '-' },
    { title: 'Credit', render: (_, r) => r.Entry_Type === 'Cr' ? formatCurrency(r.Amount) : '-' },
    { title: 'Balance', dataIndex: 'Balance', render: (v) => <Text strong>{formatCurrency(v)}</Text> },
  ];

  const tourSteps = [
    { title: '1. Cash Account, Full History', description: 'Every entry that touched the Cash Account ledger, in date order, with a running balance — exactly like a physical cash book.' },
    { title: '2. Pick a Period', description: 'Defaults to this month — widen the range to see further back.' },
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
            <WalletOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Cash Book</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Cash Account, full history with a running balance</Text>
          </div>
        </Space>
        <Space>
          <RangePicker size="large" value={range} onChange={(v) => v && setRange(v)} format="DD-MMM-YYYY" />
          <Button size="large" icon={<DownloadOutlined />} onClick={() => exportCSV(data?.entries, 'cash_book')} disabled={!data?.entries?.length}>CSV</Button>
        </Space>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 14 }}>
        <KPICard title="Closing Balance" value={data?.closingBalance || 0} formatter={formatCurrency} icon={<WalletOutlined />} color="#52c41a" span={{ xs: 24, md: 8 }} animDelay={0} />
      </Row>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <Table
          bordered size="middle" columns={columns} dataSource={data?.entries || []} loading={isLoading}
          rowKey={(r, i) => i} pagination={{ pageSize: 30 }} scroll={{ x: 'max-content' }}
        />
      </Card>

      <PageTour steps={tourSteps} />
    </div>
  );
}
