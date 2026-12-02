import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Modal } from './Modal';

describe('Modal', () => {
  it('renders nothing when closed', () => {
    render(
      <Modal isOpen={false} onClose={() => {}} title="Hidden">
        Content
      </Modal>
    );
    expect(screen.queryByText('Hidden')).toBeNull();
  });

  it('renders title and content when open', () => {
    render(
      <Modal isOpen onClose={() => {}} title="Visible">
        Content
      </Modal>
    );
    expect(screen.getByText('Visible')).toBeDefined();
    expect(screen.getByText('Content')).toBeDefined();
  });

  it('calls onClose when the backdrop is clicked', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal isOpen onClose={onClose} title="Visible">
        Content
      </Modal>
    );
    const backdrop = container.querySelector('.bg-black');
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('size', () => {
    const panelOf = () => screen.getByText('Visible').closest('div[class*="shadow-lg"]');

    it('applies max-w-7xl for size="report"', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible" size="report">
          Content
        </Modal>
      );
      expect(panelOf()?.className).toContain('max-w-7xl');
    });

    it('still applies max-w-4xl for size="xl"', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible" size="xl">
          Content
        </Modal>
      );
      expect(panelOf()?.className).toContain('max-w-4xl');
    });

    it.each([
      ['sm', 'max-w-md'],
      ['md', 'max-w-lg'],
      ['lg', 'max-w-2xl'],
    ] as const)('still applies %s -> %s', (size, expected) => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible" size={size}>
          Content
        </Modal>
      );
      expect(panelOf()?.className).toContain(expected);
    });

    it('defaults to md', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      expect(panelOf()?.className).toContain('max-w-lg');
    });

    it('keeps the height cap and internal scroll at size="report"', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible" size="report">
          Content
        </Modal>
      );
      expect(panelOf()?.className).toContain('max-h-[calc(100vh-4rem)]');
      expect(
        screen.getByText('Content').closest('div[class*="overflow-y-auto"]')?.className
      ).toContain('flex-1');
    });
  });

  describe('dismissal', () => {
    it('closes on Escape at size="report"', () => {
      const onClose = vi.fn();
      render(
        <Modal isOpen onClose={onClose} title="Visible" size="report">
          Content
        </Modal>
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('ignores other keys at size="report"', () => {
      const onClose = vi.fn();
      render(
        <Modal isOpen onClose={onClose} title="Visible" size="report">
          Content
        </Modal>
      );
      fireEvent.keyDown(document, { key: 'Enter' });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('does not listen for Escape while closed', () => {
      const onClose = vi.fn();
      render(
        <Modal isOpen={false} onClose={onClose} title="Visible" size="report">
          Content
        </Modal>
      );
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('closes on backdrop click at size="report"', () => {
      const onClose = vi.fn();
      const { container } = render(
        <Modal isOpen onClose={onClose} title="Visible" size="report">
          Content
        </Modal>
      );
      fireEvent.click(container.querySelector('.bg-black')!);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('U1.6 — motion', () => {
    it('animates the backdrop with a fade-in', () => {
      const { container } = render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      expect(container.querySelector('.bg-black')?.className).toContain('animate-fade-in');
    });

    it('animates the panel with a pop-in', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      expect(screen.getByText('Visible').closest('div[class*="animate-pop-in"]')).not.toBeNull();
    });
  });

  describe('U1.3 — elevation', () => {
    it('keeps a shadow on the floating panel', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      expect(screen.getByText('Visible').closest('div[class*="shadow-lg"]')).not.toBeNull();
    });
  });

  describe('U4.4 — capped modal height', () => {
    it('caps the panel height and lets it shrink in a flex column', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      const panel = screen.getByText('Visible').closest('div[class*="shadow-lg"]');
      expect(panel?.className).toContain('max-h-[calc(100vh-4rem)]');
      expect(panel?.className).toContain('flex');
      expect(panel?.className).toContain('flex-col');
    });

    it('makes the content area scroll instead of overflowing the viewport', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      const content = screen.getByText('Content').closest('div[class*="overflow-y-auto"]');
      expect(content).not.toBeNull();
      expect(content?.className).toContain('flex-1');
    });

    it('keeps the header from shrinking when the content scrolls', () => {
      render(
        <Modal isOpen onClose={() => {}} title="Visible">
          Content
        </Modal>
      );
      const header = screen.getByText('Visible').closest('div[class*="border-b"]');
      expect(header?.className).toContain('flex-shrink-0');
    });
  });
});
