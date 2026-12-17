import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, Typography, Tag, Spin, Empty, Row, Col, Statistic, Button, Table, Alert, message } from 'antd';
import { ArrowLeftOutlined, WalletOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';
import { coreApi, razorpayApi, loadRazorpayCheckout } from './portalApi';

const { Title, Text } = Typography;
const STATUS_COLOR = { Active: 'processing', Matured: 'gold', Redeemed: 'success', Closed: 'default', Cancelled: 'error' };

export default function PortalSchemeDetailPage() {
  const { tenantId, mobile, branding } = usePortal();
  const { groupCode, memberCode } = useParams();
  const navigate = useNavigate();

  const [member, setMember] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [gatewayReady, setGatewayReady] = useState(null); // null = unknown, true/false once checked
  const primary = branding?.primaryColor || '#3FC6E8';

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      coreApi.memberByCode(tenantId, groupCode, memberCode),
      coreApi.ledger(tenantId, mobile),
    ]).then(([rows, txns]) => {
      setMember(Array.isArray(rows) && rows.length ? rows[0] : null);
      setLedger(Array.isArray(txns) ? txns : []);
    }).finally(() => setLoading(false));
  }, [tenantId, groupCode, memberCode, mobile]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    coreApi.paymentGateway(tenantId).then((cfg) => setGatewayReady(!!cfg?.key_id)).catch(() => setGatewayReady(false));
  }, [tenantId]);

  const handlePay = async () => {
    if (!member) return;
    setPaying(true);
    try {
      const cfg = await coreApi.paymentGateway(tenantId);
      if (!cfg?.key_id) {
        message.error('Online payment is not set up for this store yet. Please pay at the counter.');
        setPaying(false);
        return;
      }
      await loadRazorpayCheckout();

      const amountRupees = parseFloat(member.scheme_amount);
      const { order, error } = await razorpayApi.createOrder({
        rpay_amount: amountRupees,
        rpay_receipt: `SCM-${member.member_no}-${Date.now()}`,
        rpay_MembId: member.member_id,
        store_id: tenantId,
      });
      if (error || !order) { message.error(error || 'Could not start payment.'); setPaying(false); return; }

      const rzp = new window.Razorpay({
        key: cfg.key_id,
        amount: order.amount,
        currency: order.currency,
        order_id: order.id,
        name: branding?.companyName || 'Savings Club',
        description: member.scheme_name,
        prefill: { contact: mobile },
        theme: { color: primary },
        handler: async (response) => {
          try {
            const verify = await razorpayApi.verifyPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              amount: order.amount,
              store_id: tenantId,
            });
            if (!verify.success) { message.error(verify.error || 'Payment verification failed.'); setPaying(false); return; }

            await coreApi.payForScheme({
              member_id: member.member_id,
              amount_collected: order.amount, // paise
              mode: '6', // UPI/online — matches SchemeDetailPageV2's online path
              storeID: tenantId,
              pay_sign: response.razorpay_payment_id,
              order_Iid: response.razorpay_order_id,
            });
            message.success('Payment recorded. Thank you!');
            load();
          } catch (e) {
            message.error('Payment succeeded but recording it failed — please contact the store with your payment ID: ' + response.razorpay_payment_id);
          } finally { setPaying(false); }
        },
        modal: { ondismiss: () => setPaying(false) },
      });
      rzp.open();
    } catch (e) {
      message.error(e.message || 'Could not start payment.');
      setPaying(false);
    }
  };

  if (loading) return <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>;
  if (!member) return <Card><Empty description="Scheme not found." /></Card>;

  const canPay = member.member_status === 'Active' && gatewayReady;

  return (
    <div>
      <Button type="link" icon={<ArrowLeftOutlined />} onClick={() => navigate(`/portal/${tenantId}/dashboard`)} style={{ padding: 0, marginBottom: 10 }}>
        Back to Dashboard
      </Button>

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <Title level={5} style={{ margin: 0 }}>{member.scheme_name}</Title>
          <Tag color={STATUS_COLOR[member.member_status] || 'default'}>{member.member_status}</Tag>
        </div>
        <Text type="secondary" style={{ fontSize: 12.5 }}>Member #{member.member_no}</Text>

        <Row gutter={12} style={{ marginTop: 16 }}>
          <Col span={12}><Statistic title="Installment" value={member.scheme_amount} prefix="₹" valueStyle={{ fontSize: 17 }} /></Col>
          <Col span={12}><Statistic title="Total Paid" value={member.amountPaid} prefix="₹" valueStyle={{ fontSize: 17, color: '#16a34a' }} /></Col>
        </Row>

        {member.member_status === 'Active' && gatewayReady === false && (
          <Alert type="info" showIcon style={{ marginTop: 14 }} message="Online payment isn't set up at this store yet — please pay your installment at the counter." />
        )}

        {canPay && (
          <Button type="primary" icon={<WalletOutlined />} block size="large" loading={paying} onClick={handlePay} style={{ marginTop: 16, background: primary, borderColor: primary }}>
            Pay Installment — ₹{member.scheme_amount}
          </Button>
        )}
      </Card>

      <Title level={5} style={{ margin: '18px 0 10px' }}>Payment History</Title>
      <Table
        size="small" rowKey="voucher_no" dataSource={ledger} pagination={{ pageSize: 10 }}
        locale={{ emptyText: 'No payments recorded yet.' }}
        columns={[
          { title: 'Receipt', dataIndex: 'voucher_no' },
          { title: 'Date', dataIndex: 'voucher_date', render: (d) => d ? new Date(d).toLocaleDateString('en-IN') : '—' },
          { title: 'Amount', dataIndex: 'amount', render: (a) => `₹${parseFloat(a || 0).toLocaleString('en-IN')}` },
        ]}
      />
    </div>
  );
}
