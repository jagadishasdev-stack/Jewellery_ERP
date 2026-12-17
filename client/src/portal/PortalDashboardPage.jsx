import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Typography, Tag, Spin, Empty, Row, Col, Statistic, List } from 'antd';
import { GoldOutlined, RightOutlined, ShopOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';
import { coreApi } from './portalApi';

const { Title, Text } = Typography;

const STATUS_COLOR = { Active: 'processing', Matured: 'gold', Redeemed: 'success', Closed: 'default', Cancelled: 'error' };

export default function PortalDashboardPage() {
  const { tenantId, mobile, branding } = usePortal();
  const navigate = useNavigate();
  const [memberships, setMemberships] = useState(null);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const primary = branding?.primaryColor || '#3FC6E8';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([coreApi.myMemberships(tenantId, mobile), coreApi.branches(tenantId)])
      .then(([m, b]) => { if (!cancelled) { setMemberships(Array.isArray(m) ? m : []); setBranches(b || []); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tenantId, mobile]);

  if (loading) return <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>;

  return (
    <div>
      {(branding?.goldRate24k > 0 || branding?.silverRate > 0) && (
        <Card size="small" style={{ marginBottom: 16, background: `linear-gradient(135deg, ${primary}, #8a6a0a)`, border: 'none' }}>
          <Row gutter={16}>
            {branding.goldRate22k > 0 && (
              <Col span={8}><Statistic title={<span style={{ color: '#fff', opacity: 0.85 }}>Gold 22K/g</span>} value={branding.goldRate22k} prefix="₹" valueStyle={{ color: '#fff', fontSize: 16 }} /></Col>
            )}
            {branding.goldRate24k > 0 && (
              <Col span={8}><Statistic title={<span style={{ color: '#fff', opacity: 0.85 }}>Gold 24K/g</span>} value={branding.goldRate24k} prefix="₹" valueStyle={{ color: '#fff', fontSize: 16 }} /></Col>
            )}
            {branding.silverRate > 0 && (
              <Col span={8}><Statistic title={<span style={{ color: '#fff', opacity: 0.85 }}>Silver/g</span>} value={branding.silverRate} prefix="₹" valueStyle={{ color: '#fff', fontSize: 16 }} /></Col>
            )}
          </Row>
        </Card>
      )}

      <Title level={5} style={{ marginBottom: 10 }}>Your Savings Plans</Title>

      {!memberships?.length ? (
        <Card>
          <Empty description="You don't have an active savings plan yet. Visit your nearest branch to join one.">
            <GoldOutlined style={{ fontSize: 32, color: primary }} />
          </Empty>
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20 }}>
          {memberships.map((m) => (
            <Card
              key={m.member_id} hoverable
              onClick={() => navigate(`/portal/${encodeURIComponent(tenantId)}/scheme/${encodeURIComponent(m.code)}/${encodeURIComponent(m.member_no)}`)}
              bodyStyle={{ padding: 16 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <Text strong style={{ fontSize: 15 }}>{m.scheme_name}</Text>
                  <div><Text type="secondary" style={{ fontSize: 12 }}>Member #{m.member_no} · {m.no_inst} installments</Text></div>
                </div>
                <Tag color={STATUS_COLOR[m.member_status] || 'default'}>{m.member_status}</Tag>
              </div>
              <Row gutter={12} style={{ marginTop: 12 }}>
                <Col span={12}><Statistic title="Installment" value={m.scheme_amount} prefix="₹" valueStyle={{ fontSize: 16 }} /></Col>
                <Col span={12}><Statistic title="Paid So Far" value={m.amountPaid} prefix="₹" valueStyle={{ fontSize: 16, color: '#16a34a' }} /></Col>
              </Row>
              <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Matures {m.MaturityDate ? new Date(m.MaturityDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '—'}</Text>
                <RightOutlined style={{ color: primary }} />
              </div>
            </Card>
          ))}
        </div>
      )}

      {branches?.length > 0 && (
        <>
          <Title level={5} style={{ marginBottom: 10 }}>Our Branches</Title>
          <List
            size="small"
            dataSource={branches}
            renderItem={(b) => (
              <List.Item>
                <List.Item.Meta
                  avatar={<ShopOutlined style={{ color: primary }} />}
                  title={b.branch_name}
                  description={[b.city, b.phone].filter(Boolean).join(' · ')}
                />
              </List.Item>
            )}
          />
        </>
      )}
    </div>
  );
}
