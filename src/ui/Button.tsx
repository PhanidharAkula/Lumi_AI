import { forwardRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion, type HTMLMotionProps } from "framer-motion";
import { IconContext } from "@phosphor-icons/react";
import { spring } from "./motion";
import { Spinner } from "./Spinner";

type Variant = "primary" | "mark" | "soft" | "quiet" | "danger";
type Size = "sm" | "md" | "lg";

const BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold whitespace-nowrap select-none transition-colors duration-100";

/* One job per variant:
   primary - the main action of a view (ink)
   mark    - the one thing to do right now: start studying (highlighter)
   soft    - secondary actions
   quiet   - tertiary actions, toolbar and inline actions
   danger  - confirming something destructive */
/* `--soft` and `--hover` come from the surface the button sits on (see the
   surface rules in index.css), so soft and quiet buttons stay visible on wash
   screens as well as on paper. */
const VARIANT: Record<Variant, string> = {
  primary:
    "bg-ink text-paper hover:bg-ink-soft active:bg-ink-soft disabled:bg-(--soft) disabled:text-faint",
  mark: "bg-marker text-on-marker hover:bg-marker-deep disabled:bg-(--soft) disabled:text-faint",
  soft: "bg-(--soft) text-ink hover:bg-rule active:bg-rule disabled:text-faint disabled:hover:bg-(--soft)",
  quiet:
    "text-ink hover:bg-(--hover) active:bg-(--hover) disabled:text-faint disabled:hover:bg-transparent",
  danger:
    "bg-red text-paper hover:bg-red-deep disabled:bg-(--soft) disabled:text-faint",
};

/* An icon beside a button's words is drawn in the heavy cut, to sit level
   with them: the words are semibold, and a hairline icon next to them looked
   like it belonged to another button. An icon that names its own weight
   keeps it. */
const BESIDE_WORDS = { weight: "bold" } as const;

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-caption pointer-coarse:h-10",
  md: "h-10 px-4 text-body pointer-coarse:h-11",
  lg: "h-12 px-6 text-lead",
};

interface OwnProps {
  variant?: Variant;
  size?: Size;
  /** Leading icon. Replaced by a spinner while `loading`. */
  icon?: ReactNode;
  loading?: boolean;
  /** Stretch to the container's width. */
  full?: boolean;
  /** Render as a router link instead of a button. */
  to?: string;
  state?: unknown;
  replace?: boolean;
  children?: ReactNode;
}

export type ButtonProps = OwnProps &
  Omit<HTMLMotionProps<"button">, "children" | keyof OwnProps>;

const MotionLink = motion.create(Link);

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      icon,
      loading = false,
      full = false,
      to,
      state,
      replace,
      className = "",
      children,
      disabled,
      type = "button",
      ...rest
    },
    ref
  ) {
    const cls = `${BASE} ${VARIANT[variant]} ${SIZE[size]} ${
      full ? "w-full" : ""
    } ${className}`;
    const content = (
      <>
        {loading ? (
          <Spinner size={size === "lg" ? 18 : 16} />
        ) : (
          icon && (
            <IconContext.Provider value={BESIDE_WORDS}>
              {icon}
            </IconContext.Provider>
          )
        )}
        {children}
      </>
    );

    if (to !== undefined && !disabled) {
      return (
        <MotionLink
          to={to}
          state={state}
          replace={replace}
          className={cls}
          whileTap={{ scale: 0.97 }}
          transition={spring.snap}
          aria-label={rest["aria-label"]}
        >
          {content}
        </MotionLink>
      );
    }

    return (
      <motion.button
        ref={ref}
        type={type}
        className={cls}
        disabled={disabled || loading}
        whileTap={disabled || loading ? undefined : { scale: 0.97 }}
        transition={spring.snap}
        {...rest}
      >
        {content}
      </motion.button>
    );
  }
);

interface IconButtonProps extends Omit<
  HTMLMotionProps<"button">,
  "children" | "aria-label"
> {
  /** Accessible name. It is not shown: a plus, an arrow, a bin and a cross
   *  say what they do, and a label popping up beside each was noise. */
  label: string;
  children: ReactNode;
  /** `ink` for icon buttons that are the primary action (send, play). */
  tone?: "quiet" | "soft" | "ink" | "danger";
  size?: "sm" | "md" | "lg";
}

const ICON_TONE = {
  quiet: "text-pencil hover:bg-(--hover) active:bg-(--hover) hover:text-ink",
  soft: "bg-(--soft) text-ink hover:bg-rule active:bg-rule",
  ink: "bg-ink text-paper hover:bg-ink-soft active:bg-ink-soft disabled:bg-(--soft) disabled:text-faint",
  danger: "text-pencil hover:bg-red-wash active:bg-red-wash hover:text-red",
};

const ICON_SIZE = {
  sm: "size-8 pointer-coarse:size-10",
  md: "size-10 pointer-coarse:size-11",
  lg: "size-12",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      label,
      children,
      tone = "quiet",
      size = "md",
      className = "",
      type = "button",
      disabled,
      ...rest
    },
    ref
  ) {
    return (
      <motion.button
        ref={ref}
        type={type}
        aria-label={label}
        disabled={disabled}
        className={`inline-flex shrink-0 items-center justify-center rounded-control transition-colors duration-100 disabled:text-faint ${ICON_TONE[tone]} ${ICON_SIZE[size]} ${className}`}
        whileTap={disabled ? undefined : { scale: 0.94 }}
        transition={spring.snap}
        {...rest}
      >
        {children}
      </motion.button>
    );
  }
);
