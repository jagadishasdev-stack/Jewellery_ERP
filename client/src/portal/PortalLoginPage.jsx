import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Input, Button, Typography, Avatar, Alert, Form } from 'antd';
import { GoldOutlined, MobileOutlined, SafetyOutlined, UserAddOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';
import { mobileApi } from './portalApi';

const { Title, Text } = Typography;

export default function PortalLoginPage() {
  const { tenantId, branding, login } = usePortal();
  const navigate = useNavigate();
  const location = useLocation();

  const [step, setStep] = useState('mobile'); // mobile | name | otp
  const [mobile, setMobile] = useState('');
  const [name, setName] = useState('');
  const [otp, setOtp] = useState('');
  const [purpose, setPurpose] = useState('LOGIN');
  const [devOtp, setDevOtp] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const primary = branding?.primaryColor || '#3FC6E8';

  const requestOtp = async (effectivePurpose, mobileValue) => {
    setBusy(true); setErr('');
    try {
      const data = await mobileApi.sendOtp(tenantId, mobileValue, effectivePurpose);
      setPurpose(effectivePurpose);
      setDevOtp(data?.devOtp || null);
      setStep('otp');
    } catch (e) {
      const msg = e.response?.data?.message || 'Could not send OTP. Please try again.';
      // Not registered yet → offer self-registration instead of a dead end.
      if (e.response?.status === 404 && effectivePurpose === 'LOGIN') {
        setStep('name');
      } else {
        setErr(msg);
      }
    } finally { setBusy(false); }
  };

  const handleMobileSubmit = () => {
    if (!/^\d{10}$/.test(mobile)) { setErr('Enter a valid 10-digit mobile number.'); return; }
    requestOtp('LOGIN', mobile);
  };

  const handleNameSubmit = () => {
    if (!name.trim()) { setErr('Please enter your name.'); return; }
    requestOtp('REGISTER', mobile);
  };

  const handleOtpSubmit = async () => {
    if (!/^\d{4,6}$/.test(otp)) { setErr('Enter the OTP you received.'); return; }
    setBusy(true); setErr('');
    try {
      const data = await mobileApi.verifyOtp(
        tenantId, mobile, otp, purpose,
        purpose === 'REGISTER' ? { name } : undefined,
      );
      login(data);
      const from = location.state?.from;
      navigate(from && from !== `/portal/${tenantId}/login` ? from : `/portal/${tenantId}/dashboard`, { replace: true });
    } catch (e) {
      setErr(e.response?.data?.message || 'Invalid or expired OTP.');
    } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: '100vh', background: '#FAF7F0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 380, background: '#fff', borderRadius: 16, padding: 28, boxShadow: '0 10px 30px rgba(0,0,0,0.08)' }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          {branding?.logoUrl
            ? <Avatar src={branding.logoUrl} size={56} />
            : <Avatar icon={<GoldOutlined />} size={56} style={{ background: primary }} />}
          <Title level={4} style={{ marginTop: 10, marginBottom: 0 }}>{branding?.companyName || 'Savings Club'}</Title>
          <Text type="secondary" style={{ fontSize: 12.5 }}>Your gold savings scheme, on your phone</Text>
        </div>

        {err && <Alert type="error" message={err} showIcon style={{ marginBottom: 14 }} />}

        {step === 'mobile' && (
          <Form layout="vertical" onFinish={handleMobileSubmit}>
            <Form.Item label="Mobile Number">
              <Input
                size="large" prefix={<MobileOutlined />} maxLength={10} placeholder="10-digit mobile number"
                value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
              />
            </Form.Item>
            <Button type="primary" size="large" block loading={busy} onClick={handleMobileSubmit} style={{ background: primary, borderColor: primary }}>
              Continue
            </Button>
          </Form>
        )}

        {step === 'name' && (
          <Form layout="vertical" onFinish={handleNameSubmit}>
            <Alert type="info" showIcon message="We don't recognise this number yet — let's set up your profile." style={{ marginBottom: 14 }} />
            <Form.Item label="Your Name">
              <Input size="large" prefix={<UserAddOutlined />} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
            </Form.Item>
            <Button type="primary" size="large" block loading={busy} onClick={handleNameSubmit} style={{ background: primary, borderColor: primary }}>
              Send OTP
            </Button>
          </Form>
        )}

        {step === 'otp' && (
          <Form layout="vertical" onFinish={handleOtpSubmit}>
            <Text style={{ display: 'block', marginBottom: 14 }}>OTP sent to <b>+91 {mobile}</b></Text>
            {devOtp && <Alert type="warning" showIcon message={`Dev mode — your OTP is ${devOtp}`} style={{ marginBottom: 14 }} />}
            <Form.Item label="Enter OTP">
              <Input size="large" prefix={<SafetyOutlined />} maxLength={6} placeholder="6-digit OTP" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
            </Form.Item>
            <Button type="primary" size="large" block loading={busy} onClick={handleOtpSubmit} style={{ background: primary, borderColor: primary }}>
              Verify &amp; Continue
            </Button>
            <Button type="link" block onClick={() => { setStep('mobile'); setOtp(''); setErr(''); }} style={{ marginTop: 4 }}>
              Change mobile number
            </Button>
          </Form>
        )}
      </div>
    </div>
  );
}
