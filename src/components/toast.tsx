"use client";
import { Toast } from "radix-ui";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

interface Item {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}
const Ctx = createContext<(text: string, action?: Item["action"]) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<Item | null>(null);
  const [open, setOpen] = useState(false);
  const show = useCallback((text: string, action?: Item["action"]) => {
    setItem({ id: Date.now(), text, action });
    setOpen(true);
  }, []);
  return (
    <Ctx.Provider value={show}>
      <Toast.Provider duration={6000} swipeDirection="down">
        {children}
        {item && (
          <Toast.Root key={item.id} open={open} onOpenChange={setOpen} className="toast flex items-center gap-2 rounded-xl bg-raised py-1 pr-1 pl-4 text-[15px] text-ink shadow-pop">
            <Toast.Description className="flex-1 py-2.5 pr-3">{item.text}</Toast.Description>
            {item.action && (
              <Toast.Action altText={item.action.label} onClick={item.action.run} className="press min-h-11 rounded-lg px-3 font-semibold text-accent-ink hover:bg-well">
                {item.action.label}
              </Toast.Action>
            )}
          </Toast.Root>
        )}
        <Toast.Viewport className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm outline-none" />
      </Toast.Provider>
    </Ctx.Provider>
  );
}
