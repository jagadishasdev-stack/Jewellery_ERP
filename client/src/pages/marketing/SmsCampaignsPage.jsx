import React, { useState, useMemo } from 'react';
import {
  Row, Card, Table, Button, Modal, Form, Select, Input, InputNumber,
  Typography, Tag, Space, message, Alert, Divider, Empty,
} from 'antd';
import { SendOutlined, TeamOutlined, ReloadOutlined, EyeOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { smsCampaignsApi, savingsApi } from '../../api/modules';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { Option } = Select;

const AUDIENCE_OPTIONS = [
  { value: 'all_customers', label: 'All Customers', icon: '👥' },
  { value: 'outstanding_dues', label: 'Customers With Outstanding Dues', icon: '💰' },
  { value: 'birthday_month', label: 'Birthdays This Month', icon: '🎂' },
  { value: 'anniversary_month', label: 'Anniversaries This Month', icon: '💍' },
  { value: 'scheme_group', label: 'A Specific Scheme Group', icon: '🪙' },
];

const STATUS_COLOR = { Sending: 'blue', Completed: 'green', Failed: 'red' };

// Pulls out every <TOKEN> in a DLT template's text so the compose form can
// render one input per placeholder, instead of asking staff to retype the
// template with tokens substituted by hand.
const extractTokens = (text) => Array.from(new Set((text || '').match(/<[^<>]+>/g) || []));

export default function SmsCampaignsPage() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState(null);
  const [form] = Form.useForm();
  const audienceType = Form.useWatch('Audience_Type', form);
  const groupId = Form.useWatch('groupId', form);
  const purpose = Form.useWatch('Purpose', form);

  const { data: campaigns, isLoading } = useQuery({
    queryKey: ['sms-campaigns'],
    queryFn: () => smsCampaignsApi.list().then((r) => r.data.data),
  });

  const { data: templates } = useQuery({
    queryKey: ['sms-campaign-templates'],
    queryFn: () => smsCampaignsApi.getTemplates().then((r) => r.data.data),
    enabled: modalOpen,
  });

  const { data: groups } = useQuery({
    queryKey: ['savings-groups-for-campaign'],
    queryFn: () => savingsApi.getGroups().then((r) => r.data.data),
    enabled: modalOpen && audienceType === 'scheme_group',
  });

  const { data: preview, isFetching: previewLoading } = useQuery({
    queryKey: ['sms-campaign-audience-preview', audienceType, groupId],
    queryFn: () => smsCampaignsApi.previewAudience(audienceType, groupId).then((r) => r.data.data),
    enabled: modalOpen && !!audienceType && (audienceType !== 'scheme_group' || !!groupId),
  });

  const { data: detail } = useQuery({
    queryKey: ['sms-campaign-detail', detailTarget],
    queryFn: () => smsCampaignsApi.get(detailTarget).then((r) => r.data.data),
    enabled: !!detailTarget,
  });

  const selectedTemplate = useMemo(() => (templates || []).find((t) => t.Purpose === purpose), [templates, purpose]);
  const tokens = useMemo(() => extractTokens(selectedTemplate?.Template_Text), [selectedTemplate]);

  const sendMut = useMutation({
    mutationFn: (payload) => smsCampaignsApi.send(payload),
    onSuccess: (res) => {
      message.success(res.data.message || 'Campaign is sending.');
      qc.invalidateQueries(['sms-campaigns']);
      setModalOpen(false); form.resetFields();
    },
    onError: (e) => message.error(e.response?.data?.message || 'Failed to send campaign.'),
  });

  const handleSubmit = (v) => {
    const variables = {};
    tokens.forEach((tok) => { variables[tok] = v[`var_${tok}`] || ''; });
    sendMut.mutate({
      Name: v.Name, Purpose: v.Purpose, Audience_Type: v.Audience_Type,
      Audience_Params: v.Audience_Type === 'scheme_group' ? { groupId: v.groupId } : {},
      Variables: variables,
    });
  };

  const columns = [
    { title: 'Campaign', dataIndex: 'Name', render: (v) => <Text strong>{v}</Text> },
    { title: 'Audience', dataIndex: 'Audience_Type', render: (v) => AUDIENCE_OPTIONS.find((a) => a.value === v)?.label || v },
    { title: 'Template', dataIndex: 'Purpose' },
    { title: 'Recipients', dataIndex: 'Total_Recipients', width: 100 },
    { title: 'Sent', dataIndex: 'Sent_Count', width: 80, render: (v) => <Text style={{ color: '#52c41a' }}>{v}</Text> },
    { title: 'Failed', dataIndex: 'Failed_Count', width: 80, render: (v) => v > 0 ? <Text style={{ color: '#ff4d4f' }}>{v}</Text> : '-' },
    { title: 'Status', dataIndex: 'Status', width: 100, render: (v) => <Tag color={STATUS_COLOR[v]}>{v}</Tag> },
    { title: 'Date', dataIndex: 'Created_Date', width: 140, render: (v) => dayjs(v).format('DD-MMM-YY, h:mm A') },
    { title: '', width: 50, render: (_, r) => <Button size="small" icon={<EyeOutlined />} onClick={() => setDetailTarget(r.Campaign_ID)} /> },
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
            <SendOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>SMS Campaigns</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Blast a DLT-registered template to a chosen audience — birthdays, dues, scheme groups, and more</Text>
          </div>
        </Space>
        <Space>
          <Button size="large" icon={<ReloadOutlined />} onClick={() => qc.invalidateQueries(['sms-campaigns'])}
            style={{ background: 'rgba(255,255,255,0.22)', border: 'none', color: '#fff' }} />
          <Button size="large" type="primary" icon={<SendOutlined />} onClick={() => setModalOpen(true)}
            style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}>
            New Campaign
          </Button>
        </Space>
      </div>

      <Alert
        type="info" showIcon style={{ marginBottom: 16 }}
        message="Every campaign sends through one of your own DLT-registered templates — never free text."
        description="Pick an audience, pick a template, fill in its variables, and it sends to everyone in that audience at once. Register new templates under Super Admin → SMS Config first if the one you need isn't listed."
      />

      <Card className="dash-panel-enter erp-card-elevated" bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
        <Table
          bordered size="middle"
          columns={columns} dataSource={campaigns || []} rowKey="Campaign_ID" loading={isLoading}
          pagination={{ pageSize: 20 }} scroll={{ x: 'max-content' }}
        />
      </Card>

      {/* ── Compose Modal ──────────────────────────────────────────────── */}
      <Modal title="📣 New SMS Campaign" open={modalOpen} onCancel={() => { setModalOpen(false); form.resetFields(); }}
        footer={null} width={560} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item name="Name" label="Campaign Name" rules={[{ required: true }]}>
            <Input placeholder="e.g. Diwali Offer 2026" />
          </Form.Item>

          <Form.Item name="Audience_Type" label="Audience" rules={[{ required: true }]}>
            <Select placeholder="Who should receive this?">
              {AUDIENCE_OPTIONS.map((a) => <Option key={a.value} value={a.value}>{a.icon} {a.label}</Option>)}
            </Select>
          </Form.Item>

          {audienceType === 'scheme_group' && (
            <Form.Item name="groupId" label="Scheme Group" rules={[{ required: true }]}>
              <Select placeholder="Select a group" options={(groups || []).map((g) => ({ value: g.Group_ID, label: g.Group_Name }))} />
            </Form.Item>
          )}

          {audienceType && (audienceType !== 'scheme_group' || groupId) && (
            <Alert
              type={preview?.total > 0 ? 'success' : 'warning'} showIcon style={{ marginBottom: 16 }}
              message={previewLoading ? 'Checking audience...' : `${preview?.total ?? 0} recipients will receive this.`}
            />
          )}

          <Form.Item name="Purpose" label="SMS Template" rules={[{ required: true }]}>
            <Select placeholder="Select a registered template" notFoundContent={<Empty description="No templates — register one under Super Admin → SMS Config first" />}>
              {(templates || []).map((t) => <Option key={t.Purpose} value={t.Purpose}>{t.Purpose}{!t.isOwnConfig && ' (global default)'}</Option>)}
            </Select>
          </Form.Item>

          {selectedTemplate && (
            <>
              <Text type="secondary" style={{ fontSize: 12 }}>Template text: "{selectedTemplate.Template_Text}"</Text>
              <Divider style={{ margin: '12px 0' }} />
            </>
          )}

          {tokens.map((tok) => (
            <Form.Item key={tok} name={`var_${tok}`} label={`Value for ${tok}`} rules={[{ required: true }]}>
              <Input placeholder={`What should ${tok} say?`} />
            </Form.Item>
          ))}

          <Button type="primary" htmlType="submit" block size="large" icon={<SendOutlined />}
            loading={sendMut.isPending} disabled={!preview?.total}
            style={{ background: '#3FC6E8', border: 'none', fontWeight: 700, marginTop: 8 }}>
            Send to {preview?.total ?? 0} Recipients
          </Button>
        </Form>
      </Modal>

      {/* ── Detail/Drill-down Modal ────────────────────────────────────── */}
      <Modal title={`📣 ${detail?.campaign?.Name || ''}`} open={!!detailTarget} onCancel={() => setDetailTarget(null)}
        footer={null} width={600} destroyOnClose>
        {detail && (
          <>
            <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
              <KPICard title="Total" value={detail.campaign.Total_Recipients} span={{ xs: 8 }} animDelay={0} />
              <KPICard title="Sent" value={detail.campaign.Sent_Count} color="#52c41a" span={{ xs: 8 }} animDelay={40} />
              <KPICard title="Failed" value={detail.campaign.Failed_Count} color={detail.campaign.Failed_Count > 0 ? '#ff4d4f' : undefined} span={{ xs: 8 }} animDelay={80} />
            </Row>
            <Table
              bordered size="small" dataSource={detail.log} rowKey="Log_ID" pagination={{ pageSize: 10 }}
              columns={[
                { title: 'Mobile', dataIndex: 'Mobile' },
                { title: 'Status', dataIndex: 'Status', render: (v) => <Tag color={v === 'Sent' ? 'green' : 'red'}>{v}</Tag> },
                { title: 'When', dataIndex: 'Created_Date', render: (v) => dayjs(v).format('h:mm:ss A') },
              ]}
            />
          </>
        )}
      </Modal>
    </div>
  );
}
