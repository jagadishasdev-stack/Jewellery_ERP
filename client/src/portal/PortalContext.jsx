import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { getPortalSession, setPortalSession, clearPortalSession, mobileApi } from './portalApi';

const PortalContext = createContext(null);

export function PortalProvider({ tenantId, children }) {
  const [session, setSession] = useState(() => {
    const s = getPortalSession();
    return s && s.tenantId === tenantId ? s : null;
  });
  const [branding, setBranding] = useState(null);
  const [brandingLoading, setBrandingLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setBrandingLoading(true);
    Promise.all([mobileApi.tenantInfo(tenantId).catch(() => null), mobileApi.appConfig(tenantId)])
      .then(([info, config]) => {
        if (cancelled) return;
        setBranding({
          companyName: info?.Company_Name || 'Savings Club',
          city: info?.City || '',
          goldRate24k: info?.gold_rate_24k || 0,
          goldRate22k: info?.gold_rate_22k || 0,
          silverRate: info?.silver_rate || 0,
          logoUrl: config?.Logo_URL || null,
          primaryColor: config?.Primary_Color || '#3FC6E8',
          tenantExists: !!info,
        });
      })
      .finally(() => { if (!cancelled) setBrandingLoading(false); });
    return () => { cancelled = true; };
  }, [tenantId]);

  const login = useCallback((data) => {
    const next = { tenantId, token: data.token, loginType: data.loginType, user: data.user };
    setPortalSession(next);
    setSession(next);
  }, [tenantId]);

  const logout = useCallback(() => {
    clearPortalSession();
    setSession(null);
  }, []);

  return (
    <PortalContext.Provider value={{
      tenantId, session, login, logout, mobile: session?.user?.mobile || null,
      branding, brandingLoading,
    }}>
      {children}
    </PortalContext.Provider>
  );
}

export function usePortal() {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside <PortalProvider>');
  return ctx;
}
