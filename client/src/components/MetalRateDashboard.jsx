/**
 * MetalRateDashboard — Premium metal rate section, light theme.
 * Used at the top of DashboardPage.
 * Zero backend changes. Uses same useGoldRate hook.
 *
 * Rewritten from a near-black/gold-on-black theme that was genuinely hard
 * to read the rates on — this is light-surface throughout (white cards,
 * dark ink numbers), with gold reserved for accents/icons/borders rather
 * than carrying the actual rate text.
 *
 * Features:
 * - Clean white cards per metal (24K / 22K / 18K / Silver)
 * - Count-up animation on load
 * - Flash effect on rate change
 * - Trend indicator (▲▼)
 * - Sparkline mini-chart (visual only — uses rate as seed)
 * - Edit button (same modal, same API)
 * - Fully responsive (4 col → 2 col → 1 col)
 */
import React, { useState, useEffect, useRef } from 'react';
import { Row, Col, Typography, Space, Button, Modal, Form, InputNumber, message, Tooltip, Grid, Alert } from 'antd';
import { ReloadOutlined, EditOutlined, CloudDownloadOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { useGoldRate } from '../hooks/useGoldRate';
import { useAuthStore } from '../store/authStore';
import { goldRateApi } from '../api/modules';
import dayjs from 'dayjs';

const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

// ── Count-up hook ─────────────────────────────────────────────────────────────
function useCountUp(target, duration = 1200) {
  const [value, setValue] = useState(0);
  const raf = useRef(null);
  const prev = useRef(0);

  useEffect(() => {
    if (!target) return;
    const start    = prev.current;
    const end      = target;
    const startTs  = performance.now();
    cancelAnimationFrame(raf.current);
    const tick = (now) => {
      const prog  = Math.min((now - startTs) / duration, 1);
      const ease  = 1 - Math.pow(1 - prog, 4);
      const cur   = Math.round(start + (end - start) * ease);
      setValue(cur);
      if (prog < 1) raf.current = requestAnimationFrame(tick);
      else prev.current = end;
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target]);

  return value;
}

// ── SVG Sparkline (visual only) ───────────────────────────────────────────────
function Sparkline({ rate, color }) {
  if (!rate) return null;
  const W = 80, H = 28;
  const pts = Array.from({ length: 8 }, (_, i) => {
    const noise = (Math.sin(rate * 0.01 + i * 1.7) * 0.008 + 1) * rate;
    return noise;
  });
  const min = Math.min(...pts), max = Math.max(...pts);
  const range = max - min || 1;
  const xs = pts.map((_, i) => (i / (pts.length - 1)) * W);
  const ys = pts.map(p => H - ((p - min) / range) * (H - 4) - 2);
  const d  = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x},${ys[i]}`).join(' ');
  const fill = `${d} L${W},${H} L0,${H} Z`;
  const gid = `sg-${color.replace('#', '')}`;

  return (
    <svg width={W} height={H} style={{ display: 'block' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={fill} fill={`url(#${gid})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ── Single metal card ─────────────────────────────────────────────────────────
function MetalCard({ metal, onEdit, canEdit }) {
  const animatedRate = useCountUp(metal.rate, 1400);
  const [isFlash, setIsFlash] = useState(false);
  const prevRate = useRef(metal.rate);

  useEffect(() => {
    if (prevRate.current && metal.rate && prevRate.current !== metal.rate) {
      setIsFlash(true);
      setTimeout(() => setIsFlash(false), 1500);
    }
    prevRate.current = metal.rate;
  }, [metal.rate]);

  const diff   = metal.rate && metal.prevRate ? metal.rate - metal.prevRate : 0;
  const isUp   = diff > 0;
  const isDown = diff < 0;

  return (
    <div
      className="metal-rate-card"
      style={{
        position:     'relative',
        background:   '#fff',
        border:       `1px solid ${isFlash ? metal.accent : 'var(--ink-100)'}`,
        borderRadius: 16,
        padding:      '18px 20px',
        overflow:     'hidden',
        transition:   'all 0.3s cubic-bezier(.4,0,.2,1)',
        boxShadow:    isFlash
          ? `0 0 0 3px ${metal.accent}22, var(--shadow-md)`
          : 'var(--shadow-sm)',
        cursor:       canEdit ? 'pointer' : 'default',
      }}
      onClick={canEdit ? onEdit : undefined}
    >
      {/* Top accent bar — carries the metal's identity without needing a dark surface */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: metal.gradient }} />

      {/* Top row: icon + label + trend badge */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, marginTop: 4 }}>
        <Space size={10}>
          <div style={{
            width: 36, height: 36, borderRadius: 10, flexShrink: 0,
            background: metal.iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17,
          }}>
            {metal.icon}
          </div>
          <div>
            <Text style={{ color: 'var(--ink-900)', fontSize: 12.5, fontWeight: 700, letterSpacing: '0.3px', display: 'block' }}>
              {metal.purity}
            </Text>
            <Text style={{ color: 'var(--ink-500)', fontSize: 10.5 }}>{metal.name}</Text>
          </div>
        </Space>

        <div style={{
          display:      'flex',
          alignItems:   'center',
          gap:          4,
          background:   isUp ? 'var(--success-bg)' : isDown ? 'var(--danger-bg)' : 'var(--ink-100)',
          borderRadius: 20,
          padding:      '3px 8px',
          fontSize:     10,
          fontWeight:   700,
          color:        isUp ? 'var(--success)' : isDown ? 'var(--danger)' : 'var(--ink-500)',
        }}>
          {isUp ? '▲' : isDown ? '▼' : '—'}
          {diff !== 0 ? ` ₹${Math.abs(diff).toLocaleString('en-IN')}` : ' Stable'}
        </div>
      </div>

      {/* Rate — large animated, dark ink for maximum readability */}
      <div style={{ marginBottom: 8 }}>
        <Text style={{
          fontSize:     'clamp(22px, 3vw, 27px)',
          fontWeight:   800,
          color:        isFlash ? metal.accent : 'var(--ink-900)',
          letterSpacing:'-0.5px',
          transition:   'color 0.4s',
          display:      'block',
        }}>
          ₹{animatedRate.toLocaleString('en-IN')}
          <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-500)', marginLeft: 3 }}>/g</span>
        </Text>
      </div>

      {/* Sparkline + prev rate row */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          {metal.prevRate > 0 && (
            <Text style={{ color: 'var(--ink-500)', fontSize: 10 }}>
              Prev: ₹{parseFloat(metal.prevRate).toLocaleString('en-IN')}
            </Text>
          )}
        </div>
        <Sparkline rate={metal.rate} color={metal.accent} />
      </div>
    </div>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────
export default function MetalRateDashboard() {
  const { rates, loading, refetch, updatedAt, isBranchSpecific } = useGoldRate();
  const [modalOpen, setModalOpen] = useState(false);
  const [fetchedInfo, setFetchedInfo] = useState(null);
  const [form] = Form.useForm();
  const { user } = useAuthStore();
  const screens  = useBreakpoint();

  const isMobile = !screens.sm;
  // Must mirror the backend's own check (POST /api/gold-rate/set) exactly —
  // that route deliberately allows sales/inventory/accounts staff to set
  // the rate, not just admins, since rate changes happen many times a day
  // at a real counter. This was only checking global_master/tenant_management,
  // hiding the button from every billing/inventory staffer the backend
  // already intended to let through.
  const perms = user?.permissions || {};
  const canEdit = perms.global_master || perms.tenant_management || perms.sales || perms.inventory || perms.accounts;

  // Build metal configs — each carries one accent hue used consistently for
  // its icon chip, top bar, trend/flash color and sparkline; the rate text
  // itself always stays dark ink, never the accent, for readability.
  const metals = [
    { key: 'rate_24k',    purity: '24K', name: 'Pure Gold',     icon: '🏅', rate: parseFloat(rates.rate_24k || 0),    prevRate: 0, accent: '#3FC6E8', gradient: 'linear-gradient(90deg,#6FD4EE,#3FC6E8)', iconBg: 'rgba(63,198,232,.12)' },
    { key: 'rate_22k',    purity: '22K', name: 'Standard Gold', icon: '✨', rate: parseFloat(rates.rate_22k || 0),    prevRate: 0, accent: '#C98A1E', gradient: 'linear-gradient(90deg,#E0A530,#C98A1E)', iconBg: 'rgba(201,138,30,.12)' },
    { key: 'rate_18k',    purity: '18K', name: 'Rose Gold',     icon: '💍', rate: parseFloat(rates.rate_18k || 0),    prevRate: 0, accent: '#B57355', gradient: 'linear-gradient(90deg,#CD7F32,#B57355)', iconBg: 'rgba(205,127,50,.12)' },
    { key: 'rate_silver', purity: 'AG',  name: 'Silver',        icon: '🥈', rate: parseFloat(rates.rate_silver || 0), prevRate: 0, accent: '#8A8A8A', gradient: 'linear-gradient(90deg,#B0B0B0,#8A8A8A)', iconBg: 'rgba(138,138,138,.12)' },
  ];

  const updateMutation = useMutation({
    mutationFn: (data) => goldRateApi.setRate(data),
    onSuccess: () => {
      message.success('Gold rate updated & broadcasted to all displays!');
      setModalOpen(false);
      refetch();
    },
    onError: () => message.error('Failed to update rate.'),
  });

  // Optional convenience — pulls a reference rate from goodreturns.in and
  // pre-fills the form below. It never saves anything itself; staff still
  // review the numbers and press "Update & Broadcast" same as always.
  const fetchExternalMutation = useMutation({
    mutationFn: () => goldRateApi.getExternalLive(),
    onSuccess: (res) => {
      const d = res.data.data;
      form.setFieldsValue({
        rate_22k: d.rate_22k, rate_24k: d.rate_24k,
        rate_18k: d.rate_18k, rate_silver: d.rate_silver,
      });
      setFetchedInfo(d);
      message.success('Fetched from GoodReturns — review below and Update to apply.');
    },
    onError: (err) => message.error(err.response?.data?.message || 'Could not fetch live rate from GoodReturns.'),
  });

  const handleEditClick = () => {
    setFetchedInfo(null);
    form.setFieldsValue({
      rate_22k:    rates.rate_22k,
      rate_24k:    rates.rate_24k,
      rate_18k:    rates.rate_18k,
      rate_silver: rates.rate_silver,
    });
    setModalOpen(true);
  };

  return (
    <>
      <style>{`
        .metal-rate-card:hover {
          transform: translateY(-2px) !important;
          box-shadow: var(--shadow-lg) !important;
        }
        @keyframes metalLivePulse { 0%,100% { opacity: 1; } 50% { opacity: .4; } }
      `}</style>

      {/* Header strip — light surface, gold used only as a thin accent */}
      <div style={{
        background:    'linear-gradient(135deg, var(--gold-pale), #fff)',
        borderRadius:  14,
        padding:       isMobile ? '14px 16px' : '16px 22px',
        marginBottom:  16,
        border:        '1px solid rgba(63,198,232,.18)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 2 }}>
              <span style={{ fontSize: isMobile ? 17 : 19 }}>💎</span>
              <Title level={isMobile ? 5 : 4} style={{ margin: 0, color: 'var(--ink-900)', fontWeight: 800, letterSpacing: '0.3px', fontSize: isMobile ? 14 : undefined }}>
                Today's Live Metal Rates
              </Title>
            </div>
            <Text style={{ color: 'var(--ink-500)', fontSize: 11.5 }}>
              {updatedAt
                ? `Last updated ${dayjs(updatedAt).format('hh:mm A')} · ${dayjs(updatedAt).fromNow()}`
                : 'Loading latest rates...'}
              {updatedAt && (
                <span style={{ marginLeft: 8, color: isBranchSpecific ? 'var(--gold)' : 'var(--ink-500)', fontWeight: 600 }}>
                  {isBranchSpecific ? '· This branch\'s own rate' : '· Tenant-wide default'}
                </span>
              )}
            </Text>
          </div>

          <Space size={8}>
            <div style={{
              background: '#fff', border: '1px solid var(--ink-100)', borderRadius: 8,
              padding: '4px 10px', display: 'flex', alignItems: 'center', gap: 6,
            }}>
              <div style={{
                width: 6, height: 6, borderRadius: '50%',
                background: loading ? 'var(--ink-300)' : 'var(--success)',
                animation: loading ? 'none' : 'metalLivePulse 2s infinite',
              }} />
              <Text style={{ color: loading ? 'var(--ink-500)' : 'var(--success)', fontSize: 10, fontWeight: 700 }}>
                {loading ? 'UPDATING…' : 'LIVE'}
              </Text>
            </div>
            <Tooltip title="Refresh rates">
              <Button
                type="text" icon={<ReloadOutlined spin={loading} />}
                onClick={refetch} size="small"
                style={{ color: 'var(--gold)', border: '1px solid rgba(63,198,232,.3)', borderRadius: 8, background: '#fff' }}
              />
            </Tooltip>
            {canEdit && (
              <Tooltip title="Update today's rates">
                <Button
                  size="small" icon={<EditOutlined />} onClick={handleEditClick}
                  style={{ background: 'var(--gold)', border: 'none', color: '#fff', borderRadius: 8, fontWeight: 600 }}
                >
                  {!isMobile && 'Update Rates'}
                </Button>
              </Tooltip>
            )}
          </Space>
        </div>
      </div>

      {/* Metal cards grid */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        {metals.map((m) => (
          <Col key={m.key} xs={12} sm={12} md={6}>
            <MetalCard metal={m} onEdit={handleEditClick} canEdit={canEdit} />
          </Col>
        ))}
      </Row>

      {/* EDIT MODAL — functionality UNCHANGED */}
      <Modal
        title={<Space><span style={{ fontSize: 18 }}>💰</span><span style={{ fontWeight: 700 }}>Set Today's Metal Rates</span></Space>}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={440}
        styles={{ body: { paddingTop: 16 } }}
      >
        <Button
          block icon={<CloudDownloadOutlined />}
          loading={fetchExternalMutation.isPending}
          onClick={() => fetchExternalMutation.mutate()}
          style={{ marginBottom: 14, borderColor: 'var(--gold)', color: 'var(--gold)', fontWeight: 600 }}
        >
          Fetch from GoodReturns
        </Button>

        {fetchedInfo && (
          <Alert
            type={fetchedInfo.is_national_fallback ? 'warning' : 'success'}
            showIcon
            style={{ marginBottom: 14, fontSize: 12 }}
            message={
              fetchedInfo.is_national_fallback
                ? `Your city isn't on GoodReturns — showing the national rate (as of ${fetchedInfo.source_date}).`
                : `${fetchedInfo.city_used} rate as of ${fetchedInfo.source_date}.`
            }
          />
        )}

        <Form form={form} layout="vertical" onFinish={(v) => updateMutation.mutate(v)}>
          <Form.Item name="rate_22k" label="22K Gold Rate (₹/g)" rules={[{ required: true }]}>
            <InputNumber style={{ width: '100%' }} size="large" min={1000} step={10} prefix="₹" />
          </Form.Item>
          <Form.Item name="rate_24k" label="24K Gold Rate (₹/g)">
            <InputNumber style={{ width: '100%' }} size="large" min={1000} step={10} prefix="₹" />
          </Form.Item>
          <Form.Item name="rate_18k" label="18K Gold Rate (₹/g)">
            <InputNumber style={{ width: '100%' }} size="large" min={1000} step={10} prefix="₹" />
          </Form.Item>
          <Form.Item name="rate_silver" label="Silver Rate (₹/g)">
            <InputNumber style={{ width: '100%' }} size="large" min={10} step={1} prefix="₹" />
          </Form.Item>
          <Button
            type="primary" htmlType="submit" block size="large"
            loading={updateMutation.isPending}
            style={{ background: 'var(--gold)', borderColor: 'var(--gold)', fontWeight: 700, height: 46 }}
          >
            Update & Broadcast to All Displays
          </Button>
        </Form>
      </Modal>
    </>
  );
}
