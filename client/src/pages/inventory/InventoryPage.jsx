import React, { useState, useRef } from 'react';
import {
  Table, Button, Input, Select, Space, Tag, Typography, Card,
  Tooltip, Row, Col,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, BarcodeOutlined,
  EditOutlined, EyeOutlined, DatabaseOutlined, CheckCircleOutlined, StopOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ornamentsApi, masterApi } from '../../api/modules';
import { formatCurrency, formatWeight } from '../../utils/calculations';
import OrnamentDetailDrawer from './OrnamentDetailDrawer';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import { METAL_TYPE_COLORS } from '../../utils/metalTypes';
import { useMetalTypes } from '../../hooks/useMetalTypes';

const { Title, Text } = Typography;
const { Option } = Select;

export default function InventoryPage() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ search: '', typeId: '', metalType: '', isAvailable: '', page: 1, limit: 50 });
  const [detailId, setDetailId] = useState(null);
  const { metalTypes } = useMetalTypes();

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const addBtnRef = useRef(null);
  const summaryRef = useRef(null);
  const filtersRef = useRef(null);
  const tableRef = useRef(null);
  const tourSteps = [
    { title: '1. Add Stock', description: 'Click here to add a new piece of jewellery to your stock — opens the full add-stock form.', target: () => addBtnRef.current },
    { title: '2. Summary', description: 'Quick counts of total items, how many are available to sell, and how many are already sold.', target: () => summaryRef.current },
    { title: '3. Search & Filter', description: 'Search by article number, type or design, and narrow the list down by item type or availability.', target: () => filtersRef.current },
    { title: '4. Stock', description: 'Every ornament shows here with its weight, making charge and price. Use the eye icon to view full details, or the pencil icon to edit an item.', target: () => tableRef.current },
  ];

  const { data: inventoryData, isLoading } = useQuery({
    queryKey: ['ornaments', filters],
    queryFn: () => ornamentsApi.getAll(filters).then((r) => r.data.data),
    keepPreviousData: true,
  });

  const { data: itemTypes } = useQuery({
    queryKey: ['item-types'],
    queryFn: () => masterApi.getItemTypes().then((r) => r.data.data),
  });

  const columns = [
    {
      title: 'Article No',
      dataIndex: 'Article_Number',
      width: 160,
      render: (v) => (
        <Space>
          <BarcodeOutlined style={{ color: '#3FC6E8' }} />
          <Text copyable style={{ fontSize: 12 }}>{v}</Text>
        </Space>
      ),
    },
    {
      title: 'Item',
      render: (_, r) => (
        <div>
          <Text strong>{r.Type_Name || '-'}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 11 }}>{r.Design_Name || '-'}</Text>
        </div>
      ),
    },
    {
      title: 'Metal',
      dataIndex: 'Metal_Type',
      width: 90,
      render: (v) => <Tag color={METAL_TYPE_COLORS[v] || 'default'}>{v || '-'}</Tag>,
    },
    {
      title: 'Purity',
      dataIndex: 'Purity_Code',
      width: 80,
      render: (v) => <Tag color="purple">{v || '-'}</Tag>,
    },
    {
      title: 'Gross Wt',
      dataIndex: 'Gross_Weight',
      width: 90,
      render: (v) => <Text style={{ fontSize: 12 }}>{formatWeight(v)}</Text>,
    },
    {
      title: 'Making/g',
      dataIndex: 'Base_Making_Charge_Per_Gram',
      width: 90,
      render: (v) => <Text style={{ fontSize: 12 }}>{formatCurrency(v)}</Text>,
    },
    {
      title: 'Total Price',
      dataIndex: 'Total_Price',
      width: 120,
      render: (v) => <Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(v)}</Text>,
    },
    {
      title: 'Status',
      width: 90,
      render: (_, r) => {
        if (r.Is_Sold) return <Tag color="red">Sold</Tag>;
        if (!r.Is_Stock_Available) return <Tag color="orange">Unavailable</Tag>;
        if (r.Is_Reserved) return <Tag color="blue">Reserved</Tag>;
        return <Tag color="green">Available</Tag>;
      },
    },
    {
      title: 'Location',
      dataIndex: 'Physical_Location',
      width: 90,
      render: (v) => <Text type="secondary" style={{ fontSize: 12 }}>{v || '-'}</Text>,
    },
    {
      title: 'Actions',
      width: 80,
      render: (_, r) => (
        <Space>
          <Tooltip title="View Details">
            <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => setDetailId(r.Ornament_ID)} />
          </Tooltip>
          <Tooltip title="Edit">
            <Button type="text" size="small" icon={<EditOutlined />}
              onClick={() => navigate(`/inventory/add?edit=${r.Ornament_ID}`)} />
          </Tooltip>
        </Space>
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
            <DatabaseOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Inventory / Stock</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Every piece of jewellery in stock, with weight, making charge and price</Text>
          </div>
        </Space>
        <Button ref={addBtnRef} size="large" icon={<PlusOutlined />}
          style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          onClick={() => navigate('/inventory/add')}>
          Add Stock
        </Button>
      </div>

      {/* Summary Row */}
      <Row ref={summaryRef} gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <KPICard title="Total Items" value={inventoryData?.total || 0} icon={<DatabaseOutlined />} color="#3FC6E8" span={{ xs: 8, sm: 8, md: 8, lg: 8, xl: 8 }} animDelay={0} />
        <KPICard title="Available" value={(inventoryData?.items || []).filter((i) => i.Is_Stock_Available && !i.Is_Sold).length} icon={<CheckCircleOutlined />} color="#52c41a" span={{ xs: 8, sm: 8, md: 8, lg: 8, xl: 8 }} animDelay={40} />
        <KPICard title="Sold" value={(inventoryData?.items || []).filter((i) => i.Is_Sold).length} icon={<StopOutlined />} color="#ff4d4f" span={{ xs: 8, sm: 8, md: 8, lg: 8, xl: 8 }} animDelay={80} />
      </Row>

      {/* Filters */}
      <div ref={filtersRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12, marginBottom: 16 }} bodyStyle={{ padding: '14px 16px' }}>
        <Space wrap>
          <Input.Search
            placeholder="Search article, type, design..."
            style={{ width: 260 }}
            allowClear
            onSearch={(v) => setFilters((f) => ({ ...f, search: v, page: 1 }))}
          />
          <Select
            placeholder="Item Type"
            style={{ width: 150 }}
            allowClear
            onChange={(v) => setFilters((f) => ({ ...f, typeId: v || '', page: 1 }))}
          >
            {(itemTypes || []).map((t) => (
              <Option key={t.Type_ID} value={t.Type_ID}>{t.Type_Name}</Option>
            ))}
          </Select>
          <Select
            placeholder="Metal Type"
            style={{ width: 130 }}
            allowClear
            onChange={(v) => setFilters((f) => ({ ...f, metalType: v || '', page: 1 }))}
          >
            {metalTypes.map((m) => <Option key={m} value={m}>{m}</Option>)}
          </Select>
          <Select
            placeholder="Availability"
            style={{ width: 130 }}
            allowClear
            onChange={(v) => setFilters((f) => ({ ...f, isAvailable: v ?? '', page: 1 }))}
          >
            <Option value="true">Available</Option>
            <Option value="false">Unavailable</Option>
          </Select>
        </Space>
      </Card>
      </div>

      <div ref={tableRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <Table
            bordered
            scroll={{ x: "max-content" }}
          columns={columns}
          dataSource={inventoryData?.items || []}
          loading={isLoading}
          rowKey="Ornament_ID"
          pagination={{
            total: inventoryData?.total || 0,
            pageSize: filters.limit,
            current: filters.page,
            onChange: (page) => setFilters((f) => ({ ...f, page })),
            showSizeChanger: false,
            showTotal: (total) => `Total ${total} items`,
          }}
          size="middle"
        />
      </Card>
      </div>

      <OrnamentDetailDrawer
        ornamentId={detailId}
        open={!!detailId}
        onClose={() => setDetailId(null)}
      />

      <PageTour steps={tourSteps} />
    </div>
  );
}
