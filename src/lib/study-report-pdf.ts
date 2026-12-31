// ============================================================================
// Evolve Study Mode — Daily Performance Report PDF Generator (3-Page A4)
// Includes real logo, Focus Score ring, KPI cards, Gantt timeline with pause
// notches, lesson & pause tables, hourly charts, AI coaching tips, AND a
// scannable platform QR code at the bottom-right of every page.
// ============================================================================

import type { DailyStudyReportData } from '@/lib/study-report';
import { formatMinutesHM } from '@/lib/study-report';

const PLATFORM_URL = 'https://bibo-platform.vercel.app';

type RGB = [number, number, number];
const C: Record<string, RGB> = {
  navy: [7, 11, 20],
  navyAlt: [15, 23, 42],
  slate900: [15, 23, 42],
  slate700: [51, 65, 85],
  slate600: [71, 85, 105],
  slate500: [100, 116, 139],
  slate400: [148, 163, 184],
  slate200: [226, 232, 240],
  slate100: [241, 245, 249],
  slate50: [248, 250, 252],
  white: [255, 255, 255],
  blue: [37, 99, 235],
  blueSoft: [239, 246, 255],
  blueMid: [96, 165, 250],
  emerald: [5, 150, 105],
  emeraldSoft: [236, 253, 245],
  amber: [217, 119, 6],
  amberSoft: [255, 251, 235],
  rose: [220, 38, 38],
  roseSoft: [254, 242, 242],
};

function cleanPdfText(str: string): string {
  return String(str || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\u00B7\u2013\u2014]/g, '')
    .trim();
}

async function getCompressedLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const size = 192;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, size, size);
            resolve(canvas.toDataURL('image/png'));
            return;
          }
        } catch {
          // ignore
        }
        resolve(null);
      };
      img.onerror = () => resolve(null);
      img.src = '/logo.png';
    } catch {
      resolve(null);
    }
  });
}

async function getPlatformQrDataUrl(url = PLATFORM_URL): Promise<string | null> {
  try {
    const QRCode = await import('qrcode');
    return await QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    });
  } catch {
    return null;
  }
}

function drawArc(
  doc: any,
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  width: number,
  color: RGB
) {
  if (endDeg <= startDeg) return;
  const steps = Math.max(20, Math.ceil((endDeg - startDeg) / 2));
  doc.setDrawColor(...color);
  doc.setLineWidth(width);
  doc.setLineCap('round');
  let prevX = cx + r * Math.cos(((startDeg - 90) * Math.PI) / 180);
  let prevY = cy + r * Math.sin(((startDeg - 90) * Math.PI) / 180);
  for (let i = 1; i <= steps; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const rad = ((deg - 90) * Math.PI) / 180;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    doc.line(prevX, prevY, x, y);
    prevX = x;
    prevY = y;
  }
}

function drawRunningHeader(
  doc: any,
  pageW: number,
  margin: number,
  subtitle: string,
  report: DailyStudyReportData
) {
  doc.setFillColor(...C.navy);
  doc.rect(0, 0, pageW, 13, 'F');
  doc.setFillColor(...C.blue);
  doc.rect(0, 0, 3, 13, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...C.white);
  doc.text('EVOLVE', margin, 8.2);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C.slate400);
  doc.text(`|  STUDY MODE  ·  ${cleanPdfText(subtitle)}`, margin + 14.5, 8.2);

  doc.setFontSize(7.4);
  doc.text(
    `${cleanPdfText(report.shortDate)}  ·  ${cleanPdfText(report.studentName)}`,
    pageW - margin,
    8.2,
    { align: 'right' }
  );
}

function drawFooter(
  doc: any,
  pageW: number,
  pageH: number,
  margin: number,
  pageNum: number,
  totalPages: number,
  qrDataUrl: string | null
) {
  const lineY = pageH - 18.5;
  doc.setDrawColor(...C.slate200);
  doc.setLineWidth(0.25);
  doc.line(margin, lineY, pageW - margin, lineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...C.slate600);
  doc.text(`Evolve Study Mode  ·  Page ${pageNum} of ${totalPages}`, margin, lineY + 6.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...C.slate400);
  doc.text(
    'Parent Review Report  ·  bibo-platform.vercel.app',
    margin,
    lineY + 10.6
  );

  const qrSize = 13.2;
  const qrX = pageW - margin - qrSize;
  const qrY = lineY + 2.2;
  if (qrDataUrl) {
    doc.setFillColor(...C.white);
    doc.setDrawColor(...C.slate200);
    doc.setLineWidth(0.2);
    doc.roundedRect(qrX - 0.8, qrY - 0.8, qrSize + 1.6, qrSize + 1.6, 1.0, 1.0, 'FD');
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...C.blue);
    doc.text('Scan to open Evolve', qrX - 2.6, qrY + 5.8, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.7);
    doc.setTextColor(...C.slate400);
    doc.text('bibo-platform.vercel.app', qrX - 2.6, qrY + 9.4, { align: 'right' });
  }
}

function drawSectionTitle(
  doc: any,
  x: number,
  y: number,
  title: string,
  rightNote: string,
  contentW: number
) {
  doc.setFillColor(...C.blue);
  doc.rect(x, y - 3.6, 1.3, 4.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.setTextColor(...C.slate900);
  doc.text(cleanPdfText(title), x + 3.8, y);

  if (rightNote) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...C.slate500);
    doc.text(cleanPdfText(rightNote), x + contentW, y, { align: 'right' });
  }
}

function drawPill(doc: any, x: number, y: number, w: number, h: number, label: string, fg: RGB, bg: RGB) {
  doc.setFillColor(...bg);
  doc.roundedRect(x, y, w, h, h / 2, h / 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...fg);
  doc.text(cleanPdfText(label), x + w / 2, y + h / 2 + 1.0, { align: 'center' });
}

export async function buildStudyReportPdfResult(
  report: DailyStudyReportData
): Promise<{ filename: string; bytes: Uint8Array; base64: string }> {
  const [{ default: jsPDFClass }, { default: autoTable }, logoDataUrl, qrDataUrl] =
    await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
      getCompressedLogoDataUrl(),
      getPlatformQrDataUrl(),
    ]);

  const doc = new jsPDFClass({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const activeTasks = report.tasks.filter((t) => t.elapsedMin > 0);

  // ── PAGE 1: EXECUTIVE DAILY OVERVIEW ──────────────────────────────────────
  doc.setFillColor(...C.navy);
  doc.rect(0, 0, pageW, 44, 'F');
  doc.setFillColor(...C.blue);
  doc.rect(0, 0, 3.2, 44, 'F');
  doc.setFillColor(17, 24, 39);
  doc.circle(pageW - 14, 6, 36, 'F');

  let headerTextX = margin;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', margin, 10, 22, 22);
      headerTextX = margin + 27;
    } catch {
      headerTextX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...C.blueMid);
  doc.text('EVOLVE  ·  STUDY MODE', headerTextX, 15.5);

  doc.setFontSize(19.5);
  doc.setTextColor(...C.white);
  doc.text('Daily Study Report', headerTextX, 24.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(`${cleanPdfText(report.studentName)}   ·   ${cleanPdfText(report.dateLabel)}`, headerTextX, 31.5);

  doc.setFontSize(7.4);
  doc.setTextColor(...C.slate400);
  doc.text(`AI Daily Study Plan   ·   ${cleanPdfText(report.studyWindow)}`, headerTextX, 37.5);

  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.3);
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(pageW - margin - 34, 11, 34, 7.2, 1.8, 1.8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(191, 219, 254);
  doc.text('PARENT REVIEW', pageW - margin - 17, 15.8, { align: 'center' });

  // Hero Score Card
  let y = 51;
  doc.setFillColor(...C.slate50);
  doc.setDrawColor(...C.slate200);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentW, 33, 2.8, 2.8, 'FD');

  const ringCx = margin + 19;
  const ringCy = y + 16.5;
  drawArc(doc, ringCx, ringCy, 11.2, 0, 359.5, 2.6, C.slate200);
  const ringColor: RGB =
    report.focusScore >= 80 ? C.emerald : report.focusScore >= 60 ? C.amber : C.rose;
  drawArc(doc, ringCx, ringCy, 11.2, 0, Math.max(0, (report.focusScore / 100) * 359.5), 2.6, ringColor);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...C.slate900);
  doc.text(`${report.focusScore}`, ringCx, ringCy + 1.2, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(...C.slate500);
  doc.text('/ 100', ringCx, ringCy + 5.2, { align: 'center' });

  const heroX = margin + 36;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.6);
  doc.setTextColor(...C.slate900);
  doc.text(`Focus Score: ${cleanPdfText(report.scoreLabel)}`, heroX, y + 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);
  doc.setTextColor(...C.slate600);
  const concPct =
    report.totalElapsedMin > 0
      ? ((report.totalConcentratedMin / report.totalElapsedMin) * 100).toFixed(1)
      : '0.0';
  doc.text(
    `Concentrated for ${concPct}% of tracked study time · Finished ${report.finishedCount} of ${report.totalTaskCount} planned lessons.`,
    heroX,
    y + 16.6
  );

  if (report.examContext) {
    drawPill(doc, heroX, y + 21.2, 62, 6.2, cleanPdfText(report.examContext).slice(0, 34), C.rose, C.roseSoft);
    drawPill(doc, heroX + 64.5, y + 21.2, 42, 6.2, 'Synced Report Data', C.blue, C.blueSoft);
  } else {
    drawPill(doc, heroX, y + 21.2, 44, 6.2, 'AI Daily Plan Report', C.blue, C.blueSoft);
    drawPill(
      doc,
      heroX + 46.5,
      y + 21.2,
      44,
      6.2,
      report.hasEventLogs ? 'Live Pause Tracking ON' : 'Schedule Summary',
      C.emerald,
      C.emeraldSoft
    );
  }

  // 4 KPI Cards
  y += 40;
  const kpiGap = 4;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 27;
  const kpis: Array<{ label: string; value: string; sub: string; accent: RGB }> = [
    {
      label: 'CONCENTRATED TIME',
      value: formatMinutesHM(report.totalConcentratedMin),
      sub: `${concPct}% of ${formatMinutesHM(report.totalElapsedMin)} elapsed`,
      accent: C.emerald,
    },
    {
      label: 'TOTAL PAUSED',
      value: `${report.totalPausedMin} min`,
      sub: `${report.totalPauseCount} pause${report.totalPauseCount === 1 ? '' : 's'}`,
      accent: C.amber,
    },
    {
      label: 'SAT WITHOUT BENEFIT',
      value: `${report.totalIdleMin} min`,
      sub:
        report.totalBreakOverrunMin > 0
          ? `In-task (+${report.totalBreakOverrunMin}m breaks)`
          : 'Overruns & re-entry lag',
      accent: C.rose,
    },
    {
      label: 'LESSONS FINISHED',
      value: `${report.finishedCount} / ${report.totalTaskCount}`,
      sub:
        report.totalAddedMin > 0
          ? `${formatMinutesHM(report.totalPlannedDoneMin)} (+${report.totalAddedMin}m added)`
          : `${formatMinutesHM(report.totalPlannedDoneMin)} completed`,
      accent: C.blue,
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(...C.white);
    doc.setDrawColor(...C.slate200);
    doc.setLineWidth(0.3);
    doc.roundedRect(kx, y, kpiW, kpiH, 2.2, 2.2, 'FD');

    doc.setFillColor(...k.accent);
    doc.roundedRect(kx, y, kpiW, 1.8, 1.0, 1.0, 'F');
    doc.rect(kx, y + 0.9, kpiW, 0.9, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...C.slate500);
    doc.text(k.label, kx + 4, y + 7.6);

    doc.setFontSize(14.5);
    doc.setTextColor(...C.slate900);
    doc.text(k.value, kx + 4, y + 16.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...C.slate500);
    doc.text(cleanPdfText(k.sub), kx + 4, y + 22.6);
  });

  // Stacked Allocation Bar
  y += 37;
  drawSectionTitle(
    doc,
    margin,
    y,
    'Where Your Study Time Went',
    `Total elapsed: ${report.totalElapsedMin} min (${formatMinutesHM(report.totalElapsedMin)})`,
    contentW
  );
  const barY = y + 5;
  const barH = 11.5;

  if (report.totalElapsedMin > 0) {
    const cw = Math.max(0, (report.totalConcentratedMin / report.totalElapsedMin) * contentW);
    const pw = Math.max(0, (report.totalPausedMin / report.totalElapsedMin) * contentW);
    const iw = Math.max(0, contentW - cw - pw);

    doc.setFillColor(...C.emerald);
    doc.rect(margin, barY, cw, barH, 'F');
    doc.setFillColor(...C.amber);
    doc.rect(margin + cw, barY, pw, barH, 'F');
    doc.setFillColor(...C.rose);
    doc.rect(margin + cw + pw, barY, iw, barH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...C.white);
    if (cw > 28) {
      doc.text(
        `Concentrated ${report.totalConcentratedMin}m (${concPct}%)`,
        margin + cw / 2,
        barY + barH / 2 + 1.2,
        { align: 'center' }
      );
    }
    if (pw > 11) {
      doc.setFontSize(6.4);
      doc.text(`${report.totalPausedMin}m`, margin + cw + pw / 2, barY + barH / 2 + 1.1, { align: 'center' });
    }
    if (iw > 10) {
      doc.setFontSize(6.0);
      doc.text(`${report.totalIdleMin}m`, margin + cw + pw + iw / 2, barY + barH / 2 + 1.0, { align: 'center' });
    }
  } else {
    doc.setFillColor(...C.slate100);
    doc.roundedRect(margin, barY, contentW, barH, 2, 2, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...C.slate500);
    doc.text('No completed or tracked sessions recorded for this day yet.', margin + contentW / 2, barY + 7.2, {
      align: 'center',
    });
  }

  const legY = barY + barH + 5.6;
  const legendItems = [
    { color: C.emerald, label: `Concentrated: ${formatMinutesHM(report.totalConcentratedMin)}` },
    { color: C.amber, label: `Paused: ${report.totalPausedMin}m (${report.totalPauseCount}x)` },
    { color: C.rose, label: `Idle / Drift: ${report.totalIdleMin}m` },
    { color: C.slate400, label: `Break overruns: +${report.totalBreakOverrunMin}m` },
  ];
  let lx = margin;
  legendItems.forEach((li) => {
    doc.setFillColor(...li.color);
    doc.roundedRect(lx, legY - 2.4, 2.7, 2.7, 0.5, 0.5, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...C.slate700);
    doc.text(li.label, lx + 4.1, legY);
    lx += 44;
  });

  // Visual Day Timeline (Gantt)
  y += 33;
  drawSectionTitle(doc, margin, y, 'Day Timeline & Pause Markers', report.studyWindow, contentW);
  const tlY = y + 5.5;
  const tlCardH = 58;
  doc.setFillColor(...C.slate50);
  doc.setDrawColor(...C.slate200);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, tlY, contentW, tlCardH, 2.2, 2.2, 'FD');

  const plotted = activeTasks.filter((t) => t.startMinOfDay !== null).slice(0, 5);
  if (plotted.length > 0) {
    const rawMin = Math.min(...plotted.map((t) => t.startMinOfDay as number));
    const rawMax = Math.max(
      ...plotted.map((t) => (t.endMinOfDay !== null ? t.endMinOfDay : (t.startMinOfDay as number) + t.elapsedMin))
    );
    const tlStartMin = Math.floor(rawMin / 60) * 60;
    const tlEndMin = Math.max(tlStartMin + 120, Math.ceil((rawMax + 30) / 60) * 60);
    const tlSpan = tlEndMin - tlStartMin;
    const tlLabelW = 46;
    const tlTrackX = margin + tlLabelW;
    const tlTrackW = contentW - tlLabelW - 16;
    const minToX = (m: number) => tlTrackX + ((m - tlStartMin) / tlSpan) * tlTrackW;

    const hourStep = tlSpan > 600 ? 2 : 1;
    for (let m = tlStartMin; m <= tlEndMin; m += 60 * hourStep) {
      const gx = minToX(m);
      doc.setDrawColor(...C.slate200);
      doc.setLineWidth(0.18);
      doc.line(gx, tlY + 9, gx, tlY + tlCardH - 9);
      const h = Math.floor(m / 60) % 24;
      const lbl = h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...C.slate500);
      doc.text(lbl, gx, tlY + 6.8, { align: 'center' });
    }

    const rowSpacing = plotted.length > 4 ? 7.8 : 9.4;
    plotted.forEach((t, idx) => {
      const rowY = tlY + 12 + idx * rowSpacing;
      const shortT = cleanPdfText(t.title).slice(0, 23);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...C.slate900);
      doc.text(shortT, margin + 4, rowY + 3.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.setTextColor(...C.slate500);
      doc.text(`${cleanPdfText(t.subject)} · ${t.elapsedMin}m`, margin + 4, rowY + 6.0);

      const s = t.startMinOfDay as number;
      const e = t.endMinOfDay !== null ? Math.max(s + 1, t.endMinOfDay) : s + t.elapsedMin;
      const bx = minToX(s);
      const bw = Math.max(2.5, minToX(e) - bx);

      doc.setFillColor(...C.emerald);
      doc.roundedRect(bx, rowY + 0.8, bw, 4.9, 0.9, 0.9, 'F');
      if (t.idleMin > 0 && t.elapsedMin > 0) {
        const iwPx = Math.max(1.0, (t.idleMin / t.elapsedMin) * bw);
        doc.setFillColor(...C.rose);
        doc.rect(bx + bw - iwPx, rowY + 0.8, iwPx, 4.9, 'F');
      }
      t.pauses.forEach((p) => {
        const px = minToX(s + p.offsetMinFromStart);
        const pw = Math.max(1.2, (p.durationMin / tlSpan) * tlTrackW);
        doc.setFillColor(...C.amber);
        doc.rect(Math.min(px, bx + bw - pw), rowY + 0.4, pw, 5.7, 'F');
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.setTextColor(...C.slate600);
      doc.text(cleanPdfText(t.finishLabel), bx + bw + 1.4, rowY + 4.2);
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...C.slate500);
    doc.text('Timeline blocks will appear here once lessons are started in Study Mode.', pageW / 2, tlY + 30, {
      align: 'center',
    });
  }

  // Metric Definitions
  y += 72;
  drawSectionTitle(doc, margin, y, 'How Evolve Calculates These Metrics', 'Signal-based tracking', contentW);
  const defY = y + 4.8;
  const defGap = 3.5;
  const defW = (contentW - defGap * 2) / 3;
  const defs: Array<{ title: string; color: RGB; body: string }> = [
    {
      title: 'Concentrated Time',
      color: C.emerald,
      body: 'Active running timer minutes with confirmed focus: no active pause, quiet ambient room, and App Blocker / DND active.',
    },
    {
      title: 'Paused Time (Count & Why)',
      color: C.amber,
      body: 'Exact paused minutes synced across devices and labeled automatically: Manual reason, Noise Guard Red Zone, or Webcam Away.',
    },
    {
      title: 'Sat Without Benefit',
      color: C.rose,
      body: 'Estimated non-productive desk time: session overruns beyond plan plus re-entry focus lag from repeated pauses.',
    },
  ];
  defs.forEach((d, i) => {
    const dx = margin + i * (defW + defGap);
    doc.setFillColor(...C.white);
    doc.setDrawColor(...C.slate200);
    doc.setLineWidth(0.28);
    doc.roundedRect(dx, defY, defW, 25, 1.8, 1.8, 'FD');
    doc.setFillColor(...d.color);
    doc.circle(dx + 4.5, defY + 5.7, 1.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.9);
    doc.setTextColor(...C.slate900);
    doc.text(d.title, dx + 7.5, defY + 6.7);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...C.slate600);
    doc.text(doc.splitTextToSize(d.body, defW - 8), dx + 4, defY + 12.0);
  });

  drawFooter(doc, pageW, pageH, margin, 1, 3, qrDataUrl);

  // ── PAGE 2: LESSON BREAKDOWN & PAUSE LOG ──────────────────────────────────
  doc.addPage();
  drawRunningHeader(doc, pageW, margin, 'Lessons & Pause Log', report);

  y = 21.5;
  drawSectionTitle(doc, margin, y, 'Lesson-by-Lesson Performance', 'Planned vs. elapsed & interruptions', contentW);

  const taskRows =
    report.tasks.length > 0
      ? report.tasks.map((t) =>
          t.elapsedMin === 0
            ? [
                `${cleanPdfText(t.title)}\n${cleanPdfText(t.subject)}`,
                t.status,
                `${t.plannedMin}m`,
                t.finishLabel,
                '—',
                '—',
                '—',
                '—',
                '—',
              ]
            : [
                `${cleanPdfText(t.title)}\n${cleanPdfText(t.subject)}`,
                t.status,
                t.addedMin > 0 ? `${t.plannedMin}m\n(+${t.addedMin}m)` : `${t.plannedMin}m`,
                `${t.startLabel} - ${t.finishLabel}`,
                `${t.elapsedMin}m`,
                `${t.concentratedMin}m`,
                `${t.pausedMin}m (${t.pauseCount}x)`,
                `${t.idleMin}m`,
                `${t.focusPct}%`,
              ]
        )
      : [['No planned lessons recorded for this date.', '—', '—', '—', '—', '—', '—', '—', '—']];

  taskRows.push([
    `DAY TOTAL (${report.finishedCount}/${report.totalTaskCount} Finished)`,
    `${report.focusScore}%`,
    report.totalAddedMin > 0
      ? `${report.totalPlannedDoneMin}m\n(+${report.totalAddedMin}m)`
      : `${report.totalPlannedDoneMin}m`,
    report.totalElapsedMin > 0 ? cleanPdfText(report.studyWindow) : '—',
    `${report.totalElapsedMin}m`,
    `${report.totalConcentratedMin}m`,
    `${report.totalPausedMin}m (${report.totalPauseCount}x)`,
    `${report.totalIdleMin}m`,
    `${report.focusScore}%`,
  ]);

  autoTable(doc, {
    startY: y + 3.5,
    margin: { left: margin, right: margin },
    head: [['Lesson / Subject', 'Status', 'Plan', 'Window', 'Elapsed', 'Focused', 'Paused', 'Idle', 'Focus']],
    body: taskRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.1,
      cellPadding: { top: 2.2, right: 2, bottom: 2.2, left: 2.3 },
      textColor: C.slate700,
      lineColor: C.slate200,
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: { fillColor: C.navy, textColor: C.white, fontStyle: 'bold', fontSize: 6.9 },
    columnStyles: {
      0: { cellWidth: 49, textColor: C.slate900 },
      1: { cellWidth: 17, halign: 'center' },
      2: { cellWidth: 12, halign: 'right' },
      3: { cellWidth: 28, halign: 'center', fontSize: 6.6 },
      4: { cellWidth: 15, halign: 'right' },
      5: { cellWidth: 16, halign: 'right', textColor: C.emerald, fontStyle: 'bold' },
      6: { cellWidth: 20, halign: 'right', textColor: C.amber, fontStyle: 'bold' },
      7: { cellWidth: 12, halign: 'right', textColor: C.rose },
      8: { cellWidth: 13, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell(data: any) {
      if (data.section === 'body' && data.row.index === taskRows.length - 1) {
        data.cell.styles.fillColor = C.slate100;
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = C.slate900;
      }
    },
  });

  // Pause Log
  let py = ((doc as any).lastAutoTable?.finalY || 110) + 10;
  drawSectionTitle(
    doc,
    margin,
    py,
    'Complete Pause & Interruption Log',
    `${report.pauseLog.length} event${report.pauseLog.length === 1 ? '' : 's'} · ${report.totalPausedMin} min total`,
    contentW
  );

  const pauseRows =
    report.pauseLog.length > 0
      ? report.pauseLog.map((p, idx) => [
          `#${idx + 1}`,
          p.timeLabel,
          cleanPdfText(p.taskTitle).slice(0, 32),
          `${p.durationMin} min`,
          p.sourceLabel,
          cleanPdfText(p.reason),
        ])
      : [['—', '—', 'No timer pauses logged for this day.', '0 min', '—', 'Great uninterrupted session!']];

  autoTable(doc, {
    startY: py + 3.5,
    margin: { left: margin, right: margin },
    head: [['#', 'Time', 'Lesson', 'Duration', 'Trigger Source', 'Reason / Context']],
    body: pauseRows,
    theme: 'striped',
    styles: {
      font: 'helvetica',
      fontSize: 6.9,
      cellPadding: { top: 2.1, right: 2, bottom: 2.1, left: 2.2 },
      textColor: C.slate700,
      lineColor: C.slate200,
      lineWidth: 0.18,
    },
    headStyles: { fillColor: C.navyAlt, textColor: C.white, fontStyle: 'bold', fontSize: 6.9 },
    alternateRowStyles: { fillColor: C.slate50 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center', textColor: C.slate500 },
      1: { cellWidth: 18, fontStyle: 'bold', textColor: C.slate900 },
      2: { cellWidth: 42, textColor: C.slate900 },
      3: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 31, fontStyle: 'bold' },
      5: { cellWidth: 66, fontSize: 6.7, textColor: C.slate600 },
    },
    didParseCell(data: any) {
      if (data.section === 'body' && data.column.index === 4) {
        const txt = String(data.cell.raw || '');
        if (txt.includes('Noise')) data.cell.styles.textColor = C.rose;
        else if (txt.includes('Webcam')) data.cell.styles.textColor = C.blue;
        else if (txt.includes('Manual')) data.cell.styles.textColor = C.amber;
      }
    },
  });

  if (report.timeAddedLog.length > 0) {
    const ty = ((doc as any).lastAutoTable?.finalY || 175) + 8;
    drawSectionTitle(
      doc,
      margin,
      ty,
      'Extra Time Added Log (+5m / +10m)',
      `${report.totalAddedCount} extension${report.totalAddedCount === 1 ? '' : 's'} · +${report.totalAddedMin} min total`,
      contentW
    );
    autoTable(doc, {
      startY: ty + 3.5,
      margin: { left: margin, right: margin },
      head: [['#', 'Time', 'Lesson', 'Extra Time Added']],
      body: report.timeAddedLog.map((e, idx) => [
        `#${idx + 1}`,
        e.timeLabel,
        cleanPdfText(e.taskTitle),
        `+${e.addedMin} min`,
      ]),
      theme: 'striped',
      styles: { font: 'helvetica', fontSize: 6.9, cellPadding: 2.0, lineColor: C.slate200 },
      headStyles: { fillColor: C.blue, textColor: C.white, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 24, fontStyle: 'bold' },
        3: { cellWidth: 28, halign: 'right', textColor: C.blue, fontStyle: 'bold' },
      },
    });
  }

  if (report.breaks.length > 0) {
    const by = ((doc as any).lastAutoTable?.finalY || 190) + 9;
    drawSectionTitle(
      doc,
      margin,
      by,
      'Break Adherence (Outside Lesson Timers)',
      `Total overrun: +${report.totalBreakOverrunMin} min`,
      contentW
    );
    autoTable(doc, {
      startY: by + 3.5,
      margin: { left: margin, right: margin },
      head: [['Break Window', 'Planned', 'Actual Taken', 'Overrun']],
      body: report.breaks.map((b) => [
        cleanPdfText(b.label),
        `${b.plannedMin} min`,
        `${b.actualMin} min`,
        `+${b.overrunMin} min`,
      ]),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.1, cellPadding: 2.2, lineColor: C.slate200 },
      headStyles: { fillColor: C.slate100, textColor: C.slate900, fontStyle: 'bold' },
      columnStyles: {
        3: { halign: 'right', textColor: C.rose, fontStyle: 'bold' },
      },
    });
  }

  drawFooter(doc, pageW, pageH, margin, 2, 3, qrDataUrl);

  // ── PAGE 3: ANALYTICS & AI COACHING ───────────────────────────────────────
  doc.addPage();
  drawRunningHeader(doc, pageW, margin, 'Analytics & AI Coaching', report);

  y = 24;
  const colGap = 6;
  const colW = (contentW - colGap) / 2;
  const cardY = y + 4.5;
  const cardH = 58;

  // Left: Why You Paused
  drawSectionTitle(doc, margin, y, 'Why You Paused', `${report.totalPausedMin}m · ${report.totalPauseCount}x`, colW);
  doc.setFillColor(...C.white);
  doc.setDrawColor(...C.slate200);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, cardY, colW, cardH, 2.2, 2.2, 'FD');

  if (report.pauseByReason.length > 0) {
    report.pauseByReason.slice(0, 3).forEach((r, i) => {
      const ry = cardY + 10 + i * 16;
      const color: RGB = r.key === 'noise_guard' ? C.rose : r.key === 'webcam_away' ? C.blue : C.amber;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...C.slate900);
      doc.text(r.label, margin + 5, ry);
      doc.setTextColor(...color);
      doc.text(`${r.minutes}m (${r.pct}%)`, margin + colW - 5, ry, { align: 'right' });

      const trackW = colW - 10;
      doc.setFillColor(...C.slate100);
      doc.roundedRect(margin + 5, ry + 2.5, trackW, 4.4, 1.3, 1.3, 'F');
      doc.setFillColor(...color);
      doc.roundedRect(margin + 5, ry + 2.5, Math.max(2, (r.pct / 100) * trackW), 4.4, 1.3, 1.3, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(...C.slate500);
      doc.text(`${r.count} interruption${r.count === 1 ? '' : 's'}`, margin + 5, ry + 10.2);
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...C.slate500);
    doc.text('No pauses recorded on this date.', margin + colW / 2, cardY + 30, { align: 'center' });
  }

  // Right: Hourly Focus Efficiency
  const rx = margin + colW + colGap;
  drawSectionTitle(doc, rx, y, 'Focus Efficiency by Hour', 'Target: 80%', colW);
  doc.setFillColor(...C.white);
  doc.setDrawColor(...C.slate200);
  doc.setLineWidth(0.3);
  doc.roundedRect(rx, cardY, colW, cardH, 2.2, 2.2, 'FD');

  if (report.hourlyFocus.length > 0) {
    const chX = rx + 8;
    const chY = cardY + 10;
    const chW = colW - 14;
    const chH = 36;
    const targetY = chY + chH - 0.8 * chH;
    doc.setDrawColor(...C.slate400);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([1.2, 1.2], 0);
    doc.line(chX, targetY, chX + chW, targetY);
    doc.setLineDashPattern([], 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.7);
    doc.setTextColor(...C.slate500);
    doc.text('80%', chX - 1.5, targetY + 1, { align: 'right' });
    doc.setDrawColor(...C.slate200);
    doc.line(chX, chY + chH, chX + chW, chY + chH);

    const slot = chW / report.hourlyFocus.length;
    report.hourlyFocus.forEach((hf, i) => {
      const bw = Math.min(11, slot * 0.56);
      const bx = chX + i * slot + (slot - bw) / 2;
      const bh = Math.max(5, (hf.pct / 100) * chH);
      const byBar = chY + chH - bh;
      const color: RGB = hf.pct >= 85 ? C.emerald : hf.pct >= 80 ? C.blue : C.amber;
      doc.setFillColor(...color);
      doc.roundedRect(bx, byBar, bw, bh, 1.1, 1.1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.setTextColor(...C.white);
      doc.text(`${hf.pct}%`, bx + bw / 2, byBar + 4.2, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...C.slate500);
      doc.text(hf.label, bx + bw / 2, chY + chH + 4.8, { align: 'center' });
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...C.slate500);
    doc.text('No hourly data yet.', rx + colW / 2, cardY + 30, { align: 'center' });
  }

  // Subjects Summary
  y = cardY + cardH + 12;
  drawSectionTitle(doc, margin, y, 'Summary by Subject', 'Daily balance across folders', contentW);
  const subList = report.subjects.slice(0, 3);
  if (subList.length > 0) {
    const subGap = 4;
    const subW = (contentW - subGap * (subList.length - 1)) / subList.length;
    const subY = y + 4.5;
    subList.forEach((s, i) => {
      const sx = margin + i * (subW + subGap);
      const sColor: RGB = s.focusedMin === 0 ? C.slate400 : s.focusPct >= 80 ? C.emerald : C.amber;
      doc.setFillColor(...C.slate50);
      doc.setDrawColor(...C.slate200);
      doc.roundedRect(sx, subY, subW, 22, 2, 2, 'FD');
      doc.setFillColor(...sColor);
      doc.rect(sx, subY + 4, 1.8, 14, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...C.slate900);
      doc.text(cleanPdfText(s.name).slice(0, 22), sx + 5, subY + 7.2);
      doc.setFontSize(10);
      doc.setTextColor(...sColor);
      doc.text(s.focusedMin > 0 ? `${formatMinutesHM(s.focusedMin)} focused` : 'Deferred', sx + 5, subY + 13.6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...C.slate500);
      doc.text(`${s.finished}/${s.total} finished · ${s.focusPct}% focus`, sx + 5, subY + 18.6);
    });
    y = subY + 34;
  } else {
    y += 14;
  }

  // AI Coach Adjustments
  drawSectionTitle(doc, margin, y, 'AI Coach: Tomorrow\'s Plan Adjustments', 'Grounded in today\'s numbers', contentW);
  let recY = y + 5;
  report.recommendations.forEach((r) => {
    const accent: RGB = r.tone === 'emerald' ? C.emerald : r.tone === 'rose' ? C.rose : C.blue;
    doc.setFillColor(...C.white);
    doc.setDrawColor(...C.slate200);
    doc.roundedRect(margin, recY, contentW, 20.5, 2, 2, 'FD');
    doc.setFillColor(...accent);
    doc.roundedRect(margin + 4, recY + 4.8, 10, 10.8, 1.8, 1.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...C.white);
    doc.text(r.num, margin + 9, recY + 11.4, { align: 'center' });
    doc.setFontSize(8.7);
    doc.setTextColor(...C.slate900);
    doc.text(cleanPdfText(r.title), margin + 18, recY + 7.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...C.slate600);
    doc.text(doc.splitTextToSize(cleanPdfText(r.body), contentW - 23), margin + 18, recY + 12.8);
    recY += 23.8;
  });

  // Reflection Box
  const refY = Math.min(recY + 5, pageH - 58);
  drawSectionTitle(doc, margin, refY, 'Student Evening Reflection (Optional)', 'Print or tablet markup', contentW);
  const refCardY = refY + 4.5;
  doc.setFillColor(...C.slate50);
  doc.setDrawColor(...C.slate200);
  doc.roundedRect(margin, refCardY, contentW, 28, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...C.slate700);
  doc.text('1. What distracted me most today, and what one change removes it tomorrow?', margin + 4.5, refCardY + 6.8);
  doc.text('2. Which finished lesson gave me the highest confidence?', margin + 4.5, refCardY + 18.2);
  doc.setDrawColor(...C.slate200);
  doc.line(margin + 4.5, refCardY + 12.8, pageW - margin - 4.5, refCardY + 12.8);
  doc.line(margin + 4.5, refCardY + 24.0, pageW - margin - 4.5, refCardY + 24.0);

  drawFooter(doc, pageW, pageH, margin, 3, 3, qrDataUrl);

  const safeDate = report.date.replace(/[^0-9-]/g, '') || 'today';
  const filename = `Evolve-Study-Report-${safeDate}.pdf`;
  const arrayBuf = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuf);
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes(',') ? dataUri.split(',')[1] : '';
  return { filename, bytes, base64 };
}

export async function downloadStudyReportPdf(report: DailyStudyReportData): Promise<void> {
  const { filename, bytes } = await buildStudyReportPdfResult(report);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
