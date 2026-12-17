import React, { useState, useRef } from 'react';
import {
  Table, Card, Typography, DatePicker, Button, Space, Tag, Row, Col,
  Descriptions, Modal, message, Select,
} from 'antd';
import { DownloadOutlined, PrinterOutlined, EyeOutlined, ShoppingOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { purchaseApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;
const { Option } = Select;

const exportCSV = (data, filename) => {
  if (!data?.length) { message.warning('No data.'); return; }
  const headers = Object.keys(data[0]).join(',');
  const rows = data.map(r => Object.values(r).map(v => `"${v ?? ''}"`).join(','));
  const blob = new Blob([[headers, ...rows].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filename}_${dayjs().format('YYYYMMDD')}.csv`;
  a.click();
};

export default function PurchaseReportPage() {
  const [dateRange, setDateRange] = useState([dayjs().startOf('month'), dayjs()]);
  const [detailPurchase, setDetailPurchase] = useState(null);
  // 'Old Gold' is the reference-software "Old Metal Purchase" report — a
  // filter on this same register rather than a separate page, since it's
  // the exact same purchase data, just narrowed to one Purchase_Type.
  const [typeFilter, setTypeFilter] = useState(undefined);

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const dateRangeRef = useRef(null);
  const summaryRef = useRef(null);
  const tableRef = useRef(null);
  const tourSteps = [
    { title: '1. Choose Period', description: 'Filter this purchase register by date. Export CSV and Print are right next to the date picker.', target: () => dateRangeRef.current },
    { title: '2. Summary', description: 'Total bills, total purchase value, amount already paid and what is still pending to pay suppliers — all for the selected period.', target: () => summaryRef.current },
    { title: '3. Purchase Register', description: 'Every purchase entry from your suppliers, with payment and approval status. Click the eye icon on any row to open full item-level detail — weight, purity and rate.', target: () => tableRef.current },
  ];

  const { data: purchases, isLoading } = useQuery({
    queryKey: ['purchases-all', typeFilter],
    queryFn: () => purchaseApi.getAll({ limit: 200, purchaseType: typeFilter || undefined }).then(r => r.data.data.items),
  });

  const { data: purchaseDetail } = useQuery({
    queryKey: ['purchase-detail', detailPurchase?.Purchase_ID],
    queryFn: () => purchaseApi.getById(detailPurchase.Purchase_ID).then(r => r.data.data),
    enabled: !!detailPurchase,
  });

  const filtered = (purchases || []).filter(p => {
    const d = dayjs(p.Purchase_Date);
    return d.isAfter(dateRange[0].subtract(1, 'day')) && d.isBefore(dateRange[1].add(1, 'day'));
  });

  const totalAmount = filtered.reduce((s, r) => s + parseFloat(r.Total_Amount || 0), 0);
  const totalPaid = filtered.reduce((s, r) => s + parseFloat(r.Amount_Paid || 0), 0);
  const totalPending = filtered.reduce((s, r) => s + parseFloat(r.Balance_Amount || 0), 0);

  const columns = [
    { title: 'Purchase #', dataIndex: 'Purchase_Number', render: v => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Date', dataIndex: 'Purchase_Date', render: v => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Supplier', dataIndex: 'Supplier_Name_Resolved', render: v => <Text strong>{v || '-'}</Text> },
    { title: 'Supplier Invoice', dataIndex: 'Supplier_Invoice_No', render: v => v || '-' },
    { title: 'Type', dataIndex: 'Purchase_Type', render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Total Amount', dataIndex: 'Total_Amount', render: v => <Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(v)}</Text> },
    { title: 'Amount Paid', dataIndex: 'Amount_Paid', render: v => <Text style={{ color: '#52c41a' }}>{formatCurrency(v)}</Text> },
    { title: 'Balance', dataIndex: 'Balance_Amount', render: v => parseFloat(v) > 0 ? <Tag color="red">{formatCurrency(v)}</Tag> : <Tag color="green">Cleared</Tag> },
    { title: 'Payment', dataIndex: 'Payment_Status', render: v => <Tag color={v === 'Paid' ? 'green' : v === 'Partial' ? 'orange' : 'default'}>{v}</Tag> },
    { title: 'Status', dataIndex: 'Status', render: v => <Tag color={v === 'Approved' ? 'green' : 'default'}>{v}</Tag> },
    { title: '', width: 60, render: (_, r) => <Button size="small" icon={<EyeOutlined />} onClick={() => setDetailPurchase(r)} /> },
  ];

  const detailItemCols = [
    { title: 'Description', dataIndex: 'Item_Description' },
    { title: 'Qty', dataIndex: 'Quantity', width: 60 },
    { title: 'Gross Wt', dataIndex: 'Gross_Weight', render: v => `${parseFloat(v||0).toFixed(3)}g` },
    { title: 'Net Wt', dataIndex: 'Net_Weight', render: v => `${parseFloat(v||0).toFixed(3)}g` },
    { title: 'Purity', dataIndex: 'Purity_Code', render: v => v ? <Tag color="purple">{v}</Tag> : '-' },
    { title: 'Rate', dataIndex: 'Gold_Rate', render: v => v ? `₹${parseFloat(v).toLocaleString('en-IN')}/g` : '-' },
    { title: 'Amount', dataIndex: 'Total_Line_Value', render: v => formatCurrency(v) },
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
            <ShoppingOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Purchase Register</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Every purchase entry, with payment and approval status</Text>
          </div>
        </Space>
        <div ref={dateRangeRef}>
        <Space>
          <RangePicker value={dateRange} onChange={d => d && setDateRange(d)} format="DD-MMM-YYYY" size="large" />
          <Select value={typeFilter} onChange={setTypeFilter} allowClear placeholder="All Types" style={{ width: 170 }} size="large">
            <Option value="Stock">Stock</Option>
            <Option value="Consignment">Consignment</Option>
            <Option value="Old Gold">Old Gold (Old Metal Purchase)</Option>
          </Select>
          <Button size="large" icon={<DownloadOutlined />} onClick={() => exportCSV(filtered, 'purchase_register')} style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}>Export CSV</Button>
          <Button size="large" icon={<PrinterOutlined />} onClick={() => window.print()} style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}>Print</Button>
        </Space>
        </div>
      </div>

      {/* Summary */}
      <Row ref={summaryRef} gutter={[16, 16]} style={{ marginBottom: 16 }}>
        {[
          { title: 'Total Bills', value: filtered.length, color: '#3FC6E8' },
          { title: 'Total Purchase Value', value: totalAmount, formatter: formatCurrency, color: '#1890ff' },
          { title: 'Total Paid', value: totalPaid, formatter: formatCurrency, color: '#52c41a' },
          { title: 'Pending to Pay', value: totalPending, formatter: formatCurrency, color: '#ff4d4f' },
        ].map((s, i) => (
          <KPICard key={i} title={s.title} value={s.value} formatter={s.formatter} color={s.color} span={{ xs: 12, md: 6 }} animDelay={i * 40} />
        ))}
      </Row>

      <div ref={tableRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 10 }} bodyStyle={{ padding: 0 }}>
        <Table bordered columns={columns} dataSource={filtered} loading={isLoading}
          rowKey="Purchase_ID" size="middle" pagination={{ pageSize: 20 }}
          scroll={{ x: 1000 }} />
      </Card>
      </div>

      {/* Purchase Detail Modal */}
      <Modal title={`Purchase Detail — ${detailPurchase?.Purchase_Number}`}
        open={!!detailPurchase} onCancel={() => setDetailPurchase(null)}
        footer={null} width={780}>
        {purchaseDetail && (
          <div>
            <Descriptions size="small" bordered column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Supplier">{purchaseDetail.purchase?.Supplier_Name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Invoice No">{purchaseDetail.purchase?.Supplier_Invoice_No || '-'}</Descriptions.Item>
              <Descriptions.Item label="Date">{dayjs(purchaseDetail.purchase?.Purchase_Date).format('DD-MMM-YYYY')}</Descriptions.Item>
              <Descriptions.Item label="Payment">{purchaseDetail.purchase?.Payment_Mode || '-'}</Descriptions.Item>
              <Descriptions.Item label="Total Amount"><Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(purchaseDetail.purchase?.Total_Amount)}</Text></Descriptions.Item>
              <Descriptions.Item label="Balance"><Text strong style={{ color: '#ff4d4f' }}>{formatCurrency(purchaseDetail.purchase?.Balance_Amount)}</Text></Descriptions.Item>
              <Descriptions.Item label="Notes" span={2}>{purchaseDetail.purchase?.Notes || '-'}</Descriptions.Item>
            </Descriptions>
            <Table
            scroll={{ x: "max-content" }} columns={detailItemCols} dataSource={purchaseDetail.items || []}
              rowKey="Detail_ID" size="small" pagination={false} />
          </div>
        )}
      </Modal>

      <PageTour steps={tourSteps} />
    </div>
  );
}
