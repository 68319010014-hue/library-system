// 10 หมวดหมู่หลักของระบบทศนิยมดิวอี้ (Dewey Decimal Classification)
export const DDC_CLASSES = [
  { code: "000", label: "000 – วิทยาการคอมพิวเตอร์ สารสนเทศ และงานทั่วไป" },
  { code: "100", label: "100 – ปรัชญาและจิตวิทยา" },
  { code: "200", label: "200 – ศาสนา" },
  { code: "300", label: "300 – สังคมศาสตร์" },
  { code: "400", label: "400 – ภาษา" },
  { code: "500", label: "500 – วิทยาศาสตร์ (และคณิตศาสตร์)" },
  { code: "600", label: "600 – เทคโนโลยี (วิทยาศาสตร์ประยุกต์)" },
  { code: "700", label: "700 – ศิลปะและนันทนาการ" },
  { code: "800", label: "800 – วรรณกรรม" },
  { code: "900", label: "900 – ประวัติศาสตร์และภูมิศาสตร์" },
];

const CATEGORY_LABELS = new Set(DDC_CLASSES.map((c) => c.label));

export function isDdcCategory(value) {
  return CATEGORY_LABELS.has(value);
}

// เลขหมู่: 3 หลัก (000–999) และเติมจุดทศนิยมต่อท้ายได้ เช่น 895.913
export const DDC_NUMBER_RE = /^\d{3}(\.\d+)?$/;
