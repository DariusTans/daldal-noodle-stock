import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ROUND_STATUS_LABEL, roundStatus } from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import { fmtDate } from '../../lib/format';
import { useShop } from '../../state';
import { StepOpening } from './StepOpening';
import { StepPlan } from './StepPlan';
import { StepPurchases } from './StepPurchases';

export function Round() {
  const { date = '' } = useParams();
  const { shopId, state } = useShop();
  const nav = useNavigate();
  const round = state.rounds[date];
  const [tab, setTab] = useState(() => {
    if (!round) return 'plan';
    const st = roundStatus(round);
    return st === 'recordPurchases' ? 'purchases' : st === 'awaitingPos' || st === 'reviewPlan' ? 'plan' : 'opening';
  });
  if (!round)
    return (
      <p className="py-8 text-center text-muted-foreground">
        ไม่พบรอบนี้ <Link className="underline" to={`/s/${shopId}/stock`}>กลับไปรายการรอบ</Link>
      </p>
    );
  const st = roundStatus(round);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/s/${shopId}/stock`} className="text-sm text-muted-foreground underline">
          เติมสต็อก
        </Link>
        <h1 className="text-xl font-semibold">รอบวันที่ {fmtDate(date)}</h1>
        <Badge variant="outline">{ROUND_STATUS_LABEL[st]}</Badge>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full">
          <TabsTrigger value="plan">1 แผนซื้อ</TabsTrigger>
          <TabsTrigger value="purchases">2 บันทึกของซื้อ</TabsTrigger>
          <TabsTrigger value="opening">3 ยอดเปิดร้าน</TabsTrigger>
        </TabsList>
        <TabsContent value="plan">
          <StepPlan round={round} onNext={() => setTab('purchases')} />
        </TabsContent>
        <TabsContent value="purchases">
          <StepPurchases round={round} onNext={() => setTab('opening')} />
        </TabsContent>
        <TabsContent value="opening">
          <StepOpening round={round} onDone={() => nav(`/s/${shopId}/stock`)} />
        </TabsContent>
      </Tabs>
    </section>
  );
}
