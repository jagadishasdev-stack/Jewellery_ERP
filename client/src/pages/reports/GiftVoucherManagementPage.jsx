/**
 * Gift Voucher Management — the issuing flow (Purchase Hub → Gift Voucher
 * Bill) and the redemption flow (POS checkout) both existed and worked,
 * but there was no page anywhere to just LOOK at what's been issued —
 * how many vouchers are outstanding, what they're worth, who holds them.
 * GET /day-close/vouchers already returned exactly this; nothing called it.
 */
import React, { useState } from 'react';
import { Table, Card, Typography, Tag, Space, Input, Row, Col, Empty } from 'antd';
import { GiftOutlined, SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { dayCloseApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

export default function GiftVoucherManagementPage() {
  const [searchText, setSearchText] = useState('');

  const { data: vouchers, isLoading } = useQuery({
    queryKey: ['gift-vouchers-list'],
    queryFn: () => dayCloseApi.getVouchers().then((r) => r.data.data || []),
  });

  const filtered = (vouchers || []).filter((v) =>
    !searchText ||
    v.Voucher_Code?.toLowerCase().includes(searchText.toLowerCase()) ||
    v.Customer_Name?.toLowerCase().includes(searchText.toLowerCase()) ||
    v.Mobile_1?.includes(searchText)
  );

  const totalIssued = (vouchers || []).reduce((s, v) => s + parseFloat(v.Voucher_Value || 0), 0);
  const totalOutstanding = (vouchers || []).filter((v) => v.Status === 'Active').reduce((s, v) => s + parseFloat(v.Balance_Amount || 0), 0);
  const activeCount = (vouchers || []).filter((v) => v.Status === 'Active').length;

  const statusColor = { Active: 'green', Used: 'blue', Expired: 'red', Cancelled: 'default' };

  const columns = [
    { title: 'Voucher Code', dataIndex: 'Voucher_Code', render: (v) => <Text code strong>{v}</Text> },
    { title: 'Issued To', dataIndex: 'Customer_Name', render: (v, r) => v ? <div>{v}<br /><Text type="secondary" style={{ fontSize: 11 }}>{r.Mobile_1}</Text></div> : <Text type="secondary">Unlinked</Text> },
    { title: 'Issue Date', dataIndex: 'Issue_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Expiry', dataIndex: 'Expiry_Date', render: (v) => v ? dayjs(v).format('DD-MMM-YYYY') : <Text type="secondary">No expiry</Text> },
    { title: 'Value', dataIndex: 'Voucher_Value', render: (v) => formatCurrency(v) },
    { title: 'Used', dataIndex: 'Used_Amount', render: (v) => formatCurrency(v) },
    { title: 'Balance', dataIndex: 'Balance_Amount', render: (v) => <Text strong style={{ color: parseFloat(v) > 0 ? '#52c41a' : undefined }}>{formatCurrency(v)}</Text> },
    { title: 'Status', dataIndex: 'Status', render: (v) => <Tag color={statusColor[v] || 'default'}>{v}</Tag> },
  ];

  const tableRef = React.useRef(null);
  const tourSteps = [
    { title: '1. Gift Vouchers', description: 'Every voucher ever issued (from Purchase Hub → Gift Voucher Bill) — code, who holds it, and how much of it is still spendable.', target: () => tableRef.current },
    { title: '2. Outstanding Liability', description: 'The Active total is real money the business owes in unspent vouchers — worth checking periodically.' },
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
            <GiftOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Gift Vouchers</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Issued vouchers, redemptions, and outstanding liability</Text>
          </div>
        </Space>
        <Input size="large" prefix={<SearchOutlined />} placeholder="Search by code, name, or mobile" value={searchText}
          onChange={(e) => setSearchText(e.target.value)} style={{ width: 300, background: 'rgba(255,255,255,0.95)', borderRadius: 8 }} allowClear />
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        {[
          { title: 'Active Vouchers', value: activeCount, color: '#52c41a' },
          { title: 'Total Ever Issued', value: totalIssued, formatter: formatCurrency, color: '#3FC6E8' },
          { title: 'Outstanding Liability', value: totalOutstanding, formatter: formatCurrency, color: '#eb2f96' },
        ].map((s, i) => (
          <KPICard key={i} title={s.title} value={s.value} formatter={s.formatter} color={s.color}
            span={{ xs: 12, md: 8 }} animDelay={i * 40} />
        ))}
      </Row>

      <div ref={tableRef}>
        <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
          <Table
            bordered
            scroll={{ x: 'max-content' }}
            columns={columns}
            dataSource={filtered}
            loading={isLoading}
            rowKey="Voucher_ID"
            size="middle"
            pagination={{ pageSize: 20 }}
            locale={{ emptyText: <Empty description="No gift vouchers issued yet." /> }}
          />
        </Card>
      </div>

      <PageTour steps={tourSteps} />
    </div>
  );
}
