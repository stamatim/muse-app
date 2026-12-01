import { Button as BaseButton } from "@base-ui/react/button"
import type { ComponentProps, ReactNode } from "react"

const variants = {
  primary: "bg-inverted-solid text-on-inverted hover:bg-inverted-solid-hover",
  secondary: "bg-component text-fg-primary hover:bg-component-hover",
  ghost: "text-fg-secondary hover:bg-component-hover hover:text-fg-primary",
}

const sizes = {
  sm: "h-(--control-sm) rounded-md px-2 text-body-sm",
  md: "h-(--control-md) rounded-lg px-3 text-body",
}

export const buttonClass = (variant: keyof typeof variants, size: keyof typeof sizes) =>
  `inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap transition-[background-color,color,transform] duration-(--duration-fast) ease-(--ease-out) active:scale-[0.97] motion-reduce:active:scale-100 disabled:bg-component disabled:text-fg-disabled disabled:active:scale-100 ${sizes[size]} ${variants[variant]}`

export const Button = ({
  variant = "secondary",
  size = "md",
  ...props
}: Omit<ComponentProps<typeof BaseButton>, "className"> & {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
}) => <BaseButton className={buttonClass(variant, size)} {...props} />

export const inputClass =
  "h-(--control-sm) min-w-0 rounded-md bg-card px-2 text-fg-primary shadow-[inset_0_0_0_1px_var(--border-control)] placeholder:text-fg-tertiary focus-visible:-outline-offset-1"

export const Kbd = ({ children }: { children: string }) => (
  <kbd className="rounded-sm px-1 font-mono text-[11px] leading-4 opacity-72 shadow-[inset_0_0_0_1px_currentColor]">
    {children}
  </kbd>
)

export const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h2 className="font-mono text-[11px] leading-4 font-medium tracking-[0.04em] text-fg-tertiary uppercase">
    {children}
  </h2>
)

const tones = {
  neutral: "bg-component text-fg-secondary",
  warning: "bg-warning-subtle font-medium text-warning-fg",
  danger: "bg-danger-subtle font-medium text-danger-fg",
}

export const Badge = ({ tone = "neutral", children }: { tone?: keyof typeof tones; children: string }) => (
  <span className={`rounded-sm px-1.5 text-caption leading-[22px] whitespace-nowrap ${tones[tone]}`}>{children}</span>
)
