/**
 * Ledger — one account's full transaction history with a running balance,
 * straight off tbl_accounting_entries via GET /accounting/ledger/:accountId
 * (see server/src/routes/accounting.js). Deep-linkable with ?accountId= so
 * Chart of Accounts can jump straight here for a given ledger.
 */
import React, { useState, useRef } from 'react';
import { Card, Select, DatePicker, Table, Typography, Space, Tag, Button, Row, Col } from 'antd';
import { BookOutlined, DownloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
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

export default function LedgerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [dateRange, setDateRange] = useState(null);
  const pickerRef = useRef(null);
  const accountId = searchParams.get('accountId') || null;

  const { data: accounts } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => accountingApi.getChartOfAccounts().then((r) => r.data.data || []),
  });

  const { data: ledger, isLoading } = useQuery({
    queryKey: ['ledger', accountId, dateRange?.[0]?.format('YYYY-MM-DD'), dateRange?.[1]?.format('YYYY-MM-DD')],
    queryFn: () => accountingApi.getLedger(accountId, {
      from: dateRange?.[0]?.format('YYYY-MM-DD'), to: dateRange?.[1]?.format('YYYY-MM-DD'),
    }).then((r) => r.data.data),
    enabled: !!accountId,
  });

  const columns = [
    { title: 'Date', dataIndex: 'Entry_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Voucher No.', dataIndex: 'Journal_Number', render: (v) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Type', dataIndex: 'Source_Type', render: (v) => <Tag>{v}</Tag> },
    { title: 'Reference', dataIndex: 'Reference' },
    { title: 'Narration', dataIndex: 'Narration' },
    { title: 'Debit', dataIndex: 'Amount', render: (v, r) => r.Entry_Type === 'Dr' ? <Text style={{ color: '#52c41a', fontWeight: 600 }}>{formatCurrency(v)}</Text> : '-' },
    { title: 'Credit', dataIndex: 'Amount', render: (v, r) => r.Entry_Type === 'Cr' ? <Text style={{ color: '#ff4d4f', fontWeight: 600 }}>{formatCurrency(v)}</Text> : '-' },
    { title: 'Running Balance', dataIndex: 'Running_Balance', render: (v) => <Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(v)}</Text> },
  ];

  const tourSteps = [
    { title: '1. Pick an Account', description: 'Choose any ledger from the Chart of Accounts — every posted transaction against it, with a running balance, shows below.', target: () => pickerRef.current },
    { title: '2. Opening Balance is Real', description: 'The opening balance shown already accounts for everything before your selected date range — narrow the range and it stays correct.' },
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
            <BookOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Ledger</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Any account's full transaction history, with a running balance</Text>
          </div>
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12, marginBottom: 16 }} bodyStyle={{ padding: '14px 16px' }}>
        <div ref={pickerRef}>
          <Space wrap>
            <Select
              showSearch size="large" style={{ width: 320 }} placeholder="Select a ledger account"
              value={accountId ? parseInt(accountId) : undefined}
              optionFilterProp="label"
              options={(accounts || []).map((a) => ({ value: a.Account_ID, label: `${a.Account_Code} — ${a.Account_Name}` }))}
              onChange={(v) => setSearchParams({ accountId: v })}
            />
            <RangePicker size="large" value={dateRange} onChange={setDateRange} format="DD-MMM-YYYY" allowClear
              presets={[{ label: 'This Month', value: [dayjs().startOf('month'), dayjs()] }, { label: 'This Year', value: [dayjs().startOf('year'), dayjs()] }]} />
            <Button size="large" icon={<DownloadOutlined />} onClick={() => exportCSV(ledger?.entries, 'ledger')} disabled={!ledger?.entries?.length}>CSV</Button>
          </Space>
        </div>
      </Card>

      {accountId && ledger && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <KPICard title="Opening Balance" value={ledger.openingBalance} formatter={formatCurrency} icon={<BookOutlined />} color="#1890ff" span={{ xs: 12, sm: 8 }} animDelay={0} />
            <KPICard title="Closing Balance" value={ledger.closingBalance} formatter={formatCurrency} icon={<BookOutlined />} color="#3FC6E8" span={{ xs: 12, sm: 8 }} animDelay={40} />
            <KPICard title="Entries" value={ledger.entries.length} icon={<BookOutlined />} color="#722ed1" span={{ xs: 24, sm: 8 }} animDelay={80} />
          </Row>
          <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
            <Table
              bordered size="middle" columns={columns} dataSource={ledger.entries} loading={isLoading}
              rowKey={(r, i) => i} pagination={{ pageSize: 25 }} scroll={{ x: 'max-content' }}
            />
          </Card>
        </>
      )}
      {!accountId && <Text type="secondary">Select an account above to view its ledger.</Text>}

      <PageTour steps={tourSteps} />
    </div>
  );
}
