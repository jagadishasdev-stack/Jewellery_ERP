/**
 * Loyalty Card — Members + Day Sheet. Master/Reports/Utility audit gap:
 * only the points-earning/redemption engine existed before (loyalty
 * slabs, tbl_loyalty_transactions, Loyalty_Points on the customer row) —
 * no card identifier, no member registry, no day sheet. A card number is
 * an identifier tied to that EXISTING points system, not a new tier or
 * benefit engine — no discount tiers invented here, there's no basis for
 * one anywhere in this app today.
 */
import React, { useState } from 'react';
import { Typography, Card, Table, Tabs, Button, Space, Tag, Modal, Form, Select, Input, DatePicker, message, Row, Col } from 'antd';
import { IdcardOutlined, PlusOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { complianceApi, customersApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { Option } = Select;

export default function LoyaltyCardPage() {
  const [activeTab, setActiveTab] = useState('members');
  const [issueOpen, setIssueOpen] = useState(false);
  const [dsDate, setDsDate] = useState(dayjs());
  const [form] = Form.useForm();
  const qc = useQueryClient();

  const { data: members, isLoading: membersLoading } = useQuery({
    queryKey: ['loyalty-card-members'],
    queryFn: () => complianceApi.getLoyaltyCardMembers().then((r) => r.data.data || []),
    enabled: activeTab === 'members',
  });

  const { data: allCustomers } = useQuery({
    queryKey: ['all-customers-loyalty'],
    queryFn: () => customersApi.getAll({ limit: 500 }).then((r) => r.data.data?.items || []),
    enabled: issueOpen,
  });

  const { data: daySheet, isLoading: dsLoading } = useQuery({
    queryKey: ['loyalty-day-sheet', dsDate.format('YYYY-MM-DD')],
    queryFn: () => complianceApi.getLoyaltyDaySheet(dsDate.format('YYYY-MM-DD')).then((r) => r.data.data),
    enabled: activeTab === 'day-sheet',
  });

  const issueMutation = useMutation({
    mutationFn: (data) => complianceApi.issueLoyaltyCard(data),
    onSuccess: (res) => {
      message.success(res.data.message);
      qc.invalidateQueries(['loyalty-card-members']);
      setIssueOpen(false); form.resetFields();
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to issue loyalty card.'),
  });

  const memberCols = [
    { title: 'Customer', dataIndex: 'Customer_Name', render: (v) => <Text strong>{v}</Text> },
    { title: 'Mobile', dataIndex: 'Mobile_1' },
    { title: 'Card Number', dataIndex: 'Loyalty_Card_Number', render: (v) => <Tag color="purple">{v}</Tag> },
    { title: 'Issued', dataIndex: 'Loyalty_Card_Issue_Date', render: (v) => v ? dayjs(v).format('DD-MMM-YYYY') : '-' },
    { title: 'Loyalty Points', dataIndex: 'Loyalty_Points', render: (v) => <Text strong style={{ color: '#3FC6E8' }}>{parseFloat(v || 0)}</Text> },
  ];

  const dsCols = [
    { title: 'Time', dataIndex: 'Created_Date', render: (v) => dayjs(v).format('hh:mm A') },
    { title: 'Customer', dataIndex: 'Customer_Name', render: (v) => v || '-' },
    { title: 'Card Number', dataIndex: 'Loyalty_Card_Number', render: (v) => v ? <Tag color="purple">{v}</Tag> : '-' },
    { title: 'Type', dataIndex: 'Txn_Type', render: (v) => <Tag color={v === 'Earned' ? 'green' : v === 'Redeemed' ? 'blue' : v === 'Expired' ? 'red' : 'default'}>{v}</Tag> },
    { title: 'Points', dataIndex: 'Points' },
    { title: 'Description', dataIndex: 'Description', render: (v) => v || '-' },
  ];

  const tabItems = [
    {
      key: 'members', label: <span>💳 Members</span>,
      children: (
        <Card title="Loyalty Card Members" bodyStyle={{ padding: 0 }} className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 10 }}
          extra={<Button size="small" type="primary" icon={<PlusOutlined />} style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }} onClick={() => setIssueOpen(true)}>Issue Card</Button>}>
          <Table
            bordered scroll={{ x: 'max-content' }} size="middle" loading={membersLoading} rowKey="Customer_ID" pagination={{ pageSize: 20 }}
            dataSource={members || []} columns={memberCols}
            locale={{ emptyText: 'No loyalty cards issued yet.' }}
          />
        </Card>
      ),
    },
    {
      key: 'day-sheet', label: <span>📅 Day Sheet</span>,
      children: (
        <>
          <Card size="small" className="erp-card-elevated" style={{ borderRadius: 10, marginBottom: 16, border: '1px solid var(--ink-300, #d1d5db)' }}>
            <DatePicker size="large" value={dsDate} onChange={(d) => d && setDsDate(d)} format="DD-MMM-YYYY" />
          </Card>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <KPICard title="Points Earned" value={daySheet?.totalEarned || 0} color="#52c41a" span={{ xs: 12, md: 6 }} animDelay={0} />
            <KPICard title="Points Redeemed" value={daySheet?.totalRedeemed || 0} color="#1890ff" span={{ xs: 12, md: 6 }} animDelay={40} />
          </Row>
          <Card title={`Loyalty Transactions — ${dsDate.format('DD-MMM-YYYY')}`} bodyStyle={{ padding: 0 }} className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 10 }}>
            <Table
              bordered scroll={{ x: 'max-content' }} size="middle" loading={dsLoading} rowKey="Loyalty_ID" pagination={{ pageSize: 20 }}
              dataSource={daySheet?.transactions || []} columns={dsCols}
              locale={{ emptyText: 'No loyalty activity on this date.' }}
            />
          </Card>
        </>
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
            <IdcardOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Loyalty Card</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Card identifier on top of the existing points system — Members and daily activity</Text>
          </div>
        </Space>
      </div>
      <Tabs activeKey={activeTab} onChange={setActiveTab} type="card" size="large" items={tabItems} />

      <Modal title="Issue Loyalty Card" open={issueOpen} onCancel={() => { setIssueOpen(false); form.resetFields(); }} footer={null} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={(v) => issueMutation.mutate(v)}>
          <Form.Item name="Customer_ID" label="Customer" rules={[{ required: true }]}>
            <Select showSearch optionFilterProp="children" placeholder="Search customer by name">
              {(allCustomers || []).map((c) => <Option key={c.Customer_ID} value={c.Customer_ID}>{c.Customer_Name} — {c.Mobile_1}</Option>)}
            </Select>
          </Form.Item>
          <Form.Item name="Card_Number" label="Card Number" rules={[{ required: true }]}>
            <Input placeholder="e.g. LC-00123" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={issueMutation.isPending} style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
            Issue Card
          </Button>
        </Form>
      </Modal>

      <PageTour steps={[
        { title: 'Loyalty Card', description: 'Members lists every customer with a card issued. Day Sheet shows all loyalty point activity (earned/redeemed) for one day across every customer — the per-customer equivalent already lives under that customer\'s own ledger.' },
      ]} />
    </div>
  );
}
