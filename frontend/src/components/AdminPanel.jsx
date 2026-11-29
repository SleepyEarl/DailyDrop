import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useStore } from '../context/useStore';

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

  async function handleStatusChange(orderId, status) {
    try {
      await apiRequest(`/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        token,
        body: { status, reason: `Admin set status to ${status}` },
      });
      setMessage(`Order updated to ${status}.`);
      await loadAdmin();
    } catch (err) {
      setMessage(`${err.code}: ${err.message}`);
    }
  }

  async function handleReconcile(orderId) {
    try {
      await apiRequest(`/admin/orders/${orderId}/reconcile`, { method: 'POST', token });
      setMessage('Reconciliation check complete.');
      await loadAdmin();
    } catch (err) {
      setMessage(`${err.code}: ${err.message}`);
    }
  }

  return (
    <section style={{ border: '2px solid #222', padding: 16, borderRadius: 8, marginBottom: 24 }}>
      <h2>Admin Console</h2>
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
      {adminOrders.map((o) => (
        <div key={o.id} style={{ borderTop: '1px solid #ddd', padding: '8px 0', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span>#{o.id.slice(0, 8)} • {o.status} • ₱{Number(o.total_amount).toFixed(2)}</span>
          {o.status === 'pending_payment' && (
            <>
              <button onClick={() => handleReconcile(o.id)}>Reconcile</button>
              <button onClick={() => handleStatusChange(o.id, 'paid')}>Mark Paid</button>
            </>
          )}
          {o.status === 'paid' && (
            <button onClick={() => handleStatusChange(o.id, 'processing')}>Process</button>
          )}
          {o.status === 'processing' && (
            <button onClick={() => handleStatusChange(o.id, 'shipped')}>Ship</button>
          )}
          {o.status === 'shipped' && (
            <button onClick={() => handleStatusChange(o.id, 'delivered')}>Deliver</button>
          )}
        </div>
      ))}
    </section>
  );
}