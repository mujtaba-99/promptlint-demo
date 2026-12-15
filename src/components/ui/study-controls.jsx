'use client'

import * as AccordionPrimitive from '@radix-ui/react-accordion'
import * as CheckboxPrimitive from '@radix-ui/react-checkbox'
import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

const cn = (...inputs) => twMerge(clsx(inputs))
const buttonVariants = cva('study-button inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold', {
  variants: { variant: { default: 'primary', outline: 'study-outline', ghost: 'text-button' } },
  defaultVariants: { variant: 'default' },
})

export function Button({ asChild, className, variant, ...props }) {
  const Component = asChild ? Slot : 'button'
  return <Component data-slot="button" className={cn(buttonVariants({ variant }), className)} {...props} />
}

export function Input({ className, ...props }) {
  return <input data-slot="input" className={cn('study-input w-full rounded-md border px-3 py-2', className)} {...props} />
}

export function Card({ className, ...props }) {
  return <section data-slot="card" className={cn('card study-card min-w-0 rounded-xl', className)} {...props} />
}

export function Checkbox({ className, ...props }) {
  return <CheckboxPrimitive.Root data-slot="checkbox" className={cn('study-checkbox flex size-5 shrink-0 items-center justify-center rounded', className)} {...props}>
    <CheckboxPrimitive.Indicator aria-hidden="true">✓</CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
}

export function Accordion({ title, children }) {
  return <AccordionPrimitive.Root type="single" collapsible data-slot="accordion">
    <AccordionPrimitive.Item value="information" className="study-accordion">
      <AccordionPrimitive.Header>
        <AccordionPrimitive.Trigger className="study-accordion-trigger">
          {title}<span aria-hidden="true">⌄</span>
        </AccordionPrimitive.Trigger>
      </AccordionPrimitive.Header>
      <AccordionPrimitive.Content className="study-accordion-body">{children}</AccordionPrimitive.Content>
    </AccordionPrimitive.Item>
  </AccordionPrimitive.Root>
}

