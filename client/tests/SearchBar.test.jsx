import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import SearchBar from '../src/components/SearchBar.jsx';

describe('SearchBar', () => {
  it('renders an accessible search form with a labelled input and a button', () => {
    render(<SearchBar />);
    expect(screen.getByRole('search')).toBeInTheDocument();
    expect(screen.getByLabelText('Search LocalFind')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('What service are you looking for?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });

  it('starts empty and shows what the user types', async () => {
    const user = userEvent.setup();
    render(<SearchBar />);
    const input = screen.getByLabelText('Search LocalFind');
    expect(input).toHaveValue('');
    await user.type(input, 'plumber');
    expect(input).toHaveValue('plumber');
  });

  it('keeps the typed text after pressing Enter (the form does not reload the page)', async () => {
    const user = userEvent.setup();
    render(<SearchBar />);
    const input = screen.getByLabelText('Search LocalFind');
    await user.type(input, 'salon{Enter}');
    expect(input).toHaveValue('salon');
  });
});
