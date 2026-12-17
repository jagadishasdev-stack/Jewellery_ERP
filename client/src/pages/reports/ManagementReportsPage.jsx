/**
 * Management Reports — Dashboard Analytics | Branch | Employee | Targets
 */
import React, { useState, useRef } from 'react';
import {
  Row, Col, Card, Typography, DatePicker, Button, Space, Tag, Tabs,
  Table, Statistic, Progress, Alert, Divider, Modal, Form, InputNumber, message,
} from 'antd';
import {
  DashboardOutlined, BranchesOutlined, UserOutlined,
  RiseOutlined, TrophyOutlined, BarChartOutlined, EditOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { reportsApi, tenantApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

// Target achievement bar with color coding
const TargetBar = ({ achieved, target, label }) => {
  const pct = target > 0 ? Math.min(100, Math.round((achieved / target) * 100)) : 0;
  const color = pct >= 100 ? '#52c41a' : pct >= 70 ? '#fa8c16' : '#ff4d4f';
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 12 }}>
        <Text strong>{label}</Text>
        <Text style={{ color }}>{pct}% — {formatCurrency(achieved)} / {formatCurrency(target)}</Text>
      </div>
      <Progress percent={pct} strokeColor={color} showInfo={false} size="small" />
    </div>
  );
};

export default function ManagementReportsPage() {
  const [dateRange, setDateRange] = useState([dayjs().startOf('month'), dayjs()]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [targetsModalOpen, setTargetsModalOpen] = useState(false);
  const [targetsForm] = Form.useForm();
  const qc = useQueryClient();

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const dateRangeRef = useRef(null);
  const tabsRef = useRef(null);
  const tourSteps = [
    { title: '1. Choose Period', description: 'Pick the period for these MIS reports — presets for This Month, Last Month and This Year are one click away.', target: () => dateRangeRef.current },
    { title: '2. The 4 MIS Views', description: 'Dashboard Analytics: KPI cards plus Target vs Achievement at a glance — check this first thing each morning. Branch Analytics: compare revenue across branches. Employee Analytics: compare counter/operator performance. Sales Targets: track progress toward the monthly sales and collection targets set by the owner.', target: () => tabsRef.current },
    { title: '3. Setting Targets', description: 'Monthly sales and collection targets — click "Edit Targets" on the Sales Targets tab to set your own.' },
  ];

  const fromDate = dateRange[0].format('YYYY-MM-DD');
  const toDate = dateRange[1].format('YYYY-MM-DD');

  const { data: salesSummary } = useQuery({
    queryKey: ['mgmt-sales', fromDate, toDate],
    queryFn: () => reportsApi.salesSummary({ fromDate, toDate }).then(r => r.data.data),
  });
  const { data: inventory } = useQuery({
    queryKey: ['mgmt-inventory'],
    queryFn: () => reportsApi.inventoryValue().then(r => r.data.data),
  });
  const { data: counterData } = useQuery({
    queryKey: ['mgmt-counter', fromDate, toDate],
    queryFn: () => reportsApi.counterSummary({ fromDate, toDate }).then(r => r.data.data),
    enabled: activeTab === 'dashboard' || activeTab === 'branch' || activeTab === 'employee',
  });
  const { data: branchData } = useQuery({
    queryKey: ['mgmt-branch', fromDate, toDate],
    queryFn: () => reportsApi.branchWiseSales({ fromDate, toDate }).then(r => r.data.data || []),
    enabled: activeTab === 'branch',
  });
  // Was hardcoded ("Mock targets for now — in production these come from
  // a settings table") with a UI message claiming they were configurable
  // in an Admin → Settings page that never existed. Real, per-tenant,
  // editable via the button next to the Sales Targets tab below.
  const { data: tenantSettings } = useQuery({
    queryKey: ['tenant-settings-targets'],
    queryFn: () => tenantApi.getSettings().then((r) => r.data.data),
  });
  const saveTargetsMutation = useMutation({
    mutationFn: (data) => tenantApi.updateSettings(data),
    onSuccess: () => {
      message.success('Targets updated.');
      qc.invalidateQueries({ queryKey: ['tenant-settings-targets'] });
      setTargetsModalOpen(false);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to update targets.'),
  });

  const s = salesSummary?.summary || {};
  const inv = inventory?.overall || {};

  const monthTarget = parseFloat(tenantSettings?.Monthly_Sales_Target || 0);
  const collectionTarget = parseFloat(tenantSettings?.Monthly_Collection_Target || 0);
  const achieved = parseFloat(s.total_revenue || 0);
  const collected = parseFloat(s.total_collected || 0);

  const branchCols = [
    { title: 'Branch', dataIndex: 'branch_name', render: v => <Text strong><BranchesOutlined /> {v}</Text> },
    { title: 'Bills', dataIndex: 'total_bills', render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Revenue', dataIndex: 'total_revenue', render: v => <Text strong style={{ color: '#52c41a' }}>{formatCurrency(v)}</Text> },
    { title: 'GST', dataIndex: 'total_gst', render: v => formatCurrency(v || 0) },
    {
      title: 'Target %', render: (_, r) => {
        const pct = Math.min(100, Math.round((parseFloat(r.total_revenue || 0) / (monthTarget / Math.max(1, (branchData || []).length))) * 100));
        return <Progress percent={pct} size="small" strokeColor={pct >= 100 ? '#52c41a' : '#fa8c16'} />;
      }
    },
  ];

  const employeeCols = [
    { title: 'Operator', dataIndex: 'operator', render: v => <Text strong><UserOutlined /> {v || 'N/A'}</Text> },
    { title: 'Counter', dataIndex: 'counter' },
    { title: 'Bills', dataIndex: 'total_bills', render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Revenue', dataIndex: 'total_revenue', render: v => <Text strong style={{ color: '#52c41a' }}>{formatCurrency(v)}</Text> },
    { title: 'Avg Bill', render: (_, r) => formatCurrency(r.total_bills > 0 ? parseFloat(r.total_revenue || 0) / parseInt(r.total_bills) : 0) },
    {
      title: 'Performance', render: (_, r) => {
        const all = (counterData?.counterStats || []);
        const maxRev = Math.max(...all.map(c => parseFloat(c.total_revenue || 0)), 1);
        const pct = Math.round((parseFloat(r.total_revenue || 0) / maxRev) * 100);
        return <Progress percent={pct} size="small" strokeColor={pct >= 80 ? '#52c41a' : pct >= 50 ? '#fa8c16' : '#ff4d4f'} />;
      }
    },
  ];

  const tabItems = [
    {
      key: 'dashboard', label: <span><DashboardOutlined /> Dashboard Analytics</span>,
      children: (
        <>
          {/* KPI Cards */}
          <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
            {[
              { title: 'Period Revenue', value: parseFloat(s.total_revenue || 0), color: '#3FC6E8', fmt: formatCurrency },
              { title: 'Bills Issued', value: parseInt(s.total_bills || 0), color: '#1890ff' },
              { title: 'GST Collected', value: parseFloat(s.total_gst || 0), color: '#722ed1', fmt: formatCurrency },
              { title: 'Avg Bill Value', value: parseInt(s.total_bills || 0) > 0 ? parseFloat(s.total_revenue || 0) / parseInt(s.total_bills) : 0, color: '#fa8c16', fmt: formatCurrency },
              { title: 'Stock Value (MRP)', value: parseFloat(inv.total_mrp || 0), color: '#52c41a', fmt: formatCurrency },
              { title: 'Total Pieces', value: parseInt(inv.total_pieces || 0), color: '#13c2c2' },
            ].map((c, i) => (
              <KPICard key={i} title={c.title} value={c.value} formatter={c.fmt} color={c.color}
                span={{ xs: 12, sm: 8, lg: 4 }} animDelay={i * 40} />
            ))}
          </Row>

          <Row gutter={[14, 14]}>
            {/* Target Achievement */}
            <Col xs={24} md={10}>
              <Card className="dash-panel-enter erp-card-elevated" title={<span><TrophyOutlined /> Target vs Achievement</span>} style={{ borderRadius: 12 }}
                extra={<Button size="small" icon={<EditOutlined />} onClick={() => { targetsForm.setFieldsValue({ Monthly_Sales_Target: monthTarget || undefined, Monthly_Collection_Target: collectionTarget || undefined }); setTargetsModalOpen(true); }}>Edit Targets</Button>}>
                {monthTarget > 0 || collectionTarget > 0 ? (
                  <>
                    <TargetBar label="Sales Revenue" achieved={achieved} target={monthTarget} />
                    <TargetBar label="Cash Collection" achieved={collected} target={collectionTarget} />
                  </>
                ) : (
                  <Alert message="No targets set yet — click Edit Targets to set your monthly sales and collection goals." type="info" showIcon style={{ fontSize: 11 }} />
                )}
              </Card>
            </Col>

            {/* Payment Mode Breakdown */}
            <Col xs={24} md={14}>
              <Card className="dash-panel-enter erp-card-elevated" title="Revenue by Payment Mode" bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
                <Table
            bordered scroll={{ x: "max-content" }}
                  columns={[
                    { title: 'Mode', dataIndex: 'Payment_Mode', render: v => <Tag color="blue">{v || 'Other'}</Tag> },
                    { title: 'Bills', dataIndex: 'count', width: 70 },
                    { title: 'Amount', dataIndex: 'amount', render: v => <Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(v)}</Text> },
                    {
                      title: '% Share', render: (_, r) => {
                        const total = parseFloat(s.total_revenue || 1);
                        return <Progress percent={Math.round((parseFloat(r.amount || 0) / total) * 100)} size="small" strokeColor="#3FC6E8" />;
                      }
                    },
                  ]}
                  dataSource={salesSummary?.byPaymentMode || []} rowKey="Payment_Mode" size="middle" pagination={false} />
              </Card>
            </Col>
          </Row>

          {/* Daily trend */}
          <Card className="dash-panel-enter erp-card-elevated" title="Daily Revenue Trend" bodyStyle={{ padding: 0 }} style={{ borderRadius: 12, marginTop: 16 }}>
            <Table
            bordered scroll={{ x: "max-content" }}
              columns={[
                { title: 'Date', dataIndex: 'date', render: v => dayjs(v).format('ddd, DD-MMM') },
                { title: 'Bills', dataIndex: 'bills', width: 70 },
                { title: 'Revenue', dataIndex: 'revenue', render: v => formatCurrency(v) },
                {
                  title: 'Trend', render: (_, r) => {
                    const max = Math.max(...(salesSummary?.dailyBreakdown || []).map(d => parseFloat(d.revenue || 0)), 1);
                    const pct = Math.round((parseFloat(r.revenue || 0) / max) * 100);
                    return <Progress percent={pct} strokeColor="#3FC6E8" showInfo={false} size="small" />;
                  }
                },
              ]}
              dataSource={salesSummary?.dailyBreakdown || []} rowKey="date" size="middle" pagination={{ pageSize: 10 }} />
          </Card>
        </>
      ),
    },
    {
      key: 'branch', label: <span><BranchesOutlined /> Branch Analytics</span>,
      children: (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
            <Col xs={24} md={8}>
              <Card className="dash-panel-enter erp-card-elevated" title="Branch Performance Summary" style={{ borderRadius: 12 }}>
                <Statistic title="Total Branches Active" value={(branchData || []).length} valueStyle={{ color: '#3FC6E8', fontWeight: 700 }} />
                <Statistic title="Combined Revenue" value={parseFloat(s.total_revenue || 0)} formatter={v => formatCurrency(v)} valueStyle={{ color: '#52c41a', fontWeight: 700 }} style={{ marginTop: 12 }} />
              </Card>
            </Col>
            <Col xs={24} md={16}>
              <Card className="dash-panel-enter erp-card-elevated" title="Branch Wise Sales" bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
                <Table
            bordered scroll={{ x: "max-content" }} columns={branchCols} dataSource={branchData || []} rowKey="branch_name" size="middle" pagination={false} />
              </Card>
            </Col>
          </Row>
        </>
      ),
    },
    {
      key: 'employee', label: <span><UserOutlined /> Employee Analytics</span>,
      children: (
        <Card className="dash-panel-enter erp-card-elevated" title="Employee / Operator Performance" bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
          <Table
            bordered scroll={{ x: "max-content" }} columns={employeeCols} dataSource={counterData?.counterStats || []} rowKey="counter" size="middle" pagination={{ pageSize: 20 }} />
        </Card>
      ),
    },
    {
      key: 'targets', label: <span><RiseOutlined /> Sales Targets</span>,
      children: (
        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <Card className="dash-panel-enter erp-card-elevated" title={<span><TrophyOutlined /> Monthly Sales Target</span>} style={{ borderRadius: 12 }}
              extra={<Button size="small" icon={<EditOutlined />} onClick={() => { targetsForm.setFieldsValue({ Monthly_Sales_Target: monthTarget || undefined, Monthly_Collection_Target: collectionTarget || undefined }); setTargetsModalOpen(true); }}>Edit Targets</Button>}>
              <TargetBar label="Total Sales Revenue" achieved={parseFloat(s.total_revenue || 0)} target={monthTarget} />
              <TargetBar label="Cash Collection" achieved={parseFloat(s.total_collected || 0)} target={collectionTarget} />
              <TargetBar label="GST Target" achieved={parseFloat(s.total_gst || 0)} target={monthTarget * 0.03} />
              <Divider style={{ margin: '10px 0' }} />
              <div style={{ fontSize: 12, color: '#888' }}>
                Period: {dateRange[0].format('DD-MMM-YYYY')} to {dateRange[1].format('DD-MMM-YYYY')}
              </div>
            </Card>
          </Col>
          <Col xs={24} md={12}>
            <Card className="dash-panel-enter erp-card-elevated" title="Counter Wise Target" bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
              <Table
            bordered scroll={{ x: "max-content" }}
                columns={[
                  { title: 'Counter', dataIndex: 'counter', render: v => <Text strong>{v}</Text> },
                  { title: 'Achieved', dataIndex: 'total_revenue', render: v => formatCurrency(v) },
                  {
                    title: 'Target Achievement', render: (_, r) => {
                      const perCounter = monthTarget / Math.max(1, (counterData?.counterStats || []).length);
                      const pct = Math.min(100, Math.round((parseFloat(r.total_revenue || 0) / perCounter) * 100));
                      return <Progress percent={pct} size="small" strokeColor={pct >= 100 ? '#52c41a' : pct >= 70 ? '#fa8c16' : '#ff4d4f'} />;
                    }
                  },
                ]}
                dataSource={counterData?.counterStats || []} rowKey="counter" size="middle" pagination={false} />
            </Card>
          </Col>
        </Row>
      ),
    },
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
            <DashboardOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Management Reports & Analytics</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>KPIs, target tracking, branch and employee performance</Text>
          </div>
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 20, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <div ref={dateRangeRef}>
        <Space>
          <RangePicker size="large" value={dateRange} onChange={d => d && setDateRange(d)} format="DD-MMM-YYYY"
            presets={[
              { label: 'This Month', value: [dayjs().startOf('month'), dayjs()] },
              { label: 'Last Month', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
              { label: 'This Year', value: [dayjs().startOf('year'), dayjs()] },
            ]} />
          <Button size="large" icon={<BarChartOutlined />} onClick={() => window.print()}>Print Report</Button>
        </Space>
        </div>
      </Card>
      <div ref={tabsRef}>
      <Tabs activeKey={activeTab} onChange={setActiveTab} type="card" size="large" items={tabItems} />
      </div>

      <Modal title="Edit Sales Targets" open={targetsModalOpen} onCancel={() => setTargetsModalOpen(false)} footer={null} destroyOnClose>
        <Form form={targetsForm} layout="vertical" onFinish={(v) => saveTargetsMutation.mutate(v)}>
          <Form.Item name="Monthly_Sales_Target" label="Monthly Sales Target (₹)" rules={[{ required: true, message: 'Required' }]}>
            <InputNumber style={{ width: '100%' }} min={0} step={10000} />
          </Form.Item>
          <Form.Item name="Monthly_Collection_Target" label="Monthly Collection Target (₹)" rules={[{ required: true, message: 'Required' }]}>
            <InputNumber style={{ width: '100%' }} min={0} step={10000} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saveTargetsMutation.isPending}
            style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
            Save Targets
          </Button>
        </Form>
      </Modal>

      <PageTour steps={tourSteps} />
    </div>
  );
}
