import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../src/context/AuthContext.jsx';
import AuthPage from '../src/pages/AuthPage.jsx';
import { authApi } from '../src/services/api.js';

vi.mock('../src/context/AuthContext.jsx', () => ({ useAuth: vi.fn() }));
vi.mock('../src/services/api.js', () => ({ authApi: { login: vi.fn(), register: vi.fn() } }));

const saveSession = vi.fn();

function renderPage(mode, entry = '/login') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<AuthPage mode={mode} />} />
        <Route path="/register" element={<AuthPage mode={mode} />} />
        <Route path="/businesses" element={<p>Businesses page</p>} />
        <Route path="/owner" element={<p>Owner dashboard</p>} />
        <Route path="/admin" element={<p>Admin dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function fillLogin(user) {
  await user.type(screen.getByLabelText('Email'), 'asha@example.com');
  await user.type(screen.getByLabelText('Password'), 'Password123');
}

beforeEach(() => {
  useAuth.mockReturnValue({ saveSession });
  saveSession.mockReset();
});

describe('AuthPage - login mode', () => {
  it('shows the login form without name or role fields', () => {
    renderPage('login');
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('I am a')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create one' })).toHaveAttribute('href', '/register');
  });

  it('logs in a customer, saves the session and goes to /businesses', async () => {
    const user = userEvent.setup();
    const session = { token: 't', user: { role: 'customer' } };
    authApi.login.mockResolvedValue(session);
    renderPage('login');
    await fillLogin(user);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(authApi.login).toHaveBeenCalledWith({ email: 'asha@example.com', password: 'Password123' });
    expect(saveSession).toHaveBeenCalledWith(session);
    expect(await screen.findByText('Businesses page')).toBeInTheDocument();
  });

  it.each([
    ['businessOwner', 'Owner dashboard'],
    ['admin', 'Admin dashboard'],
  ])('sends a %s to their dashboard', async (role, heading) => {
    const user = userEvent.setup();
    authApi.login.mockResolvedValue({ token: 't', user: { role } });
    renderPage('login');
    await fillLogin(user);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText(heading)).toBeInTheDocument();
  });

  it('shows the server error message in an alert and stays on the page', async () => {
    const user = userEvent.setup();
    authApi.login.mockRejectedValue(new Error('Invalid email or password.'));
    renderPage('login');
    await fillLogin(user);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
    expect(saveSession).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('disables the button and shows "Please wait…" while the request is pending', async () => {
    const user = userEvent.setup();
    let resolve;
    authApi.login.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPage('login');
    await fillLogin(user);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled();
    resolve({ token: 't', user: { role: 'customer' } });
    await waitFor(() => expect(screen.getByText('Businesses page')).toBeInTheDocument());
  });
});

describe('AuthPage - register mode', () => {
  it('shows name and role fields and defaults the role to Customer', () => {
    renderPage('register', '/register');
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('I am a')).toHaveValue('customer');
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
  });

  it('submits name, email, password and the chosen role', async () => {
    const user = userEvent.setup();
    authApi.register.mockResolvedValue({ token: 't', user: { role: 'businessOwner' } });
    renderPage('register', '/register');
    await user.type(screen.getByLabelText('Name'), 'Asha Rao');
    await fillLogin(user);
    await user.selectOptions(screen.getByLabelText('I am a'), 'businessOwner');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(authApi.register).toHaveBeenCalledWith({
      name: 'Asha Rao', email: 'asha@example.com', password: 'Password123', role: 'businessOwner',
    });
    expect(await screen.findByText('Owner dashboard')).toBeInTheDocument();
  });

  // jsdom does not enforce minLength on submit, so we check the field declares its rules.
  it('declares validation rules: name, email and password required, password at least 8 characters', () => {
    renderPage('register', '/register');
    expect(screen.getByLabelText('Name')).toBeRequired();
    expect(screen.getByLabelText('Email')).toBeRequired();
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText('Password')).toBeRequired();
    expect(screen.getByLabelText('Password')).toHaveAttribute('minlength', '8');
  });
});
