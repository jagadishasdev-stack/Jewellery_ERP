/**
 * Sales Reports — Daily | Item Wise | Returns | Counter Wise | Branch Wise
 */
import React, { useState, useMemo, useRef } from 'react';
import {
  Row, Col, Card, Typography, DatePicker, Button, Space, Tag, Tabs,
  Table, Statistic, Select, message, Progress, Divider,
} from 'antd';
import {
  DownloadOutlined, PrinterOutlined, BarChartOutlined, RiseOutlined,
  ShopOutlined, BranchesOutlined, RollbackOutlined, AppstoreOutlined, GoldOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';
import { METAL_TYPE_COLORS } from '../../utils/metalTypes';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;
const { Option } = Select;

const exportCSV = (data, filename) => {
  if (!data?.length) { message.warning('No data to export.'); return; }
  const headers = Object.keys(data[0]).join(',');
  const rows = data.map(r => Object.values(r).map(v => `"${v??''}"`).join(','));
  const csv = [headers, ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url;
  a.download = `${filename}_${dayjs().format('YYYYMMDD')}.csv`; a.click();
  URL.revokeObjectURL(url);
};

// Mini sparkline bar
const TrendBar = ({ current, max, color }) => (
  <Progress percent={max > 0 ? Math.round((current/max)*100) : 0} strokeColor={color}
    showInfo={false} size="small" style={{ margin: 0 }} />
);

export default function SalesReportsPage() {
  const [dateRange, setDateRange] = useState([dayjs().startOf('month'), dayjs()]);
  const [activeTab, setActiveTab] = useState('daily');

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const dateRangeRef = useRef(null);
  const tabsRef = useRef(null);
  const tourSteps = [
    { title: '1. Choose Period', description: 'Pick the date range you want to report on — presets for Today, This Week, This Month and Last Month are one click away.', target: () => dateRangeRef.current },
    { title: '2. The 5 Sales Reports', description: 'Daily Sales: day-by-day revenue trend. Item Wise: which item types are selling best. Sales Return: cancelled/returned bills. Counter Wise: performance by billing counter. Branch Wise: performance by branch. Switch tabs any time you need a different view.', target: () => tabsRef.current },
    { title: '3. Export & Print', description: 'Every report card has a CSV button in its header — use it to download that specific table for Excel or WhatsApp sharing. Use Print (top right) to print the whole page.' },
  ];

  const fromDate = dateRange[0].format('YYYY-MM-DD');
  const toDate = dateRange[1].format('YYYY-MM-DD');

  const { data: salesData, isLoading } = useQuery({
    queryKey: ['sales-full', fromDate, toDate],
    queryFn: () => reportsApi.salesSummary({ fromDate, toDate }).then(r => r.data.data),
  });
  const { data: itemSales } = useQuery({
    queryKey: ['item-sales', fromDate, toDate],
    queryFn: () => reportsApi.itemWiseSales({ fromDate, toDate }).then(r => r.data.data || []),
  });
  const { data: counterData } = useQuery({
    queryKey: ['counter-sales', fromDate, toDate],
    queryFn: () => reportsApi.counterSummary({ fromDate, toDate }).then(r => r.data.data),
  });
  const { data: branchData } = useQuery({
    queryKey: ['branch-sales', fromDate, toDate],
    queryFn: () => reportsApi.branchWiseSales({ fromDate, toDate }).then(r => r.data.data || []),
  });
  const { data: returnsData } = useQuery({
    queryKey: ['sales-returns', fromDate, toDate],
    queryFn: () => reportsApi.salesReturns({ fromDate, toDate }).then(r => r.data.data || []),
  });
  const { data: metalSales } = useQuery({
    queryKey: ['sales-by-metal', fromDate, toDate],
    queryFn: () => reportsApi.salesByMetal({ fromDate, toDate }).then(r => r.data.data),
  });

  const s = salesData?.summary || {};
  const daily = salesData?.dailyBreakdown || [];
  const maxDayRevenue = useMemo(() => Math.max(...daily.map(d => parseFloat(d.revenue||0)), 1), [daily]);

  const summaryCards = [
    { title: 'Total Bills', value: parseInt(s.total_bills||0), color: '#3FC6E8', suffix: 'bills' },
    { title: 'Total Revenue', value: parseFloat(s.total_revenue||0), color: '#52c41a', format: formatCurrency },
    { title: 'Cash Collected', value: parseFloat(s.total_collected||0), color: '#1890ff', format: formatCurrency },
    { title: 'Pending / Credit', value: parseFloat(s.total_pending||0), color: '#ff4d4f', format: formatCurrency },
    { title: 'GST Collected', value: parseFloat(s.total_gst||0), color: '#722ed1', format: formatCurrency },
    { title: 'Avg Bill Value', value: parseInt(s.total_bills||0) > 0 ? parseFloat(s.total_revenue||0)/parseInt(s.total_bills) : 0, color: '#fa8c16', format: formatCurrency },
  ];

  const dailyCols = [
    { title: 'Date', dataIndex: 'date', width: 130, render: v => <Text strong style={{fontSize:12}}>{dayjs(v).format('ddd, DD-MMM-YYYY')}</Text> },
    { title: 'Bills', dataIndex: 'bills', width: 70, render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Revenue', dataIndex: 'revenue', width: 130, render: v => <Text strong style={{color:'#52c41a'}}>{formatCurrency(v)}</Text> },
    { title: 'GST', dataIndex: 'gst', width: 110, render: v => formatCurrency(v||0) },
    { title: 'Trend', render: (_, r) => <TrendBar current={parseFloat(r.revenue||0)} max={maxDayRevenue} color="#3FC6E8" />, width: 150 },
  ];

  const itemCols = [
    { title: 'Item Type', dataIndex: 'Type_Name', render: v => <Text strong>{v}</Text> },
    { title: 'Qty Sold', dataIndex: 'qty_sold', width: 80, render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Total Weight', dataIndex: 'total_weight', width: 110, render: v => `${parseFloat(v||0).toFixed(3)}g` },
    { title: 'Revenue', dataIndex: 'revenue', width: 130, render: v => <Text strong style={{color:'#52c41a'}}>{formatCurrency(v)}</Text> },
    { title: '% of Sales', dataIndex: 'pct', width: 120, render: (_, r) => {
      const total = parseFloat(s.total_revenue||1);
      const pct = Math.round((parseFloat(r.revenue||0)/total)*100);
      return <TrendBar current={parseFloat(r.revenue||0)} max={total} color="#3FC6E8" />;
    }},
  ];

  const metalCols = [
    { title: 'Metal', dataIndex: 'Metal_Type', render: v => <Tag color={METAL_TYPE_COLORS[v] || 'default'}>{v}</Tag> },
    { title: 'Pieces Sold', dataIndex: 'pieces_sold', width: 100, render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Total Weight', dataIndex: 'total_weight', width: 120, render: v => `${parseFloat(v||0).toFixed(3)}g` },
    { title: 'Revenue', dataIndex: 'total_revenue', render: v => <Text strong style={{color:'#52c41a'}}>{formatCurrency(v)}</Text> },
    { title: '% of Sales', width: 150, render: (_, r) => {
      const total = parseFloat(metalSales?.overall?.total_revenue || 1);
      return <TrendBar current={parseFloat(r.total_revenue||0)} max={total} color="#3FC6E8" />;
    }},
  ];

  const returnCols = [
    { title: 'Invoice No', dataIndex: 'Invoice_Number', render: v => <Text code>{v}</Text> },
    { title: 'Date', dataIndex: 'Sale_Date', render: v => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Customer', dataIndex: 'Customer_Name' },
    { title: 'Amount', dataIndex: 'Net_Payable_Amount', render: v => <Text style={{color:'#ff4d4f'}}>{formatCurrency(v)}</Text> },
    { title: 'Reason', dataIndex: 'Notes', render: v => v || '-' },
    { title: 'Status', dataIndex: 'Payment_Status', render: v => <Tag color="red">{v}</Tag> },
  ];

  const counterCols = [
    { title: 'Counter', dataIndex: 'counter', render: v => <Text strong><ShopOutlined /> {v}</Text> },
    { title: 'Operator', dataIndex: 'operator' },
    { title: 'Bills', dataIndex: 'total_bills', width: 70, render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Revenue', dataIndex: 'total_revenue', render: v => <Text strong style={{color:'#52c41a'}}>{formatCurrency(v)}</Text> },
    { title: 'Cash', dataIndex: 'cash_bills', width: 70 },
    { title: 'UPI', dataIndex: 'upi_bills', width: 70 },
    { title: 'Card', dataIndex: 'card_bills', width: 70 },
  ];

  const branchCols = [
    { title: 'Branch', dataIndex: 'branch_name', render: v => <Text strong><BranchesOutlined /> {v}</Text> },
    { title: 'Bills', dataIndex: 'total_bills', width: 80, render: v => <Tag color="blue">{v}</Tag> },
    { title: 'Revenue', dataIndex: 'total_revenue', render: v => <Text strong style={{color:'#52c41a'}}>{formatCurrency(v)}</Text> },
    { title: 'GST', dataIndex: 'total_gst', render: v => formatCurrency(v||0) },
    { title: 'Trend', render: (_, r) => {
      const max = Math.max(...(branchData||[]).map(b=>parseFloat(b.total_revenue||0)),1);
      return <TrendBar current={parseFloat(r.total_revenue||0)} max={max} color="#52c41a" />;
    }},
  ];

  const tabItems = [
    {
      key: 'daily', label: <span><BarChartOutlined /> Daily Sales</span>,
      children: (
        <>
          <Row gutter={[16,16]} style={{marginBottom:20}}>
            {summaryCards.map((c,i) => (
              <KPICard key={i} title={c.title} value={c.value} formatter={c.format} color={c.color}
                suffix={!c.format ? c.suffix : undefined} span={{ xs: 12, sm: 8, lg: 4 }} animDelay={i*40} />
            ))}
          </Row>
          <Row gutter={[14,14]}>
            <Col xs={24} lg={15}>
              <Card className="dash-panel-enter erp-card-elevated" title="Daily Sales Breakdown" bodyStyle={{padding:0}} style={{borderRadius:12}}
                extra={<Button size="small" icon={<DownloadOutlined />} onClick={()=>exportCSV(daily,'daily_sales')}>CSV</Button>}>
                <Table
            bordered scroll={{ x: "max-content" }} columns={dailyCols} dataSource={daily} rowKey="date" size="middle" loading={isLoading} pagination={{pageSize:15}} />
              </Card>
            </Col>
            <Col xs={24} lg={9}>
              <Card className="erp-card-elevated" title="By Payment Mode" bodyStyle={{padding:0}} style={{borderRadius:12,marginBottom:12,border:'1px solid var(--ink-300, #d1d5db)'}}>
                <Table
            bordered scroll={{ x: "max-content" }} columns={[
                  {title:'Mode',dataIndex:'Payment_Mode',render:v=><Tag color="blue">{v||'Other'}</Tag>},
                  {title:'Count',dataIndex:'count',width:60},
                  {title:'Amount',dataIndex:'amount',render:v=>formatCurrency(v)},
                ]} dataSource={salesData?.byPaymentMode||[]} rowKey="Payment_Mode" size="middle" pagination={false} />
              </Card>
              <Card className="erp-card-elevated" title="By Sale Type" bodyStyle={{padding:0}} style={{borderRadius:12,border:'1px solid var(--ink-300, #d1d5db)'}}>
                <Table
            bordered scroll={{ x: "max-content" }} columns={[
                  {title:'Type',dataIndex:'Sale_Type',render:v=><Tag color={v==='Retail'?'green':'blue'}>{v}</Tag>},
                  {title:'Count',dataIndex:'count',width:60},
                  {title:'Amount',dataIndex:'amount',render:v=>formatCurrency(v)},
                ]} dataSource={salesData?.bySaleType||[]} rowKey="Sale_Type" size="middle" pagination={false} />
              </Card>
            </Col>
          </Row>
        </>
      ),
    },
    {
      key: 'item', label: <span><AppstoreOutlined /> Item Wise</span>,
      children: (
        <Card className="dash-panel-enter erp-card-elevated" title="Item Wise Sales Analysis" bodyStyle={{padding:0}} style={{borderRadius:12}}
          extra={<Button size="small" icon={<DownloadOutlined />} onClick={()=>exportCSV(itemSales||[],'item_wise_sales')}>CSV</Button>}>
          <Table
            bordered scroll={{ x: "max-content" }} columns={itemCols} dataSource={itemSales||[]} rowKey="Type_Name" size="middle" pagination={{pageSize:20}} />
        </Card>
      ),
    },
    {
      key: 'metal', label: <span><GoldOutlined /> Metal Wise</span>,
      children: (
        <Card className="dash-panel-enter erp-card-elevated" title="Sales by Metal Type" bodyStyle={{padding:0}} style={{borderRadius:12}}
          extra={<Button size="small" icon={<DownloadOutlined />} onClick={()=>exportCSV(metalSales?.byMetal||[],'sales_by_metal')}>CSV</Button>}>
          <Table
            bordered scroll={{ x: "max-content" }} columns={metalCols} dataSource={metalSales?.byMetal||[]} rowKey="Metal_Type" size="middle" pagination={false} />
        </Card>
      ),
    },
    {
      key: 'returns', label: <span><RollbackOutlined /> Returns</span>,
      children: (
        <Card className="dash-panel-enter erp-card-elevated" title="Sales Return / Cancelled Bills" bodyStyle={{padding:0}} style={{borderRadius:12}}
          extra={<Button size="small" icon={<DownloadOutlined />} onClick={()=>exportCSV(returnsData||[],'sales_returns')}>CSV</Button>}>
          <Table
            bordered scroll={{ x: "max-content" }} columns={returnCols} dataSource={returnsData||[]} rowKey="Sale_ID" size="middle" pagination={{pageSize:20}} />
        </Card>
      ),
    },
    {
      key: 'counter', label: <span><ShopOutlined /> Counter Wise</span>,
      children: (
        <Card className="dash-panel-enter erp-card-elevated" title="Counter Wise Sales Summary" bodyStyle={{padding:0}} style={{borderRadius:12}}
          extra={<Button size="small" icon={<DownloadOutlined />} onClick={()=>exportCSV(counterData?.counterStats||[],'counter_sales')}>CSV</Button>}>
          <Table
            bordered scroll={{ x: "max-content" }} columns={counterCols} dataSource={counterData?.counterStats||[]} rowKey="counter" size="middle" pagination={false} />
        </Card>
      ),
    },
    {
      key: 'branch', label: <span><BranchesOutlined /> Branch Wise</span>,
      children: (
        <Card className="dash-panel-enter erp-card-elevated" title="Branch Wise Sales Summary" bodyStyle={{padding:0}} style={{borderRadius:12}}
          extra={<Button size="small" icon={<DownloadOutlined />} onClick={()=>exportCSV(branchData||[],'branch_sales')}>CSV</Button>}>
          <Table
            bordered scroll={{ x: "max-content" }} columns={branchCols} dataSource={branchData||[]} rowKey="branch_name" size="middle" pagination={false} />
        </Card>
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
            <BarChartOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Sales Reports</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Daily revenue, item/metal mix, counter &amp; branch performance</Text>
          </div>
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 20, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <div ref={dateRangeRef}>
        <Space>
          <RangePicker size="large" value={dateRange} onChange={d=>d&&setDateRange(d)} format="DD-MMM-YYYY"
            presets={[
              {label:'Today',value:[dayjs(),dayjs()]},
              {label:'This Week',value:[dayjs().startOf('week'),dayjs()]},
              {label:'This Month',value:[dayjs().startOf('month'),dayjs()]},
              {label:'Last Month',value:[dayjs().subtract(1,'month').startOf('month'),dayjs().subtract(1,'month').endOf('month')]},
            ]} />
          <Button size="large" icon={<PrinterOutlined />} onClick={()=>window.print()}>Print</Button>
        </Space>
        </div>
      </Card>
      <div ref={tabsRef}>
      <Tabs activeKey={activeTab} onChange={setActiveTab} type="card" size="large" items={tabItems} />
      </div>

      <PageTour steps={tourSteps} />
    </div>
  );
}
