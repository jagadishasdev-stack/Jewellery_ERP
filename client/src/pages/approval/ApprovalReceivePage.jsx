import React, { useState, useRef } from 'react';
import { Row, Col, Card, Typography, Input, Button, Table, Tag, DatePicker, message, Empty, Alert, Space, Modal } from 'antd';
import { SearchOutlined, UndoOutlined, PrinterOutlined, CheckCircleFilled } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { approvalApi } from '../../api/modules';
import { formatCurrency, formatWeight } from '../../utils/calculations';
import { printTaggedReceiveVoucher } from '../../utils/approvalVoucherPrint';
import ApprovalNavTabs from './ApprovalNavTabs';
import PageTour from '../../components/PageTour';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

export default function ApprovalReceivePage() {
  const [voucherNumber, setVoucherNumber] = useState('');
  const [issue, setIssue] = useState(null);
  const [pendingItems, setPendingItems] = useState([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [receiveDate, setReceiveDate] = useState(dayjs());
  const [remarks, setRemarks] = useState('');

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const searchCardRef = useRef(null);
  const tableCardRef = useRef(null);
  const receiveRef = useRef(null);
  const tourSteps = [
    { title: '1. Find the Voucher', description: 'Type or scan the Approval Issue voucher number here to pull up every item still pending against it.', target: () => searchCardRef.current },
    { title: '2. Select What Came Back', description: 'Tick the items the customer is returning or has bought. Anything left unticked stays "Pending" on this voucher for a later visit.', target: () => tableCardRef.current },
    { title: '3. Confirm the Receive', description: 'Set the receive date and any remarks, then click here — this closes out the selected items and updates the voucher to Partial or Completed automatically.', target: () => receiveRef.current },
  ];

  const searchMutation = useMutation({
    mutationFn: (v) => approvalApi.getIssueByVoucher(v),
    onSuccess: (res) => {
      setIssue(res.data.data.issue);
      setPendingItems(res.data.data.pendingItems || []);
      setSelectedRowKeys([]);
    },
    onError: (err) => {
      setIssue(null); setPendingItems([]);
      message.error(err.response?.data?.message || 'Voucher not found.');
    },
  });

  const [createdReceive, setCreatedReceive] = useState(null); // { receive, issue, items }

  const receiveMutation = useMutation({
    mutationFn: (data) => approvalApi.createReceive(data),
    onSuccess: (res) => {
      message.success(`Receive voucher ${res.data.data.Voucher_Number} created — status now ${res.data.data.status}.`);
      setCreatedReceive({ receive: res.data.data, issue, items: selectedItems });
      setVoucherNumber(''); setIssue(null); setPendingItems([]); setSelectedRowKeys([]); setRemarks('');
    },
    onError: (err) => message.error(err.response?.data?.message || 'Failed to process receive.'),
  });

  const selectedItems = pendingItems.filter(i => selectedRowKeys.includes(i.Issue_Item_ID));
  const selectedTotals = selectedItems.reduce((acc, i) => ({
    weight: acc.weight + parseFloat(i.Gross_Weight || 0),
    value: acc.value + parseFloat(i.Approx_Value || 0),
  }), { weight: 0, value: 0 });

  const submitReceive = () => {
    if (selectedRowKeys.length === 0) { message.warning('Select at least one item to receive.'); return; }
    receiveMutation.mutate({
      Issue_ID: issue.Issue_ID, Receive_Date: receiveDate.format('YYYY-MM-DD'),
      Remarks: remarks || null, issueItemIds: selectedRowKeys,
    });
  };

  const columns = [
    { title: 'Barcode', dataIndex: 'Article_Number', render: v => <Text code style={{ fontSize: 11 }}>{v}</Text> },
    { title: 'Purity', dataIndex: 'Purity_Code', render: v => v && <Tag color="purple">{v}</Tag> },
    { title: 'Gross Wt', dataIndex: 'Gross_Weight', render: formatWeight },
    { title: 'Net Wt', dataIndex: 'Net_Gold_Weight', render: formatWeight },
    { title: 'Value', dataIndex: 'Approx_Value', render: formatCurrency },
    { title: 'Status', dataIndex: 'Item_Status', render: v => <Tag color="orange">{v}</Tag> },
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
            <UndoOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Approval Receive</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Record items bought or returned against an approval voucher</Text>
          </div>
        </Space>
      </div>

      <ApprovalNavTabs />

      <div ref={searchCardRef}>
      <Card className="dash-panel-enter erp-card-elevated" style={{ borderRadius: 12, marginBottom: 14 }}>
        <Space.Compact style={{ width: '100%' }}>
          <Input size="large" placeholder="Enter Approval Issue Voucher Number (e.g. APR-ISS-TENANT-20260719-0001)"
            value={voucherNumber} onChange={e => setVoucherNumber(e.target.value)}
            onPressEnter={() => voucherNumber.trim() && searchMutation.mutate(voucherNumber.trim())} />
          <Button type="primary" size="large" icon={<SearchOutlined />} loading={searchMutation.isPending}
            style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }}
            onClick={() => voucherNumber.trim() && searchMutation.mutate(voucherNumber.trim())}>
            Search
          </Button>
        </Space.Compact>
      </Card>
      </div>

      {issue && (
        <Row gutter={14}>
          <Col xs={24} lg={16}>
            <div ref={tableCardRef}>
            <Card size="small" className="dash-panel-enter erp-card-elevated"
              title={<span>Pending Items — {issue.Voucher_Number} <Tag color={issue.Status === 'Partial' ? 'blue' : 'orange'} style={{ marginLeft: 8 }}>{issue.Status}</Tag></span>}
              style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
              {pendingItems.length === 0
                ? <Empty description="No pending items — everything on this voucher has been received." style={{ padding: '24px 0' }} />
                : <Table bordered scroll={{ x: 'max-content' }} columns={columns} dataSource={pendingItems} rowKey="Issue_Item_ID" size="middle" pagination={false}
                    rowSelection={{ selectedRowKeys, onChange: setSelectedRowKeys }} />}
            </Card>
            </div>
          </Col>
          <Col xs={24} lg={8}>
            <Card size="small" title="Party" className="erp-card-elevated" style={{ borderRadius: 12, marginBottom: 14, border: '1px solid var(--ink-300, #d1d5db)' }}>
              <Text strong>{issue.Party_Name || 'Walk-in / Unregistered'}</Text><br />
              {issue.Shop_Name && <Text type="secondary">{issue.Shop_Name}</Text>}<br />
              {issue.Party_Mobile && <Text type="secondary">{issue.Party_Mobile}</Text>}
            </Card>
            <Card size="small" title="Receive Details" className="erp-card-elevated" style={{ borderRadius: 12, marginBottom: 14, border: '1px solid var(--ink-300, #d1d5db)' }}>
              <Text style={{ fontSize: 12, color: '#888' }}>Receive Date</Text>
              <DatePicker style={{ width: '100%', marginBottom: 10 }} value={receiveDate} onChange={setReceiveDate} format="DD-MMM-YYYY" />
              <Text style={{ fontSize: 12, color: '#888' }}>Remarks</Text>
              <Input.TextArea rows={2} value={remarks} onChange={e => setRemarks(e.target.value)} />
            </Card>
            <Card size="small" title="Selected for Receive" className="erp-card-elevated" style={{ borderRadius: 12, border: '1px solid var(--ink-300, #d1d5db)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text type="secondary">Items</Text><Text strong>{selectedRowKeys.length}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text type="secondary">Weight</Text><Text strong>{formatWeight(selectedTotals.weight)}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                <Text type="secondary">Value</Text><Text strong style={{ color: '#3FC6E8' }}>{formatCurrency(selectedTotals.value)}</Text>
              </div>
              {selectedRowKeys.length < pendingItems.length && selectedRowKeys.length > 0 && (
                <Alert type="info" showIcon style={{ marginBottom: 10, fontSize: 11 }}
                  message={`${pendingItems.length - selectedRowKeys.length} item(s) will remain Pending under this voucher.`} />
              )}
              <Button ref={receiveRef} type="primary" block size="large" loading={receiveMutation.isPending} disabled={selectedRowKeys.length === 0}
                style={{ background: '#52c41a', borderColor: '#52c41a' }} onClick={submitReceive}>
                Receive Selected ({selectedRowKeys.length})
              </Button>
            </Card>
          </Col>
        </Row>
      )}

      <Modal
        title={<span><CheckCircleFilled style={{ color: '#52c41a', marginRight: 8 }} />Items Received</span>}
        open={!!createdReceive} closable={false} footer={null}>
        {createdReceive && (
          <>
            <Text style={{ fontSize: 15 }}>Receive voucher <Text code strong>{createdReceive.receive.Voucher_Number}</Text> created successfully.</Text>
            <Space style={{ width: '100%', marginTop: 20 }}>
              <Button icon={<PrinterOutlined />} onClick={() => printTaggedReceiveVoucher(createdReceive.receive, createdReceive.issue, createdReceive.items)}>
                Print Voucher
              </Button>
              <Button type="primary" style={{ background: '#3FC6E8', borderColor: '#3FC6E8' }} onClick={() => setCreatedReceive(null)}>
                Done
              </Button>
            </Space>
          </>
        )}
      </Modal>

      <PageTour steps={tourSteps} />
    </div>
  );
}
