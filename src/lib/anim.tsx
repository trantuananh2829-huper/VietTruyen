// Shared Animate UI-style motion presets (engine: `motion` package —
// Motion for React, the engine Animate UI is built on).
// Rules followed throughout the app: springs + short ease-out tweens,
// exits quicker than entrances, transform/opacity only, interruptible,
// and every helper below respects prefers-reduced-motion.
import { Children, type CSSProperties, type ReactNode } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Transition,
  type Variants,
} from 'motion/react';

export { useReducedMotion };

/** Default spring: snappy but soft — the Animate UI feel. */
export const spring: Transition = { type: 'spring', stiffness: 400, damping: 30 };

/** Short ease-out tween for entrances. */
export const easeOutTween: Transition = { duration: 0.2, ease: 'easeOut' };

/** Exits are quicker than entrances. */
export const exitTween: Transition = { duration: 0.15, ease: 'easeIn' };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: easeOutTween },
};

export const fade: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.2, ease: 'easeOut' } },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.92 },
  show: { opacity: 1, scale: 1, transition: spring },
};

/** Parent for staggered children. Children use `fadeUp` (or pass their own). */
export const staggerContainer: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05 } },
};

/** Full-screen route transition: fade + 12px slide; exit is faster. */
export const screenVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.16, ease: 'easeOut' } },
  exit: { opacity: 0, y: -8, transition: exitTween },
};

/** Staggered container. Renders a plain div — pass the layout className. */
export function Stagger({
  children,
  className,
  stagger = 0.05,
  style,
  role,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
  style?: CSSProperties;
  role?: string;
}) {
  const reduced = useReducedMotion();
  // Cap the whole cascade at ~0.3s so long lists don't keep animating for seconds.
  const step = Math.min(stagger, 0.3 / Math.max(1, Children.count(children)));
  return (
    <motion.div
      className={className}
      style={style}
      role={role}
      variants={{
        hidden: {},
        show: { transition: { staggerChildren: reduced ? 0 : step } },
      }}
      initial={reduced ? false : 'hidden'}
      animate="show"
    >
      {children}
    </motion.div>
  );
}

type ItemAs = 'div' | 'button' | 'section' | 'span';

interface ItemProps {
  children: ReactNode;
  className?: string;
  /** Defaults to fadeUp; pass `fade` / `scaleIn` to vary. */
  variants?: Variants;
  as?: ItemAs;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  type?: 'button' | 'submit' | 'reset';
  role?: string;
  'aria-selected'?: boolean;
  disabled?: boolean;
  title?: string;
  style?: CSSProperties;
}

/**
 * Stagger child. Only carries variants — initial/animate come from the
 * nearest Stagger parent (variant propagation), so outside a Stagger it
 * renders normally with no animation.
 */
export function Item({
  children,
  className,
  variants = fadeUp,
  as = 'div',
  ...rest
}: ItemProps) {
  const Comp = motion[as] as unknown as React.ComponentType<Record<string, unknown>>;
  const props: Record<string, unknown> = { variants, className, ...rest };
  return <Comp {...props}>{children}</Comp>;
}

interface PressableProps {
  children: ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  title?: string;
  'aria-label'?: string;
  /** Hover scale; 1 disables the hover lift (wide bars). */
  hoverScale?: number;
  tapScale?: number;
}

/** Button with hover lift + tap press. Disabled under reduced motion. */
export function Pressable({
  children,
  className,
  onClick,
  type = 'button',
  disabled,
  title,
  'aria-label': ariaLabel,
  hoverScale = 1.02,
  tapScale = 0.96,
}: PressableProps) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type={type}
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      whileHover={reduced || disabled ? undefined : { scale: hoverScale }}
      whileTap={reduced || disabled ? undefined : { scale: tapScale }}
      transition={spring}
    >
      {children}
    </motion.button>
  );
}

interface SheetMotionProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  panelClassName?: string;
  /** Extra props for the panel, e.g. role="dialog" aria-modal. */
  panelProps?: { role?: string; 'aria-modal'?: boolean | 'true' | 'false' };
}

/**
 * Bottom sheet / drawer: backdrop fades, panel springs up from the bottom.
 * Owns its AnimatePresence, so callers just pass `open` — no early return.
 */
export function SheetMotion({
  open,
  onClose,
  children,
  panelClassName = 'sheet-panel',
  panelProps,
}: SheetMotionProps) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          onClick={onClose}
        >
          <motion.div
            className={panelClassName}
            {...panelProps}
            initial={reduced ? false : { y: '100%' }}
            animate={{ y: 0 }}
            exit={reduced ? undefined : { y: '100%' }}
            transition={spring}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}

/**
 * Toggle switch: native checkbox kept (hidden but focusable, so label click
 * and keyboard still work) + a motion knob that springs across the track.
 * Render inside the <label> in place of the old <input type="checkbox">.
 */
export function Switch({ checked, onChange, label }: SwitchProps) {
  const reduced = useReducedMotion();
  return (
    <>
      <input
        type="checkbox"
        className="anim-switch-input"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
      />
      <span className="anim-switch" data-on={checked ? '' : undefined} aria-hidden="true">
        <motion.span
          className="anim-switch-knob"
          animate={{ x: checked ? 16 : 0 }}
          transition={reduced ? { duration: 0 } : spring}
        />
      </span>
    </>
  );
}
