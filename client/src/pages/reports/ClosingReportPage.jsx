/**
 * Closing Report — date-range inventory reconciliation, broken down by
 * Metal Type (filter) and Item Type (row):
 *   Opening Stock + Additions + Approval Receipts - Sales - Approval Issues
 *   = Closing Stock
 * plus an all-time "Number of Tags" count per item type (every ornament gets
 * exactly one Article_Number/tag on creation, so this figure is independent
 * of the date filter — see server/src/services/closingReportService.js).
 */
import React, { useState, useRef } from 'react';
import {
  Row, Col, Card, Select, DatePicker, Button, Space, Table, Typography, Statistic, message,
} from 'antd';
import { DownloadOutlined, PrinterOutlined, FilePdfOutlined, GoldOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '../../api/modules';
import { formatWeight } from '../../utils/calculations';
import PageTour from '../../components/PageTour';
import KPICard from '../../components/KPICard';
import dayjs from 'dayjs';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

const METAL_OPTIONS = ['All', 'Gold', 'Silver', 'Diamond', 'Platinum'];

const exportCSV = (data, filename) => {
  if (!data?.length) { message.warning('No data.'); return; }
  const csv = [Object.keys(data[0]).join(','), ...data.map(r => Object.values(r).map(v => `"${v ?? ''}"`).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `${filename}_${dayjs().format('YYYYMMDD')}.csv`; a.click();
};

export default function ClosingReportPage() {
  const [metal, setMetal] = useState('All');
  const [dateRange, setDateRange] = useState([dayjs().startOf('month'), dayjs()]);
  const [pdfLoading, setPdfLoading] = useState(false);

  const fromDate = dateRange[0].format('YYYY-MM-DD');
  const toDate = dateRange[1].format('YYYY-MM-DD');

  const { data, isLoading } = useQuery({
    queryKey: ['closing-report', metal, fromDate, toDate],
    queryFn: () => reportsApi.closingReport({ metal, fromDate, toDate }).then(r => r.data.data),
  });

  const rows = data?.rows || [];
  const totals = data?.totals || {};

  const downloadPdf = async () => {
    setPdfLoading(true);
    try {
      const res = await reportsApi.closingReportPdf({ metal, fromDate, toDate });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `closing-report_${fromDate}_to_${toDate}.pdf`; a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      message.error('Failed to generate PDF.');
    } finally {
      setPdfLoading(false);
    }
  };

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const filtersRef = useRef(null);
  const summaryRef = useRef(null);
  const tableRef = useRef(null);
  const exportRef = useRef(null);
  const tourSteps = [
    { title: '1. Metal & Date Range', description: 'Pick a metal (or "All Metals") and the date range to reconcile — the report shows every item type\'s stock movement for that window.', target: () => filtersRef.current },
    { title: '2. Summary', description: 'Quick totals across every item type — opening/closing weight & pieces, and total tags on file.', target: () => summaryRef.current },
    { title: '3. Item Type Grid', description: 'One row per item type: Opening Stock, Additions, Sales Returns, Approval/Workshop/Interbranch Receipts, then Sales, Approval/Workshop/Interbranch Issues, then Closing Stock — plus how many tags/barcodes exist for it. Closing Stock is calculated automatically from all of those, never entered directly. Melt Consumption shows separately below the grid, since a melt has no single item type to attribute it to.', target: () => tableRef.current },
    { title: '4. Export', description: 'Excel Export downloads a CSV (opens directly in Excel). Download PDF generates a formatted printable file. Print opens your browser\'s print dialog.', target: () => exportRef.current },
  ];

  // Extended from 5 components to the full 12 the Transaction Menu spec
  // names (Sales Return, Workshop Receipt/Issue, Interbranch Receipt/
  // Issue) — Purchase Return is deliberately absent (no such workflow
  // exists anywhere in this codebase yet); Melt Consumption is shown as
  // its own summary figure below, not a column here, since a melt has no
  // item-type to attribute it to.
  const columns = [
    { title: 'Item Type', dataIndex: 'itemType', fixed: 'left', width: 150, render: (v) => <Text strong>{v}</Text> },
    { title: 'Opening Wt', dataIndex: 'openingWeight', width: 100, render: formatWeight },
    { title: 'Opening Pcs', dataIndex: 'openingPieces', width: 100 },
    { title: 'Add Pcs', dataIndex: 'addPieces', width: 90 },
    { title: 'Add Wt', dataIndex: 'addWeight', width: 90, render: formatWeight },
    { title: 'Sales Return Pcs', dataIndex: 'salesReturnPieces', width: 120 },
    { title: 'Sales Return Wt', dataIndex: 'salesReturnWeight', width: 120, render: formatWeight },
    { title: 'Sold Pcs', dataIndex: 'soldPieces', width: 90 },
    { title: 'Sold Wt', dataIndex: 'soldWeight', width: 90, render: formatWeight },
    { title: 'Appr. Issue Pcs', dataIndex: 'approvalIssuePieces', width: 110 },
    { title: 'Appr. Issue Wt', dataIndex: 'approvalIssueWeight', width: 110, render: formatWeight },
    { title: 'Appr. Receive Pcs', dataIndex: 'approvalReceivePieces', width: 120 },
    { title: 'Appr. Receive Wt', dataIndex: 'approvalReceiveWeight', width: 120, render: formatWeight },
    { title: 'Workshop Issue Pcs', dataIndex: 'workshopIssuePieces', width: 130 },
    { title: 'Workshop Issue Wt', dataIndex: 'workshopIssueWeight', width: 130, render: formatWeight },
    { title: 'Workshop Receive Pcs', dataIndex: 'workshopReceivePieces', width: 140 },
    { title: 'Workshop Receive Wt', dataIndex: 'workshopReceiveWeight', width: 140, render: formatWeight },
    { title: 'Interbranch Issue Pcs', dataIndex: 'interbranchIssuePieces', width: 140 },
    { title: 'Interbranch Issue Wt', dataIndex: 'interbranchIssueWeight', width: 140, render: formatWeight },
    { title: 'Interbranch Receive Pcs', dataIndex: 'interbranchReceivePieces', width: 150 },
    { title: 'Interbranch Receive Wt', dataIndex: 'interbranchReceiveWeight', width: 150, render: formatWeight },
    { title: 'Closing Wt', dataIndex: 'closingWeight', width: 100, render: (v) => <Text strong style={{ color: '#3FC6E8' }}>{formatWeight(v)}</Text> },
    { title: 'Closing Pcs', dataIndex: 'closingPieces', width: 100, render: (v) => <Text strong style={{ color: '#3FC6E8' }}>{v}</Text> },
    { title: 'Tags', dataIndex: 'tags', width: 80, fixed: 'right' },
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
            <GoldOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Closing Report</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Date-wise inventory reconciliation — Opening → Additions → Sales → Approval → Closing Stock</Text>
          </div>
        </Space>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ marginBottom: 16, borderRadius: 12 }} bodyStyle={{ padding: '14px 16px' }}>
        <div ref={filtersRef}>
          <Space wrap size={12}>
            <Select value={metal} onChange={setMetal} style={{ width: 150 }}>
              {METAL_OPTIONS.map(m => <Select.Option key={m} value={m}>{m === 'All' ? 'All Metals' : m}</Select.Option>)}
            </Select>
            <RangePicker
              value={dateRange}
              onChange={(d) => d && setDateRange(d)}
              format="DD-MMM-YYYY"
              presets={[
                { label: 'This Month', value: [dayjs().startOf('month'), dayjs()] },
                { label: 'Last Month', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
                { label: 'This Year', value: [dayjs().startOf('year'), dayjs()] },
              ]}
            />
          </Space>
        </div>
      </Card>

      <div ref={summaryRef}>
        <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
          {[
            { label: 'Opening Weight', value: totals.openingWeight, formatter: formatWeight, color: '#1890ff' },
            { label: 'Opening Pieces', value: totals.openingPieces, color: '#1890ff' },
            { label: 'Closing Weight', value: totals.closingWeight, formatter: formatWeight, color: '#3FC6E8' },
            { label: 'Closing Pieces', value: totals.closingPieces, color: '#3FC6E8' },
            { label: 'Total Tags', value: totals.tags, color: '#52c41a' },
          ].map((s, i) => (
            <KPICard key={i} title={s.label} value={s.value || 0} formatter={s.formatter} color={s.color}
              span={{ xs: 12, sm: 8, md: 4 }} animDelay={i * 40} />
          ))}
        </Row>
      </div>

      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12 }} bodyStyle={{ padding: '12px 16px' }}
        extra={
          <Space ref={exportRef} wrap>
            <Button icon={<DownloadOutlined />} onClick={() => exportCSV(rows, 'closing_report')}>Excel Export</Button>
            <Button icon={<FilePdfOutlined />} loading={pdfLoading} onClick={downloadPdf}>Download PDF</Button>
            <Button icon={<PrinterOutlined />} onClick={() => window.print()}>Print</Button>
          </Space>
        }
        title={<Title level={5} style={{ margin: 0 }}>Item Type Breakdown</Title>}
      >
        <div ref={tableRef}>
          <Table
            bordered
            scroll={{ x: 'max-content' }}
            columns={columns}
            dataSource={rows}
            rowKey="itemType"
            loading={isLoading}
            size="middle"
            pagination={false}
            summary={() => (
              <Table.Summary.Row style={{ background: '#E6FAFD' }}>
                <Table.Summary.Cell index={0}><Text strong>TOTAL</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={1}><Text strong>{formatWeight(totals.openingWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={2}><Text strong>{totals.openingPieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={3}><Text strong>{totals.addPieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={4}><Text strong>{formatWeight(totals.addWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={5}><Text strong>{totals.salesReturnPieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={6}><Text strong>{formatWeight(totals.salesReturnWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={7}><Text strong>{totals.soldPieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={8}><Text strong>{formatWeight(totals.soldWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={9}><Text strong>{totals.approvalIssuePieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={10}><Text strong>{formatWeight(totals.approvalIssueWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={11}><Text strong>{totals.approvalReceivePieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={12}><Text strong>{formatWeight(totals.approvalReceiveWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={13}><Text strong>{totals.workshopIssuePieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={14}><Text strong>{formatWeight(totals.workshopIssueWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={15}><Text strong>{totals.workshopReceivePieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={16}><Text strong>{formatWeight(totals.workshopReceiveWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={17}><Text strong>{totals.interbranchIssuePieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={18}><Text strong>{formatWeight(totals.interbranchIssueWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={19}><Text strong>{totals.interbranchReceivePieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={20}><Text strong>{formatWeight(totals.interbranchReceiveWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={21}><Text strong style={{ color: '#3FC6E8' }}>{formatWeight(totals.closingWeight)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={22}><Text strong style={{ color: '#3FC6E8' }}>{totals.closingPieces || 0}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={23}><Text strong>{totals.tags || 0}</Text></Table.Summary.Cell>
              </Table.Summary.Row>
            )}
          />
        </div>
      </Card>

      {/* Melt Consumption — a separate tenant-wide figure, not a column in
          the grid above: a melt has no item-type to attribute it to
          (tbl_melting_refining_log carries no ornament/item-type reference). */}
      {data?.meltConsumption && (data.meltConsumption.pieces > 0 || data.meltConsumption.weight > 0) && (
        <Card className="dash-panel-enter erp-card-elevated" style={{ marginTop: 12, borderRadius: 12 }} bodyStyle={{ padding: '12px 16px' }}>
          <Space size={24}>
            <Statistic title="Melt Consumption (all metals, this period)" value={formatWeight(data.meltConsumption.weight)} valueStyle={{ color: '#3FC6E8', fontSize: 18 }} />
            <Statistic title="Melt Entries" value={data.meltConsumption.pieces} valueStyle={{ fontSize: 18 }} />
          </Space>
        </Card>
      )}

      <PageTour steps={tourSteps} />
    </div>
  );
}
