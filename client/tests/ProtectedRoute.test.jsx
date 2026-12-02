import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ProtectedRoute from '../src/components/ProtectedRoute.jsx';
import { useAuth } from '../src/context/AuthContext.jsx';

// Replace the real auth hook so each test can decide who is "logged in".
vi.mock('../src/context/AuthContext.jsx', () => ({ useAuth: vi.fn() }));

function renderAt(path, roles) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<p>Login page</p>} />
        <Route path="/" element={<p>Home page</p>} />
        <Route path="/secret" element={<ProtectedRoute roles={roles}><p>Secret content</p></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProtectedRoute', () => {
  it('shows a status message while the session is being checked', () => {
    useAuth.mockReturnValue({ user: null, loading: true });
    renderAt('/secret');
    expect(screen.getByText('Checking your session…')).toBeInTheDocument();
    expect(screen.queryByText('Secret content')).not.toBeInTheDocument();
  });

  it('redirects anonymous visitors to the login page', () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    renderAt('/secret');
    expect(screen.getByText('Login page')).toBeInTheDocument();
    expect(screen.queryByText('Secret content')).not.toBeInTheDocument();
  });

  it('shows the content to any logged-in user when no roles are required', () => {
    useAuth.mockReturnValue({ user: { role: 'customer' }, loading: false });
    renderAt('/secret');
    expect(screen.getByText('Secret content')).toBeInTheDocument();
  });

  it('shows the content when the user has an allowed role', () => {
    useAuth.mockReturnValue({ user: { role: 'admin' }, loading: false });
    renderAt('/secret', ['admin']);
    expect(screen.getByText('Secret content')).toBeInTheDocument();
  });

  it('sends a logged-in user with the wrong role to the home page', () => {
    useAuth.mockReturnValue({ user: { role: 'customer' }, loading: false });
    renderAt('/secret', ['admin', 'businessOwner']);
    expect(screen.getByText('Home page')).toBeInTheDocument();
    expect(screen.queryByText('Secret content')).not.toBeInTheDocument();
  });
});
