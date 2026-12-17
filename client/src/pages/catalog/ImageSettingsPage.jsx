import React from 'react';
import { Card, Typography, Switch, Row, Col, Slider, Divider, Button, Alert, Space, message } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import { useImageSettings } from '../../hooks/useImageSettings';

const { Title, Text } = Typography;

const Toggle = ({ label, hint, checked, onChange }) => (
  <Row justify="space-between" align="middle" style={{ padding: '10px 0', borderBottom: '1px solid #f0f0f0' }}>
    <Col>
      <Text style={{ fontSize: 13 }}>{label}</Text>
      {hint && <div><Text type="secondary" style={{ fontSize: 11 }}>{hint}</Text></div>}
    </Col>
    <Col><Switch checked={checked} onChange={onChange} /></Col>
  </Row>
);

export default function ImageSettingsPage() {
  const { settings, updateSettings, resetSettings } = useImageSettings();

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
            <PictureOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Image Settings</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Per-device display and export preferences for the catalog</Text>
          </div>
        </Space>
        <Button size="large" style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          onClick={() => { resetSettings(); message.success('Reset to defaults.'); }}>
          Reset to Defaults
        </Button>
      </div>

      <Alert
        type="info" showIcon style={{ marginBottom: 16 }}
        message="These are saved on this device/browser only — not synced across staff or tenants."
        description="Settings that affect everyone (like requiring admin approval for an action) belong in the ERP's own Role/Permission settings instead, not here."
      />

      <Row gutter={16}>
        <Col xs={24} lg={12}>
          <Card title="Item Card Display" className="erp-card-elevated" style={{ borderRadius: 12, marginBottom: 16, border: '1px solid var(--ink-300, #d1d5db)' }}>
            <Toggle label="Show Gross Weight" checked={settings.cardShowGrossWeight} onChange={(v) => updateSettings({ cardShowGrossWeight: v })} />
            <Toggle label="Show Net Weight" checked={settings.cardShowNetWeight} onChange={(v) => updateSettings({ cardShowNetWeight: v })} />
            <Toggle label="Show Purity" checked={settings.cardShowPurity} onChange={(v) => updateSettings({ cardShowPurity: v })} />
          </Card>

          <Card title="PDF Export" className="erp-card-elevated" style={{ borderRadius: 12, border: '1px solid var(--ink-300, #d1d5db)' }}>
            <Toggle label="Show Gross Weight" checked={settings.pdfShowGrossWeight} onChange={(v) => updateSettings({ pdfShowGrossWeight: v })} />
            <Toggle label="Show Net Weight" checked={settings.pdfShowNetWeight} onChange={(v) => updateSettings({ pdfShowNetWeight: v })} />
            <Toggle label="Show Purity" checked={settings.pdfShowPurity} onChange={(v) => updateSettings({ pdfShowPurity: v })} />
            <Toggle label="Show Design Name" checked={settings.pdfShowDesign} onChange={(v) => updateSettings({ pdfShowDesign: v })} />
            <Toggle label="Show MRP" checked={settings.pdfShowMrp} onChange={(v) => updateSettings({ pdfShowMrp: v })} />
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card title="Exported Image Branding" className="erp-card-elevated" style={{ borderRadius: 12, marginBottom: 16, border: '1px solid var(--ink-300, #d1d5db)' }}>
            <Toggle
              label="Show Shop Logo on Exported Images"
              hint="Preference only — not yet wired into image export; needs real watermark compositing to take effect."
              checked={settings.showLogoOnExport} onChange={(v) => updateSettings({ showLogoOnExport: v })}
            />
            <Toggle
              label="Show Watermark on Exported Images"
              hint="Preference only — same as above, not yet wired into export."
              checked={settings.showWatermarkOnExport} onChange={(v) => updateSettings({ showWatermarkOnExport: v })}
            />
            <Toggle label="Sticker-style Background" checked={settings.stickerBackground} onChange={(v) => updateSettings({ stickerBackground: v })} />
          </Card>

          <Card title="Upload Quality" className="erp-card-elevated" style={{ borderRadius: 12, border: '1px solid var(--ink-300, #d1d5db)' }}>
            <Text style={{ fontSize: 13 }}>Image compression quality before upload: <b>{settings.uploadImageQuality}%</b></Text>
            <Slider min={30} max={100} value={settings.uploadImageQuality} onChange={(v) => updateSettings({ uploadImageQuality: v })} />
            <Text type="secondary" style={{ fontSize: 11 }}>Lower = smaller files, faster uploads on a slow connection. Higher = better image quality.</Text>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
