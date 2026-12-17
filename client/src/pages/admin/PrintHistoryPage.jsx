/**
 * Print History (spec §23) — every real print attempt (and every Test
 * Print) recorded via printService.js's logPrintAttempt(), server-side in
 * tbl_print_log. Answers "my bill was not printed": look up the invoice
 * number and see exactly which printer it went to, when, by whom, and
 * whether it actually succeeded — not just whether the sale saved.
 */
import React, { useState } from 'react';
import { Table, Typography, Space, Tag, Select, DatePicker, Input, Button, Card } from 'antd';
import { HistoryOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { printLogApi } from '../../api/modules';

const { Title, Text } = Typography;
const { Option } = Select;
const { RangePicker } = DatePicker;

export default function PrintHistoryPage() {
  const [dateRange, setDateRange] = useState([dayjs().subtract(7, 'day'), dayjs()]);
  const [status, setStatus] = useState(undefined);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 25;

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['print-log', dateRange[0]?.format('YYYY-MM-DD'), dateRange[1]?.format('YYYY-MM-DD'), status, page],
    queryFn: () => printLogApi.getHistory({
      fromDate: dateRange[0]?.format('YYYY-MM-DD'),
      toDate: dateRange[1]?.format('YYYY-MM-DD'),
      status, page, limit,
    }).then((r) => r.data.data),
  });

  const items = (data?.items || []).filter((r) => !search || (r.Document_Number || '').toLowerCase().includes(search.toLowerCase()));

  const columns = [
    { title: 'Date', dataIndex: 'Printed_Date', width: 160, render: (v) => dayjs(v).format('DD-MMM-YYYY HH:mm') },
    { title: 'Document', dataIndex: 'Document_Type', width: 160, render: (v) => v || '—' },
    { title: 'Number', dataIndex: 'Document_Number', width: 140, render: (v) => v || '—' },
    { title: 'Printer', dataIndex: 'Printer_Name', width: 180 },
    { title: 'User', dataIndex: 'Printed_By', width: 140 },
    {
      title: 'Status', dataIndex: 'Status', width: 110,
      render: (v) => v === 'Success' ? <Tag color="green">Success</Tag> : <Tag color="red">Failed</Tag>,
    },
    {
      title: 'Error', dataIndex: 'Error_Message',
      render: (v) => v ? <Text type="danger" style={{ fontSize: 12 }}>{v}</Text> : '—',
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
            <HistoryOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Print History</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Every print attempt — which printer, when, by whom, and whether it succeeded</Text>
          </div>
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12, marginBottom: 16 }} bodyStyle={{ padding: 16 }}>
        <Space wrap size={12}>
          <RangePicker size="large" value={dateRange} onChange={(v) => { setDateRange(v || [null, null]); setPage(1); }} />
          <Select allowClear placeholder="All statuses" size="large" style={{ width: 150 }} value={status} onChange={(v) => { setStatus(v); setPage(1); }}>
            <Option value="Success">Success</Option>
            <Option value="Failed">Failed</Option>
          </Select>
          <Input.Search placeholder="Search document number" size="large" style={{ width: 240 }} value={search} onChange={(e) => setSearch(e.target.value)} allowClear />
          <Button size="large" icon={<ReloadOutlined />} onClick={() => refetch()}>Refresh</Button>
        </Space>
      </Card>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <Table
          bordered
          columns={columns}
          dataSource={items}
          rowKey="Log_ID"
          loading={isLoading}
          size="middle"
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page, pageSize: limit, total: data?.total || 0,
            onChange: setPage, showSizeChanger: false,
          }}
        />
      </Card>
    </div>
  );
}
