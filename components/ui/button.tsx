import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// De-generified (DESIGN.md "Components"): named transitions only, so focus rings appear at once; a
// 0.96 press that eases (Tailwind's scale-* sets `scale`, so it is named in the list) and never
// fires when disabled; solid hover steps instead of translucent fills; 44px targets.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent font-sans text-[15px] font-medium whitespace-nowrap select-none transition-[background-color,color,scale] duration-(--dur-press) ease-(--ease-out) outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-safe:not-disabled:not-data-disabled:active:scale-[0.96] disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline: "border-input bg-background text-foreground hover:bg-hover",
        ghost: "text-foreground hover:bg-hover",
        link: "text-link underline underline-offset-[3px] decoration-1",
      },
      size: {
        default: "h-11 px-4",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({ className, variant = "default", size = "default", ...props }: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
}

export { Button, buttonVariants }
