import './App.css';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api/client';
import { StoreProvider } from './context/StoreProvider';
import { useStore } from './context/useStore';
import InstallAppPrompt from './components/InstallAppPrompt';

const AiFinderPanel = lazy(() => import('./components/AiFinderPanel'));
const CartCheckoutPanel = lazy(() => import('./components/CartCheckoutPanel'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const CheckoutReceipt = lazy(() => import('./components/CheckoutReceipt'));

const FALLBACK_IMAGE = 'https://placehold.co/600x400/191e2c/f5f7fb?text=DailyDrop';

function StorefrontApp() {
  const { user, cart, logout, saveAuth, addToCart } = useStore();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [category, setCategory] = useState('');
  const [dropOnly, setDropOnly] = useState(false);
  const [sort, setSort] = useState('newest');


  const [drawer, setDrawer] = useState(null);
  const [isRegisterMode, setIsRegisterMode] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [toast, setToast] = useState('');

  const [checkoutOutcome, setCheckoutOutcome] = useState(() => {
    const path = window.location.pathname;
    if (path.includes('/checkout/success')) return 'success';
    if (path.includes('/checkout/failed')) return 'failed';
    if (path.includes('/checkout/cancelled')) return 'cancelled';
    return null;
  });

  function handleViewReceipt(orderId) {
    const receiptUrl = new URL('/checkout/success', window.location.origin);
    receiptUrl.searchParams.set('orderId', orderId);
    window.history.pushState({}, '', `${receiptUrl.pathname}${receiptUrl.search}`);
    setCheckoutOutcome('success');
    setDrawer(null);
  }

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
  setAuthLoading(true);

  try {
    const endpoint = isRegisterMode ? '/auth/register' : '/auth/login';

    const res = await apiRequest(endpoint, {
      method: 'POST',
      body: { email: email.trim(), password },
    });

    saveAuth(res.data.token, res.data.user, res.data.refreshToken);
    setDrawer(null);
    setPassword('');
    setShowPassword(false);

    showToast(
      isRegisterMode
        ? `Account created! Welcome, ${res.data.user.email}`
        : `Welcome back, ${res.data.user.email}`
    );
  } catch (err) {
    setAuthError(err.message || 'Something went wrong. Please try again.');
  } finally {
    setAuthLoading(false);
  }
}

async function handleQuickAdd(product) {
  if (!user) {
    setAuthError('');
    setEmail('');
    setPassword('');
    setIsRegisterMode(false);
    setDrawer('auth');
    return;
  }

  try {
    await addToCart(product.id, 1);
    showToast(`Added "${product.name}" to your cart`);
  } catch (err) {
    showToast(err.message || 'Failed to add product to cart');
  }
}

  const totalUnits = (cart?.items || []).reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div>
      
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
            <span className="dd-logo-badge"></span>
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
              Finder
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
                setEmail('');
                setPassword('');
                setIsRegisterMode(false);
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
        {checkoutOutcome === 'success' ? (
          <Suspense fallback={<div className="dd-lazy-fallback" role="status">Loading receipt…</div>}>
            <CheckoutReceipt
              orderId={new URLSearchParams(window.location.search).get('orderId')}
              onViewOrders={() => setDrawer('cart')}
              onContinueShopping={() => {
                window.history.replaceState({}, '', '/');
                setCheckoutOutcome(null);
              }}
              onSignIn={() => {
                setAuthError('');
                setIsRegisterMode(false);
                setDrawer('auth');
              }}
            />
          </Suspense>
        ) : checkoutOutcome ? (
          <div
            style={{
              padding: '16px 20px',
              borderRadius: 12,
              marginBottom: 20,
              border: '1px solid var(--border)',
              background: 'rgba(239, 68, 68, 0.14)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>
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
        ) : null}

        {/* Hero Drop Banner */}
        <section className="dd-hero">
          <div>
            <span className="dd-hero-eyebrow">WEEKLY LIMITED DROP • LIVE NOW</span>
            <h1>Curated Gear &amp; Small-Batch Drops</h1>
            <p>
              
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button onClick={() => setDropOnly((prev) => !prev)}>
                {dropOnly ? 'Showing Limited Drops' : 'Shop Limited Drops'}
              </button>
              <button className="ghost" onClick={() => setDrawer('ai')}>
                Ask Shopping Assistant
              </button>
            </div>
          </div>
        </section>

        {}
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
          {products.map((p, index) => (
            <article
  key={p.id}
  className="dd-product-card"
  onClick={() => setSelectedProduct(p)}
  role="button"
  tabIndex={0}
  onKeyDown={(e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedProduct(p);
    }
  }}
>
              <div className="dd-product-media">
                <img
                  src={p.image_url || FALLBACK_IMAGE}
                  alt={p.name}
                  loading={index < 3 ? 'eager' : 'lazy'}
                  fetchPriority={index === 0 ? 'high' : undefined}
                  decoding="async"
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
                    onClick={(e) => {
                    e.stopPropagation();
                    handleQuickAdd(p);
                    }}
                  >
                    {p.stock <= 0 ? 'Sold Out' : user ? 'Add to Bag' : 'Sign In to Buy'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      
      </main>

      {/* Product Details Popup */}
      {selectedProduct && (
        <div
          className="dd-product-overlay"
          onClick={() => setSelectedProduct(null)}
        >
          <div
            className="dd-product-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="dd-product-close"
              onClick={() => setSelectedProduct(null)}
            >
              ✕
            </button>

            <div className="dd-product-detail-image">
              <img
                src={selectedProduct.image_url || FALLBACK_IMAGE}
                alt={selectedProduct.name}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = FALLBACK_IMAGE;
                }}
              />
            </div>

            <div className="dd-product-detail-info">
              <span className="dd-product-cat">
                {selectedProduct.category_name || 'Release'}
              </span>

              <h2>{selectedProduct.name}</h2>

              <p className="dd-product-detail-description">
                {selectedProduct.description || 'No description available.'}
              </p>

              <h3 className="dd-product-detail-price">
                ₱{Number(selectedProduct.price).toFixed(2)}
              </h3>

              <p>
                <strong>Availability:</strong>{' '}
                {selectedProduct.stock > 0
                  ? `${selectedProduct.stock} items in stock`
                  : 'Sold Out'}
              </p>

              {selectedProduct.is_drop && (
                <p>
                  <strong>Limited Drop:</strong>{' '}
                  Maximum {selectedProduct.max_per_order} per order
                </p>
              )}

              <button
                className="dd-product-detail-add"
                disabled={selectedProduct.stock <= 0}
                onClick={() => {
                  handleQuickAdd(selectedProduct);
                  setSelectedProduct(null);
                }}
              >
                {selectedProduct.stock <= 0
                  ? 'Sold Out'
                  : user
                    ? 'Add to Cart'
                    : 'Sign In to Buy'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Drawer for Cart, AI Finder, Admin, or Auth */}

      {drawer && (
        <div
          className={`dd-overlay ${drawer === 'admin' ? 'admin-console-overlay' : ''}`}
          onClick={() => setDrawer(null)}
        >
          <div
            className={`dd-drawer ${drawer === 'ai' ? 'ai-finder-drawer' : ''} ${drawer === 'admin' ? 'admin-console-drawer' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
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

            <Suspense fallback={<div className="dd-lazy-fallback" role="status">Loading…</div>}>
              {drawer === 'cart' && <CartCheckoutPanel onViewReceipt={handleViewReceipt} />}
              {drawer === 'ai' && <AiFinderPanel />}
              {drawer === 'admin' && (
                <AdminPanel products={products} onRefreshCatalog={loadCatalog} />
              )}
            </Suspense>

            
{drawer === 'auth' && (
  <div className="dd-auth">
    <div className="dd-auth-intro">
      <span className="dd-auth-logo">D</span>
      <p className="dd-auth-eyebrow">WELCOME TO DAILYDROP</p>
      <h2>{isRegisterMode ? 'Create your account.' : 'Welcome back.'}</h2>
      <p>
        {isRegisterMode
          ? 'Join DailyDrop and discover products picked just for you.'
          : 'Sign in to continue shopping and manage your orders.'}
      </p>
    </div>

    <div className="dd-auth-tabs">
      <button
        type="button"
        className={!isRegisterMode ? 'active' : ''}
        onClick={() => {
          setIsRegisterMode(false);
          setAuthError('');
        }}
      >
        Sign In
      </button>
      <button
        type="button"
        className={isRegisterMode ? 'active' : ''}
        onClick={() => {
          setIsRegisterMode(true);
          setAuthError('');
        }}
      >
        Create Account
      </button>
    </div>

    <form className="dd-auth-form" onSubmit={handleAuthSubmit}>
      <label htmlFor="dd-auth-email">Email address</label>
      <input
        id="dd-auth-email"
        type="email"
        placeholder="you@example.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
        required
      />

      <label htmlFor="dd-auth-password">Password</label>
      <div className="dd-auth-password">
        <input
          id="dd-auth-password"
          type={showPassword ? 'text' : 'password'}
          placeholder="At least 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={8}
          maxLength={128}
          autoComplete={isRegisterMode ? 'new-password' : 'current-password'}
          required
        />
        <button
          type="button"
          className="dd-auth-show"
          onClick={() => setShowPassword((prev) => !prev)}
        >
          {showPassword ? 'Hide' : 'Show'}
        </button>
      </div>

      {authError && (
        <p className="dd-auth-error" role="alert">{authError}</p>
      )}

      <button
        className="dd-auth-submit"
        type="submit"
        disabled={authLoading}
      >
        {authLoading ? (
          <><span className="dd-spinner" /> {isRegisterMode ? 'Creating account...' : 'Signing in...'}</>
        ) : (
          isRegisterMode ? 'Create My Account →' : 'Sign In →'
        )}
      </button>
    </form>

    <p className="dd-auth-footer">
      By continuing, you agree to shop responsibly with DailyDrop.
    </p>
  </div>
)}
          </div>
        </div>
      )}

      {toast && <div className="dd-toast">{toast}</div>}
      <InstallAppPrompt />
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