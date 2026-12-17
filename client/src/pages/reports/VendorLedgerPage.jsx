/**
 * Vendor Ledger — a per-supplier/karigar running purchase history.
 * Previously missing entirely: Chart of Accounts only had one pooled
 * "Supplier Payable" account (everyone mixed together), and Purchase
 * Reports only had a per-supplier OUTSTANDING total, not a transaction
 * list. Suppliers and Karigars share the same tbl_vendor_master table
 * (Vendor_Type differentiates them) and the same tbl_purchase_header
 * relationship, so one page covers both "Supplier Ledger" and "Karigar
 * Ledger" from the Missing Feature Report — the data model is already
 * unified, splitting the UI in two would be artificial.
 */
import React, { useState } from 'react';
import { Card, Select, Table, Row, Space, Typography, Tag, Button, message } from 'antd';
import { DownloadOutlined, BookOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { karigarApi, reportsApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

const exportCSV = (data, filename) => {
  if (!data?.length) { message.warning('No data.'); return; }
  const csv = [Object.keys(data[0]).join(','), ...data.map((r) => Object.values(r).map((v) => `"${v ?? ''}"`).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `${filename}_${dayjs().format('YYYYMMDD')}.csv`;
  a.click();
};

export default function VendorLedgerPage() {
  const [vendorId, setVendorId] = useState(null);

  const { data: vendors } = useQuery({
    queryKey: ['vendors-for-ledger'],
    queryFn: () => karigarApi.getVendors().then((r) => r.data.data || []),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['vendor-ledger', vendorId],
    queryFn: () => reportsApi.supplierLedger(vendorId).then((r) => r.data.data),
    enabled: !!vendorId,
  });

  const totals = data?.totals || {};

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
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Vendor Ledger</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Per-supplier / karigar purchase history and running balance</Text>
          </div>
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 16, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <Select
          showSearch size="large" placeholder="Search supplier / karigar by name..."
          style={{ width: 340 }}
          value={vendorId} onChange={setVendorId}
          filterOption={(input, option) => (option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
          options={(vendors || []).map((v) => ({ value: v.Vendor_ID, label: `${v.Vendor_Name} (${v.Vendor_Type})` }))}
        />
      </Card>

      {vendorId && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
            <KPICard title="Purchases" value={totals.total_purchases || 0} color="#3FC6E8" span={{ xs: 12, md: 6 }} animDelay={0} />
            <KPICard title="Total Value" value={totals.total_value || 0} formatter={formatCurrency} color="#1890ff" span={{ xs: 12, md: 6 }} animDelay={40} />
            <KPICard title="Paid" value={totals.total_paid || 0} formatter={formatCurrency} color="#52c41a" span={{ xs: 12, md: 6 }} animDelay={80} />
            <KPICard title="Outstanding" value={totals.total_outstanding || 0} formatter={formatCurrency} color={totals.total_outstanding > 0 ? '#ff4d4f' : '#3FC6E8'} span={{ xs: 12, md: 6 }} animDelay={120} />
          </Row>

          <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}
            title={data?.supplier?.Vendor_Name}
            extra={<Button size="small" icon={<DownloadOutlined />} onClick={() => exportCSV(data?.purchases, 'vendor_ledger')}>CSV</Button>}
          >
            <Table
              bordered
              size="middle"
              loading={isLoading}
              dataSource={data?.purchases || []}
              rowKey="Purchase_ID"
              pagination={{ pageSize: 20 }}
              columns={[
                { title: 'Purchase No.', dataIndex: 'Purchase_Number', render: (v) => <Text code>{v}</Text> },
                { title: 'Date', dataIndex: 'Purchase_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
                { title: 'Type', dataIndex: 'Purchase_Type' },
                { title: 'Amount', dataIndex: 'Total_Amount', render: (v) => formatCurrency(v) },
                { title: 'Paid', dataIndex: 'Amount_Paid', render: (v) => formatCurrency(v) },
                { title: 'Balance', dataIndex: 'Balance_Amount', render: (v) => parseFloat(v || 0) > 0 ? <Text type="danger">{formatCurrency(v)}</Text> : <Text type="secondary">-</Text> },
                { title: 'Status', dataIndex: 'Payment_Status', render: (v) => <Tag color={v === 'Paid' ? 'green' : v === 'Partial' ? 'orange' : 'red'}>{v}</Tag> },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}
