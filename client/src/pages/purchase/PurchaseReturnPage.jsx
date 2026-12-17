import React, { useState, useRef } from 'react';
import {
  Table, Button, Card, Typography, Tag, Space, Modal, Form,
  Input, InputNumber, Select, Row, Col, message, Badge, Empty,
} from 'antd';
import { PlusOutlined, RollbackOutlined, PrinterOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { purchaseReturnApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import { printPurchaseReturnReceipt } from '../../utils/thermalReceipt';
import { useAuthStore } from '../../store/authStore';
import PageTour from '../../components/PageTour';
import { useActionShortcuts } from '../../hooks/useActionShortcuts';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { Option } = Select;

const REASON_COLOR = { 'Customer changed mind': 'blue', 'Wrong valuation': 'red', 'Duplicate entry': 'orange', Other: 'default' };

export default function PurchaseReturnPage() {
  const [createModal, setCreateModal] = useState(false);
  const [form] = Form.useForm();
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const tenant = { Company_Name: user?.companyName, GST_No: user?.gstNo, Phone: user?.phone, Address: user?.address, City: user?.city, Logo_URL: user?.logoUrl };

  // ── Original-purchase lookup (mirrors Sales Return's invoice-lookup UX) ────
  const [purchaseInput, setPurchaseInput] = useState('');
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [selectedDetailId, setSelectedDetailId] = useState(null);

  const selectedItem = (lookupResult?.items || []).find((i) => i.Detail_ID === selectedDetailId);

  const applyItemToForm = (item) => {
    if (!item) return;
    form.setFieldsValue({ Repayment_Amount: parseFloat(item.Total_Line_Value || 0) || undefined });
  };

  const runLookup = async () => {
    if (!purchaseInput.trim()) return;
    setLookupLoading(true);
    setLookupResult(null);
    setSelectedDetailId(null);
    try {
      const res = await purchaseReturnApi.lookupByPurchaseNumber(purchaseInput.trim());
      const data = res.data.data;
      if (!data.items.length) message.warning('Every item on this purchase has already been returned.');
      setLookupResult(data);
      if (data.items.length === 1) {
        setSelectedDetailId(data.items[0].Detail_ID);
        applyItemToForm(data.items[0]);
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'Purchase not found.');
    } finally {
      setLookupLoading(false);
    }
  };

  const onPickDetail = (detailId) => {
    setSelectedDetailId(detailId);
    applyItemToForm((lookupResult?.items || []).find((i) => i.Detail_ID === detailId));
  };

  const newBtnRef = useRef(null);
  const tableRef = useRef(null);
  const tourSteps = [
    { title: '1. New Purchase Return', description: 'Click here when the shop needs to hand a bought item back — look up the purchase, pick which item, and record the amount recovered.', target: () => newBtnRef.current },
    { title: '2. Returns List', description: 'Every return shows here with the original purchase, amount recovered, and reason.', target: () => tableRef.current },
  ];

  const { data: returns, isLoading } = useQuery({
    queryKey: ['purchase-returns'],
    queryFn: () => purchaseReturnApi.getAll().then((r) => r.data.data.items),
  });

  const closeCreateModal = () => {
    setCreateModal(false); form.resetFields();
    setPurchaseInput(''); setLookupResult(null); setSelectedDetailId(null);
  };

  const createMutation = useMutation({
    mutationFn: (data) => purchaseReturnApi.create(data),
    onSuccess: (res) => {
      const returnRow = res.data.data;
      message.success(`Return ${returnRow.Voucher_ID} recorded!`);
      qc.invalidateQueries({ queryKey: ['purchase-returns'] });
      closeCreateModal();
      printPurchaseReturnReceipt(returnRow, tenant).then((printResult) => {
        if (!printResult?.success) message.warning(`Return ${returnRow.Voucher_ID} saved, but the receipt failed to print.`);
      });
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to record return.'),
  });

  useActionShortcuts({
    onNew: () => setCreateModal(true),
    onSave: () => createModal && form.submit(),
    onCancel: () => createModal && closeCreateModal(),
  });

  const todayCount = (returns || []).filter((r) => dayjs(r.Return_Date).isSame(dayjs(), 'day')).length;

  const columns = [
    { title: 'Voucher', dataIndex: 'Voucher_ID', render: (v) => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Date', dataIndex: 'Return_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY') },
    { title: 'Party', dataIndex: 'Party_Name', render: (v) => v || 'Walk-in' },
    { title: 'Item', dataIndex: 'Item_Description', render: (v) => <Text ellipsis style={{ maxWidth: 160 }}>{v}</Text> },
    { title: 'Against Purchase', dataIndex: 'Original_Purchase_Number', render: (v) => <Text style={{ fontSize: 12 }}>{v}</Text> },
    { title: 'Weight', dataIndex: 'Gross_Weight', render: (v) => v ? `${parseFloat(v).toFixed(3)} g` : '-' },
    { title: 'Reason', dataIndex: 'Return_Reason', render: (v) => <Tag color={REASON_COLOR[v] || 'default'}>{v}</Tag> },
    { title: 'Repaid', dataIndex: 'Repayment_Amount', render: (v) => formatCurrency(v) },
    { title: 'Mode', dataIndex: 'Repayment_Mode' },
    {
      title: 'Actions',
      render: (_, r) => (
        <Button size="small" icon={<PrinterOutlined />}
          onClick={() => printPurchaseReturnReceipt(r, tenant).then((res) => {
            if (!res?.success) message.warning('Receipt failed to print — check the printer.');
          })}
          title="Reprint return receipt" />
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
            <RollbackOutlined />
          </div>
          <div>
            <Space align="center">
              <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Purchase Returns</Title>
              {todayCount > 0 && <Badge count={todayCount} style={{ background: '#fff', color: '#3FC6E8' }} />}
            </Space>
            <br />
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Hand a bought item back to its original purchase, and record what was recovered</Text>
          </div>
        </Space>
        <Button ref={newBtnRef} size="large" icon={<PlusOutlined />}
          style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          onClick={() => setCreateModal(true)}>
          New Return
        </Button>
      </div>

      <div ref={tableRef}>
        <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
          <Table
            bordered
            scroll={{ x: 'max-content' }} columns={columns} dataSource={returns || []} loading={isLoading}
            rowKey="Return_ID" size="middle" pagination={{ pageSize: 20 }}
            locale={{ emptyText: <Empty description="No purchase returns recorded yet." /> }} />
        </Card>
      </div>

      {/* Create Modal */}
      <Modal title="↩️ New Purchase Return" open={createModal} onCancel={closeCreateModal} footer={null} width={560} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={(v) => createMutation.mutate({
          ...v,
          Original_Purchase_Number: purchaseInput.trim(),
          Original_Detail_ID: selectedDetailId,
        })}>
          <Form.Item label="Original Purchase Number" required>
            <Space.Compact style={{ width: '100%' }}>
              <Input
                placeholder="e.g. PUR-MADHURISKHT-20260801-0012"
                value={purchaseInput}
                onChange={(e) => setPurchaseInput(e.target.value)}
                onPressEnter={runLookup}
              />
              <Button loading={lookupLoading} onClick={runLookup}>Find</Button>
            </Space.Compact>
          </Form.Item>

          {lookupResult && (
            <Card size="small" style={{ marginBottom: 16, background: '#fafafa' }}>
              <Text style={{ fontSize: 12, color: '#888' }}>
                Bought {dayjs(lookupResult.Purchase_Date).format('DD-MMM-YYYY')} from {lookupResult.Party_Name || 'Walk-in'}
              </Text>
              {lookupResult.items.length > 0 ? (
                <Select style={{ width: '100%', marginTop: 8 }} placeholder="Which item is being returned?"
                  value={selectedDetailId} onChange={onPickDetail}>
                  {lookupResult.items.map((i) => (
                    <Option key={i.Detail_ID} value={i.Detail_ID}>
                      {i.Item_Description} — {formatCurrency(i.Total_Line_Value)}
                    </Option>
                  ))}
                </Select>
              ) : (
                <div style={{ marginTop: 8 }}><Text type="secondary">Nothing left on this purchase to return.</Text></div>
              )}
            </Card>
          )}

          {selectedItem && (
            <Row gutter={12} style={{ marginBottom: 4, fontSize: 12, color: '#888' }}>
              <Col span={8}>Gross Wt: <Text strong>{parseFloat(selectedItem.Gross_Weight || 0).toFixed(3)} g</Text></Col>
              <Col span={8}>Rate: <Text strong>{formatCurrency(selectedItem.Gold_Rate)}/g</Text></Col>
              <Col span={8}>Paid: <Text strong>{formatCurrency(selectedItem.Total_Line_Value)}</Text></Col>
            </Row>
          )}

          <Form.Item name="Metal_Type" label="Metal Type" initialValue="Gold" style={{ marginTop: 12 }}>
            <Select>
              {['Gold', 'Silver', 'Platinum', 'Diamond'].map((m) => <Option key={m} value={m}>{m}</Option>)}
            </Select>
          </Form.Item>

          <Row gutter={16}>
            <Col xs={12}>
              <Form.Item name="Return_Reason" label="Return Reason" rules={[{ required: true }]}>
                <Select placeholder="Why is this being returned?">
                  <Option value="Customer changed mind">Customer changed mind</Option>
                  <Option value="Wrong valuation">Wrong valuation</Option>
                  <Option value="Duplicate entry">Duplicate entry</Option>
                  <Option value="Other">Other</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={12}>
              <Form.Item name="Repayment_Mode" label="Repayment Mode" rules={[{ required: true }]} initialValue="Cash">
                <Select>
                  {['Cash', 'UPI', 'Bank Transfer', 'Cheque'].map((m) => <Option key={m} value={m}>{m}</Option>)}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="Repayment_Amount" label="Amount Recovered (₹)" rules={[{ required: true }]}>
            <InputNumber style={{ width: '100%' }} min={0} />
          </Form.Item>

          <Form.Item name="Return_Notes" label="Notes (optional)">
            <Input.TextArea rows={2} placeholder="Any extra detail about this return" />
          </Form.Item>

          <Button type="primary" htmlType="submit" block size="large"
            disabled={!selectedDetailId}
            loading={createMutation.isPending}
            style={{ background: '#3FC6E8', borderColor: '#3FC6E8', fontWeight: 700 }}>
            Record Return
          </Button>
        </Form>
      </Modal>

      <PageTour steps={tourSteps} />
    </div>
  );
}
