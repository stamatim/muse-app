import { Toast } from "@base-ui/react/toast"

import { buttonClass } from "./ui.tsx"

export const Toasts = () => {
  const { toasts } = Toast.useToastManager()
  return (
    <Toast.Portal>
      <Toast.Viewport className="fixed inset-x-0 bottom-6 z-(--z-toast) flex flex-col items-center gap-2">
        {toasts.map((toast) => (
          <Toast.Root
            key={toast.id}
            toast={toast}
            className="flex max-w-[min(560px,90vw)] items-center gap-3 rounded-2xl bg-modal py-2 pr-2 pl-4 text-body-sm shadow-lg transition-opacity duration-(--duration-base) ease-(--ease-out) data-ending-style:opacity-0"
          >
            <Toast.Description className="min-w-0 break-words py-1" />
            <Toast.Action className={buttonClass("secondary", "sm")} />
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  )
}
