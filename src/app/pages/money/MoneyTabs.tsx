import { useNavigate } from 'react-router';
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import { useShop } from '../../state';

export function MoneyTabs({ current }: { current: 'requests' | 'funds' }) {
  const { shopId } = useShop();
  const nav = useNavigate();
  return (
    <Tabs
      value={current}
      onValueChange={(v) => nav(v === 'funds' ? `/s/${shopId}/money/funds` : `/s/${shopId}/money`)}
    >
      <TabsList className="w-full">
        <TabsTrigger value="requests">คำขอจ่าย</TabsTrigger>
        <TabsTrigger value="funds">กองเงิน</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
