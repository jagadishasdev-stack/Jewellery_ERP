import React, { useState, useRef, useEffect } from 'react';
import { FloatButton, Drawer, Input, Button, Avatar, Spin } from 'antd';
import { RobotOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../store/authStore';
import { useModules } from '../../hooks/useModules';
import { aiAgentApi } from '../../api/modules';
import { printThermalReceipt } from '../../utils/thermalReceipt';

/**
 * Floating "talk to the billing assistant" widget — mounted once in
 * MainLayout so it's reachable from any page. Only shown to staff who
 * actually have sales permission (matches buildMenuItems' own gate for
 * the Billing/POS menu — no point offering a billing agent to someone
 * whose /sales/create calls would just 403) AND whose tenant has the
 * 'ai_billing_agent' module switched on (Super Admin → Tenant Manage →
 * Modules) — this is a shared-cost feature, opt-in per tenant, not free
 * by default. The server enforces the same module check independently
 * (routes/aiAgent.js), so hiding it here is a UX nicety, not the real gate.
 *
 * "Fully automatic, no confirmation" (the user's explicit choice): when
 * the server reports a SALE_CREATED action, this prints immediately via
 * the exact same printThermalReceipt() POSPage uses — no preview modal,
 * no "print?" prompt.
 */
const BillingAgentWidget = () => {
  const { user } = useAuthStore();
  const { isEnabled } = useModules();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState([
    { role: 'assistant', text: "Hi — tell me what to bill, e.g. \"bill 1 gold ring to walk-in, cash\"." },
  ]);
  const historyRef = useRef([]); // raw Anthropic message history, sent back each turn
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, sending]);

  if (!user?.permissions?.sales || !isEnabled('ai_billing_agent')) return null;

  const tenantInfo = { Company_Name: user?.companyName, GST_No: user?.gstNo, Phone: user?.phone, Address: user?.address, City: user?.city, Logo_URL: user?.logoUrl };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setInput('');
    setMessages((m) => [...m, { role: 'user', text }]);
    setSending(true);
    try {
      const res = await aiAgentApi.chat(text, historyRef.current);
      const { reply, conversationHistory, action } = res.data.data;
      historyRef.current = conversationHistory || [];
      setMessages((m) => [...m, { role: 'assistant', text: reply }]);

      if (action?.type === 'SALE_CREATED' && action.sale) {
        const printResult = await printThermalReceipt(action.sale, action.items || [], tenantInfo);
        setMessages((m) => [...m, {
          role: 'system',
          text: printResult?.success
            ? `🖨️ Invoice ${action.sale.Invoice_Number} sent to the printer.`
            : `⚠️ Invoice ${action.sale.Invoice_Number} was created, but printing failed — use Reprint from Recent Bills.`,
        }]);
      }
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: err.response?.data?.message || "Sorry, I couldn't process that." }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <FloatButton
        icon={<RobotOutlined />}
        tooltip="Billing Assistant"
        type="primary"
        style={{ insetInlineEnd: 24, insetBlockEnd: 90 }}
        onClick={() => setOpen(true)}
      />
      <Drawer
        title={<span><RobotOutlined /> Billing Assistant</span>}
        open={open}
        onClose={() => setOpen(false)}
        width={400}
        bodyStyle={{ display: 'flex', flexDirection: 'column', padding: 12, height: '100%' }}
      >
        <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', paddingRight: 4 }}>
          {messages.map((m, i) => (
            <div key={i} style={{
              display: 'flex', gap: 8, marginBottom: 12,
              flexDirection: m.role === 'user' ? 'row-reverse' : 'row',
              justifyContent: m.role === 'system' ? 'center' : 'flex-start',
            }}>
              {m.role !== 'system' && (
                <Avatar size="small" icon={m.role === 'user' ? <UserOutlined /> : <RobotOutlined />} />
              )}
              <div style={{
                maxWidth: m.role === 'system' ? '100%' : '78%',
                background: m.role === 'user' ? 'var(--gold, #1B2452)' : m.role === 'system' ? 'transparent' : '#f5f5f5',
                color: m.role === 'user' ? '#fff' : m.role === 'system' ? '#888' : '#333',
                fontStyle: m.role === 'system' ? 'italic' : 'normal',
                fontSize: m.role === 'system' ? 12 : 14,
                textAlign: m.role === 'system' ? 'center' : 'left',
                borderRadius: 10, padding: m.role === 'system' ? '2px 8px' : '8px 12px',
                whiteSpace: 'pre-wrap',
              }}>
                {m.text}
              </div>
            </div>
          ))}
          {sending && <Spin size="small" style={{ marginLeft: 36 }} />}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPressEnter={send}
            placeholder="e.g. bill 1 gold ring to walk-in, cash"
            disabled={sending}
          />
          <Button type="primary" icon={<SendOutlined />} onClick={send} loading={sending} />
        </div>
      </Drawer>
    </>
  );
};

export default BillingAgentWidget;
