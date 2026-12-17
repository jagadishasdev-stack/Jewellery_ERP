import React, { useEffect, useState, useCallback } from 'react';
import { Card, Typography, Spin, Empty, List, Tag, Button, Modal, Input, Form, message, Statistic, Row, Col, Avatar } from 'antd';
import { TeamOutlined, PlusOutlined, UsergroupAddOutlined, WalletOutlined, CopyOutlined, UserOutlined, CrownOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';
import { coreApi, familyApi, razorpayApi, loadRazorpayCheckout } from './portalApi';

const { Title, Text } = Typography;

export default function PortalFamilyPage() {
  const { tenantId, mobile, session, branding } = usePortal();
  const primary = branding?.primaryColor || '#3FC6E8';

  const [groups, setGroups] = useState(null);
  const [mySchemes, setMySchemes] = useState([]);
  const [activeGroup, setActiveGroup] = useState(null); // detail { group, members }
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [contributeAmount, setContributeAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([familyApi.mine(), coreApi.myMemberships(tenantId, mobile)])
      .then(([g, m]) => { setGroups(g || []); setMySchemes(m || []); });
  }, [tenantId, mobile]);

  useEffect(() => { load(); }, [load]);

  const openGroup = async (groupId) => {
    const detail = await familyApi.detail(groupId);
    setActiveGroup(detail);
  };

  const handleCreate = async () => {
    if (!groupName.trim()) { message.error('Enter a group name.'); return; }
    setBusy(true);
    try {
      await familyApi.create(groupName.trim());
      message.success('Family group created.');
      setCreateOpen(false); setGroupName('');
      load();
    } catch (e) {
      message.error(e.response?.data?.message || 'Could not create family group.');
    } finally { setBusy(false); }
  };

  const handleJoin = async () => {
    if (!inviteCode.trim()) { message.error('Enter an invite code.'); return; }
    setBusy(true);
    try {
      await familyApi.join(inviteCode.trim());
      message.success('Joined family group.');
      setJoinOpen(false); setInviteCode('');
      load();
    } catch (e) {
      message.error(e.response?.data?.message || 'Invalid or expired invite code.');
    } finally { setBusy(false); }
  };

  const handleContribute = async () => {
    const amt = parseFloat(contributeAmount);
    if (!amt || amt <= 0) { message.error('Enter a valid amount.'); return; }
    setBusy(true);
    try {
      const cfg = await coreApi.paymentGateway(tenantId);
      if (!cfg?.key_id) {
        message.error('Online payment is not set up for this store yet. Please contribute at the counter.');
        setBusy(false);
        return;
      }
      await loadRazorpayCheckout();
      const { order, error } = await razorpayApi.createOrder({
        rpay_amount: amt, rpay_receipt: `FAM-${activeGroup.group.Group_ID}-${Date.now()}`,
        rpay_MembId: activeGroup.group.Member_ID, store_id: tenantId,
      });
      if (error || !order) { message.error(error || 'Could not start payment.'); setBusy(false); return; }

      const rzp = new window.Razorpay({
        key: cfg.key_id, amount: order.amount, currency: order.currency, order_id: order.id,
        name: branding?.companyName || 'Savings Club',
        description: `Family contribution — ${activeGroup.group.Group_Name}`,
        prefill: { contact: mobile }, theme: { color: primary },
        handler: async (response) => {
          try {
            const verify = await razorpayApi.verifyPayment({
              razorpay_order_id: response.razorpay_order_id, razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature, amount: order.amount, store_id: tenantId,
            });
            if (!verify.success) { message.error(verify.error || 'Payment verification failed.'); setBusy(false); return; }
            await familyApi.contribute(activeGroup.group.Group_ID, amt, response.razorpay_payment_id);
            message.success('Contribution recorded. Thank you!');
            setContributeAmount('');
            openGroup(activeGroup.group.Group_ID);
          } catch (e) {
            message.error('Payment succeeded but recording it failed — please contact the store with payment ID: ' + response.razorpay_payment_id);
          } finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.open();
    } catch (e) {
      message.error(e.message || 'Could not start contribution.');
      setBusy(false);
    }
  };

  if (groups === null) return <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>;

  if (activeGroup) {
    const { group, members } = activeGroup;
    return (
      <div>
        <Button type="link" style={{ padding: 0, marginBottom: 10 }} onClick={() => setActiveGroup(null)}>← Back to Family Groups</Button>
        <Card>
          <Title level={5} style={{ margin: 0 }}>{group.Group_Name}</Title>
          <Text type="secondary" style={{ fontSize: 12.5 }}>{group.Scheme_Name} · Member #{group.Member_Number}</Text>
          <Row gutter={12} style={{ marginTop: 14 }}>
            <Col span={12}><Statistic title="Installment" value={group.Installment_Amount} prefix="₹" valueStyle={{ fontSize: 16 }} /></Col>
            <Col span={12}><Statistic title="Scheme Total Paid" value={group.Total_Amount_Paid} prefix="₹" valueStyle={{ fontSize: 16, color: '#16a34a' }} /></Col>
          </Row>
          <div style={{ marginTop: 14, background: '#FAF7F0', borderRadius: 8, padding: 10 }}>
            <Text style={{ fontSize: 12.5 }}>Invite Code</Text>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <Text strong style={{ fontSize: 18, letterSpacing: 2 }}>{group.Invite_Code}</Text>
              <CopyOutlined style={{ cursor: 'pointer', color: primary }} onClick={() => { navigator.clipboard?.writeText(group.Invite_Code); message.success('Copied.'); }} />
            </div>
          </div>
          <Input.Group compact style={{ display: 'flex', marginTop: 14 }}>
            <Input type="number" placeholder="Amount to contribute" value={contributeAmount} onChange={(e) => setContributeAmount(e.target.value)} style={{ flex: 1 }} />
            <Button type="primary" icon={<WalletOutlined />} loading={busy} onClick={handleContribute} style={{ background: primary, borderColor: primary }}>Contribute</Button>
          </Input.Group>
        </Card>

        <Title level={5} style={{ margin: '18px 0 10px' }}>Members &amp; Contributions</Title>
        <List
          dataSource={members}
          renderItem={(m) => (
            <Card size="small" style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Avatar icon={m.Role === 'Owner' ? <CrownOutlined /> : <UserOutlined />} style={{ background: m.Role === 'Owner' ? primary : '#999' }} />
                  <div>
                    <Text strong>{m.Member_Name || m.Mobile}</Text>
                    <div><Text type="secondary" style={{ fontSize: 11.5 }}>{m.Mobile} {m.Role === 'Owner' && <Tag color="purple" style={{ marginLeft: 4 }}>Owner</Tag>}</Text></div>
                  </div>
                </div>
                <Text strong style={{ color: '#16a34a' }}>₹{m.Total_Contributed.toLocaleString('en-IN')}</Text>
              </div>
            </Card>
          )}
        />
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Title level={5} style={{ margin: 0 }}>Family Groups</Title>
        <Button size="small" icon={<UsergroupAddOutlined />} onClick={() => setJoinOpen(true)}>Join</Button>
      </div>

      {!groups.length ? (
        <Card><Empty description="You're not in any family group yet." /></Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
          {groups.map((g) => (
            <Card key={g.Group_ID} hoverable bodyStyle={{ padding: 14 }} onClick={() => openGroup(g.Group_ID)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <Text strong>{g.Group_Name}</Text>
                  <div><Tag color={g.Role === 'Owner' ? 'gold' : 'default'} style={{ marginTop: 4 }}>{g.Role}</Tag></div>
                </div>
                <TeamOutlined style={{ fontSize: 20, color: primary }} />
              </div>
            </Card>
          ))}
        </div>
      )}

      {mySchemes.some((s) => s.member_status === 'Active') && (
        <Button block icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>Start a Family Group for My Scheme</Button>
      )}

      <Modal title="Start a Family Group" open={createOpen} onCancel={() => setCreateOpen(false)} onOk={handleCreate} confirmLoading={busy} okText="Create">
        <Form layout="vertical">
          <Form.Item label="Group Name">
            <Input placeholder="e.g. Sharma Family Gold Fund" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="Join a Family Group" open={joinOpen} onCancel={() => setJoinOpen(false)} onOk={handleJoin} confirmLoading={busy} okText="Join">
        <Form layout="vertical">
          <Form.Item label="Invite Code">
            <Input placeholder="8-character code from the group owner" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
