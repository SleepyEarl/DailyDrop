import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api/client';
import { StoreProvider } from './context/StoreProvider';
import { useStore } from './context/useStore';
import AiFinderPanel from './components/AiFinderPanel';
import CartCheckoutPanel from './components/CartCheckoutPanel';
import AdminPanel from './components/AdminPanel';

const FALLBACK_IMAGE = 'https://placehold.co/600x400/191e2c/f5f7fb?text=DailyDrop';

function StorefrontApp() {
  const { user, cart, logout, saveAuth, addToCart } = useStore();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [dropOnly, setDropOnly] = useState(false);
  const [sort, setSort] = useState('newest');

  // 'cart' | 'ai' | 'admin' | 'auth' | null
  const [drawer, setDrawer] = useState(null);
  const [isRegisterMode, setIsRegisterMode] = useState(false);

  const [email, setEmail] = useState('customer1@dailydrop.ph');
  const [password, setPassword] = useState('Password123!');
  const [authError, setAuthError] = useState('');
  const [toast, setToast] = useState('');

  const [checkoutOutcome, setCheckoutOutcome] = useState(() => {
    const path = window.location.pathname;
    if (path.includes('/checkout/success')) return 'success';
    if (path.includes('/checkout/failed')) return 'failed';
    if (path.includes('/checkout/cancelled')) return 'cancelled';
    return null;
  });

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 2400);
  }, []);

  const fetchCatalog = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (category) params.set('category', category);
    if (dropOnly) params.set('dropOnly', 'true');
    if (sort) params.set('sort', sort);
    params.set('limit', '24');

    const [prodRes, catRes] = await Promise.all([
      apiRequest(`/products?${params.toString()}`),
      apiRequest('/categories'),
    ]);

    return {
      products: prodRes.data || [],
      categories: catRes.data || [],
    };
  }, [search, category, dropOnly, sort]);

  const loadCatalog = useCallback(async () => {
    try {
      const catalog = await fetchCatalog();
      setProducts(catalog.products);
      setCategories(catalog.categories);
    } catch (err) {
      showToast(err.message || 'Failed to load catalog');
    }
  }, [fetchCatalog, showToast]);

  useEffect(() => {
    let isCurrent = true;

    async function load() {
      try {
        const catalog = await fetchCatalog();
        if (!isCurrent) return;
        setProducts(catalog.products);
        setCategories(catalog.categories);
      } catch (err) {
        if (isCurrent) showToast(err.message || 'Failed to load catalog');
      }
    }

    load();
    return () => {
      isCurrent = false;
    };
  }, [fetchCatalog, showToast]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const endpoint = isRegisterMode ? '/auth/register' : '/auth/login';
      const res = await apiRequest(endpoint, {
        method: 'POST',
        body: { email, password },
      });
      saveAuth(res.data.token, res.data.user);
      setDrawer(null);
      showToast(
        isRegisterMode
          ? `Account created! Welcome, ${res.data.user.email}`
          : `Welcome back, ${res.data.user.email}`
      );
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleQuickAdd(product) {
    if (!user) {
      setDrawer('auth');
      return;
    }
    try {
      await addToCart(product.id, 1);
      showToast(`Added "${product.name}" to your bag`);
    } catch (err) {
      showToast(err.message);
    }
  }

  const totalUnits = (cart?.items || []).reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div>
      {/* Top Announcement Bar */}
      <div className="dd-promo-bar">
        BUNDLE &amp; SAVE: Buy any 2+ Limited Drop items and get an automatic 5% Drop Discount • Free shipping over ₱1,500
      </div>

      {/* Sticky Shop Navigation Bar */}
      <header className="dd-navbar">
        <div className="dd-navbar-inner">
          <div
            className="dd-brand"
            onClick={() => {
              setCategory('');
              setDropOnly(false);
              setSearch('');
              setSort('newest');
            }}
          >
            <span className="dd-logo-badge">DD</span>
            <span className="dd-brand-title">DailyDrop</span>
          </div>

          <div className="dd-nav-search">
            <input
              type="text"
              placeholder="Search hoodies, vinyl, desk gear, collectibles..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="dd-nav-actions">
            <button className="ai-btn" onClick={() => setDrawer('ai')}>
              ✨ AI Smart Finder
            </button>

            {user?.role === 'admin' && (
              <button className="ghost" onClick={() => setDrawer('admin')}>
                Admin Console
              </button>
            )}

            <button className="ghost" onClick={() => setDrawer('cart')}>
              Bag ({totalUnits})
            </button>

            {user ? (
              <button
                className="ghost"
                onClick={() => {
                  logout();
                  showToast('Signed out');
                }}
              >
                Sign Out
              </button>
            ) : (
              <button
                onClick={() => {
                  setAuthError('');
                  setDrawer('auth');
                }}
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Shop Content */}
      <main className="dd-main">
        {/* Maya Checkout Return Banner */}
        {checkoutOutcome && (
          <div
            style={{
              padding: '16px 20px',
              borderRadius: 12,
              marginBottom: 20,
              border: '1px solid var(--border)',
              background:
                checkoutOutcome === 'success'
                  ? 'rgba(34, 197, 94, 0.14)'
                  : 'rgba(239, 68, 68, 0.14)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>
                {checkoutOutcome === 'success' &&
                  'Payment Completed! Your DailyDrop order is being confirmed.'}
                {checkoutOutcome === 'failed' &&
                  'Payment Failed. Your items remain reserved for a short window.'}
                {checkoutOutcome === 'cancelled' &&
                  'Checkout Cancelled. You can retry payment or cancel from your bag.'}
              </strong>
              <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                Open your Bag &amp; Orders drawer to view live status updates.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setDrawer('cart')}>View My Orders</button>
              <button
                className="ghost"
                onClick={() => {
                  window.history.replaceState({}, '', '/');
                  setCheckoutOutcome(null);
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Hero Drop Banner */}
        <section className="dd-hero">
          <div>
            <span className="dd-hero-eyebrow">WEEKLY LIMITED DROP • LIVE NOW</span>
            <h1>Curated Gear &amp; Small-Batch Drops</h1>
            <p>
              Verified stock reservations, instant Maya Sandbox checkout, and AI-powered discovery grounded in live inventory.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button onClick={() => setDropOnly((prev) => !prev)}>
                {dropOnly ? 'Showing Limited Drops' : 'Shop Limited Drops'}
              </button>
              <button className="ghost" onClick={() => setDrawer('ai')}>
                Ask AI Shopping Assistant
              </button>
            </div>
          </div>
        </section>

        {/* Category Filter Pills + Sort */}
        <div className="dd-toolbar">
          <div className="dd-pills">
            <button
              className={`dd-pill ${!category && !dropOnly ? 'active' : ''}`}
              onClick={() => {
                setCategory('');
                setDropOnly(false);
              }}
            >
              All Products
            </button>
            <button
              className={`dd-pill ${dropOnly ? 'active' : ''}`}
              onClick={() => setDropOnly((prev) => !prev)}
            >
              Limited Drops
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                className={`dd-pill ${category === c.slug ? 'active' : ''}`}
                onClick={() => {
                  setCategory(c.slug);
                  setDropOnly(false);
                }}
              >
                {c.name}
              </button>
            ))}
          </div>

          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="newest">Sort: Newest Arrivals</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>

        {/* Product Grid */}
        <section className="dd-grid">
          {products.map((p) => (
            <article key={p.id} className="dd-product-card">
              <div className="dd-product-media">
                <img
                  src={p.image_url || FALLBACK_IMAGE}
                  alt={p.name}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = FALLBACK_IMAGE;
                  }}
                />
                {p.is_drop && (
                  <span className="dd-badge-drop">DROP • MAX {p.max_per_order}</span>
                )}
                <span className="dd-badge-stock">
                  {p.stock > 0 ? `${p.stock} left` : 'Sold Out'}
                </span>
              </div>

              <div className="dd-product-info">
                <span className="dd-product-cat">{p.category_name || 'Release'}</span>
                <h3 className="dd-product-title">{p.name}</h3>
                <p className="dd-product-desc">{p.description}</p>

                <div className="dd-product-footer">
                  <span className="dd-price">₱{Number(p.price).toFixed(2)}</span>
                  <button
                    disabled={p.stock <= 0}
                    onClick={() => handleQuickAdd(p)}
                  >
                    {p.stock <= 0 ? 'Sold Out' : user ? 'Add to Bag' : 'Sign In to Buy'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      </main>

      {/* Slide-Over Drawer for Cart, AI Finder, Admin, or Auth */}
      {drawer && (
        <div className="dd-overlay" onClick={() => setDrawer(null)}>
          <div className="dd-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="dd-drawer-header">
              <strong>
                {drawer === 'cart' && 'Your Shopping Bag & Orders'}
                {drawer === 'ai' && 'DailyDrop Smart Finder'}
                {drawer === 'admin' && 'Store Admin Console'}
                {drawer === 'auth' && (isRegisterMode ? 'Create DailyDrop Account' : 'Sign In to DailyDrop')}
              </strong>
              <button className="ghost" onClick={() => setDrawer(null)}>
                ✕ Close
              </button>
            </div>

            {drawer === 'cart' && <CartCheckoutPanel />}
            {drawer === 'ai' && <AiFinderPanel />}
            {drawer === 'admin' && (
              <AdminPanel products={products} onRefreshCatalog={loadCatalog} />
            )}

            {drawer === 'auth' && (
              <form onSubmit={handleAuthSubmit} style={{ display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={!isRegisterMode ? '' : 'ghost'}
                    onClick={() => {
                      setIsRegisterMode(false);
                      setAuthError('');
                    }}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    className={isRegisterMode ? '' : 'ghost'}
                    onClick={() => {
                      setIsRegisterMode(true);
                      setAuthError('');
                    }}
                  >
                    Create Account
                  </button>
                </div>

                {!isRegisterMode && (
                  <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.88rem' }}>
                    Demo accounts: <code>customer1@dailydrop.ph</code> or{' '}
                    <code>admin@dailydrop.ph</code> (Password: <code>Password123!</code>).
                  </p>
                )}

                <input
                  type="email"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <input
                  type="password"
                  placeholder="Password (min 8 characters)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />
                {authError && <p style={{ color: '#fda4af', margin: 0 }}>{authError}</p>}
                <button type="submit">
                  {isRegisterMode ? 'Register & Sign In' : 'Sign In'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {toast && <div className="dd-toast">{toast}</div>}
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <StorefrontApp />
    </StoreProvider>
  );
}