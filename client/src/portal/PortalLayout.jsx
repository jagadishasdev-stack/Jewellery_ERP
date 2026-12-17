import React from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Spin } from 'antd';
import { GoldOutlined, LogoutOutlined, HomeOutlined, TrophyOutlined, TeamOutlined, ShoppingOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';

export default function PortalLayout() {
  const { tenantId, session, branding, brandingLoading, logout } = usePortal();
  const location = useLocation();
  const navigate = useNavigate();

  if (!session) {
    return <Navigate to={`/portal/${tenantId}/login`} replace state={{ from: location.pathname }} />;
  }

  const primary = branding?.primaryColor || '#3FC6E8';
  const tab = location.pathname.endsWith('/draws') ? 'draws'
    : location.pathname.endsWith('/family') ? 'family'
    : location.pathname.endsWith('/shop') ? 'shop'
    : 'dashboard';
  const NAV_ITEMS = [
    { key: 'dashboard', label: 'Dashboard', icon: <HomeOutlined style={{ fontSize: 20 }} />, path: 'dashboard' },
    { key: 'family', label: 'Family', icon: <TeamOutlined style={{ fontSize: 20 }} />, path: 'family' },
    { key: 'shop', label: 'Shop', icon: <ShoppingOutlined style={{ fontSize: 20 }} />, path: 'shop' },
    { key: 'draws', label: 'My Draws', icon: <TrophyOutlined style={{ fontSize: 20 }} />, path: 'draws' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: '#FAF7F0', display: 'flex', flexDirection: 'column' }}>
      <header style={{
        background: primary, color: '#fff', padding: '14px 16px',
        display: 'flex', alignItems: 'center', gap: 10, position: 'sticky', top: 0, zIndex: 10,
        boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
      }}>
        {branding?.logoUrl ? (
          <Avatar src={branding.logoUrl} size={36} />
        ) : (
          <Avatar icon={<GoldOutlined />} size={36} style={{ background: 'rgba(255,255,255,0.25)' }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {brandingLoading ? 'Loading…' : (branding?.companyName || 'Savings Club')}
          </div>
          <div style={{ fontSize: 11.5, opacity: 0.85 }}>{session.user?.memberName || session.user?.customerName} · {session.user?.mobile}</div>
        </div>
        <LogoutOutlined style={{ fontSize: 18, cursor: 'pointer' }} onClick={() => { logout(); navigate(`/portal/${tenantId}/login`); }} />
      </header>

      <main style={{ flex: 1, padding: '16px 14px 80px', maxWidth: 560, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
        {brandingLoading ? <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div> : <Outlet />}
      </main>

      <nav style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff',
        borderTop: '1px solid #eee', display: 'flex', justifyContent: 'space-around',
        padding: '10px 0', boxShadow: '0 -2px 10px rgba(0,0,0,0.06)',
      }}>
        {NAV_ITEMS.map((item) => (
          <div key={item.key}
            onClick={() => navigate(`/portal/${tenantId}/${item.path}`)}
            style={{ textAlign: 'center', cursor: 'pointer', color: tab === item.key ? primary : '#999' }}
          >
            {item.icon}<div style={{ fontSize: 10.5 }}>{item.label}</div>
          </div>
        ))}
      </nav>
    </div>
  );
}
