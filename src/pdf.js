import PDFDocument from "pdfkit";
import fs from "node:fs";
import { config } from "./config.js";

function firstExisting(paths) {
  return paths.find((p) => p && fs.existsSync(p)) || null;
}

let warned = false;

function resolveFonts() {
  if (config.pdfFontPath) {
    const regular = firstExisting([config.pdfFontPath]);
    if (regular) {
      const boldPath = process.env.PDF_FONT_BOLD_PATH;
      const bold = boldPath && fs.existsSync(boldPath) ? boldPath : regular;
      return { regular, bold };
    }
  }
  const windir = process.env.WINDIR || "C:\\Windows";
  const regular = firstExisting([
    `${windir}\\Fonts\\tahoma.ttf`,
    `${windir}\\Fonts\\LeelawUI.ttf`,
    "/usr/share/fonts/truetype/tlwg/Loma.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansThai-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/System/Library/Fonts/Supplemental/Tahoma.ttf",
  ]);
  const bold = firstExisting([
    `${windir}\\Fonts\\tahomabd.ttf`,
    "/usr/share/fonts/truetype/tlwg/Lomab.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansThai-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  ]);
  return { regular, bold: bold || regular };
}

// Render a simple table report to PDF and send it as a download.
// columns: [{ header, key | value(row), width (relative share), align? }]
export function sendTablePdf(res, filename, { title, subtitle, columns, rows, emptyText = "ไม่มีข้อมูล" }) {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  doc.pipe(res);

  const fonts = resolveFonts();
  if (!fonts.regular && !warned) {
    warned = true;
    console.warn("ไม่พบฟอนต์ไทยสำหรับ PDF ตั้งค่า PDF_FONT_PATH ใน .env เพื่อให้ข้อความไทยแสดงถูกต้อง");
  }

  let fontRegular = "Helvetica";
  let fontBold = "Helvetica-Bold";
  if (fonts.regular) {
    doc.registerFont("thai", fonts.regular);
    fontRegular = "thai";
  }
  if (fonts.bold) {
    doc.registerFont("thai-bold", fonts.bold);
    fontBold = "thai-bold";
  }

  const margin = 40;
  const contentWidth = doc.page.width - margin * 2;
  const totalShare = columns.reduce((sum, c) => sum + (c.width || 1), 0);
  const widths = columns.map((c) => ((c.width || 1) / totalShare) * contentWidth);
  const fontSize = 8.5;

  function cellValue(column, row) {
    return String((typeof column.value === "function" ? column.value(row) : row[column.key]) ?? "");
  }

  function drawTableHeader() {
    const y = doc.y;
    doc.rect(margin, y, contentWidth, 20).fill("#1f4e79");
    doc.font(fontBold).fontSize(fontSize).fillColor("#ffffff");
    let x = margin;
    columns.forEach((c, i) => {
      doc.text(c.header, x + 4, y + 6, { width: widths[i] - 8, lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    doc.x = margin;
    doc.y = y + 20;
  }

  function drawRow(row, index) {
    const cells = columns.map((c) => cellValue(c, row));
    doc.font(fontRegular).fontSize(fontSize);
    const heights = cells.map((text, i) => doc.heightOfString(text || " ", { width: widths[i] - 8 }));
    const rowHeight = Math.max(18, Math.max(...heights) + 8);
    const pageBottom = doc.page.height - margin - 20;
    if (doc.y + rowHeight > pageBottom) {
      doc.addPage();
      doc.x = margin;
      drawTableHeader();
    }
    const y = doc.y;
    if (index % 2 === 1) doc.rect(margin, y, contentWidth, rowHeight).fill("#f2f5f8");
    doc.font(fontRegular).fontSize(fontSize).fillColor("#1f2933");
    let x = margin;
    cells.forEach((text, i) => {
      doc.text(text, x + 4, y + 4, { width: widths[i] - 8, align: columns[i].align || "left" });
      x += widths[i];
    });
    doc.x = margin;
    doc.y = y + rowHeight;
  }

  doc.font(fontBold).fontSize(15).fillColor("#1f4e79").text(title, margin, margin);
  doc.font(fontRegular).fontSize(9).fillColor("#616e7c").text(subtitle, margin, doc.y + 4);
  doc.moveDown(0.8);
  doc.x = margin;

  drawTableHeader();
  if (rows.length === 0) {
    doc.font(fontRegular).fontSize(10).fillColor("#616e7c").text(emptyText, margin, doc.y + 12, { width: contentWidth, align: "center" });
  } else {
    rows.forEach((row, i) => drawRow(row, i));
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font(fontRegular).fontSize(8).fillColor("#616e7c").text(
      `หน้า ${i + 1} / ${range.count}`,
      margin,
      doc.page.height - 26,
      { width: contentWidth, align: "center", lineBreak: false },
    );
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
}
