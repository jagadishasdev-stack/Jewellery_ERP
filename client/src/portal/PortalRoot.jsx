import React from 'react';
import { useParams, Outlet } from 'react-router-dom';
import { Result } from 'antd';
import { PortalProvider } from './PortalContext';

/** Reads :tenantId from the URL once and makes it available to every portal page below. */
export default function PortalRoot() {
  const { tenantId } = useParams();
  if (!tenantId) {
    return <Result status="404" title="Store not found" subTitle="This savings-club link is missing a store code." />;
  }
  return (
    <PortalProvider tenantId={tenantId}>
      <Outlet />
    </PortalProvider>
  );
}
