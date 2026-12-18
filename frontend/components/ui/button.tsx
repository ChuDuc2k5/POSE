import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding font-sans text-[13.5px] font-medium tracking-[-0.01em] whitespace-nowrap transition-all duration-200 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#9E2F20] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F1EEE8] disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-[#1B1B19] text-[#F1EEE8] hover:bg-[#9E2F20] hover:text-[#F1EEE8]',
        outline:
          'border-[#1B1B19]/20 bg-[#FAF8F4] text-[#1B1B19] hover:bg-[#1B1B19] hover:text-[#F1EEE8] hover:border-[#1B1B19]',
        secondary: 'bg-[#E6E1D7] text-[#1B1B19] border-[#D6D1C7] hover:bg-[#DAD4C8]',
        gold: 'border-[#D9ABA3] bg-[#F3E4E1] text-[#9E2F20] hover:bg-[#9E2F20] hover:text-[#F1EEE8]',
        ghost: 'text-[#1B1B19] hover:bg-[#E6E1D7]/80',
        destructive: 'bg-[#F3E4E1] text-[#9E2F20] border-[#D9ABA3] hover:bg-[#9E2F20] hover:text-[#F1EEE8]',
        link: 'text-[#1B1B19] underline-offset-4 hover:text-[#9E2F20] hover:underline',
      },
      size: {
        default: 'h-10 gap-2 px-4',
        xs: "h-7 gap-1 px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-3 text-[13px] [&_svg:not([class*='size-'])]:size-3.5",
        lg: 'h-11 gap-2 px-5 text-sm',
        icon: 'size-9',
        'icon-xs': "size-7 [&_svg:not([class*='size-'])]:size-3",
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
