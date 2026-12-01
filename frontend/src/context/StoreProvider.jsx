import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { StoreContext } from './StoreContext';

export function StoreProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('dd_token') || '');
    useEffect(() => {
    function handleAuthRefreshed() {
      setToken(localStorage.getItem('dd_token') || '');
      try {
        setUser(JSON.parse(localStorage.getItem('dd_user') || 'null'));
      } catch {
        setUser(null);
      }
    }

    function handleAuthExpired() {
      logout();
    }

    window.addEventListener('dd:auth-refreshed', handleAuthRefreshed);
    window.addEventListener('dd:auth-expired', handleAuthExpired);

    return () => {
      window.removeEventListener('dd:auth-refreshed', handleAuthRefreshed);
      window.removeEventListener('dd:auth-expired', handleAuthExpired);
    };
  }, []);
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('dd_user') || 'null');
    } catch {
      return null;
    }
  });
  const [cart, setCart] = useState({ items: [], subtotal: 0, bundleDiscount: 0, estimatedTotal: 0 });

  const refreshCart = useCallback(
    async (activeToken = token) => {
      if (!activeToken) {
        setCart({ items: [], subtotal: 0, bundleDiscount: 0, estimatedTotal: 0 });
        return;
      }
      try {
        const res = await apiRequest('/cart', { token: activeToken });
        setCart(res.data);
      } catch {
        setCart({ items: [], subtotal: 0, bundleDiscount: 0, estimatedTotal: 0 });
      }
    },
    [token]
  );

  useEffect(() => {
    let active = true;

    async function loadCart() {
      if (!token) return;
      try {
        const res = await apiRequest('/cart', { token });
        if (active) setCart(res.data);
      } catch {
        if (active) {
          setCart({ items: [], subtotal: 0, bundleDiscount: 0, estimatedTotal: 0 });
        }
      }
    }

    void loadCart();
    return () => {
      active = false;
    };
  }, [token]);

  function saveAuth(nextToken, nextUser, nextRefreshToken) {
  setToken(nextToken);
  setUser(nextUser);

  localStorage.setItem('dd_token', nextToken);
  localStorage.setItem('dd_refresh_token', nextRefreshToken);
  localStorage.setItem('dd_user', JSON.stringify(nextUser));
}

  function logout() {
    setToken('');
    setUser(null);
    setCart({ items: [], subtotal: 0, bundleDiscount: 0, estimatedTotal: 0 });
    localStorage.removeItem('dd_token');
    localStorage.removeItem('dd_user');
    localStorage.removeItem('dd_refresh_token');

  }

  async function addToCart(productId, quantity = 1) {
    const res = await apiRequest('/cart/items', {
      method: 'POST',
      token,
      body: { productId, quantity },
    });
    setCart(res.data);
  }

  async function removeFromCart(productId) {
    const res = await apiRequest(`/cart/items/${productId}`, {
      method: 'DELETE',
      token,
    });
    setCart(res.data);
  }

  return (
    <StoreContext.Provider
      value={{
        token,
        user,
        cart,
        saveAuth,
        logout,
        refreshCart,
        addToCart,
        removeFromCart,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}