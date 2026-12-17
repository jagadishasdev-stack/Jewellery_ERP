/**
 * Backup — on-demand export (unchanged) PLUS automated scheduled backups:
 * every N minutes, a complete .sql dump and a complete .json export are
 * written together to a hidden folder on this server's Desktop (see
 * server/src/services/backupService.js + utils/backupDir.js). Still no
 * Restore — a broken restore could destroy real production data, and that
 * needs its own careful, separately-reviewed effort, not a guess here.
 */
import React, { useState } from 'react';
import {
  Card, Button, Table, Typography, message, Alert, Space, Switch, Select,
  InputNumber, Tag, Row, Col, Tooltip, Divider,
} from 'antd';
import {
  DownloadOutlined, DatabaseOutlined, ClockCircleOutlined, CheckCircleFilled,
  CloseCircleFilled, FolderOpenOutlined, ThunderboltOutlined, FileZipOutlined,
  SaveOutlined, SyncOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { backupApi } from '../../api/modules';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
dayjs.extend(relativeTime);

const { Text, Title } = Typography;

const INTERVAL_OPTIONS = [
  { value: 15, label: 'Every 15 minutes' },
  { value: 30, label: 'Every 30 minutes' },
  { value: 60, label: 'Every hour' },
  { value: 120, label: 'Every 2 hours' },
  { value: 360, label: 'Every 6 hours' },
  { value: 1440, label: 'Once a day' },
];

function formatBytes(n) {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0; let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function BackupPage() {
  const qc = useQueryClient();
  const [exporting, setExporting] = useState(false);
  const [draft, setDraft] = useState(null);

  const { data: tables, isLoading: tablesLoading } = useQuery({
    queryKey: ['backup-tables'],
    queryFn: () => backupApi.tables().then((r) => r.data.data || []),
  });

  const { data: settings, isLoading: settingsLoading } = useQuery({
    queryKey: ['backup-settings'],
    queryFn: () => backupApi.getSettings().then((r) => r.data.data),
    onSuccess: (d) => { if (!draft) setDraft(d); },
  });

  const { data: history, isLoading: historyLoading } = useQuery({
    queryKey: ['backup-history'],
    queryFn: () => backupApi.history(30).then((r) => r.data.data || []),
    refetchInterval: 30000,
  });

  const totalRows = (tables || []).reduce((s, t) => s + (t.rows || 0), 0);
  const successCount = (history || []).filter((h) => h.Status === 'success').length;
  const failedCount = (history || []).filter((h) => h.Status === 'failed').length;
  const lastBackup = (history || [])[0];
  const totalBackupSize = (history || []).reduce((s, h) => s + (parseInt(h.Sql_Size_Bytes) || 0) + (parseInt(h.Json_Size_Bytes) || 0), 0);

  const saveMutation = useMutation({
    mutationFn: (data) => backupApi.saveSettings(data),
    onSuccess: (res) => {
      message.success('Backup schedule saved.');
      setDraft(res.data.data);
      qc.invalidateQueries(['backup-settings']);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to save backup schedule.'),
  });

  const runNowMutation = useMutation({
    mutationFn: () => backupApi.runNow(),
    onSuccess: (res) => {
      message.success(`Backup complete — ${res.data.data.totalRows.toLocaleString()} rows across ${res.data.data.tableCount} tables.`);
      qc.invalidateQueries(['backup-history']);
      qc.invalidateQueries(['backup-settings']);
    },
    onError: (err) => message.error(err.response?.data?.message || 'Backup failed.'),
  });

  const downloadFile = async (record, format) => {
    try {
      const res = await backupApi.download(record.Backup_ID, format);
      const blob = new Blob([res.data], { type: format === 'sql' ? 'application/sql' : 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `backup-${record.Tenant_ID}-${dayjs(record.Started_At).format('YYYY-MM-DD_HH-mm')}.${format}`;
      a.click();
    } catch (err) {
      message.error(err.response?.data?.message || `Failed to download .${format} file.`);
    }
  };

  const runExport = async () => {
    setExporting(true);
    try {
      const res = await backupApi.export();
      const blob = new Blob([JSON.stringify(res.data.data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `backup-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      message.success('Backup downloaded.');
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to export backup.');
    } finally {
      setExporting(false);
    }
  };

  const d = draft || settings;
  const nextDue = d?.Enabled && d?.Last_Run_At
    ? dayjs(d.Last_Run_At).add(d.Interval_Minutes, 'minute')
    : null;

  return (
    <div className="page-wrapper">
      {/* Hero banner — same premium language as the Admin Analytics Dashboard */}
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
            <DatabaseOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Data Backup</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>
              Automatic .sql + .json backups, saved to this server's disk
            </Text>
          </div>
        </Space>
        <Space>
          <Button
            icon={<ThunderboltOutlined />} loading={runNowMutation.isPending} size="large"
            onClick={() => runNowMutation.mutate()}
            style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
          >
            Backup Now
          </Button>
          <Button
            icon={<DownloadOutlined />} loading={exporting} size="large" onClick={runExport}
            style={{ background: 'rgba(255,255,255,0.22)', border: 'none', color: '#fff', fontWeight: 600 }}
          >
            Quick JSON Download
          </Button>
        </Space>
      </div>

      {/* KPI row */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <KPICard title="Scheduled Backups" value={(history || []).length} color="#3FC6E8" icon={<ClockCircleOutlined />}
          secondary={d?.Enabled ? `every ${INTERVAL_OPTIONS.find(o => o.value === d?.Interval_Minutes)?.label.replace('Every ', '') || ''}` : 'disabled'}
          span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={0} />
        <KPICard title="Successful" value={successCount} color="#52c41a" icon={<CheckCircleFilled />}
          secondary={failedCount > 0 ? `${failedCount} failed` : 'no failures'}
          span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={40} />
        <KPICard title="Total Saved on Disk" value={formatBytes(totalBackupSize)} color="#722ed1" icon={<FileZipOutlined />}
          secondary={`${(history || []).length} backups kept`}
          span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={80} />
        <KPICard title="Last Backup" value={lastBackup ? dayjs(lastBackup.Started_At).fromNow() : 'never'} color="#fa8c16" icon={<SyncOutlined />}
          secondary={lastBackup ? `${lastBackup.Row_Count?.toLocaleString() || 0} rows` : 'run one now'}
          span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={120} />
      </Row>

      <Row gutter={[16, 16]}>
        {/* Schedule settings */}
        <Col xs={24} lg={9}>
          <Card className="dash-panel-enter erp-card-elevated" loading={settingsLoading}
            title={<Text strong style={{ fontSize: 15 }}>⏱️ Automatic Backup Schedule</Text>}
            style={{ borderRadius: 12 }} bodyStyle={{ padding: '20px 24px' }}>
            <Space direction="vertical" size={18} style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <Text strong style={{ fontSize: 13.5 }}>Enable automatic backups</Text>
                  <br />
                  <Text type="secondary" style={{ fontSize: 12 }}>Runs in the background while the server is running</Text>
                </div>
                <Switch checked={!!d?.Enabled} onChange={(v) => setDraft((p) => ({ ...p, Enabled: v }))} />
              </div>

              <div>
                <Text strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>Backup frequency</Text>
                <Select
                  style={{ width: '100%' }} value={d?.Interval_Minutes || 15}
                  onChange={(v) => setDraft((p) => ({ ...p, Interval_Minutes: v }))}
                  options={INTERVAL_OPTIONS}
                />
              </div>

              <div>
                <Text strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                  Keep how many backups <Tooltip title="Older backups beyond this count are deleted automatically to save disk space."><Text type="secondary">(?)</Text></Tooltip>
                </Text>
                <InputNumber
                  style={{ width: '100%' }} min={5} max={2000}
                  value={d?.Retention_Count || 96}
                  onChange={(v) => setDraft((p) => ({ ...p, Retention_Count: v }))}
                />
              </div>

              <Divider style={{ margin: '4px 0' }} />

              <div>
                <Text strong style={{ fontSize: 12.5 }}><FolderOpenOutlined /> Saved to (on the server):</Text>
                <div style={{ background: '#f5f5f5', borderRadius: 8, padding: '8px 12px', marginTop: 6, wordBreak: 'break-all' }}>
                  <Text code style={{ fontSize: 11.5 }}>{d?.Backup_Dir || '…'}</Text>
                </div>
                <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 4 }}>
                  A hidden folder — not shown in a normal Finder/Desktop view.
                </Text>
              </div>

              {d?.Last_Status && (
                <Alert
                  type={d.Last_Status === 'success' ? 'success' : 'error'} showIcon
                  message={d.Last_Status === 'success'
                    ? `Last run succeeded ${dayjs(d.Last_Run_At).fromNow()}`
                    : `Last run failed: ${d.Last_Error || 'unknown error'}`}
                />
              )}
              {nextDue && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Next backup due {nextDue.fromNow()} ({nextDue.format('DD-MMM HH:mm')})
                </Text>
              )}

              <Button
                type="primary" icon={<SaveOutlined />} block size="large"
                loading={saveMutation.isPending}
                disabled={!draft}
                onClick={() => saveMutation.mutate({
                  Enabled: !!d?.Enabled, Interval_Minutes: d?.Interval_Minutes || 15, Retention_Count: d?.Retention_Count || 96,
                })}
                style={{ background: '#3FC6E8', borderColor: '#3FC6E8', fontWeight: 600 }}
              >
                Save Schedule
              </Button>
            </Space>
          </Card>
        </Col>

        {/* History */}
        <Col xs={24} lg={15}>
          <Card className="dash-panel-enter erp-card-elevated" title={<Text strong style={{ fontSize: 15 }}>🗂️ Backup History</Text>}
            bodyStyle={{ padding: 0 }} style={{ borderRadius: 12 }}>
            <Table
              bordered size="middle" loading={historyLoading}
              dataSource={history || []} rowKey="Backup_ID"
              pagination={{ pageSize: 8 }}
              locale={{ emptyText: 'No backups yet — click "Backup Now" above to create the first one.' }}
              columns={[
                {
                  title: 'When', dataIndex: 'Started_At',
                  render: (v) => <div><Text style={{ fontSize: 13 }}>{dayjs(v).format('DD-MMM HH:mm:ss')}</Text><br /><Text type="secondary" style={{ fontSize: 11 }}>{dayjs(v).fromNow()}</Text></div>,
                },
                {
                  title: 'Trigger', dataIndex: 'Trigger_Type',
                  render: (v) => <Tag color={v === 'manual' ? 'blue' : 'purple'}>{v}</Tag>,
                },
                {
                  title: 'Status', dataIndex: 'Status',
                  render: (v) => v === 'success'
                    ? <Tag icon={<CheckCircleFilled />} color="success">success</Tag>
                    : v === 'failed'
                    ? <Tooltip title="Click a row's status for details if it failed"><Tag icon={<CloseCircleFilled />} color="error">failed</Tag></Tooltip>
                    : <Tag color="processing">running</Tag>,
                },
                { title: 'Rows', dataIndex: 'Row_Count', align: 'right', render: (v) => v != null ? v.toLocaleString() : '-' },
                {
                  title: 'Size (.sql / .json)',
                  render: (_, r) => <Text style={{ fontSize: 12 }}>{formatBytes(r.Sql_Size_Bytes)} / {formatBytes(r.Json_Size_Bytes)}</Text>,
                },
                {
                  title: 'Download', align: 'center',
                  render: (_, r) => r.Status === 'success' ? (
                    <Space size={4}>
                      <Button size="small" onClick={() => downloadFile(r, 'sql')}>.sql</Button>
                      <Button size="small" onClick={() => downloadFile(r, 'json')}>.json</Button>
                    </Space>
                  ) : <Text type="secondary" style={{ fontSize: 11 }}>—</Text>,
                },
              ]}
            />
          </Card>
        </Col>
      </Row>

      <Alert
        type="info" showIcon style={{ marginTop: 16, borderRadius: 8 }}
        message="This exports and saves data — it does not restore it"
        description="There is no restore feature yet. Bringing a backup back into the system would need a separate, carefully-reviewed process to make sure it can never overwrite live data by mistake."
      />

      <Card className="erp-card" style={{ marginTop: 16, borderRadius: 12 }}
        title={<span><DatabaseOutlined style={{ color: '#3FC6E8' }} /> What gets backed up — {totalRows.toLocaleString()} rows across {tables?.length || 0} tables</span>}>
        <Table
          bordered
          size="middle" loading={tablesLoading} dataSource={tables || []} rowKey="table"
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Table', dataIndex: 'table' },
            { title: 'Rows', dataIndex: 'rows', align: 'right', render: (v) => v == null ? <Text type="secondary">-</Text> : v.toLocaleString() },
          ]}
        />
      </Card>
    </div>
  );
}
