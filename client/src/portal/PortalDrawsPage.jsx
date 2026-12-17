import React, { useEffect, useState } from 'react';
import { Card, Typography, Spin, Empty, List, Tag } from 'antd';
import { TrophyOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';
import { coreApi } from './portalApi';

const { Title, Text } = Typography;

export default function PortalDrawsPage() {
  const { tenantId, mobile, branding } = usePortal();
  const [draws, setDraws] = useState(null);
  const primary = branding?.primaryColor || '#3FC6E8';

  useEffect(() => {
    let cancelled = false;
    coreApi.myDraws(tenantId, mobile).then((d) => { if (!cancelled) setDraws(Array.isArray(d) ? d : []); });
    return () => { cancelled = true; };
  }, [tenantId, mobile]);

  if (draws === null) return <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>;

  return (
    <div>
      <Title level={5} style={{ marginBottom: 10 }}>Lucky Draw Wins</Title>
      {!draws.length ? (
        <Card><Empty description="No draw wins yet — stay in your scheme for a chance to win!" /></Card>
      ) : (
        <List
          dataSource={draws}
          renderItem={(d) => (
            <Card size="small" style={{ marginBottom: 10 }}>
              <List.Item.Meta
                avatar={<TrophyOutlined style={{ fontSize: 22, color: primary }} />}
                title={d.Draw_Name || 'Prize Won'}
                description={<>
                  <Text type="secondary" style={{ fontSize: 12 }}>{d.Draw_Date ? new Date(d.Draw_Date).toLocaleDateString('en-IN') : ''}</Text>
                  {d.Prize_Description && <div style={{ marginTop: 2 }}>{d.Prize_Description}</div>}
                  {d.Prize_Value > 0 && <Tag color={primary} style={{ marginLeft: 0, marginTop: 4 }}>Worth ₹{parseFloat(d.Prize_Value).toLocaleString('en-IN')}</Tag>}
                </>}
              />
            </Card>
          )}
        />
      )}
    </div>
  );
}
