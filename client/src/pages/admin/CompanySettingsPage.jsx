/**
 * Company Settings — a single page consolidating what used to be scattered
 * (or, for GST/PAN/Address, existed as a real backend field with literally
 * no UI to edit it at all — PUT /api/tenant/settings has existed the whole
 * time; nothing in the client ever called it before this page and
 * CompliancePage.jsx's own narrow Loyalty_Point_Value field). TDS% is a
 * genuinely new field — stored as a setting only, no automatic
 * deduction/calculation logic anywhere yet (getting real tax math wrong
 * has real compliance consequences, so this is deliberately just a number
 * you can record for now). Tally sync, Printer role assignment, and
 * Financial Year close remain their own dedicated pages (linked below) —
 * each is a genuinely separate workflow, not just a settings field.
 */
import React, { useEffect, useState } from 'react';
import { Card, Form, Input, InputNumber, Button, Typography, Row, Col, message, Alert, Divider, Space, Upload } from 'antd';
import {
  SaveOutlined, SyncOutlined, PrinterOutlined, CalendarOutlined, ShopOutlined,
  DesktopOutlined, TagOutlined, FileTextOutlined, MessageOutlined, RightOutlined,
  UploadOutlined, PictureOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { tenantApi, uploadApi } from '../../api/modules';
import { useAuthStore } from '../../store/authStore';
import { useModules } from '../../hooks/useModules';
import PageTour from '../../components/PageTour';

const { Title, Text } = Typography;

function SettingTile({ icon, title, description, color, onClick }) {
  return (
    <Col xs={24} sm={12} lg={8}>
      <Card
        className="dash-panel-enter erp-card-elevated"
        hoverable
        onClick={onClick}
        bodyStyle={{ padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 14 }}
        style={{ borderRadius: 12, cursor: 'pointer', height: '100%' }}
      >
        <div style={{
          width: 42, height: 42, borderRadius: 10, flexShrink: 0,
          background: `${color}1A`, display: 'flex', alignItems: 'center',
          justifyContent: 'center', fontSize: 19, color,
        }}>
          {icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text strong style={{ fontSize: 14, display: 'block' }}>{title}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>{description}</Text>
        </div>
        <RightOutlined style={{ color: 'var(--ink-300, #d1d5db)', fontSize: 12 }} />
      </Card>
    </Col>
  );
}

export default function CompanySettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const { user } = useAuthStore();
  const { isEnabled } = useModules();

  const { data, isLoading } = useQuery({
    queryKey: ['tenant-settings'],
    queryFn: () => tenantApi.getSettings().then((r) => r.data.data),
  });

  useEffect(() => {
    if (data) form.setFieldsValue(data);
  }, [data]);

  // Shop logo — merge-field-resolved as {{shop_logo}} on the default Sales
  // Bill invoice template, so once uploaded it shows on every printed
  // invoice without anyone needing to touch Invoice Studio at all.
  const [logoUploading, setLogoUploading] = useState(false);
  const uploadLogo = async (file) => {
    setLogoUploading(true);
    try {
      const res = await uploadApi.uploadImage(file, 'logos');
      const url = res.data?.data?.url || res.data?.url;
      form.setFieldsValue({ Logo_URL: url });
      message.success('Logo uploaded — click Save to apply it to your invoices.');
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to upload logo.');
    } finally {
      setLogoUploading(false);
    }
    return false; // prevent antd Upload's own auto-submit; we handle it above
  };

  const saveMutation = useMutation({
    mutationFn: (values) => tenantApi.updateSettings(values),
    onSuccess: () => {
      message.success('Company settings saved.');
      qc.invalidateQueries(['tenant-settings']);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to save settings.'),
  });

  const tourSteps = [
    { title: '1. Company Details', description: 'Your registered business name, address, and contact details — used on printed invoices and reports.' },
    { title: '2. Tax Details', description: 'GST and PAN numbers appear on tax invoices. TDS% is recorded here for reference only — it is not automatically deducted anywhere yet.' },
    { title: '3. Related Settings', description: 'Tally sync, Printer assignment, and Financial Year close each have their own dedicated screens — quick links are at the bottom of this page.' },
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
            <ShopOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Company Settings</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Business details, tax information, invoicing, printing, and every related configuration — all in one place</Text>
          </div>
        </Space>
      </div>
      <PageTour steps={tourSteps} />

      <Form form={form} layout="vertical" onFinish={(v) => saveMutation.mutate(v)}>
        <Row gutter={16}>
          <Col xs={24}>
            <Card className="erp-card-elevated" title={<Text strong style={{ fontSize: 15 }}>Company Details</Text>} style={{ borderRadius: 12, marginBottom: 16, border: '1px solid var(--ink-300, #d1d5db)' }} loading={isLoading}>
              <Row gutter={16}>
                <Col xs={24}>
                  <Form.Item label="Shop Logo" style={{ marginBottom: 20 }}>
                    <Space align="start" size={16}>
                      <div style={{
                        width: 72, height: 72, borderRadius: 10, border: '1px solid var(--ink-300, #d1d5db)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', background: '#fafafa',
                      }}>
                        {form.getFieldValue('Logo_URL') || data?.Logo_URL ? (
                          <img src={form.getFieldValue('Logo_URL') || data?.Logo_URL} alt="Shop logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                        ) : (
                          <PictureOutlined style={{ fontSize: 24, color: '#bbb' }} />
                        )}
                      </div>
                      <div>
                        <Upload accept="image/*" showUploadList={false} beforeUpload={uploadLogo}>
                          <Button icon={<UploadOutlined />} loading={logoUploading}>Upload Logo</Button>
                        </Upload>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
                          Shows on every printed invoice (Sales Bill, Estimate, etc.) that uses the default design.
                        </Text>
                      </div>
                    </Space>
                  </Form.Item>
                  <Form.Item name="Logo_URL" hidden><Input /></Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="Company_Name" label="Company Name" rules={[{ required: true, message: 'Company name is required' }]}>
                    <Input placeholder="Dhanalakshmi Jewellers" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="Phone" label="Phone">
                    <Input placeholder="+91 98765 43210" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="Email" label="Email">
                    <Input type="email" placeholder="shop@example.com" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="Address_Line1" label="Address Line 1">
                    <Input placeholder="Shop No, Street" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="Address_Line2" label="Address Line 2">
                    <Input placeholder="Area, Landmark" />
                  </Form.Item>
                </Col>
                <Col xs={12} md={8}>
                  <Form.Item name="City" label="City">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={12} md={8}>
                  <Form.Item name="State" label="State">
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={12} md={8}>
                  <Form.Item name="Pincode" label="Pincode">
                    <Input maxLength={6} />
                  </Form.Item>
                </Col>
              </Row>
            </Card>

            <Card className="erp-card-elevated" title={<Text strong style={{ fontSize: 15 }}>Tax Details</Text>} style={{ borderRadius: 12, border: '1px solid var(--ink-300, #d1d5db)' }} loading={isLoading}>
              <Row gutter={16}>
                <Col xs={24} md={12}>
                  <Form.Item name="GST_No" label="GST Number">
                    <Input placeholder="29ABCDE1234F1Z5" style={{ textTransform: 'uppercase' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="PAN_No" label="PAN Number">
                    <Input placeholder="ABCDE1234F" style={{ textTransform: 'uppercase' }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="TDS_Percentage" label="TDS %"
                    tooltip="Recorded for reference only — not automatically deducted anywhere in the app yet.">
                    <InputNumber style={{ width: '100%' }} min={0} max={100} step={0.01} placeholder="0.00" />
                  </Form.Item>
                </Col>
              </Row>
              <Alert
                type="info" showIcon style={{ fontSize: 12 }}
                message="TDS% is stored for your reference only — it is not automatically deducted from any bill, payment, or karigar settlement yet."
              />
            </Card>
          </Col>
        </Row>

        <Divider style={{ margin: '8px 0 16px' }} />
        <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saveMutation.isPending}
          style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}>
          Save Company Settings
        </Button>
      </Form>

      <Divider style={{ margin: '28px 0 16px' }} />
      <Title level={5} style={{ marginBottom: 4 }}>Related Configuration</Title>
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
        Everything else that shapes how your bills, labels, and screens look — grouped here under the same Company Settings menu
      </Text>
      <Row gutter={[16, 16]}>
        <SettingTile
          icon={<FileTextOutlined />} color="#3FC6E8" title="Invoice Settings"
          description="Customize every invoice/bill layout and fields"
          onClick={() => navigate('/invoice/studio')}
        />
        <SettingTile
          icon={<PrinterOutlined />} color="#52c41a" title="Printer Settings"
          description="Assign a printer to every document type"
          onClick={() => navigate('/admin/printer-settings')}
        />
        <SettingTile
          icon={<TagOutlined />} color="#fa8c16" title="Label Designer"
          description="Design your own barcode/price tag layout"
          onClick={() => navigate('/admin/label-designer')}
        />
        <SettingTile
          icon={<DesktopOutlined />} color="#722ed1" title="Display Settings"
          description="Customer-facing display screen & messages"
          onClick={() => navigate('/admin/display')}
        />
        {user?.permissions?.global_master && isEnabled('sms_whatsapp_integration') && (
          <SettingTile
            icon={<MessageOutlined />} color="#eb2f96" title="SMS Settings"
            description="SMS/WhatsApp gateway credentials"
            onClick={() => navigate('/admin/sms-settings')}
          />
        )}
        <SettingTile
          icon={<SyncOutlined />} color="#13c2c2" title="Tally Sync Configuration"
          description="Push ledger entries to Tally automatically"
          onClick={() => navigate('/tally')}
        />
        <SettingTile
          icon={<CalendarOutlined />} color="#f5222d" title="Financial Year Close"
          description="Close the books for the current financial year"
          onClick={() => navigate('/accounting/financial-year-close')}
        />
      </Row>
    </div>
  );
}
