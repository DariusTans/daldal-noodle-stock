## กฎความปลอดภัย (ห้ามละเมิด)

1. ทดสอบเฉพาะ `localhost` หรือ staging ที่ผู้ใช้ยืนยันว่าเป็นของตัวเอง **ห้ามรันกับ production** ถ้า URL ดูเหมือน production (โดเมนหลัก, ไม่มีคำว่า staging/dev/preview/localhost) ให้ถามยืนยันก่อน
2. ห้ามจ่ายเงินจริง ระบบจ่ายเงินต้องอยู่ใน test mode (เช่น Stripe test key, บัตร 4242…) ถ้าไม่แน่ใจ ให้ `test.skip` journey นั้น
3. ห้ามส่งอีเมล/SMS ถึงคนจริง ใช้อีเมล `@example.com` หรือที่ผู้ใช้กำหนด
4. ไม่ยิงโหลดหนัก ไม่สแกนช่องโหว่แบบโจมตี (kit นี้ทำแค่ security check เบาๆ ตาม `rules/test-case-guide.md`)
5. ห้ามใส่รหัสผ่านหรือ secret ลงใน `data.json` หรือไฟล์ test ให้ใช้ env เช่น `process.env.TF_USER_EMAIL`

