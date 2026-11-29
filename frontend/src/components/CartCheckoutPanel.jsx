import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useStore } from '../context/useStore';

async function fetchOrders(token) {
  const res = await apiRequest('/orders', { token });
  return res.data || [];
}

export default function CartCheckoutPanel() {
  const { token, user, cart, refreshCart, removeFromCart } = useStore();
  const [shippingAddress, setShippingAddress] = useState('Iligan City, Lanao del Norte');
  const [couponCode, setCouponCode] = useState('');
  const [orders, setOrders] = useState([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadOrders = async () => {
    if (!token) return;
    try {
      setOrders(await fetchOrders(token));
    } catch {
      setOrders([]);
    }
  };

  useEffect(() => {
    let active = true;

    async function load() {
      if (!token) return;
      try {
        const nextOrders = await fetchOrders(token);
        if (active) setOrders(nextOrders);
      } catch {
        if (active) setOrders([]);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [token]);

  if (!user) {
    return <p>Sign in as a customer to use your cart, apply coupons, and check out.</p>;
  }

  async function handleCheckout(e) {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    setSubmitting(true);
    try {
      const idempotencyKey = `dd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest('/checkout', {
        method: 'POST',
        token,
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          shippingAddress,
          couponCode: couponCode.trim() || null,
          provider: 'maya',
        },
      });
      await refreshCart();
      await loadOrders();
      setStatusMsg(
        `Order ${res.data.order.id.slice(0, 8)} created (Total: ₱${Number(res.data.order.total_amount).toFixed(2)}).`
      );
      if (res.data.checkoutUrl) {
        window.open(res.data.checkoutUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setErrorMsg(`${err.code}: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(orderId) {
    setErrorMsg('');
    try {
      await apiRequest(`/orders/${orderId}/cancel`, { method: 'POST', token });
      await loadOrders();
      setStatusMsg('Order cancelled and reserved stock released.');
    } catch (err) {
      setErrorMsg(`${err.code}: ${err.message}`);
    }
  }

  return (
    <section style={{ border: '1px solid #ddd', padding: 16, borderRadius: 8, marginBottom: 24 }}>
      <h2>Cart & Checkout ({user.email})</h2>

      {cart.items.length === 0 ? (
        <p>Your cart is currently empty.</p>
      ) : (
        <div>
          {cart.items.map((item) => (
            <div key={item.productId} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span>
                {item.name} × {item.quantity} {item.isDrop ? '[DROP]' : ''} — ₱{item.lineTotal.toFixed(2)}
              </span>
              <button onClick={() => removeFromCart(item.productId)}>Remove</button>
            </div>
          ))}
          <hr />
          <div>Subtotal: ₱{cart.subtotal.toFixed(2)}</div>
          <div>Drop Bundle Discount: -₱{cart.bundleDiscount.toFixed(2)}</div>
          <div>Estimated Pre-Coupon Total: ₱{cart.estimatedTotal.toFixed(2)}</div>

          <form onSubmit={handleCheckout} style={{ marginTop: 12, display: 'grid', gap: 8, maxWidth: 420 }}>
            <input
              type="text"
              placeholder="Shipping address"
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              required
              style={{ padding: 8 }}
            />
            <input
              type="text"
              placeholder="Coupon code (e.g. DROP10, SAVE150)"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              style={{ padding: 8 }}
            />
            <button type="submit" disabled={submitting} style={{ padding: 10 }}>
              {submitting ? 'Processing...' : 'Checkout'}
            </button>
          </form>
        </div>
      )}

      {statusMsg && <p style={{ color: 'green', marginTop: 10 }}>{statusMsg}</p>}
      {errorMsg && <p style={{ color: 'crimson', marginTop: 10 }}>{errorMsg}</p>}

      <h3 style={{ marginTop: 20 }}>My Orders</h3>
      {orders.length === 0 ? (
        <p>No orders yet.</p>
      ) : (
        orders.map((ord) => (
          <div key={ord.id} style={{ borderTop: '1px solid #eee', padding: '8px 0' }}>
            <strong>#{ord.id.slice(0, 8)}</strong> • Status: <strong>{ord.status}</strong> • Total: ₱
            {Number(ord.total_amount).toFixed(2)}
            {ord.status === 'pending_payment' && (
              <button style={{ marginLeft: 10 }} onClick={() => handleCancel(ord.id)}>
                Cancel Order
              </button>
            )}
          </div>
        ))
      )}
    </section>
  );
}