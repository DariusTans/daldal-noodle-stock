import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { LockIcon, PencilIcon } from 'lucide-react';
import { ROUND_STATUS_LABEL, defaultStep, roundStatus, roundSteps, type StepKey } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { Stepper } from '../../components/Stepper';
import { ROUND_TONE } from '../../lib/status';
import { fmtDate } from '../../lib/format';
import { useShop } from '../../state';
import { StepOpening } from './StepOpening';
import { StepPlan } from './StepPlan';
import { StepPurchases } from './StepPurchases';

export function Round() {
  const { date = '' } = useParams();
  const { shopId, state, me } = useShop();
  const nav = useNavigate();
  const round = state.rounds[date];
  const [step, setStep] = useState<StepKey>(() => (round ? defaultStep(round) : 'plan'));
  /** D-5: an exported round is read-only until the user chooses to edit it. */
  const [unlocked, setUnlocked] = useState(false);
  const [askEdit, setAskEdit] = useState(false);
  const list = `/s/${shopId}/stock`;
  if (!round)
    return (
      <p className="py-8 text-center text-muted-foreground">
        ไม่พบรอบนี้ <Link className="underline" to={list}>กลับไปรายการรอบ</Link>
      </p>
    );
  const st = roundStatus(round);
  const steps = roundSteps(round);
  const current = steps.find((s) => s.key === step)?.state === 'locked' ? 'plan' : step;
  const readOnly = st === 'exported' && !unlocked;

  return (
    <section className="space-y-5">
      <PageHeader
        back={{ to: list, label: 'รอบเติมสต็อกทั้งหมด' }}
        title="รอบเติมสต็อก"
        description={`${fmtDate(date)} · ${me.shopName}`}
        actions={<StatusChip tone={ROUND_TONE[st]}>{ROUND_STATUS_LABEL[st]}</StatusChip>}
      />
      {readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success-border bg-lime/30 px-4 py-3 text-sm">
          <span className="flex items-center gap-2"><LockIcon className="size-4" aria-hidden /> รอบนี้ส่งออกแล้ว ดูได้อย่างเดียว</span>
          <Button size="sm" variant="outline" onClick={() => setAskEdit(true)}><PencilIcon /> แก้ไขรอบนี้</Button>
        </div>
      )}
      <Stepper steps={steps} value={current} onChange={setStep} />
      <div role="tabpanel" aria-label={steps.find((s) => s.key === current)?.label}>
        {current === 'plan' && <StepPlan round={round} readOnly={readOnly} onNext={() => setStep('purchases')} />}
        {current === 'purchases' && (
          <StepPurchases round={round} readOnly={readOnly} onBack={() => setStep('plan')} onNext={() => setStep('opening')} />
        )}
        {current === 'opening' && (
          <StepOpening round={round} readOnly={readOnly} onBack={() => setStep('purchases')} onDone={() => nav(list)} />
        )}
      </div>

      <Dialog open={askEdit} onOpenChange={setAskEdit}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>แก้ไขรอบที่ส่งออกแล้ว?</DialogTitle>
            <DialogDescription>
              ไฟล์ที่ส่งออกไปแล้วจะไม่เปลี่ยนตาม ถ้าแก้ยอดเปิดร้าน ต้องบันทึกยอดเปิดร้านและส่งออกไฟล์ใหม่อีกครั้ง
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAskEdit(false)}>ยกเลิก</Button>
            <Button onClick={() => { setUnlocked(true); setAskEdit(false); }}>แก้ไขรอบนี้</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
