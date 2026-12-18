/**
 * AiAgentSettingsPage — Super Admin only. Lets the platform operator set
 * the Anthropic API key the AI billing agent runs on (stored server-side
 * in tbl_platform_settings, never sent back to the browser once saved —
 * see routes/platformSettings.js) without touching Render's dashboard.
 *
 * This key is shared across every tenant — whether a given tenant can
 * actually USE the agent is a separate, per-tenant toggle in Tenant
 * Manage → Modules (Module_Key 'ai_billing_agent'), same switch every
 * other ERP module uses.
 */
import React, { useState } from 'react';
import { Card, Input, Button, Typography, Space, message, Alert, Tag } from 'antd';
import { RobotOutlined, SaveOutlined, DeleteOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { platformSettingsApi } from '../../api/modules';

const { Title, Text, Paragraph } = Typography;

export default function AiAgentSettingsPage() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['platform-anthropic-key'],
    queryFn: () => platformSettingsApi.getAnthropicKey().then((r) => r.data.data),
  });

  const save = async () => {
    if (!draft.trim()) return message.warning('Paste a real Anthropic API key first.');
    setSaving(true);
    try {
      await platformSettingsApi.setAnthropicKey(draft.trim());
      message.success('Anthropic API key saved — the AI billing agent is now active for any tenant with the module turned on.');
      setDraft('');
      qc.invalidateQueries({ queryKey: ['platform-anthropic-key'] });
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to save the key.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await platformSettingsApi.removeAnthropicKey();
      message.success('Anthropic API key removed — the AI billing agent will show a clean "not configured" message until a new key is set.');
      qc.invalidateQueries({ queryKey: ['platform-anthropic-key'] });
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to remove the key.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: 24 }}>
      <Title level={3}><RobotOutlined /> AI Billing Agent Settings</Title>
      <Paragraph type="secondary">
        The chat widget lets staff book a sale by typing plain language (e.g. "bill 1 gold ring to walk-in, cash").
        It runs on Anthropic's Claude API — usage is billed to whichever Anthropic account this key belongs to, shared across every tenant.
      </Paragraph>

      <Card loading={isLoading} style={{ marginBottom: 16 }}>
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          {data?.configured ? (
            <Alert
              type="success"
              showIcon
              message={<span>Configured — ending in <Text code>{data.maskedKey?.slice(-8)}</Text></span>}
              description="Paste a new key below to replace it, or remove it to deactivate the agent everywhere."
            />
          ) : (
            <Alert type="warning" showIcon message="Not configured — the agent currently returns a clean error to anyone who tries to use it." />
          )}

          <Input.Password
            placeholder="sk-ant-..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPressEnter={save}
          />
          <Space>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
              Save Key
            </Button>
            {data?.configured && (
              <Button danger icon={<DeleteOutlined />} loading={saving} onClick={remove}>
                Remove Key
              </Button>
            )}
          </Space>
        </Space>
      </Card>

      <Alert
        type="info"
        showIcon
        message="Per-tenant access"
        description={
          <span>
            Setting a key here activates the agent platform-wide, but each tenant still needs its own{' '}
            <Tag>AI Billing Agent</Tag> module switched on in <b>Tenant Manage → Modules</b> before their staff can see or use it.
          </span>
        }
      />
    </div>
  );
}
