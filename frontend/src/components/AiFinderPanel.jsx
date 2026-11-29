import { useState } from 'react';
import { apiRequest } from '../api/client';
import { useStore } from '../context/useStore';

export default function AiFinderPanel() {
  const { user, addToCart } = useStore();
  const [query, setQuery] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleAsk(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/ai/discover', {
        method: 'POST',
        body: {
          query,
          maxBudget: maxBudget ? Number(maxBudget) : null,
        },
      });
      setResult(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section style={{ border: '1px solid #ddd', padding: 16, borderRadius: 8, marginBottom: 24 }}>
      <h2>DailyDrop Smart Finder</h2>
      <p style={{ fontSize: 13, color: '#555' }}>
        AI-assisted recommendations grounded in live catalog stock and prices.
      </p>

      <form onSubmit={handleAsk} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <input
          type="text"
          placeholder="e.g. desk setup or everyday carry under 1500"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          required
          style={{ flex: 2, minWidth: 220, padding: 8 }}
        />
        <input
          type="number"
          placeholder="Max budget (₱)"
          value={maxBudget}
          onChange={(e) => setMaxBudget(e.target.value)}
          style={{ width: 140, padding: 8 }}
        />
        <button type="submit" disabled={loading} style={{ padding: '8px 14px' }}>
          {loading ? 'Searching...' : 'Ask Finder'}
        </button>
      </form>

      {error && <p style={{ color: 'crimson' }}>{error}</p>}

      {result && (
        <div>
          <p>
            <strong>{result.aiAssisted ? 'AI-Assisted Result:' : 'Catalog Fallback:'}</strong> {result.summary}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
            {result.recommendations.map((rec) => (
              <div key={rec.productId} style={{ border: '1px solid #eee', padding: 10, borderRadius: 6 }}>
                <strong>{rec.product.name}</strong>
                <div>₱{Number(rec.product.price).toFixed(2)} • Stock: {rec.product.stock}</div>
                <p style={{ fontSize: 13 }}>{rec.reason}</p>
                {user && rec.product.stock > 0 && (
                  <button onClick={() => addToCart(rec.product.id, 1)}>Add to Cart</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}