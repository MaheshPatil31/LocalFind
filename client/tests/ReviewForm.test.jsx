import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ReviewForm from '../src/components/business/ReviewForm.jsx';

const comment = 'Great service, very friendly staff.';

describe('ReviewForm', () => {
  it('shows five star buttons and keeps "Post review" disabled until a rating is chosen', () => {
    render(<ReviewForm onSubmit={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: /star/i })).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Post review' })).toBeDisabled();
  });

  it('enables submit after choosing a rating and highlights stars up to it', async () => {
    const user = userEvent.setup();
    render(<ReviewForm onSubmit={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: '3 stars' }));
    expect(screen.getByRole('button', { name: 'Post review' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '1 star' })).toHaveClass('star-selected');
    expect(screen.getByRole('button', { name: '3 stars' })).toHaveClass('star-selected');
    expect(screen.getByRole('button', { name: '4 stars' })).not.toHaveClass('star-selected');
  });

  it('calls onSubmit with the chosen rating and typed comment', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ReviewForm onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: '4 stars' }));
    await user.type(screen.getByLabelText('Your review'), comment);
    await user.click(screen.getByRole('button', { name: 'Post review' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ rating: 4, comment });
  });

  // jsdom (the fake browser used in tests) does not enforce minLength on submit, so we check
  // that the field DECLARES its rules. Real browser enforcement belongs in an end-to-end test.
  it('declares validation rules on the comment field (required, 10-1000 characters)', () => {
    render(<ReviewForm onSubmit={vi.fn()} />);
    const field = screen.getByLabelText('Your review');
    expect(field).toBeRequired();
    expect(field).toHaveAttribute('minlength', '10');
    expect(field).toHaveAttribute('maxlength', '1000');
  });

  it('pre-fills an existing review and labels the button "Update review"', () => {
    render(<ReviewForm review={{ rating: 2, comment }} onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('Your review')).toHaveValue(comment);
    expect(screen.getByRole('button', { name: 'Update review' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '2 stars' })).toHaveClass('star-selected');
  });

  it('disables the button and shows "Saving…" while submitting', () => {
    render(<ReviewForm review={{ rating: 5, comment }} onSubmit={vi.fn()} submitting />);
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  });
});
