import React, { useMemo } from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { Typography } from 'antd';
import { SafetyCertificateOutlined, GoldOutlined, CrownOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../store/authStore';

const { Title, Text } = Typography;

// Deterministic-enough scatter for the sparkle field — regenerated per mount,
// not per render, so sparkles don't jump around on every re-render.
function useSparkles(count) {
  return useMemo(() => Array.from({ length: count }, (_, i) => ({
    key: i,
    top: `${Math.random() * 100}%`,
    left: `${Math.random() * 100}%`,
    size: 2 + Math.random() * 3,
    delay: `${Math.random() * 3.4}s`,
  })), [count]);
}

// Three rings of orbiting dots around the logo, each a different size/speed/
// direction so the motion reads as alive rather than a single spinning gear.
const ORBITS = [
  { size: 240, duration: '9s',  reverse: false, dotCount: 1 },
  { size: 310, duration: '14s', reverse: true,  dotCount: 2 },
  { size: 380, duration: '19s', reverse: false, dotCount: 1 },
];

export default function AuthLayout() {
  const { isAuthenticated } = useAuthStore();
  const sparkles = useSparkles(28);
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  return (
    <div style={{ minHeight: '100vh', display: 'flex' }}>
      {/* Brand panel — hidden on narrow screens, where the form alone carries the page */}
      <div
        className="login-brand-panel"
        style={{
          flex: '1 1 50%',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: '0 clamp(40px, 6vw, 90px)',
        }}
      >
        <div className="login-brand-orb" style={{ width: 420, height: 420, top: '-10%', left: '-8%', background: 'radial-gradient(circle, rgba(111,212,238,.35), transparent 70%)' }} />
        <div className="login-brand-orb" style={{ width: 360, height: 360, bottom: '-12%', right: '-6%', background: 'radial-gradient(circle, rgba(63,198,232,.28), transparent 70%)', animationDelay: '-6s' }} />
        {sparkles.map((s) => (
          <div key={s.key} className="login-sparkle" style={{ top: s.top, left: s.left, width: s.size, height: s.size, animationDelay: s.delay }} />
        ))}

        <div className="login-brand-copy" style={{ position: 'relative', zIndex: 1, maxWidth: 460, textAlign: 'center', margin: '0 auto' }}>
          <div className="login-hero-center" style={{ animationDelay: '0s' }}>
            <div className="login-hero-glow" />
            <div className="login-hero-ring login-hero-ring--outer" />
            <div className="login-hero-ring" />
            {ORBITS.map((o, i) => (
              <div key={i} className="login-hero-orbit" style={{
                inset: -(o.size - 150) / 2,
                animationDuration: o.duration,
                animationDirection: o.reverse ? 'reverse' : 'normal',
              }}>
                <span />
                {o.dotCount > 1 && <span style={{ top: 'auto', bottom: -2, boxShadow: '0 0 8px 2px rgba(63,198,232,.7)' }} />}
              </div>
            ))}
            <div className="login-hero-logo-wrap">
              <img src="/logo.png" alt="JewelSphere ERP" style={{ width: 92, height: 92, objectFit: 'contain' }} />
            </div>
          </div>

          <Title level={2} style={{ color: '#fff', fontWeight: 800, marginBottom: 14, animationDelay: '.1s', letterSpacing: '0.3px' }}>
            Run your jewellery business<br />like it's <span style={{ color: 'var(--gold-light)' }}>gold.</span>
          </Title>
          <Text style={{ color: 'rgba(255,255,255,.65)', fontSize: 15, lineHeight: 1.7, display: 'block', animationDelay: '.2s' }}>
            Billing, inventory, schemes and accounts — one system, built for the way Indian jewellers actually work.
          </Text>

          <div style={{ display: 'flex', gap: 28, marginTop: 40, justifyContent: 'center', animationDelay: '.3s' }}>
            {[
              { icon: <SafetyCertificateOutlined />, label: 'Multi-tenant\nisolation' },
              { icon: <GoldOutlined />, label: 'Live gold &\nsilver rates' },
              { icon: <CrownOutlined />, label: 'Built for\njewellers' },
            ].map((f) => (
              <div key={f.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: 10,
                  background: 'rgba(111,212,238,.12)', border: '1px solid rgba(111,212,238,.3)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--gold-light)', fontSize: 18,
                }}>
                  {f.icon}
                </div>
                <Text style={{ color: 'rgba(255,255,255,.55)', fontSize: 11.5, lineHeight: 1.4, whiteSpace: 'pre-line', textAlign: 'center' }}>{f.label}</Text>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div style={{
        flex: '1 1 50%',
        minWidth: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'clamp(20px, 4vw, 48px)',
        background: '#F7F5F0',
      }}>
        <Outlet />
      </div>
    </div>
  );
}
