import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Table, Select, Typography, Space, Tag, Button, Alert, message, Divider, Switch, Input, Collapse, Row, Col, Card,
} from 'antd';
import {
  PrinterOutlined, CheckCircleFilled, CloseCircleFilled, ReloadOutlined, ExperimentOutlined,
  HistoryOutlined, DesktopOutlined, EditOutlined, FileTextOutlined, TagsOutlined, BarChartOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { tenantApi, printerConfigApi } from '../../api/modules';
import { connectQZ, listPrinters, invalidatePrinterCache, testPrint, getPrinterStatus, PRINTER_ROLES } from '../../utils/printService';
import { getTerminalId } from '../../utils/terminalIdentity';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';

const { Title, Text } = Typography;
const { Option } = Select;

// Static fallback labels/hints, used only until GET /api/printer-config/roles
// resolves — keeps this in sync with server/src/routes/printerConfig.js's
// ROLE_META without the page ever showing a blank table on first load.
const FALLBACK_ROLE_META = {
  quotation:     { label: 'Quotation',            hint: 'Price quotations given to customers before a sale.' },
  sales_bill:    { label: 'Sales Bill / Invoice',  hint: 'The final tax invoice for a completed sale.' },
  purchase_bill: { label: 'Purchase Bill',         hint: 'Bills recorded for stock/gold purchased from suppliers.' },
  barcode:       { label: 'Barcode / RFID Label',  hint: 'Stock tag labels — usually a dedicated thermal barcode printer.' },
  receipt:       { label: 'Receipt',               hint: 'POS receipts and payment/collection acknowledgements.' },
  credit_note:   { label: 'Credit Note',            hint: 'Issued to a customer for a sales return.' },
  debit_note:    { label: 'Debit Note',             hint: 'Issued to a supplier for a purchase return.' },
  reports:       { label: 'Reports',                hint: 'Printed reports (day book, stock reports, etc).' },
  other:         { label: 'Other',                  hint: 'Everything else with no more specific role above.' },
};

const STATUS_META = {
  connected:    { color: 'green',   text: 'Ready' },
  error:        { color: 'orange',  text: 'Error' },
  unknown:      { color: 'default', text: 'Not tested yet' },
};

const CONNECTION_TYPE_OPTIONS = ['USB', 'Network', 'WiFi', 'Bluetooth', 'Shared'];

// Groups the 9 document-type roles into the real hardware categories a shop
// actually has sitting on the counter — a thermal barcode printer, a
// thermal receipt printer, and a regular A4/laser printer for proper
// documents — rather than one flat undifferentiated list. Each category
// gets its own card below so "which physical printer handles what" reads
// at a glance.
const ROLE_CATEGORIES = [
  {
    key: 'billing', title: '🧾 Billing Documents', icon: <FileTextOutlined />, color: '#3FC6E8',
    hint: 'Usually a regular A4 printer, or a dot-matrix/laser printer kept for invoices.',
    roles: ['quotation', 'sales_bill', 'purchase_bill', 'credit_note', 'debit_note'],
  },
  {
    key: 'thermal', title: '🖨️ Thermal & Label Printers', icon: <TagsOutlined />, color: '#fa8c16',
    hint: 'Dedicated thermal hardware — a barcode/RFID tag printer and a receipt printer are usually two separate physical devices.',
    roles: ['barcode', 'receipt'],
  },
  {
    key: 'other', title: '📊 Reports & Other', icon: <BarChartOutlined />, color: '#722ed1',
    hint: 'Everything else — day book, stock reports, and any document without a more specific role above.',
    roles: ['reports', 'other'],
  },
];

export default function PrinterSettingsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [qzConnected, setQzConnected] = useState(null); // null = checking, true/false = known
  const [osPrinters, setOsPrinters] = useState([]);
  const [branchId, setBranchId] = useState(null);
  // §18 — when on, every assignment/read below is scoped to THIS computer
  // only (Terminal_ID), on top of whatever branch is selected. Off (the
  // default) behaves exactly as before this feature existed: branch/tenant
  // level only.
  const [terminalScope, setTerminalScope] = useState(false);
  const terminalId = getTerminalId();
  const [saving, setSaving] = useState({});
  const [testing, setTesting] = useState({});
  const [renamingTerminal, setRenamingTerminal] = useState(false);
  const [terminalNameDraft, setTerminalNameDraft] = useState('');
  // Bumped (setter only — the value itself is never read) after every test
  // print purely to force this component to re-render, since
  // getPrinterStatus() reads a plain module-level cache outside React
  // state (shared across every page that prints, not just this one).
  const [, setStatusTick] = useState(0);

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const qzStatusRef = useRef(null);
  const branchRef = useRef(null);
  const rolesRef = useRef(null);
  const closingRef = useRef(null);
  const tourSteps = [
    { title: '1. Is This Computer Ready to Print Silently?', description: 'QZ Tray is a free small app (download at qz.io) that works identically on Mac and Windows, and must be installed and running on THIS computer for documents to print automatically without a print dialog popping up. This banner tells you if it\'s detected right now — click Retry after installing it.', target: () => qzStatusRef.current },
    { title: '2. Pick a Branch, or This Computer Only', description: 'Leave the branch blank to set printers for the whole business, or choose a branch if that location has its own different printers connected. Turn on "This computer only" if two computers at the same branch need to print to different printers.', target: () => branchRef.current },
    { title: '3. Assign a Printer to Each Document Type', description: 'Pick the exact OS printer for each of the 9 document types — Quotation, Sales Bill, Purchase Bill, Barcode, Receipt, Credit Note, Debit Note, Reports, and Other. Once assigned, that document type always prints to that exact printer. Use Test Print to confirm it actually works before relying on it.', target: () => rolesRef.current },
    { title: '4. Without This Setup', description: 'Everything still works even if you skip this page — you\'ll just see the normal print dialog and have to pick a printer by hand every single time. Setting this up once here makes all future printing silent and automatic on this computer.', target: () => closingRef.current },
  ];

  const { data: branches } = useQuery({
    queryKey: ['branches'],
    queryFn: () => tenantApi.getBranches().then(r => r.data.data),
  });

  const { data: roleMeta } = useQuery({
    queryKey: ['printer-config-roles'],
    queryFn: () => printerConfigApi.getRoles().then(r => r.data.data),
    staleTime: Infinity, // static server-side metadata, never changes at runtime
  });
  const roles = (roleMeta || PRINTER_ROLES.map((key) => ({ key, ...FALLBACK_ROLE_META[key] })));

  // Register/heartbeat this computer once on load (spec §18) — lets the
  // admin recognize it later ("Billing Computer 1") instead of a bare id,
  // and lets other admins on other computers see it in Manage Computers
  // below. A repeat visit just touches Last_Seen_Date server-side.
  const { data: thisTerminal, refetch: refetchThisTerminal } = useQuery({
    queryKey: ['this-terminal', terminalId],
    queryFn: () => printerConfigApi.registerTerminal({ terminalId }).then((r) => r.data.data),
  });

  const { data: terminals, refetch: refetchTerminals } = useQuery({
    queryKey: ['terminals'],
    queryFn: () => printerConfigApi.getTerminals().then((r) => r.data.data),
  });

  const { data: config, isLoading, refetch } = useQuery({
    queryKey: ['printer-config', branchId, terminalScope],
    queryFn: () => printerConfigApi.get({
      ...(branchId ? { branchId } : {}),
      ...(terminalScope ? { terminalId } : {}),
    }).then(r => r.data.data),
  });

  const checkQZ = useCallback(async () => {
    setQzConnected(null);
    const connected = await connectQZ();
    setQzConnected(connected);
    if (connected) setOsPrinters(await listPrinters());
    else setOsPrinters([]);
  }, []);

  useEffect(() => { checkQZ(); }, [checkQZ]);

  const assignPrinter = async (role, printerName) => {
    setSaving(prev => ({ ...prev, [role]: true }));
    try {
      await printerConfigApi.save({
        role, printerName,
        branchId: branchId || undefined,
        terminalId: terminalScope ? terminalId : undefined,
      });
      message.success(terminalScope ? 'Printer assigned for this computer.' : 'Printer assigned.');
      invalidatePrinterCache();
      qc.invalidateQueries(['printer-config']);
      refetch();
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to assign printer.');
    } finally {
      setSaving(prev => ({ ...prev, [role]: false }));
    }
  };

  const setConnectionType = async (role, connectionType) => {
    const current = config?.[role];
    if (!current?.Printer_Name) return;
    try {
      await printerConfigApi.save({
        role, printerName: current.Printer_Name, connectionType,
        branchId: branchId || undefined,
        terminalId: terminalScope ? terminalId : undefined,
      });
      refetch();
    } catch {
      message.error('Failed to save connection type.');
    }
  };

  // Test Print (spec §13) — a real test document to the exact assigned
  // printer, with a clear pass/fail message, not a silent fallback.
  const runTestPrint = async (role, printerName) => {
    setTesting((prev) => ({ ...prev, [role]: true }));
    try {
      const result = await testPrint(printerName, role);
      if (result.success) message.success(`✓ ${printerName} connected successfully.`);
      else message.error(`⚠ Unable to connect to ${printerName}. ${result.error || ''}`);
    } finally {
      setTesting((prev) => ({ ...prev, [role]: false }));
      setStatusTick((t) => t + 1);
    }
  };

  const saveTerminalName = async () => {
    if (!terminalNameDraft.trim()) return;
    try {
      await printerConfigApi.registerTerminal({ terminalId, terminalName: terminalNameDraft.trim() });
      message.success('Computer renamed.');
      setRenamingTerminal(false);
      refetchThisTerminal();
      refetchTerminals();
    } catch { message.error('Failed to rename this computer.'); }
  };

  const columns = [
    {
      title: 'Document Type', dataIndex: 'label', width: 200,
      render: (label, row) => (
        <div>
          <Text strong>{label}</Text>
          <div><Text type="secondary" style={{ fontSize: 11 }}>{row.hint}</Text></div>
        </div>
      ),
    },
    {
      title: 'Assigned Printer', width: 260,
      render: (_, row) => {
        const current = config?.[row.key]?.Printer_Name;
        return (
          <Select
            style={{ width: '100%' }}
            placeholder={qzConnected ? 'Select printer' : 'Connect QZ Tray to see printers'}
            disabled={!qzConnected || saving[row.key]}
            loading={saving[row.key]}
            value={osPrinters.includes(current) ? current : undefined}
            onChange={(v) => assignPrinter(row.key, v)}
            showSearch
          >
            {osPrinters.map(p => <Option key={p} value={p}>{p}</Option>)}
          </Select>
        );
      },
    },
    {
      // §4 — informational only, never verified against anything live
      // (QZ Tray's printer list doesn't expose real connection-type data).
      title: 'Connection', width: 130,
      render: (_, row) => {
        const current = config?.[row.key];
        if (!current?.Printer_Name) return <Text type="secondary">—</Text>;
        return (
          <Select
            style={{ width: '100%' }} size="small" allowClear placeholder="Not set"
            value={current.Connection_Type || undefined}
            onChange={(v) => setConnectionType(row.key, v)}
          >
            {CONNECTION_TYPE_OPTIONS.map((c) => <Option key={c} value={c}>{c}</Option>)}
          </Select>
        );
      },
    },
    {
      title: 'Default', width: 100,
      render: (_, row) => {
        const current = config?.[row.key]?.Printer_Name;
        return current
          ? <Tag color="green" icon={<CheckCircleFilled />}>Default</Tag>
          : <Tag color="default" icon={<CloseCircleFilled />}>Not set</Tag>;
      },
    },
    {
      title: 'Status', width: 120,
      render: (_, row) => {
        const current = config?.[row.key]?.Printer_Name;
        if (!current) return <Tag color="default">—</Tag>;
        const s = STATUS_META[getPrinterStatus(current)] || STATUS_META.unknown;
        return <Tag color={s.color}>{s.text}</Tag>;
      },
    },
    {
      title: 'Test Print', width: 130,
      render: (_, row) => {
        const current = config?.[row.key]?.Printer_Name;
        return (
          <Button
            size="small" icon={<ExperimentOutlined />}
            disabled={!current || !qzConnected}
            loading={testing[row.key]}
            onClick={() => runTestPrint(row.key, current)}
          >
            Test
          </Button>
        );
      },
    },
  ];

  const terminalColumns = [
    { title: 'Computer', dataIndex: 'Terminal_Name', render: (v, r) => <Space>{v}{r.Terminal_ID === terminalId && <Tag color="blue" style={{ fontSize: 10 }}>This computer</Tag>}</Space> },
    { title: 'Branch', dataIndex: 'Branch_ID', render: (v) => (branches || []).find((b) => b.Branch_ID === v)?.Branch_Name || <Text type="secondary">Any</Text> },
    { title: 'Last Seen', dataIndex: 'Last_Seen_Date', render: (v) => v ? new Date(v).toLocaleString() : '—' },
  ];

  const assignedCount = roles.filter((r) => config?.[r.key]?.Printer_Name).length;
  const notAssignedCount = roles.length - assignedCount;

  return (
    <div className="page-wrapper">
      {/* Hero banner — same premium language as the other Admin screens */}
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
            <PrinterOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Printer Settings</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>
              Every device — thermal, label, and regular printers — connected once, used automatically
            </Text>
          </div>
        </Space>
        <Button
          size="large" icon={<HistoryOutlined />} onClick={() => navigate('/admin/print-history')}
          style={{ background: 'rgba(255,255,255,0.95)', border: 'none', fontWeight: 600 }}
        >
          Print History
        </Button>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <KPICard title="Document Types" value={roles.length} color="#3FC6E8" icon={<FileTextOutlined />}
          secondary="each gets its own printer" span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={0} />
        <KPICard title="Assigned" value={assignedCount} color="#52c41a" icon={<CheckCircleFilled />}
          secondary="ready to print silently" span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={40} />
        <KPICard title="Not Yet Assigned" value={notAssignedCount} color={notAssignedCount > 0 ? '#fa8c16' : '#888'} icon={<CloseCircleFilled />}
          secondary={notAssignedCount > 0 ? 'falls back to print dialog' : 'all set up'} span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={80} />
        <KPICard title="Printers Detected" value={osPrinters.length} color="#722ed1" icon={<DesktopOutlined />}
          secondary={qzConnected ? 'via QZ Tray on this PC' : 'QZ Tray not connected'} span={{ xs: 12, sm: 12, md: 6, lg: 6, xl: 6 }} animDelay={120} />
      </Row>

      <div ref={qzStatusRef}>
      {qzConnected === null && (
        <Alert type="info" showIcon message="Checking for QZ Tray..." style={{ marginBottom: 16, borderRadius: 8 }} />
      )}
      {qzConnected === false && (
        <Alert
          type="warning" showIcon style={{ marginBottom: 16, borderRadius: 8 }}
          message="QZ Tray not detected"
          description={
            <span>
              Install the free <a href="https://qz.io/download/" target="_blank" rel="noreferrer">QZ Tray</a> app
              (works the same way on Mac and Windows) on this computer, then click Retry below. Without it, printing
              still works exactly as before — you'll just be shown the normal print dialog and pick a printer each time.
            </span>
          }
          action={<Button size="small" icon={<ReloadOutlined />} onClick={checkQZ}>Retry</Button>}
        />
      )}
      {qzConnected === true && (
        <Alert
          type="success" showIcon style={{ marginBottom: 16, borderRadius: 8 }}
          message={`QZ Tray connected — ${osPrinters.length} printer(s) detected on this computer`}
          action={<Button size="small" icon={<ReloadOutlined />} onClick={checkQZ}>Refresh</Button>}
        />
      )}
      </div>

      <div ref={branchRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12, marginBottom: 16 }} bodyStyle={{ padding: '18px 20px' }}>
        <Space size={24} wrap>
          <span>
            <Text strong style={{ marginRight: 12 }}>Branch (optional — leave blank to set for the whole business):</Text>
            <Select allowClear placeholder="All branches" style={{ width: 220 }} value={branchId} onChange={setBranchId} disabled={terminalScope}>
              {(branches || []).map(b => <Option key={b.Branch_ID} value={b.Branch_ID}>{b.Branch_Name}</Option>)}
            </Select>
          </span>
          <span>
            <Text strong style={{ marginRight: 8 }}>
              <DesktopOutlined /> This computer only
            </Text>
            <Switch checked={terminalScope} onChange={setTerminalScope} />
          </span>
          {terminalScope && (
            <span>
              {renamingTerminal ? (
                <Space>
                  <Input size="small" style={{ width: 180 }} value={terminalNameDraft} onChange={(e) => setTerminalNameDraft(e.target.value)} onPressEnter={saveTerminalName} autoFocus />
                  <Button size="small" type="primary" onClick={saveTerminalName}>Save</Button>
                  <Button size="small" onClick={() => setRenamingTerminal(false)}>Cancel</Button>
                </Space>
              ) : (
                <Text>
                  Editing: <Text strong>{thisTerminal?.Terminal_Name || 'Unnamed Computer'}</Text>
                  <Button type="link" size="small" icon={<EditOutlined />} onClick={() => { setTerminalNameDraft(thisTerminal?.Terminal_Name || ''); setRenamingTerminal(true); }} />
                </Text>
              )}
            </span>
          )}
        </Space>
        {terminalScope && (
          <div style={{ marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Assignments made below apply ONLY to this exact computer — other computers, even at the same branch, keep using their own or the branch/business default.
            </Text>
          </div>
        )}
      </Card>
      </div>

      <div ref={rolesRef}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {ROLE_CATEGORIES.map((cat) => (
            <Card key={cat.key} className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}
              title={
                <Space>
                  <span style={{ color: cat.color, fontSize: 16 }}>{cat.icon}</span>
                  <Text strong style={{ fontSize: 15 }}>{cat.title}</Text>
                  <Tag color="purple">{cat.roles.length}</Tag>
                </Space>
              }
            >
              <div style={{ padding: '2px 20px 0', marginTop: -4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>{cat.hint}</Text>
              </div>
              <Table
                bordered
                columns={columns}
                dataSource={roles.filter((r) => cat.roles.includes(r.key))}
                rowKey="key"
                loading={isLoading}
                pagination={false}
                size="middle"
                scroll={{ x: 'max-content' }}
                style={{ marginTop: 12 }}
              />
            </Card>
          ))}
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12, marginTop: 16 }} bodyStyle={{ padding: 0 }}>
        <Collapse
          bordered={false}
          style={{ borderRadius: 12, background: 'transparent' }}
          items={[{
            key: 'terminals',
            label: <Space><DesktopOutlined />Manage Computers ({(terminals || []).length})</Space>,
            children: (
              <Table
                bordered
                columns={terminalColumns}
                dataSource={terminals || []}
                rowKey="Terminal_ID"
                size="middle"
                pagination={false}
                locale={{ emptyText: 'No computers have opened Printer Settings yet.' }}
              />
            ),
          }]}
        />
      </Card>

      <div ref={closingRef}>
      <Divider />
      <Alert
        type="info" showIcon style={{ borderRadius: 8 }}
        message="How this works"
        description="Once a printer is assigned to a document type here, every print of that type goes silently to that exact printer — no dialog, no picking a printer each time. The priority is: this computer's own assignment (if 'This computer only' was used) first, then the branch assignment, then the whole-business default. This only takes effect on computers that have QZ Tray installed and running (identically on Mac and Windows); other computers keep using the normal print dialog, where you can still pick any printer by hand for a one-off job."
      />
      </div>

      <PageTour steps={tourSteps} />
    </div>
  );
}
