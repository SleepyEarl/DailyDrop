import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useStore } from '../context/useStore';

const productImageFiles = {
  'Magnetic Cable Dock': 'magnetic-cable-dock.jpg',
  'Drop 02 Thermal Tumbler 20oz': 'drop-02-thermal-tumbler-20oz.jpg',
  'Pour-Over Glass Carafe': 'pour-over-glass-carafe.jpg',
  'Pocket Espresso Mug 8oz': 'pocket-espresso-mug-8oz.jpg',
  'Drop 03 Ripstop Sling Bag': 'drop-03-ripstop-sling-bag.jpg',
  'Slim Carbon Card Wallet': 'slim-carbon-card-wallet.jpg',
  'Matte Titanium Key Organizer': 'matte-titanium-key-organizer.jpg',
  'Compact Tech Pouch': 'compact-tech-pouch.jpg',
  'Desktop DAC Dongle': 'desktop-dac-dongle.jpg',
  'Foam Earbud Tips Pack': 'foam-earbud-tips-pack.jpg',
  'Low-Profile Desk Lightbar': 'low-profile-desk-lightbar.jpg',
  'Drop 05 Collector Edition Pack': 'drop-05-collector-edition-pack.jpg',
  'Drop 06 Heavyweight Crewneck': 'drop-06-heavyweight-crewneck.jpg',
  'Drop 07 Cordura Cap': 'drop-07-cordura-cap.jpg',
  'Drop 08 Mystery Crate Mini': 'drop-08-mystery-crate-mini.jpg',
  'Aluminum Monitor Riser': 'aluminum-monitor-riser.jpg',
  'Drop 01 Minimal Desk Mat': 'drop-01-minimal-desk-mat.jpg',
  'Keycap Puller & Brush Kit': 'keycap-puller-brush-kit.jpg',
  'Drop 04 Studio Coiled Cable': 'drop-04-studio-coiled-cable.jpg',
  'Silicone Straw & Lid Set': 'silicone-straw-lid-set.jpg',
};

const orderStatusLabels = {
  pending_payment: 'Pending payment',
  paid: 'Paid',
  processing: 'Ready to ship',
  shipped: 'On delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Expired',
  flagged_mismatch: 'Payment needs review',
};

async function fetchAdminData(token) {
  const [dashRes, ordRes] = await Promise.all([
    apiRequest('/admin/dashboard', { token }),
    apiRequest('/admin/orders', { token }),
  ]);
  return { stats: dashRes.data, orders: ordRes.data || [] };
}

export default function AdminPanel({ products, onRefreshCatalog }) {
  const { token, user } = useStore();
  const [stats, setStats] = useState(null);
  const [adminOrders, setAdminOrders] = useState([]);
  const [message, setMessage] = useState('');
  const [reconcilingId, setReconcilingId] = useState(null);

  async function loadAdmin() {
    if (!token || user?.role !== 'admin') return;
    try {
      const data = await fetchAdminData(token);
      setStats(data.stats);
      setAdminOrders(data.orders);
    } catch (err) {
      setMessage(err.message);
    }
  }

  useEffect(() => {
    let active = true;

    async function load() {
      if (!token || user?.role !== 'admin') return;
      try {
        const data = await fetchAdminData(token);
        if (active) {
          setStats(data.stats);
          setAdminOrders(data.orders);
        }
      } catch (err) {
        if (active) setMessage(err.message);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [token, user?.role]);

  if (!user || user.role !== 'admin') return null;

  async function handleStockDelta(productId, delta) {
    await apiRequest(`/admin/products/${productId}/stock`, {
      method: 'POST',
      token,
      body: { delta, reason: 'Admin quick stock adjustment' },
    });
    setMessage('Stock updated and logged.');
    await onRefreshCatalog();
    await loadAdmin();
  }

  async function handleUpdateProductImages() {
  try {
    let updated = 0;

    for (const product of products) {
      const imageFile = productImageFiles[product.name];

      if (!imageFile) continue;

      await apiRequest(`/admin/products/${product.id}`, {
        method: 'PUT',
        token,
        body: {
          imageUrl: `https://daily-drop-jet.vercel.app/products/${imageFile}`,
        },
      });

      updated++;
    }

    setMessage(`Successfully updated ${updated} product images!`);
    await onRefreshCatalog();
  } catch (err) {
    setMessage(`Image update failed: ${err.message}`);
  }
}

  async function handleStatusChange(orderId, status) {
    try {
      const reason = status === 'paid'
        ? 'Admin confirmed payment after checking with the payment provider'
        : `Admin set order to ${orderStatusLabels[status] || status}`;
      await apiRequest(`/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        token,
        body: { status, reason },
      });
      setMessage(
        status === 'paid'
          ? 'Payment recorded as paid. Confirm the payment with Maya before shipping.'
          : `Order marked ${orderStatusLabels[status] || status}.`
      );
      await loadAdmin();
    } catch (err) {
      setMessage(`${err.code}: ${err.message}`);
    }
  }

  async function handleReconcile(orderId) {
    setReconcilingId(orderId);
    setMessage('Checking payment status with Maya…');

    try {
      const response = await apiRequest(`/admin/orders/${orderId}/reconcile`, {
        method: 'POST',
        token,
      });
      const status = response.data?.status;

      if (status === 'paid') {
        setMessage('Maya verified this order’s payment. It is marked paid.');
      } else if (status === 'flagged_mismatch') {
        setMessage('Payment details do not match. Review this order before shipping.');
      } else {
        setMessage('Maya has not confirmed payment for this order yet.');
      }

      await loadAdmin();
    } catch (err) {
      setMessage(`${err.code}: ${err.message}`);
    } finally {
      setReconcilingId(null);
    }
  }

  return (
    <section style={{ border: '2px solid #222', padding: 16, borderRadius: 8, marginBottom: 24 }}>
      <h2>Admin Console</h2>
      <div style={{ marginBottom: 16 }}>
  <h3>Product Images</h3>
  <p>Update all 20 product images using the DailyDrop image library.</p>

  <button
    onClick={handleUpdateProductImages}
    style={{
      padding: '10px 18px',
      background: '#8b5cf6',
      color: '#fff',
      border: 'none',
      borderRadius: 8,
      cursor: 'pointer',
      fontWeight: 700,
    }}
  >
    Update All Product Images
  </button>
</div>
      {message && <p style={{ color: '#0a58ca' }}>{message}</p>}

      {stats && (
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 16 }}>
          <div><strong>Paid Orders:</strong> {stats.totalPaidOrders}</div>
          <div><strong>Gross Sales:</strong> ₱{Number(stats.grossSales).toFixed(2)}</div>
          <div><strong>Pending Orders:</strong> {stats.pendingOrders}</div>
        </div>
      )}

      <h3>Quick Stock Control</h3>
      {products.slice(0, 6).map((p) => (
        <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
          <span>{p.name} (Stock: {p.stock})</span>
          <button onClick={() => handleStockDelta(p.id, 5)}>+5</button>
          <button onClick={() => handleStockDelta(p.id, -1)}>-1</button>
        </div>
      ))}

      <h3 style={{ marginTop: 16 }}>Orders & Lifecycle</h3>
      {adminOrders.length === 0 ? (
        <p className="dd-admin-orders-empty">No orders yet.</p>
      ) : (
        <div className="dd-admin-order-list">
          {adminOrders.map((o) => (
            <div className="dd-order-item dd-admin-order-item" key={o.id}>
              <div className="dd-order-content">
                <strong className="dd-order-title">
                  {o.items?.length === 1
                    ? o.items[0].product_name
                    : `${o.items?.length || 0} products`}
                </strong>
                <div className="dd-order-reference">
                  Order #{String(o.id).slice(0, 8).toUpperCase()}
                </div>
                <div className="dd-order-reference">
                  Customer: {o.customer_email || 'Unknown'}
                </div>
                <div className="dd-order-status">
                  {orderStatusLabels[o.status] || o.status}
                </div>
                {o.items?.length > 0 && (
                  <div className="dd-order-products">
                    {o.items.map((item, index) => (
                      <div
                        className="dd-order-product"
                        key={`${o.id}-${item.product_name}-${index}`}
                      >
                        <span>
                          {item.product_name} × {item.quantity}
                        </span>
                        <strong>₱{Number(item.line_total).toFixed(2)}</strong>
                      </div>
                    ))}
                  </div>
                )}
                <p className="dd-cart-item-meta">
                  Total: ₱{Number(o.total_amount).toFixed(2)}
                </p>
              </div>
              <div className="dd-admin-order-actions">
                {o.status === 'pending_payment' && (
                  <button
                    type="button"
                    disabled={Boolean(reconcilingId)}
                    onClick={() => handleReconcile(o.id)}
                  >
                    {reconcilingId === o.id ? 'Checking Maya…' : 'Reconcile'}
                  </button>
                )}
                {['pending_payment', 'flagged_mismatch'].includes(o.status) && (
                  <button
                    type="button"
                    disabled={Boolean(reconcilingId)}
                    onClick={() => handleStatusChange(o.id, 'paid')}
                  >
                    Mark as paid
                  </button>
                )}
                {o.status === 'paid' && (
                  <button type="button" onClick={() => handleStatusChange(o.id, 'processing')}>
                    Ship
                  </button>
                )}
                {o.status === 'processing' && (
                  <button type="button" onClick={() => handleStatusChange(o.id, 'shipped')}>
                    On delivery
                  </button>
                )}
                {o.status === 'shipped' && (
                  <button type="button" onClick={() => handleStatusChange(o.id, 'delivered')}>
                    Delivered
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}