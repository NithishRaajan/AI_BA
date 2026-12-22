// One-click PDF report of a page: blocks marked with data-report are captured as images
// (the same way as chart PNG export) and laid out on A4 pages with a title and page numbers.

/** How a block is placed: "full" spans the page width, "half" pairs up two per row,
 *  "heading" spans the width and is kept on the same page as the row after it. */
export type ReportBlock = "full" | "half" | "heading";

export type ReportMeta = {
  fileName: string;
  title: string;
  /** Short lines under the title, e.g. date generated, rows and filters. */
  lines: string[];
};

const PAGE_W = 595.28; // A4 in points
const PAGE_H = 841.89;
const MARGIN = 36;
const GAP = 12;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER = 18;

type Captured = { kind: ReportBlock; url: string; ratio: number };

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Wait until loading placeholders inside the root are gone (charts still fetching). */
async function waitForContent(root: HTMLElement, timeoutMs = 15000) {
  const start = Date.now();
  while (root.querySelector(".animate-pulse") && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Keep only characters the built-in PDF font can draw. */
function pdfText(s: string): string {
  return s
    .replace(/[\u2012-\u2015]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u2212/g, "-")
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "");
}

export async function exportReportPdf(root: HTMLElement, meta: ReportMeta): Promise<void> {
  const [{ jsPDF }, { toJpeg, getFontEmbedCSS }] = await Promise.all([import("jspdf"), import("html-to-image")]);
  await waitForContent(root);

  // A report is printed on white paper: capture in the light theme, then restore
  const html = document.documentElement;
  const wasDark = html.classList.contains("dark");
  if (wasDark) {
    html.classList.remove("dark");
    await nextFrame();
    await nextFrame();
  }

  const captured: Captured[] = [];
  try {
    const blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-report]"));
    const fontEmbedCSS = await getFontEmbedCSS(root).catch(() => undefined);
    for (const el of blocks) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const url = await toJpeg(el, {
        pixelRatio: 2,
        quality: 0.92,
        backgroundColor: "#ffffff",
        fontEmbedCSS,
        filter: (node) => !(node instanceof HTMLElement && node.dataset.exportIgnore === "true"),
      });
      captured.push({ kind: (el.dataset.report as ReportBlock) || "full", url, ratio: rect.height / rect.width });
    }
  } finally {
    if (wasDark) html.classList.add("dark");
  }

  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
  pdf.setProperties({ title: pdfText(meta.title), creator: "Asyst" });

  // Title block
  let y = MARGIN;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(100, 99, 94);
  pdf.text("ASYST REPORT", MARGIN, y + 8);
  y += 22;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(17);
  pdf.setTextColor(11, 11, 11);
  const titleLines: string[] = pdf.splitTextToSize(pdfText(meta.title), CONTENT_W);
  pdf.text(titleLines, MARGIN, y + 12);
  y += titleLines.length * 20 + 4;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(100, 99, 94);
  for (const line of meta.lines) {
    const wrapped: string[] = pdf.splitTextToSize(pdfText(line), CONTENT_W);
    pdf.text(wrapped, MARGIN, y + 8);
    y += wrapped.length * 12;
  }
  y += 6;
  pdf.setDrawColor(225, 224, 217);
  pdf.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += GAP + 4;

  // Group blocks into rows: a full or heading block is a row; two halves share one
  type Row = { items: Captured[]; heading: boolean };
  const rows: Row[] = [];
  for (const c of captured) {
    const last = rows[rows.length - 1];
    if (c.kind === "half" && last && !last.heading && last.items.length === 1 && last.items[0].kind === "half") {
      last.items.push(c);
    } else {
      rows.push({ items: [c], heading: c.kind === "heading" });
    }
  }

  const bottom = PAGE_H - MARGIN - FOOTER;
  const maxRowH = bottom - MARGIN;
  const halfW = (CONTENT_W - GAP) / 2;
  const layout = (row: Row) => {
    const width = row.items[0].kind === "half" ? halfW : CONTENT_W;
    const height = Math.max(...row.items.map((c) => c.ratio * width));
    // A block taller than a page is shrunk to fit
    const scale = height > maxRowH ? maxRowH / height : 1;
    return { width: width * scale, height: height * scale, scale };
  };

  rows.forEach((row, i) => {
    const size = layout(row);
    // Keep a heading on the same page as the row that follows it
    const next = row.heading && rows[i + 1] ? layout(rows[i + 1]).height + GAP : 0;
    if (y + size.height + next > bottom && y > MARGIN) {
      pdf.addPage();
      y = MARGIN;
    }
    row.items.forEach((c, j) => {
      const w = size.width;
      const h = c.ratio * w;
      const x = MARGIN + (row.items[0].kind === "half" ? j * (halfW + GAP) : 0);
      pdf.addImage(c.url, "JPEG", x, y, w, h, undefined, "FAST");
    });
    y += size.height + (row.heading ? GAP / 2 : GAP);
  });

  // Page numbers
  const pages = pdf.getNumberOfPages();
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(137, 135, 129);
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.text(`Page ${p} of ${pages}`, PAGE_W - MARGIN, PAGE_H - MARGIN / 2 - 4, { align: "right" });
    pdf.text(pdfText(meta.title), MARGIN, PAGE_H - MARGIN / 2 - 4, { maxWidth: CONTENT_W - 80 });
  }

  pdf.save(meta.fileName);
}

/** File name like "sales-2025-report-2026-12-22.pdf". */
export function reportFileName(name: string, date = new Date()): string {
  const base = name.replace(/\.[a-z0-9]+$/i, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "dataset";
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return `${base}-report-${day}.pdf`;
}
