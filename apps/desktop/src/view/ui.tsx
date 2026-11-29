import { Button as BaseButton } from "@base-ui/react/button"
import type { ComponentProps } from "react"

const variants = {
  primary: "bg-inverted-solid text-on-inverted hover:bg-inverted-solid-hover",
  secondary: "bg-component text-fg-primary hover:bg-component-hover",
  ghost: "text-fg-secondary hover:bg-component-hover hover:text-fg-primary",
}

const sizes = {
  sm: "h-(--control-sm) rounded-md px-2 text-body-sm",
  md: "h-(--control-md) rounded-lg px-3 text-body",
}

export const Button = ({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: Omit<ComponentProps<typeof BaseButton>, "className"> & {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  className?: string
}) => (
  <BaseButton
    className={`inline-flex items-center justify-center font-medium whitespace-nowrap transition-[background-color,color,transform] duration-(--duration-fast) ease-(--ease-out) active:scale-[0.97] disabled:bg-component disabled:text-fg-disabled disabled:active:scale-100 ${sizes[size]} ${variants[variant]} ${className}`}
    {...props}
  />
)

export const Badge = ({ tone = "neutral", children }: { tone?: "neutral" | "danger"; children: string }) => (
  <span
    className={`rounded-sm px-1.5 text-caption leading-[22px] ${
      tone === "danger" ? "bg-danger-subtle font-medium text-danger-fg" : "bg-component text-fg-secondary"
    }`}
  >
    {children}
  </span>
)
