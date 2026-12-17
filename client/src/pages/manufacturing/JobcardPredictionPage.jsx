/**
 * Jobcard Prediction — manufacturing planning (customer, design, metal,
 * expected weight/completion, karigar, material requirement, estimated
 * wastage/making) that never touches real stock/production until an
 * actual transaction happens elsewhere. Genuinely absent before this —
 * the only prior "Jobcard" concept was Repair's own service job cards.
 */
import React, { useState } from 'react';
import { Table, Card, Button, Modal, Form, Input, InputNumber, Select, DatePicker, Space, Tag, Typography, message } from 'antd';
import { PlusOutlined, FileTextOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { jobcardPredictionApi, customersApi, masterApi, karigarApi } from '../../api/modules';
import { useMetalTypes } from '../../hooks/useMetalTypes';
import { formatWeight, formatCurrency } from '../../utils/calculations';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

const STATUS_COLOR = { Draft: 'default', Confirmed: 'blue', Converted: 'green', Cancelled: 'red' };
const NEXT_STATUS = { Draft: 'Confirmed', Confirmed: 'Converted' };

export default function JobcardPredictionPage() {
  const qc = useQueryClient();
  const { metalTypes } = useMetalTypes();
  const [createOpen, setCreateOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [form] = Form.useForm();

  const { data: rows, isLoading } = useQuery({
    queryKey: ['jobcard-prediction', statusFilter],
    queryFn: () => jobcardPredictionApi.list({ status: statusFilter }).then((r) => r.data.data || []),
  });

  const { data: customers } = useQuery({ queryKey: ['customers-for-jobcard'], queryFn: () => customersApi.getAll({ limit: 500 }).then((r) => r.data.data?.items || []) });
  const { data: designs } = useQuery({ queryKey: ['designs-for-jobcard'], queryFn: () => masterApi.getDesigns().then((r) => r.data.data || []) });
  const { data: karigars } = useQuery({ queryKey: ['karigars-for-jobcard'], queryFn: () => karigarApi.getVendors({ type: 'Karigar' }).then((r) => r.data.data || []) });

  const createMutation = useMutation({
    mutationFn: (data) => jobcardPredictionApi.create({
      ...data,
      Expected_Completion_Date: data.Expected_Completion_Date ? data.Expected_Completion_Date.format('YYYY-MM-DD') : null,
    }),
    onSuccess: (res) => {
      message.success(`${res.data.data.Jobcard_Number} created.`);
      qc.invalidateQueries({ queryKey: ['jobcard-prediction'] });
      setCreateOpen(false);
      form.resetFields();
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to create jobcard prediction.'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }) => jobcardPredictionApi.setStatus(id, status),
    onSuccess: () => { message.success('Status updated.'); qc.invalidateQueries({ queryKey: ['jobcard-prediction'] }); },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to update status.'),
  });

  const columns = [
    { title: 'Jobcard No.', dataIndex: 'Jobcard_Number', render: (v) => <Text code strong>{v}</Text> },
    { title: 'Customer', dataIndex: 'Customer_Name', render: (v) => v || <Text type="secondary">-</Text> },
    { title: 'Design', dataIndex: 'Design_Name', render: (v) => v || <Text type="secondary">-</Text> },
    { title: 'Metal', dataIndex: 'Metal_Type' },
    { title: 'Karigar', dataIndex: 'Karigar_Name', render: (v) => v || <Text type="secondary">Unassigned</Text> },
    { title: 'Expected Wt', dataIndex: 'Expected_Weight', render: (v) => v ? formatWeight(v) : '-' },
    { title: 'Expected By', dataIndex: 'Expected_Completion_Date', render: (v) => v ? dayjs(v).format('DD-MMM-YYYY') : '-' },
    { title: 'Est. Making', dataIndex: 'Estimated_Making_Charge', render: (v) => v ? formatCurrency(v) : '-' },
    { title: 'Status', dataIndex: 'Status', render: (v) => <Tag color={STATUS_COLOR[v]}>{v}</Tag> },
    {
      title: 'Actions',
      render: (_, r) => NEXT_STATUS[r.Status] && (
        <Button size="small" onClick={() => statusMutation.mutate({ id: r.Jobcard_ID, status: NEXT_STATUS[r.Status] })} loading={statusMutation.isPending}>
          Mark {NEXT_STATUS[r.Status]}
        </Button>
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
            <FileTextOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Jobcard Prediction</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Manufacturing planning — estimates only, no stock is touched until a real transaction happens</Text>
          </div>
        </Space>
        <Button size="large" icon={<PlusOutlined />}
          style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          onClick={() => setCreateOpen(true)}>
          New Jobcard
        </Button>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 16, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <Select allowClear size="large" placeholder="All statuses" style={{ width: 200 }} value={statusFilter} onChange={setStatusFilter}
          options={['Draft', 'Confirmed', 'Converted', 'Cancelled'].map((s) => ({ value: s, label: s }))} />
      </Card>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <Table bordered columns={columns} dataSource={rows || []} loading={isLoading} rowKey="Jobcard_ID"
          pagination={{ pageSize: 20 }} size="middle" scroll={{ x: 1000 }} />
      </Card>

      <Modal title="New Jobcard Prediction" open={createOpen} onCancel={() => setCreateOpen(false)} footer={null} width={560} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={(v) => createMutation.mutate(v)}>
          <Space.Compact block style={{ marginBottom: 8 }}>
            <Form.Item name="Customer_ID" label="Customer (optional)" style={{ flex: 1, marginRight: 8 }}>
              <Select allowClear showSearch placeholder="Select customer"
                filterOption={(input, o) => (o?.label ?? '').toLowerCase().includes(input.toLowerCase())}
                options={(customers || []).map((c) => ({ value: c.Customer_ID, label: c.Customer_Name }))} />
            </Form.Item>
          </Space.Compact>
          <Space style={{ display: 'flex', gap: 8 }}>
            <Form.Item name="Design_ID" label="Design" style={{ flex: 1 }}>
              <Select allowClear showSearch placeholder="Select design"
                filterOption={(input, o) => (o?.label ?? '').toLowerCase().includes(input.toLowerCase())}
                options={(designs || []).map((d) => ({ value: d.Design_ID, label: d.Design_Name }))} />
            </Form.Item>
            <Form.Item name="Metal_Type" label="Metal Type" rules={[{ required: true }]} style={{ flex: 1 }}>
              <Select options={metalTypes.map((m) => ({ value: m, label: m }))} />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex', gap: 8 }}>
            <Form.Item name="Karigar_ID" label="Karigar" style={{ flex: 1 }}>
              <Select allowClear showSearch placeholder="Assign karigar"
                filterOption={(input, o) => (o?.label ?? '').toLowerCase().includes(input.toLowerCase())}
                options={(karigars || []).map((k) => ({ value: k.Vendor_ID, label: k.Vendor_Name }))} />
            </Form.Item>
            <Form.Item name="Expected_Completion_Date" label="Expected Completion" style={{ flex: 1 }}>
              <DatePicker style={{ width: '100%' }} format="DD-MMM-YYYY" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex', gap: 8 }}>
            <Form.Item name="Expected_Weight" label="Expected Weight (g)" style={{ flex: 1 }}>
              <InputNumber style={{ width: '100%' }} min={0} step={0.01} />
            </Form.Item>
            <Form.Item name="Estimated_Wastage_Pct" label="Est. Wastage %" style={{ flex: 1 }}>
              <InputNumber style={{ width: '100%' }} min={0} max={100} step={0.1} />
            </Form.Item>
            <Form.Item name="Estimated_Making_Charge" label="Est. Making (₹)" style={{ flex: 1 }}>
              <InputNumber style={{ width: '100%' }} min={0} />
            </Form.Item>
          </Space>
          <Form.Item name="Material_Requirement" label="Material Requirement">
            <Input.TextArea rows={2} placeholder="e.g. 12.5g gold, 4 ruby stones" />
          </Form.Item>
          <Form.Item name="Notes" label="Notes">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={createMutation.isPending} style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
            Create Jobcard Prediction
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
