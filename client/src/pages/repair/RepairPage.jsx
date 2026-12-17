import React, { useState, useRef } from 'react';
import {
  Table, Button, Card, Typography, Tag, Space, Modal, Form,
  Input, InputNumber, Select, DatePicker, Row, Col, Steps, message, Badge,
} from 'antd';
import { PlusOutlined, ToolOutlined, CheckCircleOutlined, PrinterOutlined, ClockCircleOutlined, GoldOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { repairApi, karigarApi, customersApi, simpleMastersApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import { printRepairJobCardReceipt, printRepairDeliveryReceipt } from '../../utils/thermalReceipt';
import { useAuthStore } from '../../store/authStore';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import { useActionShortcuts } from '../../hooks/useActionShortcuts';
import { useF2Lookup } from '../../hooks/useF2Lookup';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { Option } = Select;

const STATUS_STEPS = { Received: 0, 'In-Progress': 1, Ready: 2, Delivered: 3 };
const STATUS_COLOR = { Received: 'blue', 'In-Progress': 'orange', Ready: 'purple', Delivered: 'green', Cancelled: 'red' };

export default function RepairPage() {
  const [createModal, setCreateModal] = useState(false);
  const [detailModal, setDetailModal] = useState(null);
  const [deliverModal, setDeliverModal] = useState(null); // repair row being delivered, or null
  const [filterStatus, setFilterStatus] = useState('');
  const [form] = Form.useForm();
  const [deliverForm] = Form.useForm();
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const tenant = { Company_Name: user?.companyName, GST_No: user?.gstNo, Phone: user?.phone, Address: user?.address, City: user?.city, Logo_URL: user?.logoUrl };

  // ── original-sale/karigar lookup (which karigar made this item?) ────────────
  const [invoiceInput, setInvoiceInput] = useState('');
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [selectedOrnamentId, setSelectedOrnamentId] = useState(null);

  // Fills the form's item fields from one looked-up sale line — called once
  // immediately when a single-item sale resolves, and again whenever staff
  // switches the item on a multi-item sale.
  const applyItemToForm = (item) => {
    if (!item) return;
    form.setFieldsValue({
      Item_Description: [item.Article_Number, item.Type_Name].filter(Boolean).join(' — '),
      Item_Weight: item.Gross_Weight ? parseFloat(item.Gross_Weight) : undefined,
      Purity: item.Purity_Code || undefined,
    });
  };

  const runInvoiceLookup = async () => {
    if (!invoiceInput.trim()) return;
    setLookupLoading(true);
    setLookupResult(null);
    setSelectedOrnamentId(null);
    try {
      const res = await repairApi.lookupByInvoice(invoiceInput.trim());
      const data = res.data.data;
      setLookupResult(data);
      // Customer details and the sold item's weight/purity are already on
      // the original sale — no reason to make staff re-type them.
      form.setFieldsValue({
        Customer_ID: data.Customer_ID || undefined,
        Customer_Name: data.Customer_Name || undefined,
        Customer_Mobile: data.Customer_Mobile || undefined,
      });
      if (data.items.length === 1) {
        setSelectedOrnamentId(data.items[0].Ornament_ID);
        applyItemToForm(data.items[0]);
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'Invoice not found.');
    } finally {
      setLookupLoading(false);
    }
  };

  const onPickOrnament = (ornamentId) => {
    setSelectedOrnamentId(ornamentId);
    applyItemToForm((lookupResult?.items || []).find(i => i.Ornament_ID === ornamentId));
  };

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const filterRef = useRef(null);
  const newBtnRef = useRef(null);
  const tableRef = useRef(null);
  const tourSteps = [
    { title: '1. New Repair Job Card', description: 'Click here whenever a customer brings in an item for repair — record their details, the item, the work needed, and any advance they pay.', target: () => newBtnRef.current },
    { title: '2. Filter by Status', description: 'Narrow the list down to just Received, In-Progress, Ready, Delivered or Cancelled jobs — handy for seeing what still needs attention.', target: () => filterRef.current },
    { title: '3. Repair Orders List', description: 'Every job card shows here with the assigned karigar, expected delivery date, and current status at a glance.', target: () => tableRef.current },
    { title: '4. Manage a Job', description: 'Click Manage on any row to move it through the stages (Received → In-Progress → Ready → Delivered), add technician notes, and set labour/material charges.' },
    { title: '5. Deliver', description: 'Once a job is Ready, a green Deliver button appears on that row — click it when the customer collects their item to close out the job card.' },
  ];

  const { data: repairs, isLoading } = useQuery({
    queryKey: ['repairs', filterStatus],
    queryFn: () => repairApi.getAll({ status: filterStatus || undefined }).then(r => r.data.data.items),
  });

  const { data: karigars } = useQuery({
    queryKey: ['karigars'],
    queryFn: () => karigarApi.getList().then(r => r.data.data),
  });

  const { data: repairCategories } = useQuery({
    queryKey: ['repair-category-master'],
    queryFn: () => simpleMastersApi.getRepairCategories().then(r => r.data.data),
  });

  const createMutation = useMutation({
    mutationFn: (data) => repairApi.create(data),
    onSuccess: (res) => {
      const repair = res.data.data;
      message.success(`Job Card ${repair.Job_Card_Number} created!`);
      qc.invalidateQueries(['repairs']);
      setCreateModal(false);
      // The customer takes this slip away as proof of what was dropped off,
      // the estimate, and any advance — printed the moment the job card
      // exists, same as a POS bill prints right after a sale is saved.
      const karigarName = (karigars || []).find(k => k.Vendor_ID === repair.Assigned_Karigar_ID)?.Vendor_Name;
      printRepairJobCardReceipt(repair, tenant, karigarName).then((printResult) => {
        if (!printResult?.success) {
          message.warning(`Job Card ${repair.Job_Card_Number} saved, but the receipt failed to print — check the printer.`);
        }
      });
      form.resetFields();
      setInvoiceInput(''); setLookupResult(null); setSelectedOrnamentId(null);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed.'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => repairApi.update(id, data),
    onSuccess: () => { message.success('Status updated.'); qc.invalidateQueries(['repairs']); setDetailModal(null); },
  });

  // Used to always post the collected balance as Cash regardless of how
  // the customer actually paid (the deliver call sent no body at all) —
  // a UPI/card repair payment silently inflated the cash drawer, which
  // then showed as a fake shortage at day close. This modal is what
  // actually collects the real amount + payment mode before delivering.
  const deliverMutation = useMutation({
    mutationFn: ({ id, data }) => repairApi.deliver(id, data),
    onSuccess: (res, { data: submitted }) => {
      message.success('Item delivered to customer!');
      qc.invalidateQueries(['repairs']);
      // Final settlement receipt — handed over as the item itself is
      // handed over, so the customer has paperwork for what they paid.
      printRepairDeliveryReceipt(res.data.data, tenant, {
        collected: parseFloat(submitted.Final_Cost || 0), paymentMode: submitted.Payment_Mode,
      }).then((printResult) => {
        if (!printResult?.success) message.warning('Delivered, but the receipt failed to print — check the printer.');
      });
      setDetailModal(null); setDeliverModal(null); deliverForm.resetFields();
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to deliver.'),
  });

  const closeCreateModal = () => {
    setCreateModal(false); form.resetFields();
    setInvoiceInput(''); setLookupResult(null); setSelectedOrnamentId(null);
  };
  const karigarLookup = useF2Lookup();
  useActionShortcuts({
    onNew: () => setCreateModal(true),
    onSave: () => createModal && form.submit(),
    onCancel: () => { if (createModal) closeCreateModal(); else if (detailModal) setDetailModal(null); },
  });

  const pendingCount = (repairs || []).filter(r => ['Received', 'In-Progress'].includes(r.Status)).length;
  const readyCount = (repairs || []).filter(r => r.Status === 'Ready').length;
  const totalCharges = (repairs || []).reduce((s, r) => s + parseFloat(r.Total_Charge || 0), 0);

  const columns = [
    { title: 'Job Card', dataIndex: 'Job_Card_Number', render: v => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Customer', dataIndex: 'Customer_Name', render: (v, r) => v || r.Customer_Name_Direct || '-' },
    { title: 'Item', dataIndex: 'Item_Description', render: v => <Text ellipsis style={{ maxWidth: 150 }}>{v}</Text> },
    { title: 'Category', dataIndex: 'Category_Name', render: v => v ? <Tag>{v}</Tag> : '-' },
    { title: 'Repair Karigar', dataIndex: 'Karigar_Name', render: v => v || 'Unassigned' },
    {
      title: 'Original Maker', dataIndex: 'Original_Karigar_Name',
      render: (v, r) => v
        ? <Tag color="purple">{v}</Tag>
        : (r.Original_Invoice_Number ? <Text type="secondary" style={{ fontSize: 11 }}>Not on record</Text> : '-'),
    },
    { title: 'Expected', dataIndex: 'Expected_Delivery', render: v => v ? dayjs(v).format('DD-MMM') : '-' },
    { title: 'Charges', dataIndex: 'Total_Charge', render: v => formatCurrency(v) },
    {
      title: 'Status',
      dataIndex: 'Status',
      render: v => <Tag color={STATUS_COLOR[v]}>{v}</Tag>,
    },
    {
      title: 'Actions',
      render: (_, r) => (
        <Space>
          <Button size="small" onClick={() => setDetailModal(r)}>Manage</Button>
          <Button size="small" icon={<PrinterOutlined />}
            onClick={() => printRepairJobCardReceipt(r, tenant, r.Karigar_Name).then((res) => {
              if (!res?.success) message.warning('Receipt failed to print — check the printer.');
            })}
            title="Reprint intake receipt" />
          {r.Status === 'Ready' && (
            <Button size="small" type="primary" icon={<CheckCircleOutlined />}
              style={{ background: '#52c41a', borderColor: '#52c41a' }}
              onClick={() => setDeliverModal(r)}>
              Deliver
            </Button>
          )}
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
            <ToolOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Repair Orders</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Job cards from intake to delivery — status, karigar assignment, and charges</Text>
          </div>
        </Space>
        <Button ref={newBtnRef} size="large" icon={<PlusOutlined />}
          style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          onClick={() => setCreateModal(true)}>
          New Repair
        </Button>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <KPICard title="Pending / In-Progress" value={pendingCount} icon={<ClockCircleOutlined />} color="#fa8c16" span={{ xs: 12, sm: 8, md: 6, lg: 6, xl: 6 }} animDelay={0} />
        <KPICard title="Ready for Pickup" value={readyCount} icon={<CheckCircleOutlined />} color="#52c41a" span={{ xs: 12, sm: 8, md: 6, lg: 6, xl: 6 }} animDelay={40} />
        <KPICard title="Total Jobs" value={(repairs || []).length} icon={<ToolOutlined />} color="#3FC6E8" span={{ xs: 12, sm: 8, md: 6, lg: 6, xl: 6 }} animDelay={80} />
        <KPICard title="Total Charges" value={totalCharges} formatter={formatCurrency} icon={<GoldOutlined />} color="#722ed1" span={{ xs: 12, sm: 8, md: 6, lg: 6, xl: 6 }} animDelay={120} />
      </Row>

      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 16, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <div ref={filterRef}>
        <Select value={filterStatus} onChange={setFilterStatus} size="large" style={{ width: 200 }} allowClear placeholder="Filter by status">
          {['Received','In-Progress','Ready','Delivered','Cancelled'].map(s => <Option key={s} value={s}>{s}</Option>)}
        </Select>
        </div>
      </Card>

      <div ref={tableRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <Table
            bordered
            scroll={{ x: "max-content" }} columns={columns} dataSource={repairs || []} loading={isLoading}
          rowKey="Repair_ID" size="middle" pagination={{ pageSize: 20 }} />
      </Card>
      </div>

      {/* Create Modal */}
      <Modal title="New Repair Job Card" open={createModal}
        onCancel={closeCreateModal} footer={null} width={600}>
        <Form form={form} layout="vertical" onFinish={v => createMutation.mutate({
          ...v,
          Original_Invoice_Number: lookupResult ? invoiceInput.trim() : undefined,
          Original_Ornament_ID: lookupResult ? selectedOrnamentId : undefined,
        })}>
          {/* Was this item originally sold by us? If so, find which karigar
              made it — feeds karigar quality-of-work analytics (repair
              rate) in Reports → Karigar Report. Purely informational;
              nothing here blocks creating the job card either way. */}
          <Form.Item label="Original Sale Invoice Number (optional — if we sold this item)">
            <Space.Compact style={{ width: '100%' }}>
              <Input
                placeholder="e.g. INV-DLJ-20260801-0012"
                value={invoiceInput}
                onChange={e => setInvoiceInput(e.target.value)}
                onPressEnter={runInvoiceLookup}
              />
              <Button loading={lookupLoading} onClick={runInvoiceLookup}>Find</Button>
            </Space.Compact>
          </Form.Item>
          {lookupResult && (
            <Card size="small" style={{ marginBottom: 16, background: '#fafafa' }}>
              <Text style={{ fontSize: 12, color: '#888' }}>
                Sold {dayjs(lookupResult.Sale_Date).format('DD-MMM-YYYY')} to {lookupResult.Customer_Name || 'Walk-in'}
              </Text>
              {lookupResult.items.length > 1 ? (
                <Select style={{ width: '100%', marginTop: 8 }} placeholder="Which item is this repair for?"
                  value={selectedOrnamentId} onChange={onPickOrnament}>
                  {lookupResult.items.map(i => (
                    <Option key={i.Ornament_ID} value={i.Ornament_ID}>
                      {i.Article_Number} — {i.Type_Name || 'Item'} — Made by {i.Karigar_Name || 'Unknown'}
                    </Option>
                  ))}
                </Select>
              ) : (
                <div style={{ marginTop: 4 }}>
                  <Text strong>{lookupResult.items[0]?.Article_Number}</Text>
                  {' — Made by '}
                  <Tag color="purple">{lookupResult.items[0]?.Karigar_Name || 'Unknown'}</Tag>
                </div>
              )}
            </Card>
          )}

          <Form.Item name="Customer_ID" hidden><Input /></Form.Item>
          <Row gutter={16}>
            <Col xs={12}>
              <Form.Item name="Customer_Name" label="Customer Name"><Input /></Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item name="Customer_Mobile" label="Mobile"><Input /></Form.Item>
            </Col>
          </Row>
          <Form.Item name="Item_Description" label="Item Description" rules={[{ required: true }]}>
            <Input placeholder="e.g. Gold Necklace — 22K — 15g (customer's item)" />
          </Form.Item>
          <Form.Item name="Category_ID" label="Repair Category (optional)">
            <Select allowClear placeholder="Polishing, Sizing, Stone Setting, ...">
              {(repairCategories || []).map(c => <Option key={c.Category_ID} value={c.Category_ID}>{c.Category_Name}</Option>)}
            </Select>
          </Form.Item>
          <Row gutter={16}>
            <Col xs={8}>
              <Form.Item name="Item_Weight" label="Item Weight (g)">
                <InputNumber style={{ width: '100%' }} step={0.001} />
              </Form.Item>
            </Col>
            <Col xs={8}>
              <Form.Item name="Purity" label="Purity"><Input placeholder="22K" /></Form.Item>
            </Col>
            <Col xs={8}>
              <Form.Item name="Assigned_Karigar_ID" label="Assign Karigar">
                <Select allowClear placeholder="Select karigar (F2 for full list)"
                  open={karigarLookup.open} onDropdownVisibleChange={karigarLookup.onOpenChange} onKeyDown={karigarLookup.onKeyDown}>
                  {(karigars || []).map(k => <Option key={k.Vendor_ID} value={k.Vendor_ID}>{k.Vendor_Name}</Option>)}
                </Select>
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="Repair_Work_Required" label="Work Required (Customer Description)">
            <Input.TextArea rows={2} placeholder="Customer says: Necklace clasp broken, needs fixing" />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={8}>
              <Form.Item name="Estimate_Amount" label="Estimate (₹)"><InputNumber style={{ width: '100%' }} min={0} /></Form.Item>
            </Col>
            <Col xs={8}>
              <Form.Item name="Advance_Paid" label="Advance (₹)" initialValue={0}><InputNumber style={{ width: '100%' }} min={0} /></Form.Item>
            </Col>
            <Col xs={8}>
              <Form.Item name="Expected_Delivery" label="Expected Delivery">
                <DatePicker style={{ width: '100%' }} disabledDate={d => d && d < dayjs()} />
              </Form.Item>
            </Col>
          </Row>
          <Button type="primary" htmlType="submit" block size="large"
            loading={createMutation.isPending}
            style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
            Create Job Card
          </Button>
        </Form>
      </Modal>

      {/* Manage Modal */}
      <Modal
        title={`Manage — ${detailModal?.Job_Card_Number}`}
        open={!!detailModal}
        onCancel={() => setDetailModal(null)}
        footer={null}
        width={500}
      >
        {detailModal && (
          <div>
            <Steps current={STATUS_STEPS[detailModal.Status] || 0} size="small" style={{ marginBottom: 20 }}>
              <Steps.Step title="Received" />
              <Steps.Step title="In-Progress" />
              <Steps.Step title="Ready" />
              <Steps.Step title="Delivered" />
            </Steps>
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <div><Text type="secondary">Item: </Text><Text strong>{detailModal.Item_Description}</Text></div>
              <div><Text type="secondary">Customer: </Text><Text>{detailModal.Customer_Name || detailModal.Cust_Name}</Text></div>
              <div><Text type="secondary">Technician Notes: </Text></div>
              <Input.TextArea rows={2} defaultValue={detailModal.Technician_Notes}
                onChange={e => setDetailModal(prev => ({ ...prev, Technician_Notes: e.target.value }))} />
              <Row gutter={12}>
                {/* Labour_Charge/Material_Charge/Advance_Paid arrive from the
                    API as numeric-typed STRINGS (e.g. '0.00', since pg
                    returns numeric columns as strings) — `(v||0)+(prev.X||0)`
                    on an untouched field silently did STRING concatenation
                    ('100'+'0.00' -> '1000.00'), which Postgres's numeric
                    column then rejected with a 500 on save. parseFloat on
                    every operand fixes it for real numeric addition. */}
                <Col xs={8}><InputNumber placeholder="Labour ₹" style={{ width: '100%' }}
                  defaultValue={detailModal.Labour_Charge}
                  onChange={v => setDetailModal(prev => ({ ...prev, Labour_Charge: v, Total_Charge: parseFloat(v||0) + parseFloat(prev.Material_Charge||0) }))} /></Col>
                <Col xs={8}><InputNumber placeholder="Material ₹" style={{ width: '100%' }}
                  defaultValue={detailModal.Material_Charge}
                  onChange={v => setDetailModal(prev => ({ ...prev, Material_Charge: v, Total_Charge: parseFloat(prev.Labour_Charge||0) + parseFloat(v||0) }))} /></Col>
                <Col xs={8}><Select style={{ width: '100%' }} defaultValue={detailModal.Status}
                  onChange={v => setDetailModal(prev => ({ ...prev, Status: v }))}>
                  {['Received','In-Progress','Ready','Cancelled'].map(s => <Option key={s} value={s}>{s}</Option>)}
                </Select></Col>
              </Row>
              <Button type="primary" block
                style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}
                loading={updateMutation.isPending}
                onClick={() => {
                  const labour = parseFloat(detailModal.Labour_Charge || 0);
                  const material = parseFloat(detailModal.Material_Charge || 0);
                  const total = labour + material;
                  updateMutation.mutate({ id: detailModal.Repair_ID, data: {
                    Status: detailModal.Status, Technician_Notes: detailModal.Technician_Notes,
                    Labour_Charge: labour, Material_Charge: material, Total_Charge: total,
                    Balance_Due: Math.max(0, total - parseFloat(detailModal.Advance_Paid || 0)),
                  }});
                }}>
                Update Status & Charges
              </Button>
              {detailModal.Status === 'Ready' && (
                <Button type="primary" block size="large"
                  style={{ background: '#52c41a', borderColor: '#52c41a' }}
                  onClick={() => setDeliverModal(detailModal)}>
                  ✅ Mark as Delivered
                </Button>
              )}
            </Space>
          </div>
        )}
      </Modal>

      <Modal title={`✅ Deliver — ${deliverModal?.Job_Card_Number}`}
        open={!!deliverModal} onCancel={() => { setDeliverModal(null); deliverForm.resetFields(); }} footer={null} destroyOnClose>
        {deliverModal && (() => {
          const amountDue = Math.max(0, parseFloat(deliverModal.Balance_Due || 0) || ((parseFloat(deliverModal.Total_Charge || 0)) - parseFloat(deliverModal.Advance_Paid || 0)));
          return (
            <Form form={deliverForm} layout="vertical" initialValues={{ Final_Cost: amountDue, Payment_Mode: 'Cash' }}
              onFinish={(v) => deliverMutation.mutate({ id: deliverModal.Repair_ID, data: v })}>
              <Text type="secondary">Balance due: <Text strong>{formatCurrency(amountDue)}</Text></Text>
              <Form.Item name="Final_Cost" label="Amount Collected (₹)" style={{ marginTop: 12 }} rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
              <Form.Item name="Payment_Mode" label="Payment Mode" rules={[{ required: true }]}>
                <Select options={['Cash', 'UPI', 'Debit Card', 'Credit Card', 'NEFT', 'RTGS', 'IMPS', 'Bank Transfer', 'Cheque'].map(m => ({ value: m, label: m }))} />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={deliverMutation.isPending}
                style={{ background: '#52c41a', borderColor: '#52c41a', fontWeight: 700 }}>
                Confirm Delivery
              </Button>
            </Form>
          );
        })()}
      </Modal>

      <PageTour steps={tourSteps} />
    </div>
  );
}
