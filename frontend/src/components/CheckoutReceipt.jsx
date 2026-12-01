import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useStore } from '../context/useStore';

function formatCurrency(value, currency = 'PHP') {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency,
  }).format(Number(value || 0));
}

function formatStatus(status) {
  const labels = {
    pending_payment: 'Pending payment',
    paid: 'Paid',
    processing: 'Ready to ship',
    shipped: 'On delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
    expired: 'Expired',
    flagged_mismatch: 'Payment needs review',
  };
  return labels[status] || String(status || 'Pending');
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export default function CheckoutReceipt({
  orderId,
  onContinueShopping,
  onViewOrders,
  onSignIn,
}) {
  const { token, user } = useStore();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadReceipt() {
      if (!token || !user) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');

      try {
        let receiptOrderId = orderId;

        if (!receiptOrderId) {
          const ordersResponse = await apiRequest('/orders', { token });
          receiptOrderId = ordersResponse.data?.[0]?.id;
        }

        if (!receiptOrderId) {
          throw new Error('We could not find an order to show a receipt for.');
        }

        const response = await apiRequest(
          `/orders/${encodeURIComponent(receiptOrderId)}`,
          { token },
        );
        if (active) setOrder(response.data);
      } catch (err) {
        if (active) {
          setError(err.message || 'Unable to load your receipt.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadReceipt();
    return () => {
      active = false;
    };
  }, [orderId, token, user]);

  if (!token || !user) {
    return (
      <section className="dd-receipt dd-receipt-state">
        <h1>Payment received</h1>
        <p>Sign in with the account used for checkout to view your receipt.</p>
        <button type="button" onClick={onSignIn}>
          Sign in to view receipt
        </button>
      </section>
    );
  }

  if (loading) {
    return (
      <section className="dd-receipt dd-receipt-state" aria-live="polite">
        <span className="dd-receipt-eyebrow">PAYMENT RECEIVED</span>
        <h1>Preparing your receipt…</h1>
        <p>We’re loading the products and payment details for your order.</p>
      </section>
    );
  }

  if (error || !order) {
    return (
      <section className="dd-receipt dd-receipt-state" role="alert">
        <h1>Payment received</h1>
        <p>{error || 'Your receipt is not available yet.'}</p>
        <button type="button" onClick={onViewOrders}>
          View my orders
        </button>
      </section>
    );
  }

  const items = Array.isArray(order.items) ? order.items : [];
  const paymentConfirmed = [
    'paid',
    'processing',
    'shipped',
    'delivered',
  ].includes(order.status);

  return (
    <section className="dd-receipt" aria-labelledby="dd-receipt-title">
      <header className="dd-receipt-header">
        <div className="dd-receipt-check" aria-hidden="true">
          ✓
        </div>
        <div className="dd-receipt-heading">
          <span className="dd-receipt-eyebrow">
            {paymentConfirmed ? 'PAYMENT CONFIRMED' : 'PAYMENT RECEIVED'}
          </span>
          <h1 id="dd-receipt-title">Thank you for your order!</h1>
          <p>
            {paymentConfirmed
              ? 'Your payment is confirmed. Here are your order details.'
              : 'Maya is confirming your payment. Your order details are below.'}
          </p>
        </div>
        <span className="dd-receipt-status">{formatStatus(order.status)}</span>
      </header>

      <div className="dd-receipt-meta">
        <div>
          <span>Receipt reference</span>
          <strong>#{String(order.id).slice(0, 8).toUpperCase()}</strong>
        </div>
        <div>
          <span>Order date</span>
          <strong>{formatDate(order.created_at)}</strong>
        </div>
      </div>

      <div className="dd-receipt-section">
        <h2>Items purchased</h2>
        {items.length > 0 ? (
          <div className="dd-receipt-items">
            {items.map((item, index) => (
              <div
                className="dd-receipt-item"
                key={`${item.product_id || item.product_name}-${index}`}
              >
                <div>
                  <strong>{item.product_name}</strong>
                  <span>
                    {formatCurrency(item.unit_price, order.currency)} ×{' '}
                    {item.quantity}
                  </span>
                </div>
                <strong>
                  {formatCurrency(item.line_total, order.currency)}
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p className="dd-receipt-muted">No item details are available.</p>
        )}
      </div>

      <div className="dd-receipt-bottom">
        <div className="dd-receipt-section">
          <h2>Delivery address</h2>
          <p className="dd-receipt-address">{order.shipping_address}</p>
        </div>

        <div className="dd-receipt-totals">
          <div>
            <span>Subtotal</span>
            <span>{formatCurrency(order.subtotal, order.currency)}</span>
          </div>
          {Number(order.bundle_discount) > 0 && (
            <div>
              <span>Bundle discount</span>
              <span>
                −{formatCurrency(order.bundle_discount, order.currency)}
              </span>
            </div>
          )}
          {Number(order.coupon_discount) > 0 && (
            <div>
              <span>
                Coupon discount
                {order.coupon_code ? ` (${order.coupon_code})` : ''}
              </span>
              <span>
                −{formatCurrency(order.coupon_discount, order.currency)}
              </span>
            </div>
          )}
          <div>
            <span>Shipping</span>
            <span>{formatCurrency(order.shipping_fee, order.currency)}</span>
          </div>
          <div className="dd-receipt-total">
            <strong>{paymentConfirmed ? 'Total paid' : 'Order total'}</strong>
            <strong>{formatCurrency(order.total_amount, order.currency)}</strong>
          </div>
        </div>
      </div>

      <footer className="dd-receipt-actions">
        <button type="button" className="ghost" onClick={onViewOrders}>
          View my orders
        </button>
        <button type="button" onClick={onContinueShopping}>
          Continue shopping
        </button>
      </footer>
    </section>
  );
}
