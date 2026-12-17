import React, { useRef, useState } from 'react';
import { Row, Col, Card, Typography, Tag, Space, Alert, Button, Modal, Input } from 'antd';
import {
  TeamOutlined, GoldOutlined, DollarOutlined, WarningOutlined,
  ClockCircleOutlined, BellOutlined, RiseOutlined, MobileOutlined, CopyOutlined,
} from '@ant-design/icons';
import { QRCodeCanvas } from 'qrcode.react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { savingsApi } from '../../api/modules';
import { formatCurrency } from '../../utils/calculations';
import { useAuthStore } from '../../store/authStore';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';

const { Title, Text } = Typography;

export default function SavingsDashboard() {
  const { user } = useAuthStore();
  const [shareOpen, setShareOpen] = useState(false);
  const portalUrl = `${window.location.origin}/portal/${user?.tenantId}/login`;

  const { data: stats, isLoading } = useQuery({
    queryKey: ['savings-dashboard'],
    queryFn: () => savingsApi.getDashboard().then(r => r.data.data),
    refetchInterval: 60000,
  });

  const reminderMutation = useMutation({
    mutationFn: () => savingsApi.sendReminders(),
    onSuccess: (r) => alert(`${r.data.data.reminders_queued} reminders queued for WhatsApp.`),
  });

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const cardsRef = useRef(null);
  const reminderRef = useRef(null);
  const tourSteps = [
    { title: '1. Savings Club at a Glance', description: 'These cards show how many customers are actively saving, how many groups are running, and how much has been collected today and this month — split by Counter vs the customer App.', target: () => cardsRef.current },
    { title: '2. Watch Overdue & Maturity', description: 'Whenever members have missed installments, or schemes are maturing this month and ready for redemption, a banner appears right here so you never miss it.' },
    { title: '3. Send Due Reminders', description: 'Click this to queue a WhatsApp reminder to every member with a pending installment — a quick way to nudge collections before month-end.', target: () => reminderRef.current },
    { title: '4. Find Your Way Around', description: 'Use the sidebar to open Scheme Master (define scheme types), Scheme Groups (monthly cohorts), Members (enroll customers), Collection (take counter payments), PDC, Draw & Reports, and Agent Management.' },
  ];

  const cards = [
    { title: 'Active Members', value: stats?.active_members || 0, icon: <TeamOutlined />, color: '#3FC6E8', suffix: 'members' },
    { title: 'Total Groups', value: stats?.total_groups || 0, icon: <GoldOutlined />, color: '#1890ff', suffix: 'groups' },
    { title: "Today's Collection", value: stats?.today_collection || 0, formatter: formatCurrency, icon: <DollarOutlined />, color: '#52c41a' },
    { title: "Month Collection", value: stats?.month_collection || 0, formatter: formatCurrency, icon: <RiseOutlined />, color: '#722ed1' },
    { title: "Counter Collection", value: stats?.counter_collection || 0, formatter: formatCurrency, icon: <DollarOutlined />, color: '#fa8c16' },
    { title: "App Collection", value: stats?.app_collection || 0, formatter: formatCurrency, icon: <DollarOutlined />, color: '#13c2c2' },
    { title: 'Overdue Members', value: stats?.overdue_members || 0, icon: <WarningOutlined />, color: '#ff4d4f', suffix: 'members' },
    { title: 'Maturity Due (Month)', value: stats?.maturity_due_this_month || 0, icon: <ClockCircleOutlined />, color: '#fa8c16', suffix: 'members' },
  ];

  return (
    <div className="page-wrapper">
      {/* Hero banner — same premium language as the other redesigned screens */}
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
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Savings Club Dashboard</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>
              Members, groups, collections, and maturities — all at a glance
            </Text>
          </div>
        </Space>
        <Space wrap>
          <Button
            size="large" icon={<MobileOutlined />} onClick={() => setShareOpen(true)}
            style={{ background: 'rgba(255,255,255,0.22)', border: 'none', color: '#fff', fontWeight: 600 }}
          >
            Share Member App Link
          </Button>
          <div ref={reminderRef}>
          <Button
            size="large" icon={<BellOutlined />} loading={reminderMutation.isPending}
            onClick={() => reminderMutation.mutate()}
            style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          >
            Send Due Reminders
          </Button>
          </div>
        </Space>
      </div>

      {(stats?.overdue_members || 0) > 0 && (
        <Alert message={`${stats.overdue_members} members are overdue on installments`}
          type="warning" showIcon closable style={{ marginBottom: 16, borderRadius: 8 }} />
      )}
      {(stats?.maturity_due_this_month || 0) > 0 && (
        <Alert message={`${stats.maturity_due_this_month} schemes matured this month — ready for redemption`}
          type="success" showIcon closable style={{ marginBottom: 16, borderRadius: 8 }} />
      )}

      <div ref={cardsRef}>
      <Row gutter={[16, 16]}>
        {cards.map((c, i) => (
          <KPICard key={i} title={c.title} value={c.value} formatter={c.formatter} color={c.color} icon={c.icon}
            suffix={c.suffix} span={{ xs: 12, sm: 8, md: 6, lg: 6, xl: 6 }} animDelay={i * 40} />
        ))}
      </Row>
      </div>

      <PageTour steps={tourSteps} />

      <Modal
        title="Savings Club — Member App" open={shareOpen} onCancel={() => setShareOpen(false)}
        footer={<Button onClick={() => setShareOpen(false)}>Close</Button>}
      >
        <Text type="secondary">
          Share this link (or let members scan the QR) so they can log in with their mobile number,
          check their scheme balance, pay installments online and view ledger &amp; draw history —
          no app install needed.
        </Text>
        <div style={{ textAlign: 'center', margin: '20px 0' }}>
          <QRCodeCanvas value={portalUrl} size={180} />
        </div>
        <Input
          readOnly value={portalUrl}
          addonAfter={
            <CopyOutlined
              onClick={() => { navigator.clipboard.writeText(portalUrl); }}
              style={{ cursor: 'pointer' }}
            />
          }
        />
      </Modal>
    </div>
  );
}
