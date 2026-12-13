import type { ReactNode } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

/** Dialog sur grand écran, Drawer (tiroir du bas) au téléphone. */
export function FenetreAdaptative({
  ouverte,
  surChangement,
  titre,
  description,
  pied,
  etroite = false,
  children,
}: {
  ouverte: boolean;
  surChangement: (ouverte: boolean) => void;
  titre: ReactNode;
  description?: ReactNode;
  pied?: ReactNode;
  /** Une confirmation courte : fenêtre moins large sur grand écran (le tiroir du téléphone ne change pas). */
  etroite?: boolean;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  if (mobile) {
    return (
      <Drawer open={ouverte} onOpenChange={surChangement} repositionInputs={false}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle className="text-lg">{titre}</DrawerTitle>
            {description ? <DrawerDescription>{description}</DrawerDescription> : null}
          </DrawerHeader>
          <div className="-mt-1 grid gap-5 overflow-y-auto px-4 pt-1 pb-2">{children}</div>
          {pied ? <DrawerFooter className="pb-[max(1rem,env(safe-area-inset-bottom))]">{pied}</DrawerFooter> : null}
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={ouverte} onOpenChange={surChangement}>
      <DialogContent className={cn('max-h-[90dvh]', pied ? 'grid-rows-[auto_minmax(0,1fr)_auto]' : 'grid-rows-[auto_minmax(0,1fr)]', etroite ? 'sm:max-w-md' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle className="text-lg">{titre}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <div className="-mx-6 -mt-1 grid gap-5 overflow-y-auto px-6 pt-1 pb-2">{children}</div>
        {pied ? <DialogFooter>{pied}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
