import { useCallback, useEffect, useState } from 'react';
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
  const [coupons, setCoupons] = useState([]);
  const [couponCode, setCouponCode] = useState('');
  const [discountType, setDiscountType] = useState('percentage');
  const [discountValue, setDiscountValue] = useState('10');
  const [minSpend, setMinSpend] = useState('0');
  const [maxUses, setMaxUses] = useState('100');
  const [couponError, setCouponError] = useState('');
  const [activeSection, setActiveSection] = useState('overview');
  const [productSearch, setProductSearch] = useState('');
  const [savingCoupon, setSavingCoupon] = useState(false);
  const [updatingImages, setUpdatingImages] = useState(false);

  const loadCoupons = useCallback(async (isCurrent = () => true) => {
    const response = await apiRequest('/admin/coupons', { token });
    if (isCurrent()) {
      setCoupons(response.data || []);
    }
  }, [token]);

  const loadAdmin = useCallback(async (isCurrent = () => true) => {
    if (!token || user?.role !== 'admin') return;

    const data = await fetchAdminData(token);
    if (!isCurrent()) return;

    setStats(data.stats);
    setAdminOrders(data.orders);
    await loadCoupons(isCurrent);
  }, [loadCoupons, token, user?.role]);

  async function handleCreateCoupon(e) {
    e.preventDefault();
    setCouponError('');
    setSavingCoupon(true);

    try {
      await apiRequest('/admin/coupons', {
        method: 'POST',
        token,
        body: {
          code: couponCode.trim().toUpperCase(),
          discountType,
          discountValue: Number(discountValue),
          minSpend: Number(minSpend),
          maxUses: Number(maxUses),
          isActive: true,
        },
      });

      setCouponCode('');
      setMessage('Coupon created successfully!');
      await loadCoupons();
    } catch (err) {
      setCouponError(err.message || 'Failed to create coupon.');
    } finally {
      setSavingCoupon(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        await loadAdmin(() => active);
      } catch (err) {
        if (active) setMessage(err.message);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [loadAdmin]);

  if (!user || user.role !== 'admin') return null;

  const normalizedProductSearch = productSearch.trim().toLocaleLowerCase();
  const filteredProducts = products.filter((product) =>
    String(product.name || '').toLocaleLowerCase().includes(normalizedProductSearch)
  );
  const totalStock = products.reduce(
    (total, product) => total + (Number(product.stock) || 0),
    0
  );

  async function handleStockDelta(productId, delta) {
    try {
      await apiRequest(`/admin/products/${productId}/stock`, {
        method: 'POST',
        token,
        body: { delta, reason: 'Admin quick stock adjustment' },
      });
      setMessage('Stock updated and logged.');
      await onRefreshCatalog();
      await loadAdmin();
    } catch (err) {
      setMessage(`${err.code}: ${err.message}`);
    }
  }

  async function handleUpdateProductImages() {
    setUpdatingImages(true);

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
    } finally {
      setUpdatingImages(false);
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

  return (
    <section className="dd-admin">
      <header className="admin-welcome">
        <div>
          <span className="admin-eyebrow">DAILYDROP ADMIN</span>
          <h2>Store management</h2>
          <p>Manage products, inventory, coupons, and customer orders.</p>
        </div>
      </header>

      <nav className="admin-navigation" aria-label="Admin sections">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'products', label: 'Products & Stock', count: products.length },
          { id: 'coupons', label: 'Coupons', count: coupons.length },
          { id: 'orders', label: 'Orders', count: adminOrders.length },
        ].map((section) => (
          <button
            type="button"
            className={`admin-navigation-item ${activeSection === section.id ? 'is-active' : ''}`}
            aria-pressed={activeSection === section.id}
            key={section.id}
            onClick={() => setActiveSection(section.id)}
          >
            <span>{section.label}</span>
            {section.count !== undefined && (
              <span className="admin-navigation-count">{section.count}</span>
            )}
          </button>
        ))}
      </nav>

      {message && (
        <div className="admin-notice" role="status" aria-live="polite">
          {message}
        </div>
      )}

      {activeSection === 'overview' && (
        <div className="admin-section-content">
          <div className="admin-stat-grid">
            <article className="admin-stat-card">
              <span>Paid orders</span>
              <strong>{stats?.totalPaidOrders ?? '—'}</strong>
            </article>
            <article className="admin-stat-card">
              <span>Gross sales</span>
              <strong>
                ₱{Number(stats?.grossSales || 0).toLocaleString('en-PH', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </strong>
            </article>
            <article className="admin-stat-card">
              <span>Pending orders</span>
              <strong>{stats?.pendingOrders ?? '—'}</strong>
            </article>
            <article className="admin-stat-card">
              <span>Catalog stock</span>
              <strong>{totalStock.toLocaleString('en-PH')} units</strong>
              <small>{products.length} products</small>
            </article>
          </div>

          <section className="admin-card">
            <div className="admin-section-heading">
              <div>
                <h3>Quick access</h3>
                <p>Go directly to the task you need.</p>
              </div>
            </div>
            <div className="admin-quick-actions">
              <button type="button" onClick={() => setActiveSection('products')}>
                <strong>Products & Stock</strong>
                <span>Find products and adjust inventory</span>
              </button>
              <button type="button" onClick={() => setActiveSection('coupons')}>
                <strong>Coupons</strong>
                <span>Create and review discount codes</span>
              </button>
              <button type="button" onClick={() => setActiveSection('orders')}>
                <strong>Orders</strong>
                <span>Review payments and fulfillment</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {activeSection === 'products' && (
        <section className="admin-card admin-section-content">
          <div className="admin-section-heading">
            <div>
              <span className="admin-eyebrow">CATALOG</span>
              <h3>Products & Stock</h3>
              <p>Search the full catalog, then make quick stock adjustments.</p>
            </div>
            <span className="admin-section-count">{products.length} products</span>
          </div>

          <div className="admin-toolbar">
            <label className="admin-search">
              <span>Find a product</span>
              <input
                type="search"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search by product name"
              />
            </label>
            <button
              type="button"
              className="admin-secondary-button"
              onClick={handleUpdateProductImages}
              disabled={updatingImages}
            >
              {updatingImages ? 'Updating images…' : 'Update product images'}
            </button>
          </div>

          {filteredProducts.length === 0 ? (
            <p className="admin-empty-state">
              {products.length === 0
                ? 'There are no products in the catalog yet.'
                : 'No products match that search.'}
            </p>
          ) : (
            <div className="admin-product-list">
              {filteredProducts.map((product) => (
                <article className="admin-product-row" key={product.id}>
                  <div className="admin-product-name">
                    <h4>{product.name}</h4>
                    <span>Current stock</span>
                  </div>
                  <div className="admin-stock-controls">
                    <strong>{Number(product.stock) || 0}</strong>
                    <span>units</span>
                    <button
                      type="button"
                      className="admin-stock-button"
                      aria-label={`Decrease ${product.name} stock by one`}
                      disabled={Number(product.stock) <= 0}
                      onClick={() => handleStockDelta(product.id, -1)}
                    >
                      −1
                    </button>
                    <button
                      type="button"
                      className="admin-stock-button admin-stock-add"
                      aria-label={`Increase ${product.name} stock by five`}
                      onClick={() => handleStockDelta(product.id, 5)}
                    >
                      +5
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeSection === 'coupons' && (
        <section className="admin-section-content">
          <div className="admin-section-heading">
            <div>
              <span className="admin-eyebrow">PROMOTIONS</span>
              <h3>Coupon management</h3>
              <p>Create a discount code or review existing coupons.</p>
            </div>
            <span className="admin-section-count">{coupons.length} coupons</span>
          </div>

          <div className="admin-coupon-layout">
            <form className="admin-card admin-coupon-form" onSubmit={handleCreateCoupon}>
              <div>
                <h4>Create a coupon</h4>
                <p>Customers can apply this code during checkout.</p>
              </div>

              <label>
                Coupon code
                <input
                  type="text"
                  placeholder="For example, WELCOME10"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  autoComplete="off"
                  required
                />
              </label>

              <div className="admin-form-grid">
                <label>
                  Discount type
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value)}
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed amount (₱)</option>
                  </select>
                </label>
                <label>
                  Discount value
                  <input
                    type="number"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    min="0.01"
                    max={discountType === 'percentage' ? 100 : undefined}
                    step="0.01"
                    required
                  />
                </label>
                <label>
                  Minimum order subtotal (₱)
                  <input
                    type="number"
                    value={minSpend}
                    onChange={(e) => setMinSpend(e.target.value)}
                    min="0"
                    step="0.01"
                  />
                </label>
                <label>
                  Maximum uses
                  <input
                    type="number"
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    min="1"
                    step="1"
                    required
                  />
                </label>
              </div>

              {couponError && (
                <p className="admin-form-error" role="alert">{couponError}</p>
              )}
              <button
                type="submit"
                className="admin-primary-button"
                disabled={savingCoupon}
              >
                {savingCoupon ? 'Creating coupon…' : 'Create coupon'}
              </button>
            </form>

            <section className="admin-card admin-coupon-list">
              <div>
                <h4>Existing coupons</h4>
                <p>Current codes and discount details.</p>
              </div>
              {coupons.length === 0 ? (
                <p className="admin-empty-state">No coupons created yet.</p>
              ) : (
                <div className="admin-coupon-items">
                  {coupons.map((coupon) => (
                    <article className="admin-coupon-item" key={coupon.id}>
                      <div>
                        <strong>{coupon.code}</strong>
                        <span>
                          {coupon.discount_type === 'percentage'
                            ? `${coupon.discount_value}% off`
                            : `₱${Number(coupon.discount_value).toLocaleString('en-PH')} off`}
                        </span>
                      </div>
                      <span className={`admin-coupon-status ${coupon.is_active ? 'is-active' : ''}`}>
                        {coupon.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </section>
      )}

      {activeSection === 'orders' && (
        <section className="admin-card admin-section-content">
          <div className="admin-section-heading">
            <div>
              <span className="admin-eyebrow">FULFILLMENT</span>
              <h3>Orders & lifecycle</h3>
              <p>Review payment status and move orders through fulfillment.</p>
            </div>
            <span className="admin-section-count">{adminOrders.length} orders</span>
          </div>

          {adminOrders.length === 0 ? (
            <p className="admin-empty-state">No orders yet.</p>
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
                    {['pending_payment', 'flagged_mismatch'].includes(o.status) && (
                      <button
                        type="button"
                        disabled={Boolean()}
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
      )}
    </section>
  );
}