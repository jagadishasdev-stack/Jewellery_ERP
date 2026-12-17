import React, { useState, useRef } from 'react';
import {
  Table, Button, Tag, Space, Typography, Card, Modal, Form, Input, Select,
  InputNumber, message, Tabs, Row, Col, Popconfirm, Empty, Switch, Drawer, Divider,
} from 'antd';
import { PlusOutlined, UserOutlined, EditOutlined, StopOutlined, CheckCircleOutlined, IdcardOutlined, GoldOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { karigarApi, purchaseApi, reportsApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import { useActionShortcuts } from '../../hooks/useActionShortcuts';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { Option } = Select;

const VENDOR_FORM_FIELDS = (
  <>
    <Form.Item name="Vendor_Name" label="Name" rules={[{ required: true }]}>
      <Input />
    </Form.Item>
    <Form.Item name="Vendor_Type" label="Type" rules={[{ required: true }]}>
      <Select>
        <Option value="Karigar">Karigar (Goldsmith)</Option>
        <Option value="Supplier">Supplier</Option>
        <Option value="Both">Both</Option>
      </Select>
    </Form.Item>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="Mobile_1" label="Mobile" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="Mobile_2" label="Mobile (alt)">
          <Input />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="Contact_Person" label="Contact Person">
          <Input />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="Email" label="Email">
          <Input />
        </Form.Item>
      </Col>
    </Row>
    <Form.Item name="Address_Line1" label="Address">
      <Input />
    </Form.Item>
    <Row gutter={12}>
      <Col span={8}>
        <Form.Item name="City" label="City">
          <Input />
        </Form.Item>
      </Col>
      <Col span={8}>
        <Form.Item name="State" label="State">
          <Input />
        </Form.Item>
      </Col>
      <Col span={8}>
        <Form.Item name="Pincode" label="Pincode">
          <Input />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="GST_No" label="GSTIN">
          <Input />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="PAN_No" label="PAN">
          <Input />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="Credit_Limit" label="Credit Limit (₹)">
          <InputNumber style={{ width: '100%' }} min={0} />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="Credit_Days" label="Credit Days">
          <InputNumber style={{ width: '100%' }} min={0} />
        </Form.Item>
      </Col>
    </Row>
    <Form.Item name="Karigar_Skill" label="Karigar Skill">
      <Select allowClear>
        <Option value="Gold">Gold</Option>
        <Option value="Silver">Silver</Option>
        <Option value="Diamond">Diamond</Option>
      </Select>
    </Form.Item>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="Karigar_Wastage_Allowed_Percent" label="Wastage Allowed (%)">
          <InputNumber style={{ width: '100%' }} min={0} max={20} step={0.5} />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="Karigar_Daily_Capacity" label="Daily Capacity (g)">
          <InputNumber style={{ width: '100%' }} min={0} />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="Bank_Account_No" label="Bank Account No">
          <Input />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="IFSC_Code" label="IFSC Code">
          <Input />
        </Form.Item>
      </Col>
    </Row>
    <Form.Item name="Notes" label="Notes">
      <Input.TextArea rows={2} />
    </Form.Item>
  </>
);

// One place to see everything about a single karigar/vendor — their gold
// issue history, every repair job ever assigned to them, and how many
// ornaments they're on record as having originally made — instead of
// hunting across the Vendors list, Karigar Outstanding tab, and Repair
// Orders page separately.
const ISSUE_STATUS_COLOR = { Issued: 'blue', Partial: 'orange', Completed: 'green' };
const REPAIR_STATUS_COLOR = { Received: 'blue', 'In-Progress': 'orange', Ready: 'purple', Delivered: 'green', Cancelled: 'red' };

function KarigarProfileDrawer({ vendorId, onClose }) {
  const { data, isLoading } = useQuery({
    queryKey: ['karigar-profile', vendorId],
    queryFn: () => karigarApi.getProfile(vendorId).then((r) => r.data.data),
    enabled: !!vendorId,
  });

  const karigar = data?.karigar;
  const summary = data?.summary || {};

  const issueColumns = [
    { title: 'Issue #', dataIndex: 'Issue_Number', render: (v) => <Text style={{ fontSize: 12 }}>{v}</Text> },
    { title: 'Date', dataIndex: 'Issue_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Issued (g)', dataIndex: 'Gold_Weight_Issued', render: (v, r) => `${parseFloat(v).toFixed(3)} ${r.Purity_Code || ''}` },
    { title: 'Returned (g)', dataIndex: 'Returned_Weight', render: (v) => parseFloat(v || 0).toFixed(3) },
    { title: 'Wastage (g)', dataIndex: 'Wastage_Used', render: (v) => parseFloat(v || 0).toFixed(3) },
    { title: 'Status', dataIndex: 'Status', render: (v, r) => (
      <Space size={4}>
        <Tag color={ISSUE_STATUS_COLOR[v] || 'default'}>{v}</Tag>
        {v === 'Completed' && (r.Is_Settled ? <Tag color="green">Settled</Tag> : <Tag color="red">Unsettled</Tag>)}
      </Space>
    ) },
  ];

  const repairColumns = [
    { title: 'Job Card', dataIndex: 'Job_Card_Number', render: (v) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Customer', dataIndex: 'Customer_Name', render: (v) => v || '-' },
    { title: 'Item', dataIndex: 'Item_Description', render: (v) => <Text ellipsis style={{ maxWidth: 150 }}>{v}</Text> },
    { title: 'Category', dataIndex: 'Category_Name', render: (v) => v ? <Tag>{v}</Tag> : '-' },
    { title: 'Received', dataIndex: 'Received_Date', render: (v) => v ? dayjs(v).format('DD-MMM-YYYY') : '-' },
    { title: 'Charges', dataIndex: 'Total_Charge', render: (v) => formatCurrency(v) },
    { title: 'Status', dataIndex: 'Status', render: (v) => <Tag color={REPAIR_STATUS_COLOR[v] || 'default'}>{v}</Tag> },
  ];

  return (
    <Drawer title={karigar ? `👤 ${karigar.Vendor_Name}` : 'Karigar Profile'} open={!!vendorId} onClose={onClose} width={760} destroyOnClose>
      {isLoading || !karigar ? <Text type="secondary">Loading...</Text> : (
        <div>
          <Space size={8} style={{ marginBottom: 4 }}>
            <Tag color={karigar.Vendor_Type === 'Karigar' ? 'orange' : karigar.Vendor_Type === 'Supplier' ? 'blue' : 'purple'}>{karigar.Vendor_Type}</Tag>
            <Text type="secondary">{karigar.Vendor_Code}</Text>
            {karigar.Mobile_1 && karigar.Mobile_1 !== '0000000000' && <Text type="secondary">· {karigar.Mobile_1}</Text>}
            {karigar.Karigar_Skill && <Tag>{karigar.Karigar_Skill}</Tag>}
          </Space>

          <Row gutter={[12, 12]} style={{ marginTop: 16, marginBottom: 8 }}>
            <KPICard title="Wages Payable" value={summary.wagesPayable || 0} formatter={(v) => `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              color={(summary.wagesPayable || 0) > 0 ? '#cf1322' : '#3FC6E8'} span={{ xs: 12, sm: 8 }} animDelay={0} />
            <KPICard title="Open Gold Issues" value={summary.openIssues || 0} color="#3FC6E8" span={{ xs: 12, sm: 8 }} animDelay={40} />
            <KPICard title="Items Made (on record)" value={summary.itemsMade || 0} color="#722ed1" span={{ xs: 12, sm: 8 }} animDelay={80} />
            <KPICard title="Repair Jobs Pending" value={summary.repairPending || 0} color={summary.repairPending ? '#fa8c16' : '#3FC6E8'} span={{ xs: 12, sm: 8 }} animDelay={120} />
            <KPICard title="Repair Jobs Ready" value={summary.repairReady || 0} color={summary.repairReady ? '#52c41a' : '#3FC6E8'} span={{ xs: 12, sm: 8 }} animDelay={160} />
            <KPICard title="Repair Jobs Delivered" value={summary.repairDelivered || 0} color="#1890ff" span={{ xs: 12, sm: 8 }} animDelay={200} />
          </Row>

          <Divider orientation="left" style={{ fontSize: 13 }}>🛠️ Repair Orders Assigned to This Karigar</Divider>
          <Table bordered columns={repairColumns} dataSource={data?.repairOrders || []} rowKey="Repair_ID" size="middle"
            pagination={{ pageSize: 10 }} scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty description="No repair jobs assigned to this karigar yet." /> }} />

          <Divider orientation="left" style={{ fontSize: 13, marginTop: 20 }}>🥇 Gold Issue History</Divider>
          <Table bordered columns={issueColumns} dataSource={data?.issues || []} rowKey="Issue_ID" size="middle"
            pagination={{ pageSize: 10 }} scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty description="No gold has been issued to this karigar yet." /> }} />
        </div>
      )}
    </Drawer>
  );
}

function VendorsTab() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null); // vendor row being edited, or null for Add
  const [showInactive, setShowInactive] = useState(false);
  const [profileId, setProfileId] = useState(null);
  const [form] = Form.useForm();
  const qc = useQueryClient();

  const addBtnRef = useRef(null);
  const tableRef = useRef(null);
  const tourSteps = [
    { title: '1. Karigars & Vendors List', description: 'Every goldsmith and supplier you work with is listed here, along with their current balance — how much gold/money is outstanding with them.', target: () => tableRef.current },
    { title: '2. Add Karigar/Vendor', description: 'Click here to register a new goldsmith or supplier — set their skill, wastage allowance, GSTIN and bank details.', target: () => addBtnRef.current },
    { title: '3. Edit, Deactivate & Outstanding', description: 'Use the pencil icon to correct details any time, and the stop icon to retire a vendor once their balance is settled. The Karigar Outstanding and Supplier Outstanding tabs above show who you owe money to.' },
  ];

  const { data: vendors, isLoading } = useQuery({
    queryKey: ['vendors', 'all', showInactive],
    queryFn: () => karigarApi.getVendors({ includeInactive: showInactive }).then((r) => r.data.data),
  });

  const createMutation = useMutation({
    mutationFn: (data) => karigarApi.createVendor(data),
    onSuccess: () => {
      message.success('Vendor/Karigar added!');
      qc.invalidateQueries({ queryKey: ['vendors'] });
      closeModal();
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to add.'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, ...data }) => karigarApi.updateVendor(id, data),
    onSuccess: () => {
      message.success('Vendor updated.');
      qc.invalidateQueries({ queryKey: ['vendors'] });
      closeModal();
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to update.'),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id) => karigarApi.deactivateVendor(id),
    onSuccess: () => { message.success('Vendor deactivated.'); qc.invalidateQueries({ queryKey: ['vendors'] }); },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to deactivate.'),
  });

  const reactivateMutation = useMutation({
    mutationFn: (id) => karigarApi.reactivateVendor(id),
    onSuccess: () => { message.success('Vendor reactivated.'); qc.invalidateQueries({ queryKey: ['vendors'] }); },
  });

  const openAdd = () => { setEditingVendor(null); form.resetFields(); setModalOpen(true); };
  const openEdit = (vendor) => { setEditingVendor(vendor); form.setFieldsValue(vendor); setModalOpen(true); };
  const closeModal = () => { setModalOpen(false); setEditingVendor(null); form.resetFields(); };

  useActionShortcuts({
    onNew: openAdd,
    onSave: () => modalOpen && form.submit(),
    onCancel: () => modalOpen && closeModal(),
  });

  const columns = [
    { title: 'Code', dataIndex: 'Vendor_Code', width: 120 },
    {
      title: 'Name',
      dataIndex: 'Vendor_Name',
      render: (v, r) => (
        <Space>
          <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#3FC6E820', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <UserOutlined style={{ color: '#3FC6E8' }} />
          </div>
          <div>
            <Text strong>{v}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: 11 }}>{r.Mobile_1}</Text>
          </div>
        </Space>
      ),
    },
    {
      title: 'Type',
      dataIndex: 'Vendor_Type',
      render: (v) => <Tag color={v === 'Karigar' ? 'orange' : v === 'Supplier' ? 'blue' : 'purple'}>{v}</Tag>,
    },
    { title: 'GSTIN', dataIndex: 'GST_No', render: (v) => v || '-' },
    { title: 'Skill', dataIndex: 'Karigar_Skill', render: (v) => v || '-' },
    { title: 'Balance', dataIndex: 'Current_Balance', render: (v) => formatCurrency(v) },
    {
      title: 'Status',
      dataIndex: 'Is_Active',
      render: (v) => <Tag color={v ? 'green' : 'red'}>{v ? 'Active' : 'Inactive'}</Tag>,
    },
    {
      title: 'Actions',
      render: (_, r) => (
        <Space>
          <Button size="small" icon={<IdcardOutlined />} onClick={() => setProfileId(r.Vendor_ID)} title="View profile" />
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} />
          {r.Is_Active ? (
            <Popconfirm title="Deactivate this vendor?" description="Requires a zero balance and no open karigar issues." onConfirm={() => deactivateMutation.mutate(r.Vendor_ID)}>
              <Button size="small" danger icon={<StopOutlined />} />
            </Popconfirm>
          ) : (
            <Button size="small" icon={<CheckCircleOutlined />} onClick={() => reactivateMutation.mutate(r.Vendor_ID)} />
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        <Space>
          <Text>Show inactive</Text>
          <Switch checked={showInactive} onChange={setShowInactive} />
        </Space>
        <Button ref={addBtnRef} type="primary" size="large" icon={<PlusOutlined />}
          style={{ background: '#3FC6E8', borderColor: '#3FC6E8', fontWeight: 600 }}
          onClick={openAdd}>
          Add Karigar/Vendor
        </Button>
      </div>

      <div ref={tableRef}>
        <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
          <Table
            bordered
            scroll={{ x: 'max-content' }}
            columns={columns}
            dataSource={vendors || []}
            loading={isLoading}
            rowKey="Vendor_ID"
            size="middle"
            pagination={{ pageSize: 20 }}
          />
        </Card>
      </div>

      <Modal title={editingVendor ? `Edit ${editingVendor.Vendor_Name}` : 'Add Karigar / Vendor'}
        open={modalOpen} onCancel={closeModal} footer={null} destroyOnClose width={640}>
        <Form form={form} layout="vertical"
          onFinish={(v) => editingVendor ? updateMutation.mutate({ id: editingVendor.Vendor_ID, ...v }) : createMutation.mutate(v)}>
          {VENDOR_FORM_FIELDS}
          <Button type="primary" htmlType="submit" block loading={createMutation.isPending || updateMutation.isPending}
            style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
            {editingVendor ? 'Save Changes' : 'Save'}
          </Button>
        </Form>
      </Modal>

      <KarigarProfileDrawer vendorId={profileId} onClose={() => setProfileId(null)} />

      <PageTour steps={tourSteps} />
    </div>
  );
}

function KarigarOutstandingTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['karigar-outstanding'],
    queryFn: () => karigarApi.getOutstanding().then((r) => r.data.data || []),
  });

  const columns = [
    { title: 'Karigar', dataIndex: 'Vendor_Name', render: (v, r) => <div><Text strong>{v}</Text><br /><Text type="secondary" style={{ fontSize: 11 }}>{r.Vendor_Code}</Text></div> },
    { title: 'Mobile', dataIndex: 'Mobile_1' },
    { title: 'Gold With Karigar (open issues)', dataIndex: 'gold_with_karigar_value', render: (v) => formatCurrency(v) },
    { title: 'Open Issues', dataIndex: 'open_issues', align: 'center' },
    { title: 'Wages Payable (unsettled)', dataIndex: 'wages_payable', render: (v) => <Text strong style={{ color: parseFloat(v) > 0 ? '#ff4d4f' : undefined }}>{formatCurrency(v)}</Text> },
    { title: 'Unsettled Issues', dataIndex: 'unsettled_completed_issues', align: 'center' },
  ];

  return (
    <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
      <Table
        bordered
        scroll={{ x: 'max-content' }}
        columns={columns}
        dataSource={(data || []).filter((r) => parseFloat(r.gold_with_karigar_value) > 0 || parseFloat(r.wages_payable) > 0)}
        loading={isLoading}
        rowKey="Vendor_ID"
        size="middle"
        pagination={{ pageSize: 20 }}
        locale={{ emptyText: <Empty description="Nothing outstanding with any karigar." /> }}
      />
    </Card>
  );
}

function SupplierOutstandingTab() {
  const [payModal, setPayModal] = useState(null);
  const [payForm] = Form.useForm();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['supplier-outstanding'],
    queryFn: () => reportsApi.supplierOutstanding().then((r) => r.data.data || []),
  });

  const paySupplierMutation = useMutation({
    mutationFn: ({ id, ...body }) => purchaseApi.paySupplier(id, body),
    onSuccess: () => {
      message.success('Payment recorded.');
      qc.invalidateQueries({ queryKey: ['supplier-outstanding'] });
      qc.invalidateQueries({ queryKey: ['supplier-open-invoices'] });
      setPayModal(null);
      payForm.resetFields();
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to record payment.'),
  });

  const OpenInvoicesRow = ({ record }) => {
    const { data: invoices, isLoading: invLoading } = useQuery({
      queryKey: ['supplier-open-invoices', record.Supplier_ID],
      queryFn: () => purchaseApi.getAll({ supplierId: record.Supplier_ID, limit: 100 })
        .then((r) => (r.data.data?.items || []).filter((p) => ['Partial', 'Pending'].includes(p.Payment_Status))),
    });
    const cols = [
      { title: 'Purchase No', dataIndex: 'Purchase_Number' },
      { title: 'Date', dataIndex: 'Purchase_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
      { title: 'Total', dataIndex: 'Total_Amount', render: (v) => formatCurrency(v) },
      { title: 'Paid', dataIndex: 'Amount_Paid', render: (v) => formatCurrency(v) },
      { title: 'Balance', dataIndex: 'Balance_Amount', render: (v) => <Text strong style={{ color: '#ff4d4f' }}>{formatCurrency(v)}</Text> },
      {
        title: '', render: (_, inv) => (
          <Button size="small" type="primary" style={{ background: '#52c41a', borderColor: '#52c41a' }}
            onClick={() => setPayModal(inv)}>Pay</Button>
        ),
      },
    ];
    return <Table bordered columns={cols} dataSource={invoices || []} loading={invLoading} rowKey="Purchase_ID" size="middle" pagination={false} />;
  };

  const columns = [
    { title: 'Supplier', dataIndex: 'Vendor_Name', render: (v, r) => <div><Text strong>{v}</Text><br /><Text type="secondary" style={{ fontSize: 11 }}>{r.Vendor_Code}</Text></div> },
    { title: 'Mobile', dataIndex: 'Mobile_1' },
    { title: 'Total Purchases', dataIndex: 'total_purchases', render: (v) => formatCurrency(v) },
    { title: 'Paid', dataIndex: 'total_paid', render: (v) => formatCurrency(v) },
    { title: 'Outstanding', dataIndex: 'outstanding', render: (v) => <Text strong style={{ color: '#ff4d4f' }}>{formatCurrency(v)}</Text> },
    { title: 'Last Purchase', dataIndex: 'last_purchase_date', render: (v) => v ? dayjs(v).format('DD-MMM-YYYY') : '-' },
  ];

  return (
    <>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <Table
          bordered
          scroll={{ x: 'max-content' }}
          columns={columns}
          dataSource={data || []}
          loading={isLoading}
          rowKey="Supplier_ID"
          size="middle"
          pagination={{ pageSize: 20 }}
          expandable={{ expandedRowRender: (record) => <OpenInvoicesRow record={record} /> }}
          locale={{ emptyText: <Empty description="No outstanding balance with any supplier." /> }}
        />
      </Card>

      <Modal title={`💰 Pay Supplier — ${payModal?.Purchase_Number}`}
        open={!!payModal} onCancel={() => { setPayModal(null); payForm.resetFields(); }} footer={null} destroyOnClose>
        {payModal && (
          <Form form={payForm} layout="vertical"
            initialValues={{ Amount: parseFloat(payModal.Balance_Amount || 0), Payment_Mode: 'Cash' }}
            onFinish={(v) => paySupplierMutation.mutate({ id: payModal.Purchase_ID, ...v })}>
            <Text type="secondary">Outstanding balance: <Text strong style={{ color: '#ff4d4f' }}>{formatCurrency(payModal.Balance_Amount)}</Text></Text>
            <Form.Item name="Amount" label="Amount Paid (₹)" style={{ marginTop: 12 }}
              rules={[{ required: true, message: 'Amount is required.' }, {
                validator: (_, v) => v > parseFloat(payModal.Balance_Amount) + 0.01
                  ? Promise.reject('Cannot exceed the outstanding balance.') : Promise.resolve(),
              }]}>
              <InputNumber style={{ width: '100%' }} min={0.01} max={parseFloat(payModal.Balance_Amount)} precision={2} />
            </Form.Item>
            <Form.Item name="Payment_Mode" label="Payment Mode" rules={[{ required: true }]}>
              <Select options={['Cash', 'UPI', 'Debit Card', 'Credit Card', 'NEFT', 'RTGS', 'IMPS', 'Bank Transfer', 'Cheque'].map(m => ({ value: m, label: m }))} />
            </Form.Item>
            <Form.Item name="Payment_Reference" label="Reference (optional)">
              <Input placeholder="UTR / transaction ID / cheque number" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={paySupplierMutation.isPending}
              style={{ background: '#52c41a', borderColor: '#52c41a', fontWeight: 700 }}>
              Record Payment
            </Button>
          </Form>
        )}
      </Modal>
    </>
  );
}

export default function KarigarListPage() {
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
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Karigars, Suppliers &amp; Dealers</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Goldsmiths and suppliers you work with, plus who owes what — gold or money</Text>
          </div>
        </Space>
      </div>

      <Tabs
        size="large"
        defaultActiveKey="vendors"
        items={[
          { key: 'vendors', label: 'Vendors', children: <VendorsTab /> },
          { key: 'karigar-outstanding', label: 'Karigar Outstanding', children: <KarigarOutstandingTab /> },
          { key: 'supplier-outstanding', label: 'Supplier Outstanding', children: <SupplierOutstandingTab /> },
        ]}
      />
    </div>
  );
}
