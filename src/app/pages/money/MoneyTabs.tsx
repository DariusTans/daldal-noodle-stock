import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ClipboardList, Wallet } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import { PageHeader } from '../../components/PageHeader';
import { useShop } from '../../state';

/** Shared "เงินร้าน" header + underline tabs. The actions slot keeps its height on the funds tab so tabs don't jump. */
export function MoneyHeader({ current, actions }: { current: 'requests' | 'funds'; actions?: ReactNode }) {
  const { shopId } = useShop();
  const nav = useNavigate();
  return (
    <div className="space-y-6">
      <PageHeader
        title="เงินร้าน"
        description="ติดตามสถานะคำขอจ่ายและยอดคงเหลือแต่ละกอง"
        actions={actions ?? <span className="hidden h-11 sm:block" aria-hidden />}
      />
      <Tabs
        value={current}
        onValueChange={(v) => nav(v === 'funds' ? `/s/${shopId}/money/funds` : `/s/${shopId}/money`)}
      >
        <TabsList variant="underline">
          <TabsTrigger value="requests"><ClipboardList aria-hidden /> คำขอจ่าย</TabsTrigger>
          <TabsTrigger value="funds"><Wallet aria-hidden /> กองเงิน</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );
}
