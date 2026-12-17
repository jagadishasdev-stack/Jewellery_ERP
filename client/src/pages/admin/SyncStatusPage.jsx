/**
 * Sync Status — the backend (server/src/routes/sync.js) has always been
 * real and tested (idempotent upload/download, a real sync log), but had
 * zero UI — no way to see whether anything had actually synced, or what
 * failed. This is that visibility. There's still no device-side client
 * built yet (see the route file's own doc comment) — this reads whatever
 * the log already has, it doesn't simulate activity that hasn't happened.
 */
import React from 'react';
import { Card, Row, Table, Typography, Tag, Alert, Space } from 'antd';
import { CloudSyncOutlined, CheckCircleOutlined, CloseCircleOutlined, ClockCircleOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { syncApi } from '../../api/modules';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

export default function SyncStatusPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['sync-status'],
    queryFn: () => syncApi.getStatus().then((r) => r.data.data),
    refetchInterval: 30000,
  });

  const syncLog = data?.syncLog || {};
  const queue = data?.queue || {};
  const totalSynced = (syncLog.SUCCESS || 0) + (syncLog.ALREADY_SYNCED || 0);
  const totalFailed = syncLog.FAILED || 0;
  const queuePending = queue.PENDING || 0;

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
            <CloudSyncOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Sync Status</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>What's come in from local devices, and what failed</Text>
          </div>
        </Space>
      </div>

      <Alert
        type="info" showIcon style={{ marginBottom: 16, borderRadius: 10 }}
        message="No local device is uploading yet"
        description="This dashboard reflects whatever the sync log actually has — the cloud side of sync is real and tested, but no local device/desktop client pushes to it yet. It will fill in the moment one does, with no changes needed here."
      />

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <KPICard title="Records Synced" value={totalSynced} icon={<CheckCircleOutlined />} color="#52c41a" span={{ xs: 24, sm: 8 }} animDelay={0} />
        <KPICard title="Failed" value={totalFailed} icon={<CloseCircleOutlined />} color={totalFailed > 0 ? '#ff4d4f' : '#8c8c8c'} span={{ xs: 24, sm: 8 }} animDelay={40} />
        <KPICard title="Queue Pending" value={queuePending} icon={<ClockCircleOutlined />} color="#faad14" span={{ xs: 24, sm: 8 }} animDelay={80} />
      </Row>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }} title={<span><CloudSyncOutlined style={{ color: '#3FC6E8' }} /> Recent Failures</span>}>
        <Table
          bordered
          size="middle"
          loading={isLoading}
          dataSource={data?.recentFailures || []}
          rowKey="Log_ID"
          locale={{ emptyText: 'No sync failures logged.' }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: 'Table', dataIndex: 'Table_Name' },
            { title: 'Device', dataIndex: 'Device_ID' },
            { title: 'Direction', dataIndex: 'Direction', render: (v) => <Tag>{v}</Tag> },
            { title: 'Error', dataIndex: 'Error_Message', render: (v) => <Text type="danger" style={{ fontSize: 12 }}>{v}</Text> },
            { title: 'When', dataIndex: 'Synced_Date', render: (v) => dayjs(v).format('DD-MMM-YYYY HH:mm') },
          ]}
        />
      </Card>
    </div>
  );
}
