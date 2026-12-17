import React from 'react';
import { Row, Col, Card, Typography, Button, Tag, Space, Spin } from 'antd';
import {
  DesktopOutlined, MobileOutlined, DownloadOutlined,
  AppleOutlined, WindowsOutlined, ClockCircleOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { downloadsApi } from '../../api/modules';

const { Title, Text } = Typography;

// One distinct icon + color per real app, matched to what it actually
// does. StockPilot (formerly "JewelTagNeon") and JewelSnap (formerly
// "Image App") both now have their own real logos, so `image` wins over
// `icon` for them — see AppCard below. The Savings Club is now a web
// portal (see Savings Club Dashboard → "Share Member App Link"), not a
// downloadable app, so it doesn't appear in this list.
const APP_VISUAL = {
  erp_desktop_mac:  { icon: <AppleOutlined />,   color: '#3FC6E8', bg: 'rgba(63,198,232,0.12)' },
  erp_desktop_win:  { icon: <WindowsOutlined />, color: '#1890ff', bg: 'rgba(24,144,255,0.12)' },
  jeweltagneon:     { image: '/app-icons/stockpilot.png', color: '#3FC6E8', bg: '#190019' },
  image_app:        { image: '/app-icons/jewelsnap.png', color: '#3FC6E8', bg: '#00061C' },
};
const DEFAULT_VISUAL = { icon: <DesktopOutlined />, color: 'var(--gold)', bg: 'var(--gold-pale)' };

const PLATFORM_ICON = {
  macOS: <AppleOutlined />, Windows: <WindowsOutlined />, Android: <MobileOutlined />, Mobile: <MobileOutlined />,
};

const formatSize = (bytes) => {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
};

function AppCard({ app }) {
  const visual = APP_VISUAL[app.key] || DEFAULT_VISUAL;
  return (
    <Col xs={24} sm={12} lg={8}>
      <Card className="erp-card-elevated" style={{ height: '100%' }} bodyStyle={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 12, flexShrink: 0,
            background: visual.bg, color: visual.color,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
            overflow: 'hidden',
          }}>
            {visual.image
              ? <img src={visual.image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : visual.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text strong style={{ fontSize: 14, display: 'block' }}>{app.name}</Text>
            <Tag icon={PLATFORM_ICON[app.platform]} style={{ marginTop: 4 }}>{app.platform}</Tag>
          </div>
        </div>

        <Text type="secondary" style={{ fontSize: 12.5, flex: 1, display: 'block', marginBottom: 16 }}>
          {app.description}
        </Text>

        {app.available ? (
          <Button
            type="primary" block icon={<DownloadOutlined />}
            href={app.downloadUrl} target="_blank" rel="noopener noreferrer"
            style={{ background: visual.color, borderColor: visual.color, fontWeight: 600 }}
          >
            Download {app.sizeBytes ? `(${formatSize(app.sizeBytes)})` : ''}
          </Button>
        ) : (
          <Button block disabled icon={<ClockCircleOutlined />}>Coming Soon</Button>
        )}
      </Card>
    </Col>
  );
}

export default function DownloadsPage() {
  const { data: apps, isLoading } = useQuery({
    queryKey: ['downloads-list'],
    queryFn: () => downloadsApi.list().then((r) => r.data.data),
  });

  const desktopApps = (apps || []).filter((a) => a.group === 'desktop');
  const mobileApps = (apps || []).filter((a) => a.group === 'mobile');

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
            <DownloadOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Downloads</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Companion apps for Jewellery ERP — install whichever ones your shop actually uses</Text>
          </div>
        </Space>
      </div>

      {isLoading ? (
        <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
      ) : (
        <>
          <Title level={5} style={{ marginTop: 8, marginBottom: 12 }}>🖥️ Desktop App</Title>
          <Row gutter={[16, 16]} style={{ marginBottom: 28 }}>
            {desktopApps.map((app) => <AppCard key={app.key} app={app} />)}
          </Row>

          <Title level={5} style={{ marginBottom: 12 }}>📱 Mobile Apps</Title>
          <Row gutter={[16, 16]}>
            {mobileApps.map((app) => <AppCard key={app.key} app={app} />)}
          </Row>
        </>
      )}
    </div>
  );
}
