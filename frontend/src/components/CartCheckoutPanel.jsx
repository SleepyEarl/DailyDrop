import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { useStore } from "../context/useStore";

async function fetchOrders(token) {
  const res = await apiRequest("/orders", { token });
  return res.data || [];
}

function formatOrderStatus(status) {
  const labels = {
    pending_payment: "Pending payment",
    paid: "Paid",
    processing: "Ready to ship",
    shipped: "On delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
    expired: "Expired",
    flagged_mismatch: "Payment needs review",
  };
  return labels[status] || String(status || "Pending");
}

export default function CartCheckoutPanel({ onViewReceipt }) {
  const { token, user, cart, refreshCart, removeFromCart, addToCart } =
    useStore();

  const [shippingAddress, setShippingAddress] = useState(
    "Iligan City, Lanao del Norte",
  );
  const [couponCode, setCouponCode] = useState("");
  const [orders, setOrders] = useState([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleQuantityChange(productId, quantity) {
    setErrorMsg("");
    try {
      await addToCart(productId, quantity);
    } catch (err) {
      setErrorMsg(`${err.code}: ${err.message}`);
    }
  }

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
    return (
      <div className="dd-cart">
        <div className="dd-cart-empty">
          <h3>Sign in to continue</h3>
          <p>
            Access your shopping bag, apply coupons, and manage your orders.
          </p>
        </div>
      </div>
    );
  }

  async function handleCheckout(e) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    setSubmitting(true);

    try {
      const idempotencyKey = `dd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const res = await apiRequest("/checkout", {
        method: "POST",
        token,
        headers: { "Idempotency-Key": idempotencyKey },
        body: {
          shippingAddress,
          couponCode: couponCode.trim() || null,
          provider: "maya",
        },
      });

      await refreshCart();
      await loadOrders();

      setStatusMsg(
        `Order ${res.data.order.id.slice(0, 8)} created (Total: ₱${Number(res.data.order.total_amount).toFixed(2)}).`,
      );

      if (res.data.checkoutUrl) {
        window.open(res.data.checkoutUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setErrorMsg(`${err.code}: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(orderId) {
    setErrorMsg("");

    try {
      await apiRequest(`/orders/${orderId}/cancel`, {
        method: "POST",
        token,
      });

      await loadOrders();
      setStatusMsg("Order cancelled and reserved stock released.");
    } catch (err) {
      setErrorMsg(`${err.code}: ${err.message}`);
    }
  }

  return (
    <div className="dd-cart">
      <section className="dd-cart-section">
        <h2 className="dd-cart-heading">Your Shopping Bag</h2>

        {cart.items.length === 0 ? (
          <div className="dd-cart-empty">
            <h3>Your bag is empty</h3>
            <p>Discover something you love and add it to your bag.</p>
          </div>
        ) : (
          <>
            <div className="dd-cart-list">
              {cart.items.map((item) => (
                <div className="dd-cart-item" key={item.productId}>
                  <div className="dd-cart-item-info">
                    <p className="dd-cart-item-name">{item.name}</p>
                    <div className="dd-cart-quantity">
                      <button
                        type="button"
                        onClick={() =>
                          handleQuantityChange(item.productId, item.quantity - 1)
                        }
                        disabled={item.quantity <= 1}
                      >
                        −
                      </button>

                      <span>{item.quantity}</span>

                      <button
                        type="button"
                        onClick={() =>
                          handleQuantityChange(item.productId, item.quantity + 1)
                        }
                        disabled={
                          item.quantity >= item.stock ||
                          (item.isDrop && item.quantity >= item.maxPerOrder)
                        }
                      >
                        +
                      </button>

                      {item.isDrop && <span>· Drop Bundle</span>}
                    </div>
                  </div>

                  <span className="dd-cart-item-price">
                    ₱{Number(item.lineTotal).toFixed(2)}
                  </span>

                  <button
                    type="button"
                    className="dd-cart-remove"
                    onClick={() => removeFromCart(item.productId)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="dd-cart-summary">
              <div className="dd-cart-summary-row">
                <span>Subtotal</span>
                <span>₱{Number(cart.subtotal).toFixed(2)}</span>
              </div>

              <div className="dd-cart-summary-row">
                <span>Drop Bundle Discount</span>
                <span>-₱{Number(cart.bundleDiscount).toFixed(2)}</span>
              </div>

              <div className="dd-cart-summary-row dd-cart-summary-total">
                <span>Estimated Total</span>
                <span>₱{Number(cart.estimatedTotal).toFixed(2)}</span>
              </div>
            </div>

            <form className="dd-cart-form" onSubmit={handleCheckout}>
              <div className="dd-cart-field">
                <label htmlFor="dd-shipping">Shipping Address</label>
                <input
                  id="dd-shipping"
                  type="text"
                  placeholder="Enter your complete address"
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  required
                />
              </div>

              <div className="dd-cart-field">
                <label htmlFor="dd-coupon">Coupon Code</label>
                <input
                  id="dd-coupon"
                  type="text"
                  placeholder="e.g. DROP10, SAVE150"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                />
              </div>

              <button
                className="dd-cart-checkout"
                type="submit"
                disabled={submitting}
              >
                {submitting ? "Processing..." : "Proceed to Checkout →"}
              </button>
            </form>
          </>
        )}

        {statusMsg && (
          <p className="dd-cart-message dd-cart-success">{statusMsg}</p>
        )}

        {errorMsg && (
          <p className="dd-cart-message dd-cart-error">{errorMsg}</p>
        )}
      </section>

      <section className="dd-cart-section">
        <h2 className="dd-cart-heading">Your Orders</h2>

        {orders.length === 0 ? (
          <div className="dd-cart-empty">
            <p>No orders yet. Your purchases will appear here.</p>
          </div>
        ) : (
          <div className="dd-order-list">
            {orders.map((ord) => (
              <div className="dd-order-item" key={ord.id}>
                <div className="dd-order-content">
                  <strong className="dd-order-title">
                    {ord.items?.length === 1
                      ? ord.items[0].product_name
                      : `${ord.items?.length || 0} products`}
                  </strong>
                  <div className="dd-order-reference">
                    Receipt #{String(ord.id).slice(0, 8).toUpperCase()}
                  </div>
                  <div className="dd-order-status">
                    {formatOrderStatus(ord.status)}
                  </div>

                  {ord.items?.length > 0 && (
                    <div className="dd-order-products">
                      {ord.items.map((item, index) => (
                        <div
                          className="dd-order-product"
                          key={`${ord.id}-${item.product_name}-${index}`}
                        >
                          <span>
                            {item.product_name} × {item.quantity}
                          </span>
                          <strong>
                            ₱{Number(item.line_total).toFixed(2)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="dd-cart-item-meta">
                    Total: ₱{Number(ord.total_amount).toFixed(2)}
                  </p>
                </div>

                  <div className="dd-order-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => onViewReceipt(ord.id)}
                    >
                      View receipt
                    </button>
                    {ord.status === "pending_payment" && (
                      <button
                        type="button"
                        className="dd-order-cancel"
                        onClick={() => handleCancel(ord.id)}
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
              </div>
            ))}
          </div>
        )}

        {errorMsg && (
          <p className="dd-cart-message dd-cart-error">{errorMsg}</p>
        )}
      </section>
    </div>
  );
}
