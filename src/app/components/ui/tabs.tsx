import * as React from 'react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { cn } from '@/app/lib/utils';

type TabsVariant = 'pill' | 'underline';
const VariantCtx = React.createContext<TabsVariant>('pill');

const Tabs = ({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) => (
  <TabsPrimitive.Root className={cn('flex flex-col gap-2', className)} {...props} />
);
/** `underline`: prototype page tabs (เงินร้าน, ตั้งค่า). Default `pill` keeps the old segmented look. */
const TabsList = ({
  className,
  variant = 'pill',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: TabsVariant }) => (
  <VariantCtx.Provider value={variant}>
    <TabsPrimitive.List
      className={cn(
        variant === 'pill'
          ? 'inline-flex h-10 w-fit items-center justify-center rounded-full bg-muted p-[3px] text-muted-foreground'
          : 'flex h-auto w-full items-end justify-start gap-5 border-b bg-transparent p-0 text-muted-foreground',
        className,
      )}
      {...props}
    />
  </VariantCtx.Provider>
);
const TabsTrigger = ({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) => {
  const variant = React.useContext(VariantCtx);
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
        variant === 'pill'
          ? 'h-full flex-1 rounded-full border border-transparent px-3 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm'
          : '-mb-px border-b-2 border-transparent px-1 pb-2.5 data-[state=active]:border-primary data-[state=active]:text-foreground',
        className,
      )}
      {...props}
    />
  );
};
const TabsContent = ({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) => (
  <TabsPrimitive.Content className={cn('flex-1 outline-none', className)} {...props} />
);

export { Tabs, TabsList, TabsTrigger, TabsContent };
