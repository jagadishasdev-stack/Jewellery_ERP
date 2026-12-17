/**
 * Product Catalog — Migrated from Image App
 * Features: Barcode/QR search, image grid, product detail, exhibition view,
 *           sold report, design-wise view, order creation
 */
import React, { useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Row, Col, Card, Input, Button, Typography, Tag, Modal, Space,
  Tabs, Table, Image, Badge, Empty, Tooltip, Upload, message,
  Statistic, Drawer, Form, InputNumber, Select, Progress, Alert,
} from 'antd';
import {
  SearchOutlined, BarcodeOutlined, EyeOutlined, ShopOutlined,
  AppstoreOutlined, BarChartOutlined, UploadOutlined, PlusOutlined,
  GoldOutlined, CameraOutlined, QrcodeOutlined, FileImageOutlined,
  StarFilled, StarOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { catalogApi, masterApi } from '../../api/modules';
import { formatCurrency, formatWeight } from '../../utils/calculations';
import { useAuthStore } from '../../store/authStore';
import { useImageSettings } from '../../hooks/useImageSettings';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { TabPane } = Tabs;

export default function ProductCatalogPage() {
  const { user } = useAuthStore();
  const { settings: imgSettings } = useImageSettings();
  const qc = useQueryClient();

  const [searchQ,      setSearchQ]      = useState('');
  // Sidebar links to /catalog?tab=exhibition, ?tab=designs, ?tab=sold —
  // this must actually read that instead of always opening on Search
  // regardless of which link was clicked (same bug fixed in BinManagementPage.jsx).
  const [searchParams, setSearchParams] = useSearchParams();
  const VALID_CATALOG_TABS = ['search', 'exhibition', 'designs', 'sold', 'imageStatus'];
  const tabParam = searchParams.get('tab');
  const activeTab = VALID_CATALOG_TABS.includes(tabParam) ? tabParam : 'search';
  const setActiveTab = (key) => setSearchParams(key === 'search' ? {} : { tab: key });
  const [detailItem,   setDetailItem]   = useState(null);
  const [orderDrawer,  setOrderDrawer]  = useState(false);
  const [orderItems,   setOrderItems]   = useState([]);
  const [orderForm]    = Form.useForm();
  const [soldFilters,  setSoldFilters]  = useState({ fromDate: '', toDate: '' });
  const [designFilter, setDesignFilter] = useState(null);
  const [imageStatusTypeFilter, setImageStatusTypeFilter] = useState(null);
  const [imageStatusSearch, setImageStatusSearch] = useState('');

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const searchRef = useRef(null);
  const tabsRef = useRef(null);
  const uploadRef = useRef(null);
  const orderRef = useRef(null);
  const tourSteps = [
    { title: '1. Barcode / Search', description: 'Scan a barcode or type an article number, item type or design name here to instantly find pieces in the catalog.', target: () => searchRef.current },
    { title: '2. Catalog Tabs', description: 'Search shows matching items with photos. Exhibition lists pieces currently on display. By Design groups items by design. Sold Report shows everything sold in a date range.', target: () => tabsRef.current },
    { title: '3. Upload a Photo', description: 'Open any item\'s detail view (click View on a card) — from there you can upload or replace its product photo, which then shows across the catalog and exhibition views.', target: () => uploadRef.current },
    { title: '4. Create Order', description: 'As you add items from the catalog, they collect here — click Create Order to record a customer order for everything you\'ve picked.', target: () => orderRef.current },
  ];

  // ── Queries ────────────────────────────────────────────────────────────────
  const { data: searchResults, isLoading: searchLoading, refetch: doSearch } = useQuery({
    queryKey: ['catalog-search', searchQ],
    queryFn: () => catalogApi.search({ q: searchQ, limit: 50 }).then(r => r.data.data?.items || []),
    enabled: false,
  });

  // Offline resilience for the shop-floor Exhibition screen (patchy wifi
  // walking a large store with a tablet): last successfully-loaded catalog
  // is cached in localStorage, scoped per tenant, and served back if the
  // live fetch fails — so browsing still works, clearly marked as
  // possibly-stale. Deliberately NOT a service worker (would cache the
  // whole app, including POS/billing, with real staleness/invalidation
  // risk across features this change has nothing to do with) — just this
  // one query's own last-good result, same idea React Query already uses
  // for in-memory caching, persisted one layer further for a full reload.
  // Order creation itself still needs a live connection — unaffected here,
  // since adding to the on-screen cart is local state; only the final
  // "Create Order" submit hits the network, and fails with a clear error
  // the same way it already would if offline.
  const exhibitionCacheKey = `erp_exhibition_cache_${user?.tenantId}`;
  const { data: exhibitionResult, isLoading: exLoading } = useQuery({
    queryKey: ['catalog-exhibition'],
    queryFn: async () => {
      try {
        const items = await catalogApi.getExhibition().then(r => r.data.data || []);
        try { localStorage.setItem(exhibitionCacheKey, JSON.stringify({ items, savedAt: Date.now() })); } catch (_) {}
        return { items, isOffline: false, savedAt: null };
      } catch (err) {
        let cached = null;
        try { cached = JSON.parse(localStorage.getItem(exhibitionCacheKey) || 'null'); } catch (_) {}
        if (cached?.items) return { items: cached.items, isOffline: true, savedAt: cached.savedAt };
        throw err;
      }
    },
    enabled: activeTab === 'exhibition',
    retry: false,
  });
  const exhibitionItems = exhibitionResult?.items;
  const exhibitionIsOffline = exhibitionResult?.isOffline;

  const { data: soldItems, isLoading: soldLoading } = useQuery({
    queryKey: ['catalog-sold', soldFilters],
    queryFn: () => catalogApi.getSoldReport(soldFilters).then(r => r.data.data?.items || []),
    enabled: activeTab === 'sold',
  });

  const { data: designs, isLoading: desLoading } = useQuery({
    queryKey: ['catalog-designs'],
    queryFn: () => catalogApi.getDesigns().then(r => r.data.data || []),
    enabled: activeTab === 'designs',
  });

  const { data: designItems } = useQuery({
    queryKey: ['catalog-design-items', designFilter],
    queryFn: () => catalogApi.search({ design: designFilter }).then(r => r.data.data?.items || []),
    enabled: !!designFilter,
  });

  // ── Image Status Checker — audits which stock items don't have a photo
  // yet (migrated from the Image App's own Image Status Checker screen).
  // hasImage=false/true are server-side filters (productCatalog.js) added
  // specifically for this — browsing "everything missing a photo" at real
  // catalog scale needs the DB to do the filtering, not the client.
  const { data: itemTypes } = useQuery({
    queryKey: ['item-types-for-image-status'],
    queryFn: () => masterApi.getItemTypes().then(r => r.data.data || []),
    enabled: activeTab === 'imageStatus',
  });

  const { data: missingImageItems, isLoading: imageStatusLoading } = useQuery({
    queryKey: ['catalog-missing-images', imageStatusTypeFilter, imageStatusSearch],
    queryFn: () => catalogApi.search({ hasImage: 'false', itemType: imageStatusTypeFilter || undefined, q: imageStatusSearch || undefined, limit: 200 })
      .then(r => r.data.data || { items: [], total: 0 }),
    enabled: activeTab === 'imageStatus',
  });

  const { data: totalItemCount } = useQuery({
    queryKey: ['catalog-total-count'],
    queryFn: () => catalogApi.search({ limit: 1 }).then(r => r.data.data?.total || 0),
    enabled: activeTab === 'imageStatus',
  });

  // ── Mutations ──────────────────────────────────────────────────────────────
  const uploadMutation = useMutation({
    mutationFn: ({ file, articleNo }) => {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('article_number', articleNo);
      fd.append('sort_order', '0');
      return catalogApi.uploadImage(fd);
    },
    onSuccess: () => { message.success('Image uploaded!'); qc.invalidateQueries(['catalog-search']); },
    onError: () => message.error('Upload failed.'),
  });

  const orderMutation = useMutation({
    mutationFn: (data) => catalogApi.createOrder(data),
    onSuccess: () => { message.success('Order created!'); setOrderDrawer(false); setOrderItems([]); orderForm.resetFields(); },
  });

  const exhibitionMutation = useMutation({
    mutationFn: ({ id, display }) => catalogApi.toggleExhibition(id, display),
    onSuccess: () => { message.success('Updated.'); qc.invalidateQueries(['catalog-exhibition']); },
  });

  const topPickMutation = useMutation({
    mutationFn: ({ id, isTopPick }) => catalogApi.toggleTopPick(id, isTopPick),
    onSuccess: () => { message.success('Updated.'); qc.invalidateQueries(['catalog-exhibition']); },
  });

  // ── Search handler ─────────────────────────────────────────────────────────
  const handleSearch = () => { if (searchQ.trim()) doSearch(); };

  const ItemCard = ({ item, extraAction }) => (
    <Card hoverable bodyStyle={{ padding: 10 }} style={{ borderRadius: 8 }}
      cover={
        <div style={{ height: 140, overflow: 'hidden', background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px 8px 0 0' }}>
          {item.Product_Image_URL
            ? <img src={item.Product_Image_URL} alt={item.Article_Number} style={{ maxWidth: '100%', maxHeight: 140, objectFit: 'contain' }} />
            : <GoldOutlined style={{ fontSize: 40, color: '#d9d9d9' }} />
          }
        </div>
      }>
      <div>
        <Text code style={{ fontSize: 10 }}>{item.Article_Number}</Text>
        <br />
        <Text strong style={{ fontSize: 12 }}>{item.Type_Name}</Text>
        {imgSettings.cardShowPurity && item.Purity_Code && <Tag color="purple" style={{ fontSize: 9, marginLeft: 4 }}>{item.Purity_Code}</Tag>}
        <br />
        {imgSettings.cardShowGrossWeight && <Text style={{ fontSize: 11 }}>Gross: {formatWeight(item.Gross_Weight)}</Text>}
        {imgSettings.cardShowNetWeight && item.Net_Gold_Weight && <Text style={{ fontSize: 11, marginLeft: 4 }}>| Net: {formatWeight(item.Net_Gold_Weight)}</Text>}
        {(imgSettings.cardShowGrossWeight || imgSettings.cardShowNetWeight) && <br />}
        <Text strong style={{ color: '#3FC6E8', fontSize: 13 }}>{formatCurrency(item.Total_Price)}</Text>
        {item.Is_Sold && <Tag color="red" style={{ float: 'right', fontSize: 9 }}>Sold</Tag>}
        {item.Is_On_Display && <Tag color="purple" style={{ float: 'right', fontSize: 9 }}>Display</Tag>}
        {item.Is_Top_Pick && <Tag icon={<StarFilled />} color="purple" style={{ float: 'right', fontSize: 9 }}>Top Pick</Tag>}
      </div>
      <Space size={4} style={{ marginTop: 6, width: '100%', justifyContent: 'space-between' }}>
        <Button size="small" icon={<EyeOutlined />} onClick={() => setDetailItem(item)}>View</Button>
        <Button size="small" icon={<PlusOutlined />}
          onClick={() => { setOrderItems(p => [...p, { article_number: item.Article_Number, name: item.Type_Name, price: item.Total_Price, qty: 1 }]); message.success('Added to order.'); }}>
          Order
        </Button>
      </Space>
      {extraAction}
    </Card>
  );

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
            <GoldOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Product Catalog</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Barcode search · Image catalog · Exhibition · Sold report</Text>
          </div>
        </Space>
        <div ref={orderRef}>
          {orderItems.length > 0 && (
            <Badge count={orderItems.length} style={{ background: '#fff', color: '#3FC6E8', boxShadow: '0 0 0 1px #3FC6E8' }}>
              <Button size="large" style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600, color: '#3FC6E8' }}
                onClick={() => setOrderDrawer(true)}>
                Create Order
              </Button>
            </Badge>
          )}
        </div>
      </div>

      <div ref={tabsRef}>
      <Tabs activeKey={activeTab} onChange={setActiveTab} type="card" size="large">

        {/* ── Search / Barcode ─────────────────────────────────────────── */}
        <TabPane tab={<span><BarcodeOutlined /> Search</span>} key="search">
          <div ref={searchRef}>
          <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
            <Input size="large" prefix={<BarcodeOutlined style={{ color: '#3FC6E8' }} />}
              placeholder="Scan barcode / enter article number / search by type"
              value={searchQ} onChange={e => setSearchQ(e.target.value)} onPressEnter={handleSearch} />
            <Button type="primary" size="large" icon={<SearchOutlined />} onClick={handleSearch}
              loading={searchLoading} style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
              Search
            </Button>
          </Space.Compact>
          </div>

          {!searchResults && !searchLoading && (
            <Empty description="Enter barcode or search term to find items" />
          )}

          {searchResults && (
            <Row gutter={[12, 12]}>
              {searchResults.map(item => (
                <Col xs={12} sm={8} md={6} lg={4} key={item.Ornament_ID}>
                  <ItemCard item={item} />
                </Col>
              ))}
              {searchResults.length === 0 && <Col xs={24}><Empty description="No items found" /></Col>}
            </Row>
          )}
        </TabPane>

        {/* ── Exhibition ───────────────────────────────────────────────── */}
        <TabPane tab={<span><ShopOutlined /> Exhibition</span>} key="exhibition">
          {exhibitionIsOffline && (
            <Alert
              type="warning" showIcon style={{ marginBottom: 12 }}
              message={`Offline — showing the last catalog loaded${exhibitionResult?.savedAt ? ` on ${new Date(exhibitionResult.savedAt).toLocaleString()}` : ''}. Stock and prices may have changed since. Reconnect before placing an order.`}
            />
          )}
          <Alert
            type="info" showIcon style={{ marginBottom: 12 }}
            message="Click Order on any piece below to add it straight to a customer order — the same order system as every other tab, nothing recorded outside the ERP."
          />
          <Row gutter={[12, 12]}>
            {(exhibitionItems || []).map(item => (
              <Col xs={12} sm={8} md={6} lg={4} key={item.Ornament_ID}>
                <ItemCard item={item} extraAction={
                  <Space direction="vertical" size={4} style={{ width: '100%', marginTop: 6 }}>
                    <Button size="small" block
                      icon={item.Is_Top_Pick ? <StarFilled style={{ color: '#3FC6E8' }} /> : <StarOutlined />}
                      onClick={() => topPickMutation.mutate({ id: item.Ornament_ID, isTopPick: !item.Is_Top_Pick })}>
                      {item.Is_Top_Pick ? 'Remove Top Pick' : 'Mark as Top Pick'}
                    </Button>
                    <Button size="small" block danger
                      onClick={() => exhibitionMutation.mutate({ id: item.Ornament_ID, display: false })}>
                      Remove from Display
                    </Button>
                  </Space>
                } />
              </Col>
            ))}
            {!(exhibitionItems?.length) && !exLoading && <Col xs={24}><Empty description="No items on exhibition display" /></Col>}
          </Row>
        </TabPane>

        {/* ── Design Wise ──────────────────────────────────────────────── */}
        <TabPane tab={<span><AppstoreOutlined /> By Design</span>} key="designs">
          {!designFilter ? (
            <Row gutter={[12, 12]}>
              {(designs || []).map(d => (
                <Col xs={12} sm={8} md={6} lg={4} key={d.Design_ID}>
                  <Card hoverable onClick={() => setDesignFilter(d.Design_ID)}
                    style={{ borderRadius: 8, cursor: 'pointer' }} bodyStyle={{ padding: 10 }}>
                    {d.sample_image && <img src={d.sample_image} alt={d.Design_Name} style={{ width: '100%', height: 100, objectFit: 'contain', marginBottom: 6 }} />}
                    <Text strong style={{ fontSize: 12 }}>{d.Design_Name || d.Design_Code}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 11 }}>{d.Type_Name}</Text>
                    <br />
                    <Badge count={d.item_count} style={{ background: '#3FC6E8' }} /> items
                  </Card>
                </Col>
              ))}
            </Row>
          ) : (
            <>
              <Button onClick={() => setDesignFilter(null)} style={{ marginBottom: 12 }}>← All Designs</Button>
              <Row gutter={[12, 12]}>
                {(designItems || []).map(item => (
                  <Col xs={12} sm={8} md={6} lg={4} key={item.Ornament_ID}>
                    <ItemCard item={item} />
                  </Col>
                ))}
              </Row>
            </>
          )}
        </TabPane>

        {/* ── Sold Report ──────────────────────────────────────────────── */}
        <TabPane tab={<span><BarChartOutlined /> Sold Report</span>} key="sold">
          <Space style={{ marginBottom: 12 }}>
            <Input type="date" style={{ width: 150 }} value={soldFilters.fromDate}
              onChange={e => setSoldFilters(p => ({ ...p, fromDate: e.target.value }))} />
            <Input type="date" style={{ width: 150 }} value={soldFilters.toDate}
              onChange={e => setSoldFilters(p => ({ ...p, toDate: e.target.value }))} />
            <Button type="primary" onClick={() => qc.invalidateQueries(['catalog-sold', soldFilters])}
              style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>Apply</Button>
          </Space>
          <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
            <Table
              bordered
              scroll={{ x: "max-content" }}
              columns={[
                { title: 'Article No', dataIndex: 'Article_Number', render: v => <Text code style={{ fontSize: 11 }}>{v}</Text> },
                { title: 'Type', dataIndex: 'Item_Type_Name' },
                { title: 'Purity', dataIndex: 'Purity_Code', width: 70 },
                { title: 'Gross Wt', dataIndex: 'Gross_Weight', width: 90, render: v => formatWeight(v) },
                { title: 'Net Wt', dataIndex: 'Net_Gold_Weight', width: 90, render: v => formatWeight(v) },
                { title: 'Amount', dataIndex: 'Total_Line_Price', render: v => <Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(v)}</Text> },
                { title: 'Customer', dataIndex: 'Customer_Name' },
                { title: 'Invoice', dataIndex: 'Invoice_Number', render: v => <Text code style={{ fontSize: 11 }}>{v}</Text> },
                { title: 'Date', dataIndex: 'Sale_Date', render: v => dayjs(v).format('DD-MMM-YYYY') },
              ]}
              dataSource={soldItems || []} rowKey="Detail_ID" size="middle" loading={soldLoading}
              pagination={{ pageSize: 25 }} />
          </Card>
        </TabPane>

        {/* ── Image Status Checker ───────────────────────────────────────── */}
        <TabPane tab={<span><FileImageOutlined /> Image Status</span>} key="imageStatus">
          {(() => {
            const missingCount = missingImageItems?.total || 0;
            const totalCount = totalItemCount || 0;
            const completedCount = Math.max(0, totalCount - missingCount);
            const completionPct = totalCount ? Math.round((completedCount / totalCount) * 100) : 0;
            return (
              <>
                <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
                  <KPICard title="Total Items" value={totalCount} color="#3FC6E8" span={{ xs: 24, sm: 8 }} animDelay={0} />
                  <KPICard title="Missing Photos" value={missingCount} color={missingCount > 0 ? '#ff4d4f' : '#52c41a'} span={{ xs: 24, sm: 8 }} animDelay={40} />
                  <Col xs={24} sm={8}>
                    <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 14 }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>Completion</Text>
                      <Progress percent={completionPct} status={completionPct === 100 ? 'success' : 'active'} strokeColor="#3FC6E8" />
                    </Card>
                  </Col>
                </Row>

                <Space style={{ marginBottom: 16 }} wrap>
                  <Select allowClear placeholder="Filter by item type" style={{ width: 200 }}
                    value={imageStatusTypeFilter} onChange={setImageStatusTypeFilter}
                    options={(itemTypes || []).map(t => ({ value: t.Type_ID, label: t.Type_Name }))} />
                  <Input.Search placeholder="Search article number" style={{ width: 220 }} allowClear
                    onSearch={setImageStatusSearch} />
                </Space>

                {missingCount === 0 && !imageStatusLoading ? (
                  <Empty description="Every item has a photo — nothing missing! ✅" />
                ) : (
                  <Row gutter={[12, 12]}>
                    {(missingImageItems?.items || []).map(item => (
                      <Col xs={12} sm={8} md={6} lg={4} key={item.Ornament_ID}>
                        <ItemCard item={item} />
                      </Col>
                    ))}
                  </Row>
                )}
                {missingCount > (missingImageItems?.items?.length || 0) && (
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 12 }}>
                    Showing first {missingImageItems?.items?.length || 0} of {missingCount} — narrow with a filter to see more.
                  </Text>
                )}
              </>
            );
          })()}
        </TabPane>
      </Tabs>
      </div>

      {/* ── Item Detail Modal ──────────────────────────────────────────── */}
      <Modal title={detailItem?.Article_Number} open={!!detailItem}
        onCancel={() => setDetailItem(null)} footer={null} width={600}>
        {detailItem && (
          <Row gutter={20}>
            <Col xs={12}>
              {detailItem.Product_Image_URL
                ? <Image src={detailItem.Product_Image_URL} style={{ width: '100%', borderRadius: 8 }} />
                : <div style={{ height: 200, background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8 }}>
                    <GoldOutlined style={{ fontSize: 64, color: '#d9d9d9' }} />
                  </div>
              }
              <div ref={uploadRef}>
              <Upload beforeUpload={file => { uploadMutation.mutate({ file, articleNo: detailItem.Article_Number }); return false; }}
                showUploadList={false} accept="image/*">
                <Button block size="small" icon={<UploadOutlined />} style={{ marginTop: 8 }} loading={uploadMutation.isPending}>
                  Upload Image
                </Button>
              </Upload>
              </div>
            </Col>
            <Col xs={12}>
              <Space direction="vertical" style={{ width: '100%' }} size={6}>
                {[
                  { label: 'Article No', value: detailItem.Article_Number },
                  { label: 'Type', value: detailItem.Type_Name },
                  { label: 'Purity', value: detailItem.Purity_Code },
                  { label: 'Gross Weight', value: formatWeight(detailItem.Gross_Weight) },
                  { label: 'Net Gold Weight', value: formatWeight(detailItem.Net_Gold_Weight), bold: true, color: '#3FC6E8' },
                  { label: 'Stone Weight', value: formatWeight(detailItem.Stone_Weight) },
                  { label: 'Gold Rate', value: `₹${detailItem.Current_Gold_Rate}/g` },
                  { label: 'Making Charges', value: formatCurrency(detailItem.Final_Making_Charge_Total) },
                  { label: 'MRP', value: formatCurrency(detailItem.Total_Price), bold: true, color: '#3FC6E8' },
                  { label: 'HUID', value: detailItem.HUID_Number || '-' },
                  { label: 'Location', value: detailItem.Physical_Location || '-' },
                ].map(r => (
                  <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f5f5f5', paddingBottom: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>{r.label}</Text>
                    <Text style={{ fontSize: 12, fontWeight: r.bold ? 700 : 400, color: r.color || '#333' }}>{r.value}</Text>
                  </div>
                ))}
              </Space>
              <Button type="primary" block style={{ marginTop: 12, background: '#3FC6E8', borderColor: '#3FC6E8' }}
                onClick={() => { setOrderItems(p => [...p, { article_number: detailItem.Article_Number, name: detailItem.Type_Name, price: detailItem.Total_Price, qty: 1 }]); setDetailItem(null); message.success('Added to order list.'); }}>
                + Add to Order
              </Button>
            </Col>
          </Row>
        )}
      </Modal>

      {/* ── Create Order Drawer ────────────────────────────────────────── */}
      <Drawer title="📦 Create Order" open={orderDrawer} onClose={() => setOrderDrawer(false)} width={400}>
        <Form form={orderForm} layout="vertical" onFinish={v => orderMutation.mutate({ ...v, items: orderItems })}>
          <Form.Item name="customer_name" label="Customer Name" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="customer_mobile" label="Mobile" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} /></Form.Item>
          <Title level={5}>Order Items ({orderItems.length})</Title>
          {orderItems.map((item, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid #f5f5f5', fontSize: 12 }}>
              <Text>{item.name} — {item.article_number}</Text>
              <Space>
                <Text strong>{formatCurrency(item.price)}</Text>
                <Button size="small" danger type="text" onClick={() => setOrderItems(p => p.filter((_, j) => j !== i))}>×</Button>
              </Space>
            </div>
          ))}
          <Button type="primary" htmlType="submit" block size="large" loading={orderMutation.isPending}
            style={{ marginTop: 16, background: '#3FC6E8', borderColor: '#3FC6E8' }}>
            Submit Order
          </Button>
        </Form>
      </Drawer>

      <PageTour steps={tourSteps} />
    </div>
  );
}
