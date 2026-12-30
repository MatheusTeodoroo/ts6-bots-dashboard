/** Peças do app montadas sobre o shadcn/ui. */
import type { ComponentProps, ReactNode } from 'react'
import { cn } from 'cn'
import { ChevronDown } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export const errText = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '.*?': Error: /, '')

export function Field({ label, hint, className, children }: { label: ReactNode; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

/** Linha inteira clicável: texto à esquerda, chave à direita. */
export function Toggle({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 font-normal">
      <span>{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </Label>
  )
}

export const Hint = ({ className, ...p }: ComponentProps<'p'>) => <p className={cn('text-xs text-muted-foreground', className)} {...p} />
export const Err = ({ className, ...p }: ComponentProps<'p'>) => <p role="alert" className={cn('text-xs text-destructive', className)} {...p} />

/** Botão só com ícone: o nome aparece na dica e para leitores de tela. */
export function IconButton({ label, className, variant = 'ghost', ...props }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant={variant} size="icon" aria-label={label} className={cn('shrink-0', className)} {...props} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Lista nativa: simples e boa para listas longas com item vazio. */
export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <span className={cn('relative inline-flex min-w-0', className)}>
      <select className="h-9 w-full min-w-0 appearance-none rounded-md border border-input bg-popover pr-8 pl-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" {...props} />
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 opacity-50" />
    </span>
  )
}

/** Pede confirmação antes de uma ação que apaga algo. */
export function Confirm({ title, text, action, onConfirm, children }: { title: string; text?: string; action: string; onConfirm: () => void; children: ReactNode }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className={text ? undefined : 'sr-only'}>{text ?? title}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
