# Card_Ken_Ab

เปิดใช้งาน: https://sasachro70-rgb.github.io/Card_Ken_Ab/

เว็บแอปคำนวณกำไรขาดทุนการ์ดโปเกมอน เปิด `index.html` ได้เลย ไม่ต้อง build และไม่ต้องใช้ API key

* **การ์ด** – ค้นหาการ์ด (อังกฤษ ญี่ปุ่น ไทย) ดึงราคาจริง กรองตามแนวโน้ม ประเภท ความหายาก ชุด และแพ็ค
* **แพ็ค** – จำนวน ราคา หมวด กำไรขาดทุนของแต่ละแพ็ค และแพ็คที่ยังไม่เปิด
* **ถ่ายรูป** – ถ่ายหรือเลือกรูปการ์ด แอปอ่านเลขและชื่อ เทียบภาพ แล้วบอกว่ามาจากชุดไหน รูปไม่ถูกส่งออกจากเครื่อง (ต้องเปิดผ่านเว็บ ไม่ใช่จากไฟล์)
* **แฟ้มสะสม** – การ์ดแยกตามชุด เรียงตามเลข และบอกว่าสะสมครบแค่ไหน
* **โปรไฟล์** – ใช้ได้หลายคนในเครื่องเดียว แต่ละคนมีแพ็ค การ์ด ภาษา และการตั้งค่าแยกกัน (ไม่มีรหัสผ่าน)
* **Google Drive** – เก็บข้อมูลแต่ละโปรไฟล์เป็นไฟล์ JSON ใน Drive ของผู้ใช้เอง และรวมการแก้ไขจากหลายเครื่อง
* **ราคากำลังขึ้น** – เลือกชุด แล้วดูว่าใบไหนขึ้นหรือลง และเปรียบเทียบระหว่างชุด

ราคาการ์ดมาจาก [TCGdex](https://tcgdex.dev) (Cardmarket เป็น EUR, TCGplayer เป็น USD) อัตราแลกเปลี่ยนมาจาก Frankfurter สำรองด้วย open.er-api.com
แนวโน้มคือราคา trend ของ Cardmarket เทียบกับราคาเฉลี่ย 7 หรือ 30 วัน เปลี่ยนไม่ถึง 2% ถือว่าทรงตัว ราคาแพ็คที่ยังไม่เปิดต้องใส่เอง เพราะ TCGdex ไม่มีข้อมูลนี้
ข้อมูลของผู้ใช้เก็บใน localStorage ของเบราว์เซอร์

## ตั้งค่า Google Drive (ครั้งเดียว)

1. เปิด https://console.cloud.google.com/ แล้วสร้างโปรเจกต์ชื่อ Card_Ken_Ab
2. *APIs & Services → Library* → Google Drive API → Enable
3. *Google Auth Platform* → Get started: ใส่ชื่อแอปและอีเมล เลือก External
4. *Audience → Test users → Add users*: ใส่ Gmail ของทุกคนที่จะเชื่อม Drive (หรือกรอก Branding ให้ครบแล้วกด Publish app เพื่อเปิดให้ทุกคน)
5. *Clients → Create client* → Web application แล้วใส่ Authorized JavaScript origins เป็น `https://sasachro70-rgb.github.io`
6. ใส่ Client ID ใน `config.js` แล้วรัน `npm run stamp` ห้ามใส่ Client secret ลงใน repo นี้ เพราะแอปไม่ได้ใช้

ภาษาหน้าเว็บ: ไทยและสวีเดน (`i18n.js`)
โฟลเดอร์ `vendor/` คือ [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 และข้อมูลภาษาอังกฤษ สัญญาอนุญาต Apache-2.0

ไฟล์เดี่ยวสำหรับเปิดในคอม: `npm run offline` ได้ `dist/Card_Ken_Ab.html`

ทดสอบ: `npm test`
