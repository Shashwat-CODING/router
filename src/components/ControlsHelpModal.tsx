import { useEffect, useState } from 'react';
import { Button } from './ui/button';
import {
  Dialog,
  DialogClose,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from './ui/dialog';
import { CloseFill } from './ui/filled-icons';
import { Kbd } from './ui/kbd';
import { ScrollArea } from './ui/scroll-area';
import { Separator } from './ui/separator';
import { Tabs, TabsList, TabsPanel, TabsTab } from './ui/tabs';

interface ControlsHelpModalProps {
  open: boolean;
  defaultPlatform: 'pc' | 'mobile';
  onClose: () => void;
}

interface ControlRow {
  action: string;
  detail?: string;
  keys: string[];
}

const PC_MOVEMENT_ROWS: ControlRow[] = [
  { action: 'Walk & Strafe', keys: ['W', 'A', 'S', 'D'] },
  { action: 'Sprint', detail: 'Hold while moving forward', keys: ['Shift'] },
  { action: 'Crouch', detail: 'Lower eye level', keys: ['C', 'Ctrl'] },
  { action: 'Jump', keys: ['Space'] },
  { action: 'Look Around', detail: 'Left or right mouse drag', keys: ['Drag'] },
  { action: '360° FPS Mouse Look', detail: 'ESC to unlock cursor', keys: ['F'] },
  { action: 'Zoom View', keys: ['Scroll', '+', '-'] },
];

const PC_ROOM_ROWS: ControlRow[] = [
  { action: 'Open 3D Monitor', detail: 'Any server, wall, or DB screen', keys: ['Click'] },
  { action: 'DB Vault Access', detail: 'Walk up to the North Blast Door', keys: ['North Door'] },
  { action: 'Switch FPP / Orbit', keys: ['V'] },
  { action: 'Camera Presets', detail: 'Room, Server, Overview, Roof, DB Vault, Main Office', keys: ['1–6'] },
  { action: 'Main Office Panel', detail: 'Cache / Database / Router desks', keys: ['O'] },
  { action: 'Reset View', keys: ['R'] },
  { action: 'Room Lights / Fan RGB', keys: ['L', 'G'] },
  { action: 'Toggle Touch Joystick', keys: ['J'] },
  { action: 'Hide / Show Dock', keys: ['H'] },
];

const MOBILE_MOVEMENT_ROWS: ControlRow[] = [
  { action: 'Walk & Strafe', detail: 'Tilt lightly for slow walk', keys: ['Left Joystick'] },
  { action: 'Auto-Sprint', detail: 'Knob glows blue at full tilt', keys: ['Push Full Forward'] },
  { action: 'Look Around 360°', detail: 'Works while walking with left thumb', keys: ['Swipe Screen'] },
  { action: 'Jump', detail: 'Top circular button', keys: ['Right Up'] },
  { action: 'Crouch / Stand', detail: 'Bottom circular toggle', keys: ['Right Down'] },
];

const MOBILE_ROOM_ROWS: ControlRow[] = [
  { action: 'Open 3D Monitor', detail: 'Server, rack, or DB displays', keys: ['Tap Screen'] },
  { action: 'Enter DB Vault', detail: 'Walk up to the North Blast Door', keys: ['North Door'] },
  { action: 'Toggle Room Lights', detail: 'Or use Lights in Controls', keys: ['Tap Switchboard'] },
  { action: 'Open Controls Dock', detail: 'Bottom center button', keys: ['Controls'] },
  { action: 'Switch FPP / Orbit', detail: 'Inside View tab', keys: ['FPP Walk / Orbit'] },
  { action: 'Show / Hide Joystick', detail: 'Inside View tab', keys: ['Joystick'] },
];

function ControlList({ title, rows }: { title: string; rows: ControlRow[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      <div className="divide-y divide-white/8 rounded-lg bg-white/[0.04] px-3">
        {rows.map((row) => (
          <div
            key={row.action}
            className="flex items-center justify-between gap-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <div className="font-medium text-foreground">{row.action}</div>
              {row.detail && (
                <div className="text-[11px] text-muted-foreground">{row.detail}</div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {row.keys.map((k) => (
                <Kbd key={k} className="h-5 px-1.5 text-[10.5px]">
                  {k}
                </Kbd>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ControlsHelpModal({
  open,
  defaultPlatform,
  onClose,
}: ControlsHelpModalProps) {
  const [tab, setTab] = useState<'pc' | 'mobile'>(defaultPlatform);

  useEffect(() => {
    if (open) {
      setTab(defaultPlatform);
    }
  }, [open, defaultPlatform]);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogPopup
        data-hand-ui="true"
        className="max-w-lg border-white/12 bg-popover/92 text-popover-foreground shadow-2xl backdrop-blur-2xl"
      >
        <DialogHeader className="flex flex-row items-center justify-between gap-3 border-b border-white/10 pb-3">
          <DialogTitle className="font-heading text-base font-semibold">
            Player Controls
          </DialogTitle>
          <DialogClose
            render={
              <Button
                variant="secondary"
                size="icon-xs"
                aria-label="Close controls guide"
              />
            }
          >
            <CloseFill className="size-3.5" />
          </DialogClose>
        </DialogHeader>

        <DialogPanel className="pt-3">
          <Tabs
            value={tab}
            onValueChange={(next) => {
              if (next === 'pc' || next === 'mobile') setTab(next);
            }}
          >
            <TabsList className="mb-3 w-full" aria-label="Device controls">
              <TabsTab value="pc" className="flex-1 justify-center">
                PC (Keyboard &amp; Mouse)
              </TabsTab>
              <TabsTab value="mobile" className="flex-1 justify-center">
                Mobile (Touch &amp; Joystick)
              </TabsTab>
            </TabsList>

            <ScrollArea className="max-h-[62vh] pr-1">
              <TabsPanel value="pc" className="flex flex-col gap-3.5">
                <ControlList title="Movement & Look" rows={PC_MOVEMENT_ROWS} />
                <ControlList title="Room & Camera" rows={PC_ROOM_ROWS} />
              </TabsPanel>

              <TabsPanel value="mobile" className="flex flex-col gap-3.5">
                <ControlList title="Touch Movement & Look" rows={MOBILE_MOVEMENT_ROWS} />
                <ControlList title="Room & Menu" rows={MOBILE_ROOM_ROWS} />
              </TabsPanel>
            </ScrollArea>
          </Tabs>

          <Separator className="my-3" />
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Camera stays strictly inside the server room.</span>
            <span className="hidden items-center gap-1 sm:inline-flex">
              <span>Press</span>
              <Kbd>?</Kbd>
              <span>anytime</span>
            </span>
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
