// ============================================================================
// Evolve Platform - Executive Weekly Life Review PDF Export Generator
// Exports an A4 Evolve-branded report with KPI cards, Life Correlations,
// Tasks & Financial ledgers, and paginated Markdown/Table/Arabic-safe AI Synthesis.
// ============================================================================

import type jsPDF from 'jspdf';
import type { UserOptions } from 'jspdf-autotable';
import {
  hasArabicText,
  normalizePdfText,
  parseReviewMarkdown,
  stripInlineMarkdown,
} from '@/lib/review-markdown';

export interface WeeklyPdfData {
  userName: string;
  startDate: string;
  endDate: string;
  stats: {
    income: number;
    expense: number;
    netSavings: number;
    savingsRate: number;
    completedTasks: number;
    totalTasks: number;
    taskCompletionRate: number;
    habitLogsCount: number;
    activeHabitsCount: number;
    notesCreated: number;
  };
  transactions?: {
    date: string;
    description: string;
    category: string;
    type: 'income' | 'expense';
    amount: number;
  }[];
  tasks?: {
    title: string;
    priority: string;
    status: string;
    dueDate?: string | null;
  }[];
  correlations?: string[];
  calibration?: {
    headline: string;
    overallBiasRatio: number;
    totalSamples: number;
  } | null;
  aiSynthesis?: string;
}

interface RasterizedText {
  dataUrl: string;
  widthMm: number;
  heightMm: number;
  lineCount: number;
}

const MARGIN_X = 14;
const BOTTOM_SAFE_MARGIN = 18;
const PX_PER_MM = 7.5; // ~190 DPI crisp & compact Unicode/Arabic canvas rendering

function cleanAsciiForHelvetica(str: string): string {
  return normalizePdfText(str, false);
}

function cleanPdfContentText(str: string): string {
  return normalizePdfText(str, true);
}

function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}

function formatMoney(amount: number, showPlus = false): string {
  const abs = Math.abs(amount).toFixed(2);
  if (amount < 0) return `-$${abs}`;
  return `${showPlus ? '+' : ''}$${abs}`;
}

/**
 * Loads /logo.png as Base64 Data URL (failsafe timeout so PDF generation never hangs).
 */
async function getLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };
    const timer = setTimeout(() => finish(null), 1500);
    try {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            finish(canvas.toDataURL('image/png'));
            return;
          }
        } catch {
          // ignore
        }
        finish(null);
      };
      img.onerror = () => {
        clearTimeout(timer);
        finish(null);
      };
      img.src = '/logo.png';
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

function drawBrandBadge(doc: jsPDF, x: number, y: number) {
  doc.setFillColor(79, 70, 229); // Indigo-600
  doc.roundedRect(x, y, 22, 22, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text('E', x + 7.5, y + 16);
}

/**
 * Rasterizes text containing Arabic (with native HarfBuzz shaping & Bidi ordering)
 * at high DPI so jsPDF never strips or corrupts Arabic words like habit/task names.
 */
function renderUnicodeTextToCanvas(
  rawText: string,
  maxWidthMm: number,
  fontSizePt: number,
  colorCss: string,
  fontWeight: 'normal' | 'bold' = 'normal'
): RasterizedText | null {
  if (typeof document === 'undefined' || !rawText) return null;
  const text = cleanPdfContentText(rawText);
  if (!text) return null;

  const widthMm = Math.max(10, maxWidthMm);
  const canvasWidth = Math.ceil(widthMm * PX_PER_MM);
  const fontSizePx = fontSizePt * 0.352778 * PX_PER_MM;
  const lineHeightPx = Math.ceil(fontSizePx * 1.48);

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;

  const fontSpec = `${fontWeight} ${fontSizePx.toFixed(1)}px "Segoe UI", Tahoma, Arial, sans-serif`;
  mCtx.font = fontSpec;

  const words = text.split(/\s+/);
  const wrappedLines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (mCtx.measureText(candidate).width <= canvasWidth - 4 || !current) {
      current = candidate;
    } else {
      wrappedLines.push(current);
      current = word;
    }
  }
  if (current) wrappedLines.push(current);
  if (wrappedLines.length === 0) return null;

  const canvasHeight = Math.max(lineHeightPx + 2, wrappedLines.length * lineHeightPx + 4);
  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.font = fontSpec;
  ctx.fillStyle = colorCss;
  ctx.textBaseline = 'middle';

  wrappedLines.forEach((line, idx) => {
    const arabicMatches = line.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g)?.length ?? 0;
    const latinMatches = line.match(/[A-Za-z0-9]/g)?.length ?? 0;
    const mostlyArabic = arabicMatches > latinMatches;

    ctx.direction = mostlyArabic ? 'rtl' : 'ltr';
    ctx.textAlign = mostlyArabic ? 'right' : 'left';
    const xPos = mostlyArabic ? canvasWidth - 2 : 2;
    const yPos = idx * lineHeightPx + lineHeightPx / 2 + 1;
    ctx.fillText(line, xPos, yPos);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthMm,
    heightMm: canvasHeight / PX_PER_MM,
    lineCount: wrappedLines.length,
  };
}

export async function generateWeeklyReportPdf(data: WeeklyPdfData): Promise<void> {
  const [{ default: jsPDFClass }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDFClass({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN_X * 2; // 182mm

  const logoDataUrl = await getLogoDataUrl();

  const drawContinuationHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 10, 'F');
    doc.setFillColor(59, 130, 246);
    doc.rect(0, 10, pageWidth, 0.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(226, 232, 240);
    doc.text('EVOLVE • EXECUTIVE WEEKLY LIFE REVIEW', MARGIN_X, 6.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);
    doc.text(`${data.startDate} to ${data.endDate}`, pageWidth - MARGIN_X, 6.5, { align: 'right' });
  };

  let currentY = 0;

  const ensureSpace = (neededMm: number): number => {
    if (currentY + neededMm > pageHeight - BOTTOM_SAFE_MARGIN) {
      doc.addPage();
      drawContinuationHeader();
      currentY = 18;
    }
    return currentY;
  };

  const drawSectionHeading = (title: string, accentRgb: [number, number, number] = [37, 99, 235]) => {
    ensureSpace(14);
    doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    doc.rect(MARGIN_X, currentY - 3.6, 1.6, 5.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text(cleanAsciiForHelvetica(title), MARGIN_X + 4, currentY);
    currentY += 5;
  };

  /**
   * Writes a paragraph/bullet with full Arabic/Unicode support and automatic page-by-page flow.
   */
  const drawMixedTextBlock = (
    rawText: string,
    options: {
      indentMm?: number;
      fontSizePt?: number;
      lineHeightMm?: number;
      colorRgb?: [number, number, number];
      colorCss?: string;
      fontWeight?: 'normal' | 'bold';
      bulletPrefix?: string;
      spaceAfterMm?: number;
    } = {}
  ) => {
    const {
      indentMm = 0,
      fontSizePt = 9,
      lineHeightMm = 4.6,
      colorRgb = [51, 65, 85],
      colorCss = '#334155',
      fontWeight = 'normal',
      bulletPrefix,
      spaceAfterMm = 2,
    } = options;

    const clean = cleanPdfContentText(stripInlineMarkdown(rawText));
    if (!clean) return;

    const x = MARGIN_X + indentMm;
    const availWidth = contentWidth - indentMm;

    if (hasArabicText(clean)) {
      const prefixWidth = bulletPrefix ? 6 : 0;
      const img = renderUnicodeTextToCanvas(
        clean,
        availWidth - prefixWidth,
        fontSizePt,
        colorCss,
        fontWeight
      );
      if (img) {
        ensureSpace(img.heightMm + spaceAfterMm);
        if (bulletPrefix) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(fontSizePt);
          doc.setTextColor(colorRgb[0], colorRgb[1], colorRgb[2]);
          doc.text(cleanAsciiForHelvetica(bulletPrefix), x, currentY + 3.4);
        }
        doc.addImage(img.dataUrl, 'PNG', x + prefixWidth, currentY, img.widthMm, img.heightMm);
        currentY += img.heightMm + spaceAfterMm;
        return;
      }
    }

    const ascii = cleanAsciiForHelvetica(clean);
    if (!ascii) return;

    doc.setFont('helvetica', fontWeight);
    doc.setFontSize(fontSizePt);
    doc.setTextColor(colorRgb[0], colorRgb[1], colorRgb[2]);

    const prefixWidth = bulletPrefix ? 5.5 : 0;
    const lines: string[] = doc.splitTextToSize(ascii, availWidth - prefixWidth);

    lines.forEach((line, idx) => {
      ensureSpace(lineHeightMm + 1);
      if (idx === 0 && bulletPrefix) {
        doc.setFont('helvetica', 'bold');
        doc.text(cleanAsciiForHelvetica(bulletPrefix), x, currentY);
        doc.setFont('helvetica', fontWeight);
      }
      doc.text(line, x + prefixWidth, currentY);
      currentY += lineHeightMm;
    });

    currentY += spaceAfterMm;
  };

  /**
   * Renders an autoTable with automatic pre-rasterization for any cells containing Arabic text,
   * avoiding raw glyph corruption or clipped/empty Arabic cells.
   */
  const renderArabicAwareAutoTable = (
    head: string[][],
    body: string[][],
    colWidths: number[],
    tableOptions: Partial<UserOptions>
  ) => {
    const fontSize = (tableOptions.styles as any)?.fontSize ?? 8.5;
    const cellPad = typeof (tableOptions.styles as any)?.cellPadding === 'number'
      ? ((tableOptions.styles as any).cellPadding as number)
      : 2.5;

    const arabicCellMap = new Map<string, RasterizedText>();
    const normalizedBody = body.map((row, rIdx) =>
      row.map((cell, cIdx) => {
        const stripped = cleanPdfContentText(stripInlineMarkdown(String(cell ?? '')));
        if (hasArabicText(stripped)) {
          const widthMm = Math.max(14, (colWidths[cIdx] ?? 40) - cellPad * 2);
          const rendered = renderUnicodeTextToCanvas(
            stripped,
            widthMm,
            fontSize,
            '#1e293b',
            cIdx === 0 ? 'bold' : 'normal'
          );
          if (rendered) {
            arabicCellMap.set(`body:${rIdx}:${cIdx}`, rendered);
            return ' ';
          }
        }
        return cleanAsciiForHelvetica(stripped);
      })
    );

    const normalizedHead = head.map((row) =>
      row.map((cell) => cleanAsciiForHelvetica(stripInlineMarkdown(String(cell ?? ''))))
    );

    const userDidParse = tableOptions.didParseCell;
    const userDidDraw = tableOptions.didDrawCell;

    autoTable(doc, {
      ...tableOptions,
      startY: currentY,
      margin: { top: 16, left: MARGIN_X, right: MARGIN_X, bottom: BOTTOM_SAFE_MARGIN },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      head: normalizedHead,
      body: normalizedBody,
      didParseCell: (hookData) => {
        if (hookData.section === 'body') {
          const key = `body:${hookData.row.index}:${hookData.column.index}`;
          const img = arabicCellMap.get(key);
          if (img) {
            hookData.cell.styles.minCellHeight = Math.max(
              hookData.cell.styles.minCellHeight || 0,
              img.heightMm + cellPad * 2
            );
            hookData.cell.text = [];
          }
        }
        userDidParse?.(hookData);
      },
      didDrawCell: (hookData) => {
        if (hookData.section === 'body') {
          const key = `body:${hookData.row.index}:${hookData.column.index}`;
          const img = arabicCellMap.get(key);
          if (img) {
            const drawY = hookData.cell.y + Math.max(1, (hookData.cell.height - img.heightMm) / 2);
            doc.addImage(
              img.dataUrl,
              'PNG',
              hookData.cell.x + cellPad,
              drawY,
              Math.min(img.widthMm, hookData.cell.width - cellPad * 2),
              img.heightMm,
              undefined,
              'FAST'
            );
          }
        }
        userDidDraw?.(hookData);
      },
    });

    currentY = ((doc as any).lastAutoTable?.finalY ?? currentY + 10) + 8;
  };

  // ── 1. Top Executive Brand Banner ──────────────────────────────────────────
  doc.setFillColor(7, 11, 20); // Slate-950
  doc.rect(0, 0, pageWidth, 40, 'F');
  doc.setFillColor(59, 130, 246); // Blue-500 left bar
  doc.rect(0, 0, 3, 40, 'F');

  let textStartX = MARGIN_X;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', MARGIN_X, 8, 22, 22);
      textStartX = 40;
    } catch {
      drawBrandBadge(doc, MARGIN_X, 9);
      textStartX = 40;
    }
  } else {
    drawBrandBadge(doc, MARGIN_X, 9);
    textStartX = 40;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(21);
  doc.setTextColor(255, 255, 255);
  doc.text('EVOLVE', textStartX, 17.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(56, 189, 248);
  doc.text('PERSONAL AI LIFE OPERATING SYSTEM', textStartX, 23.5);

  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('EXECUTIVE WEEKLY LIFE REVIEW & PERFORMANCE SYNTHESIS', textStartX, 28.5);

  // Right-side metadata & badge
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`${data.startDate} to ${data.endDate}`, pageWidth - MARGIN_X, 15.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  const safeUser = cleanAsciiForHelvetica(data.userName) || 'Evolve Member';
  doc.text(`Prepared for: ${safeUser}`, pageWidth - MARGIN_X, 21.5, { align: 'right' });

  doc.setFillColor(79, 70, 229); // Indigo-600 pill
  doc.roundedRect(pageWidth - 52, 25.5, 38, 5.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(255, 255, 255);
  doc.text('SUNDAY LIFE REVIEW', pageWidth - 33, 29.4, { align: 'center' });

  doc.setFillColor(59, 130, 246);
  doc.rect(0, 40, pageWidth, 1.4, 'F');

  currentY = 48;

  // ── 2. Top 4 Executive KPI Cards ───────────────────────────────────────────
  const cardWidth = (contentWidth - 9) / 4;
  const cardHeight = 20;
  const kpiCards = [
    {
      label: 'Weekly Net Cash',
      value: formatMoney(data.stats.netSavings, true),
      sub: `In: $${data.stats.income.toFixed(0)} | Out: $${data.stats.expense.toFixed(0)}`,
      color: data.stats.netSavings >= 0 ? [16, 185, 129] : [244, 63, 94],
    },
    {
      label: 'Task Execution',
      value: data.stats.totalTasks > 0 ? `${data.stats.taskCompletionRate}%` : 'No tasks',
      sub: `${data.stats.completedTasks} of ${data.stats.totalTasks} done`,
      color: [37, 99, 235],
    },
    {
      label: 'Habit Consistency',
      value: `${data.stats.habitLogsCount} ${pluralize(data.stats.habitLogsCount, 'check-in')}`,
      sub: `${data.stats.activeHabitsCount} active ${pluralize(data.stats.activeHabitsCount, 'habit')}`,
      color: [124, 58, 237],
    },
    {
      label: 'Knowledge Captured',
      value: `${data.stats.notesCreated} ${pluralize(data.stats.notesCreated, 'note')}`,
      sub: `Savings Rate: ${data.stats.savingsRate}%`,
      color: [217, 119, 6],
    },
  ];

  kpiCards.forEach((kpi, idx) => {
    const cardX = MARGIN_X + idx * (cardWidth + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cardX, currentY, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFillColor(kpi.color[0], kpi.color[1], kpi.color[2]);
    doc.rect(cardX, currentY, 1.5, cardHeight, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label.toUpperCase(), cardX + 3.5, currentY + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, cardX + 3.5, currentY + 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.sub, cardX + 3.5, currentY + 16.5);
  });

  currentY += cardHeight + 9;

  // ── 3. Section 1: Executive KPI Summary Table ──────────────────────────────
  let sectionNo = 1;
  drawSectionHeading(`${sectionNo++}. Executive KPI Summary`, [37, 99, 235]);

  const kpiRows = [
    [
      'Total Money In (Income)',
      formatMoney(data.stats.income),
      data.stats.income > 0 ? 'Recorded this week' : 'None recorded',
    ],
    [
      'Total Money Out (Expenses)',
      formatMoney(data.stats.expense),
      data.stats.expense > 0 ? 'Disbursed this week' : 'Zero spend',
    ],
    [
      'Net Cash Flow / Savings',
      formatMoney(data.stats.netSavings, true),
      data.stats.netSavings > 0
        ? 'Positive Surplus (+)'
        : data.stats.netSavings < 0
        ? 'Deficit (-)'
        : 'Break-even',
    ],
    [
      'Weekly Savings Rate',
      `${data.stats.savingsRate}%`,
      data.stats.income === 0
        ? 'No income logged'
        : data.stats.savingsRate >= 20
        ? 'Target Met (>=20%)'
        : 'Below 20% target',
    ],
    [
      'Task Execution Rate (7 Days)',
      data.stats.totalTasks > 0 ? `${data.stats.taskCompletionRate}%` : '0%',
      data.stats.totalTasks > 0
        ? `${data.stats.completedTasks} of ${data.stats.totalTasks} ${pluralize(
            data.stats.totalTasks,
            'task'
          )} completed`
        : 'No tasks active this week',
    ],
    [
      'Habit Consistency Logs',
      `${data.stats.habitLogsCount} ${pluralize(data.stats.habitLogsCount, 'session')}`,
      `Across ${data.stats.activeHabitsCount} active daily ${pluralize(
        data.stats.activeHabitsCount,
        'habit'
      )}`,
    ],
    [
      'Knowledge & Notes Logged',
      `${data.stats.notesCreated} ${pluralize(data.stats.notesCreated, 'entry', 'entries')}`,
      'Insights and ideas saved this week',
    ],
  ];

  renderArabicAwareAutoTable(
    [['Performance Metric', 'Recorded Value', 'Operational Status']],
    kpiRows,
    [64, 42, 76],
    {
      theme: 'striped',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 8.5,
      },
      styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 64, fontStyle: 'bold' },
        1: { cellWidth: 42, halign: 'right', fontStyle: 'bold' },
        2: { cellWidth: 76 },
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    }
  );

  // ── 4. Section 2: Cross-Domain AI Intelligence ─────────────────────────────
  const corrItems: string[] = [...(data.correlations || [])];
  if (data.calibration && data.calibration.totalSamples >= 2) {
    corrItems.push(
      `Study Pace Calibration (${data.calibration.overallBiasRatio}x ratio across ${data.calibration.totalSamples} sessions): ${data.calibration.headline}`
    );
  }

  if (corrItems.length > 0) {
    drawSectionHeading(`${sectionNo++}. Cross-Domain AI Intelligence (30-Day Patterns)`, [124, 58, 237]);
    corrItems.forEach((item) => {
      drawMixedTextBlock(item, {
        indentMm: 2,
        fontSizePt: 8.8,
        lineHeightMm: 4.5,
        colorRgb: [51, 65, 85],
        colorCss: '#334155',
        bulletPrefix: '-',
        spaceAfterMm: 1.8,
      });
    });
    currentY += 4;
  }

  // ── 5. Section 3: Weekly Tasks Snapshot ────────────────────────────────────
  if (data.tasks && data.tasks.length > 0) {
    drawSectionHeading(`${sectionNo++}. Weekly Tasks Execution (${data.tasks.length})`, [37, 99, 235]);

    const taskRows = data.tasks.map((t) => [
      t.title || 'Untitled Task',
      (t.priority || 'medium').toUpperCase(),
      t.status === 'done'
        ? '[DONE] Completed'
        : t.status === 'in_progress'
        ? '[ACTIVE] In Progress'
        : '[TODO] Pending',
      t.dueDate ? String(t.dueDate).slice(0, 10) : '-',
    ]);

    renderArabicAwareAutoTable(
      [['Task Title', 'Priority', 'Status', 'Due Date']],
      taskRows,
      [96, 26, 34, 26],
      {
        theme: 'grid',
        headStyles: {
          fillColor: [37, 99, 235],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 8.5,
        },
        styles: { fontSize: 8, cellPadding: 2.3, textColor: [30, 41, 59] },
        columnStyles: {
          0: { cellWidth: 96 },
          1: { cellWidth: 26, halign: 'center' },
          2: { cellWidth: 34, halign: 'center', fontStyle: 'bold' },
          3: { cellWidth: 26, halign: 'center' },
        },
        didParseCell: (cellData) => {
          if (cellData.section === 'body' && cellData.column.index === 2) {
            const val = String(cellData.cell.raw ?? '');
            if (val.includes('[DONE]')) {
              cellData.cell.styles.textColor = [16, 185, 129];
            } else if (val.includes('[TODO]')) {
              cellData.cell.styles.textColor = [217, 119, 6];
            }
          }
        },
      }
    );
  }

  // ── 6. Section 4: Financial Activity Ledger ────────────────────────────────
  if (data.transactions && data.transactions.length > 0) {
    drawSectionHeading(
      `${sectionNo++}. Financial Activity Ledger (${data.transactions.length})`,
      [16, 185, 129]
    );

    const txRows = data.transactions.map((t) => [
      t.date,
      t.description || t.category || 'Transaction',
      t.category || 'Other',
      t.type.toUpperCase(),
      `${t.type === 'income' ? '+' : '-'}$${Math.abs(t.amount).toFixed(2)}`,
    ]);

    renderArabicAwareAutoTable(
      [['Date', 'Description', 'Category', 'Type', 'Amount']],
      txRows,
      [25, 67, 36, 22, 32],
      {
        theme: 'grid',
        headStyles: {
          fillColor: [16, 185, 129],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 8.5,
        },
        styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
        columnStyles: {
          0: { cellWidth: 25 },
          1: { cellWidth: 67 },
          2: { cellWidth: 36 },
          3: { cellWidth: 22, halign: 'center' },
          4: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
        },
        didParseCell: (cellData) => {
          if (cellData.section === 'body' && cellData.column.index === 4) {
            const val = String(cellData.cell.raw ?? '');
            cellData.cell.styles.textColor = val.startsWith('+') ? [16, 185, 129] : [225, 29, 72];
          }
        },
      }
    );
  }

  // ── 7. Section 5: AI Executive Coaching & Strategic Synthesis ──────────────
  if (data.aiSynthesis) {
    drawSectionHeading(`${sectionNo++}. AI Executive Coaching & Strategic Synthesis`, [79, 70, 229]);

    const blocks = parseReviewMarkdown(data.aiSynthesis);

    for (const block of blocks) {
      if (block.type === 'hr') {
        ensureSpace(5);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);
        doc.line(MARGIN_X, currentY, pageWidth - MARGIN_X, currentY);
        currentY += 4;
        continue;
      }

      if (block.type === 'heading') {
        const cleanHeading = cleanPdfContentText(stripInlineMarkdown(block.text));
        if (!cleanHeading) continue;
        ensureSpace(11);
        currentY += 1.5;
        if (hasArabicText(cleanHeading)) {
          drawMixedTextBlock(cleanHeading, {
            fontSizePt: block.level <= 2 ? 10.5 : 9.8,
            colorRgb: [30, 41, 59],
            colorCss: '#1e293b',
            fontWeight: 'bold',
            spaceAfterMm: 2.5,
          });
        } else {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(block.level <= 2 ? 10.5 : 9.8);
          doc.setTextColor(67, 56, 202); // Indigo-700
          doc.text(cleanAsciiForHelvetica(cleanHeading), MARGIN_X, currentY);
          currentY += 5.5;
        }
        continue;
      }

      if (block.type === 'table') {
        const colCount = Math.max(1, block.headers.length);
        const colW = Math.floor((contentWidth / colCount) * 10) / 10;
        const colWidths = Array.from({ length: colCount }, () => colW);
        const columnStyles: Record<number, { cellWidth: number; fontStyle?: 'bold' | 'normal' }> = {};
        for (let idx = 0; idx < colCount; idx++) {
          columnStyles[idx] = {
            cellWidth: colW,
            ...(idx === 0 ? { fontStyle: 'bold' } : {}),
          };
        }

        const safeRows = block.rows.map((row) => {
          const normalized = [...row];
          while (normalized.length < colCount) normalized.push('');
          return normalized.slice(0, colCount);
        });

        renderArabicAwareAutoTable([block.headers], safeRows, colWidths, {
          theme: 'grid',
          headStyles: {
            fillColor: [67, 56, 202], // Indigo-700
            textColor: 255,
            fontStyle: 'bold',
            fontSize: 8.2,
          },
          styles: { fontSize: 8, cellPadding: 2.3, textColor: [30, 41, 59] },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles,
          didParseCell: (cellData) => {
            if (cellData.section === 'body') {
              const val = String(cellData.cell.raw ?? '').trim();
              if (val.includes('[OK]')) {
                cellData.cell.styles.textColor = [16, 185, 129];
                cellData.cell.styles.fontStyle = 'bold';
              } else if (val.includes('[WARN]')) {
                cellData.cell.styles.textColor = [217, 119, 6];
                cellData.cell.styles.fontStyle = 'bold';
              } else if (val.includes('[NO]')) {
                cellData.cell.styles.textColor = [225, 29, 72];
                cellData.cell.styles.fontStyle = 'bold';
              }
            }
          },
        });
        continue;
      }

      if (block.type === 'bullet') {
        drawMixedTextBlock(block.text, {
          indentMm: 2,
          fontSizePt: 8.8,
          lineHeightMm: 4.4,
          colorRgb: [51, 65, 85],
          colorCss: '#334155',
          bulletPrefix: '-',
          spaceAfterMm: 1.6,
        });
        continue;
      }

      if (block.type === 'ordered') {
        drawMixedTextBlock(block.text, {
          indentMm: 2,
          fontSizePt: 8.8,
          lineHeightMm: 4.4,
          colorRgb: [30, 41, 59],
          colorCss: '#1e293b',
          bulletPrefix: `${block.index}.`,
          spaceAfterMm: 1.8,
        });
        continue;
      }

      // Paragraph
      drawMixedTextBlock(block.text, {
        fontSizePt: 9,
        lineHeightMm: 4.5,
        colorRgb: [51, 65, 85],
        colorCss: '#334155',
        spaceAfterMm: 2.2,
      });
    }
  }

  // ── 8. Executive Footer on All Pages ───────────────────────────────────────
  const pageCount = (doc.internal as any).getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, pageHeight - 12, pageWidth - MARGIN_X, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Evolve Personal AI Life Operating System • Confidential Weekly Review • Generated ${new Date().toLocaleDateString()}`,
      MARGIN_X,
      pageHeight - 7
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - MARGIN_X, pageHeight - 7, { align: 'right' });
  }

  const filename = `Evolve_Weekly_Review_${data.startDate}_to_${data.endDate}.pdf`;
  doc.save(filename);
}
