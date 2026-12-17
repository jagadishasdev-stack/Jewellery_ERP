import React, { useEffect, useState } from 'react';
import { Card, Typography, Spin, Empty, Row, Col, Button, Badge, Drawer, List, Modal, Input, message, Segmented, Tag } from 'antd';
import { ShoppingCartOutlined, PlusOutlined, DeleteOutlined, GoldOutlined } from '@ant-design/icons';
import { usePortal } from './PortalContext';
import { shopApi } from './portalApi';

const { Title, Text } = Typography;
const CART_KEY_PREFIX = 'erp_portal_cart_';

export default function PortalShopPage() {
  const { tenantId, mobile, session, branding } = usePortal();
  const primary = branding?.primaryColor || '#3FC6E8';
  const cartKey = `${CART_KEY_PREFIX}${tenantId}_${mobile}`;

  const [view, setView] = useState('Browse');
  const [items, setItems] = useState(null);
  const [orders, setOrders] = useState(null);
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem(cartKey) || '[]'); } catch (_) { return []; }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { shopApi.listItems().then(setItems); }, []);
  useEffect(() => { if (view === 'My Orders') shopApi.myOrders(mobile).then(setOrders); }, [view, mobile]);
  useEffect(() => { try { localStorage.setItem(cartKey, JSON.stringify(cart)); } catch (_) {} }, [cart, cartKey]);

  const addToCart = (item) => {
    if (cart.some((c) => c.Ornament_ID === item.Ornament_ID)) { message.info('Already in your cart.'); return; }
    setCart((p) => [...p, item]);
    message.success('Added to cart.');
  };
  const removeFromCart = (id) => setCart((p) => p.filter((c) => c.Ornament_ID !== id));

  const total = cart.reduce((s, c) => s + parseFloat(c.Total_Price || 0), 0);

  const handleCheckout = async () => {
    setBusy(true);
    try {
      await shopApi.createOrder({
        items: cart.map((c) => ({ article_number: c.Article_Number, qty: 1 })),
        customer_name: session?.user?.memberName || session?.user?.customerName || mobile,
        customer_mobile: mobile,
        notes: notes || undefined,
      });
      message.success('Order placed — the store will contact you to confirm.');
      setCart([]); setCheckoutOpen(false); setCartOpen(false); setNotes('');
    } catch (e) {
      message.error(e.response?.data?.message || 'Could not place order.');
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Segmented options={['Browse', 'My Orders']} value={view} onChange={setView} />
        <Badge count={cart.length}>
          <Button icon={<ShoppingCartOutlined />} onClick={() => setCartOpen(true)}>Cart</Button>
        </Badge>
      </div>

      {view === 'Browse' && (
        items === null ? <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div> :
        !items.length ? <Card><Empty description="Nothing on display right now." /></Card> :
        <Row gutter={[10, 10]}>
          {items.map((item) => (
            <Col xs={12} key={item.Ornament_ID}>
              <Card size="small" bodyStyle={{ padding: 10 }}>
                <div style={{ height: 100, background: '#f5f5f5', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8, overflow: 'hidden' }}>
                  {item.Product_Image_URL
                    ? <img src={item.Product_Image_URL} alt={item.Article_Number} style={{ maxWidth: '100%', maxHeight: 100, objectFit: 'contain' }} />
                    : <GoldOutlined style={{ fontSize: 32, color: '#d9d9d9' }} />}
                </div>
                <Text style={{ fontSize: 11.5 }}>{item.Type_Name}</Text>
                <div><Text strong style={{ color: primary, fontSize: 13 }}>₹{parseFloat(item.Total_Price || 0).toLocaleString('en-IN')}</Text></div>
                <Button size="small" block icon={<PlusOutlined />} style={{ marginTop: 6 }} onClick={() => addToCart(item)}>Add</Button>
              </Card>
            </Col>
          ))}
        </Row>
      )}

      {view === 'My Orders' && (
        orders === null ? <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div> :
        !orders.length ? <Card><Empty description="No orders yet." /></Card> :
        <List
          dataSource={orders}
          renderItem={(o) => (
            <Card size="small" style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  <Text strong style={{ fontSize: 13 }}>{o.Order_Number}</Text>
                  <div><Text type="secondary" style={{ fontSize: 11.5 }}>{o.Created_Date ? new Date(o.Created_Date).toLocaleDateString('en-IN') : ''}</Text></div>
                </div>
                <Tag color={o.Status === 'Pending' ? 'orange' : o.Status === 'Completed' ? 'green' : 'default'}>{o.Status}</Tag>
              </div>
            </Card>
          )}
        />
      )}

      <Drawer title="Your Cart" open={cartOpen} onClose={() => setCartOpen(false)} placement="bottom" height="70%">
        {!cart.length ? <Empty description="Your cart is empty." /> : (
          <>
            <List
              dataSource={cart}
              renderItem={(c) => (
                <List.Item actions={[<DeleteOutlined key="del" onClick={() => removeFromCart(c.Ornament_ID)} style={{ color: '#ff4d4f' }} />]}>
                  <List.Item.Meta title={c.Type_Name} description={`₹${parseFloat(c.Total_Price || 0).toLocaleString('en-IN')}`} />
                </List.Item>
              )}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', margin: '14px 0' }}>
              <Text strong>Total</Text>
              <Text strong style={{ color: primary }}>₹{total.toLocaleString('en-IN')}</Text>
            </div>
            <Button type="primary" block style={{ background: primary, borderColor: primary }} onClick={() => setCheckoutOpen(true)}>
              Checkout
            </Button>
          </>
        )}
      </Drawer>

      <Modal title="Confirm Order" open={checkoutOpen} onCancel={() => setCheckoutOpen(false)} onOk={handleCheckout} confirmLoading={busy} okText="Place Order">
        <Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>
          This sends your request to the store — they'll contact you on {mobile} to confirm availability and finalize billing. Nothing is charged online.
        </Text>
        <Input.TextArea rows={3} placeholder="Anything else to mention? (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Modal>
    </div>
  );
}
