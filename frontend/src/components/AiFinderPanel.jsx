
import { useState } from 'react';
import { apiRequest } from '../api/client';
import { useStore } from '../context/useStore';

const SUGGESTIONS = [
  'Find me a gift under ₱1,000',
  'Recommend a cool desk setup',
  'Show me limited drop products',
  'Find affordable everyday essentials',
];

const FALLBACK_IMAGE =
  'https://placehold.co/600x400/191e2c/f5f7fb?text=DailyDrop';

export default function AiFinderPanel() {
  const { user, addToCart } = useStore();

  const [query, setQuery] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState(null);

  async function handleAsk(e, selectedQuery = query) {
    e?.preventDefault();

    if (!selectedQuery.trim()) return;

    setQuery(selectedQuery);
    setError('');
    setResult(null);
    setLoading(true);

    try {
      const res = await apiRequest('/ai/discover', {
        method: 'POST',
        body: {
          query: selectedQuery.trim(),
          maxBudget: maxBudget ? Number(maxBudget) : null,
        },
      });

      setResult(res.data);
    } catch (err) {
      setError(err.message || 'Unable to contact the AI Finder.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAddToCart(product) {
    if (!user || !product?.id) return;

    setAddingId(product.id);

    try {
      await addToCart(product.id, 1);
    } catch (err) {
      setError(err.message || 'Unable to add this product.');
    } finally {
      setAddingId(null);
    }
  }

  function resetFinder() {
    setQuery('');
    setMaxBudget('');
    setResult(null);
    setError('');
  }

  return (
    <section className="ai-finder">
      <div className="ai-finder-heading">
        <span className="ai-finder-icon">✦</span>
        <div>
          <span className="ai-finder-label">Ask Shopping Assistant</span>
          <h2>Find Your Perfect Drop</h2>
          <p>
            Tell us what you're looking for, and we'll find matching
            products from our available store.
          </p>
        </div>
      </div>

      <form className="ai-finder-form" onSubmit={handleAsk}>
        <label htmlFor="ai-query">What are you looking for?</label>

        <textarea
          id="ai-query"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Example: Find me a cool gift for a friend under ₱1,000..."
          maxLength={300}
          required
          rows={3}
          disabled={loading}
        />

        <div className="ai-finder-controls">
          <div className="ai-budget">
            <label htmlFor="ai-budget">Maximum budget (₱)</label>
            <input
              id="ai-budget"
              type="number"
              min="1"
              step="1"
              placeholder="No limit"
              value={maxBudget}
              onChange={(e) => setMaxBudget(e.target.value)}
              disabled={loading}
            />
          </div>

          <button type="submit" disabled={loading || !query.trim()}>
            {loading ? 'Finding Products...' : '✦ Find My Products'}
          </button>
        </div>
      </form>

      <div className="ai-suggestions">
        <span>ASK FOR</span>
        <div>
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="ai-suggestion"
              disabled={loading}
              onClick={() => handleAsk(null, suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="ai-state">
          <div className="ai-loader" />
          <strong>Finding your perfect products...</strong>
          <p>Checking available DailyDrop inventory.</p>
        </div>
      )}

      {error && (
        <div className="ai-error" role="alert">
          {error}
        </div>
      )}

      {result && !loading && (
        <div className="ai-results">
          <div className="ai-results-heading">
            <div>
              <span className="ai-finder-label">
                {result.aiAssisted ? '✦ AI RECOMMENDATIONS' : 'CATALOG MATCHES'}
              </span>
              <h3>Your Recommended Products</h3>
            </div>

            <button
              type="button"
              className="ai-reset"
              onClick={resetFinder}
            >
              New Search
            </button>
          </div>

          <p className="ai-summary">{result.summary}</p>

          {result.recommendations?.length > 0 ? (
            <div className="ai-product-grid">
              {result.recommendations.map((rec) => {
                const product = rec.product;

                return (
                  <article className="ai-product-card" key={rec.productId}>
                    <div className="ai-product-image">
                      <img
                        src={product.image_url || FALLBACK_IMAGE}
                        alt={product.name}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = FALLBACK_IMAGE;
                        }}
                      />

                      {product.is_drop && (
                        <span className="ai-drop-badge">LIMITED DROP</span>
                      )}
                    </div>

                    <div className="ai-product-details">
                      <h4>{product.name}</h4>

                      <strong className="ai-product-price">
                        ₱{Number(product.price).toLocaleString('en-PH', {
                          minimumFractionDigits: 2,
                        })}
                      </strong>

                      <span className="ai-stock">
                        {product.stock > 0
                          ? `${product.stock} available`
                          : 'Sold Out'}
                      </span>

                      <p>{rec.reason}</p>

                      {user ? (
                        <button
                          type="button"
                          className="ai-add-button"
                          disabled={
                            product.stock <= 0 || addingId === product.id
                          }
                          onClick={() => handleAddToCart(product)}
                        >
                          {addingId === product.id
                            ? 'Adding...'
                            : 'Add to Bag'}
                        </button>
                      ) : (
                        <p className="ai-login-hint">
                          Sign in to add this product to your bag.
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="ai-empty">
              No matching products found. Try another search or a higher budget.
            </p>
          )}
        </div>
      )}
    </section>
  );
}


