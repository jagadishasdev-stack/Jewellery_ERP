import React, { useState } from 'react';
import { Form, Input, Button, Card, Typography, Space, Alert, Divider } from 'antd';
import { UserOutlined, LockOutlined, ShopOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

const { Title, Text } = Typography;

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const { login }  = useAuthStore();
  const navigate   = useNavigate();

  const onFinish = async (values) => {
    setLoading(true);
    setError('');
    try {
      await login(values);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card
      className="login-card-enter"
      style={{
        width: '100%',
        maxWidth: 420,
        borderRadius: 18,
        boxShadow: '0 30px 70px rgba(26,20,5,.16), 0 8px 24px rgba(26,20,5,.08)',
        border: '1px solid rgba(63,198,232,.12)',
        margin: '0 auto',
      }}
      styles={{ body: { padding: 'clamp(28px, 5vw, 44px) clamp(24px, 5vw, 40px)' } }}
    >
      {/* Shown only on narrow screens, where the brand panel is hidden */}
      <div className="login-mobile-logo" style={{ textAlign: 'center', marginBottom: 28, display: 'none' }}>
        <img src="/logo.png" alt="JewelSphere ERP" style={{ width: 200, maxWidth: '100%' }} />
      </div>

      <div style={{ marginBottom: 30 }}>
        <Title level={3} style={{ margin: 0, fontWeight: 800, color: 'var(--ink-900)' }}>Welcome back</Title>
        <Text style={{ fontSize: 13, color: 'var(--ink-500)' }}>Sign in to your jewellery workspace</Text>
      </div>

      {error && (
        <Alert
          message={error}
          type="error"
          showIcon
          closable
          onClose={() => setError('')}
          style={{ marginBottom: 20, borderRadius: 10 }}
        />
      )}

      <Form layout="vertical" onFinish={onFinish} size="large" requiredMark={false}>
        <Form.Item
          name="tenantId"
          label={<Text style={{ fontSize: 12, fontWeight: 600, color: '#555' }}>Tenant ID or Store ID</Text>}
          rules={[{ required: true, message: 'Enter your Tenant ID or Store ID' }]}
        >
          <Input
            className="login-input"
            prefix={<ShopOutlined style={{ color: '#3FC6E8' }} />}
            placeholder="e.g. 1  or  SA_MASTER"
            style={{ borderRadius: 10, height: 46 }}
            autoComplete="organization"
          />
        </Form.Item>

        <Form.Item
          name="username"
          label={<Text style={{ fontSize: 12, fontWeight: 600, color: '#555' }}>Username</Text>}
          rules={[{ required: true, message: 'Enter your username' }]}
        >
          <Input
            className="login-input"
            prefix={<UserOutlined style={{ color: '#3FC6E8' }} />}
            placeholder="Username"
            style={{ borderRadius: 10, height: 46 }}
            autoComplete="username"
          />
        </Form.Item>

        <Form.Item
          name="password"
          label={<Text style={{ fontSize: 12, fontWeight: 600, color: '#555' }}>Password</Text>}
          rules={[{ required: true, message: 'Enter your password' }]}
          style={{ marginBottom: 26 }}
        >
          <Input.Password
            className="login-input"
            prefix={<LockOutlined style={{ color: '#3FC6E8' }} />}
            placeholder="Password"
            style={{ borderRadius: 10, height: 46 }}
            autoComplete="current-password"
          />
        </Form.Item>

        <Button
          className="login-submit-btn"
          type="primary"
          htmlType="submit"
          loading={loading}
          block
          style={{
            height:          50,
            borderRadius:    10,
            background:      'linear-gradient(135deg, #3FC6E8, #6FD4EE)',
            border:          'none',
            fontSize:        15,
            fontWeight:      700,
            letterSpacing:   '0.3px',
            boxShadow:       '0 6px 18px rgba(63,198,232,.35)',
          }}
        >
          {loading ? 'Signing in...' : 'Sign In →'}
        </Button>
      </Form>

      <Divider style={{ margin: '26px 0 14px' }} />

      <div style={{ textAlign: 'center', background: 'var(--gold-pale)', borderRadius: 10, padding: '10px 14px' }}>
        <Space direction="vertical" size={2}>
          <Text style={{ fontSize: 11, color: '#888' }}>
            Super Admin: Store ID <Text code style={{ fontSize: 11 }}>1</Text> or Tenant ID <Text code style={{ fontSize: 11 }}>SA_MASTER</Text>
          </Text>
          <Text style={{ fontSize: 10, color: '#bbb' }}>
            All data is isolated by tenant
          </Text>
        </Space>
      </div>
    </Card>
  );
}
