import React, { useState, useRef } from 'react';
import {
  Table, Button, Input, Typography, Card, Tag, Space, Modal,
  Form, Select, DatePicker, message, Avatar, Drawer, Descriptions,
  List, Row, Col,
} from 'antd';
import { PlusOutlined, UserOutlined, HistoryOutlined, EditOutlined, TeamOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { customersApi, goldSavingsApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import { decodeGstin } from '../../utils/gstin';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import { useActionShortcuts } from '../../hooks/useActionShortcuts';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { Option } = Select;

export default function CustomersPage() {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  // Server route (PUT /customers/:id) and client API helper (customersApi.update)
  // already existed, unused — Add was the only wired path. This adds Edit,
  // reusing the exact same modal/form rather than a second form to maintain.
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [page, setPage] = useState(1);
  const [form] = Form.useForm();
  const [gstHint, setGstHint] = useState(null);
  const qc = useQueryClient();

  // ── GSTIN auto-fill ──────────────────────────────────────────────────────────
  // A GSTIN encodes its own state code + the business's PAN, so both can be
  // filled in for free the moment a complete, valid GSTIN is typed — no
  // external lookup needed (see utils/gstin.js for what it can't do: the
  // registered company name/address aren't encoded in the GSTIN itself).
  // Never overwrites a value the admin already typed into State/PAN.
  // Runs on every keystroke AND on blur — the blur pass is a safety net for
  // anything that lands the final character without a normal keystroke
  // (paste, browser autofill, IME input), so the field still resolves even
  // if one particular onChange event was somehow missed.
  const checkGstin = (value) => {
    if (value.length < 15) {
      setGstHint(null);
      form.setFields([{ name: 'GST_No', errors: [] }]);
      return;
    }
    const decoded = decodeGstin(value);
    if (!decoded?.valid) {
      setGstHint(null);
      form.setFields([{ name: 'GST_No', errors: [decoded?.error || 'Invalid GSTIN.'] }]);
      return;
    }
    form.setFields([{ name: 'GST_No', errors: [] }]);
    if (!form.getFieldValue('State')) form.setFieldValue('State', decoded.stateName);
    if (!form.getFieldValue('PAN_No')) form.setFieldValue('PAN_No', decoded.pan);
    setGstHint(`✓ ${decoded.stateName} · PAN ${decoded.pan}`);
  };
  const handleGstChange = (e) => {
    const value = e.target.value.toUpperCase();
    form.setFieldValue('GST_No', value);
    checkGstin(value);
  };
  const handleGstBlur = () => checkGstin((form.getFieldValue('GST_No') || '').toUpperCase());

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const searchRef = useRef(null);
  const addRef = useRef(null);
  const tableRef = useRef(null);
  const searchInputRef = useRef(null);
  const tourSteps = [
    { title: '1. Search Customers', description: 'Find any customer instantly by their name or mobile number.', target: () => searchRef.current },
    { title: '2. Add Customer', description: 'Register a new customer here — name, mobile, city and customer type (Retail/Wholesale) are used across billing, schemes and reports.', target: () => addRef.current },
    { title: '3. Customer List', description: 'Every customer shows here with their purchase count, total value and loyalty points. Click History on any row to see their full purchase history.', target: () => tableRef.current },
    { title: '4. Purchase History', description: 'Clicking History opens a side panel with every past invoice for that customer, along with their loyalty points and lifetime purchase value.' },
  ];

  const { data, isLoading } = useQuery({
    queryKey: ['customers', search, page],
    queryFn: () => customersApi.getAll({ search, page, limit: 50 }).then((r) => r.data.data),
    keepPreviousData: true,
  });

  const { data: history } = useQuery({
    queryKey: ['customer-history', selectedCustomer?.Customer_ID],
    queryFn: () => customersApi.getHistory(selectedCustomer.Customer_ID).then((r) => r.data.data),
    enabled: !!selectedCustomer,
  });

  // Gold Savings App integration — informational only, never blocks the
  // drawer: a customer with no GSA account, or GSA being unreachable, both
  // just show nothing here (see goldSavingsIntegration.js's own fallback).
  const { data: savings } = useQuery({
    queryKey: ['customer-savings', selectedCustomer?.Mobile_1],
    queryFn: () => goldSavingsApi.getCustomerSavings(selectedCustomer.Mobile_1).then((r) => r.data.data),
    enabled: !!selectedCustomer?.Mobile_1,
    retry: false,
  });

  const createMutation = useMutation({
    mutationFn: (data) => customersApi.create(data),
    onSuccess: () => {
      message.success('Customer added!');
      qc.invalidateQueries(['customers']);
      setModalOpen(false);
      form.resetFields();
      setGstHint(null);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to add customer.'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => customersApi.update(id, data),
    onSuccess: () => {
      message.success('Customer updated!');
      qc.invalidateQueries(['customers']);
      setModalOpen(false);
      setEditingCustomer(null);
      form.resetFields();
      setGstHint(null);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to update customer.'),
  });

  const openHistory = (customer) => {
    setSelectedCustomer(customer);
    setDrawerOpen(true);
  };

  const openEdit = (customer) => {
    setEditingCustomer(customer);
    form.setFieldsValue({
      ...customer,
      Date_Of_Birth: customer.Date_Of_Birth ? dayjs(customer.Date_Of_Birth) : null,
      Anniversary_Date: customer.Anniversary_Date ? dayjs(customer.Anniversary_Date) : null,
    });
    setGstHint(null);
    setModalOpen(true);
  };

  const openAdd = () => {
    setEditingCustomer(null);
    form.resetFields();
    setGstHint(null);
    setModalOpen(true);
  };

  const columns = [
    {
      title: 'Customer',
      render: (_, r) => (
        <Space>
          <Avatar style={{ background: '#3FC6E8' }} icon={<UserOutlined />} />
          <div>
            <Text strong>{r.Customer_Name}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: 11 }}>{r.Customer_Code}</Text>
          </div>
        </Space>
      ),
    },
    { title: 'Mobile', dataIndex: 'Mobile_1' },
    { title: 'City', dataIndex: 'City', render: (v) => v || '-' },
    {
      title: 'Type',
      dataIndex: 'Is_Wholesale',
      render: (v) => <Tag color={v ? 'blue' : 'green'}>{v ? 'Wholesale' : 'Retail'}</Tag>,
    },
    {
      title: 'Category',
      dataIndex: 'Customer_Category',
      render: (v) => {
        const color = { VIP: 'gold', Platinum: 'purple', Gold: 'orange', Silver: 'default', Regular: 'default' }[v] || 'default';
        return <Tag color={color}>{v || 'Regular'}</Tag>;
      },
    },
    { title: 'Purchases', dataIndex: 'Total_Purchase_Count', render: (v) => <Tag>{v || 0} bills</Tag> },
    { title: 'Total Value', dataIndex: 'Total_Purchase_Value', render: (v) => formatCurrency(v) },
    { title: 'Loyalty Pts', dataIndex: 'Loyalty_Points', render: (v) => <Tag color="purple">{parseFloat(v || 0).toFixed(0)}</Tag> },
    {
      title: 'Actions',
      render: (_, r) => (
        <Space size={0}>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(r)}>
            Edit
          </Button>
          <Button type="link" size="small" icon={<HistoryOutlined />} onClick={() => openHistory(r)}>
            History
          </Button>
        </Space>
      ),
    },
  ];

  useActionShortcuts({
    onNew: () => { if (!modalOpen) setModalOpen(true); },
    onSearch: () => searchInputRef.current?.focus(),
    onCancel: () => {
      if (modalOpen) setModalOpen(false);
      else if (drawerOpen) setDrawerOpen(false);
    },
  });

  return (
    <div className="page-wrapper">
      {/* Hero banner */}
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
            <TeamOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Customers</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Every customer across billing, schemes and loyalty, in one place</Text>
          </div>
        </Space>
        <Button
          ref={addRef}
          size="large"
          icon={<PlusOutlined />}
          style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          onClick={openAdd}
        >
          Add Customer
        </Button>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <KPICard title="Total Customers" value={data?.total || 0} icon={<TeamOutlined />} color="#3FC6E8" span={{ xs: 24, sm: 12, md: 8, lg: 6, xl: 6 }} animDelay={0} />
      </Row>

      {/* Search */}
      <div ref={searchRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 16, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <Input.Search
          ref={searchInputRef}
          placeholder="Search by name or mobile number..."
          style={{ maxWidth: 400, width: '100%' }}
          allowClear
          size="large"
          onSearch={(v) => { setSearch(v); setPage(1); }}
          onChange={(e) => !e.target.value && setSearch('')}
        />
      </Card>
      </div>

      {/* Table */}
      <div ref={tableRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <div className="table-responsive">
          <Table
            bordered
            columns={columns}
            dataSource={data?.items || []}
            loading={isLoading}
            rowKey="Customer_ID"
            scroll={{ x: 700 }}
            pagination={{
              total:     data?.total,
              pageSize:  50,
              current:   page,
              onChange:  setPage,
              showTotal: (t) => `${t} customers`,
              showSizeChanger: false,
            }}
            size="middle"
          />
        </div>
      </Card>
      </div>

      {/* Add / Edit Customer Modal — same form for both, differing only in
          which mutation onFinish routes to and the title/button text. */}
      <Modal
        title={<Space><UserOutlined style={{ color: '#3FC6E8' }} /> {editingCustomer ? `Edit ${editingCustomer.Customer_Name}` : 'Add New Customer'}</Space>}
        open={modalOpen}
        onCancel={() => { setModalOpen(false); setEditingCustomer(null); form.resetFields(); setGstHint(null); }}
        footer={null}
        width={580}
        styles={{ body: { paddingTop: 16 } }}
        destroyOnClose
      >
        <Form form={form} layout="vertical" className="erp-form"
          onFinish={(v) => editingCustomer ? updateMutation.mutate({ id: editingCustomer.Customer_ID, data: v }) : createMutation.mutate(v)}>
          <Row gutter={[12, 0]}>
            <Col xs={24} sm={12}>
              <Form.Item name="Customer_Name" label="Full Name" rules={[{ required: true }]}>
                <Input size="large" placeholder="Customer full name" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Mobile_1" label="Mobile Number" rules={[{ required: true }]}>
                <Input size="large" placeholder="10-digit mobile" maxLength={10} />
              </Form.Item>
            </Col>
            {editingCustomer && (
              <Col xs={24} sm={12}>
                <Form.Item name="Customer_Code" label="Customer Code" rules={[{ required: true }]}
                  extra="Must stay unique — changing this doesn't relabel past invoices.">
                  <Input placeholder="Customer code" />
                </Form.Item>
              </Col>
            )}
            <Col xs={24} sm={12}>
              <Form.Item name="Email" label="Email">
                <Input type="email" placeholder="customer@email.com" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Date_Of_Birth" label="Date of Birth">
                <DatePicker style={{ width: '100%' }} format="DD-MMM-YYYY" placeholder="Select DOB" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Anniversary_Date" label="Anniversary">
                <DatePicker style={{ width: '100%' }} format="DD-MMM-YYYY" placeholder="Anniversary date" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Income_Group" label="Income Group">
                <Select allowClear placeholder="Select group">
                  <Option value="High">High</Option>
                  <Option value="Medium">Medium</Option>
                  <Option value="Low">Low</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="City" label="City">
                <Input placeholder="City name" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Is_Wholesale" label="Customer Type" initialValue={false}>
                <Select>
                  <Option value={false}>Retail</Option>
                  <Option value={true}>Wholesale</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Customer_Category" label="Category" initialValue="Regular">
                <Select>
                  <Option value="Regular">Regular</Option>
                  <Option value="Silver">Silver</Option>
                  <Option value="Gold">Gold</Option>
                  <Option value="Platinum">Platinum</Option>
                  <Option value="VIP">VIP</Option>
                </Select>
              </Form.Item>
            </Col>
            {/* Address_Line1/2, State, Pincode, GST_No, PAN_No already existed
                as real columns on tbl_customer_master — this form just never
                surfaced them, so they were silently unreachable everywhere. */}
            <Col xs={24} sm={12}>
              <Form.Item name="Address_Line1" label="Address Line 1">
                <Input placeholder="House/street" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Address_Line2" label="Address Line 2">
                <Input placeholder="Area/landmark" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="State" label="State">
                <Input placeholder="State" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Pincode" label="Pincode">
                <Input placeholder="6-digit PIN" maxLength={6} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="GST_No" label="GSTIN" extra={gstHint ? <Text type="success" style={{ fontSize: 11.5 }}>{gstHint}</Text> : null}>
                <Input placeholder="For business/wholesale customers" maxLength={15} style={{ textTransform: 'uppercase' }}
                  onChange={handleGstChange} onBlur={handleGstBlur} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="PAN_No" label="PAN Number"
                rules={[{ pattern: /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, message: 'Format: ABCDE1234F' }]}>
                <Input placeholder="ABCDE1234F" maxLength={10} style={{ textTransform: 'uppercase' }}
                  onChange={(e) => form.setFieldValue('PAN_No', e.target.value.toUpperCase())} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="Aadhar_Number" label="Aadhar Number (for KYC records)">
                <Input placeholder="12-digit Aadhar" maxLength={12} />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item name="Notes" label="Notes">
                <Input.TextArea rows={2} placeholder="Additional notes..." />
              </Form.Item>
            </Col>
          </Row>
          <Button
            type="primary"
            htmlType="submit"
            block
            size="large"
            loading={editingCustomer ? updateMutation.isPending : createMutation.isPending}
            style={{ background: '#3FC6E8', borderColor: '#3FC6E8', fontWeight: 600, marginTop: 4 }}
          >
            {editingCustomer ? 'Update Customer' : 'Save Customer'}
          </Button>
        </Form>
      </Modal>

      {/* Purchase History Drawer */}
      <Drawer
        title={selectedCustomer ? `${selectedCustomer.Customer_Name} — History` : 'History'}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width="min(520px, 100vw)"
        styles={{ body: { padding: 16 } }}
      >
        {selectedCustomer && (
          <>
            <Descriptions size="small" column={2} bordered style={{ marginBottom: 16, borderRadius: 8, overflow: 'hidden' }}>
              <Descriptions.Item label="Mobile">{selectedCustomer.Mobile_1}</Descriptions.Item>
              <Descriptions.Item label="Loyalty Pts">
                <Tag color="purple">{parseFloat(selectedCustomer.Loyalty_Points || 0).toFixed(0)} pts</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Purchases">{selectedCustomer.Total_Purchase_Count} bills</Descriptions.Item>
              <Descriptions.Item label="Total Value">
                <Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(selectedCustomer.Total_Purchase_Value)}</Text>
              </Descriptions.Item>
            </Descriptions>
            {savings?.found && (
              <Card size="small" style={{ marginBottom: 16, background: '#FFFBEB', borderColor: '#F5D061' }}>
                <Space align="center" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <div>
                    <Text style={{ fontSize: 12, color: '#8A6D1D' }}>Gold Savings App balance</Text>
                    <div><Text strong style={{ fontSize: 16, color: '#8A6D1D' }}>{formatCurrency(savings.currentBalance)}</Text></div>
                  </div>
                  <Tag color="gold">{savings.activeEnrollments} active plan{savings.activeEnrollments === 1 ? '' : 's'}</Tag>
                </Space>
              </Card>
            )}
            <List
              dataSource={history || []}
              locale={{ emptyText: 'No purchase history found' }}
              renderItem={(h) => (
                <List.Item style={{ padding: '10px 0', borderBottom: '1px solid #f5f5f5' }}>
                  <List.Item.Meta
                    title={<Text strong style={{ fontSize: 13 }}>{h.Invoice_Number}</Text>}
                    description={<Text style={{ fontSize: 11, color: '#888' }}>{dayjs(h.Sale_Date).format('DD-MMM-YYYY HH:mm')}</Text>}
                  />
                  <Space direction="vertical" align="end" size={2}>
                    <Text strong style={{ color: '#3FC6E8', fontSize: 13 }}>{formatCurrency(h.Net_Payable_Amount)}</Text>
                    <Tag color={h.Payment_Status === 'Paid' ? 'green' : 'orange'} style={{ margin: 0 }}>{h.Payment_Status}</Tag>
                  </Space>
                </List.Item>
              )}
            />
          </>
        )}
      </Drawer>

      <PageTour steps={tourSteps} />
    </div>
  );
}
