/**
 * ThemeSettingsPage — admin control for the whole tenant's UI look: font
 * family/weight, primary accent color, and text case. Saving applies
 * instantly for every user of the tenant (see uiThemeStore.js + this app's
 * ConfigProvider in main.jsx), not just the admin's own browser.
 */
import React, { useEffect, useState } from 'react';
import {
  Card, Select, Radio, Button, Typography, Space, message, ColorPicker, Row, Col, Divider, Tag,
  Upload, Slider,
} from 'antd';
import { SaveOutlined, ReloadOutlined, BgColorsOutlined, UploadOutlined, UndoOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { uiThemeApi, uploadApi } from '../../api/modules';
import {
  useUiThemeStore, applyThemeToDocument,
  FONT_OPTIONS, FONT_WEIGHT_OPTIONS, TEXT_CASE_OPTIONS, SCREEN_MODE_OPTIONS,
} from '../../store/uiThemeStore';
import { useAuthStore } from '../../store/authStore';
import PageTour from '../../components/PageTour';

const { Title, Text } = Typography;

const DEFAULTS = { Font_Family: 'Inter', Font_Weight: 400, Primary_Color: '#1B2452', Text_Case: 'none', Logo_URL: null, Logo_Size: 100, Font_Color: '#1a1a2e', Screen_Mode: 'Normal' };

export default function ThemeSettingsPage() {
  const qc = useQueryClient();
  const setGlobalTheme = useUiThemeStore((s) => s.setTheme);
  const { user } = useAuthStore();
  // Font Color is a platform-owner-only control — not exposed to regular
  // tenant admins, who get Primary_Color (buttons/sidebar/links) but
  // shouldn't be able to recolor body/heading text app-wide for their
  // whole tenant from this page.
  const canEditFontColor = user?.tenantId === 'SA_MASTER';
  const [draft, setDraft] = useState(DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const uploadLogo = async (file) => {
    setUploading(true);
    try {
      const res = await uploadApi.uploadImage(file, 'logos');
      setDraft((p) => ({ ...p, Logo_URL: res.data.data.url }));
      message.success('Logo uploaded — click Save to apply it for everyone.');
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to upload logo.');
    } finally {
      setUploading(false);
    }
    return false; // prevent antd's default auto-upload behavior
  };

  const { data, isLoading } = useQuery({
    queryKey: ['ui-theme'],
    queryFn: () => uiThemeApi.get().then((r) => r.data.data),
  });

  useEffect(() => {
    if (data) setDraft({ ...DEFAULTS, ...data });
  }, [data]);

  // Live preview: apply every change to THIS browser immediately, so the
  // admin sees the effect right away — only Save makes it tenant-wide. If
  // they navigate away without saving, restore whatever theme was actually
  // saved (not the unsaved draft) so this page doesn't leave a stray preview
  // applied to the admin's own screen.
  useEffect(() => {
    applyThemeToDocument(draft);
  }, [draft]);

  useEffect(() => () => {
    const savedTheme = useUiThemeStore.getState().theme;
    applyThemeToDocument(savedTheme || DEFAULTS);
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const res = await uiThemeApi.update(draft);
      setGlobalTheme(res.data.data);
      qc.invalidateQueries(['ui-theme']);
      message.success('Theme updated — every user in your tenant will see this now.');
    } catch (err) {
      message.error(err.response?.data?.message || 'Failed to save theme.');
    } finally {
      setSaving(false);
    }
  };

  const resetToDefault = () => setDraft(DEFAULTS);

  // ── Walkthrough tour refs ───────────────────────────────────────────────────
  const controlsRef = React.useRef(null);
  const previewRef = React.useRef(null);
  const saveRef = React.useRef(null);
  const tourSteps = [
    { title: '1. Choose Font, Weight & Color', description: 'Pick a font family, base text weight, and the primary brand color used across buttons, links, the sidebar, and menus.', target: () => controlsRef.current },
    { title: '2. Live Preview', description: 'Changes apply instantly to your own screen as you adjust them, so you can see exactly how it\'ll look before committing.', target: () => previewRef.current },
    { title: '3. Save for Everyone', description: 'Nothing changes for other staff until you click Save — once you do, every user in your tenant sees the new look immediately on their next screen load.', target: () => saveRef.current },
  ];

  return (
    <div className="page-wrapper">
      <div style={{
        background: 'var(--app-dark-grad)',
        borderRadius: 14, padding: '20px 28px', marginBottom: 20,
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        flexWrap: 'wrap', gap: 16,
        boxShadow: '0 6px 24px rgba(10,15,35,0.45)',
      }}>
        <Space size={14} align="center">
          <div style={{
            width: 48, height: 48, borderRadius: 12, flexShrink: 0,
            background: 'rgba(255,255,255,0.22)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', fontSize: 24, color: '#fff',
          }}>
            <BgColorsOutlined />
          </div>
          <div>
            <Title level={3} style={{ margin: 0, color: '#fff', fontWeight: 800 }}>Theme Settings</Title>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>Font, color and text case for the whole tenant — applies to every user, everywhere in the app</Text>
          </div>
        </Space>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card className="dash-panel-enter erp-card-elevated" title={<Text strong style={{ fontSize: 15 }}>Appearance</Text>} loading={isLoading} style={{ borderRadius: 12 }}>
            <div ref={controlsRef}>
              <Space direction="vertical" size={20} style={{ width: '100%' }}>
                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>Logo</Text>
                  <Space align="center" size={16} wrap>
                    <div style={{
                      width: 100, height: 60, border: '1px solid #f0f0f0', borderRadius: 8,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fafafa', overflow: 'hidden',
                    }}>
                      <img src={draft.Logo_URL || '/logo.png'} alt="Current logo" style={{ maxWidth: '90%', maxHeight: '90%' }} />
                    </div>
                    <Space direction="vertical" size={6}>
                      <Upload accept="image/*" showUploadList={false} beforeUpload={uploadLogo}>
                        <Button icon={<UploadOutlined />} loading={uploading}>Change Logo</Button>
                      </Upload>
                      {draft.Logo_URL && (
                        <Button
                          size="small" type="text" icon={<UndoOutlined />}
                          onClick={() => setDraft((p) => ({ ...p, Logo_URL: null }))}
                        >
                          Revert to default logo
                        </Button>
                      )}
                    </Space>
                  </Space>
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>
                    Logo Size — {draft.Logo_Size || 100}%
                  </Text>
                  <Slider
                    min={50} max={200} step={5}
                    value={draft.Logo_Size || 100}
                    onChange={(v) => setDraft((p) => ({ ...p, Logo_Size: v }))}
                    marks={{ 50: '50%', 100: '100%', 150: '150%', 200: '200%' }}
                  />
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>Font Family</Text>
                  <Select
                    style={{ width: '100%' }}
                    value={draft.Font_Family}
                    onChange={(v) => setDraft((p) => ({ ...p, Font_Family: v }))}
                  >
                    {FONT_OPTIONS.map((f) => (
                      <Select.Option key={f.key} value={f.key}>
                        <span style={{ fontFamily: f.key }}>{f.label}</span>
                      </Select.Option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>Font Weight</Text>
                  <Select
                    style={{ width: '100%' }}
                    value={draft.Font_Weight}
                    onChange={(v) => setDraft((p) => ({ ...p, Font_Weight: v }))}
                  >
                    {FONT_WEIGHT_OPTIONS.map((f) => (
                      <Select.Option key={f.key} value={f.key}>{f.label}</Select.Option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>Primary Color</Text>
                  <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>
                    Buttons, links, and the sidebar across every screen.
                  </Text>
                  <Space>
                    <ColorPicker
                      value={draft.Primary_Color}
                      onChange={(c) => setDraft((p) => ({ ...p, Primary_Color: c.toHexString() }))}
                      showText
                    />
                  </Space>
                </div>

                {canEditFontColor && (
                  <div>
                    <Text strong style={{ display: 'block', marginBottom: 6 }}>
                      Font Color <Tag color="purple" style={{ marginLeft: 4 }}>Super Admin only</Tag>
                    </Text>
                    <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>
                      Overrides heading/body text color everywhere in the app — not visible to regular tenant admins.
                    </Text>
                    <Space>
                      <ColorPicker
                        value={draft.Font_Color}
                        onChange={(c) => setDraft((p) => ({ ...p, Font_Color: c.toHexString() }))}
                        showText
                      />
                    </Space>
                  </div>
                )}

                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>Text Case</Text>
                  <Radio.Group
                    value={draft.Text_Case}
                    onChange={(e) => setDraft((p) => ({ ...p, Text_Case: e.target.value }))}
                  >
                    {TEXT_CASE_OPTIONS.map((t) => (
                      <Radio.Button key={t.key} value={t.key}>{t.label}</Radio.Button>
                    ))}
                  </Radio.Group>
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: 6 }}>Screen Mode</Text>
                  <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>
                    Big Screen makes every field across the whole app larger with thicker,
                    clearer borders, and collapses the sidebar to free up working width — a
                    "Full Screen" button also appears in the header. Applies tenant-wide, same as everything else here.
                  </Text>
                  <Radio.Group
                    value={draft.Screen_Mode}
                    onChange={(e) => setDraft((p) => ({ ...p, Screen_Mode: e.target.value }))}
                  >
                    {SCREEN_MODE_OPTIONS.map((s) => (
                      <Radio.Button key={s.key} value={s.key}>{s.label}</Radio.Button>
                    ))}
                  </Radio.Group>
                </div>
              </Space>
            </div>

            <Divider />

            <Space ref={saveRef}>
              <Button
                type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}
                style={{ background: draft.Primary_Color, borderColor: draft.Primary_Color, fontWeight: 600 }}
              >
                Save for Whole Tenant
              </Button>
              <Button icon={<ReloadOutlined />} onClick={resetToDefault}>Reset to Default</Button>
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <div ref={previewRef}>
            <Card className="dash-panel-enter erp-card-elevated" title={<Text strong style={{ fontSize: 15 }}>Live Preview</Text>} style={{ borderRadius: 12 }}>
              <Space direction="vertical" size={14} style={{ width: '100%' }}>
                <div style={{ background: draft.Primary_Color, padding: 12, borderRadius: 8, textAlign: 'center' }}>
                  <img src={draft.Logo_URL || '/logo.png'} alt="Logo preview" style={{ height: 56 * ((draft.Logo_Size || 100) / 100), maxWidth: '100%' }} />
                </div>
                <Title level={4} style={{ margin: 0, color: draft.Font_Color }}>Sample Heading</Title>
                <Text style={{ color: draft.Font_Color }}>This is how regular body text will look across every screen in the app.</Text>
                <Space wrap>
                  <Button type="primary" style={{ background: draft.Primary_Color, borderColor: draft.Primary_Color }}>Primary Button</Button>
                  <Button>Default Button</Button>
                  <Tag color={draft.Primary_Color}>Sample Tag</Tag>
                </Space>
                <Card size="small" style={{ background: '#fafafa', borderRadius: 8 }}>
                  <Text strong>Item Type</Text><br />
                  <Text type="secondary">Gold Ring — 22K — ₹34,500</Text>
                </Card>
              </Space>
            </Card>
          </div>
        </Col>
      </Row>

      <PageTour steps={tourSteps} />
    </div>
  );
}
