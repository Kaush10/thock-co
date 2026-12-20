import React from 'react';
import './hamburger-toggle.css';

interface HamburgerToggleProps {
  open: boolean;
  controls: string;
  onClick: () => void;
  color?: string;
}

export const HamburgerToggle = React.forwardRef<HTMLButtonElement, HamburgerToggleProps>(
  function HamburgerToggle({ open, controls, onClick, color }, ref) {
    return (
      <button
        ref={ref}
        className={`wrapper-menu${open ? ' open' : ''}`}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls={open ? controls : undefined}
        type="button"
        onClick={onClick}
        style={color ? { '--hamburger-color': color } as React.CSSProperties : {}}
      >
        <div className="line-menu half start"></div>
        <div className="line-menu"></div>
        <div className="line-menu half end"></div>
      </button>
    );
  },
);
