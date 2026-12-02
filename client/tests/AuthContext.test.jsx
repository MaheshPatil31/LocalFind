import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext.jsx';
import { authApi } from '../src/services/api.js';

vi.mock('../src/services/api.js', () => ({ authApi: { me: vi.fn() } }));

const TOKEN_KEY = 'localfind.authToken';

function Probe() {
  const { user, loading, isAuthenticated, saveSession, logout } = useAuth();
  return (
    <div>
      <p data-testid="loading">{String(loading)}</p>
      <p data-testid="auth">{String(isAuthenticated)}</p>
      <p data-testid="name">{user?.name ?? 'nobody'}</p>
      <button onClick={() => saveSession({ token: 'new-token', user: { name: 'Asha', role: 'customer' } })}>login</button>
      <button onClick={logout}>logout</button>
    </div>
  );
}

const renderProbe = () => render(<AuthProvider><Probe /></AuthProvider>);

describe('AuthProvider', () => {
  it('starts logged out and not loading when there is no stored token', () => {
    renderProbe();
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(authApi.me).not.toHaveBeenCalled();
  });

  it('restores the user from a stored token by calling /auth/me', async () => {
    localStorage.setItem(TOKEN_KEY, 'stored-token');
    authApi.me.mockResolvedValue({ user: { name: 'Ravi', role: 'customer' } });
    renderProbe();
    expect(screen.getByTestId('loading')).toHaveTextContent('true');
    await waitFor(() => expect(screen.getByTestId('name')).toHaveTextContent('Ravi'));
    expect(authApi.me).toHaveBeenCalledWith('stored-token');
    expect(screen.getByTestId('auth')).toHaveTextContent('true');
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
  });

  it('clears an invalid stored token and stays logged out', async () => {
    localStorage.setItem(TOKEN_KEY, 'expired-token');
    authApi.me.mockRejectedValue(new Error('Invalid or expired authentication token.'));
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
  });

  it('saveSession stores the token and sets the user; logout removes both', async () => {
    const user = userEvent.setup();
    authApi.me.mockResolvedValue({ user: { name: 'Asha', role: 'customer' } });
    renderProbe();
    await user.click(screen.getByRole('button', { name: 'login' }));
    expect(localStorage.getItem(TOKEN_KEY)).toBe('new-token');
    expect(screen.getByTestId('name')).toHaveTextContent('Asha');
    await user.click(screen.getByRole('button', { name: 'logout' }));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(screen.getByTestId('name')).toHaveTextContent('nobody');
  });
});

describe('useAuth', () => {
  it('throws a helpful error when used outside AuthProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React logs the error; keep output clean
    expect(() => render(<Probe />)).toThrow('useAuth must be used within AuthProvider.');
  });
});
