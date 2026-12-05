import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cn } from "cn"

// Restyled from shadcn's: the track is dusk-500 (3.7:1 on the wall), the range viridian, the thumb
// has a 44px hit area, and its focus ring appears at once (no transition on it).
function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  children,
  thumbLabel,
  getAriaValueText,
  ...props
}: SliderPrimitive.Root.Props & { thumbLabel?: string; getAriaValueText?: SliderPrimitive.Thumb.Props["getAriaValueText"] }) {
  const _values = Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min, max]

  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full", className)}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control className="relative flex h-11 w-full touch-none items-center select-none data-disabled:opacity-50">
        <SliderPrimitive.Track data-slot="slider-track" className="relative h-1 w-full grow rounded-full bg-input select-none">
          <SliderPrimitive.Indicator data-slot="slider-range" className="h-full rounded-full bg-primary select-none" />
          {children}
        </SliderPrimitive.Track>
        {Array.from({ length: _values.length }, (_, index) => (
          <SliderPrimitive.Thumb
            data-slot="slider-thumb"
            key={index}
            aria-label={thumbLabel}
            getAriaValueText={getAriaValueText}
            className="relative block size-4 shrink-0 rounded-full border-2 border-background bg-foreground shadow-[0_0_0_1px_var(--input)] select-none after:absolute after:-inset-[14px] transition-shadow duration-(--dur-quick) ease-(--ease-out) hover:shadow-[0_0_0_4px_var(--dusk-600)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring data-disabled:pointer-events-none"
          />
        ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
